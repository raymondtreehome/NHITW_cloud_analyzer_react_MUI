// 報告資料快照（內部資料契約）。
//
// 擷取端（content script）只負責把「同一位病患、同一批次」的原始資料與各來源狀態裝進快照；
// 報告產生器只吃快照，不讀 window.* 也不呼叫任何 API。
// 快照裡不放健保雲端 Token、Cookie，也不放完整身分證字號（只放遮罩後字串）。

export const SCHEMA_VERSION = 1;

// 各資料來源狀態
export const SOURCE_STATUS = Object.freeze({
  SUCCESS: 'success',
  NO_DATA: 'no_data',
  FAILED: 'failed',
  UNAUTHORIZED: 'unauthorized',
  TIMEOUT: 'timeout',
});

const VALID_STATUS = new Set(Object.values(SOURCE_STATUS));

// 報告會用到的來源；required=true 的來源失敗時報告標為「不完整」
export const REPORT_SOURCES = Object.freeze([
  { key: 'medication', label: '西藥用藥紀錄', required: true },
  { key: 'chronicMed', label: '慢性病連續處方箋', required: true },
  { key: 'labdata', label: '檢查檢驗結果', required: true },
  { key: 'medDays', label: '門診藥品餘藥日數', required: true },
  { key: 'allergy', label: '過敏紀錄', required: true },
  { key: 'patientsummary', label: '病人資訊摘要', required: false },
  // 以下只用於整理歷次診斷碼；失敗時診斷清單標示不完整，但不影響整份報告完整度
  { key: 'chinesemed', label: '中醫用藥紀錄', required: false },
  { key: 'surgery', label: '手術紀錄', required: false },
  { key: 'discharge', label: '出院病摘', required: false },
]);

// 內部 JSON Schema（draft 2020-12）。僅作文件與外部驗證用途；
// 執行期以下方 validateSnapshot() 檢查，不引入 JSON Schema 套件。
export const SNAPSHOT_JSON_SCHEMA = {
  $schema: 'https://json-schema.org/draft/2020-12/schema',
  $id: 'urn:nhitw:report-snapshot:v1',
  type: 'object',
  required: ['schemaVersion', 'requestId', 'generatedAt', 'patient', 'fetch', 'sources', 'data'],
  additionalProperties: false,
  properties: {
    schemaVersion: { const: SCHEMA_VERSION },
    requestId: { type: 'string', minLength: 1 },
    generatedAt: { type: 'string', format: 'date-time' },
    patient: {
      type: 'object',
      required: ['name', 'idVerified'],
      additionalProperties: false,
      properties: {
        name: { type: 'string' },
        maskedId: { type: 'string', description: '遮罩後身分證字號，例如 A12****789' },
        sex: { type: 'string' },
        birthday: { type: 'string', description: '民國 YYYMMDD' },
        age: { type: ['integer', 'null'] },
        idVerified: { type: 'boolean', description: '擷取開始與結束時的病患識別一致' },
      },
    },
    fetch: {
      type: 'object',
      required: ['startedAt', 'completedAt'],
      properties: {
        startedAt: { type: 'string', format: 'date-time' },
        completedAt: { type: 'string', format: 'date-time' },
        trigger: { enum: ['auto', 'manual', 'demo'] },
      },
    },
    sources: {
      type: 'object',
      additionalProperties: {
        type: 'object',
        required: ['status'],
        properties: {
          status: { enum: [...VALID_STATUS] },
          fetchedAt: { type: ['string', 'null'] },
          recordCount: { type: 'integer' },
          httpStatus: { type: ['integer', 'null'] },
          message: { type: 'string' },
          reason: { enum: ['not_listed'], description: '權限清單未列：健保雲端未提供此項（通常為無紀錄）' },
        },
      },
    },
    data: {
      type: 'object',
      description: '各來源經 legacyContent.normalizeResponseData() 後的 { rObject: [...] }',
    },
  },
};

const ISO_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/;

