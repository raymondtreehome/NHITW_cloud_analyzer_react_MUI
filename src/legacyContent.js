// Modified for the offline HTML report module (2026). See MODIFICATIONS.md.
// legacyContent.js — 重構版
// 純主動抓取架構，移除被動攔截（XHR/fetch monkey-patch）

import {
  getAuthToken,
  getPatientId,
  getPermissions,
  getApiHeaders,
  getTokenPayload,
  isTokenExpired,
} from './utils/tokenUtils';
import { DEFAULT_SETTINGS } from './config/defaultSettings';
// [報告模組] 失敗分類、逾時與內部事件；見 docs/report/ARCHITECTURE.md §6
import { classifyFetchError, FetchHttpError, FETCH_TIMEOUT_MS, ResponseShapeError, checkResponseShape } from './report/fetchStatus';
import { reportBus } from './report/reportBus.js';

console.log("Content script loaded for NHI data extractor (Refactored Version)");

// ===== 全域變數（供 React UI 透過 window.* 讀取） =====

window.lastInterceptedMedicationData = null;
window.lastInterceptedLabData = null;
window.lastInterceptedLabDrawData = null;
window.lastInterceptedChineseMedData = null;
window.lastInterceptedImagingData = null;
window.lastInterceptedAllergyData = null;
window.lastInterceptedSurgeryData = null;
window.lastInterceptedDischargeData = null;
window.lastInterceptedMedDaysData = null;
window.lastInterceptedPatientSummaryData = null;
window.lastInterceptedMasterMenuData = null;
window.lastInterceptedAdultHealthCheckData = null;
window.lastInterceptedCancerScreeningData = null;
window.lastInterceptedHbcvdata = null;
window.lastInterceptedChronicMedData = null;

// ===== 常數定義 =====

const API_PATH_MAP = new Map([
  ["medication", "imue0008/imue0008s02/get-data"],
  ["labdata", "imue0060/imue0060s02/get-data"],
  ["labdraw", "imue0060/imue0060s03/get-data"],
  ["chinesemed", "imue0090/imue0090s02/get-data"],
  ["imaging", "imue0130/imue0130s02/get-data"],
  ["allergy", "imue0040/imue0040s02/get-data"],
  ["surgery", "imue0020/imue0020s02/get-data"],
  ["discharge", "imue0070/imue0070s02/get-data"],
  ["medDays", "imue0120/imue0120s01/pres-med-day"],
  ["patientsummary", "imue2000/imue2000s01/get-summary"],
  ["adultHealthCheck", "imue0140/imue0140s01/hpa-data"],
  ["cancerScreening", "imue0150/imue0150s01/hpa-data"],
  ["hbcvdata", "imue0180/imue0180s01/hbcv-data"],
  ["chronicMed", "imue0008/imue0008s05/get-data"],
]);

const DATA_VAR_MAP = new Map([
  ["medication", "lastInterceptedMedicationData"],
  ["labdata", "lastInterceptedLabData"],
  ["labdraw", "lastInterceptedLabDrawData"],
  ["chinesemed", "lastInterceptedChineseMedData"],
  ["imaging", "lastInterceptedImagingData"],
  ["allergy", "lastInterceptedAllergyData"],
  ["surgery", "lastInterceptedSurgeryData"],
  ["discharge", "lastInterceptedDischargeData"],
  ["medDays", "lastInterceptedMedDaysData"],
  ["patientsummary", "lastInterceptedPatientSummaryData"],
  ["adultHealthCheck", "lastInterceptedAdultHealthCheckData"],
  ["cancerScreening", "lastInterceptedCancerScreeningData"],
  ["hbcvdata", "lastInterceptedHbcvdata"],
  ["chronicMed", "lastInterceptedChronicMedData"],
]);

