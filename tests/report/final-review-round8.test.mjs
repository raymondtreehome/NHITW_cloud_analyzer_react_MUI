import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { URL } from 'node:url';
import { generateReport } from '../../src/report/index.js';
import { buildDemoSnapshot } from '../../src/report/demoData.js';
import { analyzeLabs } from '../../src/report/labAnalysis.js';

const now = new Date('2026-11-29T06:00:00Z');
const current = '2026/11/25';
const older = '2026/06/25';
const lab = (order_code, assay_item_name, assay_value, unit_data, extra = {}) => ({
  order_code, assay_item_name, assay_value, unit_data, real_inspect_date: current,
  hosp: '甲院;門診;1', consult_value: '', ...extra,
});
const egfr = (value, extra) => lab('09015C', 'eGFR', value, 'mL/min', extra);
const cre = (extra) => lab('09015C', 'Creatinine(B)', '5', 'mg/dL', extra);
const ldl = (value, extra) => lab('09044C', 'LDL-C', value, 'mg/dL', extra);
const acr = (value, extra) => lab('12111C', 'U-ACR', value, 'mg/g', extra);
const k = (value, extra) => lab('09022C', 'K', value, 'mmol/L', extra);
const cpLab = (name, value, extra) => lab('09029C', name, value, 'mg/dL', extra);

async function report(rows, meds = []) {
  const snap = buildDemoSnapshot(now);
  snap.data.labdata.rObject = rows;
  snap.sources.labdata.recordCount = rows.length;
  snap.data.medication.rObject.find((r) => r.drug_atc7_code === 'A10BA02').drug_date = current;
  for (const [name, atc, icd] of meds) {
    snap.data.medication.rObject.push({
      r: 900 + snap.data.medication.rObject.length, drug_code: name, drug_ename: name,
      drug_atc7_code: atc, drug_date: current, day: 28, icd_code: icd,
    });
  }
  const { html } = await generateReport(snap);
  const data = JSON.parse(html.match(/<script type="application\/json" id="nhitw-data">([\s\S]*?)<\/script>/)[1]);
  return { html, data };
}

test('Cre 排除連寫尿液、CSF 及其他非血液，缺檢體或一般詞仍可推算', async () => {
  const fixture = JSON.parse(readFileSync(new URL('../test_data/Fake_Data_250402.json', import.meta.url)));
  const urine = fixture.lab.rObject.find((r) => r.order_code === '09016C' && r.assay_item_name === 'Creatinine(U)' && r.assay_value === '61.4');
  assert.ok(urine);
  for (const excluded of [
    cre({ order_name: 'Serum creatinine', inspect_mode: '２４ｈＵｒｉｎｅ' }),
    cre({ inspect_mode: 'CSF' }),
    cre({ assay_item_name: 'Creatinine (UCr)', inspect_mode: 'Serum' }),
    { ...urine, real_inspect_date: current },
    cre({ order_name: 'Creatinine (腦脊髓液)' }),
    cre({ assay_method: 'Dialysate' }),
    cre({ assay_method: 'Pleural fluid', inspect_mode: 'Plasma' }),
    cre({ inspect_mode: '腹水' }),
  ]) {
    const { data } = await report([egfr('80', { real_inspect_date: older }), excluded]);
    assert.equal(data.risk.kdigo.egfrDate, '2026-06-25', JSON.stringify(excluded));
    assert.equal(data.risk.preventInputs.egfr, 80);
    assert.ok(!data.elderly.results.some((r) => r.id === 'STOPP-E6'));
    const pending = await report([egfr('80', { unit_data: 'U' }), excluded]);
    assert.deepEqual(pending.data.risk.kdigo.options, []);
  }
  for (const allowed of [
    cre({ inspect_mode: '' }),
    cre({ order_code: 'LOCAL-CRE', inspect_mode: '未載明' }),
    cre({ order_code: 'LOCAL-CRE', order_name: 'Creatinine, Uric acid and BUN', assay_method: 'BUN / Uric acid panel' }),
  ]) {
    assert.equal((await report([allowed])).data.risk.kdigo.egfr?.origin, 'creatinine');
  }
  for (const name of ['Uric acid', 'BUN']) {
    assert.equal((await report([lab('LOCAL', name, '5', 'mg/dL')])).data.risk.kdigo.egfrStatus, 'none');
  }
});

