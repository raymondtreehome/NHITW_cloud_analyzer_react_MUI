// 擷取狀態分類（legacyContent.js 與報告控制器共用；純函式）。
// 上游原本把所有失敗都回報為 nodata；這裡把失敗細分，供報告標示「未取得」而不是「無資料」。

export const FETCH_TIMEOUT_MS = 30000;

export class FetchHttpError extends Error {
  constructor(status) {
    super(`HTTP ${status}`);
    this.name = 'FetchHttpError';
    this.httpStatus = status;
  }
}

// HTTP 200 但回應不是預期的清單格式（缺少 rObject／robject）：不可當成查無資料
export class ResponseShapeError extends Error {
  constructor(detail) {
    super(`回應格式不符：${detail}`);
    this.name = 'ResponseShapeError';
  }
}

// 清單型來源（回應應為 { rObject: [...] }）
const LIST_TYPES = new Set(['medication', 'labdata', 'chinesemed', 'imaging', 'allergy', 'surgery', 'discharge']);
const isObject = (x) => x && typeof x === 'object' && !Array.isArray(x);
const hasText = (x) => typeof x === 'string' && x.trim().length > 0;
const isList = (x) => Array.isArray(x) && x.every(isObject);
const hasError = (x) => x.success === false || !!x.error || (x.errorCode != null && String(x.errorCode).trim() !== '');

export const medDaysRecords = (block) => block?.robject ?? block?.rObject;

// 最少需要下游可辨識的欄位。過敏列的無法辨識筆數另由 allergyAnalysis 保留。
const ROW_CHECKS = {
  medication: (r) => hasText(r.drug_code) || hasText(r.drug_ename),
  labdata: (r) => hasText(r.order_code) && (hasText(r.assay_item_name) || hasText(r.order_name))
    && (hasText(r.real_inspect_date) || hasText(r.recipe_date))
    && typeof r.assay_value === 'string'
    && ['real_inspect_date', 'recipe_date', 'hosp', 'assay_item_name', 'unit_data', 'assay_method', 'consult_value'].every((key) =>
      r[key] == null || typeof r[key] === 'string'),
  chinesemed: (r) => hasText(r.icd_code) || hasText(r.order_code) || hasText(r.cdrug_name),
  imaging: (r) => hasText(r.order_code) || hasText(r.assay_item_name),
  surgery: (r) => hasText(r.icd_code) || hasText(r.order_code) || hasText(r.exe_s_date),
  discharge: (r) => hasText(r.icd_code) || hasText(r.out_date) || hasText(r.in_date),
  patientsummary: (r) => hasText(r.txt) || hasText(r.img),
};

// 回傳 null = 格式正常；否則回傳說明。
// 健保雲端「查無」的官方格式未確認；只有可辨識的空清單視為零筆。
export function checkResponseShape(data, dataType) {
  if (dataType === 'medDays') {
    const blocks = Array.isArray(data) ? data : [data];
    const valid = (block) => {
      if (!isObject(block) || hasError(block)) return false;
      const rows = medDaysRecords(block);
      return isList(rows) && rows.every((r) => hasText(r.ingredient)
        && (hasText(r.pres_med_day) || typeof r.pres_med_day === 'number')
        && Number.isFinite(Number(r.pres_med_day)) && Number(r.pres_med_day) >= 0);
    };
    return blocks.every(valid) ? null : '餘藥回應或資料列無法辨識';
  }
  if (dataType === 'chronicMed') {
    if (!isObject(data) || hasError(data)) return '慢箋回應無法辨識';
    return [data.chrDataN, data.chrDataY].every((rows) => isList(rows)
      && rows.every((r) => hasText(r.orig_func_seq_no) && hasText(r.func_date) && hasText(r.order_code)))
      ? null : 'chrDataN／chrDataY 缺少有效的慢箋清單';
  }
  if (!LIST_TYPES.has(dataType) && dataType !== 'patientsummary') return null;
  if (!isObject(data)) return '不是物件';
  const list = data.rObject || data.robject;
  if (list === undefined || list === null) return '缺少 rObject';
  if (hasError(data)) return '回應標示失敗';
  const rows = dataType === 'patientsummary' && isObject(list) ? [list] : list;
  if (!Array.isArray(rows)) return 'rObject 不是陣列';
  if (!isList(rows)) return 'rObject 內含非物件項目';
  if (ROW_CHECKS[dataType] && !rows.every(ROW_CHECKS[dataType])) return 'rObject 內含無法辨識的資料列';
  return null;
}

// 例外 → { status, httpStatus, message }
export function classifyFetchError(err) {
  if (err && err.name === 'ResponseShapeError') return { status: 'failed', httpStatus: 200, message: err.message };
  if (err && (err.name === 'AbortError' || err.name === 'TimeoutError')) {
    return { status: 'timeout', httpStatus: null, message: '逾時' };
  }
  const http = err && typeof err.httpStatus === 'number' ? err.httpStatus : null;
  if (http === 401 || http === 403) return { status: 'unauthorized', httpStatus: http, message: `HTTP ${http}` };
  if (http !== null) return { status: 'failed', httpStatus: http, message: `HTTP ${http}` };
  return { status: 'failed', httpStatus: null, message: '連線或解析失敗' };
}

// legacyContent 的單一來源結果 → 報告快照來源狀態
//   success + 0 筆 → no_data；權限清單未列 → no_data（附 reason，見下）；其餘照原樣
// 健保雲端 JWT 的 Permission 只列「有授權且有資料」的項目（見 legacyContent.md），
// 很久沒就醫的病患清單可能幾乎是空的；未列的項目視為「健保雲端未提供（通常為無紀錄）」，
// 不當成擷取失敗，否則這類病患永遠產生不了報告。報告上以 reason 另外標示，不寫成單純「無資料」。
export function toSourceStatus(result) {
  if (!result) return { status: 'failed', recordCount: 0, message: '沒有結果' };
  const base = { fetchedAt: result.fetchedAt || null, httpStatus: result.httpStatus ?? null };
  switch (result.status) {
    case 'success': {
      let recordCount = result.recordCount || 0;
      const rows = result.data?.rObject;
      if (result.dataType === 'chronicMed' || result.dataType === 'medDays') {
        const raw = result.dataType === 'chronicMed' ? rows?.[0] : rows;
        const issue = checkResponseShape(raw, result.dataType);
        if (issue) return { ...base, ...classifyFetchError(new ResponseShapeError(issue)), recordCount: 0 };
        recordCount = result.dataType === 'chronicMed'
          ? raw.chrDataN.length + raw.chrDataY.length
          : rows.reduce((sum, block) => sum + medDaysRecords(block).length, 0);
      }
      return { ...base, status: recordCount > 0 ? 'success' : 'no_data', recordCount };
    }
    case 'nodata':
      return { ...base, status: 'no_data', recordCount: 0 };
    case 'skipped_unauthorized':
      return { ...base, status: 'no_data', recordCount: 0, reason: 'not_listed', message: '健保雲端權限清單未列此項（通常為無紀錄）' };
    case 'failed':
    case 'unauthorized':
    case 'timeout':
      return { ...base, status: result.status, recordCount: 0, message: result.message || '' };
    default:
      return { ...base, status: 'failed', recordCount: 0, message: `未預期狀態 ${result.status}` };
  }
}
