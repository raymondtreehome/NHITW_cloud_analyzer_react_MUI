/* global setTimeout */
// M4-A／M4-B 模擬環境：狀態機、快照、連續換人、API 失敗、手動按鈕。
import test from 'node:test';
import assert from 'node:assert/strict';

import { createReportController, REPORT_STATE } from '../../src/report/reportController.js';
import { classifyFetchError, toSourceStatus, FetchHttpError } from '../../src/report/fetchStatus.js';
import { generateReport } from '../../src/report/index.js';
import { buildDemoSnapshot } from '../../tools/report/demoSnapshot.mjs';

const DEMO = buildDemoSnapshot();

function results(overrides = {}) {
  const mk = (dataType, data) => ({ status: 'success', recordCount: data.rObject.length, dataType, data, fetchedAt: '2025-03-25T01:00:00.000Z' });
  const base = {
    medication: mk('medication', DEMO.data.medication),
    chronicMed: mk('chronicMed', DEMO.data.chronicMed),
    labdata: mk('labdata', DEMO.data.labdata),
    medDays: mk('medDays', DEMO.data.medDays),
    allergy: mk('allergy', DEMO.data.allergy),
    patientsummary: mk('patientsummary', DEMO.data.patientsummary),
    imaging: { status: 'nodata', recordCount: 0, dataType: 'imaging', data: { rObject: [] } },
  };
  return Object.values({ ...base, ...overrides });
}

function batch(id, patient, extra = {}) {
  return {
    batchId: id, patientIdAtStart: patient, patientIdAtEnd: patient,
    startedAt: '2025-03-25T01:00:00.000Z', completedAt: '2025-03-25T01:00:05.000Z', results: results(), ...extra,
  };
}

function setup({ auto = true, payload = { UserID: 'A123456789', UserName: '王小明', UserSex: 'M', UserBirthday: '0500101' }, save } = {}) {
  const env = { payload, saved: [], badges: [], auto };
  env.controller = createReportController({
    getTokenPayload: () => env.payload,
    now: () => new Date('2025-03-25T01:00:06.000Z'),
    loadSettings: async () => ({ autoGenerateReport: env.auto }),
    loadControlledTable: async () => null,
    generateReport,
    saveReport: save || (async (m) => { env.saved.push(m); return { ok: true, written: true, status: 'created', fileName: m.fileName }; }),
    setBadge: (t) => env.badges.push(t),
    setTimer: () => 1,
    clearTimer: () => {},
  });
  return env;
}

test('狀態分類：HTTP 401/403→未授權、500→失敗、Abort→逾時；成功 0 筆→無資料', () => {
  assert.equal(classifyFetchError(new FetchHttpError(401)).status, 'unauthorized');
  assert.equal(classifyFetchError(new FetchHttpError(500)).status, 'failed');
  const abort = new Error('x'); abort.name = 'AbortError';
  assert.equal(classifyFetchError(abort).status, 'timeout');
  assert.equal(classifyFetchError(new TypeError('Failed to fetch')).status, 'failed');
  assert.equal(toSourceStatus({ status: 'success', recordCount: 0 }).status, 'no_data');
  assert.equal(toSourceStatus({ status: 'skipped_unauthorized' }).status, 'no_data');
  assert.equal(toSourceStatus({ status: 'skipped_unauthorized' }).reason, 'not_listed');
  assert.equal(toSourceStatus(undefined).status, 'failed');
});

test('模式 A：完整擷取 → 自動產生並儲存一次，檔名為姓名＋擷取時間，不含身分證', async () => {
  const env = setup();
  env.controller.handleBatchStarted();
  assert.equal(env.controller.getStatus().state, REPORT_STATE.FETCHING);
  const r = await env.controller.handleBatch(batch('b1', 'A123456789'));
  assert.equal(r.ok, true);
  assert.equal(env.saved.length, 1);
  assert.match(env.saved[0].fileName, /^王小明-\d+Y男-\d{4}-\d{4}\.html$/);
  assert.equal(env.saved[0].html.includes('A123456789'), false);
  assert.ok(env.saved[0].html.includes('A12****789'));
  assert.equal(env.controller.getStatus().state, REPORT_STATE.COMPLETED);
  assert.equal(env.badges.at(-1), 'OK');
});

test('部分來源失敗 → 仍存檔但狀態 PARTIAL，報告標示未取得', async () => {
  const env = setup();
  const failedLab = { status: 'failed', recordCount: 0, dataType: 'labdata', data: { rObject: [] }, httpStatus: 500, message: 'HTTP 500' };
  await env.controller.handleBatch(batch('b1', 'A123456789', { results: results({ labdata: failedLab }) }));
  assert.equal(env.controller.getStatus().state, REPORT_STATE.PARTIAL);
  assert.equal(env.controller.getStatus().sources.labdata, 'failed');
  assert.match(env.saved[0].html, /檢驗資料未取得/);
});

