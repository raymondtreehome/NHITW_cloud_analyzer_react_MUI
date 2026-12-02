/* global URL */
// 過敏紀錄（含機器可讀）與 Child-Pugh
import test from 'node:test';
import assert from 'node:assert/strict';
import { analyzeAllergies, groupAllergies, allergyMatchKey } from '../../src/report/allergyAnalysis.js';
import { computeChildPugh, childPughInputs, assessChildPugh } from '../../src/report/childPugh.js';
import { generateReport } from '../../src/report/index.js';
import { REPORT_SCRIPT } from '../../src/report/reportScript.js';
import { buildDemoSnapshot } from '../../tools/report/demoSnapshot.mjs';
import { buildDemoSnapshot as buildPopupDemo } from '../../src/report/demoData.js';

const extract = (html) => JSON.parse(html.match(/<script type="application\/json" id="nhitw-data">([\s\S]*?)<\/script>/)[1]);

test('過敏：解析藥名、症狀、日期、院所代碼；NP 另列；D 標記照列', () => {
  const a = analyzeAllergies([
    { upload_flag: 'I', drug_name: ';;;PENICILLIN', sympton_name: '其他(Other);;;', allerg_severity_level: '3-輕度', upload_d: '114/02/05', hosp: '某醫院;0000000000', drug_ing_code: 'X1', allerg_drug_group: 'G1' },
    { upload_flag: 'D', drug_name: 'Aspirin;Ibuprofen', upload_d: '113/01/02', hosp: '某診所;1234567890' },
    { upload_flag: 'I', drug_name: 'NP', upload_d: '112/01/01', hosp: '某診所;1234567890' },
    { upload_flag: 'I', drug_name: '', upload_d: '112/01/01' },
  ], 'success');
  assert.equal(a.allergies.length, 2);
  const [p, d] = a.allergies;
  assert.deepEqual(p.drugNames, ['PENICILLIN']);
  assert.equal(p.date, '2025-02-05');
  assert.equal(p.hospId, '0000000000');
  assert.deepEqual(p.symptoms, ['其他(Other)']);
  assert.equal(p.drugIngCode, 'X1');
  assert.equal(p.drugGroup, 'G1');
  assert.equal(p.possiblyDeleted, false);
  assert.deepEqual(d.drugNames, ['Aspirin', 'Ibuprofen']);
  assert.deepEqual(d.matchKeys, ['ASPIRIN', 'IBUPROFEN']);
  assert.equal(d.possiblyDeleted, true);
  assert.equal(a.noAllergyDeclarations.length, 1);
  assert.equal(allergyMatchKey('Penicillin G Sod. inj'), 'PENICILLINGSODINJ');
});

test('過敏：藥名空白但有成分碼／類別／症狀的列不丟；含「無過敏」字樣的藥名不當聲明', () => {
  const a = analyzeAllergies([
    { upload_flag: 'D', drug_name: '', drug_ing_code: 'ING9', allerg_drug_group: 'GRP', sympton_name: '蕁麻疹', upload_d: '114/01/01', hosp: 'X;1' },
    { drug_name: ';;', sympton_name: '呼吸困難', upload_d: '113/01/01', hosp: 'Y;2' },
    { drug_name: 'Amoxicillin（其他藥物無過敏）', upload_d: '112/01/01', hosp: 'Z;3' },
    { drug_name: 'NKDA', upload_d: '111/01/01', hosp: 'Z;3' },
  ], 'success');
  assert.equal(a.allergies.length, 3);
  const [ing, sym, amox] = a.allergies;
  assert.equal(ing.nameMissing, true);
  assert.deepEqual(ing.drugNames, ['（藥名未填）']);
  assert.deepEqual(ing.matchKeys, []);
  assert.equal(ing.drugIngCode, 'ING9');
  assert.equal(ing.possiblyDeleted, true);
  assert.equal(sym.nameMissing, true);
  assert.deepEqual(amox.drugNames, ['Amoxicillin(其他藥物無過敏)']); // 去識別時做 NFKC，全形括號轉半形
  assert.equal(a.noAllergyDeclarations.length, 1);
});

test('過敏：比對鍵全形轉半形、空鍵剔除', () => {
  assert.equal(allergyMatchKey('ＡＳＰＩＲＩＮ'), allergyMatchKey('Aspirin'));
  assert.equal(allergyMatchKey('...'), '');
  const a = analyzeAllergies([{ drug_name: '...;Aspirin', upload_d: '114/01/01' }], 'success');
  assert.deepEqual(a.allergies[0].matchKeys, ['ASPIRIN']);
});

test('過敏：同藥名合併；來源失敗不是無過敏', () => {
  const a = analyzeAllergies([
    { drug_name: 'PENICILLIN', upload_d: '110/05/31', hosp: 'A;1' },
    { drug_name: 'penicillin', upload_d: '114/02/05', hosp: 'B;2', upload_flag: 'D' },
  ], 'success');
  const g = groupAllergies(a.allergies);
  assert.equal(g.length, 1);
  assert.equal(g[0].count, 2);
  assert.equal(g[0].latestDate, '2025-02-05');
  assert.equal(g[0].deletedCount, 1);
  assert.deepEqual(analyzeAllergies(null, 'timeout'), { status: 'timeout', reason: null, allergies: [], noAllergyDeclarations: [], unrecognizedCount: 0 });
});

