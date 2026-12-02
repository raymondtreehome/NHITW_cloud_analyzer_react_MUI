/* global process, URL */
// 肥胖之類流感患者：BMI 計算、未滿 18 歲第 95 百分位、與 PREVENT 連動
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { bmiFromHeightWeight, obesityThreshold, assessObesity, judgeObesity, CHILD_BMI_P95 } from '../../src/report/bmi.js';
import { ageFromRocBirthday, parseRocBirthday } from '../../src/report/util.js';
import { generateReport } from '../../src/report/index.js';
import { REPORT_SCRIPT } from '../../src/report/reportScript.js';
import { buildDemoSnapshot } from '../../tools/report/demoSnapshot.mjs';
import { loadPlaywright } from './helpers/playwright.mjs';

const extract = (html) => JSON.parse(html.match(/<script type="application\/json" id="nhitw-data">([\s\S]*?)<\/script>/)[1]);

test('第 95 百分位表：與疾管署附件（tests/report/fixtures）逐列逐值相同', () => {
  const txt = fs.readFileSync(new URL('./fixtures/cdc-child-bmi-p95-11408.txt', import.meta.url), 'utf8');
  const rows = txt.split('\n').map((l) => l.trim().split(/\s+/)).filter((c) => c.length === 3 && /^\d+(\.\d)?$/.test(c[0]) && /^\d+\.\d$/.test(c[1])).map((c) => c.map(Number));
  assert.equal(rows.length, 36);
  assert.deepEqual(CHILD_BMI_P95.map((r) => [...r]), rows);
});

test('BMI：完整精度，四捨五入不影響判定', () => {
  assert.ok(Math.abs(bmiFromHeightWeight(170, 70) - 24.2214) < 1e-3);
  assert.equal(bmiFromHeightWeight(NaN, 70), null);
  assert.equal(bmiFromHeightWeight(1.7, 70), null); // 誤填公尺
  const nearly = assessObesity({ heightCm: 170, weightKg: 86.6, ageMonths: 400, sex: '男' }); // 29.965
  assert.equal(nearly.obese, false);
  assert.equal(assessObesity({ heightCm: 170, weightKg: 86.7, ageMonths: 400, sex: '男' }).obese, true); // 30.0
});

test('BMI ≧ 30 不論年齡性別都符合；未滿 18 歲性別不明且 <30 → 無法判定', () => {
  assert.deepEqual(assessObesity({ heightCm: 170, weightKg: 90, ageMonths: 150, sex: '' }).obese, true);
  assert.equal(assessObesity({ heightCm: 170, weightKg: 90, ageMonths: 150, sex: '' }).by, 'bmi30');
  assert.equal(assessObesity({ heightCm: 150, weightKg: 50, ageMonths: 150, sex: '' }).obese, null);
  assert.deepEqual(judgeObesity(25, true, 24.2), { obese: true, by: 'child_p95' });
  assert.deepEqual(judgeObesity(25, false, NaN), { obese: false, by: null });
  assert.deepEqual(judgeObesity(NaN, true, 24.2), { obese: null, by: null });
});

test('生日：6 碼補 0、不合曆法拒絕、未來生日拒絕；滿月與 2/29 規則', () => {
  assert.equal(parseRocBirthday('970229').roc7, '0970229'); // 2008 閏年
  assert.equal(parseRocBirthday('1020231'), null);
  assert.equal(parseRocBirthday('1030229'), null); // 2014 非閏年
  const at = (y, m, d) => new Date(y, m - 1, d, 12);
  assert.equal(ageFromRocBirthday('1151231', at(2026, 11, 29)), null);
  assert.equal(ageFromRocBirthday('0970229', at(2026, 2, 28)).months, 215); // 18 歲前一天
  assert.equal(ageFromRocBirthday('0970229', at(2026, 3, 1)).months, 216); // 3/1 滿 18
  assert.equal(ageFromRocBirthday('1020531', at(2014, 11, 30)).months, 17);
  assert.equal(ageFromRocBirthday('1020531', at(2014, 12, 1)).months, 18);
  for (let m = 0; m < 216; m++) {
    for (const [sex, col] of [['男', 1], ['女', 2]]) {
      const want = CHILD_BMI_P95.filter((r) => r[0] * 12 <= m).pop()[col];
      assert.equal(obesityThreshold(m, sex, CHILD_BMI_P95).threshold, want);
    }
  }
});

test('門檻：18 歲（216 個月）起 BMI≧30；未滿 18 歲取不超過年齡的最近半歲列', () => {
  assert.deepEqual(obesityThreshold(216, '男', CHILD_BMI_P95), { rule: 'adult', threshold: 30, row: null, error: null });
  assert.equal(obesityThreshold(215, '男', CHILD_BMI_P95).threshold, 25.6);
  assert.deepEqual(obesityThreshold(152, '男', CHILD_BMI_P95), { rule: 'child_p95', threshold: 24.2, row: 12.5, error: null }); // 12 歲 8 個月
  assert.equal(obesityThreshold(149, '女', CHILD_BMI_P95).threshold, 23.5); // 12 歲 5 個月 → 12 列
  assert.equal(obesityThreshold(150, '女', CHILD_BMI_P95).row, 12.5);
  assert.equal(obesityThreshold(100, '', CHILD_BMI_P95).threshold, null);
  assert.equal(obesityThreshold(NaN, '男', CHILD_BMI_P95).error, '年齡不明');
  assert.equal(assessObesity({ heightCm: 150, weightKg: 55, ageMonths: 152, sex: '男' }).obese, true); // 24.4 ≧ 24.2
  assert.equal(assessObesity({ heightCm: 150, weightKg: 54, ageMonths: 152, sex: '男' }).obese, false); // 24.0
});