const NODE_TO_DATA_TYPE = {
  '1.1': ['patientsummary'],
  '1.2': ['hbcvdata'],
  '2.1': ['medication'],
  '2.3': ['chronicMed'],
  '2.4': ['medDays'],
  '3.1': ['chinesemed'],
  '5.1': ['allergy'],
  '6.1': ['labdata', 'labdraw'],
  '6.2': ['imaging'],
  '6.3': ['adultHealthCheck'],
  '6.4': ['cancerScreening'],
  '7.1': ['surgery'],
  '8.1': ['discharge'],
};

// ===== 狀態管理 =====

let lastPatientId = null;
let isBatchFetchInProgress = false;
let switchPollTimer = null;
let tokenPollingStarted = false;
// [報告模組] 批次進行中又換人時，批次結束後補抓新病患（上游原本會漏抓）
let pendingRefetch = false;
let batchSeq = 0;

// ===== 初始化 =====

if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", initialize);
} else {
  initialize();
}

function initialize() {
  // 不論在哪個頁面都啟動 URL 輪詢和訊息監聽，
  // 因為 content script 可能在登入頁載入，之後頁面導航到目標頁時需要偵測到。
  observeUrlChanges();
  setupMessageListeners();

  if (isOnLoginPage()) {
    return;
  }
  if (isOnTargetPage()) {
    const patientId = getPatientId();
    if (patientId) {
      lastPatientId = patientId;
      fetchAllDataTypes();
    }
    startTokenPolling();
    watchPatientSwitchButtons();
  }
}

// ===== 頁面判斷 =====

function isOnLoginPage() {
  const url = window.location.href;
  return (
    url.includes("medcloud2.nhi.gov.tw/imu/login") ||
    url.includes("medcloud2.nhi.gov.tw/imu/IMUE1000/IMUE0001")
  );
}

function isOnTargetPage() {
  const url = window.location.href;
  const targetPaths = [
    "medcloud2.nhi.gov.tw/imu/IMUE1000/IMUE0008",
    "medcloud2.nhi.gov.tw/imu/IMUE1000/IMUE0060",
    "medcloud2.nhi.gov.tw/imu/IMUE1000/IMUE0090",
    "medcloud2.nhi.gov.tw/imu/IMUE1000/IMUE0130",
    "medcloud2.nhi.gov.tw/imu/IMUE2000/IMUE2000",
    // [報告模組] 實測確認病患沒有西藥紀錄時，換卡後會停在 IMUE0009。原清單未列此頁，擷取不會啟動。
    "medcloud2.nhi.gov.tw/imu/IMUE1000/IMUE0009",
  ];
  if (targetPaths.some(path => url.includes(path))) return true;
  // [報告模組] 其他 IMUE1000 下的資料頁（登入頁 IMUE0001 除外）也啟動，避免別種「無資料」落點同樣被略過
  return /medcloud2\.nhi\.gov\.tw\/imu\/IMUE1000\/IMUE\d{4}/.test(url) && !isOnLoginPage();
}

// ===== 病患切換偵測 =====

function startTokenPolling() {
  if (tokenPollingStarted) return;
  tokenPollingStarted = true;
  setInterval(() => {
    const currentId = getPatientId();
    if (!currentId) return;

    if (lastPatientId === null) {
      lastPatientId = currentId;
      return;
    }

    if (currentId !== lastPatientId) {
      console.log("Token polling: 偵測到病患切換", lastPatientId, "→", currentId);
      lastPatientId = currentId;
      clearAllData();
      fetchAllDataTypes();
    }
  }, 1500);
}

// [報告模組] 健保雲端頁面會重繪「請換卡再按我」連結，原本只掛在初次載入時的元素上，
// 重繪後舊元素上的監聽收不到新連結的點擊。改在 document 以 capture 監聽，一次掛上。
let switchClickDelegated = false;
function watchPatientSwitchButtons() {
  if (switchClickDelegated) return;
  switchClickDelegated = true;
  document.addEventListener('click', (event) => {
    const el = event.target && event.target.closest ? event.target.closest('a, button, [role="button"]') : null;
    if (!el) return;
    const text = (el.textContent || '').trim();
    if (text.includes('請換卡再按我') || text.includes('請掃描再按我')) {
      onPatientSwitchRequested();
    }
  }, true);
}