test('過敏：只輸出白名單欄位，雲端其他欄位不寫進報告', async () => {
  const snap = buildDemoSnapshot();
  snap.data.allergy.rObject.push({ upload_flag: 'I', drug_name: 'SULFA', upload_d: '114/03/01', hosp: 'X;1', drugPatientId: 'A123456789', medSession: 'SECRET-TOKEN-XYZ', drug_secret_note: 'LEAKME' });
  const { html } = await generateReport(snap, {});
  for (const v of ['A123456789', 'SECRET-TOKEN-XYZ', 'LEAKME', 'drugPatientId', 'medSession']) assert.ok(!html.includes(v), v);
  const rec = extract(html).allergy.records.find((r) => r.drugNames.includes('SULFA'));
  assert.deepEqual(Object.keys(rec).sort(), ['dataSource', 'dataType', 'date', 'delReason', 'drugGroup', 'drugIngCode', 'drugNameRaw', 'drugNames', 'hosp', 'hospId', 'matchKeys', 'nameMissing', 'occurDate', 'possiblyDeleted', 'severity', 'symptoms', 'uploadFlag'].sort());
});

test('過敏：報告頂列、區塊、nhitw-data；藥名經跳脫', async () => {
  const snap = buildDemoSnapshot();
  snap.data.allergy.rObject.push({ upload_flag: 'I', drug_name: '<img src=x onerror=alert(1)>', upload_d: '114/03/01', hosp: 'X;1' });
  const { html } = await generateReport(snap, {});
  assert.match(html, /<div class="allergy-strip hit"><a href="#allergy">⚠ 過敏：/);
  assert.match(html, /<section id="allergy">/);
  assert.ok(!html.includes('<img src=x'));
  const data = extract(html);
  assert.equal(data.allergy.status, 'success');
  assert.ok(data.allergy.records.some((r) => r.matchKeys.includes('PENICILLIN')));
  assert.ok(data.allergy.records.some((r) => r.uploadFlag === 'D' && r.possiblyDeleted));
});

test('過敏：失敗／逾時／未授權頂列紅字且報告不完整；未列與查無分開寫', async () => {
  for (const [status, word] of [['failed', '查詢失敗'], ['timeout', '查詢逾時'], ['unauthorized', '無權限']]) {
    const snap = buildDemoSnapshot({ overrides: { sources: { allergy: { status, fetchedAt: null, recordCount: 0 } } } });
    const r = await generateReport(snap, {});
    assert.match(r.html, new RegExp(`allergy-strip bad">⚠ 過敏紀錄${word}`), status);
    assert.equal(r.completeness.level, 'partial', status);
    assert.equal(extract(r.html).allergy.status, status);
    assert.deepEqual(extract(r.html).allergy.records, []);
  }
  const notListed = await generateReport(buildDemoSnapshot({ overrides: { sources: { allergy: { status: 'no_data', fetchedAt: null, recordCount: 0, reason: 'not_listed' } } } }), {});
  assert.match(notListed.html, /健保雲端未提供「過敏紀錄」頁籤/);
  assert.deepEqual([extract(notListed.html).allergy.status, extract(notListed.html).allergy.reason], ['no_data', 'not_listed']);
  const empty = buildDemoSnapshot({ overrides: { sources: { allergy: { status: 'no_data', fetchedAt: null, recordCount: 0 } } } });
  empty.data.allergy.rObject = [];
  const e = await generateReport(empty, {});
  assert.match(e.html, /雲端查詢無過敏上傳紀錄（不代表沒有過敏/);
  assert.equal(extract(e.html).allergy.reason, null);
});

test('Child-Pugh：手算肝腦病變可改變分數與 A／B／C 分級', () => {
  const base = { bilirubin: 1.9, albumin: 3.6, inr: 1.6, ascites: 'none' };
  assert.deepEqual([computeChildPugh(base).score, computeChildPugh(base).cls], [5, 'A']);
  const mild = computeChildPugh({ ...base, bilirubin: 2, encephalopathy: 'grade12' });
  assert.deepEqual([mild.points.encephalopathy, mild.score, mild.cls], [2, 7, 'B']);
  const severe = computeChildPugh({ ...base, bilirubin: 2, albumin: 3.5, inr: 1.7, encephalopathy: 'grade34' });
  assert.deepEqual([severe.points.encephalopathy, severe.score, severe.cls], [3, 10, 'C']);
  assert.equal(computeChildPugh({ ...base, encephalopathy: 'invalid' }).ok, false);
  const b = computeChildPugh({ ...base, bilirubin: 2, albumin: 3.5, inr: 1.7 });
  assert.deepEqual([b.score, b.cls], [8, 'B']);
  assert.equal(computeChildPugh({ ...base, bilirubin: 3, albumin: 2.8, inr: 2.3 }).score, 8);
  const c = computeChildPugh({ bilirubin: 3.1, albumin: 2.7, inr: 2.4, ascites: 'moderate' });
  assert.deepEqual([c.score, c.cls], [13, 'C']);
  assert.equal(computeChildPugh({ ...base, bilirubin: 3.5, biliary: true }).points.bilirubin, 1);
  assert.equal(computeChildPugh({ ...base, bilirubin: 10.5, biliary: true }).points.bilirubin, 3);
  const bad = computeChildPugh({ bilirubin: NaN, albumin: 3, inr: 1, ascites: null });
  assert.equal(bad.ok, false);
  assert.ok(bad.errors.includes('總膽紅素未填') && bad.errors.includes('腹水未選'));
});

