// 端到端模擬（M4-A～C，非真實健保雲端）：
//   1. 載入 dist/ 擴充套件（需先 npm run build）
//   2. 以 Playwright 攔截 medcloud2.nhi.gov.tw，回傳假頁面、假 JWT 與原專案示範資料
//   3. 以模擬寫入程式（fake-host.mjs）接 Native Messaging，寫入暫存資料夾
//   4. 驗證：病患 A 自動存檔 → 按「請換卡再按我」切到病患 B（檢驗 API 500）→ B 自動存檔且標示不完整
// 執行：NODE_PATH=<playwright 所在 node_modules> node tools/report/e2e/run-e2e.cjs
// 只寫入系統暫存資料夾；不連任何外部網站（所有 medcloud2 請求都由本腳本回應，其餘請求一律中止）。
/* global process, __dirname, Buffer, console, setTimeout, URL, document, chrome, sessionStorage */
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { chromium } = require('playwright');

const ROOT = path.resolve(__dirname, '..', '..', '..');
const DIST = path.join(ROOT, 'dist');
const DATA = JSON.parse(fs.readFileSync(path.join(ROOT, 'tests/test_data/Fake_Data_250402.json'), 'utf8'));
const CHRONIC = JSON.parse(fs.readFileSync(path.join(ROOT, 'tests/report/fixtures/chronicMed_synthetic.json'), 'utf8'));
const HOST_NAME = 'tw.nhitw.report_writer';

