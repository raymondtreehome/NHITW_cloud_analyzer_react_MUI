/* global structuredClone */
// 報告產生器單元測試：node --test tests/report/
import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';

import { toDayNumber, detectRelease, detectStrength, detectForm } from '../../src/report/util.js';
import { validateSnapshot, evaluateCompleteness, maskNationalId } from '../../src/report/snapshot.js';
import { analyzeMedications, MED_STATUS } from '../../src/report/medicationAnalysis.js';
import { analyzeLabs } from '../../src/report/labAnalysis.js';
import { analyzeControlled, nhiCodeToLicenceKey, classifyControlled } from '../../src/report/controlledDrugs.js';
import { licenceKey, buildTable } from '../../tools/report/build-controlled-table.mjs';
import { generateReport } from '../../src/report/index.js';
import { REPORT_SCRIPT } from '../../src/report/reportScript.js';
import { sanitizeFileComponent, buildReportFileName } from '../../src/report/fileNaming.js';
import { buildDemoSnapshot, readJson } from '../../tools/report/demoSnapshot.mjs';

const REF = toDayNumber('2025/03/25');

function med(overrides) {
  return {
    hosp: 'A診所;門診;1', drug_code: 'X1', drug_ename: 'TEST TABLETS 10MG', drug_ing_name: 'Testamine', drug_atc7_code: 'C01AA01',
    drug_date: '2025/03/01', drug_fre: 'QD', day: 28, qty: 28, drug_left: 0, ...overrides,
  };
}

// ---------- util ----------
test('日期解析：西元、民國、ISO、YYYYMMDD', () => {
  assert.equal(toDayNumber('2025/03/25'), toDayNumber('2025-03-25'));
  assert.equal(toDayNumber('114/03/25'), toDayNumber('2025/03/25'));
  assert.equal(toDayNumber('20250325'), toDayNumber('2025/03/25'));
  assert.equal(toDayNumber('2025-03-25T09:00:00'), toDayNumber('2025/03/25'));
  assert.equal(toDayNumber(''), null);
  assert.equal(toDayNumber('abc'), null);
});

test('劑型判讀：緩釋、腸溶、一般不混淆', () => {
  assert.equal(detectRelease('DIAMIN MR TABLETS 30MG'), 'modified');
  assert.equal(detectRelease('ASPIRIN E.C. TABLETS 100MG'), 'enteric');
  assert.equal(detectRelease('GLIDIAB TABLETS 80MG'), 'standard');
  assert.equal(detectStrength('Co-Diovan 160/12.5 mg Film Coated Tablet'), '160/12.5MG');
  assert.equal(detectForm('Tresiba FlexTouch'), 'injection');
});

// ---------- snapshot ----------
test('快照驗證：拒絕 JWT、完整身分證、缺來源狀態', () => {
  const snap = buildDemoSnapshot();
  assert.ok(validateSnapshot(snap).ok, validateSnapshot(snap).errors.join());
  const withJwt = structuredClone(snap);
  withJwt.data.medication.rObject[0].note = 'eyJhbGciOiJIUzI1NiJ9.eyJVc2VySUQiOiJBMTIzIn0.sig';
  assert.equal(validateSnapshot(withJwt).ok, false);
  const fullId = structuredClone(snap);
  fullId.patient.maskedId = 'A123456789';
  assert.equal(validateSnapshot(fullId).ok, false);
  const noSrc = structuredClone(snap);
  delete noSrc.sources.medDays;
  assert.equal(validateSnapshot(noSrc).ok, false);
  const extra = structuredClone(snap);
  extra.patient.nationalId = 'A123456789';
  assert.equal(validateSnapshot(extra).ok, false);
});

test('完整度：失敗≠無資料；識別不一致→不可用', () => {
  const snap = buildDemoSnapshot();
  assert.equal(evaluateCompleteness(snap).level, 'complete');
  snap.sources.labdata.status = 'no_data';
  assert.equal(evaluateCompleteness(snap).level, 'complete');
  snap.sources.labdata.status = 'timeout';
  const c = evaluateCompleteness(snap);
  assert.equal(c.level, 'partial');
  assert.match(c.issues.join(), /逾時/);
  snap.patient.idVerified = false;
  assert.equal(evaluateCompleteness(snap).level, 'unusable');
  assert.equal(maskNationalId('A123456789'), 'A12****789');
});

