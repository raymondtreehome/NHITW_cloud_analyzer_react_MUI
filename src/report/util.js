// 報告產生器共用工具：日期、字串、劑型判讀。
// 純函式，不依賴 chrome.* 或 DOM，可在 Node 測試及 content script 中使用。

const DAY_MS = 86400000;

// 'YYYY/MM/DD'、'YYYY-MM-DD'、'YYYYMMDD'、ISO 時間、民國 'YYY/MM/DD' → 以 UTC 午夜計的「日序號」
export function toDayNumber(value) {
  if (value === null || value === undefined || value === '') return null;
  const s = String(value).trim();
  let y; let m; let d;
  let match = s.match(/^(\d{4})[/-](\d{1,2})[/-](\d{1,2})/);
  if (match) {
    [, y, m, d] = match;
  } else if ((match = s.match(/^(\d{4})(\d{2})(\d{2})$/))) {
    [, y, m, d] = match;
  } else if ((match = s.match(/^(\d{2,3})[/-](\d{1,2})[/-](\d{1,2})$/))) {
    // 民國年
    y = Number(match[1]) + 1911;
    m = match[2];
    d = match[3];
  } else {
    return null;
  }
  const t = Date.UTC(Number(y), Number(m) - 1, Number(d));
  return Number.isNaN(t) ? null : Math.floor(t / DAY_MS);
}

// 以「本地日曆日」取 Date 的日序號（報告產生時間用）
export function localDayNumber(date) {
  const dt = date instanceof Date ? date : new Date(date);
  return Math.floor(Date.UTC(dt.getFullYear(), dt.getMonth(), dt.getDate()) / DAY_MS);
}

// 民國生日（YYYMMDD；6 碼左補 0）→ { y, m, d, roc7 }；不合曆法（2/31、閏年以外的 2/29）回 null
export function parseRocBirthday(value) {
  const s = String(value ?? '').trim();
  if (!/^\d{6,7}$/.test(s)) return null;
  const roc7 = s.padStart(7, '0');
  const y = Number(roc7.slice(0, 3)) + 1911;
  const m = Number(roc7.slice(3, 5));
  const d = Number(roc7.slice(5, 7));
  const dt = new Date(Date.UTC(y, m - 1, d));
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== m - 1 || dt.getUTCDate() !== d) return null;
  return { y, m, d, roc7 };
}

// 以 refDate 的台灣日期（Asia/Taipei）計算足歲與足月齡。
// 滿月規則：當月日數未達出生日（例 5/31 生、11/30；2/29 生、非閏年 2/28）視為尚未滿，次月 1 日才滿
// （即 2/29 生者非閏年 3/1 滿歲）。生日在 refDate 之後回 null。
// 台灣日期（Asia/Taipei）的年月日；不依賴執行環境時區
export function taipeiYmd(date) {
  const t = new Date(date.getTime() + 8 * 3600000); // 台灣無日光節約時間，固定 UTC+8
  return { y: t.getUTCFullYear(), m: t.getUTCMonth() + 1, d: t.getUTCDate() };
}

export function ageFromRocBirthday(value, refDate) {
  const b = parseRocBirthday(value);
  if (!b || !(refDate instanceof Date) || Number.isNaN(refDate.getTime())) return null;
  const r = taipeiYmd(refDate);
  let months = (r.y - b.y) * 12 + (r.m - b.m);
  if (r.d < b.d) months -= 1;
  if (months < 0) return null;
  return { years: Math.floor(months / 12), months, yearDiff: r.y - b.y };
}

export function dayNumberToISO(n) {
  if (n === null || n === undefined || !Number.isFinite(n)) return '';
  return new Date(n * DAY_MS).toISOString().slice(0, 10);
}

// 日期保留原列的本地日；時間尾碼只接受常見格式，曆法日期須能往返而不被 Date 正規化。
export function strictLabDay(date) {
  const s = String(date ?? '').trim();
  const match = s.match(/^(\d{2,4})([/-])(\d{1,2})\2(\d{1,2})(?:[T ]\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:?\d{2})?)?$/)
    || s.match(/^(\d{4})()(\d{2})(\d{2})$/);
  if (!match) return null;
  const [, y, , m, d] = match;
  const year = y.length === 4 ? Number(y) : Number(y) + 1911;
  const iso = `${year}-${m.padStart(2, '0')}-${d.padStart(2, '0')}`;
  const day = toDayNumber(iso);
  return dayNumberToISO(day) === iso ? day : null;
}

