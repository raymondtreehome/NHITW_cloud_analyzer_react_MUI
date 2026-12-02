import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { URL } from 'node:url';
import { generateReport } from '../../src/report/index.js';
import { buildDemoSnapshot } from '../../src/report/demoData.js';
import { checkResponseShape } from '../../src/report/fetchStatus.js';

const now = new Date('2026-11-29T06:00:00Z');
const lastDay = '2026/11/25';
const lab = (order_code, assay_item_name, assay_value, unit_data, real_inspect_date = lastDay, assay_method = '') => ({
  order_code, assay_item_name, assay_value, unit_data, real_inspect_date, assay_method,
  hosp: '測試甲院;門診;1', consult_value: '',
});
const bil = (name, value, unit = 'mg/dL', date) => lab('09029C', name, value, unit, date);
const egfr = (value, date, method) => lab('09015C', 'eGFR', value, 'mL/min', date, method);
const acr = (value, unit, date) => lab('12111C', 'U-ACR', value, unit, date);
const pcr = (value, unit, date) => lab('09040C', 'UPCR', value, unit, date);
const liver = [lab('09038C', 'Albumin', '4', 'g/dL'), lab('08026C', 'INR', '1.2', '')];

function snapshot(rows, status = rows.length ? 'success' : 'no_data') {
  const snap = buildDemoSnapshot(now);
  snap.data.labdata.rObject = rows;
  snap.sources.labdata = { status, recordCount: rows.length };
  return snap;
}

async function report(snap) {
  const { html } = await generateReport(snap);
  const data = JSON.parse(html.match(/<script type="application\/json" id="nhitw-data">([\s\S]*?)<\/script>/)[1]);
  return { html, data, riskHtml: html.match(/<section id="risk">([\s\S]*?)<\/section>/)[1] };
}

for (const [name, score, selected] of [
  ['BILI', 7, '3.1'],
  ['T-Bili', 7, '3.1'],
  ['I-Bil', 5, '1'],
  ['D-Bil', 5, '1'],
  ['Bil(D)', 5, '1'],
  ['Total bilirubin (Direct + Indirect)', null, '3.1'],
]) {
  test(`Child-Pugh 原始列辨識：${name}`, async () => {
    const old = bil('Total bilirubin', '1', 'mg/dL', '2026/11/20');
    const { data } = await report(snapshot([...liver, old, bil(name, '3.1')]));
    const cp = data.risk.childPugh;
    assert.equal(cp.estimatedScore, score);
    assert.equal(cp.bilirubinMgDl.raw, selected);
    if (score === null) assert.match(cp.labIssues[0].issue, /無法確定是總膽紅素/);
    else assert.deepEqual(cp.labIssues, []);
  });
}

test('Child-Pugh 原始列：同日缺單位須確認，PT 秒數可排除', async () => {
  const rows = [
    bil('Total bilirubin', '0.5', ''),
    bil('Total bilirubin', '4.2', '空白空白'),
    { ...bil('Total bilirubin', '1'), hosp: '測試乙院;門診;2' },
    lab('08026C', 'PT/INR', '13', 'sec'),
  ];
  for (const entries of [rows, [...rows].reverse()]) {
    const { data } = await report(snapshot([...liver, ...entries]));
    const cp = data.risk.childPugh;
    assert.equal(cp.estimatedScore, null);
    assert.match(cp.labIssues[0].issue, /同一天.*單位.*未標/);
    assert.equal(cp.labPoints.inr, 1);
  }
  const { data } = await report(snapshot([...liver, rows[2], rows[3]]));
  assert.equal(data.risk.childPugh.estimatedScore, 5);
});