// ---------- medication ----------
test('示範資料：糖尿病藥物為可能持續使用、慢箋去重、合成未對應的慢箋', () => {
  const snap = buildDemoSnapshot();
  const r = analyzeMedications({
    medication: snap.data.medication.rObject, chronicMed: snap.data.chronicMed, medDays: snap.data.medDays, refDay: REF,
  });
  const metformin = r.products.find((p) => p.drugCode === 'AC585341G0');
  assert.equal(metformin.status, MED_STATUS.CURRENT);
  assert.equal(metformin.chronic[0].pickedCount, 2);
  assert.equal(metformin.chronic[0].totalFills, 3);
  assert.equal(metformin.chronic[0].prescriptionCoverageEnd, '2025-04-15');
  // 2025/02/19 藥局紀錄與慢箋 IC02 為同一筆，不得重複
  const feb19 = r.events.filter((e) => e.drugCode === 'AC585341G0' && e.dateText === '2025-02-19');
  assert.equal(feb19.length, 1);
  assert.deepEqual(feb19[0].chronic.seq, 2);
  // 慢箋中有、用藥紀錄中沒有的藥 → 合成事件，且為可能持續使用（處方仍在效期）
  const statin = r.products.find((p) => p.drugCode === 'BC24000999');
  assert.ok(statin);
  assert.equal(statin.status, MED_STATUS.CURRENT);
  // 已逾期且無次數資訊的 cycle 不視為慢箋
  assert.equal(r.chronicScripts.some((s) => s.key.startsWith('0777')), false);
  // 每個推導都能回溯原始紀錄
  for (const p of r.products) assert.ok(p.sourceIds.length > 0);
});

test('狀態：已超過推估供藥期間 vs 長期使用歷史 vs 單次需要時用藥', () => {
  const records = [
    med({ drug_code: 'LT1', drug_date: '2025/01/01', day: 28 }),
    med({ drug_code: 'LT1', drug_date: '2024/12/01', day: 28 }),
    med({ drug_code: 'LT1', drug_date: '2024/11/01', day: 28 }),
    med({ drug_code: 'OLD', drug_date: '2024/04/01', day: 28 }),
    med({ drug_code: 'OLD', drug_date: '2024/03/01', day: 28 }),
    med({ drug_code: 'PRN1', drug_date: '2025/03/20', drug_fre: 'PRN', day: 3, qty: 6 }),
    med({ drug_code: 'NODAY', drug_date: '2025/03/24', drug_fre: 'STAT', day: null }),
  ];
  const r = analyzeMedications({ medication: records, refDay: REF });
  const by = Object.fromEntries(r.products.map((p) => [p.drugCode, p]));
  assert.equal(by.LT1.status, MED_STATUS.EXPIRED);
  assert.equal(by.OLD.status, MED_STATUS.HISTORY);
  assert.equal(by.PRN1.status, MED_STATUS.RECENT_SHORT);
  assert.equal(by.NODAY.status, MED_STATUS.RECENT_SHORT);
});

test('不只看最近 14 天：28 天前開立的 90 天處方仍為可能持續使用', () => {
  const r = analyzeMedications({ medication: [med({ drug_code: 'L90', drug_date: '2025/02/01', day: 90, qty: 90 })], refDay: REF });
  assert.equal(r.products[0].status, MED_STATUS.CURRENT);
});

test('依成分合併不跨緩釋／一般劑型與不同含量', () => {
  const records = [
    med({ drug_code: 'G1', drug_ename: 'DIAMIN MR TABLETS 30MG', drug_ing_name: 'Gliclazide', drug_date: '2025/03/10', day: 28 }),
    med({ drug_code: 'G2', drug_ename: 'GLIDIAB TABLETS 80MG', drug_ing_name: 'Gliclazide', drug_date: '2025/03/10', day: 28 }),
    med({ drug_code: 'G3', drug_ename: 'GLIDIAB TABLETS 80MG "B"', drug_ing_name: 'Gliclazide', drug_date: '2025/02/10', day: 28 }),
  ];
  const r = analyzeMedications({ medication: records, refDay: REF });
  assert.equal(r.ingredientGroups.length, 1);
  const forms = r.ingredientGroups[0].formulations;
  assert.equal(forms.length, 2);
  const std = forms.find((f) => f.release === 'standard');
  assert.deepEqual(std.products.sort(), ['G2', 'G3']);
});

