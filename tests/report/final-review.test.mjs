/* global AbortController */

import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL, URL } from 'node:url';
import { setTimeout, clearTimeout } from 'node:timers';
import { runInNewContext } from 'node:vm';
import { generateReport } from '../../src/report/index.js';
import * as fetchStatus from '../../src/report/fetchStatus.js';
import { buildSnapshotFromBatch } from '../../src/report/batchSnapshot.js';
import { buildDemoSnapshot } from '../../src/report/demoData.js';
import { loadPlaywright } from './helpers/playwright.mjs';

const extract = (html) => JSON.parse(html.match(/<script type="application\/json" id="nhitw-data">([\s\S]*?)<\/script>/)[1]);
const now = new Date('2026-11-29T06:00:00Z');
const lab = (order_code, assay_item_name, assay_value, unit_data, real_inspect_date = '2026/11/25') => ({
  hosp: '測試院所;門診;1', order_code, assay_item_name, assay_value, unit_data, real_inspect_date, consult_value: '',
});
const bil = (value, unit = 'mg/dL', date, name = 'T-Bilirubin') => lab('09029C', name, value, unit, date);
const egfr = (value, date) => lab('09015C', 'eGFR', value, 'mL/min', date);
const acr = (value, date) => lab('12111C', 'U-ACR', value, 'mg/g', date);
const withLabs = (rows) => {
  const snap = buildDemoSnapshot(now);
  snap.data.labdata.rObject = rows;
  snap.sources.labdata.recordCount = rows.length;
  return snap;
};
const withLiverLabs = (...rows) => withLabs([lab('09038C', 'Albumin', '4', 'g/dL'), lab('08026C', 'INR', '1.2', ''), ...rows]);

test('Child-Pugh：無時間且完全超出合理範圍的界限只在已確定最不利分帶時略過', async () => {
  for (const [value, invalid, expected] of [
    ['5.0', bil('<0.01'), 3], ['2.5', bil('<0.01'), null],
    ['5.0', bil('<0.01', 'mg/dL', '2026/11/25 16:00'), null],
    ['5.0', bil('***'), 3],
  ]) {
    const snap = withLiverLabs(bil(value, 'mg/dL', '2026/11/25 08:00'), invalid);
    const { html } = await generateReport(snap);
    const cp = extract(html).risk.childPugh;
    assert.equal(cp.labPoints.bilirubin, expected, `${value} + ${invalid.assay_value} (${invalid.real_inspect_date})`);
    if (expected === 3) assert.equal(cp.bilirubinMgDl.labSelection.raw, value);
    else assert.ok(cp.bilirubinMgDl.issue);
  }
  const { html } = await generateReport(withLiverLabs(bil('<=0.01')));
  assert.equal(extract(html).risk.childPugh.labPoints.bilirubin, 1);
});

test('UACR／UPCR：無時間且低於現有下限的界限保留已確定的 A3', async () => {
  for (const [code, name, high, moderate] of [['12111C', 'UACR', '500', '120'], ['09040C', 'UPCR', '600', '250']]) {
    const ratio = (value, date) => lab(code, name, value, 'mg/g', date);
    for (const [value, invalid, expected] of [[high, ratio('<0'), 'A3'], [moderate, ratio('<0'), null],
      [high, ratio('<0', '2026/11/25 16:00'), null]]) {
      const { html } = await generateReport(withLabs([egfr('80'), ratio(value, '2026/11/25 08:00'), invalid]));
      const { risk, elderly } = extract(html);
      assert.equal(risk.kdigo.aStage, expected, name);
      if (expected) {
        assert.equal(risk.kdigo.albuminuria.labSelection.raw, value);
        if (name === 'UACR') {
          for (const id of ['START-E4', 'START-J1']) assert.ok(elderly.results.some((rule) => rule.id === id), id);
        }
      } else assert.match(risk.kdigo.albuminuriaIssue, /數值無法判讀/);
    }
  }
});