test('檢驗醫令與 ICD 異常值留白，合法醫令、ICD 與健保藥碼保持原樣', async () => {
  const id = 'A123456789';
  const dxId = 'B223456789';
  const rows = [
    lab(id, 'SYNTHETIC LAB', '1', 'U'),
    lab(id, 'SYNTHETIC LAB', '2', 'U', '2026/11/24'),
    lab('09006C', 'HbA1c', '6.7', '%'),
  ];
  const snap = snapshot(rows);
  snap.data.medication.rObject[0].icd_code = dxId;
  snap.data.medication.rObject[1].icd_code = 'E11.9';
  snap.data.medication.rObject[1].drug_code = ' AbC1234567 ';
  const [chronic, refill] = snap.data.chronicMed.rObject[0].chrDataN;
  chronic.icd9cm_code = '250.00';
  refill.icd9cm_code = dxId;
  // 合成 demo 的日期相對於現在，這裡固定在擷取日前以驗證慢箋事件。
  chronic.func_date = refill.func_date = '115/11/06';
  refill.rel_date = '115/11/25';
  const { html, data } = await report(snap);
  for (const invalid of [id, dxId]) assert.equal(html.includes(invalid), false, invalid);
  assert.ok(data.labs.some((x) => x.itemName === 'SYNTHETIC LAB' && x.orderCode === ''));
  assert.ok(data.labs.some((x) => x.orderCode === '09006C'));
  assert.ok(data.events.some((x) => x.icdCode === 'E11.9' && x.drugCode === 'AbC1234567'));
  assert.ok(data.events.some((x) => x.source === 'chronicMed' && x.icdCode === '250.00'));
  assert.ok(data.events.some((x) => x.source === 'chronicMed' && x.icdCode === ''));
  assert.ok(data.products.some((x) => x.drugCode === 'AC57777100'));
});

for (const [label, make] of [['UACR', acr], ['UPCR', pcr]]) {
  test(`KDIGO 原始列：同日 ${label} 按單位換算並採較高值，等值也可採用`, async () => {
    const rows = [make('8', 'mg/g'), make('8', 'mg/mmol')];
    for (const entries of [rows, [...rows].reverse()]) {
      const { data, riskHtml } = await report(snapshot([egfr('42'), ...entries]));
      assert.equal(data.risk.kdigo.aStage, label === 'UACR' ? 'A2' : 'A1');
      assert.equal(data.risk.kdigo.albuminuria.value, 70.72);
      assert.equal(data.risk.kdigo.albuminuria.labSelection.unit, 'mg/mmol');
      assert.equal(data.risk.kdigo.albuminuriaIssue, null);
      assert.match(riskHtml, /同日另有 1 筆/);
      assert.equal(data.elderly.results.some((x) => x.id === 'START-J1'), label === 'UACR');
    }
    const { data } = await report(snapshot([egfr('42'), make('8.84', 'mg/g'), make('1', 'mg/mmol')]));
    assert.equal(data.risk.kdigo.aStage, 'A1');
    assert.equal(data.risk.kdigo.albuminuria.value, 8.84);
    const sameUnit = await report(snapshot([egfr('42'), make('8', 'mg/g'), make('9', 'mg/g')]));
    assert.equal(sameUnit.data.risk.kdigo.albuminuria.value, 9);
  });
}

