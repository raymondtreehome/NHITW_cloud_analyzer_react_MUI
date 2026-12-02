import test from 'node:test';
import assert from 'node:assert/strict';
import { createDebugLog, DEBUG_LOG_KEY } from '../../src/report/debugLog.js';
import { sexOf } from '../../src/report/batchSnapshot.js';

test('除錯紀錄：白名單過濾，不留姓名、身分證、檔名等欄位；環狀上限', async () => {
  const store = {};
  const storage = { get: async (k) => store[k], set: async (k, v) => { store[k] = v; } };
  const d = createDebugLog({ storage, now: () => 0 });
  await d.log('batch_completed', {
    requestId: 'r1', fetchMs: 1234, name: '王小明', UserID: 'A123456789', fileName: '王小明-76Y男.html',
    sources: { medication: { status: 'success', durationMs: 10, recordCount: 3, data: { secret: 1 } } },
  });
  const e = store[DEBUG_LOG_KEY][0];
  assert.equal(e.fetchMs, 1234);
  assert.equal(e.requestId, 'r1');
  assert.equal(JSON.stringify(e).includes('王小明'), false);
  assert.equal(JSON.stringify(e).includes('A123456789'), false);
  assert.deepEqual(e.sources.medication, { status: 'success', durationMs: 10, recordCount: 3 });
  for (let i = 0; i < 600; i++) d.log('x', { requestId: String(i) });
  await d.log('last', {});
  assert.equal(store[DEBUG_LOG_KEY].length, 500);
  const off = createDebugLog({ storage, enabled: () => false });
  await off.log('y', {});
  assert.equal(store[DEBUG_LOG_KEY].at(-1).event, 'last');
});

test('性別：先用 UserSex，無法辨識才用身分證第 2 碼（1/8 男、2/9 女）', () => {
  assert.equal(sexOf({ UserSex: 'F', UserID: 'A123456789' }), '女');
  assert.equal(sexOf({ UserSex: '', UserID: 'A123456789' }), '男');
  assert.equal(sexOf({ UserID: 'B223456789' }), '女');
  assert.equal(sexOf({ UserID: 'A823456789' }), '男');
  assert.equal(sexOf({ UserID: 'A923456789' }), '女');
  assert.equal(sexOf({ UserID: 'AB12345678' }), ''); // 舊式居留證不推測
  assert.equal(sexOf({ UserID: 'A323456789' }), '');
  assert.equal(sexOf(null), '');
});

test('除錯紀錄：page／version 欄位保留，其他網址資訊不在白名單', async () => {
  const store = {};
  const storage = { get: async (k) => store[k], set: async (k, v) => { store[k] = v; } };
  const d = createDebugLog({ storage, now: () => 0 });
  await d.log('content_loaded', { page: '/imu/IMUE1000/IMUE0008', version: '26.0702.1', url: 'https://x/?id=A123456789' });
  const e = store[DEBUG_LOG_KEY][0];
  assert.equal(e.page, '/imu/IMUE1000/IMUE0008');
  assert.equal(e.url, undefined);
});

test('頁面狀態條：擴充套件斷線時提示按 F5；擷取中提示勿取卡', async () => {
  const { indicatorView, ORPHANED_STATUS } = await import('../../src/report/pageIndicator.js');
  assert.match(indicatorView(ORPHANED_STATUS).text, /F5/);
  assert.equal(indicatorView(ORPHANED_STATUS).tone, 'red');
  assert.match(indicatorView({ state: 'FETCHING', progress: { done: 3, total: 10 } }).text, /3\/10.*請勿取卡/);
  assert.equal(indicatorView({ state: 'IDLE' }), null);
});

test('套用更新：有旗標才重新整理健保雲端分頁；旗標只用一次；過期不動作', async () => {
  const { handlePendingTabReload, PENDING_TAB_RELOAD_KEY, NHI_TAB_PATTERN } = await import('../../src/report/pendingReload.js');
  const mk = (flag) => {
    const store = flag === undefined ? {} : { [PENDING_TAB_RELOAD_KEY]: flag };
    const reloaded = [];
    const api = {
      storageGet: async (k) => store[k], storageRemove: async (k) => { delete store[k]; },
      queryTabs: async (pattern) => (pattern === NHI_TAB_PATTERN ? [{ id: 7 }, { id: 9 }] : []), reloadTab: (id) => reloaded.push(id),
    };
    return { api, store, reloaded };
  };
  const a = mk(1000);
  assert.equal((await handlePendingTabReload(a.api, 2000)).reloaded, 2);
  assert.deepEqual(a.reloaded, [7, 9]);
  assert.equal(a.store[PENDING_TAB_RELOAD_KEY], undefined);
  assert.equal((await handlePendingTabReload(a.api, 3000)).reason, 'no_flag');
  const b = mk(1000);
  assert.equal((await handlePendingTabReload(b.api, 1000 + 600001)).reason, 'stale_flag');
  assert.deepEqual(b.reloaded, []);
  const c = mk(undefined);
  assert.equal((await handlePendingTabReload(c.api, 5000)).reason, 'no_flag');
});

test('內附管制藥表：沒有時載入、內附較新時更新、已有同版或較新時保留、示範表一律換掉', async () => {
  const { ensureBundledControlledTable, CONTROLLED_TABLE_KEY } = await import('../../src/report/bundledTable.js');
  const t = (version, extra = {}) => ({ schema: 'nhitw-controlled-v2', keyType: 'licence', source: 'TFDA', version, known: 'A000001', entries: { A000001: { level: 4 } }, ...extra });
  const mk = (current, bundled) => {
    const store = current ? { [CONTROLLED_TABLE_KEY]: current } : {};
    return { store, api: { fetchBundled: async () => bundled, storageGet: async (k) => store[k], storageSet: async (k, v) => { store[k] = v; } } };
  };
  let e = mk(null, t('2026-11-18'));
  assert.equal((await ensureBundledControlledTable(e.api)).loaded, true);
  assert.equal(e.store[CONTROLLED_TABLE_KEY].version, '2026-11-18');
  e = mk(t('2026-10-01'), t('2026-11-18'));
  assert.equal((await ensureBundledControlledTable(e.api)).loaded, true);
  e = mk(t('2026-12-01'), t('2026-11-18'));
  assert.equal((await ensureBundledControlledTable(e.api)).loaded, false);
  assert.equal(e.store[CONTROLLED_TABLE_KEY].version, '2026-12-01');
  e = mk(t('2026-12-01', { demo: true }), t('2026-11-18'));
  assert.equal((await ensureBundledControlledTable(e.api)).loaded, true);
  e = mk(null, { bad: true });
  assert.equal((await ensureBundledControlledTable(e.api)).reason, 'invalid_bundled_table');
  e = mk(null, null);
  assert.equal((await ensureBundledControlledTable(e.api)).reason, 'no_bundled_table');
});