const row = (orderCode, itemName, value, unit, date) => ({ orderCode, itemName, value: String(value), unit, date });
const LIVER_LAB = { rows: [
  row('09029C', 'T-Bil', 2.5, 'mg/dL', '2025-03-01'),
  row('09029C', 'T-Bil', 1.0, 'mg/dL', '2024-01-01'),
  row('09029C', 'D-BIL', 9, 'mg/dL', '2025-03-10'),
  row('09038C', 'Albumin', 31, 'g/L', '2025-03-01'),
  row('08026C', 'PT', 13.5, 'sec', '2025-03-01'),
  row('08026C', 'PT INR', 1.8, '', '2025-03-01'),
] };

test('Child-Pugh：從檢驗取最新值，排除直接膽紅素，g/L 換算，INR 取 08026C 子項', () => {
  const inp = childPughInputs({ lab: LIVER_LAB, med: null, diagnoses: { list: [] }, refDay: undefined });
  assert.equal(inp.bilirubin.value, 2.5);
  assert.equal(inp.albumin.value, 3.1);
  assert.equal(inp.inr.value, 1.8);
});

test('Child-Pugh：審查指出的檢驗擷取邊界', () => {
  const r = (c, n, v, u, d = '2025-03-10') => row(c, n, v, u, d);
  const base = [r('09029C', 'T-Bil', 1, 'mg/dL', '2025-03-01'), r('09038C', 'Alb', 3.5, 'g/dL', '2025-03-01'), r('08026C', 'PT INR', 1.2, '', '2025-03-01')];
  const cp = (extraRows, dx = []) => assessChildPugh({ lab: { rows: [...base, ...extraRows] }, med: null, diagnoses: { list: dx } });
  assert.equal(cp([]).estimatedScore, 6);
  for (const name of ['Bil(D)', 'D-BIL', 'D.Bil', 'Direct bilirubin', '直接膽紅素']) assert.equal(cp([r('09029C', name, 3.1, 'mg/dL')]).estimatedScore, 6, name);
  assert.equal(cp([r('09029C', 'T-Bil', '<2', 'mg/dL')]).labPoints.bilirubin, 1);
  const amb = cp([r('09029C', 'T-Bil', '<3', 'mg/dL')]);
  assert.equal(amb.estimatedClass, null);
  assert.equal(amb.labIssues[0].item, 'bilirubin');
  assert.equal(cp([r('08026C', 'PT/INR', 13, 'sec')]).labIssues[0].item, 'inr');
  assert.equal(cp([r('09029C', 'T-Bil', 51.31, 'umol/L')]).labPoints.bilirubin, 3); // 3.0006 mg/dL
  assert.equal(cp([r('09038C', 'Alb', 35.01, 'g/L')]).labPoints.albumin, 1); // 3.501 g/dL
  assert.equal(cp([r('09038C', 'Alb', 12, 'mg/dL')]).labIssues[0].item, 'albumin');
  assert.equal(cp([r('09038C', 'Alb', 35, '')]).labIssues[0].item, 'albumin'); // 未標單位且不像 g/dL
  assert.equal(computeChildPugh({ bilirubin: -1, albumin: 3, inr: 1, ascites: 'none' }).ok, false);
});

test('Child-Pugh：膽道切點只由 PBC（K74.3）／PSC（K83.01）自動切換，其他膽道碼只提示', () => {
  const lab = { rows: [row('09029C', 'T-Bil', 3.5, 'mg/dL', '2025-03-01'), row('09038C', 'Alb', 3.5, 'g/dL', '2025-03-01'), row('08026C', 'INR', 1.2, '', '2025-03-01')] };
  const dx = (code, displayCode) => ({ list: [{ code, displayCode, name: 'x', lastDate: '2025-01-01', visitCount: 1 }] });
  for (const [code, disp] of [['K743', 'K74.3'], ['K8301', 'K83.01']]) {
    const c = assessChildPugh({ lab, med: null, diagnoses: dx(code, disp) });
    assert.equal(c.biliary.value, true, code);
    assert.equal(c.estimatedScore, 6, code);
    assert.deepEqual(c.dxDependent, ['biliary']);
  }
  for (const [code, disp] of [['K744', 'K74.4'], ['K745', 'K74.5'], ['K830', 'K83.0']]) {
    const c = assessChildPugh({ lab, med: null, diagnoses: dx(code, disp) });
    assert.equal(c.biliary.value, false, code);
    assert.equal(c.biliary.hintDx.length, 1, code);
    assert.equal(c.estimatedScore, 8, code);
  }
  const other = assessChildPugh({ lab, med: null, diagnoses: dx('K8309', 'K83.09') });
  assert.deepEqual([other.biliary.value, other.biliary.hintDx.length], [false, 0]);
});

test('Child-Pugh：沒有肝硬化診斷碼也照算；腹水有診斷碼時推定輕度並標依診斷碼', () => {
  const plain = assessChildPugh({ lab: LIVER_LAB, med: null, diagnoses: { list: [] } });
  assert.equal(plain.estimatedScore, 8); // 2+2+2+腹水1+肝腦1
  assert.equal(plain.estimatedClass, 'B');
  assert.deepEqual(plain.dxDependent, []);
  assert.deepEqual(plain.scoreRange, [8, 10]);
  assert.deepEqual(plain.classRange, ['B', 'C']);
  const diagnoses = { list: [{ code: 'R18', displayCode: 'R18.8', name: '腹水', lastDate: '2025-03-01', visitCount: 1 }] };
  const withDx = assessChildPugh({ lab: LIVER_LAB, med: null, diagnoses });
  assert.equal(withDx.ascites.basis, 'dx');
  assert.equal(withDx.estimatedScore, 9);
  assert.deepEqual(withDx.dxDependent, ['ascites']);
  assert.ok(withDx.assumptions.some((text) => /腹水.*依診斷碼推定輕度/.test(text)));
  const none = assessChildPugh({ lab: { rows: [] }, med: null, diagnoses: { list: [] } });
  assert.equal(none.estimatedClass, null);
  assert.equal(none.scoreRange, null);
  assert.ok(none.assumptions.some((text) => text.includes('缺項時分級僅供參考')));
});