test('報告：流感區有身高體重欄位與門檻，PREVENT 改用同一組身高體重', async () => {
  const snap = buildDemoSnapshot();
  snap.patient.birthday = '1030420'; // 2014-04-20，報告日 2025-03-25 → 10 歲 11 個月
  snap.patient.age = 10;
  const { html } = await generateReport(snap, {});
  assert.match(html, /id="flu-bmi" data-rule="child_p95" data-threshold="22.9"/);
  assert.match(html, /男性 10\.5 歲列第 95 百分位 BMI ≧ 22\.9（實際 10 歲 11 個月）/);
  assert.equal((html.match(/class="hw-h"/g) || []).length, 2);
  assert.ok(!html.includes('id="pv-bmi"'));
  assert.deepEqual(extract(html).fluRisk.obesity, { ageMonths: 131, sex: '男', rule: 'child_p95', threshold: 22.9, row: 10.5, error: null });
  const adult = await generateReport(buildDemoSnapshot(), {});
  assert.match(adult.html, /id="flu-bmi" data-rule="adult" data-threshold="30"/);
  assert.ok(!adult.html.includes('BMI ≧ 30（兒童青少年依肥胖定義）'));
});

test('內嵌 bmiFromHeightWeight 與 Node 版本相同；PREVENT 從身高體重取 BMI', () => {
  const fnSrc = REPORT_SCRIPT.match(/var bmiFromHeightWeight = (function[\s\S]*?\n\})\s*;\n\s*var judgeObesity/);
  assert.ok(fnSrc, '找不到嵌入的 bmiFromHeightWeight');
  const fn = new Function(`return (${fnSrc[1]});`)();
  for (const [h, w] of [[170, 70], [120, 30], [1.7, 70], [165.5, 88.2]]) assert.equal(fn(h, w), bmiFromHeightWeight(h, w));
  const js = REPORT_SCRIPT.match(/var judgeObesity = (function[\s\S]*?\n\})\s*;\n\s*function hwBmi/);
  assert.ok(js, '找不到嵌入的 judgeObesity');
  const j = new Function(`return (${js[1]});`)();
  for (const args of [[29.97, false, NaN], [31, true, NaN], [25, true, 24.2], [24, true, 24.2], [NaN, true, 1]]) assert.deepEqual(j(...args), judgeObesity(...args));
  assert.match(REPORT_SCRIPT, /var bmi = hwBmi\(\); if \(bmi !== null\) input\.bmi = bmi;/);
});

// 真的瀏覽器：身高體重雙向同步、肥胖判定、PREVENT 舊結果清除（沒有 Playwright 時略過）
test('頁面：身高體重同步、判定、PREVENT 結果在改值後清除', { timeout: 60000 }, async (t) => {
  const pw = loadPlaywright();
  if (!pw) { t.skip('沒有 Playwright'); return; }
  const { html } = await generateReport(buildDemoSnapshot(), {});
  const file = `/tmp/nhitw-bmi-test-${process.pid}.html`;
  fs.writeFileSync(file, html);
  const browser = await pw.chromium.launch();
  try {
    const page = await browser.newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.goto(`file://${file}`);
    await page.fill('#flu-bmi input.hw-h', '170');
    await page.fill('#flu-bmi input.hw-w', '86.6');
    assert.equal(await page.textContent('#flu-bmi .bmi-val'), '30.0');
    assert.match(await page.textContent('#flu-bmi-out'), /未達肥胖條件/); // 29.965 不符合
    assert.equal(await page.inputValue('.pvform input.hw-w'), '86.6');
    await page.fill('#pv-sbp', '140');
    await page.check('#pv-smk-n');
    await page.click('#pv-calc');
    assert.match(await page.textContent('#pv-out'), /心衰竭/);
    await page.fill('.pvform input.hw-w', '120'); // BMI 41.5
    assert.equal(await page.inputValue('#flu-bmi input.hw-w'), '120');
    assert.match(await page.textContent('#flu-bmi-out'), /符合「肥胖之類流感患者」（BMI ≧ 30）/);
    assert.equal(await page.textContent('#pv-out'), '（身高體重已變更，請重新計算）');
    await page.click('#pv-calc');
    const out = await page.textContent('#pv-out');
    assert.match(out, /10 年整體心血管疾病 \d/);
    assert.match(out, /心衰竭未計算/);
    const dmNow = await page.isChecked('#pv-dm-y');
    await page.check(dmNow ? '#pv-dm-n' : '#pv-dm-y');
    assert.equal(await page.textContent('#pv-out'), '（輸入已變更，請重新計算）');
    await page.click('#pv-calc');
    await page.locator('#pv-sbp').pressSequentially('5'); // 只有 input 事件
    assert.equal(await page.textContent('#pv-out'), '（輸入已變更，請重新計算）');
    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
    fs.rmSync(file, { force: true });
  }
});

test('BMI 第二輪：剛好等於門檻算符合；年齡不明不判「未達」', () => {
  assert.equal(assessObesity({ heightCm: 160, weightKg: 76.8, ageMonths: 400, sex: '男' }).obese, true); // 29.999999999999993
  assert.equal(assessObesity({ heightCm: 150, weightKg: 42.3, ageMonths: 72, sex: '女' }).obese, true); // 恰 18.8
  assert.equal(assessObesity({ heightCm: 170, weightKg: 70, ageMonths: NaN, sex: '男' }).obese, null);
});

test('年齡以台灣日期計算，與執行環境時區無關', () => {
  const at = new Date('2026-02-28T16:05:00Z'); // 台灣 2026-03-01 00:05
  assert.equal(ageFromRocBirthday('0970229', at).months, 216);
  assert.equal(ageFromRocBirthday('0970229', new Date('2026-02-28T15:55:00Z')).months, 215); // 台灣 2/28 23:55
});