test('健保署餘藥只對應同成分同劑型同釋放型態', () => {
  const records = [med({ drug_code: 'G1', drug_ename: 'DIAMIN MR TABLETS 30MG', drug_ing_name: 'Gliclazide', drug_date: '2024/06/10', day: 28 })];
  const medDays = { rObject: [{ robject: [
    { ingredient: 'GLICLAZIDE , 一般錠劑膠囊劑 ', pres_med_day: '20', edate: '2025/04/10', drug_group_code: 'A10GLI41211' },
  ] }] };
  const r = analyzeMedications({ medication: records, medDays, refDay: REF });
  assert.equal(r.products[0].medDays.length, 0);
  assert.equal(r.unmatchedMedDays.length, 1);
  const medDays2 = { rObject: [{ robject: [
    { ingredient: 'GLICLAZIDE , 緩釋錠劑膠囊劑 ', pres_med_day: '20', edate: '2025/04/10', drug_group_code: 'A10GLI41212' },
  ] }] };
  const r2 = analyzeMedications({ medication: records, medDays: medDays2, refDay: REF });
  assert.equal(r2.products[0].medDays[0].remainingDays, 20);
});

// ---------- lab ----------
test('檢驗：不同單位分成不同序列；沿用原專案縮寫', () => {
  const labs = [
    { hosp: 'A;門診;1', order_code: '12015C', assay_item_name: 'CRP', assay_value: '5', unit_data: 'mg/L', consult_value: '[0][5]', real_inspect_date: '2025/01/01', recipe_date: '2025/01/01', assay_tp_cname: '血清' },
    { hosp: 'B;門診;2', order_code: '12015C', assay_item_name: 'CRP', assay_value: '0.5', unit_data: 'mg/dl', consult_value: '[0][0.5]', real_inspect_date: '2025/02/01', recipe_date: '2025/02/01', assay_tp_cname: '血清' },
    { hosp: 'A;門診;1', order_code: '09006C', assay_item_name: 'HbA1c', assay_value: '7.50', unit_data: '%', consult_value: '[4][5.6]', real_inspect_date: '2025/03/01', recipe_date: '2025/03/01', assay_tp_cname: '生化學檢查' },
  ];
  const r = analyzeLabs({ labdata: labs });
  const crp = [...r.priority, ...r.others, ...[]].filter((s) => s.orderCode === '12015C');
  const all = r.rows.filter((x) => x.orderCode === '12015C');
  assert.equal(new Set(all.map((x) => x.seriesKey)).size, 2);
  assert.equal(crp.length, 0); // 每個單位只有 1 點，不畫趨勢
  const a1c = r.priority.find((s) => s.orderCode === '09006C');
  assert.equal(a1c.abbr, 'HbA1c');
  assert.equal(a1c.latest.value, '7.5'); // 原專案 normalizeValue
  assert.equal(a1c.latest.status, 'high');
});

// ---------- controlled ----------
test('管制藥：無官方對照表時明示無法辨識，不顯示為無管制藥', () => {
  const r = analyzeControlled({ events: [], table: null, refDay: REF });
  assert.equal(r.available, false);
  assert.match(r.reason, /無法辨識/);
});

test('管制藥：開立＋藥局調劑配對只算一次；期間累計只在同代碼內', () => {
  const table = {
    schema: 'nhitw-controlled-v2', keyType: 'licence', source: 'T', version: '1',
    entries: { A042948: { level: 4 }, B100001: { level: 3 } }, known: 'A042948,A058534,B100001',
  };
  const Z1 = 'AC429481G0'; // → A042948
  const Z2 = 'B1000011G0'; // → B100001
  const records = [
    med({ drug_code: Z1, drug_ename: 'ZOLP 10MG', hosp: 'A診所;門診;1', drug_date: '2025/03/20', day: 14, qty: 14, drug_fre: 'HS' }),
    med({ drug_code: Z1, drug_ename: 'ZOLP 10MG', hosp: 'B藥局;藥局;2', drug_date: '2025/03/21', day: 14, qty: 14, drug_fre: 'HS' }),
    med({ drug_code: Z1, drug_ename: 'ZOLP 10MG', hosp: 'A診所;門診;1', drug_date: '2024/12/01', day: 28, qty: 28, drug_fre: 'HS' }),
    med({ drug_code: Z2, drug_ename: 'OTHER 1MG', hosp: 'C醫院;門診;3', drug_date: '2025/03/01', day: 7, qty: 21, drug_fre: 'TID' }),
    med({ drug_code: 'X000312277', drug_ename: 'SPECIAL IMPORT', drug_date: '2025/03/01' }),
    med({ drug_code: 'AC585341G0', drug_ename: 'METFORMIN', drug_date: '2025/03/01' }),
  ];
  const m = analyzeMedications({ medication: records, refDay: REF });
  const r = analyzeControlled({ events: m.events, table, refDay: REF });
  assert.equal(r.available, true);
  const z1 = r.summary.find((s) => s.drugCode === Z1);
  assert.equal(z1.windows['30'].count, 1);
  assert.equal(z1.windows['30'].totalQty, 14);
  assert.equal(z1.windows.all.count, 2);
  assert.equal(z1.windows.all.totalQty, 42);
  const paired = r.records.find((x) => x.drugCode === Z1 && x.prescribeDate === '2025-03-20');
  assert.equal(paired.dispenseDate, '2025-03-21');
  assert.equal(r.summary.find((s) => s.drugCode === Z2).windows['30'].totalQty, 21);
  assert.equal(r.summary[0].level, 3); // 依級別排序
  // 專案進口列為無法判定；metformin 查得到許可證且非管制，不列入
  assert.deepEqual(r.unknown.map((u) => u.drugCode), ['X000312277']);
});