test('Child-Pugh：估算假設同時顯示於卡片和 nhitw-data，內嵌計算與 Node 相同', async () => {
  const { html } = await generateReport(buildPopupDemo(), {});
  assert.match(html, /<h3>Child-Pugh 肝功能分級<\/h3>/);
  assert.match(html, /劑量調整的參考起點，須臨床確認/);
  assert.doesNotMatch(html, /用藥劑量參考|門診病人一律以無計/);
  assert.match(html, /id="cp-bil" step="0.1" value="1.2"/);
  assert.match(html, /<input type="radio" name="cp-asc" value="none" checked>/);
  assert.match(html, /<input type="radio" name="cp-he" value="none" checked> 無（1 分）/);
  assert.match(html, /<input type="radio" name="cp-he" value="grade12"> 輕度 grade 1–2（2 分）/);
  assert.match(html, /<input type="radio" name="cp-he" value="grade34"> 重度 grade 3–4（3 分）/);
  const cp = extract(html).risk.childPugh;
  assert.equal(cp.estimatedScore, 5);
  assert.equal(cp.estimatedClass, 'A');
  assert.equal(cp.encephalopathyPoints, 1);
  assert.equal(cp.ascites.basis, 'assumed');
  for (const pattern of [/肝腦病變以「無」計/, /腹水.*假設無/, /可能低估分級/, /缺項時分級僅供參考/]) {
    const assumption = cp.assumptions.find((text) => pattern.test(text));
    assert.ok(assumption, String(pattern));
    assert.ok(html.includes(`<li>${assumption.normalize('NFKC')}</li>`));
  }
  const fnSrc = REPORT_SCRIPT.match(/var computeChildPugh = (function[\s\S]*?\n\})\s*;\n\s*var cpBtn/);
  assert.ok(fnSrc, '找不到嵌入的 computeChildPugh');
  const fn = new Function(`return (${fnSrc[1]});`)();
  const input = { bilirubin: 2.2, albumin: 3.0, inr: 1.9, ascites: 'mild', encephalopathy: 'grade34', biliary: false };
  assert.deepEqual(fn(input), computeChildPugh(input));
});

test('依診斷碼推得的項目：報告有標記，nhitw-data 有 basis', async () => {
  const snap = buildDemoSnapshot();
  const { html } = await generateReport(snap, {});
  const data = extract(html);
  assert.ok(Array.isArray(data.risk.preventInputBasis.dm));
  assert.ok(html.includes('class="dxflag"'));
  // 流感例外：公費資格本來就依健保申報診斷碼，不加標記
  assert.match(html, /具流感高風險慢性疾病診斷碼/);
  assert.doesNotMatch(html, /具流感高風險慢性疾病診斷碼[^<]*<span class="dxflag"/);
});

test('STOPP/START：B9 痛風依據標依診斷碼；C3／C11 的排除條件獨立成依診斷碼的一行', async () => {
  const { DX_TAG } = await import('../../src/report/stoppRules.js');
  const snap = buildPopupDemo();
  const d = (n) => { const x = new Date(); x.setDate(x.getDate() - n); const p = (v) => String(v).padStart(2, '0'); return `${x.getFullYear()}/${p(x.getMonth() + 1)}/${p(x.getDate())}`; };
  snap.data.medication.rObject.push({ r: 900, hosp: '測試診所;門診;0000000001', drug_code: 'AC00000100', drug_ename: 'TEST HCTZ 25MG', drug_ing_name: 'Hydrochlorothiazide', drug_atc7_code: 'C03AA03', drug_atc5_name: 'Thiazides', drug_date: d(3), drug_fre: 'QD', day: 28, qty: 28, drug_left: 0, icd_code: 'M109', icd_cname: '痛風' });
  snap.sources.medication.recordCount += 1;
  const { html } = await generateReport(snap, {});
  const b9 = extract(html).elderly.results.find((r) => r.id === 'STOPP-B9');
  assert.ok(b9, 'STOPP-B9 應觸發');
  assert.equal(b9.dxBased, true);
  assert.ok(b9.evidence.some((e) => e.startsWith(`${DX_TAG}痛風：`)));
  const src = await import('node:fs').then((fs) => fs.readFileSync(new URL('../../src/report/stoppRules.js', import.meta.url), 'utf8'));
  assert.match(src, /`\$\{DX_TAG\}近 12 個月無支架／急性冠症候群碼，無頸動脈狹窄碼`/);
  assert.match(src, /`\$\{DX_TAG\}無機械瓣膜、二尖瓣狹窄碼`/);
});

test('STOPP/START：診斷碼依據加前綴，報告轉成標記', async () => {
  const { DX_TAG } = await import('../../src/report/stoppRules.js');
  const snap = buildDemoSnapshot();
  snap.patient.age = 80;
  const { html } = await generateReport(snap, {});
  const data = extract(html);
  for (const r of data.elderly.results) assert.equal(r.dxBased, r.evidence.some((e) => e.startsWith(DX_TAG)));
  assert.ok(!html.replace(/<script type="application\/json"[\s\S]*?<\/script>/, '').includes(DX_TAG), 'HTML 本文不應出現原始前綴');
});