test('Child-Pugh：原始同日總膽紅素先按單位比較，採較高值且與列序無關', async () => {
  const rows = [bil('3.1'), bil('3.1', 'µmol/L')];
  for (const entries of [rows, [...rows].reverse()]) {
    const { html } = await generateReport(withLiverLabs(...entries));
    const cp = extract(html).risk.childPugh;
    assert.equal(cp.estimatedScore, 7);
    assert.equal(cp.bilirubinMgDl.labSelection.raw, '3.1');
    assert.equal(cp.bilirubinMgDl.labSelection.unit, 'mg/dL');
    assert.equal(cp.bilirubinMgDl.labSelection.sameDayOtherCount, 1);
  }
  const { html } = await generateReport(withLiverLabs(bil('1'), bil('17.1', 'µmol/L')));
  assert.equal(extract(html).risk.childPugh.estimatedScore, 5);
});

test('Child-Pugh：保留最新無法判讀值、排除間接膽紅素、拒絕非法與未來日期', async () => {
  const old = bil('1', 'mg/dL', '2026/11/20');
  const assess = async (...rows) => extract((await generateReport(withLiverLabs(old, ...rows))).html).risk.childPugh;
  const unreadable = await assess(bil('***'));
  assert.equal(unreadable.bilirubinMgDl.raw, '無法判讀');
  assert.equal(unreadable.estimatedScore, null);
  assert.match(unreadable.labIssues[0].issue, /無法判讀/);
  for (const name of ['I-Bil', 'Indirect Bilirubin', '間接膽紅素']) {
    assert.equal((await assess(bil('3.1', 'mg/dL', undefined, name))).estimatedScore, 5, name);
  }
  for (const date of ['2026/11/31', '2026/11/26垃圾']) {
    const bad = await assess(bil('3.1', 'mg/dL', date));
    assert.equal(bad.estimatedScore, null);
    assert.equal(bad.bilirubinMgDl.date, date);
    assert.match(bad.labIssues[0].issue, /日期/);
  }
  assert.equal((await assess(bil('3.1', 'mg/dL', '2026/11/30'))).estimatedScore, 5);
  const futureOnly = await generateReport(withLiverLabs(bil('3.1', 'mg/dL', '2026/11/30')));
  assert.match(extract(futureOnly.html).risk.childPugh.labIssues[0].issue, /晚於擷取日/);
});

test('Child-Pugh：自由文字由報告及 JSON 去識別，藥碼保持原樣', async () => {
  const entry = bil('未出值，受檢者身分證號 A123456789', 'mg/dL', undefined, '總膽紅素 ARC No. AB12345678');
  entry.hosp = '診所 C223456789;門診;1';
  const { html } = await generateReport(withLiverLabs(entry));
  assert.doesNotMatch(html, /A123456789|AB12345678|C223456789/);
  const data = extract(html);
  const cp = data.risk.childPugh;
  assert.equal(cp.bilirubinMgDl.raw, '無法判讀');
  assert.match(cp.bilirubinMgDl.itemName, /AB1\*{4}678/);
  assert.match(cp.bilirubinMgDl.hosp, /C22\*{4}789/);
  assert.equal(cp.labIssues[0].issue, '數值無法判讀');
  assert.equal(data.products.some((x) => x.drugCode === 'AC57777100'), true);
});

function runReportScript(html, fields, selectAll, select = () => null) {
  const script = html.match(/<script>([\s\S]*?)<\/script>/)[1];
  runInNewContext(script, {
    document: {
      body: { getAttribute: () => null },
      getElementById: (id) => fields[id] ?? null,
      querySelector: select,
      querySelectorAll: selectAll,
    },
    window: { addEventListener() {} },
  });
}

function field(value = '') {
  const handlers = new Map();
  return { value, checked: false, textContent: '', addEventListener(type, cb) {
    if (!handlers.has(type)) handlers.set(type, []);
    handlers.get(type).push(cb);
  }, fire(type) { for (const cb of handlers.get(type) || []) cb(); } };
}

