import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { URL } from 'node:url';
import { generateReport } from '../../src/report/index.js';
import { buildDemoSnapshot } from '../../src/report/demoData.js';
import { normalizeIcd } from '../../src/report/fluRiskRules.js';

const now = new Date('2026-11-29T06:00:00Z');
const latest = '2026/11/25';
const lab = (order_code, assay_item_name, assay_value, unit_data, real_inspect_date = latest, assay_method = '') => ({
  order_code, assay_item_name, assay_value, unit_data, real_inspect_date, assay_method,
  hosp: '測試院所;門診;1', consult_value: '',
});
const egfr = (value, date, method) => lab('09015C', 'eGFR', value, 'mL/min/1.73 m²', date, method);
const acr = (value, unit, date) => lab('12111C', 'U-ACR', value, unit, date);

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
  const history = html.match(/<table id="hist-lab"[\s\S]*?<\/table>/)[0];
  return { data, riskHtml, history };
}

test('醫令保留 FSTN-HCV 原始快篩列和合法院所代碼，證號形狀留白', async () => {
  const file = new URL('../test_data/demoPatient_on_NHIcloud2_240414.json', import.meta.url);
  const rows = JSON.parse(readFileSync(file, 'utf8')).lab.rObject.filter((r) => r.order_code === 'FSTN-HCV');
  assert.equal(rows.length, 5);
  const id = 'A123456789';
  const custom = (code, value, date) => lab(code, 'SYNTHETIC LAB', value, 'U', date);
  const { history, data } = await render([
    ...rows, custom('Local_X-1.2', '3', latest), custom('Local_X-1.2', '4', '2026/11/26'),
    custom(id, '5', latest), custom(id, '6', '2026/11/26'),
    custom('Local/Invalid', '8', latest),
    { ...lab('Local.N', ' ', '1', 'U'), order_name: '項目名稱 A223456789' },
  ]);
  assert.equal((history.match(/<td>FSTN-HCV<\/td>\s*<td>C型肝炎抗體快篩<\/td>/g) || []).length, 5);
  assert.ok(data.labs.some((x) => x.orderCode === 'LOCAL_X-1.2'));
  assert.ok(data.labs.some((x) => x.orderCode === '' && x.itemName === 'SYNTHETIC LAB'));
  assert.equal(history.includes('Local/Invalid'), false);
  assert.equal(history.includes(id), false);
  assert.equal(JSON.stringify(data).includes(id), false);
  assert.match(history, /項目名稱 A22\*{4}789/);
  assert.equal(history.includes('A223456789'), false);
});

test('ICD-10-CM 字母及慢箋 ICD-9 合法代碼仍可輸出', async () => {
  const { data } = await render([egfr('80')], (snap) => {
    snap.data.medication.rObject[0].icd_code = 'C4A.9';
    snap.data.medication.rObject[1].icd_code = 'S52.521A';
    const [original, refill] = snap.data.chronicMed.rObject[0].chrDataN;
    original.icd9cm_code = '250.00';
    original.func_date = refill.func_date = '115/11/06';
    refill.rel_date = '115/11/25';
  });
  assert.equal(normalizeIcd('C4A.9'), 'C4A9');
  assert.equal(normalizeIcd('S52.521A'), 'S52521A');
  assert.ok(data.events.some((x) => x.icdCode === 'C4A.9'));
  assert.ok(data.events.some((x) => x.icdCode === 'S52.521A'));
  assert.ok(data.events.some((x) => x.source === 'chronicMed' && x.icdCode === '250.00'));
});

test('同日 UACR 以十進位換算判等，兩種列序均保留 A2 與 START-J1', async () => {
  const values = [acr('3.4', 'mg/mmol'), { ...acr('30.056', 'mg/g'), hosp: '測試乙院;門診;2' }];
  for (const rows of [values, [...values].reverse()]) {
    const { data } = await render([egfr('42'), ...rows]);
    assert.equal(data.risk.kdigo.aStage, 'A2');
    assert.equal(data.risk.kdigo.albuminuria.value, 30.056);
    assert.equal(data.risk.kdigo.albuminuriaIssue, null);
    assert.ok(data.elderly.results.some((x) => x.id === 'START-J1'));
  }
  const distinct = await render([egfr('42'), acr('29.999999999', 'mg/g'), acr('30', 'mg/g')]);
  assert.equal(distinct.data.risk.kdigo.aStage, 'A2');
  assert.equal(distinct.data.risk.kdigo.albuminuria.value, 30);
  assert.ok(distinct.data.elderly.results.some((x) => x.id === 'START-J1'));
});

test('腎功能先核對項目及單位，混寫候選待確認，明確 Cre 可推算', async () => {
  const old = egfr('80', '2026/06/25', '健保署計算');
  for (const unit of ['mg/dL', 'µmol/L']) {
    const mixed = lab('09015C', 'Creatinine/eGFR', '1.2', unit);
    const { data, riskHtml } = await render([mixed, old, lab('09015C', 'Creatinine', '1.3', 'mg/dL')]);
    assert.equal(data.risk.kdigo.egfrStatus, 'pending');
    assert.equal(data.risk.kdigo.gStage, null);
    assert.equal(data.risk.kdigo.egfr, null);
    assert.equal(data.risk.kdigo.egfrComparison, null);
    assert.equal(data.risk.preventInputs.egfr, null);
    assert.deepEqual(data.risk.kdigo.options.map((x) => x.source), ['creatinine', 'reported']);
    assert.equal(data.risk.kdigo.options[1].egfr, 80);
    assert.ok(!data.elderly.results.some((x) => x.id === 'STOPP-E6'));
    assert.match(riskHtml, /eGFR.*可能是 Cre/);
  }
  for (const [name, unit, issue] of [['eGFR', '', /未標單位/], ['未知檢驗', 'mL/min', /項目無法確認/], ['Creatinine', 'mL/min', /eGFR：查無/]]) {
    const { data, riskHtml } = await render([lab('09015C', name, '12', unit)]);
    assert.equal(data.risk.kdigo.egfr, null);
    assert.equal(data.risk.kdigo.gStage, null);
    assert.equal(data.risk.preventInputs.egfr, null);
    assert.match(riskHtml, issue);
    assert.ok(!data.elderly.results.some((x) => x.id === 'STOPP-E6'));
  }
});

test('日期不明的同類檢驗保留提示，已知日期的低 eGFR 仍觸發 STOPP-E6', async () => {
  const undated = { ...egfr('80', 'unknown'), recipe_date: '2026/07/01' };
  const { data, riskHtml } = await render([
    egfr('<15'), undated, acr('30', 'mg/g'), acr('20', 'mg/g', 'unknown'),
  ]);
  assert.equal(data.risk.kdigo.egfr.date, '2026-11-25');
  assert.equal(data.risk.kdigo.egfr.op, '<');
  assert.equal(data.risk.kdigo.gStage, 'G5');
  assert.equal(data.risk.kdigo.aStage, 'A2');
  assert.equal(data.risk.preventInputs.egfr, null);
  assert.ok(data.elderly.results.some((x) => x.id === 'STOPP-E6'));
  assert.match(riskHtml, /採用 &lt;15（2026-11-25，院所）/);
  assert.match(riskHtml, /另有 1 筆 eGFR 檢驗日期無法判定/);
  assert.match(riskHtml, /另有 1 筆 UACR 檢驗日期無法判定/);
});