test('雲端回 HTTP 200 但不是清單格式 → 失敗，不當成零筆', async () => {
  const { checkResponseShape, classifyFetchError, ResponseShapeError, toSourceStatus } = await import('../../src/report/fetchStatus.js');
  assert.equal(checkResponseShape({ rObject: [] }, 'allergy'), null);
  assert.equal(checkResponseShape({ robject: [] }, 'medication'), null);
  assert.equal(checkResponseShape({ errorCode: 'E01', message: 'x' }, 'allergy'), '缺少 rObject');
  assert.equal(checkResponseShape(null, 'labdata'), '不是物件');
  assert.match(checkResponseShape({ foo: 1 }, 'medDays'), /無法辨識/);
  const c = classifyFetchError(new ResponseShapeError('缺少 rObject'));
  assert.deepEqual([c.status, c.httpStatus], ['failed', 200]);
  assert.equal(toSourceStatus({ status: c.status, recordCount: 0, message: c.message }).status, 'failed');
});

// ---------- 第二輪複審案例 ----------
test('Child-Pugh 第二輪：名稱正向辨識、單位相容優先、區間分帶、合理範圍、預填精度', async () => {
  const r = (c, n, v, u, d = '2025-03-10') => row(c, n, v, u, d);
  const base = [r('09029C', 'T-Bil', 1, 'mg/dL', '2025-03-01'), r('09038C', 'Alb', 3.5, 'g/dL', '2025-03-01'), r('08026C', 'PT INR', 1.2, '', '2025-03-01')];
  const cp = (extraRows) => assessChildPugh({ lab: { rows: [...base, ...extraRows] }, med: null, diagnoses: { list: [] } });
  assert.equal(cp([r('09029C', 'Total bilirubin (Direct + Indirect)', 3.1, 'mg/dL')]).labPoints.bilirubin, null); // 名稱同時帶總量與直接 → 疑義（第三輪）
  assert.equal(cp([r('09029C', 'Conjugated bilirubin', 3.1, 'mg/dL')]).labPoints.bilirubin, 1); // 結合型排除，取較舊總量
  assert.equal(cp([r('08026C', 'PT INR', 2.4, 'mg/dL')]).labIssues[0].item, 'inr');
  const a = cp([r('08026C', 'PT/INR', 13, 'sec'), r('08026C', 'INR', 2.4, '')]);
  const b = cp([r('08026C', 'INR', 2.4, ''), r('08026C', 'PT/INR', 13, 'sec')]);
  assert.deepEqual([a.labPoints.inr, b.labPoints.inr], [3, 3]);
  for (const v of ['<0', '<2.0000000005', '<=2', '>=3']) assert.equal(cp([r('09029C', 'T-Bil', v, 'mg/dL')]).labPoints.bilirubin, null, v);
  assert.equal(cp([r('09029C', 'T-Bil', '>3', 'mg/dL')]).labPoints.bilirubin, 3);
  assert.equal(cp([r('09038C', 'Alb', 8, 'g/dL')]).labPoints.albumin, null);
  assert.equal(cp([r('08026C', 'INR', 0, '')]).labPoints.inr, null);
  assert.equal(cp([r('09029C', 'T-Bil', 3, '')]).labIssues[0].issue, '單位「未標」無法確定');
  // 預填保留計分精度：3.000001 估 3 分，頁面原樣重算也是 3 分
  const snap = buildPopupDemo();
  snap.data.labdata.rObject = snap.data.labdata.rObject.filter((x) => !['09029C', '09038C', '08026C'].includes(x.order_code));
  const lab = (code, item, value, unit) => ({ hosp: 'X;1', order_code: code, assay_item_name: item, assay_value: String(value), unit_data: unit, consult_value: '', real_inspect_date: '2099/01/01'.replace('2099/01/01', new Date().toISOString().slice(0, 10).replace(/-/g, '/')), recipe_date: '', assay_tp_cname: '生化', assay_method: '' });
  snap.data.labdata.rObject.push(lab('09029C', 'T-Bil', '3.000001', 'mg/dL'), lab('09038C', 'Albumin', 4, 'g/dL'), lab('08026C', 'PT INR', 1.2, ''));
  const { html } = await generateReport(snap, {});
  assert.match(html, /id="cp-bil" step="0.1" value="3.000001"/);
  assert.equal(extract(html).risk.childPugh.estimatedClass, 'B');
  assert.equal(computeChildPugh({ bilirubin: 3.000001, albumin: 4, inr: 1.2, ascites: 'none' }).cls, 'B');
});

test('回應格式第二輪：rObject 為 null／物件／字串、項目非物件都算失敗', async () => {
  const { checkResponseShape } = await import('../../src/report/fetchStatus.js');
  assert.equal(checkResponseShape({ errorCode: 'E01', rObject: null }, 'allergy'), '缺少 rObject');
  assert.equal(checkResponseShape({ rObject: { unexpected: true } }, 'allergy'), 'rObject 不是陣列');
  assert.equal(checkResponseShape({ rObject: 'x', robject: [{ a: 1 }] }, 'allergy'), 'rObject 不是陣列');
  assert.equal(checkResponseShape({ rObject: [null] }, 'allergy'), 'rObject 內含非物件項目');
  assert.equal(checkResponseShape({ rObject: '', robject: [{ a: 1 }] }, 'allergy'), null); // 與正規化同欄位
});