test('Child-Pugh：肝腦病變等輸入會清除舊分數，重算套用所選分級', async () => {
  const { html } = await generateReport(withLiverLabs(bil('1.2')));
  const asc = [field('none'), field('mild'), field('moderate')];
  asc[0].checked = true;
  const he = [field('none'), field('grade12'), field('grade34')];
  he[0].checked = true;
  const fields = { 'cp-bil': field('1.2'), 'cp-alb': field('3.9'), 'cp-inr': field('1.1'), 'cp-biliary': field(), 'cp-calc': field(), 'cp-out': field() };
  const inputs = ['cp-bil', 'cp-alb', 'cp-inr', 'cp-biliary'].map((k) => fields[k]).concat(asc);
  runReportScript(html, fields, (s) => /cp-asc/.test(s) ? (s.includes('cp-he') ? inputs.concat(he) : inputs) : [], (s) => {
    if (s.includes('cp-he')) return he.find((x) => x.checked);
    return s.includes('cp-asc') ? asc.find((x) => x.checked) : null;
  });
  const out = fields['cp-out'];
  fields['cp-calc'].fire('click');
  assert.match(out.textContent, /5 分，Class A/);
  // 一項檢驗改為 2 分，測試輕度跨 A／B。重度再增加 1 分。
  fields['cp-bil'].value = '2';
  fields['cp-bil'].fire('input');
  fields['cp-calc'].fire('click');
  assert.match(out.textContent, /6 分，Class A/);
  for (const [index, score] of [[1, 7], [2, 8]]) {
    he[index - 1].checked = false;
    he[index].checked = true;
    he[index].fire('change');
    assert.equal(out.textContent, '（輸入已變更，請重新計算）');
    fields['cp-calc'].fire('click');
    assert.equal(out.textContent, `${score} 分，Class B`);
  }
  he[2].checked = false;
  he[0].checked = true;
  fields['cp-bil'].value = '1.2';
  asc[0].checked = false;
  asc[2].checked = true;
  asc[2].fire('change');
  assert.match(out.textContent, /請重新計算/);
  fields['cp-calc'].fire('click');
  assert.match(out.textContent, /7 分，Class B/);
  for (const [id, type] of [['cp-bil', 'input'], ['cp-alb', 'input'], ['cp-inr', 'input'], ['cp-biliary', 'change']]) {
    fields[id].fire(type);
    assert.match(out.textContent, /請重新計算/, id);
    fields['cp-calc'].fire('click');
  }
  assert.match(html, /依擷取當下的檢驗/);
});

test('Child-Pugh 離線 Chromium：切換膽道切點更新膽紅素與來源，手填值優先', { timeout: 60000 }, async (t) => {
  const pw = loadPlaywright();
  if (!pw) { t.skip('沒有 Playwright'); return; }
  const snap = withLabs([
    { ...bil('5.0', 'mg/dL', '2026/11/25 08:00'), hosp: '甲院;門診;1' },
    { ...bil('<12'), hosp: '乙院;門診;2' },
    lab('09038C', 'Albumin', '3.9', 'g/dL'), lab('08026C', 'INR', '1.1', ''),
  ]);
  const { html } = await generateReport(snap);
  snap.data.medication.rObject[0].icd_code = 'K74.3';
  const pbc = await generateReport(snap);
  const dir = await mkdtemp(join(tmpdir(), 'nhitw-cp-cutoffs-'));
  let browser;
  try {
    const generalFile = join(dir, 'general.html');
    const pbcFile = join(dir, 'pbc.html');
    await writeFile(generalFile, html);
    await writeFile(pbcFile, pbc.html);
    browser = await pw.chromium.launch();
    const page = await browser.newPage({ offline: true });
    const external = [];
    const errors = [];
    page.on('request', (request) => { if (/^https?:/.test(request.url())) external.push(request.url()); });
    page.on('pageerror', (error) => errors.push(error.message));
    await page.goto(pathToFileURL(generalFile).href);
    const input = page.locator('#cp-bil');
    const biliary = page.locator('#cp-biliary');
    const result = page.locator('#cp-out');
    const status = page.locator('#cp-bil-status');
    const pendingText = '同日檢驗在此切點下無法確定分帶，請核對後手填';
    const manualText = '切點已變更，請確認膽紅素';
    const calculate = () => page.click('#cp-calc');

    assert.equal(Number(await input.inputValue()), 5);
    await calculate();
    assert.equal(await result.textContent(), '7 分，Class B');
    await biliary.check();
    assert.equal(await input.inputValue(), '');
    assert.equal(await status.textContent(), pendingText);
    assert.match(await page.locator('#cp-bil-biliary:visible').textContent(), /<12.*乙院/);
    assert.match(await result.textContent(), /請重新計算/);
    await calculate();
    assert.match(await result.textContent(), /^無法計算：總膽紅素未填/);
    await biliary.uncheck();
    assert.equal(Number(await input.inputValue()), 5);
    assert.equal(await status.textContent(), '');
    assert.match(await page.locator('#cp-bil-standard:visible').textContent(), /5.0.*甲院/);

    await input.fill('8');
    await calculate();
    await biliary.check();
    assert.equal(await input.inputValue(), '8');
    assert.equal(await status.textContent(), manualText);
    assert.match(await result.textContent(), /請重新計算/);
    await input.clear();
    await biliary.uncheck();
    assert.equal(await input.inputValue(), '');
    assert.equal(await status.textContent(), manualText);
    assert.equal(await page.textContent('#nhitw-data'), html.match(/id="nhitw-data">([\s\S]*?)<\/script>/)[1]);

    await page.goto(pathToFileURL(pbcFile).href);
    assert.equal(await biliary.isChecked(), true);
    assert.equal(await input.inputValue(), '');
    assert.equal(await status.textContent(), pendingText);
    assert.equal(extract(pbc.html).risk.childPugh.labPoints.bilirubin, null);
    await biliary.uncheck();
    assert.equal(Number(await input.inputValue()), 5);
    assert.deepEqual(external, []);
    assert.deepEqual(errors, []);
  } finally {
    await browser?.close();
    await rm(dir, { recursive: true, force: true });
  }
});

