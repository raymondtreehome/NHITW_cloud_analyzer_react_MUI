// 報告頁尾的免責聲明
import test from 'node:test';
import assert from 'node:assert/strict';
import { generateReport } from '../../src/report/index.js';
import { buildDemoSnapshot } from '../../tools/report/demoSnapshot.mjs';

test('報告頁尾含免責聲明', async () => {
  const { html } = await generateReport(buildDemoSnapshot());
  const footer = html.match(/<footer>([\s\S]*?)<\/footer>/);
  assert.ok(footer, '找不到頁尾');
  assert.match(footer[1], /免責聲明/);
  assert.match(footer[1], /不保證正確/);
  assert.match(footer[1], /請以原始資料與臨床判斷為準/);
});

test('報告頁尾說明每次另存、舊檔清理、身分欄位及手填資料', async () => {
  const { html } = await generateReport(buildDemoSnapshot());
  const [, footer] = html.match(/<footer>([\s\S]*?)<\/footer>/);
  assert.match(footer, /每次產生新檔，共用資料夾的舊檔不會自動刪除，請依院內規定定期清理/);
  assert.match(footer, /姓名、生日、部分身分證號/);
  assert.match(footer, /本報告實際呈現的資料/);
  assert.match(footer, /部分計算（如 PREVENT、Child-Pugh、肥胖檢核、待確認的 eGFR 選項）會用到醫師在頁面上手填或選取的數值/);
  assert.doesNotMatch(footer, /報告只保留一個診次|所有推導均可對照/);
});