test('腎功能僅採最新日：同日一致分期可對照，跨分期則待確認', async () => {
  const snap = snapshot([egfr('<15'), egfr('80', '2026/06/25', '健保署計算')]);
  const metformin = snap.data.medication.rObject.find((r) => r.drug_atc7_code === 'A10BA02');
  metformin.drug_date = lastDay;
  const { data, riskHtml } = await report(snap);
  const { kdigo, preventInputs } = data.risk;
  assert.equal(kdigo.gStage, 'G5');
  assert.equal(kdigo.egfr.source, '院所');
  assert.equal(kdigo.egfrComparison, null);
  assert.equal(preventInputs.egfr, null);
  assert.ok(data.elderly.results.some((x) => x.id === 'STOPP-E6'));
  assert.match(riskHtml, /採用.*&lt;15.*院所/);
  assert.doesNotMatch(riskHtml, /另一來源.*80.*健保署計算/);
  snap.data.labdata.rObject[1] = egfr('13', lastDay, '健保署計算');
  const sameStage = (await report(snap)).data.risk;
  assert.equal(sameStage.kdigo.egfr.source, '健保署計算');
  assert.equal(sameStage.kdigo.egfrComparison.source, '院所');
  assert.equal(sameStage.preventInputs.egfr, 13);
  snap.data.labdata.rObject[1] = egfr('80', lastDay, '健保署計算');
  const conflict = (await report(snap)).data;
  assert.equal(conflict.risk.kdigo.egfrStatus, 'pending');
  assert.ok(conflict.elderly.pending.some((x) => x.id === 'STOPP-E6'));
  snap.data.labdata.rObject[1] = egfr('80', '2026/11/26', '健保署計算');
  const newest = (await report(snap)).data;
  assert.equal(newest.risk.preventInputs.egfr, 80);
  assert.ok(!newest.elderly.results.some((x) => x.id === 'STOPP-E6'));
});

test('檢驗來源失敗、合法空清單與個別結果不可判讀分開顯示', async () => {
  const failed = await report(snapshot([], 'failed'));
  assert.equal(failed.data.labs, null);
  assert.equal(failed.riskHtml.includes('查無'), false);
  assert.equal((failed.riskHtml.match(/檢驗資料未取得/g) || []).length, 8); // PREVENT 3、KDIGO 2、Child-Pugh 3
  assert.equal(failed.data.risk.kdigo.egfrIssue, '檢驗資料未取得');
  assert.equal(failed.data.risk.childPugh.labUnavailable, true);
  assert.match((await report(snapshot([]))).riskHtml, /查無/);

  const unknownDate = await report(snapshot([
    egfr('42', 'unknown'), acr('30', 'mg/g', '2026/11/31'),
    bil('Total bilirubin', '1', 'mg/dL', 'unknown'),
    lab('09001C', 'Total cholesterol', '190', 'mg/dL', 'unknown'),
    lab('09043C', 'HDL-C', '***', 'mg/dL'),
  ]));
  assert.equal(unknownDate.data.risk.preventInputs.egfr, null);
  assert.equal(unknownDate.data.risk.preventInputs.tcMgDl, null);
  assert.match(unknownDate.data.risk.kdigo.egfrIssue, /日期無法判讀/);
  assert.match(unknownDate.data.risk.kdigo.albuminuriaIssue, /日期無法判讀/);
  assert.match(unknownDate.data.risk.childPugh.labIssues[0].issue, /日期無法判讀/);
  assert.match(unknownDate.riskHtml, /id="pv-tc"[^>]*><\/label><span class="sub">[^<]*日期無法判讀/);
  assert.match(unknownDate.riskHtml, /id="pv-hdl"[^>]*><\/label><span class="sub">[^<]*數值無法判讀/);
  assert.match(unknownDate.riskHtml, /eGFR：[^<]*日期無法判讀/);
});

test('文件與相容性：未確認回應維持 failed，權限未列的出院病摘不要求確認 PREVENT', async () => {
  assert.match(checkResponseShape({ errorCode: 0, rObject: [] }, 'allergy'), /失敗/);
  assert.match(checkResponseShape({ rObject: [{ txt: '', img: '' }] }, 'patientsummary'), /無法辨識/);
  const snap = snapshot([]);
  snap.sources.discharge = { status: 'no_data', reason: 'not_listed', recordCount: 0 };
  const { data, riskHtml } = await report(snap);
  assert.deepEqual(data.risk.ascvd.incompleteSources, []);
  assert.equal(riskHtml.includes('id="pv-confirm"'), false);
  const doc = readFileSync(new URL('../../docs/report/NHITW-DATA-SCHEMA.md', import.meta.url), 'utf8');
  assert.match(doc, /未確認事項/);
  assert.match(doc, /errorCode: 0.*空清單.*摘要.*failed/);
  assert.match(doc, /not_listed.*PREVENT.*HTTP/);
});