test('最新 LDL 全不可判讀附日期待確認，查無與舊值分開', async () => {
  const olderHigh = ldl('210', { real_inspect_date: older });
  for (const rows of [[ldl('***')], [olderHigh, ldl('***'), ldl('AB12345678')]]) {
    const { html, data } = await report(rows);
    const status = data.risk.ascvd.other.find((x) => x.key === 'ldl190');
    assert.equal(status?.status, 'pending');
    assert.equal(status.date, '2026-11-25');
    assert.match(html, /LDL-C ≥ 190 mg\/dL 待確認.*2026-11-25/);
    assert.doesNotMatch(html, /AB12345678/);
  }
  const { data } = await report([]);
  assert.ok(!data.risk.ascvd.other.some((x) => x.key === 'ldl190'));
});

test('脂質高低使用已核對單位的院所參考區間，未知區間保留無高低', async () => {
  for (const [value, unit, ref, status] of [
    ['5.5', 'mmol/L', '[0][2.6]', 'high'],
    ['5.5', 'mmol/L', '0–2.6 mmol/L', 'high'],
    ['5.5', 'mmol/L', '<2.6 mmol/L', 'high'],
    ['5.5', 'mmol/L', '[0][100]', 'high'],
    ['212.685', 'mg/dL', '[0][2.6 mmol/L]', 'high'],
    ['2', 'mmol/L', '[0][2.6]', 'normal'],
    ['5.5', 'mmol/L', '[0][15]', 'unknown'],
    ['5.5', 'mmol/L', '[0][120 U/L]', 'unknown'],
  ]) {
    const { data } = await report([ldl(value, { unit_data: unit, consult_value: ref })]);
    assert.equal(data.labs.find((x) => x.orderCode === '09044C').latest.status, status, ref);
    if (status === 'high') assert.match(data.risk.ascvd.other.find((x) => x.key === 'ldl190').label, /212\.685/);
  }
  const tc = analyzeLabs({ labdata: [lab('09001C', 'Cholesterol', '6', 'mmol/L', { consult_value: '[0][200]' })] });
  assert.equal(tc.priority[0].latest.status, 'high');
  const other = analyzeLabs({ labdata: [
    lab('09043C', 'HDL-C', '57', 'mg/dL', { consult_value: '[][男＜40/女＜50]' }),
    lab('12015C', 'CRP', '4', 'mg/L', { consult_value: '[0][0.5 mg/dL]' }),
    lab('12015C', 'CRP', '6', 'mg/L', { consult_value: '[0][5]' }),
  ] });
  assert.equal(other.priority[0].latest.status, 'normal');
  assert.deepEqual(other.others[0].points.map((p) => p.status), ['normal', 'high']);
});

test('KDIGO 和 START 採同日較高 UACR 並一致判持續，來源包含原值與同日筆數', async () => {
  const rows = [egfr('80'), acr('45'), acr('60', { hosp: '乙院;門診;2' }), acr('50', { real_inspect_date: older })];
  for (const order of [rows, [...rows].reverse()]) {
    const { html, data } = await report(order);
    const { kdigo } = data.risk;
    assert.deepEqual([kdigo.meetsCkdByLab, kdigo.chronic, kdigo.aStage, kdigo.albuminuria.value], [true, 'yes', 'A2', 60]);
    assert.deepEqual(kdigo.albuminuria.labSelection, { hosp: '乙院', date: '2026-11-25', raw: '60', unit: 'mg/g', sameDayOtherCount: 1 });
    assert.equal(kdigo.chronicLabSelection.raw, '50');
    const j1 = data.elderly.results.find((x) => x.id === 'START-J1');
    assert.ok(j1.labSelections.some((p) => p.raw === '60' && p.hosp === '乙院'));
    assert.match(html, /同日另有 1 筆/);
  }
});

