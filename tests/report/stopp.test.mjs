// STOPP/START v3：原文完整性與自動判斷規則
import test from 'node:test';
import assert from 'node:assert/strict';
import { STOPP_START_V3, STOPP_START_V3_SOURCE } from '../../src/report/stoppStartV3.js';
import { EVALUATED_IDS, buildContext, evaluateStoppStart } from '../../src/report/stoppRules.js';
import { analyzeMedications } from '../../src/report/medicationAnalysis.js';
import { analyzeDiagnoses } from '../../src/report/diagnosisAnalysis.js';
import { generateReport } from '../../src/report/index.js';
import { toDayNumber } from '../../src/report/util.js';
import { buildDemoSnapshot } from '../../tools/report/demoSnapshot.mjs';

const REF = toDayNumber('2025/03/25');
const ago = (n) => { const d = new Date(Date.UTC(2025, 2, 25)); d.setUTCDate(d.getUTCDate() - n); return d.toISOString().slice(0, 10).replace(/-/g, '/'); };
let r = 0;
function med(code, atc, name, ing, daysAgo, days, extra = {}) {
  return { r: ++r, hosp: 'A診所;門診;1', drug_code: code, drug_atc7_code: atc, drug_ename: name, drug_ing_name: ing, drug_date: ago(daysAgo), drug_fre: 'QD', day: days, qty: days, drug_left: 0, icd_code: extra.icd || '', icd_cname: '', ...extra };
}
function run({ meds, dx = [], egfr = null, age = 75 }) {
  const m = analyzeMedications({ medication: meds, refDay: REF });
  const diagnoses = analyzeDiagnoses({ sources: { medication: [...meds, ...dx.map(([code, d]) => ({ icd_code: code, icd_cname: code, drug_date: ago(d), hosp: 'B;門診;2' }))], chinesemed: [], surgery: [], discharge: [] } });
  const kdigo = egfr === null ? null : { egfr: { value: egfr, date: '2025-03-01' }, albuminuria: null };
  const ctx = buildContext({ med: m, diagnoses, lab: { rows: [] }, kdigo, age, refDay: REF });
  return evaluateStoppStart(ctx).map((x) => x.id);
}

test('原文 190 條（STOPP 133、START 57），每節編號連續，出處與授權完整', () => {
  assert.equal(STOPP_START_V3.length, 190);
  assert.equal(STOPP_START_V3.filter((c) => c.part === 'STOPP').length, 133);
  assert.equal(STOPP_START_V3.filter((c) => c.part === 'START').length, 57);
  assert.equal(STOPP_START_V3_SOURCE.license, 'CC BY 4.0');
  assert.match(STOPP_START_V3.find((c) => c.id === 'STOPP-D21').text, /relief of persistent hiccoughs and levomepromazine/);
});

test('每條規則都對應到原文條文', () => {
  const ids = new Set(STOPP_START_V3.map((c) => c.id));
  for (const id of EVALUATED_IDS) assert.ok(ids.has(id), id);
  assert.equal(new Set(EVALUATED_IDS).size, EVALUATED_IDS.length);
});

test('腎功能：metformin eGFR<30、NSAID eGFR<50；eGFR 足夠時不觸發', () => {
  const meds = [med('AC1', 'A10BA02', 'METFORMIN 500MG', 'Metformin', 10, 28), med('AC2', 'M01AE01', 'IBUPROFEN 400MG', 'Ibuprofen', 5, 7)];
  const ids = run({ meds, egfr: 25 });
  assert.ok(ids.includes('STOPP-E6'));
  assert.ok(ids.includes('STOPP-E4'));
  const ok = run({ meds, egfr: 70 });
  assert.ok(!ok.includes('STOPP-E6') && !ok.includes('STOPP-E4'));
});