test('ASCVD：出院病摘未取得時須確認 PREVENT，取得中風病摘後停用', async () => {
  const snap = buildDemoSnapshot(now);
  snap.data.medication.rObject[0].icd_code = 'I48.0';
  snap.sources.discharge = { status: 'failed', httpStatus: 500 };
  const { html } = await generateReport(snap);
  const risk = extract(html).risk;
  assert.deepEqual(risk.ascvd.incompleteSources, ['出院']);
  assert.equal(risk.ascvd.secondaryPrevention, null);
  assert.equal(risk.preventInputs.dm, true); // 既有糖尿病陽性證據仍保留
  assert.match(html, /部分診斷來源未取得/);
  assert.match(html, /id="pv-confirm"/);
  const fields = { 'pv-calc': field(), 'pv-out': field(), 'pv-confirm': field(), 'pv-sex': field('male') };
  for (const [key, value] of Object.entries({ age: 66, tc: 195, hdl: 60, egfr: 65, sbp: 120 })) fields[`pv-${key}`] = field(String(value));
  for (const key of ['dm-y', 'bptx-n', 'statin-n', 'smk-n']) {
    fields[`pv-${key}`] = field();
    fields[`pv-${key}`].checked = true;
  }
  runReportScript(html, fields, (s) => s.includes('pv-confirm') ? [fields['pv-confirm']] : []);
  fields['pv-calc'].fire('click');
  assert.match(fields['pv-out'].textContent, /請先確認/);
  fields['pv-confirm'].checked = true;
  fields['pv-calc'].fire('click');
  assert.match(fields['pv-out'].textContent, /10 年整體心血管疾病/);
  fields['pv-confirm'].checked = false;
  fields['pv-confirm'].fire('change');
  assert.match(fields['pv-out'].textContent, /請重新計算/);
  snap.data.discharge.rObject = [{ icd_code: 'I63.0', out_date: '2026/11/22' }];
  snap.sources.discharge = { status: 'success', recordCount: 1 };
  const complete = await generateReport(snap);
  assert.equal(extract(complete.html).risk.ascvd.secondaryPrevention, true);
  assert.doesNotMatch(complete.html, /<button[^>]+id="pv-calc"|CHA₂DS₂/);
  assert.equal(Object.hasOwn(extract(complete.html).risk, 'chads'), false);
});

