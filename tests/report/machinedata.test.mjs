// 報告內嵌機器可讀資料（nhitw-data）
import test from 'node:test';
import assert from 'node:assert/strict';
import { generateReport } from '../../src/report/index.js';
import { normalizeRocBirthday, serializeForScriptTag } from '../../src/report/machineData.js';
import { buildDemoSnapshot, readJson } from '../../tools/report/demoSnapshot.mjs';

function extract(html) {
  const m = html.match(/<script type="application\/json" id="nhitw-data">([\s\S]*?)<\/script>/);
  assert.ok(m, '找不到 nhitw-data');
  return JSON.parse(m[1]);
}

test('nhitw-data：結構、病人欄位、完整度與來源狀態', async () => {
  const snap = buildDemoSnapshot();
  snap.patient.birthday = '500101'; // 6 碼 → 補成 7 碼
  snap.patient.sex = '男';
  const { html } = await generateReport(snap, { controlledTable: readJson('tests/report/fixtures/controlled_table_subset.json') });
  assert.match(html, /<meta name="nhitw-report-data-schema" content="1">/);
  const d = extract(html);
  assert.equal(d.schema, 'nhitw-data');
  assert.equal(d.schemaVersion, 1);
  assert.deepEqual(d.patient, { name: '示範病患', sex: '男', birthday: '0500101', age: 64, maskedId: 'Z99****999' });
  assert.equal(d.completeness.level, 'complete');
  assert.equal(d.sources.medication.status, 'success');
  assert.ok(d.products.length > 10);
  assert.ok(d.events.length > 100);
  const metformin = d.products.find((p) => p.drugCode === 'AC585341G0');
  assert.equal(metformin.atc7, 'A10BA02');
  assert.equal(metformin.status, 'likely_current');
  assert.ok(d.controlled.available);
  assert.ok(d.controlled.records.some((r) => r.licenceNo === '衛署藥製字第042948號'));
  assert.ok(d.labs.some((l) => l.orderCode === '09006C'));
  assert.equal(d.fluRisk.anyHighRisk, true);
  assert.equal(JSON.stringify(d).includes('A123456789'), false);
});

test('nhitw-data：健保代碼保留原樣（只去前後空白，不改大小寫）', async () => {
  const snap = buildDemoSnapshot();
  snap.data.medication.rObject[0].drug_code = ' AbC1234567 ';
  const d = extract((await generateReport(snap, {})).html);
  assert.ok(d.events.some((e) => e.drugCode === 'AbC1234567'));
});

test('nhitw-data：資料內容無法跳出 script 標籤', async () => {
  const snap = buildDemoSnapshot();
  snap.patient.name = '</script><script>alert(1)</script>';
  snap.data.medication.rObject[0].drug_ename = '<!-- </SCRIPT> & \u2028';
  const { html } = await generateReport(snap, {});
  const block = html.match(/<script type="application\/json" id="nhitw-data">([\s\S]*?)<\/script>/)[1];
  assert.equal(/[<>]/.test(block), false);
  assert.equal((html.match(/<script>alert/g) || []).length, 0);
  const d = JSON.parse(block);
  assert.equal(d.patient.name, '</script><script>alert(1)</script>'); // 解析回來是原文
  assert.equal(serializeForScriptTag({ a: '<&>' }), '{"a":"\\u003c\\u0026\\u003e"}');
});

test('民國生日正規化：7 碼補零、無效值為空字串', () => {
  assert.equal(normalizeRocBirthday('0500101'), '0500101');
  assert.equal(normalizeRocBirthday('500101'), '0500101');
  assert.equal(normalizeRocBirthday('1131231'), '1131231');
  assert.equal(normalizeRocBirthday('0501301'), '');
  assert.equal(normalizeRocBirthday('19610101'), '');
  assert.equal(normalizeRocBirthday(''), '');
  assert.equal(normalizeRocBirthday(null), '');
});

test('nhitw-data：來源未取得時對應區塊為 null，狀態保留', async () => {
  const snap = buildDemoSnapshot();
  snap.sources.labdata = { status: 'failed', fetchedAt: snap.generatedAt, recordCount: 0, httpStatus: 500, message: 'HTTP 500' };
  const d = extract((await generateReport(snap, {})).html);
  assert.equal(d.labs, null);
  assert.equal(d.sources.labdata.status, 'failed');
  assert.equal(d.sources.labdata.httpStatus, 500);
  assert.equal(d.completeness.level, 'partial');
  assert.equal(d.controlled.available, false);
});

test('nhitw-data：院所代碼（hospId）在 events 與 products', async () => {
  const snap = buildDemoSnapshot();
  const meds = snap.data.medication.rObject;
  meds[0].hosp_id = '3501200000';
  meds[0].hosp = '測試診所;門診;3501200000';
  const d = extract((await generateReport(snap, {})).html);
  const ev = d.events.find((e) => e.id === `med-${meds[0].r}`);
  assert.equal(ev.hospId, '3501200000');
  assert.ok(d.events.every((e) => e.hospId === null || typeof e.hospId === 'string'));
  const prod = d.products.find((p) => p.sourceIds.includes(ev.id));
  assert.ok('lastPrescribeHospId' in prod && 'lastDispenseHospId' in prod);
  const withPrescribe = d.products.find((p) => p.lastPrescribeHosp);
  assert.equal(typeof withPrescribe.lastPrescribeHospId, 'string');
});

test('報告產生器版本：頁尾、meta、nhitw-data', async () => {
  const { html } = await generateReport(buildDemoSnapshot(), { generatorVersion: '報告版 20261128-ab12cd3' });
  assert.match(html, /<meta name="nhitw-report-generator" content="報告版 20261128-ab12cd3">/);
  assert.match(html, /報告產生器：報告版 20261128-ab12cd3<\/footer>/);
  assert.equal(extract(html).generatorVersion, '報告版 20261128-ab12cd3');
  const { html: h2 } = await generateReport(buildDemoSnapshot(), {});
  assert.match(h2, /報告產生器：未知/);
});