test('代表值優先採檢時間，無時間依法選高鉀、低鈉、低 eGFR 與 Child-Pugh 較不利值', async () => {
  const acei = [['TEST ACEI', 'C09AA01', 'I10'], ['TEST SSRI', 'N06AB06', 'F32.9']];
  const fromEarly = { real_inspect_date: `${current} 08:00`, hosp: '甲院;門診;1' };
  const fromLate = { real_inspect_date: `${current} 10:00`, hosp: '乙院;門診;2' };
  const pick = await report([k('4.1'), k('5.8', { hosp: '乙院;門診;2' }), ldl('180'), ldl('210', { hosp: '乙院;門診;2' }),
    egfr('30'), egfr('34'), lab('09021C', 'Na', '128', 'mmol/L'), lab('09021C', 'Na', '135', 'mmol/L')], acei);
  assert.equal(pick.data.elderly.results.find((r) => r.id === 'STOPP-B12')?.labSelections[0].raw, '5.8');
  assert.equal(pick.data.elderly.results.find((r) => r.id === 'STOPP-D6')?.labSelections[0].raw, '128');
  assert.equal(pick.data.risk.ascvd.other.find((x) => x.key === 'ldl190')?.labSelection.hosp, '乙院');
  assert.equal(pick.data.risk.preventInputs.egfr, 30);

  const timed = await report([k('5.8', fromEarly), k('4.1', fromLate), ldl('210', fromEarly), ldl('180', fromLate),
    egfr('30', fromEarly), egfr('34', fromLate), acr('125', fromEarly), acr('70', fromLate),
    cpLab('Total bilirubin', '1', fromLate), cpLab('Total bilirubin', '4', fromEarly),
    lab('09038C', 'Albumin', '2.7', 'g/dL'), lab('09038C', 'Albumin', '4', 'g/dL'),
    lab('08026C', 'INR', '1.2', ''), lab('08026C', 'INR', '2.4', '')], acei);
  assert.ok(![...timed.data.elderly.results, ...timed.data.elderly.pending].some((r) => r.id === 'STOPP-B12'));
  assert.ok(!timed.data.risk.ascvd.other.some((r) => r.key === 'ldl190'));
  assert.equal(timed.data.risk.kdigo.egfr.labSelection.hosp, '乙院');
  assert.equal(timed.data.risk.kdigo.egfr.value, 34);
  assert.equal(timed.data.risk.kdigo.albuminuria.value, 70);
  assert.deepEqual(timed.data.risk.childPugh.labPoints, { bilirubin: 1, albumin: 3, inr: 3 });
  assert.equal(timed.data.risk.childPugh.bilirubinMgDl.labSelection.sameDayOtherCount, 1);
  const lowK = await report([k('4.1'), k('2.8')], [['TEST THIAZIDE', 'C03AA03', 'I10']]);
  assert.equal(lowK.data.elderly.results.find((r) => r.id === 'STOPP-B9')?.labSelections[0].raw, '2.8');
});

test('完整列去重保留缺項目名的 Total 與 Direct，完全相同的 K 只保留一次', async () => {
  const total = cpLab(undefined, '1', { order_name: 'Total bilirubin' });
  const direct = cpLab(undefined, '1', { order_name: 'Direct bilirubin' });
  const first = k('5.8', { r: 18 });
  const reordered = Object.fromEntries(Object.entries(first).reverse());
  const rows = [total, direct, first, reordered, { ...first, consult_value: '[3.5][5.9]' }];
  const { html, data } = await report(rows);
  const history = html.match(/<table id="hist-lab"[\s\S]*?<\/table>/)[0];
  assert.match(history, />Total bilirubin</);
  assert.match(history, />Direct bilirubin</);
  const points = data.labs.find((s) => s.orderCode === '09022C').points;
  assert.deepEqual(points.map((p) => p.value), ['5.8', '5.8']);
  assert.notEqual(points[0].reference, points[1].reference);
});