test('管制藥：健保署編碼原則換算許可證鍵', () => {
  assert.deepEqual(nhiCodeToLicenceKey('AC429481G0').key, 'A042948'); // 第 2 碼品質代碼 C → 證號首位 0
  assert.deepEqual(nhiCodeToLicenceKey('A0429481G0').key, 'A042948');
  assert.deepEqual(nhiCodeToLicenceKey('BC24000999').key, 'B024000');
  assert.deepEqual(nhiCodeToLicenceKey('N0123451G0').key, 'N012345');
  assert.equal(nhiCodeToLicenceKey('X000312277').key, null);
  assert.equal(nhiCodeToLicenceKey('AX29836277').key, null); // 第 2 碼無法換算
  assert.equal(nhiCodeToLicenceKey('Q012345100').key, null); // 證別碼不在表內
  assert.equal(nhiCodeToLicenceKey('ABC').key, null);
  const table = { entries: { A000001: { ambiguous: true, licences: ['x'] } }, known: 'A000001,A000002' };
  assert.equal(classifyControlled('A0000011G0', table).status, 'unknown');
  assert.equal(classifyControlled('A0000021G0', table).status, 'not_controlled');
  assert.equal(classifyControlled('A0000031G0', table).status, 'unknown'); // 查無許可證 ≠ 非管制
});

test('對照表產生器：證別對應、衛署／衛部同碼、級別衝突與無法對應證別標為無法判定', () => {
  assert.equal(licenceKey('衛署藥製字第042948號'), 'A042948');
  assert.equal(licenceKey('衛部藥製字第058534號'), 'A058534');
  assert.equal(licenceKey('內衛藥輸字第004961號'), 'P004961');
  assert.equal(licenceKey('衛部罕藥輸字第000123號'), 'V000123');
  assert.equal(licenceKey('衛署藥陸輸字第000396號'), null);
  const rec = (no, lv, dead = '') => ({ 許可證字號: no, 管制藥品分類級別: lv, 註銷狀態: dead, 英文品名: no });
  const t = buildTable([
    rec('衛署藥製字第000001號', '第四級管制藥品'),
    rec('衛署藥製字第000002號', '第三級管制藥品', '已註銷'),
    rec('衛部藥製字第000002號', ''), // 同號、級別不同 → 無法判定
    rec('衛署藥輸字第000396號', ''),
    rec('衛署藥陸輸字第000396號', '第二級管制藥品'), // 證別不在表內 → 同號 B 鍵無法判定
    rec('衛署藥製字第000003號', '取消管制藥品註記'),
  ], { dataDate: '2026-11-18', sourceName: 't', sha256: 'x' });
  assert.equal(t.entries.A000001.level, 4);
  assert.equal(t.entries.A000002.ambiguous, true);
  assert.equal(t.entries.B000396.ambiguous, true);
  assert.equal(t.entries.A000003, undefined); // 取消管制 → 非管制
  assert.ok(t.known.split(',').includes('A000003'));
});