export function validateSnapshot(snap) {
  const errors = [];
  const req = (cond, msg) => { if (!cond) errors.push(msg); };
  req(snap && typeof snap === 'object', 'snapshot 必須是物件');
  if (!snap || typeof snap !== 'object') return { ok: false, errors };
  req(snap.schemaVersion === SCHEMA_VERSION, `schemaVersion 必須為 ${SCHEMA_VERSION}`);
  req(typeof snap.requestId === 'string' && snap.requestId.length > 0, 'requestId 缺漏');
  req(typeof snap.generatedAt === 'string' && ISO_RE.test(snap.generatedAt), 'generatedAt 格式錯誤');
  const p = snap.patient;
  req(p && typeof p === 'object', 'patient 缺漏');
  if (p) {
    req(typeof p.name === 'string', 'patient.name 必須是字串');
    req(typeof p.idVerified === 'boolean', 'patient.idVerified 必須是布林');
    for (const k of Object.keys(p)) {
      if (!['name', 'maskedId', 'sex', 'birthday', 'age', 'idVerified'].includes(k)) {
        errors.push(`patient 不允許欄位 ${k}`);
      }
    }
    if (typeof p.maskedId === 'string') {
      req(!/^[A-Z][0-9]{9}$/i.test(p.maskedId), 'patient.maskedId 不可為完整身分證字號');
    }
  }
  req(snap.fetch && ISO_RE.test(snap.fetch.startedAt || '') && ISO_RE.test(snap.fetch.completedAt || ''), 'fetch 時間缺漏');
  req(snap.sources && typeof snap.sources === 'object', 'sources 缺漏');
  if (snap.sources) {
    for (const [k, v] of Object.entries(snap.sources)) {
      req(v && VALID_STATUS.has(v.status), `sources.${k}.status 無效：${v?.status}`);
    }
    for (const s of REPORT_SOURCES) {
      req(snap.sources[s.key], `sources.${s.key} 缺漏（未擷取也要明確記錄狀態）`);
    }
  }
  req(snap.data && typeof snap.data === 'object', 'data 缺漏');
  // 憑證不得進入快照
  const text = JSON.stringify(snap);
  req(!/\bBearer\s+[A-Za-z0-9._-]{20,}/.test(text), '快照中疑似含 Bearer token');
  req(!/eyJ[A-Za-z0-9_-]{10,}\.eyJ[A-Za-z0-9_-]{10,}\./.test(text), '快照中疑似含 JWT');
  return { ok: errors.length === 0, errors };
}

// 判斷報告完整度：complete / partial / unusable
export function evaluateCompleteness(snap) {
  const issues = [];
  if (!snap.patient?.idVerified) {
    return { level: 'unusable', issues: ['擷取期間病患識別不一致，資料可能混用，不產生報告'] };
  }
  let usable = 0;
  for (const s of REPORT_SOURCES) {
    const st = snap.sources?.[s.key]?.status;
    if (st === SOURCE_STATUS.SUCCESS || st === SOURCE_STATUS.NO_DATA) {
      usable += 1;
      continue;
    }
    const label = { failed: '擷取失敗', unauthorized: '未授權', timeout: '逾時' }[st] || '狀態不明';
    if (s.required) issues.push(`${s.label}：${label}`);
  }
  if (usable === 0) return { level: 'unusable', issues: ['所有資料來源都擷取失敗', ...issues] };
  return { level: issues.length ? 'partial' : 'complete', issues };
}

// 身分證字號遮罩：A123456789 → A12****789
export function maskNationalId(id) {
  const s = String(id ?? '').trim();
  if (s.length < 6) return s ? '*'.repeat(s.length) : '';
  return `${s.slice(0, 3)}${'*'.repeat(s.length - 6)}${s.slice(-3)}`;
}

// 從快照中取出某來源的 rObject 陣列；來源非 success 時回傳 null（呼叫端須區分「無資料」與「沒拿到」）
export function sourceRecords(snap, key) {
  const st = snap.sources?.[key]?.status;
  if (st === SOURCE_STATUS.NO_DATA) return [];
  if (st !== SOURCE_STATUS.SUCCESS) return null;
  const r = snap.data?.[key]?.rObject;
  return Array.isArray(r) ? r : [];
}