test('全部來源失敗 → FAILED，不存檔', async () => {
  const env = setup();
  const f = (t) => ({ status: 'timeout', recordCount: 0, dataType: t, data: { rObject: [] } });
  await env.controller.handleBatch(batch('b1', 'A123456789', { results: ['medication', 'chronicMed', 'labdata', 'medDays', 'patientsummary'].map(f) }));
  assert.equal(env.controller.getStatus().state, REPORT_STATE.FAILED);
  assert.equal(env.saved.length, 0);
});

test('擷取期間換人（起訖病患不同、目前 token 不同、或含 stale）→ 丟棄，不存檔', async () => {
  const env = setup();
  await env.controller.handleBatch(batch('b1', 'A123456789', { patientIdAtEnd: 'B223456789' }));
  env.payload = { UserID: 'B223456789', UserName: '李大同' };
  await env.controller.handleBatch(batch('b2', 'A123456789'));
  const stale = { status: 'stale', recordCount: 0, dataType: 'labdata' };
  await env.controller.handleBatch(batch('b3', 'B223456789', { results: results({ labdata: stale }) }));
  assert.equal(env.saved.length, 0);
  assert.equal(env.controller.getStatus().state, REPORT_STATE.SWITCHING);
  // 新病患的下一個完整批次才產生
  await env.controller.handleBatch(batch('b4', 'B223456789'));
  assert.equal(env.saved.length, 1);
  assert.match(env.saved[0].fileName, /^李大同-女-\d{4}-\d{4}\.html$/);
});

test('連續快速換人：舊病患存檔較慢時，新病患仍會自動產生；顯示狀態跟著新病患', async () => {
  let releaseFirst;
  const env = setup({
    save: (m) => {
      env.saved.push(m);
      if (env.saved.length === 1) return new Promise((resolve) => { releaseFirst = () => resolve({ ok: true, fileName: m.fileName }); });
      return Promise.resolve({ ok: true, fileName: m.fileName });
    },
  });
  const first = env.controller.handleBatch(batch('b1', 'A123456789'));
  await new Promise((r) => setTimeout(r, 50));
  env.controller.handleSwitching();
  env.payload = { UserID: 'B223456789', UserName: '李大同' };
  await env.controller.handleBatch(batch('b2', 'B223456789'));
  assert.equal(env.saved.length, 2);
  assert.equal(env.controller.getStatus().patientName, '李大同');
  assert.equal(env.controller.getStatus().state, REPORT_STATE.COMPLETED);
  releaseFirst();
  await first;
  // 舊批次完成不改變顯示中的新病患狀態
  assert.equal(env.controller.getStatus().patientName, '李大同');
  assert.equal(env.controller.getStatus().state, REPORT_STATE.COMPLETED);
  // 兩份資料各自屬於自己的病患
  assert.ok(env.saved[0].html.includes('王小明'));
  assert.equal(env.saved[0].html.includes('李大同'), false);
  assert.ok(env.saved[1].html.includes('李大同'));
  assert.equal(env.saved[1].html.includes('王小明'), false);
});

test('模式 B：自動關閉 → READY 等按鈕；按一次存一次；重複按不重複存；force 才再存', async () => {
  const env = setup({ auto: false });
  await env.controller.handleBatch(batch('b1', 'A123456789'));
  assert.equal(env.controller.getStatus().state, REPORT_STATE.READY);
  assert.equal(env.saved.length, 0);
  const [a, b] = await Promise.all([env.controller.generateNow(), env.controller.generateNow()]);
  assert.equal(env.saved.length, 1);
  assert.ok((a.ok && b.reason === 'busy') || (b.ok && a.reason === 'busy'));
  const c = await env.controller.generateNow();
  assert.equal(c.already, true);
  assert.equal(env.saved.length, 1);
  await env.controller.generateNow({ force: true });
  assert.equal(env.saved.length, 2);
});

test('寫入失敗 → FAILED 並顯示原因；沒有快照時按鈕無效', async () => {
  const env = setup({ save: async () => ({ ok: false, error: 'output_path_missing' }) });
  assert.equal((await env.controller.generateNow()).reason, 'no_snapshot');
  await env.controller.handleBatch(batch('b1', 'A123456789'));
  const st = env.controller.getStatus();
  assert.equal(st.state, REPORT_STATE.FAILED);
  assert.match(st.message, /共用資料夾無法連線/);
  assert.equal(env.badges.at(-1), 'X');
});

test('換人按鈕事件清除快照', async () => {
  const env = setup({ auto: false });
  await env.controller.handleBatch(batch('b1', 'A123456789'));
  env.controller.handleSwitching();
  assert.equal(env.controller.getStatus().hasSnapshot, false);
  assert.equal((await env.controller.generateNow()).reason, 'no_snapshot');
});