function onPatientSwitchRequested() {
  console.log("病患切換按鈕被點擊，開始等待新 token");
  // [報告模組] 通知報告控制器換卡並記錄點擊時間。
  reportBus.dispatchEvent(new CustomEvent("nhitwReportSwitchClicked", { detail: { at: Date.now() } }));
  clearAllData();
  window.dispatchEvent(new CustomEvent("dataFetchCompleted", { detail: { switching: true } }));

  if (switchPollTimer) clearInterval(switchPollTimer);

  const oldPatientId = lastPatientId;
  switchPollTimer = setInterval(() => {
    const newId = getPatientId();
    if (newId && newId !== oldPatientId) {
      clearInterval(switchPollTimer);
      switchPollTimer = null;
      // [報告模組] token 輪詢已先偵測到同一位新病患並開始擷取 → 不重複整批查詢（避免重複報告與重複查詢紀錄）
      if (newId === lastPatientId) return;
      console.log("偵測到新病患:", newId);
      lastPatientId = newId;
      fetchAllDataTypes();
    }
  }, 500);
}

// ===== URL 變化偵測 =====

function observeUrlChanges() {
  let lastUrl = window.location.href;
  setInterval(() => {
    if (window.location.href !== lastUrl) {
      lastUrl = window.location.href;

      if (isOnLoginPage()) {
        clearAllData();
        lastPatientId = null;
        return;
      }

      if (isOnTargetPage()) {
        startTokenPolling();
        watchPatientSwitchButtons();
        const patientId = getPatientId();
        if (patientId && patientId !== lastPatientId) {
          lastPatientId = patientId;
          clearAllData();
          fetchAllDataTypes();
        } else if (!window.lastInterceptedMedicationData?.rObject) {
          fetchAllDataTypes();
        }
      }
    }
  }, 1000);
}

// ===== 授權檢查 =====

function getAuthorizedDataTypes() {
  const permissions = getPermissions();
  const authorized = new Set();
  for (const node of permissions) {
    const types = NODE_TO_DATA_TYPE[node];
    if (types) {
      types.forEach(t => authorized.add(t));
    }
  }
  authorized.add('chronicMed');
  return authorized;
}

function shouldFetchSpecialData(dataType) {
  const settingKeyMap = {
    adultHealthCheck: 'fetchAdultHealthCheck',
    cancerScreening: 'fetchCancerScreening',
    hbcvdata: 'fetchHbcvdata',
  };
  const key = settingKeyMap[dataType];
  if (!key) return Promise.resolve(true);

  // fallback 對齊 defaultSettings.cloud（健檢/癌篩預設 false，hbcv 預設 true），
  // 避免使用者從未進入設定頁時「抓了但不顯示」的不一致行為
  const defaultVal = DEFAULT_SETTINGS.cloud[key];
  return new Promise((resolve) => {
    chrome.storage.sync.get({ [key]: defaultVal }, (items) => {
      resolve(items[key]);
    });
  });
}

// ===== 資料抓取 =====