test('過敏第二輪：自由文字遮罩證號與憑證；只有嚴重度的列保留；NP 的 D 標記保留', async () => {
  const snap = buildDemoSnapshot();
  snap.data.allergy.rObject.push(
    { upload_flag: 'D', drug_name: 'Aspirin', del_reason: '誤植 A123456789', sympton_name: '皮疹 B287654321', upload_d: '114/03/01', hosp: 'X;1' },
    { upload_flag: 'D', drug_name: '', allerg_severity_level: '3-輕度', upload_d: '114/03/02', hosp: 'Y;2' },
    { upload_flag: 'D', drug_name: 'NP', upload_d: '114/03/03', hosp: 'Z;3' },
  );
  const { html } = await generateReport(snap, {});
  for (const v of ['A123456789', 'B287654321']) assert.ok(!html.includes(v), v);
  const data = extract(html).allergy;
  assert.ok(data.records.some((x) => x.delReason === '誤植 A12****789'));
  // 憑證：快照驗證本來就會整份拒絕；單元層再確認過敏文字也會移除
  const u = analyzeAllergies([{ drug_name: 'X', del_reason: 'eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjMifQ.sig' }], 'success');
  assert.equal(u.allergies[0].delReason, '[已移除憑證]');
  assert.ok(data.records.some((x) => x.nameMissing && x.severity === '3-輕度'));
  assert.ok(data.noAllergyDeclarations.some((d) => d.text === 'NP' && d.possiblyDeleted));
});

test('頁首：權限清單未列時寫明未查詢；生日格式不符或晚於擷取日時標明', async () => {
  const nl = buildDemoSnapshot({ overrides: { sources: { allergy: { status: 'no_data', fetchedAt: null, recordCount: 0, reason: 'not_listed' } } } });
  const r = await generateReport(nl, {});
  assert.match(r.html, /資料來源皆已處理；其中健保雲端未提供：過敏紀錄（權限清單未列，本報告未查詢/);
  const bad = buildDemoSnapshot();
  bad.patient.birthday = '1020231';
  bad.patient.age = null;
  assert.match((await generateReport(bad, {})).html, /生日格式不符（1020231）/);
  const fut = buildDemoSnapshot();
  fut.patient.birthday = '1151231';
  fut.patient.age = null;
  assert.match((await generateReport(fut, {})).html, /生日 1151231（晚於擷取日或無法計算年齡）/);
});

test('PREVENT：診斷或用藥來源沒拿到時，糖尿病不預填為「否」', async () => {
  const snap = buildDemoSnapshot({ overrides: { sources: { medication: { status: 'failed', fetchedAt: null, recordCount: 0 } } } });
  for (const k of ['chinesemed', 'surgery', 'discharge']) snap.sources[k] = { status: 'failed', fetchedAt: null, recordCount: 0 };
  const { html } = await generateReport(snap, {});
  const pv = extract(html).risk.preventInputs;
  assert.equal(pv.dm, null);
});

// ---------- 第三輪複審案例 ----------
test('Child-Pugh 第三輪：名稱疑義與合併多值不往回取舊值；原單位比較切點；預填完整位數', async () => {
  const r = (c, n, v, u, extra = {}) => ({ ...row(c, n, v, u, '2025-03-10'), ...extra });
  const base = [row('09029C', 'T-Bil', 1, 'mg/dL', '2025-03-01'), row('09038C', 'Alb', 3.5, 'g/dL', '2025-03-01'), row('08026C', 'PT INR', 1.2, '', '2025-03-01')];
  const cp = (extraRows) => assessChildPugh({ lab: { rows: [...base, ...extraRows] }, med: null, diagnoses: { list: [] } });
  for (const n of ['Direct bilirubin (total bilirubin panel)', 'Total bilirubin (Direct + Indirect)']) {
    const c = cp([r('09029C', n, 3.1, 'mg/dL')]);
    assert.equal(c.labPoints.bilirubin, null, n);
    assert.match(c.labIssues[0].issue, /無法確定是總膽紅素/);
  }
  for (const n of ['Bilirubin D', 'BIL-D', 'DBIL']) assert.equal(cp([r('09029C', n, 3.1, 'mg/dL')]).labPoints.bilirubin, 1, n); // 直接膽紅素排除，取較舊總量
  const m = cp([r('09029C', 'T-Bil', '3.1–5', 'mg/dL', { multiple: true })]);
  assert.equal(m.labPoints.bilirubin, null);
  assert.match(m.labIssues[0].issue, /多個數值合併/);
  assert.equal(cp([r('09029C', 'T-Bil', '>51.3', 'umol/L')]).labPoints.bilirubin, 3);
  assert.equal(cp([r('09029C', 'T-Bil', '51.3', 'umol/L')]).labPoints.bilirubin, 2);
  assert.equal(cp([r('09038C', 'Alb', '<28', 'g/L')]).labPoints.albumin, 3);
  const pre = assessChildPugh({ lab: { rows: [r('09029C', 'T-Bil', '3.000000000001', 'mg/dL'), r('09038C', 'Alb', 4, 'g/dL'), r('08026C', 'INR', 1.2, '')] }, med: null, diagnoses: { list: [] } });
  assert.equal(pre.bilirubin.prefill, '3.000000000001');
  assert.equal(pre.estimatedClass, 'B');
  assert.equal(computeChildPugh({ bilirubin: Number(pre.bilirubin.prefill), albumin: 4, inr: 1.2, ascites: 'none' }).cls, 'B');
});