// 醫令欄接受健保及院所代碼，先排除自由文字遮罩可辨識的證號或憑證。
export function labOrderCode(value) {
  if (typeof value !== 'string' || !/^[A-Za-z0-9._-]{1,64}$/.test(value)) return '';
  // 醫令欄沒有藥碼，完整的舊式居留證形狀在這裡也可排除。
  return /^[A-Z][A-D]\d{8}$/i.test(value) || redactFreeText(value) !== value ? '' : value;
}

const LAB_NUMBER = /^(<=|>=|[<>≤≥≦≧])?\s*([+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?)$/i;
const LAB_RESULT_SYMBOLS = new Set([
  '陰', '陽', '陰性', '陽性', '弱陽性', '微量', '少量', '中量', '大量', '正常', '未檢出',
  'negative', 'positive', 'reactive', 'non-reactive', 'not detected', 'detected', 'normal',
  'trace', 'small', 'moderate', 'large', 'few', 'many', 'none', 'none seen',
  '±', '-', '+', '++', '+++', '++++', '1+', '2+', '3+', '4+',
]);

export function labResultText(value) {
  const text = String(value ?? '').normalize('NFKC').replace(/−/g, '-').trim();
  return parseLabValue(text) || /^\d+(?:\.\d+)?\s*:\s*\d+(?:\.\d+)?$/.test(text)
    || /^no growth(?: after (?:1 day|(?:[2-9]|[1-9]\d) days))?$/i.test(text) || LAB_RESULT_SYMBOLS.has(text.toLowerCase())
    ? text : '無法判讀';
}

export function normalizeLabName(value) {
  return String(value ?? '').normalize('NFKC').replace(/[_()[\]/.\p{Pd}]+/gu, ' ').replace(/\s+/g, ' ').trim().toLowerCase();
}

export function parseLabValue(v) {
  const m = String(v ?? '').normalize('NFKC').replace(/−/g, '-').trim().match(LAB_NUMBER);
  if (!m || !Number.isFinite(Number(m[2]))) return null;
  const op = { '≤': '<=', '≦': '<=', '≥': '>=', '≧': '>=' }[m[1]] || m[1] || '=';
  return { op, value: Number(m[2]) };
}

// 只有結果的整個可能值域符合門檻才回 true。
export function labMeets(point, comparison, cut) {
  if (!Number.isFinite(point?.value)) return false;
  const { value, op = '=' } = point;
  if (comparison === '>' || comparison === '>=') {
    return !op.startsWith('<') && (value > cut || (value === cut && (comparison === '>=' || op === '>')));
  }
  return !op.startsWith('>') && (value < cut || (value === cut && (comparison === '<=' || op === '<')));
}

export function agreedLabOutcome(points, evaluate) {
  const outcomes = new Set(points.map(evaluate));
  return outcomes.size === 1 ? outcomes.values().next().value ?? null : null;
}

const OPPOSITE_LAB_COMPARISON = { '<': '>=', '<=': '>', '>': '<=', '>=': '<' };

export function compareLabThreshold(point, comparison, cut) {
  if (labMeets(point, comparison, cut)) return true;
  return labMeets(point, OPPOSITE_LAB_COMPARISON[comparison], cut) ? false : null;
}

const LAB_BOUND_ORDER = { '<': -2, '<=': -1, '=': 0, '>=': 1, '>': 2 };

export const latestCollectionTime = (rows) => rows.reduce((time, row) => Math.max(time, row.time ?? -Infinity), -Infinity);

// 同日只排除能確定比最晚採檢時間早的列，缺時間的列也參與比較。
export function latestLabCandidates(rows, latestTime = latestCollectionTime(rows)) {
  return rows.filter((row) => row.time == null || row.time === latestTime);
}

// 同一日已換算到一致單位的數值。候選依用途選高或低，完整保留不等式。
export function selectLabPoint(points, direction, { preferExact = false } = {}) {
  const order = (a, b) => (preferExact ? Number(b.op === '=') - Number(a.op === '=') : 0)
    || direction * (b.value - a.value || LAB_BOUND_ORDER[b.op] - LAB_BOUND_ORDER[a.op])
    || Number(!!b.fromNhi) - Number(!!a.fromNhi)
    || (a.hosp || '').localeCompare(b.hosp || '') || (a.raw || '').localeCompare(b.raw || '')
    || (a.unit || '').localeCompare(b.unit || '');
  return latestLabCandidates(points).sort(order)[0] || null;
}

// 分帶依嚴重度編號。界限跨帶時，只在它仍可能比已確認分帶更嚴重時標待確認。
export function selectLabBand(points, direction, possibleBands) {
  const candidates = points.map((point) => ({ point, bands: possibleBands(point) }));
  const confirmed = candidates.filter(({ bands }) => bands.length === 1);
  const worst = Math.max(0, ...confirmed.map(({ bands }) => bands[0]));
  const unresolved = candidates.filter(({ bands }) => bands.length !== 1 && (!bands.length || bands.some((band) => band > worst)));
  const choices = unresolved.length ? unresolved : confirmed.filter(({ bands }) => bands[0] === worst);
  return selectLabPoint(choices.map(({ point }) => point), direction);
}

export function labSelection(point, sameDayOtherCount = 0) {
  return point ? {
    hosp: redactFreeText(point.hosp || ''), date: point.date, raw: point.derived ? null : labResultText(point.raw),
    unit: redactFreeText(point.unit || ''), sameDayOtherCount,
    ...(point.derived ? { derived: true, sourceLabel: point.sourceLabel, sources: point.sources } : {}),
  } : null;
}

export function labSelectionText(selection) {
  if (!selection) return '';
  const { derived, sourceLabel, sources, sameDayOtherCount } = selection;
  const original = ({ itemName, hosp, date, raw, unit }) =>
    `${itemName ? `${itemName}：` : ''}${hosp || '院所未記載'}，${date}，原值 ${raw}${unit ? ` ${unit}` : ''}`;
  const text = derived ? `${sourceLabel}（${sources.map(original).join('；')}）` : original(selection);
  return `${text}${sameDayOtherCount ? `，同日另有 ${sameDayOtherCount} 筆` : ''}`;
}

export function labValueText({ value, op = '=' }) {
  return labResultText(`${op === '=' ? '' : op}${value}`);
}

export function toNumber(value) {
  if (value === null || value === undefined || value === '') return null;
  const n = Number(String(value).replace(/,/g, '').trim());
  return Number.isFinite(n) ? n : null;
}

export function normalizeSpace(s) {
  return String(s ?? '').replace(/\s+/g, ' ').trim();
}

// 成分名稱正規化（大小寫、空白、全形逗號）；只用於比對，不用於顯示
export function normalizeIngredient(s) {
  return normalizeSpace(String(s ?? '').normalize('NFKC'))
    .toUpperCase()
    .replace(/\s*([+/;,])\s*/g, '$1');
}

// 從商品名推斷「釋放型態」。判讀不到時回傳 'standard'。
// 用途：防止緩釋、腸溶與一般劑型被合併。
const RELEASE_PATTERNS = [
  ['modified', /\b(MR|ER|XR|XL|SR|CR|LA|PR|CD|OROS|RETARD|DEPOT|CONTIN|PROLONGED|EXTENDED|SUSTAINED|CONTROLLED|MODIFIED)\b|緩釋|持續性|長效/i],
  ['enteric', /\b(EC|E\.?\s?C\.?|ENTERIC|GASTRO-?RESISTANT|DELAYED)\b|腸溶/i],
  ['orodispersible', /\b(ODT|ORALLY DISINTEGRATING|ORODISPERSIBLE)\b|口溶/i],
];

export function detectRelease(name) {
  const s = String(name ?? '');
  for (const [kind, re] of RELEASE_PATTERNS) {
    if (re.test(s)) return kind;
  }
  return 'standard';
}

// 從商品名推斷劑型大類；推不到為 'unknown'（不與其他劑型合併）
const FORM_PATTERNS = [
  ['injection', /INJ|INJECTION|INFUSION|VIAL|AMPOULE|AMP\.|SYRINGE|PEN\b|FLEXPEN|FLEXTOUCH|PENFILL|SOLOSTAR|KWIKPEN|針|注射/i],
  ['inhalation', /INHAL|EVOHALER|TURBUHALER|ACCUHALER|ELLIPTA|RESPIMAT|BREEZHALER|HANDIHALER|吸入/i],
  ['topical', /CREAM|OINTMENT|GEL\b|LOTION|PATCH|PLASTER|TRANSDERMAL|EYE DROP|OPHTHALMIC|EAR DROP|NASAL|SPRAY|SUPPOSITOR|VAGINAL|乳膏|軟膏|貼片|眼藥|點眼|噴劑|栓劑/i],
  ['liquid', /SYRUP|SOLUTION|SUSPENSION|ORAL LIQUID|ELIXIR|DROPS|糖漿|口服液|懸液/i],
  ['granule', /GRANULE|POWDER|SACHET|散|粉|顆粒/i],
  ['capsule', /CAP\.?\b|CAPS?ULES?|膠囊/i],
  ['tablet', /TAB\.?\b|TABLETS?|F\.?C\.?\b|FILM[- ]?COATED|錠/i],
];

export function detectForm(name) {
  const s = String(name ?? '');
  for (const [kind, re] of FORM_PATTERNS) {
    if (re.test(s)) return kind;
  }
  return 'unknown';
}

// 口服固體（錠、膠囊）視為同一劑型大類（健保署餘藥分組「錠劑膠囊劑」亦同）
export function formClass(form) {
  if (form === 'tablet' || form === 'capsule') return 'oral_solid';
  return form;
}

// 抽出含量字串，例如 '500MG'、'160/12.5MG'、'100MCG'、'0.9%'；抽不到回傳 ''
export function detectStrength(name) {
  const s = String(name ?? '').normalize('NFKC').toUpperCase();
  const m = s.match(/(\d+(?:\.\d+)?(?:\s*\/\s*\d+(?:\.\d+)?){0,3})\s*(MG|MCG|ΜG|UG|G|IU|I\.U\.|U|ML|%)(?![A-Z])/);
  if (!m) return '';
  return `${m[1].replace(/\s+/g, '')}${m[2].replace('ΜG', 'MCG').replace('UG', 'MCG').replace('I.U.', 'IU')}`;
}

// 健保署餘藥資料的劑型描述（'一般錠劑膠囊劑'、'緩釋錠劑膠囊劑'…）→ (formClass, release)
export function parseMedDaysFormText(text) {
  const s = String(text ?? '');
  let release = 'standard';
  if (/緩釋|持續/.test(s)) release = 'modified';
  else if (/腸溶/.test(s)) release = 'enteric';
  else if (/口溶/.test(s)) release = 'orodispersible';
  let form = 'unknown';
  if (/錠|膠囊/.test(s)) form = 'oral_solid';
  else if (/注射|針/.test(s)) form = 'injection';
  else if (/吸入/.test(s)) form = 'inhalation';
  else if (/液|糖漿/.test(s)) form = 'liquid';
  return { form, release };
}

// 穩定的短雜湊（非密碼學用途，只用於產生 DOM id／記錄 id）
export function fnv1a(str) {
  let h = 0x811c9dc5;
  const s = String(str);
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h.toString(36);
}

// 外部自由文字去識別：身分證、新式居留證（第 2 碼 1／2／8／9）遮成 A12****789；JWT 形狀的憑證整段移除。
// 先做 NFKC（全形轉半形），比對不分大小寫；輸出為正規化後的文字。
// 證號前面可以緊接 ID／PID／IDNO／NO 這類欄標（例 'IDA123456789'）。
// 舊式居留證（英文＋英文＋8 碼）與健保藥品代碼（例 AC57777100）同形：只在前面有「居留證號／ARC／證號／ID」等欄標時才遮。
// 用於院所上傳、會寫進共用資料夾報告的文字欄位（例過敏紀錄的刪除原因、症狀）。
// 欄標前面不能緊接英文字母（避免把 SOLID、LIPID 的字尾 ID 當欄標）
const NATIONAL_ID_RE = /(?<![0-9A-Z])((?:ID|PID|IDNO|NO)?)([A-Z][1289])(\d{8})(?![0-9])/gi;
// 舊式居留證：只在前面有明確證號欄標時才遮（避免遮到同形的健保藥碼）
const OLD_ARC_RE = /(?<![A-Z])(居留證號?|居留|ARC(?:\s*NO\.?)?|統一證號|證號|ID\s*NO\.?|ID)(\s*[:：=＝]?\s*)([A-Z][A-D])(\d{8})(?![0-9])/gi;
const JWT_RE = /eyJ[A-Za-z0-9_-]{5,}\.[A-Za-z0-9_-]{5,}\.[A-Za-z0-9_-]*/g;
export function redactFreeText(value) {
  if (value === null || value === undefined) return value;
  return String(value).normalize('NFKC')
    .replace(JWT_RE, '[已移除憑證]')
    .replace(NATIONAL_ID_RE, (m, label, head, digits) => `${label}${head.toUpperCase()}${digits[0]}****${digits.slice(-3)}`)
    .replace(OLD_ARC_RE, (m, label, sep, head, digits) => `${label}${sep}${head.toUpperCase()}${digits[0]}****${digits.slice(-3)}`);
}