function fetchAllDataTypes() {
  if (isBatchFetchInProgress) {
    pendingRefetch = true;
    return;
  }

  const token = getAuthToken();
  if (!token) {
    console.warn("無法取得 token，跳過資料抓取");
    reportBus.dispatchEvent(new CustomEvent("nhitwReportFetchSkipped", { detail: { reason: "no_token" } })); // [報告模組] 除錯用
    return;
  }

  if (isTokenExpired()) {
    console.warn("Token 已過期");
    reportBus.dispatchEvent(new CustomEvent("nhitwReportFetchSkipped", { detail: { reason: "token_expired" } })); // [報告模組] 除錯用
    return;
  }

  isBatchFetchInProgress = true;
  window.nhiDataBeingFetched = true;
  // [報告模組] total 為下方 regularTypes 的來源數。
  const batchPatientId = lastPatientId;
  const batchId = `${Date.now().toString(36)}-${++batchSeq}`;
  const batchStartedAt = new Date().toISOString();
  reportBus.dispatchEvent(new CustomEvent("nhitwReportBatchStarted", { detail: { batchId, patientId: batchPatientId, at: Date.now(), total: 10 } }));

  const authorized = getAuthorizedDataTypes();

  const regularTypes = [
    "medication", "labdata", "chinesemed", "imaging",
    "allergy", "surgery", "discharge", "medDays",
    "patientsummary", "chronicMed",
  ];

  // [報告模組] 每個來源完成時發事件（進度與耗時，除錯用；不含資料內容）
  const timed = (type, promise) => {
    const t0 = Date.now();
    return promise.then(result => {
      result.durationMs = Date.now() - t0;
      reportBus.dispatchEvent(new CustomEvent("nhitwReportSourceDone", {
        detail: { batchId, dataType: type, status: result.status, httpStatus: result.httpStatus ?? null, durationMs: result.durationMs, recordCount: result.recordCount },
      }));
      return result;
    });
  };

  const regularPromises = regularTypes.map(type => {
    if (authorized.has(type)) {
      return timed(type, fetchSingleDataType(type).catch(err => {
        console.error(`獲取 ${type} 資料時發生錯誤:`, err);
        return createFailedDataResult(type, err);
      }));
    }
    return Promise.resolve(createEmptyDataResult(type, 'skipped_unauthorized'));
  });

  const specialTypes = ["adultHealthCheck", "cancerScreening", "hbcvdata", "labdraw"];
  const specialPromises = specialTypes.map(type => {
    return shouldFetchSpecialData(type).then(shouldFetch => {
      if (shouldFetch && authorized.has(type)) {
        return fetchSingleDataType(type).catch(err => {
          console.error(`獲取 ${type} 資料時發生錯誤:`, err);
          return createFailedDataResult(type, err);
        });
      }
      return createEmptyDataResult(type);
    });
  });

  Promise.all([...regularPromises, ...specialPromises])
    .then(results => {
      saveToLocalStorage();

      const event = new CustomEvent("dataFetchCompleted", { detail: results });
      window.dispatchEvent(event);

      // [報告模組] 另發事件：附批次 id、起訖病患識別與各來源狀態（不改變上游 dataFetchCompleted）
      reportBus.dispatchEvent(new CustomEvent("nhitwReportBatchCompleted", {
        detail: {
          batchId,
          patientIdAtStart: batchPatientId,
          patientIdAtEnd: getPatientId(),
          startedAt: batchStartedAt,
          completedAt: new Date().toISOString(),
          results,
        },
      }));

      chrome.runtime.sendMessage({ action: 'setBadge', text: '✓', color: '#4CAF50' });

      chrome.storage.sync.get({ autoOpenPage: false }, function (items) {
        if (items.autoOpenPage && window.openFloatingIconDialog) {
          setTimeout(() => window.openFloatingIconDialog(), 500);
        }
      });
    })
    .catch(error => {
      console.error("獲取資料時發生錯誤:", error);
    })
    .finally(() => {
      isBatchFetchInProgress = false;
      window.nhiDataBeingFetched = false;
      if (pendingRefetch) {
        pendingRefetch = false;
        if (lastPatientId && lastPatientId !== batchPatientId) {
          console.log("批次期間病患已切換，重新抓取新病患資料");
          fetchAllDataTypes();
        }
      }
    });
}