test('過敏第三輪：小寫與全形證號也遮罩；無法辨識的列不當查無；D 聲明完整計數', async () => {
  const { redactFreeText } = await import('../../src/report/util.js');
  assert.equal(redactFreeText('a123456789'), 'A12****789');
  assert.equal(redactFreeText('ａ１２３４５６７８９'), 'A12****789');
  const snap = buildDemoSnapshot();
  snap.data.allergy.rObject = [{ drug_name: 'X', del_reason: 'ａ１２３４５６７８９', sympton_name: 'b287654321', upload_d: '114/01/01' }];
  const { html } = await generateReport(snap, {});
  for (const v of ['ａ１２３４５６７８９', 'a123456789', 'b287654321', 'B287654321']) assert.ok(!html.includes(v), v);
  const unrec = analyzeAllergies([{}, { upload_d: '114/01/01' }], 'success');
  assert.equal(unrec.unrecognizedCount, 2);
  const u = buildDemoSnapshot();
  u.data.allergy.rObject = [{}];
  const uh = (await generateReport(u, {})).html;
  assert.match(uh, /過敏紀錄有 1 筆內容無法辨識/);
  assert.equal(extract(uh).allergy.unrecognizedCount, 1);
  const d = buildDemoSnapshot();
  d.data.allergy.rObject = ['111', '112', '113', '114'].map((y, i) => ({ drug_name: 'NP', upload_d: `${y}/01/01`, hosp: `H${i};1`, upload_flag: i === 3 ? 'D' : 'I' }));
  d.data.allergy.rObject.push({ drug_name: 'NP', upload_d: '110/01/01', hosp: 'R;1', upload_flag: 'I', del_reason: '重複' });
  const dh = (await generateReport(d, {})).html;
  assert.match(dh, /其中 2 筆標記 D 或有刪除原因/);
  assert.match(dh, /有刪除原因/);
});

test('PREVENT 第三輪：未確認的糖尿病／降壓藥／statin 不能當成「無」計算', async () => {
  const snap = buildDemoSnapshot({ overrides: { sources: { medication: { status: 'failed', fetchedAt: null, recordCount: 0 } } } });
  for (const k of ['chinesemed', 'surgery', 'discharge']) snap.sources[k] = { status: 'failed', fetchedAt: null, recordCount: 0 };
  const { html } = await generateReport(snap, {});
  for (const id of ['pv-dm', 'pv-bptx', 'pv-statin']) {
    assert.match(html, new RegExp(`<input type="radio" name="${id}" id="${id}-y"> 有</label> <label><input type="radio" name="${id}" id="${id}-n"> 無`), id);
  }
  assert.match(REPORT_SCRIPT, /dm: tri\('pv-dm'\), bpTx: tri\('pv-bptx'\), statin: tri\('pv-statin'\)/);
  const { prevent10 } = await import('../../src/report/prevent.js');
  const r = prevent10({ sex: 'male', age: 60, tcMgDl: 170, hdlMgDl: 50, egfr: 85, sbp: 120, smoking: false, dm: null, bpTx: null, statin: null });
  assert.equal(r.ok, false);
});

test('機器資料：晚於擷取日的生日不輸出', async () => {
  const snap = buildDemoSnapshot();
  snap.patient.birthday = '1151231';
  snap.patient.age = null;
  assert.equal(extract((await generateReport(snap, {})).html).patient.birthday, '');
});

// ---------- 第四輪複審案例 ----------
test('Child-Pugh 第四輪：同日採較高膽紅素且與列序無關；預填與自動計分同一個數字', () => {
  const d = '2025-03-10';
  const r = (n, v, u, h, extra = {}) => ({ orderCode: '09029C', itemName: n, value: String(v), unit: u, date: d, hosp: h, ...extra });
  const others = [{ orderCode: '09038C', itemName: 'Alb', value: '4', unit: 'g/dL', date: d }, { orderCode: '08026C', itemName: 'INR', value: '1.2', unit: '', date: d }];
  const cp = (bils) => assessChildPugh({ lab: { rows: [...bils, ...others] }, med: null, diagnoses: { list: [] } });
  const fwd = cp([r('T-Bil', 1, 'mg/dL', '甲'), r('T-Bil', 3.1, 'mg/dL', '乙')]);
  const rev = cp([r('T-Bil', 3.1, 'mg/dL', '乙'), r('T-Bil', 1, 'mg/dL', '甲')]);
  assert.deepEqual([fwd.estimatedClass, rev.estimatedClass], ['B', 'B']);
  assert.equal(fwd.bilirubin.labSelection.raw, '3.1');
  assert.equal(fwd.bilirubin.labSelection.sameDayOtherCount, 1);
  assert.equal(cp([r('T-Bil', 1, 'mg/dL', '甲'), r('T-Bil', 1.2, 'mg/dL', '乙')]).estimatedClass, 'A'); // 同分帶可採用
  assert.equal(cp([r('T-Bil', '3.1,5', 'mg/dL', '甲', { multiple: true }), r('T-Bil', 1, 'mg/dL', '乙')]).estimatedClass, null);
  const p = cp([r('T-Bil', '51.300000000000004', 'umol/L', '甲')]);
  assert.equal(computeChildPugh({ bilirubin: Number(p.bilirubin.prefill), albumin: 4, inr: 1.2, ascites: 'none' }).points.bilirubin, p.labPoints.bilirubin);
});