function b64url(s) { return Buffer.from(s, 'utf8').toString('base64').replace(/=+$/, '').replace(/\+/g, '-').replace(/\//g, '_'); }
function jwt(p) {
  return `${b64url('{"alg":"none"}')}.${b64url(JSON.stringify({ Permission: '1.1,2.1,2.4,6.1', ...p, exp: Math.floor(Date.now() / 1000) + 3600 }))}.sig`;
}
const PATIENTS = {
  A: jwt({ UserID: 'Z100000001', UserName: '測試甲', UserSex: 'M', UserBirthday: '0500101' }),
  B: jwt({ UserID: 'Z200000002', UserName: '測試乙', UserSex: 'F', UserBirthday: '0600202' }),
  C: jwt({ UserID: 'Z100000003', UserName: '測試丙', UserSex: '', UserBirthday: '0700303' }),
  // 很久沒就醫：權限清單全空（健保雲端只列有資料的項目）
  D: jwt({ UserID: 'Z200000004', UserName: '測試丁', UserSex: '2', UserBirthday: '0800404', Permission: '' }),
  E: jwt({ UserID: 'Z100000005', UserName: '測試戊', UserSex: '1', UserBirthday: '0900505', Permission: '' }),
};

let PAGE_TOKEN = PATIENTS.A;
const page_html = () => `<!DOCTYPE html><html><head><meta charset="utf-8"><title>fake</title></head><body>
<a href="#" id="switch">請換卡再按我</a>
<script>sessionStorage.setItem('token', ${JSON.stringify(PAGE_TOKEN)});</script></body></html>`;

function apiBody(url, failLab) {
  if (url.includes('imue0008s02')) return { rObject: DATA.medication.rObject };
  if (url.includes('imue0008s05')) return CHRONIC.rObject[0];
  if (url.includes('imue0060s02')) return failLab ? null : { rObject: DATA.lab.rObject };
  if (url.includes('imue0120s01')) return DATA.medDays.rObject[0];
  if (url.includes('imue2000s01')) return { robject: DATA.patientSummary.rObject };
  return { rObject: [] };
}

async function waitFor(fn, ms = 20000) {
  const t0 = Date.now();
  for (;;) {
    const v = await fn();
    if (v) return v;
    if (Date.now() - t0 > ms) throw new Error('timeout waiting');
    await new Promise((r) => setTimeout(r, 250));
  }
}

(async () => {
  if (!fs.existsSync(path.join(DIST, 'manifest.json'))) throw new Error('請先 npm run build');
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'nhitw-e2e-'));
  const out = path.join(tmp, 'Reports');
  const profile = path.join(tmp, 'profile');
  fs.mkdirSync(out);
  fs.mkdirSync(path.join(profile, 'NativeMessagingHosts'), { recursive: true });

  const context = await chromium.launchPersistentContext(profile, {
    headless: true,
    channel: 'chromium', // 新版 headless 才會載入擴充套件
    args: [`--disable-extensions-except=${DIST}`, `--load-extension=${DIST}`],
  });
  let sw = context.serviceWorkers()[0] || await context.waitForEvent('serviceworker');
  const extId = new URL(sw.url()).host;

  // 登錄模擬寫入程式（Chromium 讀 <user-data-dir>/NativeMessagingHosts）
  const launcher = path.join(tmp, 'fake-host.sh');
  fs.writeFileSync(launcher, `#!/bin/sh\nFAKE_HOST_OUT='${out}' exec '${process.execPath}' '${path.join(__dirname, 'fake-host.mjs')}' "$@"\n`, { mode: 0o755 });
  fs.writeFileSync(path.join(profile, 'NativeMessagingHosts', `${HOST_NAME}.json`), JSON.stringify({
    name: HOST_NAME, description: 'fake', path: launcher, type: 'stdio', allowed_origins: [`chrome-extension://${extId}/`],
  }));

  let failLab = false;
  let slowMs = 0;
  let emptyApis = false;
  const external = [];
  await context.route('**/*', async (route) => {
    const url = route.request().url();
    if (url.startsWith('chrome-extension://') || url.startsWith('data:')) return route.continue();
    if (!url.startsWith('https://medcloud2.nhi.gov.tw/')) { external.push(url); return route.abort(); }
    if (url.includes('/imu/api/')) {
      if (slowMs) await new Promise((r) => setTimeout(r, slowMs));
      const body = emptyApis ? (url.includes('imue0008s05') ? { chrDataN: [], chrDataY: [] } : { rObject: [] }) : apiBody(url, failLab);
      if (body === null) return route.fulfill({ status: 500, body: 'err' });
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(body) });
    }
    return route.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', body: page_html() });
  });

  const page = await context.newPage();
  const logs = [];
  page.on('console', (m) => logs.push(`${m.type()}: ${m.text()}`));
  await page.goto('https://medcloud2.nhi.gov.tw/imu/IMUE1000/IMUE0008');

  const files = () => fs.readdirSync(out).filter((f) => f.endsWith('.html'));
  try {
    await waitFor(() => files().length >= 1);
  } catch (e) {
    const st = await page.evaluate(() => document.title).catch(() => '');
    console.log('頁面:', st, '\n', logs.slice(-30).join('\n'));
    const dbg = await context.newPage();
    await dbg.goto(`chrome-extension://${extId}/popup.html`);
    const st2 = await dbg.evaluate(() => new Promise((resolve) => {
      chrome.tabs.query({ url: 'https://medcloud2.nhi.gov.tw/*' }, (tabs) => {
        chrome.tabs.sendMessage(tabs[0].id, { action: 'nhitwReportGetStatus' }, (r) => resolve(r || chrome.runtime.lastError?.message));
      });
    }));
    console.log('控制器狀態:', JSON.stringify(st2));
    const chk = await dbg.evaluate(() => new Promise((resolve) => chrome.runtime.sendMessage({ action: 'nhitwReportCheckWriter' }, (r) => resolve(r || chrome.runtime.lastError?.message))));
    console.log('寫入程式檢查:', JSON.stringify(chk));
    throw e;
  }
  const first = files();
  console.log('病患 A 檔案：', first);

  // 換卡：按連結 → 換 token → 檢驗 API 改回 500
  failLab = true;
  // 模擬健保雲端重繪連結（原本只掛在初次載入的元素上，重繪後收不到點擊）
  await page.evaluate(() => { const old = document.getElementById('switch'); old.outerHTML = '<a href="#" id="switch"><span>請換卡再按我</span></a>'; });
  await page.click('#switch span');
  await page.evaluate((t) => sessionStorage.setItem('token', t), PATIENTS.B);
  await waitFor(() => files().length >= 2);
  await new Promise((r) => setTimeout(r, 3000)); // 等晚到的重複批次
  const all = files();
  const second = all.filter((f) => !first.includes(f));
  console.log('病患 B 檔案：', second);

  // 由 popup 讀狀態（等同醫師看到的狀態列）
  const popup = await context.newPage();
  await popup.goto(`chrome-extension://${extId}/popup.html`);
  await page.bringToFront();
  const getStatus = () => popup.evaluate(() => new Promise((resolve) => {
    chrome.tabs.query({ url: 'https://medcloud2.nhi.gov.tw/*' }, (tabs) => {
      chrome.tabs.sendMessage(tabs[0].id, { action: 'nhitwReportGetStatus' }, resolve);
    });
  }));
  const status = await getStatus();
  const chipB = await page.textContent('#nhitw-report-chip');

  // 情境：擷取中取出健保卡（API 變慢，擷取途中 token 消失）
  failLab = false;
  slowMs = 1500;
  await page.click('#switch');
  await page.evaluate((t) => sessionStorage.setItem('token', t), PATIENTS.C);
  await waitFor(async () => /擷取中/.test((await page.textContent('#nhitw-report-chip').catch(() => '')) || ''), 8000);
  const chipFetching = await page.textContent('#nhitw-report-chip');
  await page.evaluate(() => sessionStorage.removeItem('token'));
  const statusC = await waitFor(async () => { const st = await getStatus(); return st && st.state === 'FAILED' ? st : null; }, 15000);
  const chipC = await page.textContent('#nhitw-report-chip');
  await new Promise((r) => setTimeout(r, 1000));
  const filesAfterC = files();
  const debugEntries = await popup.evaluate(() => new Promise((resolve) => chrome.storage.local.get('nhitwReportDebugLog', (i) => resolve(i.nhitwReportDebugLog || []))));
  const debugText = JSON.stringify(debugEntries);

  // 情境：權限清單全空的病患（很久沒就醫）→ 仍應產生報告
  slowMs = 0;
  emptyApis = true;
  await page.click('#switch');
  await page.evaluate((t) => sessionStorage.setItem('token', t), PATIENTS.D);
  await waitFor(() => files().some((f) => f.startsWith('測試丁')), 15000).catch(() => null);
  const fileD = files().find((f) => f.startsWith('測試丁'));
  const htmlD = fileD ? fs.readFileSync(path.join(out, fileD), 'utf8') : '';
  const statusD = await getStatus();

  // 情境：沒有西藥紀錄的病患，健保雲端直接停在 IMUE0009（重新整理後的新頁面）→ 仍應啟動並產生報告
  PAGE_TOKEN = PATIENTS.E;
  await page.goto('https://medcloud2.nhi.gov.tw/imu/IMUE1000/IMUE0009');
  await waitFor(() => files().some((f) => f.startsWith('測試戊')), 15000).catch(() => null);
  const fileE = files().find((f) => f.startsWith('測試戊'));
  console.log('除錯紀錄事件：', [...new Set(debugEntries.map((e) => e.event))].join(','));
  const lastDone = debugEntries.filter((e) => e.event === 'batch_completed' || e.event === 'batch_discarded').map((e) => `${e.event}:${e.reason || e.completeness} fetchMs=${e.fetchMs} msSinceClick=${e.msSinceClick} token=${e.tokenState}`);
  console.log(lastDone.join('\n'));

  const htmlA = fs.readFileSync(path.join(out, first[0]), 'utf8');
  const htmlB = fs.readFileSync(path.join(out, second[0]), 'utf8');
  const checks = {
    'A 檔名為 測試甲-年齡性別-時間': /^測試甲-\d+Y男-\d{4}-\d{4}\.html$/.test(first[0]),
    'B 檔名為 測試乙-年齡性別-時間': /^測試乙-\d+Y女-\d{4}-\d{4}\.html$/.test(second[0]),
    'A 報告完整': htmlA.includes('content="complete"'),
    'B 報告標示不完整': htmlB.includes('content="partial"') && htmlB.includes('檢驗資料未取得'),
    'A 不含 B 的姓名': !htmlA.includes('測試乙'),
    'B 不含 A 的姓名': !htmlB.includes('測試甲'),
    '不含完整身分證': !htmlA.includes('Z100000001') && !htmlB.includes('Z200000002'),
    '不含 token': !htmlA.includes(PATIENTS.A.split('.')[1]) && !htmlB.includes(PATIENTS.B.split('.')[1]),
    'popup 狀態為 PARTIAL（病患乙）': status && status.state === 'PARTIAL' && status.patientName === '測試乙',
    '沒有對外連線': external.length === 0,
    '每位病患只有一份報告': first.length === 1 && second.length === 1 && all.length === 2,
    '頁面狀態條（乙）顯示可取卡': /可取卡/.test(chipB || ''),
    '擷取中狀態條顯示請勿取卡': /擷取中.*請勿取卡/.test(chipFetching || ''),
    '擷取中取卡 → FAILED 且提示重新插卡': statusC && /健保卡被取出/.test(statusC.message) && /健保卡被取出/.test(chipC || ''),
    '擷取中取卡 → 不產生報告': filesAfterC.length === 2,
    '除錯紀錄有計時（各來源耗時、按鈕到完成）': debugEntries.some((e) => e.event === 'source_done' && e.durationMs >= 1000) && debugEntries.some((e) => e.event === 'batch_discarded' && e.reason === 'token_missing' && e.msSinceClick > 0),
    '除錯紀錄不含姓名與身分證': !/測試[甲乙丙]|Z[12]0000000[123]/.test(debugText),
    '重繪後的換卡連結點擊都有偵測到（乙、丙兩次）': debugEntries.filter((e) => e.event === 'switch_clicked').length >= 2,
    '權限清單全空的病患仍產生報告': !!fileD && /^測試丁-\d+Y女-/.test(fileD) && statusD && statusD.state === 'COMPLETED',
    '停在 IMUE0009（無西藥紀錄頁）也會啟動並產生報告': !!fileE,
    '空病患報告寫明查無用藥與健保雲端未提供': /健保雲端查無西藥用藥紀錄/.test(htmlD) && /健保雲端未提供/.test(htmlD),
  };
  let failed = 0;
  for (const [k, v] of Object.entries(checks)) { console.log(`${v ? 'PASS' : 'FAIL'} ${k}`); if (!v) failed++; }
  if (failed) { console.log(logs.filter((l) => /error|報告/.test(l)).slice(-20).join('\n')); console.log('external:', external); }
  await context.close();
  fs.rmSync(tmp, { recursive: true, force: true });
  process.exit(failed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