// ---------- HTML ----------
test('HTML：自包含、CSP 雜湊正確、資料經跳脫', async () => {
  const snap = buildDemoSnapshot();
  snap.patient.name = '<script>alert(1)</script>';
  snap.data.medication.rObject[0].drug_ename = '<img src=x onerror=alert(2)>';
  snap.data.labdata.rObject[0].assay_value = '"><svg onload=alert(3)>';
  const { html } = await generateReport(snap, { controlledTable: readJson('tests/report/fixtures/controlled_table_subset.json') });
  assert.equal(html.includes('<script>alert(1)'), false);
  assert.equal(html.includes('<img src=x'), false);
  assert.equal(html.includes('<svg onload'), false);
  assert.ok(html.includes('&lt;script&gt;alert(1)&lt;/script&gt;'));
  // 只有一個可執行的 <script>（就是報告腳本）；另一個是 type="application/json" 的資料區塊
  const scripts = html.match(/<script[^>]*>/g) || [];
  assert.equal(scripts.filter((t) => !/type="application\/json"/.test(t)).length, 1);
  assert.equal(scripts.length, 2);
  const hash = crypto.createHash('sha256').update(REPORT_SCRIPT).digest('base64');
  assert.ok(html.includes(`script-src &#39;sha256-${hash}&#39;`)); // 屬性值內單引號經跳脫，瀏覽器解碼後相同
  // 不引用外部資源
  assert.equal(/(src|href)=["']?(https?:)?\/\//i.test(html), false);
  assert.equal(/@import|url\(/i.test(html), false);
});

test('HTML：來源失敗時顯示未取得，不顯示為查無資料', async () => {
  const snap = buildDemoSnapshot();
  snap.sources.labdata = { status: 'failed', fetchedAt: snap.generatedAt, recordCount: 0, message: 'HTTP 500' };
  const { html, completeness } = await generateReport(snap, {});
  assert.equal(completeness.level, 'partial');
  assert.match(html, /檢驗資料未取得/);
  assert.equal(html.includes('健保雲端查無檢驗紀錄'), false);
  assert.match(html, /未載入官方管制藥品對照表/);

  const snap2 = buildDemoSnapshot();
  snap2.sources.labdata = { status: 'no_data', fetchedAt: snap2.generatedAt, recordCount: 0 };
  snap2.data.labdata = { rObject: [] };
  const r2 = await generateReport(snap2, {});
  assert.match(r2.html, /健保雲端查無檢驗紀錄/);
});

test('HTML：識別不一致時拒絕產生', async () => {
  const snap = buildDemoSnapshot();
  snap.patient.idVerified = false;
  await assert.rejects(() => generateReport(snap, {}), /資料不可用/);
});

// ---------- 檔名 ----------
test('檔名：Windows 非法字元、保留字、長度', () => {
  assert.equal(sanitizeFileComponent('王/小:明*?'), '王_小_明__');
  assert.equal(sanitizeFileComponent('CON'), '_CON');
  assert.equal(sanitizeFileComponent('林大同. '), '林大同');
  assert.equal([...sanitizeFileComponent('名'.repeat(80))].length, 40);
  assert.equal(sanitizeFileComponent(''), '未知');
});

test('檔名：姓名-年齡Y性別-擷取時間，不含身分證', () => {
  const t = new Date(2025, 2, 25, 9, 5, 7);
  assert.equal(buildReportFileName({ name: '王小明', age: 76, sex: 'M', time: t }), '王小明-76Y男-0325-0905.html');
  assert.equal(buildReportFileName({ name: '林美', age: 0, sex: '女', time: t }), '林美-0Y女-0325-0905.html');
  assert.equal(buildReportFileName({ name: '王小明', age: 76, sex: '', time: t }), '王小明-76Y-0325-0905.html');
  assert.equal(buildReportFileName({ name: '王小明', age: null, sex: 'X', time: t }), '王小明-0325-0905.html');
  assert.equal(buildReportFileName({ name: 'A/B', time: new Date(2025, 0, 1) }), 'A_B-0101-0000.html');
  assert.throws(() => buildReportFileName({ name: 'x', time: 'bad' }));
});

test('popup 測試資料可完整產生報告並標示示範管制藥表', async () => {
  const { buildDemoSnapshot: demo } = await import('../../src/report/demoData.js');
  const snap = demo(new Date());
  const table = readJson('tests/report/fixtures/controlled_table_subset.json');
  const { html, completeness, stats } = await generateReport(snap, { controlledTable: table });
  assert.equal(completeness.level, 'complete');
  assert.ok(stats.currentMeds >= 2);
  assert.ok(stats.controlledRecords >= 2);
  assert.equal(stats.fluHighRisk, true);
  assert.match(html, /測試病患/);
  assert.equal(table.demo, true);
  assert.match(html, /示範用對照表，非官方資料，不得用於臨床/);
  assert.match(html, /"demo":true/);
});

test('報告內按鈕皆為 type="button"', async () => {
  const { html } = await generateReport(buildDemoSnapshot(), { controlledTable: readJson('tests/report/fixtures/controlled_table_subset.json') });
  const buttons = html.match(/<button[^>]*>/g) || [];
  assert.ok(buttons.length > 0);
  for (const b of buttons) assert.match(b, /type="button"/);
});