test('遮罩第四輪：證號緊接 ID 欄標也遮；健保藥碼（舊式居留證同形）不遮', async () => {
  const { redactFreeText } = await import('../../src/report/util.js');
  assert.equal(redactFreeText('IDA123456789'), 'IDA12****789');
  assert.equal(redactFreeText('PIDb287654321'), 'PIDB28****321');
  assert.equal(redactFreeText('過敏 AC57777100'), '過敏 AC57777100');
  const a = analyzeAllergies([{ drug_name: 'AC57777100', upload_d: '114/01/01' }], 'success');
  assert.deepEqual(a.allergies[0].matchKeys, ['AC57777100']);
});

test('過敏表格第四輪：標記 D 與只有刪除原因分開計', async () => {
  const snap = buildDemoSnapshot();
  snap.data.allergy.rObject = [{ drug_name: 'Aspirin', upload_flag: 'I', del_reason: '備註', upload_d: '114/01/01' }];
  const { html } = await generateReport(snap, {});
  assert.match(html, /1 筆有刪除原因/);
  assert.doesNotMatch(html, /筆標記 D（可能為刪除/);
});

// ---------- 第五輪複審案例 ----------
test('Child-Pugh 第五輪：同一代表值可套一般與膽道切點，合併多值仍不計分', () => {
  const d = '2025-03-10';
  const r = (v, u, h, extra = {}) => ({ orderCode: '09029C', itemName: 'T-Bil', value: String(v), unit: u, date: d, hosp: h, ...extra });
  const others = [{ orderCode: '09038C', itemName: 'Alb', value: '4', unit: 'g/dL', date: d }, { orderCode: '08026C', itemName: 'INR', value: '1.2', unit: '', date: d }];
  const pbc = { list: [{ code: 'K743', displayCode: 'K74.3', name: 'PBC', lastDate: d, visitCount: 1 }] };
  const cp = (bils, dx = { list: [] }) => assessChildPugh({ lab: { rows: [...bils, ...others] }, med: null, diagnoses: dx });
  for (const order of [[r(1, 'mg/dL', '甲'), r(3.1, 'mg/dL', '乙')], [r(3.1, 'mg/dL', '乙'), r(1, 'mg/dL', '甲')]]) {
    const c = cp(order, pbc);
    assert.equal(c.estimatedClass, 'A');
    assert.equal(c.bilirubin.prefill, '3.1');
    assert.equal(cp(order).estimatedClass, 'B');
  }
  assert.equal(cp([r(4, 'mg/dL', '甲'), r(11, 'mg/dL', '乙')]).estimatedClass, 'B');
  assert.equal(cp([r('3.1,5', '', '甲', { multiple: true }), r(1, 'mg/dL', '乙')]).estimatedClass, null);
});

test('遮罩第五輪：有欄標的舊式居留證號遮罩，無欄標的同形藥碼保留', async () => {
  const { redactFreeText } = await import('../../src/report/util.js');
  assert.equal(redactFreeText('舊式居留證號AC12345678'), '舊式居留證號AC1****678');
  assert.equal(redactFreeText('ARC: ab12345678'), 'ARC: AB1****678');
  assert.equal(redactFreeText('AC57777100'), 'AC57777100');
  assert.equal(redactFreeText('藥碼 AC57777100'), '藥碼 AC57777100');
});

// ---------- 第六輪複審案例 ----------
test('遮罩第六輪：英文單字字尾的 ID 不當欄標，藥碼與比對鍵完整保留；ARC No. 也遮', async () => {
  const { redactFreeText } = await import('../../src/report/util.js');
  for (const s of ['SOLID AC57777100', 'LIPID AC57777100', 'SOLIDA123456789', 'ACID AC57777100']) assert.equal(redactFreeText(s), s, s);
  assert.equal(redactFreeText('ARC No.：AC12345678'), 'ARC No.:AC1****678');
  assert.equal(redactFreeText('ID AC12345678'), 'ID AC1****678');
  assert.equal(redactFreeText('IDA123456789'), 'IDA12****789');
  const a = analyzeAllergies([{ drug_name: 'SOLID AC57777100', upload_d: '114/01/01' }], 'success');
  assert.deepEqual(a.allergies[0].matchKeys, ['SOLIDAC57777100']);
});

test('Child-Pugh 第六輪：PT 秒數的合併列不擋同日有效 INR；無單位合併列仍擋', () => {
  const d = '2025-03-10';
  const base = [{ orderCode: '09029C', itemName: 'T-Bil', value: '1', unit: 'mg/dL', date: d }, { orderCode: '09038C', itemName: 'Alb', value: '4', unit: 'g/dL', date: d }];
  const cp = (inrs) => assessChildPugh({ lab: { rows: [...base, ...inrs] }, med: null, diagnoses: { list: [] } });
  const ok = cp([{ orderCode: '08026C', itemName: 'PT/INR', value: '12,13', unit: 'sec', date: d, multiple: true }, { orderCode: '08026C', itemName: 'INR', value: '1.2', unit: '', date: d }]);
  assert.equal(ok.estimatedClass, 'A');
  const bad = cp([{ orderCode: '08026C', itemName: 'INR', value: '1.2,2.5', unit: '', date: d, multiple: true }, { orderCode: '08026C', itemName: 'INR', value: '1.2', unit: '', date: d }]);
  assert.equal(bad.estimatedClass, null);
});
