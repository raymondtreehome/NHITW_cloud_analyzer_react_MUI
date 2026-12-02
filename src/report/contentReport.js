// 報告控制器的實際接線（content script）。
// HTML 在 content script 產生（分頁存在就不會被回收），存檔交給 background 以 Native Messaging 一次性呼叫寫入程式。

import { getTokenPayload } from '../utils/tokenUtils';
import { createReportController } from './reportController.js';
import { generateReport } from './index.js';
import { createDebugLog, DEBUG_LOG_KEY } from './debugLog.js';
import { renderIndicator, ORPHANED_STATUS } from './pageIndicator.js';
import { reportBus } from './reportBus.js';
import { reportBuild } from './version.js';

const BUILD = reportBuild();

export const REPORT_SETTING_DEFAULTS = Object.freeze({
  autoGenerateReport: true,
  reportPageIndicator: true, // 頁面右上角狀態條（何時可取卡）
  reportDebugLog: true, // 測試期間預設開啟。requestId 可對應到報告。
});
export const CONTROLLED_TABLE_KEY = 'nhitwControlledDrugTable';

const settings = { ...REPORT_SETTING_DEFAULTS };
chrome.storage.sync.get(REPORT_SETTING_DEFAULTS, (items) => Object.assign(settings, items));
chrome.storage.onChanged.addListener((changes, area) => {
  if (area !== 'sync') return;
  for (const k of Object.keys(REPORT_SETTING_DEFAULTS)) {
    if (changes[k]) settings[k] = changes[k].newValue;
  }
  if (changes.reportPageIndicator) renderIndicator(document, controller.getStatus(), settings.reportPageIndicator);
});

function sendMessage(msg) {
  return new Promise((resolve) => {
    try {
      chrome.runtime.sendMessage(msg, (resp) => {
        if (chrome.runtime.lastError) resolve({ ok: false, error: 'extension_error', message: chrome.runtime.lastError.message });
        else resolve(resp);
      });
    } catch (err) {
      resolve({ ok: false, error: 'extension_error', message: String(err?.message || err) });
    }
  });
}

const debugLog = createDebugLog({
  storage: {
    get: (k) => new Promise((resolve) => chrome.storage.local.get(k, (items) => resolve(items[k]))),
    set: (k, v) => new Promise((resolve) => chrome.storage.local.set({ [k]: v }, resolve)),
  },
  enabled: () => settings.reportDebugLog !== false,
});

const controller = createReportController({
  getTokenPayload,
  loadSettings: async () => ({ ...settings }),
  loadControlledTable: () => new Promise((resolve) => chrome.storage.local.get(CONTROLLED_TABLE_KEY, (items) => resolve(items[CONTROLLED_TABLE_KEY] || null))),
  saveReport: ({ requestId, fileName, html }) => sendMessage({ action: 'nhitwReportSave', requestId, fileName, html }),
  generateReport: (snapshot, opts) => generateReport(snapshot, { ...opts, generatorVersion: BUILD }),
  setBadge: (text, color) => { sendMessage({ action: 'setBadge', text, color: color || undefined }); },
  onChange: (status) => {
    renderIndicator(document, status, settings.reportPageIndicator !== false);
    sendMessage({ action: 'nhitwReportStatusChanged', status });
  },
  debug: (event, data) => { debugLog.log(event, data); },
});

// 擴充套件在哪一頁啟動：只記路徑，去掉查詢參數與片段。
debugLog.log('content_loaded', {
  page: String(location.pathname || '').replace(/[^A-Za-z0-9/_.-]/g, '').slice(0, 80),
  version: BUILD,
});
// 擴充套件重新載入後，舊分頁仍可收到擷取通知。若 chrome.* 已失效，在頁面上提示重新整理。
function orphaned() {
  try {
    return !chrome.runtime || !chrome.runtime.id;
  } catch {
    return true;
  }
}
function guard(fn) {
  return (e) => {
    if (orphaned()) {
      renderIndicator(document, ORPHANED_STATUS, true);
      return;
    }
    fn(e);
  };
}

reportBus.addEventListener('nhitwReportFetchSkipped', (e) => debugLog.log('fetch_skipped', { reason: String(e.detail?.reason || '') }));
reportBus.addEventListener('nhitwReportSwitchClicked', guard((e) => {
  controller.handleSwitchClicked(e.detail?.at);
  controller.handleSwitching();
}));
reportBus.addEventListener('nhitwReportBatchStarted', guard((e) => controller.handleBatchStarted(e.detail)));
reportBus.addEventListener('nhitwReportSourceDone', guard((e) => controller.handleSourceDone(e.detail)));
reportBus.addEventListener('nhitwReportBatchCompleted', guard((e) => {
  controller.handleBatch(e.detail).catch((err) => {
    debugLog.log('controller_error', { error: String(err?.name || 'Error') });
    console.error('報告處理失敗', err?.message);
  });
}));

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message?.action === 'nhitwReportGetStatus') {
    sendResponse(controller.getStatus());
    return false;
  }
  if (message?.action === 'nhitwReportGenerate') {
    controller.generateNow({ force: !!message.force, trigger: 'manual' }).then(sendResponse);
    return true;
  }
  return false;
});

export { controller, DEBUG_LOG_KEY };
