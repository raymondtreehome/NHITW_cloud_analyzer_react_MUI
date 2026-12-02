// 報告流程除錯紀錄（測試期使用）。
//
// 以欄位白名單保留 requestId 與流程狀態、耗時、筆數等，不記姓名和身分證號。
// requestId 可對應到報告，請當作院內資料處理。
// 存於 chrome.storage.local（環狀，最多 MAX 筆），由 popup「下載除錯紀錄」匯出 JSON。

export const DEBUG_LOG_KEY = 'nhitwReportDebugLog';
const MAX = 500;

const ALLOWED = new Set([
  'requestId', 'batchId', 'state', 'reason', 'dataType', 'status', 'httpStatus', 'durationMs', 'recordCount',
  'sources', 'completeness', 'issueCount', 'tokenState', 'msSinceClick', 'fetchMs', 'generateMs', 'saveMs', 'totalMs',
  'htmlBytes', 'error', 'trigger', 'auto', 'stale', 'samePatient', 'writerStatus', 'progress', 'total', 'page', 'version',
]);
const ALLOWED_SOURCE_FIELDS = ['status', 'httpStatus', 'durationMs', 'recordCount'];

function sanitize(data) {
  const out = {};
  for (const [k, v] of Object.entries(data || {})) {
    if (!ALLOWED.has(k)) continue;
    if (k === 'sources' && v && typeof v === 'object') {
      out.sources = {};
      for (const [src, info] of Object.entries(v)) {
        out.sources[src] = Object.fromEntries(ALLOWED_SOURCE_FIELDS.filter((f) => info?.[f] !== undefined).map((f) => [f, info[f]]));
      }
    } else if (v === null || ['string', 'number', 'boolean'].includes(typeof v)) {
      out[k] = typeof v === 'string' ? v.slice(0, 200) : v;
    }
  }
  return out;
}

// storage：{ get(key) → Promise<array>, set(key, array) → Promise }
export function createDebugLog({ storage, now = () => Date.now(), enabled = () => true }) {
  let queue = Promise.resolve();
  function log(event, data = {}) {
    if (!enabled()) return queue;
    const entry = { t: new Date(now()).toISOString(), event, ...sanitize(data) };
    queue = queue.then(async () => {
      const list = (await storage.get(DEBUG_LOG_KEY)) || [];
      list.push(entry);
      await storage.set(DEBUG_LOG_KEY, list.slice(-MAX));
    }).catch(() => {});
    return queue;
  }
  return { log };
}