test('KDIGO：保留界限與原精度，僅確定持續異常或 CKD 診斷碼列入 ASCVD', async () => {
  const generate = async (rows) => extract((await generateReport(withLabs(rows))).html).risk;
  const prior = acr('30', '2026/07/20');
  const bounded = await generate([egfr('>60'), acr('<30'), prior]);
  assert.deepEqual(bounded.kdigo.egfrRawValues, ['>60']);
  assert.equal(bounded.kdigo.albuminuria.op, '<');
  assert.equal(bounded.kdigo.egfrStatus, 'pending');
  assert.deepEqual([bounded.kdigo.gStage, bounded.kdigo.aStage, bounded.kdigo.chronic, bounded.preventInputs.egfr], [null, null, 'unknown', null]);
  const precise = await generate([egfr('70'), acr('29.96'), prior]);
  assert.deepEqual([precise.kdigo.aStage, precise.kdigo.albuminuria.value, precise.kdigo.chronic], ['A1', 29.96, 'normal']);
  const uncertain = await generate([egfr('<=60'), acr('>=30'), prior]);
  assert.deepEqual([uncertain.kdigo.gStage, uncertain.kdigo.aStage, uncertain.kdigo.chronic], [null, null, 'unknown']);
  const low = await generate([egfr('＜15'), lab('09040C', 'UPCR', '>500', 'mg/g')]);
  assert.deepEqual([low.kdigo.gStage, low.kdigo.aStage, low.kdigo.egfr.op, low.kdigo.albuminuria.op], ['G5', 'A3', '<', '>']);
  const single = await generate([egfr('42'), acr('10')]);
  assert.equal(single.kdigo.chronic, 'not_shown');
  assert.ok(!single.ascvd.other.some((x) => x.key === 'ckd'));
  const persistent = await generate([egfr('42'), egfr('<15', '2026/07/20'), acr('10')]);
  assert.equal(persistent.kdigo.chronic, 'yes');
  assert.equal(persistent.ascvd.other.find((x) => x.key === 'ckd').basis, 'lab');
  const snap = withLabs([egfr('42'), acr('10')]);
  snap.data.medication.rObject[0].icd_code = 'N18.32';
  const documented = await generateReport(snap);
  assert.equal(extract(documented.html).risk.ascvd.other.find((x) => x.key === 'ckd').basis, 'dx');
  assert.match(documented.html, /慢性腎臟病[^<]*<span class="dxflag"/);
});

test('HTTP 200：實際擷取、正規化與快照拒絕錯誤包裝與無法辨識的資料列', async () => {
  const legacy = readFileSync(new URL('../../src/legacyContent.js', import.meta.url), 'utf8');
  const functions = legacy.slice(legacy.indexOf('function fetchSingleDataType('), legacy.indexOf('function saveToLocalStorage('));
  const cases = {
    chronicMed: { chrDataN: { bad: true }, chrDataY: [] },
    medDays: { robject: { bad: true } },
    labdata: { rObject: [{}] },
    allergy: { success: false, errorCode: 'E01', rObject: [] },
    discharge: { rObject: [{ unknown: true }] },
  };
  const window = {};
  const fetchResult = async (key, body) => runInNewContext(`${functions}
    fetchSingleDataType(key).catch((err) => createFailedDataResult(key, err));`, {
    ...fetchStatus, key, window, API_PATH_MAP: new Map([[key, key]]), DATA_VAR_MAP: new Map(),
    lastPatientId: 'fake', getApiHeaders: () => ({}), AbortController, setTimeout, clearTimeout,
    fetch: async () => ({ ok: true, json: async () => body }),
  });
  const results = [];
  for (const [key, body] of Object.entries(cases)) {
    const result = await fetchResult(key, body);
    assert.equal(result.status, 'failed', key);
    assert.equal(result.httpStatus, 200);
    results.push(result);
  }
  const medication = await fetchResult('medication', { robject: [] });
  const detail = { results: [...results, medication], startedAt: now.toISOString(), completedAt: now.toISOString() };
  const snap = buildSnapshotFromBatch({ detail, payload: { UserName: '測試病患' }, requestId: 'final-review', now });
  const { html, completeness } = await generateReport(snap);
  assert.equal(completeness.level, 'partial');
  const data = extract(html);
  assert.equal(data.labs, null);
  assert.doesNotMatch(html, /健保雲端查無檢驗紀錄/);
  assert.equal(data.sources.allergy.status, 'failed');
  assert.equal(data.allergy.records.length, 0);
  assert.equal(data.allergy.unrecognizedCount, 0);
  assert.equal(Object.hasOwn(data.sources.allergy, 'message'), false);
  assert.match(html, /回應格式不符/);

  assert.equal(fetchStatus.toSourceStatus(await fetchResult('chronicMed', { chrDataN: [], chrDataY: [] })).status, 'no_data');
  assert.equal(fetchStatus.toSourceStatus(await fetchResult('medDays', { rObject: [] })).status, 'no_data');
  const days = await fetchResult('medDays', [{ rObject: [{ ingredient: 'METFORMIN , 一般錠劑膠囊劑', pres_med_day: '7' }] }]);
  assert.equal(fetchStatus.toSourceStatus(days).recordCount, 1);
  const withDays = buildDemoSnapshot(now);
  withDays.data.medDays = days.data;
  assert.ok(extract((await generateReport(withDays)).html).products.some((p) => p.medDays.some((m) => m.remainingDays === 7)));

  const onlyUnreadable = buildDemoSnapshot(now);
  onlyUnreadable.data.labdata.rObject = [bil('***')];
  const unreadable = await generateReport(onlyUnreadable);
  assert.doesNotMatch(unreadable.html, /健保雲端查無檢驗紀錄/);
  assert.match(unreadable.html, /無法整理成檢驗趨勢/);
});