function fetchSingleDataType(dataType) {
  const apiPath = API_PATH_MAP.get(dataType);
  if (!apiPath) return Promise.reject(new Error(`不支援的資料類型: ${dataType}`));

  const requestPatientId = lastPatientId;

  let apiUrl;
  if (dataType === "patientsummary") {
    apiUrl = `https://medcloud2.nhi.gov.tw/imu/api/${apiPath}?drug_phet=false&drug_hemo=false&ctmri_assay=false&ctmri_dent=true&cli_datetime=${encodeURIComponent(new Date().toISOString().substring(0, 19))}`;
  } else {
    apiUrl = `https://medcloud2.nhi.gov.tw/imu/api/${apiPath}?cli_datetime=${encodeURIComponent(new Date().toISOString().substring(0, 19))}&insert_log=true`;
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);

  return fetch(apiUrl, {
    method: "GET",
    credentials: "include",
    headers: getApiHeaders(),
    cache: "no-store",
    signal: controller.signal,
  })
    .then(response => {
      if (!response.ok) {
        throw new FetchHttpError(response.status);
      }
      return response.json();
    })
    .finally(() => clearTimeout(timer))
    .then(data => {
      if (lastPatientId !== requestPatientId) {
        return { status: "stale", recordCount: 0, dataType };
      }

      // [報告模組] HTTP 200 但格式不對（例如錯誤物件）→ 當成失敗，不正規化成零筆
      const shapeIssue = checkResponseShape(data, dataType);
      if (shapeIssue) throw new ResponseShapeError(shapeIssue);

      const normalizedData = normalizeResponseData(data, dataType);

      const varName = DATA_VAR_MAP.get(dataType);
      if (varName) {
        window[varName] = normalizedData;
      }

      return {
        status: "success",
        recordCount: normalizedData.rObject.length,
        dataType,
        data: normalizedData,
        fetchedAt: new Date().toISOString(),
      };
    });
}

function normalizeResponseData(data, dataType) {
  const recordsArray = data.rObject || data.robject;

  if (dataType === "medDays" || dataType === "labdraw") {
    return { rObject: Array.isArray(data) ? data : [data] };
  }

  if (dataType === "patientsummary") {
    return { rObject: Array.isArray(recordsArray) ? recordsArray : (recordsArray ? [recordsArray] : []) };
  }

  if (dataType === "chronicMed") {
    return { rObject: [data] };
  }

  if (dataType === "adultHealthCheck" || dataType === "cancerScreening" || dataType === "hbcvdata") {
    return { rObject: recordsArray ? [recordsArray] : [] };
  }

  return { rObject: Array.isArray(recordsArray) ? recordsArray : [] };
}

// ===== 資料管理 =====

function clearAllData() {
  for (const varName of DATA_VAR_MAP.values()) {
    window[varName] = null;
  }
  window.lastInterceptedMasterMenuData = null;

  chrome.runtime.sendMessage({ action: 'setBadge', text: '' });
}

function createEmptyDataResult(dataType, status = "nodata") {
  const emptyData = { rObject: [] };
  const varName = DATA_VAR_MAP.get(dataType);
  if (varName) {
    window[varName] = emptyData;
  }
  return { status, recordCount: 0, dataType, data: emptyData, fetchedAt: new Date().toISOString() };
}

// [報告模組] 失敗時 UI 仍顯示空資料（同上游），但狀態標明 failed / unauthorized / timeout
function createFailedDataResult(dataType, err) {
  const result = createEmptyDataResult(dataType);
  const c = classifyFetchError(err);
  return { ...result, status: c.status, httpStatus: c.httpStatus, message: c.message };
}

function saveToLocalStorage() {
  try {
    const dataToShare = { timestamp: Date.now() };
    for (const [dataType, varName] of DATA_VAR_MAP.entries()) {
      const storageKey = dataType === 'labdata' ? 'lab' : dataType;
      dataToShare[storageKey] = window[varName];
    }
    localStorage.setItem('NHITW_DATA', JSON.stringify(dataToShare));
    window.dispatchEvent(new Event('storage'));
  } catch (error) {
    console.error('保存資料到 localStorage 時出錯:', error);
  }
}

// ===== 訊息監聽（popup 互動） =====

