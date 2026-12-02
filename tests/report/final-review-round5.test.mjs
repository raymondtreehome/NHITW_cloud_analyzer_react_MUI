import test from 'node:test';
import assert from 'node:assert/strict';
import { generateReport } from '../../src/report/index.js';
import { buildDemoSnapshot } from '../../src/report/demoData.js';
import { labResultText } from '../../src/report/util.js';

const now = new Date('2026-11-29T06:00:00Z');
const latest = '2026/11/25';
const lab = (order_code, assay_item_name, assay_value, unit_data, real_inspect_date = latest, hosp = '甲院;門診;1') => ({
  order_code, assay_item_name, assay_value, unit_data, real_inspect_date, hosp, consult_value: '',
});
const egfr = (value, unit = 'mL/min', date, hosp) => lab('09015C', 'eGFR', value, unit, date, hosp);
const acr = (value, date) => lab('12111C', 'U-ACR', value, 'mg/g', date);
const bil = (name, value, date) => lab('09029C', name, value, 'mg/dL', date);
const renalRules = ['STOPP-E6', 'STOPP-C11', 'START-B7', 'START-J1'];

async function render(rows, edit = () => {}) {
  const snap = buildDemoSnapshot(now);
  snap.data.labdata.rObject = rows;
  snap.sources.labdata.recordCount = rows.length;
  snap.data.medication.rObject.find((r) => r.drug_atc7_code === 'A10BA02').drug_date = latest;
  edit(snap);
  const { html } = await generateReport(snap);
  const data = JSON.parse(html.match(/<script type="application\/json" id="nhitw-data">([\s\S]*?)<\/script>/)[1]);
  const riskHtml = html.match(/<section id="risk">([\s\S]*?)<\/section>/)[1];
  const elderlyHtml = html.match(/<section id="elderly">([\s\S]*?)<\/section>/)[1];
  return { html, data, riskHtml, elderlyHtml };
}

function withRenalRules(snap) {
  snap.data.medication.rObject.push({
    r: 900, drug_code: 'AC00000100', drug_ename: 'TEST WARFARIN', drug_atc7_code: 'B01AA03',
    drug_ing_name: 'Warfarin', drug_date: latest, day: 28, icd_code: 'I48.0',
  });
  snap.data.discharge.rObject.push({ icd_code: 'I50.9', out_date: latest });
  snap.sources.discharge = { status: 'success', recordCount: 1 };
}

function assertPending({ data, elderlyHtml }, ids) {
  for (const id of ids) {
    assert.ok(!data.elderly.results.some((x) => x.id === id), id);
    assert.ok(data.elderly.pending.some((x) => x.id === id), id);
    assert.match(elderlyHtml, new RegExp(`待確認</span><div class="sub">${id}</div>`));
  }
}

test('同日有一筆疑似 eGFR 時兩種列序均待確認，四條用藥規則保留', async () => {
  const rows = [egfr('12', ''), egfr('80', 'mL/min', latest, '乙院;門診;2')];
  for (const ordered of [rows, [...rows].reverse()]) {
    const out = await render([...ordered, acr('50'), acr('50', '2026/06/25')], withRenalRules);
    const { kdigo, preventInputs } = out.data.risk;
    assert.equal(kdigo.egfrStatus, 'pending');
    assert.equal(kdigo.egfrDate, '2026-11-25');
    assert.deepEqual(kdigo.egfrRawValues, ['12', '80']);
    assert.deepEqual([kdigo.egfr, kdigo.gStage, kdigo.aStage, kdigo.risk, kdigo.chronic], [null, null, null, null, 'unknown']);
    assert.equal(preventInputs.egfr, null);
    assert.match(out.riskHtml, /2026-11-25[^<]*12、80/);
    assertPending(out, renalRules);
  }
});

test('單筆缺單位與完全無 eGFR 都保留 metformin 的待確認條文', async () => {
  for (const [rows, status] of [[[egfr('12', '')], 'pending'], [[], 'none']]) {
    const out = await render(rows);
    assert.equal(out.data.risk.kdigo.egfrStatus, status);
    assertPending(out, ['STOPP-E6']);
    assert.doesNotMatch(out.elderlyHtml, /未發現符合項目/);
  }
  const failed = await render([], (snap) => { snap.sources.labdata = { status: 'failed', httpStatus: 500 }; });
  assert.equal(failed.data.risk.kdigo.egfrStatus, 'none');
  assert.match(failed.riskHtml, /檢驗資料未取得/);
  assertPending(failed, ['STOPP-E6']);
});