test('STOPP-C11／B13 與 START-J1：腎功能或檢驗狀態未知時不判為符合', async () => {
  const snap = withLabs([acr('50')]);
  snap.data.medication.rObject.push({
    drug_code: 'AC00000100', drug_ename: 'TEST WARFARIN', drug_atc7_code: 'B01AA03',
    drug_ing_name: 'Warfarin', drug_date: '2026/11/25', day: 28, icd_code: 'I48.0',
  });
  const check = async (id, found) => {
    const { html } = await generateReport(snap);
    const flag = extract(html).elderly.results.find((x) => x.id === id);
    assert.equal(!!flag, found, id);
    return html;
  };
  snap.sources.labdata = { status: 'failed', httpStatus: 500 };
  assert.doesNotMatch(await check('STOPP-C11', false), /使用 VKA；eGFR ≥15/);
  snap.sources.labdata = { status: 'success', recordCount: 1 };
  await check('START-J1', false);
  snap.data.labdata.rObject.push(egfr('<60'));
  await check('STOPP-C11', false);
  snap.data.labdata.rObject[1] = egfr('>=30');
  await check('STOPP-C11', false);
  snap.data.labdata.rObject[1] = egfr('42');
  await check('STOPP-C11', true);
  await check('START-J1', true);
  snap.data.medication.rObject.push(
    { drug_code: 'AC00000200', drug_ename: 'TEST SPIRONOLACTONE', drug_atc7_code: 'C03DA01', drug_date: '2026/11/25', day: 28 },
    { drug_code: 'AC00000300', drug_ename: 'TEST ACEI', drug_atc7_code: 'C09AA01', drug_date: '2026/11/25', day: 28 },
  );
  snap.sources.labdata = { status: 'failed', httpStatus: 500 };
  await check('STOPP-B13', false);
  snap.sources.labdata = { status: 'success', recordCount: 2 };
  await check('STOPP-B13', true);
  snap.data.labdata.rObject.push(lab('09022C', 'K', '>5.5', 'mmol/L'));
  await check('STOPP-B13', false);
  await check('STOPP-B12', true);
});

test('交付文件：來源狀態與空陣列讀取契約、打包前蓋版本戳', () => {
  const readDoc = (name) => readFileSync(new URL(`../../docs/report/${name}.md`, import.meta.url), 'utf8');
  const schema = readDoc('NHITW-DATA-SCHEMA');
  assert.match(schema, /message.*內部快照.*HTML.*nhitw-data/);
  assert.match(schema, /先查.*status.*reason.*unrecognizedCount/);
  assert.match(readDoc('ARCHITECTURE'), /npm run build[^\n]*stamp-build\.mjs --dist dist --build <YYYYMMDD-sha>[^\n]*打包/);
});