function setupMessageListeners() {
  chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
    // [報告模組] 報告訊息由 src/report/contentReport.js 回應，這裡不可用萬用回覆搶先
    if (typeof message.action === "string" && message.action.startsWith("nhitwReport")) return false;

    if (message.action === "manualFetchData") {
      fetchAllDataTypes();
      sendResponse({ status: "fetching" });
      return true;
    }

    if (message.action === "dataCleared") {
      clearAllData();
      sendResponse({ status: "cleared" });
      return true;
    }

    if (message.action === "openDashboard") {
      const floatingIcon = document.querySelector("#nhi-floating-root button");
      if (floatingIcon) {
        floatingIcon.click();
        sendResponse({ status: "opened" });
      } else {
        sendResponse({ status: "error", message: "Dashboard component not found" });
      }
      return true;
    }

    if (message.action === "settingChanged") {
      const isMedicationSetting = [
        "simplifyMedicineName", "showDiagnosis", "showGenericName",
        "enableATC5Coloring", "copyFormat",
      ].includes(message.setting);

      const isChineseMedSetting = [
        "chineseMedShowDiagnosis", "chineseMedShowEffectName",
        "chineseMedDoseFormat", "chineseMedCopyFormat",
      ].includes(message.setting);

      if (isMedicationSetting || isChineseMedSetting) {
        setTimeout(() => {
          window.dispatchEvent(new CustomEvent("dataFetchCompleted", {
            detail: {
              settingsChanged: true,
              settingType: isMedicationSetting ? "medication" : "chinesemed",
              setting: message.setting,
              value: message.value,
              allSettings: message.allSettings,
            },
          }));
        }, 100);
      }
      sendResponse({ status: "setting_updated" });
      return true;
    }

    if (message.action === "getPatientData") {
      try {
        const payload = getTokenPayload();
        const patientData = {
          UserName: payload?.UserName || '',
          UserID: payload?.UserID || '',
          UserSex: payload?.UserSex || '',
          UserBirthday: payload?.UserBirthday || '',
          ClientTime: new Date().toISOString(),
        };
        for (const [dataType, varName] of DATA_VAR_MAP.entries()) {
          const key = dataType === 'labdata' ? 'lab' : dataType;
          patientData[key] = window[varName];
        }
        patientData.masterMenu = window.lastInterceptedMasterMenuData;

        const hasAnyData = Object.values(patientData).some(value => {
          return value?.rObject && Array.isArray(value.rObject) && value.rObject.length > 0;
        });

        if (hasAnyData) {
          const date = new Date();
          const ts = `${date.getFullYear()}${String(date.getMonth() + 1).padStart(2, "0")}${String(date.getDate()).padStart(2, "0")}_${String(date.getHours()).padStart(2, "0")}${String(date.getMinutes()).padStart(2, "0")}`;
          const uid = patientData.UserID || 'unknown';
          const fileName = `${ts}_${uid}.json`;
          const jsonString = JSON.stringify(patientData, null, 2);
          const blob = new Blob([jsonString], { type: "application/json" });
          const url = URL.createObjectURL(blob);
          const downloadLink = document.createElement("a");
          downloadLink.href = url;
          downloadLink.download = fileName;
          downloadLink.style.display = "none";
          document.body.appendChild(downloadLink);
          downloadLink.click();
          setTimeout(() => {
            document.body.removeChild(downloadLink);
            URL.revokeObjectURL(url);
          }, 100);
          sendResponse({ status: "success", message: "已直接處理下載", directDownload: true });
        } else {
          sendResponse({ error: "無法獲取病人資料", status: "error" });
        }
      } catch (err) {
        sendResponse({ error: "處理下載時發生錯誤: " + err.message, status: "error" });
      }
      return true;
    }

    sendResponse({ status: "received" });
    return true;
  });
}

// ===== 匯出 =====

window.fetchNHI_Data = fetchAllDataTypes;
window.getSessionData = () => {
  const payload = getTokenPayload();
  return payload ? `patient_${payload.UserID}` : null;
};
