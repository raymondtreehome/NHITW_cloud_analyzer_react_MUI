import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { URL } from 'node:url';
import { generateReport } from '../../src/report/index.js';
import { buildDemoSnapshot } from '../../src/report/demoData.js';

const now = new Date('2026-11-29T06:00:00Z');
const latest = '2026/11/25';
const older = '2026/06/25';
const lab = (order_code, assay_item_name, assay_value, unit_data, real_inspect_date = latest, assay_method = '') => ({
  order_code, assay_item_name, assay_value, unit_data, real_inspect_date, assay_method,
  hosp: '測試院所;門診;1', consult_value: '',
});
const egfr = (value, name = 'eGFR', unit = 'mL/min/1.73 m²', date, method) => lab('09015C', name, value, unit, date, method);
const oldEgfr = egfr('80', 'eGFR', 'mL/min', older, '健保署計算');

async function render(rows, edit = () => {}) {
  const snap = buildDemoSnapshot(now);
  snap.data.labdata.rObject = rows;
  snap.sources.labdata.recordCount = rows.length;
  const metformin = snap.data.medication.rObject.find((r) => r.drug_atc7_code === 'A10BA02');
  metformin.drug_date = latest;
  edit(snap);
  const { html } = await generateReport(snap);
  const data = JSON.parse(html.match(/<script type="application\/json" id="nhitw-data">([\s\S]*?)<\/script>/)[1]);
  const riskHtml = html.match(/<section id="risk">([\s\S]*?)<\/section>/)[1];
  return { html, data, riskHtml };
}

test('檢驗醫令遮舊式與新式證號，保留院所碼及藥碼與過敏藥名', async () => {
  const fixture = JSON.parse(readFileSync(new URL('../test_data/demoPatient_on_NHIcloud2_240414.json', import.meta.url), 'utf8'));
  const rows = fixture.lab.rObject.filter((r) => r.order_code === 'FSTN-HCV');
  assert.equal(rows.length, 5);
  const cases = [
    ['AB12345678', '舊式居留證案例'],
    ['cd23456789', '小寫舊式居留證案例'],
    ['A123456789', '新式證號案例'],
    ['eyJsynthetic.fakeclaims.fakesignature', '合成憑證案例'],
    ['Local_X-1.2', '院所碼案例'],
  ];
  for (const [code, name] of cases) {
    rows.push(lab(code, name, '5', 'U'), lab(code, name, '6', 'U', '2026/11/26'));
  }
  const { html, data } = await render(rows, (snap) => {
    snap.data.allergy.rObject[0].drug_name = 'SOLID AC57777100';
  });
  const history = html.match(/<table id="hist-lab"[\s\S]*?<\/table>/)[0];
  const htmlUpper = html.toUpperCase();
  const dataUpper = JSON.stringify(data).toUpperCase();
  for (const [code, name] of cases.slice(0, -1)) {
    assert.equal(htmlUpper.includes(code.toUpperCase()), false, code);
    assert.equal(dataUpper.includes(code.toUpperCase()), false, code);
    assert.equal(data.labs.find((x) => x.itemName === name)?.orderCode, '');
  }
  assert.match(history, /<td>FSTN-HCV<\/td>\s*<td>C型肝炎抗體快篩<\/td>/);
  assert.equal(data.labs.find((x) => x.itemName === '院所碼案例')?.orderCode, 'LOCAL_X-1.2');
  assert.ok(data.products.some((x) => x.drugCode === 'AC57777100'));
  assert.ok(data.events.some((x) => x.drugCode === 'AC57777100'));
  assert.ok(data.allergy.records.some((r) => r.drugNames.includes('SOLID AC57777100') && r.matchKeys.includes('SOLIDAC57777100')));
});

async function assertNewEgfr(name, unit) {
  const { data, riskHtml } = await render([egfr('12', name, unit), oldEgfr]);
  assert.equal(data.risk.kdigo.egfr.value, 12, `${name} / ${unit}`);
  assert.equal(data.risk.kdigo.gStage, 'G5');
  assert.equal(data.risk.kdigo.egfrComparison, null);
  assert.equal(data.risk.kdigo.egfrStatus, 'confirmed');
  assert.equal(data.risk.preventInputs.egfr, 12);
  assert.ok(data.elderly.results.some((x) => x.id === 'STOPP-E6'));
  assert.match(riskHtml, /採用 12（2026-11-25，院所）/);
}

