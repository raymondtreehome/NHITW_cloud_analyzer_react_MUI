import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { generateReport } from '../../src/report/index.js';
import { buildDemoSnapshot } from '../../src/report/demoData.js';
import { analyzeLabs } from '../../src/report/labAnalysis.js';
import { labResultText } from '../../src/report/util.js';
import { buildContext, evaluateStoppStart } from '../../src/report/stoppRules.js';
import { loadPlaywright } from './helpers/playwright.mjs';

const now = new Date('2026-11-29T06:00:00Z');
const latest = '2026/11/25';
const older = '2026/06/25';
const renalRules = ['STOPP-E6', 'STOPP-C11', 'START-B7', 'START-J1'];
const allRenalRules = ['STOPP-C11', ...Array.from({ length: 10 }, (_, i) => `STOPP-E${i + 1}`), 'START-B7', 'START-J1'].sort();
const lab = (order_code, assay_item_name, assay_value, unit_data, real_inspect_date = latest) => ({
  order_code, assay_item_name, assay_value, unit_data, real_inspect_date, hosp: '測試院;門診;1', consult_value: '',
});
const egfr = (value, unit = 'mL/min', date, name = 'eGFR') => lab('09015C', name, value, unit, date);
const cre = (value, unit = 'mg/dL', date) => lab('09015C', 'Creatinine', value, unit, date);
const bil = (name, value, date) => lab('09029C', name, value, 'mg/dL', date);

async function makeReport(rows, patient = {}, medicines = []) {
  const snap = buildDemoSnapshot(now);
  Object.assign(snap.patient, patient);
  snap.data.labdata.rObject = rows;
  snap.sources.labdata.recordCount = rows.length;
  snap.data.medication.rObject.find((r) => r.drug_atc7_code === 'A10BA02').drug_date = latest;
  snap.data.medication.rObject.push({
    r: 900, drug_code: 'AC00000100', drug_ename: 'TEST WARFARIN', drug_atc7_code: 'B01AA03',
    drug_ing_name: 'Warfarin', drug_date: latest, day: 28, icd_code: 'I48.0',
  });
  for (const [i, [name, atc]] of medicines.entries()) {
    snap.data.medication.rObject.push({
      r: 901 + i, drug_code: `AC00000${i + 2}00`, drug_ename: name, drug_atc7_code: atc,
      drug_ing_name: name, drug_date: latest, day: 28,
    });
  }
  snap.data.discharge.rObject.push({ icd_code: 'I50.9', out_date: latest });
  snap.sources.discharge = { status: 'success', recordCount: 1 };
  const { html } = await generateReport(snap);
  const data = JSON.parse(html.match(/<script type="application\/json" id="nhitw-data">([\s\S]*?)<\/script>/)[1]);
  return { html, data };
}