test('同日跨分期、值域跨分期或用藥門檻結果不同時待確認，保留全部原值', async () => {
  for (const rows of [[egfr('12'), egfr('80')], [egfr('>60')]]) {
    const out = await render(rows);
    assert.equal(out.data.risk.kdigo.egfrStatus, 'pending');
    assert.equal(out.data.risk.kdigo.gStage, null);
    assertPending(out, ['STOPP-E6']);
  }
  const conflict = await render([egfr('30'), egfr('34')], withRenalRules);
  assert.equal(conflict.data.risk.kdigo.egfrStatus, 'pending');
  assert.deepEqual(conflict.data.risk.kdigo.egfrRawValues, ['30', '34']);
  assert.equal(conflict.data.risk.preventInputs.egfr, null);
  assertPending(conflict, ['START-B7']);
  assert.deepEqual(conflict.data.risk.kdigo.options.map((o) => [o.stage, o.rules['START-B7']]), [
    ['G3b', false], ['G3b', true],
  ]);

  const confirmed = await render([egfr('31'), egfr('34')], withRenalRules);
  assert.equal(confirmed.data.risk.kdigo.egfrStatus, 'confirmed');
  assert.equal(confirmed.data.risk.kdigo.gStage, 'G3b');
  assert.deepEqual(confirmed.data.risk.kdigo.egfrRawValues, ['31', '34']);
  assert.equal(confirmed.data.risk.preventInputs.egfr, 31);
  assert.ok(confirmed.data.elderly.results.some((r) => r.id === 'START-B7'));
});

test('ASCVD 與 KDIGO 共用最新日狀態，仍保留依診斷碼的 CKD 提示', async () => {
  const history = [egfr('14', 'mL/min', '2026/02/20'), egfr('12', 'mL/min', '2026/06/25')];
  const confirmed = await render(history);
  assert.ok(confirmed.data.risk.ascvd.other.some((x) => /G5.*2026-06-25/.test(x.label)));
  const out = await render([...history, egfr('80', 'U')], (snap) => {
    snap.data.medication.rObject[0].icd_code = 'N18.3';
  });
  assert.equal(out.data.risk.kdigo.egfrStatus, 'pending');
  assert.equal(out.data.risk.kdigo.egfr, null);
  assert.doesNotMatch(out.riskHtml, /慢性腎臟病 G5/);
  assert.match(out.riskHtml, /腎功能待確認[（(]2026-11-25/);
  assert.ok(out.data.risk.ascvd.other.some((x) => x.status === 'pending' && x.date === '2026-11-25'));
  assert.ok(out.data.risk.ascvd.other.some((x) => x.basis === 'dx' && x.key === 'ckd'));
});

test('eGFR、一般檢驗與 Child-Pugh 結果拒絕證號原文，過敏及藥碼保留', async () => {
  const arc = 'AB12345678';
  const rows = [
    egfr(arc, 'U'), egfr('80', 'mL/min', '2026/06/25'), lab('09006C', 'HbA1c', arc, '%'),
    bil('Total bilirubin', arc), lab('09038C', 'Albumin', '4', 'g/dL'), lab('08026C', 'INR', '1.2', ''),
  ];
  const { html, data } = await render(rows, (snap) => { snap.data.allergy.rObject[0].drug_name = 'SOLID AC57777100'; });
  assert.equal(html.includes(arc), false);
  assert.deepEqual(data.risk.kdigo.egfrRawValues, ['無法判讀']);
  assert.equal(data.labs.find((x) => x.orderCode === '09006C')?.latest.value, '無法判讀');
  assert.equal(data.risk.childPugh.bilirubinMgDl.raw, '無法判讀');
  assert.ok(data.events.some((x) => x.drugCode === 'AC57777100'));
  assert.ok(data.allergy.records.some((x) => x.matchKeys.includes('SOLIDAC57777100')));
  const symbols = ['陰性', '陽性', '弱陽性', 'Negative', 'Positive', 'Reactive', 'Non-reactive', 'Trace', '±', '-', '+', '++', '+++', '++++', '1+', '2+', '3+', '4+'];
  for (const value of ['1:80', '-2.5', '>=+3.5e-2', ...symbols]) assert.equal(labResultText(value), value);
  assert.equal(labResultText('＜−１．５Ｅ＋２'), '<-1.5E+2');
  for (const value of ['', '***', 'normal AB12345678', '123,456', 'Reactive (unknown)']) assert.equal(labResultText(value), '無法判讀');
});

test('膽紅素先正規化分隔符，排除分型且保留混寫疑義', async () => {
  for (const [name, expected] of [
    ['Bilirubin_Direct', 5], ['BILI', 7], ['T-Bili', 7], ['T_Bil', 7], ['Bilirubin-Total', 7],
    ['D-Bil', 5], ['I-Bil', 5], ['Bil(D)', 5], ['Ｔ＿Ｂｉｌ', 7],
    ['Total bilirubin [Direct+Indirect]', null], ['Bil(T)/Bil(D)', null],
  ]) {
    const { data } = await render([
      bil('Total bilirubin', '1', '2026/06/25'), bil(name, '3.1'),
      lab('09038C', 'Albumin', '4', 'g/dL'), lab('08026C', 'INR', '1.2', ''),
    ]);
    const cp = data.risk.childPugh;
    assert.equal(cp.estimatedScore, expected, name);
    assert.equal(cp.estimatedClass, expected === 5 ? 'A' : expected === 7 ? 'B' : null);
  }
});