test('eGFR 名稱含不同分隔符時採用最新值並保留 STOPP-E6', async () => {
  for (const name of ['eGFR_CKD-EPI', 'eGFR-MDRD', 'eGFR(CKD-EPI)', 'Estimated GFR']) {
    await assertNewEgfr(name, 'mL/min/1.73 m²');
  }
});

test('eGFR 明確等價的單位採用最新值並保留 STOPP-E6', async () => {
  for (const unit of ['mL/min/(1.73 m²)', 'mL/min/1.73m2', 'mL/min/1.73 m²', 'ml/min/1.73m^2', 'ml/min/1']) {
    await assertNewEgfr('eGFR', unit);
  }
});

test('較新疑似 eGFR 無法確認時保留當日原值，相關用藥條文待確認', async () => {
  const rows = [egfr('12', 'eGFR', 'U'), oldEgfr, lab('12111C', 'U-ACR', '50', 'mg/g')];
  const { html, data, riskHtml } = await render(rows, (snap) => {
    snap.data.medication.rObject.push({
      r: 900, drug_code: 'AC00000100', drug_ename: 'TEST WARFARIN', drug_atc7_code: 'B01AA03',
      drug_ing_name: 'Warfarin', drug_date: latest, day: 28, icd_code: 'I48.0',
    });
    snap.data.discharge.rObject.push({ icd_code: 'I50.9', out_date: latest });
    snap.sources.discharge = { status: 'success', recordCount: 1 };
  });
  assert.equal(data.risk.kdigo.egfr, null);
  assert.equal(data.risk.kdigo.egfrStatus, 'pending');
  assert.equal(data.risk.kdigo.egfrDate, '2026-11-25');
  assert.deepEqual(data.risk.kdigo.egfrRawValues, ['12']);
  assert.match(riskHtml, /eGFR：待確認（2026-11-25，原值 12）。單位無法確認/);
  assert.equal(data.risk.preventInputs.egfr, null);
  for (const id of ['STOPP-E6', 'STOPP-C11', 'START-B7', 'START-J1']) {
    assert.ok(!data.elderly.results.some((x) => x.id === id), id);
    assert.ok(data.elderly.pending.some((x) => x.id === id && x.evidence.some((e) => e.includes('請確認腎功能'))), id);
    assert.match(html, new RegExp(`待確認</span><div class="sub">${id}</div>`));
  }

  // 較舊的疑似列與擷取日之後的列都不會攔住已確認的最新值。
  const current = await render([egfr('12'), egfr('80', 'eGFR', 'U', older), egfr('80', 'eGFR', 'U', '2026/11/30')]);
  assert.equal(current.data.risk.kdigo.egfrStatus, 'confirmed');
  assert.ok(current.data.elderly.results.some((x) => x.id === 'STOPP-E6'));
  assert.deepEqual(current.data.elderly.pending, []);

  const mixedItem = await render([egfr('12', 'eGFR/Ccr'), oldEgfr]);
  assert.equal(mixedItem.data.risk.kdigo.egfrDate, '2026-11-25');
  assert.match(mixedItem.riskHtml, /項目無法確認/);

  const creatinine = await render([egfr('1.2', 'Creatinine/eGFR', 'mg/dL'), oldEgfr]);
  assert.equal(creatinine.data.risk.kdigo.egfrStatus, 'pending');
  assert.equal(creatinine.data.risk.preventInputs.egfr, null);
  assert.ok(creatinine.data.elderly.pending.some((x) => x.id === 'STOPP-E6'));
  assert.deepEqual(creatinine.data.risk.kdigo.options.map((x) => [x.egfr, x.older]), [[80, true]]);

  const rawText = await render([egfr('未確認 A123456789', 'eGFR', 'U'), oldEgfr]);
  assert.equal(rawText.html.includes('A123456789'), false);
  assert.deepEqual(rawText.data.risk.kdigo.egfrRawValues, ['無法判讀']);
});
