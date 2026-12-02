// Modified for the offline HTML report module (2026). See MODIFICATIONS.md.
import { handlePendingTabReload, PENDING_TAB_RELOAD_KEY } from './report/pendingReload.js';
import { ensureBundledControlledTable, BUNDLED_TABLE_FILE } from './report/bundledTable.js';
// background.js
// 精簡版 — 只保留 content script 無法執行的 Chrome API

// [報告模組] Native Messaging 寫入程式名稱（native-host/windows/install.ps1 登錄）
const REPORT_WRITER_HOST = 'tw.nhitw.report_writer';

function callReportWriter(payload, sendResponse) {
  try {
    chrome.runtime.sendNativeMessage(REPORT_WRITER_HOST, payload, (resp) => {
      if (chrome.runtime.lastError) {
        sendResponse({ ok: false, error: 'host_unavailable', message: chrome.runtime.lastError.message });
      } else {
        sendResponse(resp || { ok: false, error: 'empty_response' });
      }
    });
  } catch (err) {
    sendResponse({ ok: false, error: 'host_unavailable', message: String(err && err.message) });
  }
}

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  // [報告模組] 存檔：只接受本擴充套件 content script 的請求；不傳 token，只傳檔名與 HTML
  if (message.action === 'nhitwReportSave') {
    if (sender.id !== chrome.runtime.id) { sendResponse({ ok: false, error: 'bad_sender' }); return true; }
    callReportWriter({ type: 'write', requestId: message.requestId, fileName: message.fileName, html: message.html }, sendResponse);
    return true;
  }
  if (message.action === 'nhitwReportPingWriter') {
    callReportWriter({ type: 'ping' }, sendResponse);
    return true;
  }
  if (message.action === 'nhitwReportCheckWriter') {
    callReportWriter({ type: 'check' }, sendResponse);
    return true;
  }
  if (message.action === 'nhitwReportApplyUpdate') {
    chrome.storage.local.set({ [PENDING_TAB_RELOAD_KEY]: Date.now() }, () => {
      chrome.tabs.create({ url: 'chrome://extensions' });
      sendResponse({ ok: true });
    });
    return true;
  }
  if (message.action === 'nhitwReportStatusChanged') {
    // popup 若開著會直接收到同一則訊息；background 不需處理
    return false;
  }

  if (message.action === 'openPopup') {
    chrome.action.openPopup();
    sendResponse({ status: 'ok' });
    return true;
  }

  if (message.action === 'setBadge') {
    chrome.action.setBadgeText({ text: message.text || '' });
    if (message.color) {
      chrome.action.setBadgeBackgroundColor({ color: message.color });
    }
    sendResponse({ status: 'ok' });
    return true;
  }

  sendResponse({ status: 'received' });
  return true;
});

// [報告模組] 「套用更新」：update.bat 覆蓋檔案後，popup 記一個旗標並開啟 chrome://extensions，
// 使用者按擴充套件卡片上的 ↻ 重新載入；新版背景程式啟動時看到旗標就重新整理健保雲端分頁（不必手動 F5）。
// 不用 chrome.runtime.reload()：實測在某些載入方式下會讓擴充套件變成停用。
// [報告模組] 自動載入安裝包內附的管制藥品對照表（不必在 popup 手動匯入）
ensureBundledControlledTable({
  fetchBundled: () => fetch(chrome.runtime.getURL(BUNDLED_TABLE_FILE)).then((r) => (r.ok ? r.json() : null)),
  storageGet: (k) => new Promise((resolve) => chrome.storage.local.get(k, (items) => resolve(items[k]))),
  storageSet: (k, v) => new Promise((resolve) => chrome.storage.local.set({ [k]: v }, resolve)),
}).catch(() => {});

handlePendingTabReload({
  storageGet: (k) => new Promise((resolve) => chrome.storage.local.get(k, (items) => resolve(items[k]))),
  storageRemove: (k) => new Promise((resolve) => chrome.storage.local.remove(k, resolve)),
  queryTabs: (url) => new Promise((resolve) => chrome.tabs.query({ url }, resolve)),
  reloadTab: (id) => chrome.tabs.reload(id),
});

chrome.tabs.onUpdated.addListener((tabId, changeInfo) => {
  if (changeInfo.url && (
    changeInfo.url.includes('medcloud2.nhi.gov.tw/imu/login') ||
    changeInfo.url.includes('medcloud2.nhi.gov.tw/imu/IMUE1000/IMUE0001'))) {
    chrome.action.setBadgeText({ text: '' });
  }
});