test('擷取中健保卡被取出（token 消失或過期）→ FAILED，不存檔，訊息提示重新插卡', async () => {
  const env = setup();
  env.payload = null;
  const r = await env.controller.handleBatch(batch('b1', 'A123456789'));
  assert.equal(r.reason, 'token_missing');
  assert.equal(env.controller.getStatus().state, REPORT_STATE.FAILED);
  assert.match(env.controller.getStatus().message, /健保卡被取出/);
  env.payload = { UserID: 'A123456789', UserName: '王小明', exp: 1 };
  const r2 = await env.controller.handleBatch(batch('b2', 'A123456789'));
  assert.equal(r2.reason, 'token_expired');
  assert.equal(env.saved.length, 0);
});

test('部分來源因卡片取出回 401 → 報告存檔但標示不完整', async () => {
  const env = setup();
  const u = (t) => ({ status: 'unauthorized', recordCount: 0, dataType: t, data: { rObject: [] }, httpStatus: 401 });
  await env.controller.handleBatch(batch('b1', 'A123456789', { results: results({ labdata: u('labdata'), medDays: u('medDays') }) }));
  assert.equal(env.controller.getStatus().state, REPORT_STATE.PARTIAL);
  assert.equal(env.saved.length, 1);
});

test('進度、可取卡旗標、除錯紀錄（計時且不含個資）', async () => {
  const logs = [];
  let t = 1000;
  const env = { payload: { UserID: 'A123456789', UserName: '王小明', UserBirthday: '0500101' }, saved: [] };
  env.controller = createReportController({
    getTokenPayload: () => env.payload, now: () => new Date('2025-03-25T01:00:06.000Z'), clock: () => (t += 100),
    loadSettings: async () => ({ autoGenerateReport: true }), loadControlledTable: async () => null, generateReport,
    saveReport: async (m) => { env.saved.push(m); return { ok: true, status: 'created', fileName: m.fileName }; },
    debug: (event, data) => logs.push({ event, ...data }),
  });
  env.controller.handleSwitchClicked(500);
  env.controller.handleBatchStarted({ batchId: 'b1', total: 10, at: 900 });
  env.controller.handleSourceDone({ batchId: 'b1', dataType: 'medication', status: 'success', durationMs: 321, recordCount: 5 });
  env.controller.handleSourceDone({ batchId: 'other', dataType: 'labdata' }); // 別批次不計
  assert.deepEqual(env.controller.getStatus().progress, { done: 1, total: 10 });
  assert.equal(env.controller.getStatus().cardReleasable, false);
  await env.controller.handleBatch(batch('b1', 'A123456789'));
  assert.equal(env.controller.getStatus().cardReleasable, true);
  const started = logs.find((l) => l.event === 'batch_started');
  assert.equal(started.msSinceClick, 400);
  const done = logs.find((l) => l.event === 'batch_completed');
  assert.equal(done.fetchMs, 5000);
  assert.equal(done.tokenState, 'ok');
  assert.ok(logs.find((l) => l.event === 'save_done').totalMs > 0);
});

test('看門狗：換卡後遲遲沒有擷取結果 → FAILED 並說明原因；收到結果則取消', async () => {
  const timers = [];
  const logs = [];
  const mk = () => createReportController({
    getTokenPayload: () => ({ UserID: 'A123456789', UserName: '王小明' }),
    loadSettings: async () => ({ autoGenerateReport: false }), loadControlledTable: async () => null, generateReport,
    saveReport: async () => ({ ok: true }), debug: (e, d) => logs.push({ e, ...d }),
    setTimer: (fn) => { timers.push(fn); return timers.length; }, clearTimer: (id) => { timers[id - 1] = null; },
  });
  const c1 = mk();
  c1.handleSwitching();
  timers.at(-1)();
  assert.equal(c1.getStatus().state, REPORT_STATE.FAILED);
  assert.match(c1.getStatus().message, /沒有開始擷取/);
  assert.equal(logs.at(-2)?.e ?? logs.find((l) => l.e === 'watchdog_timeout').e, 'watchdog_timeout');
  const c2 = mk();
  c2.handleBatchStarted({ batchId: 'b1', total: 10 });
  await c2.handleBatch(batch('b1', 'A123456789'));
  assert.equal(timers.at(-1), null); // 已取消
  assert.equal(c2.getStatus().state, REPORT_STATE.READY);
});

test('很久沒就醫：權限清單幾乎全空（只有慢箋查詢）→ 仍產生報告並寫明查無用藥', async () => {
  const env = setup();
  const skipped = (t) => ({ status: 'skipped_unauthorized', recordCount: 0, dataType: t, data: { rObject: [] } });
  const res = ['medication', 'labdata', 'medDays', 'allergy', 'patientsummary', 'chinesemed', 'surgery', 'discharge'].map(skipped);
  res.push({ status: 'success', recordCount: 1, dataType: 'chronicMed', data: { rObject: [{ chrDataN: [], chrDataY: [] }] } });
  await env.controller.handleBatch(batch('b1', 'A123456789', { results: res }));
  assert.equal(env.controller.getStatus().state, REPORT_STATE.COMPLETED);
  assert.equal(env.saved.length, 1);
  assert.match(env.saved[0].html, /健保雲端查無西藥用藥紀錄/);
  assert.match(env.saved[0].html, /健保雲端未提供/);
});