test('無 eGFR，間隔 177 天的 UACR 仍可確認持續異常', async () => {
  const { data, html } = await makeReport([
    lab('12111C', 'UACR', '120', 'mg/g'),
    lab('12111C', 'UACR', '100', 'mg/g', '2026/06/01'),
  ]);
  const k = data.risk.kdigo;
  assert.deepEqual([k.egfrStatus, k.gStage, k.aStage, k.chronic], ['none', null, 'A2', 'yes']);
  assert.match(k.chronicEvidence, /UACR 100 mg\/g（.*2026-06-01/);
  assert.match(html, /eGFR：查無/);
  assert.match(html, /持續 ≥3 個月[:：]是[（(]較早異常值 UACR 100 mg\/g/);

  for (const [rows, status, chronic, message] of [
    [[lab('12111C', 'UACR', '120', 'mg/g')], 'none', 'not_shown', /未見 3 個月前的異常值/],
    [[lab('12111C', 'UACR', '20', 'mg/g')], 'none', 'unknown', /待確認[（(]資料不足/],
    [[egfr('***'), lab('12111C', 'UACR', '120', 'mg/g'), lab('12111C', 'UACR', '100', 'mg/g', '2026/06/01')],
      'pending', 'unknown', /待確認，請核對原始檢驗/],
  ]) {
    const report = await makeReport(rows);
    assert.equal(report.data.risk.kdigo.egfrStatus, status);
    assert.equal(report.data.risk.kdigo.chronic, chronic);
    assert.match(report.html.match(/id="kdigo-chronic">([^<]*)/)[1], message);
  }
});

for (const [name, atc, id, values] of [
  ['Ibuprofen', 'M01AE01', 'STOPP-E4', ['52', '48']],
  ['Colchicine', 'M04AC01', 'STOPP-E5', ['12', '8']],
]) {
  test(`同一期 eGFR 跨 ${id} 用藥切點，${name} 維持待確認`, async () => {
    const rows = [{ ...egfr(values[0]), assay_method: '健保署計算' }, egfr(values[1])];
    for (const extra of [[egfr('***')], []]) {
      const { data } = await makeReport([...rows, ...extra], { age: 70 }, [[name, atc]]);
      assert.equal(data.risk.kdigo.egfrStatus, 'pending');
      assert.ok(data.elderly.pending.some((r) => r.id === id));
      assert.deepEqual(new Set(data.risk.kdigo.options.map((o) => o.rules[id])), new Set([false, true]));
    }
  });
}

const dualRenalMeds = [['Dabigatran', 'B01AE07'], ['Ibuprofen', 'M01AE01']];

test('同日 eGFR 採最晚採檢值，STOPP-E4 與 A2 持續異常同步判定', async () => {
  const uacr = [lab('12111C', 'UACR', '120', 'mg/g'), lab('12111C', 'UACR', '100', 'mg/g', '2026/06/01')];
  for (const [morning, afternoon] of [['52', '48'], ['48', '52'], ['25', '52'], ['***', '52'], ['<50', '52']]) {
    const rows = [egfr(afternoon, 'mL/min', `${latest} 16:00`), egfr(morning, 'mL/min', `${latest} 08:00`), ...uacr];
    const { data, html } = await makeReport(rows, { age: 70 }, [['Ibuprofen', 'M01AE01']]);
    const { kdigo } = data.risk;
    assert.equal(kdigo.egfrStatus, 'confirmed', morning);
    assert.equal(kdigo.egfr.value, Number(afternoon));
    assert.equal(kdigo.aStage, 'A2');
    assert.equal(kdigo.chronic, 'yes');
    assert.ok(kdigo.egfrRawValues.includes(morning === '***' ? '無法判讀' : morning));
    assert.deepEqual(kdigo.options, []);
    assert.equal(data.elderly.results.some((r) => r.id === 'STOPP-E4'), afternoon === '48');
    assert.ok(!data.elderly.pending.some((r) => r.id === 'STOPP-E4'));
    assert.match(html, /持續 ≥3 個月[:：]是[（(]較早異常值 UACR 100 mg\/g/);
  }
});

test('同日 eGFR 時間並列或缺時間時仍比較，不列入明確較早值', async () => {
  for (const secondDate of [`${latest} 16:00`, latest]) {
    const { data } = await makeReport([
      egfr('25', 'mL/min', `${latest} 08:00`), egfr('48', 'mL/min', `${latest} 16:00`), egfr('52', 'mL/min', secondDate),
    ], { age: 70 }, [['Ibuprofen', 'M01AE01']]);
    assert.equal(data.risk.kdigo.egfrStatus, 'pending');
    assert.deepEqual(data.risk.kdigo.options.map((o) => [o.egfr, o.rules['STOPP-E4']]), [[48, true], [52, false]]);
  }
  const { data } = await makeReport([egfr('48', 'mL/min', `${latest} 08:00`), egfr('***', 'mL/min', `${latest} 16:00`)]);
  assert.equal(data.risk.kdigo.egfrStatus, 'pending');
  assert.deepEqual(data.risk.kdigo.options, []);
});

test('同日無時間的較低 eGFR 參與代表值及一致候選的自動採用', async () => {
  const rows = [egfr('25', 'mL/min', `${latest} 08:00`), egfr('55', 'mL/min', `${latest} 16:00`),
    { ...egfr('46'), hosp: '乙院;門診;2' }];
  for (const extra of [[], [egfr('***')]]) {
    const { data: { risk } } = await makeReport([...rows, ...extra]);
    const { kdigo, preventInputs } = risk;
    assert.deepEqual([kdigo.egfrStatus, kdigo.gStage, kdigo.egfr?.value, kdigo.egfr?.labSelection.hosp, preventInputs.egfr],
      ['confirmed', 'G3a', 46, '乙院', 46]);
    assert.deepEqual(kdigo.options, []);
    assert.ok(kdigo.egfrRawValues.includes('25'));
  }
});

test('當日跨期且無可選 eGFR 時，較舊 G 期不成為界限排除提示', async () => {
  const { data } = await makeReport([egfr('<50'), egfr('80', 'mL/min', older)]);
  const { kdigo } = data.risk;
  assert.equal(kdigo.egfrStatus, 'pending');
  assert.deepEqual(kdigo.options.map((o) => [o.egfr, o.older]), [[80, true]]);
  assert.match(kdigo.egfrIssue, /值域跨分期/);
  assert.doesNotMatch(kdigo.egfrIssue, /排除候選分期/);
});

test('eGFR 選項先保留不同 G 期，並優先保留有不同用藥結果的代表', async () => {
  const medicines = [['Colchicine', 'M04AC01'], ['Ibuprofen', 'M01AE01']];
  for (const values of [['8', '12', '25', '52'], ['8', '12', '25', '48', '52']]) {
    const { data, html } = await makeReport(values.map((v) => egfr(v)), { age: 70 }, medicines);
    assert.equal(data.risk.kdigo.egfrStatus, 'pending');
    assert.deepEqual(data.risk.kdigo.options.map((o) => [o.stage, o.egfr]), [['G5', 8], ['G4', 25], ['G3a', 52]]);
    assert.ok(data.risk.kdigo.options.some((o) => o.rules['STOPP-E4'] === false));
    assert.doesNotMatch(html, /其他分期的結果未列為選項/);
  }
});

test('eGFR 當日超過三個 G 期，提示省略筆數並列出全部原值', async () => {
  const { data, html } = await makeReport(['95', '80', '81', '52', '25', '8'].map((v) => egfr(v)));
  assert.deepEqual(data.risk.kdigo.options.map((o) => o.stage), ['G5', 'G4', 'G3a']);
  assert.deepEqual(data.risk.kdigo.egfrRawValues, ['25', '52', '8', '80', '81', '95']);
  assert.match(html, /原值 25、52、8、80、81、95/);
  assert.match(html, /另有 3 筆其他分期的結果未列為選項，請核對原始值/);
});

test('較舊 eGFR 不取代當日同一期的用藥選項', async () => {
  const { data } = await makeReport([
    egfr('30'), egfr('35'), egfr('48'), egfr('52', 'mL/min', '2026/09/01'),
  ], { age: 70 }, [['Ibuprofen', 'M01AE01']]);
  const { egfrStatus, options } = data.risk.kdigo;
  assert.equal(egfrStatus, 'pending');
  assert.deepEqual(options.map((o) => [o.egfr, o.date, o.rules['STOPP-E4'], o.rules['START-B7']]), [
    [30, '2026-11-25', true, false],
    [35, '2026-11-25', true, true],
    [48, '2026-11-25', true, true],
  ]);
});

test('eGFR 待確認選項維持同日原順序，較舊結果排最後並標示', async () => {
  const { data, html } = await makeReport([
    egfr('48'), egfr('52'), egfr('35', 'mL/min', '2026/09/01'),
  ], { age: 70 }, [['Ibuprofen', 'M01AE01']]);
  assert.deepEqual(data.risk.kdigo.options.map((o) => [o.egfr, o.older]), [[48, false], [52, false], [35, true]]);
  const labels = [...html.matchAll(/選項 \d+：([^<]+)/g)].map(([, label]) => label);
  assert.match(labels[0], /2026-11-25.*原值 48/);
  assert.match(labels[1], /2026-11-25.*原值 52/);
  assert.match(labels[2], /較舊.*2026-09-01.*原值 35/);
});

test('較舊 eGFR 與當日同值時仍保留日期和來源筆數', async () => {
  const { data } = await makeReport([
    egfr('48'), egfr('***'), { ...egfr('48', 'mL/min', '2026/09/01'), hosp: '測試乙院;門診;2' },
  ]);
  assert.deepEqual(data.risk.kdigo.options.map((o) => [o.egfr, o.date, o.older, o.sourceCount]), [
    [48, '2026-11-25', false, 1], [48, '2026-09-01', true, 1],
  ]);
});

test('eGFR 55／25 預算全部腎功能條文，HTML 標記 Dabigatran 與 Ibuprofen 的結果', async () => {
  const { data, html } = await makeReport([egfr('55'), egfr('25')], { age: 70 }, dualRenalMeds);
  assert.equal(data.risk.kdigo.egfrStatus, 'pending');
  for (const { egfr: value, rules } of data.risk.kdigo.options) {
    assert.deepEqual(Object.keys(rules).sort(), allRenalRules);
    assert.equal(rules['STOPP-E2'], value === 25);
    assert.equal(rules['STOPP-E4'], value === 25);
  }
  for (const id of ['STOPP-E2', 'STOPP-E4']) {
    assert.match(html, new RegExp(`<tr data-egfr-outcomes><td>[^\\n]*>${id}</div>`));
  }
});

test('PREVENT 不預填未標單位的總膽固醇與 HDL，也不回取舊值', async () => {
  const { data, html } = await makeReport([
    lab('09001C', 'Total Cholesterol', '190', ''),
    lab('09043C', 'HDL-C', '50', ' '),
    lab('09001C', 'Total Cholesterol', '200', 'mg/dL', older),
    lab('09043C', 'HDL-C', '60', 'mg/dL', older),
  ]);
  assert.equal(data.risk.preventInputs.tcMgDl, null);
  assert.equal(data.risk.preventInputs.hdlMgDl, null);
  assert.match(html, /id="pv-tc"[^>]*value=""/);
  assert.match(html, /id="pv-hdl"[^>]*value=""/);
});

test('eGFR 的 mg/dL 單位衝突保留最新日；單筆、混寫名稱與 Ccr 對照', async () => {
  for (const previous of [[], [egfr('80', 'mL/min', older)], [egfr('14', 'mL/min', '2026/02/20'), egfr('12', 'mL/min', older)]]) {
    const { data, html } = await makeReport([egfr('12', 'mg/dL'), ...previous]);
    assert.equal(data.risk.kdigo.egfrStatus, 'pending');
    assert.equal(data.risk.kdigo.egfrDate, '2026-11-25');
    assert.deepEqual(data.risk.kdigo.egfrRawValues, ['12']);
    assert.equal(data.risk.preventInputs.egfr, null);
    assert.match(html, /腎功能待確認（2026-11-25）/);
    assert.match(html, /單位為 mg\/dL，可能是 Cre/);
    assert.doesNotMatch(html, /慢性腎臟病 G5/);
    assert.ok(data.elderly.pending.some((r) => r.id === 'STOPP-E6'));
    assert.equal(data.risk.kdigo.options.length, Number(previous.length > 0));
  }
  const mixed = await makeReport([egfr('1.2', 'mg/dL', latest, 'Creatinine/eGFR'), egfr('80', 'mL/min', older)]);
  assert.equal(mixed.data.risk.kdigo.egfrStatus, 'pending');
  const clearance = await makeReport([egfr('12', 'mL/min', latest, 'Creatinine/clearance'), egfr('80', 'mL/min', older)]);
  assert.equal(clearance.data.risk.kdigo.egfrDate, '2026-06-25');
});

test('空腹血糖整欄驗證，保留科學記號和不等式，拒絕證號與斜線拼接值', async () => {
  for (const [raw, value, numeric] of [['1.2e2', '1.2e2', 120], ['<50', '<50', null], ['AB12345678', '無法判讀', null], ['2.5/322', '無法判讀', null]]) {
    const rows = [lab('09005C', 'Glucose AC', raw, 'mg/dL'), lab('09005C', 'Glucose AC', '91', 'mg/dL', older)];
    const out = analyzeLabs({ labdata: rows });
    assert.equal(out.rows[0].numeric, numeric, raw);
    const { data, html } = await makeReport(rows);
    assert.equal(data.labs.find((s) => s.orderCode === '09005C').latest.value, value, raw);
    const trend = html.match(/<svg class="trend"[\s\S]*?<\/svg>/)?.[0] || '';
    assert.equal(trend.includes('2026-11-25 '), numeric !== null, raw);
    assert.match(html, new RegExp(value.replace('<', '&lt;').replace('.', '\\.')));
    assert.doesNotMatch(html, /AB12345678|12345678|2\.5\/322/);
  }
});

test('總量和分型縮寫混寫的最新膽紅素提示確認且不回取舊值', async () => {
  for (const name of ['Bilirubin (T/D)', 'T/D Bilirubin', 'Bilirubin (Total/Direct)', 'Bilirubin (T/I)']) {
    const { html, data } = await makeReport([
      bil('Total bilirubin', '1', older), bil(name, '3.1'),
      lab('09038C', 'Albumin', '4', 'g/dL'), lab('08026C', 'INR', '1.2', ''),
    ]);
    assert.equal(data.risk.childPugh.estimatedClass, null, name);
    assert.equal(data.risk.childPugh.bilirubinMgDl.raw, '3.1', name);
    assert.ok(data.risk.childPugh.labIssues.some((x) => x.item === 'bilirubin' && x.issue.includes('疑義')), name);
    assert.match(html, /請手填/);
  }
});

test('培養和尿液固定用語整欄通過，同日鉀值逐筆保留', async () => {
  for (const value of ['No growth', 'No growth after 5 days', 'No growth after 1 day', '陰', '陽', 'Not detected', 'Detected', 'Normal', 'Small', 'Moderate', 'Large']) {
    assert.equal(labResultText(value), value);
  }
  for (const value of ['No growth after 12345678 days', 'Normal AB12345678', '陰 AB12345678', 'Normal (A123456789)']) {
    assert.equal(labResultText(value), '無法判讀');
  }
  const { html, data } = await makeReport([
    lab('13007C', 'Culture', 'No growth after 5 days', ''), lab('06012C', 'Urine ketones', '陰', ''),
    lab('09022C', 'K', '4.1', 'mmol/L'), lab('09022C', 'K', '5.8', 'mmol/L'),
  ]);
  assert.match(html, />No growth after 5 days</);
  assert.match(html, />陰</);
  assert.match(html, />4\.1</);
  assert.match(html, />5\.8</);
  assert.doesNotMatch(html, /4\.1-5\.8/);
  const k = data.labs.find((x) => x.orderCode === '09022C');
  assert.deepEqual(k.points.map((p) => p.value), ['4.1', '5.8']);
  for (const values of [['4.1', '5.8'], ['5.8', '4.1']]) {
    const twoK = analyzeLabs({ labdata: values.map((value) => lab('09022C', 'K', value, 'mmol/L')) });
    const ctx = buildContext({
      med: { products: [
        { name: 'TEST ACEI', atc7: 'C09AA01', status: 'likely_current' },
        { name: 'TEST MRA', atc7: 'C03DA01', status: 'likely_current' },
      ] },
      lab: twoK, refDay: twoK.rows[0].day,
    });
    const results = evaluateStoppStart(ctx);
    assert.equal(results.find((r) => r.id === 'STOPP-B12')?.labSelections[0].raw, '5.8');
    assert.ok(!results.find((r) => r.id === 'STOPP-B12')?.pending);
    assert.ok(!results.some((r) => r.id === 'STOPP-B13'));
  }
});

test('CKD-EPI 2021 依檢驗日足歲及性別，支援 µmol/L 且拒絕不合條件的 Cre', async () => {
  for (const [sex, expected] of [['男', 69.66], ['女', 52.14]]) {
    const { html, data } = await makeReport([cre('1.2')], { birthday: '0551127', sex, age: 60 });
    assert.equal(data.risk.kdigo.egfrStatus, 'confirmed');
    assert.ok(Math.abs(data.risk.kdigo.egfr.value - expected) <= 1, sex);
    assert.equal(data.risk.kdigo.egfr.origin, 'creatinine');
    assert.match(html, /由 Cre 推算\(CKD-EPI 2021\).*2026-11-25.*1\.2 mg\/dL/);
    const si = await makeReport([cre('106.08', 'µmol/L')], { birthday: '0551127', sex });
    assert.ok(Math.abs(si.data.risk.kdigo.egfr.value - data.risk.kdigo.egfr.value) < 0.001);
  }
  for (const [value, unit, patient] of [
    ['1.2', 'mg/dL', { birthday: '0971127', age: 18 }], ['1.2', 'U', {}],
    ['<1.2', 'mg/dL', {}], ['AB12345678', 'mg/dL', {}], ['1.2', 'mg/dL', { sex: '' }], ['1.2', 'mg/dL', { birthday: '' }],
  ]) {
    const { data } = await makeReport([cre(value, unit)], patient);
    assert.equal(data.risk.kdigo.egfrStatus, 'none');
  }
});

test('院所 eGFR 優先於同日不同分期的 Cre；較新 Cre 採用並可提供持續性依據', async () => {
  const confirmed = await makeReport([egfr('80'), cre('4')]);
  assert.equal(confirmed.data.risk.kdigo.egfrStatus, 'confirmed');
  assert.equal(confirmed.data.risk.kdigo.gStage, 'G2');
  assert.equal(confirmed.data.risk.kdigo.egfrComparison.origin, 'creatinine');
  const chronic = await makeReport([cre('4'), cre('4', 'mg/dL', older), egfr('80', 'mL/min', '2026/11/24')]);
  assert.equal(chronic.data.risk.kdigo.egfrDate, '2026-11-25');
  assert.equal(chronic.data.risk.kdigo.egfr.origin, 'creatinine');
  assert.equal(chronic.data.risk.kdigo.chronic, 'yes');
  assert.match(chronic.data.risk.kdigo.chronicEvidence, /由 Cre 推算/);
  assert.equal(chronic.data.risk.ascvd.other.find((x) => x.key === 'ckd').source, 'creatinine');
});

const optionsReport = () => makeReport([
  egfr('80'), egfr('12', ''), cre('5'), egfr('35', 'mL/min', older),
  lab('12111C', 'U-ACR', '50', 'mg/g'),
  lab('09001C', 'Total Cholesterol', '180', 'mg/dL'), lab('09043C', 'HDL-C', '50', 'mg/dL'),
]);

const clinicPatient = { birthday: '0590101', sex: '女', age: 56 };
const clinicRows = (unit) => [
  { ...egfr('106.38', 'ml/min/1.73m2'), assay_method: '健保署計算' },
  egfr('107.05', unit), cre('0.56'), lab('12111C', 'U-ACR', '3.5', 'mg/g'),
];

test('eGFR 單位接受 mim 這一種錯字，保留院所原單位與原值', async () => {
  for (const unit of ['mL/mim/1.73m^2', 'ml/mim/1.73m2']) {
    const { data, html } = await makeReport([egfr('107.050', unit)], clinicPatient);
    assert.equal(data.risk.kdigo.egfrStatus, 'confirmed');
    assert.equal(data.risk.kdigo.egfr.unit, unit);
    assert.equal(data.risk.kdigo.egfr.raw, '107.050');
    assert.match(html, /採用 107\.050/);
  }
  for (const unit of ['mL/mn/1.73m2', 'mL/mimm/1.73m2', 'mL/mim/1.7m2']) {
    const { data } = await makeReport([egfr('107.05', unit)], clinicPatient);
    assert.equal(data.risk.kdigo.egfrStatus, 'pending', unit);
  }
});

test('同日兩筆 eGFR 與 Cre 同為 G1，直接採健保署值並保留候選', async () => {
  for (const [unit, alternatives] of [
    ['mL/mim/1.73m^2', [107.05, 107.04533483249135]],
    ['mL/min/1.73m^2', [107.05, 107.04533483249135]],
    ['?', [107.04533483249135]],
  ]) {
    const { data, html } = await makeReport(clinicRows(unit), clinicPatient);
    const k = data.risk.kdigo;
    assert.deepEqual([k.egfrStatus, k.gStage, k.aStage, k.risk], ['confirmed', 'G1', 'A1', 'low'], unit);
    assert.equal(k.egfr.source, '健保署計算');
    assert.equal(k.egfr.value, 106.38);
    assert.equal(data.risk.preventInputs.egfr, 106.38);
    assert.equal(k.options.length, 0);
    assert.deepEqual(k.egfrAlternatives.map((p) => p.value), alternatives);
    assert.match(html, new RegExp(`同日另有 ${alternatives.length} 筆結果，分期相同`));
    assert.deepEqual(k.egfrRawValues, ['106.38', '107.05']);
    assert.match(html, /<table class="heat" id="kdigo-heatmap">/);
    assert.match(html, /data-g="G1" data-a="A1"[^>]*>●/);
    assert.doesNotMatch(html.replace(/<script\b[\s\S]*?<\/script>/g, ''), />107\.0453/);
    assert.match(html, /107\.0，由 Cre 推算/);
    if (unit === '?') assert.match(html, /同日另有結果待核對.*107\.05/);
  }
});

test('同日 eGFR 100／105／110／*** 自動採用 100，即使較舊為 80', async () => {
  const { data, html } = await makeReport([
    egfr('100'), egfr('105'), egfr('110'), egfr('***'), egfr('80', 'mL/min', older),
  ]);
  const { kdigo, preventInputs } = data.risk;
  assert.deepEqual([kdigo.egfrStatus, kdigo.gStage, kdigo.egfr?.value, preventInputs.egfr], ['confirmed', 'G1', 100, 100]);
  assert.deepEqual(kdigo.options, []);
  assert.deepEqual(kdigo.egfrAlternatives.map((o) => [o.value, o.date]), [[105, '2026-11-25'], [110, '2026-11-25']]);
  assert.match(html, /eGFR：採用 100/);
});

test('同日 eGFR 跨 STOPP-E4 時仍待選，較舊值只補在最後', async () => {
  const { data } = await makeReport([
    egfr('52'), egfr('48'), egfr('***'), egfr('80', 'mL/min', older),
  ], { age: 70 }, [['Ibuprofen', 'M01AE01']]);
  const { kdigo, preventInputs } = data.risk;
  assert.equal(kdigo.egfrStatus, 'pending');
  assert.equal(preventInputs.egfr, null);
  assert.deepEqual(kdigo.options.map((o) => [o.egfr, o.older, o.rules['STOPP-E4']]), [
    [48, false, true], [52, false, false], [80, true, false],
  ]);
});

test('同日 eGFR 界限值改變或無法判定 STOPP-E4 時維持待確認', async () => {
  for (const bound of ['<50', '>=45']) {
    const { data, html } = await makeReport([egfr('55'), egfr(bound), cre('1.35')], { age: 70 }, [['Ibuprofen', 'M01AE01']]);
    const { kdigo, preventInputs } = data.risk;
    assert.equal(kdigo.egfrStatus, 'pending', bound);
    assert.equal(preventInputs.egfr, null);
    assert.ok(kdigo.egfrRawValues.includes(bound));
    assert.ok(kdigo.options.every((o) => o.op === '='));
    assert.ok(data.elderly.pending.some((r) => r.id === 'STOPP-E4'));
    assert.match(html, /同日.*界限值.*用藥條文/);
  }
});

test('同日 eGFR 35／<=30／Cre 1.9 不自動命中 START-B7，STOPP-E6 待確認', async () => {
  const { data, html } = await makeReport([egfr('35'), egfr('<=30'), cre('1.9')], { age: 70 });
  assert.equal(data.risk.kdigo.egfrStatus, 'pending');
  assert.ok(data.risk.kdigo.egfrRawValues.includes('<=30'));
  assert.ok(!data.elderly.results.some((r) => r.id === 'START-B7'));
  for (const id of ['START-B7', 'STOPP-E6']) assert.ok(data.elderly.pending.some((r) => r.id === id));
  assert.match(html, /同日.*界限值.*用藥條文/);
});

test('同一期可選 eGFR 界限與確切值的用藥結果不同時顯示原因', async () => {
  const { data, html } = await makeReport(
    [egfr('<15', 'mL/min', `${latest} 16:00`), egfr('12')], { age: 70 }, [['Colchicine', 'M04AC01']],
  );
  assert.equal(data.risk.kdigo.egfrStatus, 'pending');
  assert.deepEqual(data.risk.kdigo.options.map((o) => [o.op, o.rules['STOPP-E5']]), [['=', false], ['<', null]]);
  assert.match(html, /同日.*界限值.*用藥條文/);
});

test('eGFR 自動採用優先取較低報告值，同值才優先健保署', async () => {
  for (const extra of [[], [egfr('***')]]) {
    const rows = [{ ...egfr('55'), assay_method: '健保署計算' }, egfr('46')];
    for (const [values, source] of [[rows, '院所'], [[...rows, { ...egfr('46'), assay_method: '健保署計算' }], '健保署計算']]) {
      const { data } = await makeReport([...values, ...extra], { age: 70 });
      const { kdigo, preventInputs } = data.risk;
      assert.deepEqual([kdigo.egfrStatus, kdigo.egfr?.value, kdigo.egfr?.source, preventInputs.egfr],
        ['confirmed', 46, source, 46]);
    }
  }
});

test('STOPP-L6 的劑量提示明示只依單方 acetaminophen 處方估算', () => {
  const products = ['N02BE01', 'N02AJ13'].map((atc7) => ({
    name: atc7, atc7, status: 'likely_current', strength: '500MG', latest: { qty: 7, days: 1 },
  }));
  const ctx = buildContext({
    med: { products },
    diagnoses: { list: [{ code: 'K74.6', displayCode: 'K74.6', name: '合成診斷', lastDate: '2026-11-25' }] },
  });
  const row = evaluateStoppStart(ctx).find((r) => r.id === 'STOPP-L6');
  assert.deepEqual(row?.drugs, ['N02BE01']);
  assert.match(row.evidence.join(' '), /僅依單方 acetaminophen 處方估算/);
});

test('同一期且用藥條文結果一致才自動採用，跨期或其中一條不同須待選', async () => {
  const crossed = await makeReport([egfr('106.38'), egfr('80'), lab('12111C', 'UACR', '50', 'mg/g')]);
  assert.equal(crossed.data.risk.kdigo.egfrStatus, 'pending');
  assert.deepEqual(crossed.data.risk.kdigo.options.map((x) => x.stage), ['G2', 'G1']);
  const sources = ['35', '36', '42'].map((value) => ({ ...egfr(value), assay_method: '健保署計算' }));
  const different = await makeReport([...sources, egfr('30'), egfr('34', '?')]);
  assert.equal(different.data.risk.kdigo.egfrStatus, 'pending');
  assert.ok(different.data.risk.kdigo.options.every((o) => o.stage === 'G3b'));
  assert.equal(new Set(different.data.risk.kdigo.options.map((o) => o.rules['START-B7'])).size, 2);
  const equivalentRows = [egfr('31'), egfr('34'), egfr('35', '?')];
  for (const [history, chronic] of [['80', 'not_shown'], ['38', 'yes'], ['<15', 'yes']]) {
    const { data } = await makeReport([...equivalentRows, egfr(history, 'mL/min', older)]);
    const { kdigo, preventInputs, ascvd } = data.risk;
    assert.equal(kdigo.egfrStatus, 'confirmed', history);
    assert.equal(kdigo.egfr.value, 31);
    assert.equal(preventInputs.egfr, 31);
    assert.deepEqual(kdigo.egfrAlternatives.map((p) => p.value), [34]);
    assert.equal(kdigo.chronic, chronic);
    assert.equal(kdigo.chronicLabSelection?.raw, chronic === 'yes' ? history : undefined);
    assert.ok(data.elderly.results.some((r) => r.id === 'START-B7'));
    assert.ok(ascvd.other.every((r) => r.key !== 'renalPending'));
  }
});

test('Cre 推算的卡片與選項只顯示一位小數，預填與 JSON 保留完整精度', async () => {
  const exact = 107.04533483249135;
  const confirmed = await makeReport([cre('0.56')], clinicPatient);
  assert.match(confirmed.html, /採用 107\.0，由 Cre 推算/);
  assert.equal(confirmed.data.risk.kdigo.egfr.value, exact);
  assert.equal(confirmed.data.risk.preventInputs.egfr, exact);
  assert.match(confirmed.html, /id="pv-egfr"[^>]*value="107\.04533483249135"/);
  const pending = await makeReport([egfr('85'), egfr('95'), cre('0.56')], clinicPatient);
  const option = pending.data.risk.kdigo.options.find((p) => p.source === 'creatinine');
  assert.equal(option.egfr, exact);
  assert.match(pending.html, /原值 0\.56 mg\/dL → eGFR 107\.0\(G1\)/);
  assert.doesNotMatch(pending.html, /eGFR 107\.0453/);
});

test('待選 eGFR 的熱圖先保留空白，個別選項附 A 期、風險及持續性預算', async () => {
  const { data, html } = await optionsReport();
  const grid = html.match(/<table class="heat" id="kdigo-heatmap">[\s\S]*?<\/table>/)?.[0];
  assert.ok(grid);
  assert.equal((grid.match(/<td /g) || []).length, 18);
  assert.doesNotMatch(grid, /●| here/);
  assert.match(html, /持續 ≥3 個月：待選擇 eGFR 後判斷/);
  assert.match(html, /分期：待選擇 eGFR 後判斷/);
  assert.deepEqual(data.risk.kdigo.options.map((o) => [o.kdigo.aStage, o.kdigo.risk, o.kdigo.chronic]), [
    ['A2', 'moderate', 'not_shown'], ['A2', 'very_high', 'yes'], ['A2', 'very_high', 'not_shown'],
  ]);
  const unavailable = await makeReport([egfr('80'), egfr('55'), lab('12111C', 'U-ACR', '3.5', '?')]);
  const { kdigo } = unavailable.data.risk;
  assert.deepEqual(kdigo.options.find((o) => o.stage === 'G2').kdigo,
    { aStage: null, risk: null, chronic: 'unknown', chronicEvidence: null });
  assert.match(unavailable.html, /data-stage-hint="A 期待確認。"/);
});

for (const [bound, rows, patient, expectedOptions] of [
  ['<90', [egfr('106.38'), egfr('<90'), cre('0.56'), lab('12111C', 'UACR', '3.5', 'mg/g')], clinicPatient, [106.38, 107.04533483249135]],
  ['≥60', [egfr('37'), egfr('39'), egfr('≥60'), egfr('38', 'mL/min', older), lab('12111C', 'UACR', '50', 'mg/g')], {}, [37, 39, 38]],
]) {
  test(`跨期界限 ${bound} 排除擬採 G 期，維持待確認且不列界限為選項`, async () => {
    const { data } = await makeReport(rows, patient);
    const { kdigo, preventInputs, ascvd } = data.risk;
    assert.equal(kdigo.egfrStatus, 'pending', bound);
    assert.equal(kdigo.egfr, null);
    assert.equal(preventInputs.egfr, null);
    assert.equal(kdigo.gStage, null);
    assert.ok(kdigo.egfrRawValues.includes(bound));
    assert.deepEqual(kdigo.options.map((o) => o.egfr), expectedOptions);
    assert.ok(!ascvd.other.some((o) => o.key === 'ckd'));
  });
}

test('相容的 eGFR 界限不否決 G1，開閉切點正確比較', async () => {
  for (const rows of [
    [egfr('106.38'), egfr('≥90')],
    [egfr('106.38'), egfr('≥90'), egfr('80', '?')],
    [egfr('106.38'), egfr('≤90'), cre('0.56')],
    [egfr('106.38'), egfr('≥90', 'mL/min', `${latest} 16:00`)],
  ]) {
    const { data } = await makeReport(rows, clinicPatient);
    assert.equal(data.risk.kdigo.egfrStatus, 'confirmed');
    assert.equal(data.risk.kdigo.gStage, 'G1');
    assert.equal(data.risk.kdigo.egfr.op, '=');
    assert.equal(data.risk.preventInputs.egfr, 106.38);
  }
  const { data: { risk } } = await makeReport([
    egfr('106.38', 'mL/min', `${latest} 08:00`), egfr('≥90', 'mL/min', `${latest} 16:00`),
  ], clinicPatient);
  assert.deepEqual([risk.kdigo.egfrStatus, risk.kdigo.gStage, risk.kdigo.egfr.op, risk.preventInputs.egfr],
    ['confirmed', 'G1', '>=', null]);
});

test('沒有可選 eGFR 時只顯示一次原始檢驗核對提示', async () => {
  const { data, html } = await makeReport([egfr('106.38', '?')]);
  assert.equal(data.risk.kdigo.egfrStatus, 'pending');
  assert.deepEqual(data.risk.kdigo.options, []);
  const card = html.split('<h3>KDIGO 慢性腎臟病分期</h3>')[1].split('<div class="riskcard">')[0];
  assert.equal((card.match(/待確認，請核對原始檢驗/g) || []).length, 1);
  assert.doesNotMatch(card, /待選擇 eGFR 後判斷|name="egfr-option"/);
  assert.match(card, /單位無法確認/);
  assert.match(card, /<table class="heat"/);
});

test('pending 順序為同日院所、同日 Cre、較舊確認值，各選項預算全部腎功能條文', async () => {
  const { data, html } = await optionsReport();
  const k = data.risk.kdigo;
  assert.equal(k.egfrStatus, 'pending');
  assert.equal(k.gStage, null);
  assert.equal(data.risk.preventInputs.egfr, null);
  assert.deepEqual(k.options.map((x) => [x.source, x.date, x.stage]), [
    ['reported', '2026-11-25', 'G2'], ['creatinine', '2026-11-25', 'G5'], ['reported', '2026-06-25', 'G3b'],
  ]);
  assert.deepEqual(k.options.map((x) => renalRules.map((id) => x.rules[id])), [
    [false, true, true, true], [true, false, false, false], [false, true, true, true],
  ]);
  for (const { rules } of k.options) assert.deepEqual(Object.keys(rules).sort(), allRenalRules);
  assert.ok(renalRules.every((id) => data.elderly.pending.some((r) => r.id === id)));
  const radios = html.match(/<input[^>]*name="egfr-option"[^>]*>/g);
  assert.equal(radios.length, 3);
  assert.ok(radios.every((x) => !x.includes('checked')));
  assert.match(html, /較舊.*2026-06-25/);
});

test('離線頁面勾選 eGFR 同步更新 KDIGO、PREVENT 及用藥條文，JSON 保持原狀', { timeout: 60000 }, async (t) => {
  const pw = loadPlaywright();
  if (!pw) { t.skip('沒有 Playwright'); return; }
  const { html, data } = await optionsReport();
  assert.equal(data.risk.kdigo.options.length, 3);
  const dir = await mkdtemp(join(tmpdir(), 'nhitw-r6-'));
  let browser;
  try {
    const file = join(dir, 'report.html');
    await writeFile(file, html);
    browser = await pw.chromium.launch();
    const page = await browser.newPage({ offline: true });
    const external = [];
    page.on('request', (r) => { if (/^https?:/.test(r.url())) external.push(r.url()); });
    await page.goto(pathToFileURL(file).href);
    const radios = page.locator('input[name="egfr-option"]');
    const cells = page.locator('#kdigo-heatmap td');
    const mark = page.locator('#kdigo-heatmap td.here');
    assert.equal(await cells.count(), 18);
    assert.equal(await mark.count(), 0);
    assert.match(await page.textContent('#kdigo-chronic'), /待選擇 eGFR 後判斷/);
    assert.match(await page.textContent('#kdigo-stage-hint'), /待選擇 eGFR 後判斷/);
    assert.equal(await page.locator('input[name="egfr-option"]:checked').count(), 0);
    assert.equal(await page.inputValue('#pv-egfr'), '');
    assert.match(await page.textContent('#kdigo-selection'), /待確認/);
    assert.equal(await page.locator('[data-egfr-original]:visible').count(), 4);
    assert.equal(await page.locator('[data-egfr-preview] [data-egfr-result]:visible').count(), 12);
    await radios.nth(0).check();
    assert.equal(await page.inputValue('#pv-egfr'), '80');
    assert.match(await page.textContent('#kdigo-selection'), /G2/);
    assert.equal(await mark.count(), 1);
    assert.equal(await mark.getAttribute('data-g'), 'G2');
    assert.equal(await mark.getAttribute('data-a'), 'A2');
    assert.equal(await mark.textContent(), '●');
    assert.equal(await page.textContent('#kdigo-risk'), '中度增加');
    assert.match(await page.textContent('#kdigo-chronic'), /未見 3 個月前的異常值/);
    assert.match(await page.textContent('#kdigo-stage-hint'), /分期依本卡採用的檢驗/);
    assert.equal(await page.getByText('依所選 eGFR：符合', { exact: true }).count(), 3);
    assert.equal(await page.locator('[data-egfr-original]:visible').count(), 0);
    assert.equal(await page.locator('[data-egfr-preview]:visible').count(), 0);
    await page.fill('#pv-sbp', '140');
    await page.check('#pv-smk-n');
    await page.click('#pv-calc');
    assert.match(await page.textContent('#pv-out'), /10 年整體心血管疾病 \d/);
    await radios.nth(1).check();
    assert.equal(Number(await page.inputValue('#pv-egfr')), data.risk.kdigo.options[1].egfr);
    assert.match(await page.textContent('#kdigo-selection'), /G5/);
    assert.equal(await mark.count(), 1);
    assert.equal(await mark.getAttribute('data-g'), 'G5');
    assert.equal(await mark.getAttribute('data-a'), 'A2');
    assert.equal(await page.textContent('#kdigo-risk'), '極高風險');
    assert.match(await page.textContent('#kdigo-chronic'), /持續 ≥3 個月[:：]是/);
    assert.match(await page.textContent('#pv-out'), /請重新計算/);
    assert.equal(await page.getByText('依所選 eGFR：符合', { exact: true }).count(), 1);
    assert.equal(await page.getByText('依所選 eGFR：不符合', { exact: true }).count(), 3);
    await radios.nth(2).check();
    assert.equal(await page.inputValue('#pv-egfr'), '35');
    assert.match(await page.textContent('#kdigo-selection'), /G3b/);
    assert.equal(await mark.count(), 1);
    assert.equal(await mark.getAttribute('data-g'), 'G3b');
    assert.equal(await mark.getAttribute('data-a'), 'A2');
    assert.deepEqual(JSON.parse(await page.textContent('#nhitw-data')), data);

    const unavailable = await makeReport([egfr('80'), egfr('55'), lab('12111C', 'U-ACR', '3.5', '?')]);
    const unavailableFile = join(dir, 'report-without-a-stage.html');
    await writeFile(unavailableFile, unavailable.html);
    await page.goto(pathToFileURL(unavailableFile).href);
    await page.locator('input[name="egfr-option"][data-g="G2"]').check();
    assert.equal(await mark.count(), 3);
    assert.equal(await page.locator('#kdigo-heatmap td.here[data-g="G2"]').count(), 3);
    assert.equal(await page.locator('#kdigo-risk').isVisible(), false);
    assert.match(await page.textContent('#kdigo-chronic'), /持續 ≥3 個月[:：]待確認/);
    assert.match(await page.textContent('#kdigo-stage-hint'), /A 期待確認/);

    const renal = await makeReport([egfr('55'), egfr('25')], { age: 70 }, dualRenalMeds);
    await writeFile(file, renal.html);
    await page.goto(pathToFileURL(file).href);
    const renalRows = ['STOPP-E2', 'STOPP-E4'].map((id) =>
      page.locator('#elderly tr[data-egfr-outcomes]').filter({ has: page.getByText(id, { exact: true }) }));
    for (const row of renalRows) assert.equal(await row.count(), 1);
    for (const [stage, outcome] of [['G3a', '不符合'], ['G4', '符合']]) {
      await page.locator(`input[name="egfr-option"][data-g="${stage}"]`).check();
      for (const row of renalRows) assert.equal(await row.locator('[data-egfr-selected]:visible').textContent(), `依所選 eGFR：${outcome}`);
    }
    assert.deepEqual(external, []);
  } finally {
    await browser?.close();
    await rm(dir, { recursive: true, force: true });
  }
});