test('苯二氮平 ≥4 週：連續 60 天觸發；重疊處方不重複計算', () => {
  const long = [med('BZ1', 'N05BA12', 'ALPRAZOLAM 0.25MG', 'Alprazolam', 56, 28), med('BZ1', 'N05BA12', 'ALPRAZOLAM 0.25MG', 'Alprazolam', 28, 28)];
  assert.ok(run({ meds: long }).includes('STOPP-D8'));
  const overlap = [med('BZ1', 'N05BA12', 'ALPRAZOLAM 0.25MG', 'Alprazolam', 20, 14), { ...med('BZ1', 'N05BA12', 'ALPRAZOLAM 0.25MG', 'Alprazolam', 19, 14), hosp: 'B藥局;藥局;3' }];
  assert.ok(!run({ meds: overlap }).includes('STOPP-D8'));
});

test('交互作用：NSAID＋warfarin、DOAC＋amiodarone；NSAID 無 PPI 觸發 START-F3', () => {
  const ids = run({ meds: [med('N1', 'M01AE01', 'IBUPROFEN', 'Ibuprofen', 3, 7), med('W1', 'B01AA03', 'WARFARIN', 'Warfarin', 10, 28), med('D1', 'B01AF01', 'RIVAROXABAN', 'Rivaroxaban', 10, 28), med('A1', 'C01BD01', 'AMIODARONE', 'Amiodarone', 10, 28)] });
  assert.ok(ids.includes('STOPP-C10'));
  assert.ok(ids.includes('STOPP-C14'));
  assert.ok(ids.includes('START-F3'));
  assert.ok(ids.includes('STOPP-A3')); // 兩種抗凝血劑
});

test('診斷相關：失智＋oxybutynin（I1、D14）；兩種抗膽鹼藥（M1）；AF 無抗凝血（START-C1）', () => {
  const ids = run({ meds: [med('O1', 'G04BD04', 'OXYBUTYNIN', 'Oxybutynin', 10, 28), med('H1', 'R06AA02', 'DIPHENHYDRAMINE', 'Diphenhydramine', 10, 28)], dx: [['F0390', 100], ['I4891', 50]] });
  for (const id of ['STOPP-I1', 'STOPP-D14', 'STOPP-M1', 'START-C1']) assert.ok(ids.includes(id), id);
});

test('需要時（PRN）鴉片類不觸發 STOPP-L2；規律使用且無緩瀉劑才觸發', () => {
  assert.ok(!run({ meds: [med('T1', 'N02AJ13', 'TRAMADOL/APAP', 'Tramadol', 3, 7, { drug_fre: 'PRN' })] }).includes('STOPP-L2'));
  assert.ok(run({ meds: [med('T1', 'N02AJ13', 'TRAMADOL/APAP', 'Tramadol', 3, 28, { drug_fre: 'BID' })] }).includes('STOPP-L2'));
});

test('報告：65 歲以上才有老人用藥區塊，並附出處與授權', async () => {
  const snap64 = buildDemoSnapshot();
  assert.equal((await generateReport(snap64, {})).html.includes('id="elderly"'), false);
  const snap = buildDemoSnapshot();
  snap.patient.age = 75;
  const { html } = await generateReport(snap, {});
  const [, section] = html.match(/<section id="elderly">([\s\S]*?)<\/section>/);
  assert.match(section, /O&#39;Mahony D, et al\./);
  assert.match(section, /doi:10\.1007\/s41999-023-00777-y/);
  assert.match(section, /CC BY 4\.0（https:\/\/creativecommons\.org\/licenses\/by\/4\.0\/）/);
  assert.match(section, /變更：由 PDF 擷取文字並修正排版/);
});

test('區塊順序：長期用藥 → 檢驗 → 管制藥品 → 流感／診斷 → 心腎風險 → 老人用藥', async () => {
  const snap = buildDemoSnapshot();
  snap.patient.age = 75;
  const { html } = await generateReport(snap, {});
  const order = ['id="meds"', 'id="labs"', 'id="controlled"', 'id="diagnoses"', 'id="risk"', 'id="elderly"'].map((k) => html.indexOf(`<section ${k}`));
  assert.ok(order.every((x) => x > 0), JSON.stringify(order));
  assert.deepEqual([...order].sort((a, b) => a - b), order);
  const nav = html.match(/<nav>[\s\S]*?<\/nav>/)[0];
  const navOrder = ['#diagnoses', '#risk', '#elderly'].map((k) => nav.indexOf(k));
  assert.deepEqual([...navOrder].sort((a, b) => a - b), navOrder);
});
