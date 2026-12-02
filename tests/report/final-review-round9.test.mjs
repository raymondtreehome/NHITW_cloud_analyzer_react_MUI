import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { URL } from 'node:url';
import { generateReport } from '../../src/report/index.js';
import { buildDemoSnapshot } from '../../src/report/demoData.js';

const now = new Date('2026-11-29T06:00:00Z');

async function render({ order_code, assay_item_name, value, unit, reference }) {
  const snap = buildDemoSnapshot(now);
  const latest = {
    order_code, assay_item_name, assay_value: value, unit_data: unit,
    consult_value: reference, real_inspect_date: '2026/11/25', hosp: '測試甲院;門診;1',
  };
  snap.data.labdata.rObject = [latest, { ...latest, real_inspect_date: '2026/11/24' }];
  snap.sources.labdata.recordCount = 2;
  const { html } = await generateReport(snap);
  const { labs } = JSON.parse(html.match(/<script type="application\/json" id="nhitw-data">([\s\S]*?)<\/script>/)[1]);
  return { html, latest: labs.find((s) => s.orderCode === order_code).latest };
}

const ldl = { order_code: '09044C', assay_item_name: 'LDL-C', unit: 'mg/dL' };
const hdl = { order_code: '09043C', assay_item_name: 'HDL-C', unit: 'mg/dL' };
const crp = { order_code: '12015C', assay_item_name: 'CRP', unit: 'mg/L' };

test('參考值開閉界限影響等於切點的 LDL、CRP、HDL，換算後也保留', async () => {
  const cases = [
    [ldl, '130', '<130 mg/dL', '<130', 'high'],
    [ldl, '130', '≤130 mg/dL', '≤130', 'normal'],
    [crp, '5', '<5 mg/L', '<5', 'high'],
    [crp, '5', '<0.5 mg/dL', '<5', 'high'],
    [crp, '5', '<=0.5 mg/dL', '≤5', 'normal'],
    [hdl, '40', '>40 mg/dL', '>40', 'low'],
    [hdl, '40', '≥40 mg/dL', '≥40', 'normal'],
    [ldl, '130', '[≥40][<130] mg/dL', '≥40、<130', 'high'],
    [ldl, '130', '[40][130] mg/dL', '40-130', 'normal'],
  ];
  for (const [lab, value, reference, display, status] of cases) {
    const result = await render({ ...lab, value, reference });
    assert.equal(result.latest.status, status, reference);
    assert.equal(result.latest.reference, display, reference);
    assert.ok(result.html.includes(display.replaceAll('<', '&lt;').replaceAll('>', '&gt;')), reference);
    assert.match(result.html, /fill="#e8f5e9"/);
  }
});

test('單一界限依符號及 HDL 院所低值格式解讀，與括號位置無關', async () => {
  const demo = JSON.parse(readFileSync(new URL('../test_data/Fake_Data_250402.json', import.meta.url)));
  const hdlRef = demo.lab.rObject.find((r) => r.order_code === hdl.order_code && r.consult_value === '[][男＜40/女＜50]').consult_value;
  const cases = [
    [hdl, '35', '[][＜40]', '≥40', 'low'],
    [hdl, '35', '[＜40][]', '≥40', 'low'],
    [hdl, '40', '[][＜40]', '≥40', 'normal'],
    [hdl, '35', hdlRef, '≥40', 'low'],
    [ldl, '130', '[＜130][]', '<130', 'high'],
    [ldl, '130', '[][＜130]', '<130', 'high'],
    [ldl, '30', '[][＞40]', '>40', 'low'],
    [ldl, '160', '[][130]', '', 'unknown'],
    [ldl, '160', '[130][]', '', 'unknown'],
  ];
  for (const [lab, value, reference, display, status] of cases) {
    const result = await render({ ...lab, value, reference });
    assert.equal(result.latest.status, status, reference);
    assert.equal(result.latest.reference, display, reference);
  }
});
