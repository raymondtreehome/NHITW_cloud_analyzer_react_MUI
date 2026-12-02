// 檢驗趨勢分析。
//
// 從快照原列組成時間序列，沿用原專案的縮寫與參考範圍。
//
// 序列鍵 = 醫令代碼 + 檢驗項目名稱 + 單位（大小寫與空白正規化後相同才視為同一序列）。
// 不同單位一律分開；同序列內的不同檢驗方法標示在每一點上，圖表依方法分線並加註，不合併數值。

import { labProcessor } from '../utils/labProcessor.js';
import { getReferenceRangeDisplayText } from '../utils/labProcessorModules/referenceRangeUtils.js';
import { getCustomReferenceRange } from '../utils/labProcessorModules/customReferenceRanges.js';
import { strictLabDay, dayNumberToISO, normalizeSpace, redactFreeText, labOrderCode, labResultText, parseLabValue, compareLabThreshold, agreedLabOutcome, labSelection, latestLabCandidates, selectLabPoint } from './util.js';

// 優先顯示的檢驗（依醫令代碼）；同代碼內再依項目名稱分序列
export const PRIORITY_LABS = Object.freeze([
  { code: '09006C', label: 'HbA1c' },
  { code: '09005C', label: 'Glucose' },
  { code: '09015C', label: 'Creatinine／eGFR' },
  { code: '09025C', label: 'AST' },
  { code: '09026C', label: 'ALT' },
  { code: '09044C', label: 'LDL-C' },
  { code: '09043C', label: 'HDL-C' },
  { code: '09004C', label: 'TG' },
  { code: '09001C', label: 'Total cholesterol' },
  { code: '08011C', label: 'CBC' },
  { code: '09021C', label: 'Na' },
  { code: '09022C', label: 'K' },
  { code: '09023C', label: 'Cl' },
  { code: '09011C', label: 'Ca' },
  { code: '09002C', label: 'BUN' },
  { code: '09013C', label: 'Uric acid' },
  { code: '12111C', label: 'UACR／尿微量白蛋白' },
  { code: '09040C', label: 'UPCR／尿蛋白' },
]);

// CBC 只取常用項目進摘要（完整項目仍在完整紀錄）
const CBC_SUMMARY_ITEMS = /^(WBC|RBC|HB|HGB|HEMOGLOBIN|血色素|HCT|HEMATOCRIT|PLT|PLATELET|血小板|白血球)/i;

function normUnit(u) {
  const s = normalizeSpace(u);
  if (!s || s === '空白空白') return '';
  return s.toLowerCase();
}

function normItem(s) {
  return normalizeSpace(s).toLowerCase();
}

function normMethod(s) {
  const m = normalizeSpace(s);
  if (!m || m === '空白空白') return '';
  return m.toLowerCase();
}

function resultStatus(parsed, reference, rawReference, custom) {
  if (!parsed || !reference || (!custom && labProcessor.isZeroReferenceRange(rawReference))) return 'normal';
  const lo = parseFloat(reference.min);
  const hi = parseFloat(reference.max);
  if (Number.isFinite(lo) && compareLabThreshold(parsed, reference.minOp === '>' ? '<=' : '<', lo) === true) return 'low';
  if (Number.isFinite(hi) && compareLabThreshold(parsed, reference.maxOp === '<' ? '>=' : '>', hi) === true) return 'high';
  return 'normal';
}

const LIPID_FACTORS = { '09001C': 38.67, '09043C': 38.67, '09044C': 38.67, '09004C': 88.57 };
const lipidUnit = (unit) => String(unit ?? '').normalize('NFKC').toLowerCase().replace(/\s/g, '');
const lipidUnitFactor = (code, unit) => unit === 'mg/dl' ? 1 : unit === 'mmol/l' ? LIPID_FACTORS[code] : null;

export function lipidMgDl(code, value, unit) {
  const factor = lipidUnitFactor(code, lipidUnit(unit));
  return factor ? Number((value * factor).toPrecision(15)) : null;
}

// 運算子表示落在參考區間內的條件。雙端純數字區間包含兩個端點。
function parseComparableRange(code, text) {
  const brackets = text.match(/^\[([^[\]]*)\](?:\s*\[([^[\]]*)\])?$/);
  const tokens = (brackets ? brackets.slice(1).map((s) => s?.trim()) : [text])
    .filter((s) => s && s !== '無' && s !== '-');
  const single = tokens.length === 1 ? tokens[0] : '';
  const range = single.match(/^(\d+(?:\.\d+)?)\s*[-~]\s*(\d+(?:\.\d+)?)$/);
  if (range) return { min: Number(range[1]), max: Number(range[2]) };

  // HDL 的健保欄位可記錄低值條件。只對照舊版與假資料已知的括號格式。
  if (code === '09043C' && brackets) {
    const lowHdl = single.match(/^<\s*(40|50)$/);
    if (lowHdl || /^男\s*<\s*40\s*\/\s*女\s*<\s*50$/.test(single)) {
      return { min: Number(lowHdl?.[1] || 40), max: null, minOp: '>=' };
    }
  }

  const points = tokens.map(parseLabValue);
  if (!points.length || points.some((p) => !p) || (points.length === 1 && points[0].op === '=')) return null;
  const reference = { min: null, max: null };
  for (const [i, p] of points.entries()) {
    let op = p.op;
    if (op === '=') {
      const other = points[1 - i].op;
      const isLower = other === '=' ? i === 0 : other.startsWith('<');
      op = isLower ? '>=' : '<=';
    }
    const side = op.startsWith('>') ? 'min' : 'max';
    if (reference[side] !== null) return null;
    reference[side] = p.value;
    reference[`${side}Op`] = op;
  }
  return reference;
}

function comparableReference(code, raw, unit, custom) {
  const crp = code === '12015C';
  const unitFactor = (u) => crp ? (u === 'mg/l' ? 0.1 : u === 'mg/dl' ? 1 : null) : lipidUnitFactor(code, u);
  const assayUnit = lipidUnit(unit);
  const assayFactor = unitFactor(assayUnit);
  if (!assayFactor) return { reference: null, custom: false };
  if (!crp && !raw.trim() && assayFactor === 1) return { reference: custom, custom: !!custom };
  if (labProcessor.isZeroReferenceRange(raw)) return { reference: null, custom: false };
  const text = raw.normalize('NFKC');
  const unitPattern = /\b(?:mg\s*\/\s*d?L|mmol\s*\/\s*L)\b/gi;
  const explicit = [...new Set((text.match(unitPattern) || []).map(lipidUnit))];
  const rangeText = text.replace(unitPattern, '').replace(/[–—]/g, '-').replace(/\bN\/?A\b/gi, '').trim();
  if (explicit.length > 1 || /[a-zµμ]/i.test(rangeText)) return { reference: null, custom: false };
  const parsed = parseComparableRange(code, rangeText);
  if (!parsed) return { reference: null, custom: false };
  const { min, max } = parsed;
  if (min !== null && max !== null && (min > max || (min === max && (parsed.minOp === '>' || parsed.maxOp === '<')))) {
    return { reference: null, custom: false };
  }
  const magnitude = Math.max(min ?? 0, max ?? 0);
  // 無標記時僅採明顯量級，10–20 的中間區域留白。
  const obviousLipid = magnitude > 0 && magnitude <= 10 ? 'mmol/l' : magnitude >= 20 && magnitude < 1000 ? 'mg/dl' : null;
  const plausibleCrp = (assayUnit === 'mg/dl' && magnitude <= 1) || (assayUnit === 'mg/l' && magnitude >= 3 && magnitude <= 10);
  const refUnit = explicit[0] || (crp ? (plausibleCrp ? assayUnit : null) : obviousLipid);
  const refFactor = unitFactor(refUnit);
  if (!refFactor || !Number.isFinite(magnitude) || magnitude <= 0) return { reference: null, custom: false };
  const bound = (v) => Number.isFinite(v) ? Number((v * refFactor / assayFactor).toPrecision(12)) : null;
  return { reference: { ...parsed, min: bound(min), max: bound(max) }, custom: false };
}

function referenceText(reference) {
  if (!reference) return '';
  const { min, max, minOp = '>=', maxOp = '<=' } = reference;
  if (min !== null && max !== null && minOp === '>=' && maxOp === '<=') return `${min}-${max}`;
  const symbol = { '<=': '≤', '>=': '≥' };
  const low = min === null ? '' : `${symbol[minOp] || minOp}${min}`;
  const high = max === null ? '' : `${symbol[maxOp] || maxOp}${max}`;
  return [low, high].filter(Boolean).join('、');
}

// 臨床門檻只使用最新合格日，保留最晚時間或缺時間的不可判讀列。
export function latestThresholdDay(rows, convert) {
  if (!rows.length) return null;
  const latest = Math.max(...rows.map((r) => r.day));
  const date = dayNumberToISO(latest);
  const sameDay = rows.filter((r) => r.day === latest);
  let hasUntimedUnreadable = false;
  const points = latestLabCandidates(sameDay).flatMap((r) => {
    const raw = r.raw ?? r.value;
    const p = r.multiple ? null : parseLabValue(raw);
    if (!p && r.time == null) {
      hasUntimedUnreadable = true;
      return [];
    }
    if (!p) return [null];
    const value = convert(p.value, r.unit);
    return [Number.isFinite(value) ? { ...p, value, unit: r.unit, raw, hosp: r.hosp, time: r.time, date } : null];
  });
  return { date, points: points.includes(null) ? [] : points, sameDayOtherCount: sameDay.length - 1, hasUntimedUnreadable };
}

export function selectThresholdResult(day, comparison, cut) {
  const points = day.points ?? (day.point ? [day.point] : []);
  const hits = [];
  const uncertain = [];
  for (const point of points) {
    const outcome = compareLabThreshold(point, comparison, cut);
    if (outcome === true) hits.push(point);
    else if (outcome === null) uncertain.push(point);
  }
  const matches = hits.length ? true : !points.length || uncertain.length || day.hasUntimedUnreadable ? null : false;
  const choices = hits.length ? hits : uncertain.length ? uncertain : points;
  const point = selectLabPoint(choices, comparison.startsWith('>') ? 1 : -1);
  return { matches, point, labSelection: day.points ? labSelection(point, day.sameDayOtherCount) : day.labSelection };
}

function collectionTime(rawDate) {
  const time = String(rawDate ?? '').trim().match(/[T ]([01]\d|2[0-3]):([0-5]\d)(?::([0-5]\d)(\.\d+)?)?(Z|[+-]\d{2}:?\d{2})?$/);
  if (!time) return null;
  const [, h, m, sec = '00', fraction = '', zone = '+08:00'] = time;
  const stamp = Date.parse(`2000-01-01T${h}:${m}:${sec}${fraction}${zone}`);
  return Number.isFinite(stamp) ? stamp : null;
}

const specimensOf = (row) => [row.inspect_mode, row.specimen, row.specimen_type].filter(Boolean);
const orderCodeText = (value) => String(value ?? '').normalize('NFKC').trim();

function uniqueRows(records) {
  const seen = new Set();
  return records.filter((row) => {
    const normalized = { ...row, order_code: orderCodeText(row.order_code).toUpperCase() };
    const key = JSON.stringify(normalized, (_field, value) => value && typeof value === 'object' && !Array.isArray(value)
      ? Object.fromEntries(Object.keys(value).sort().map((name) => [name, value[name]])) : value);
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

function latestRows(points) {
  const first = points[0];
  const sameDay = points.filter((p) => p.date === first.date);
  return sameDay.every((p) => p.time !== null) ? sameDay.filter((p) => p.time === first.time) : sameDay;
}

function labSource(row) {
  const [hosp, , embeddedId] = String(row.hosp ?? '').split(';');
  const hospitalKey = String(row.hosp_id || embeddedId || '') + '|' + hosp;
  // 假資料會把不同院所的代碼都遮成全零。全零不能用於識別院所。
  const hospId = [row.hosp_id, embeddedId].map((id) => String(id ?? '').trim())
    .find((id) => id && !/^0+$/.test(id)) || '';
  return { hosp, hospId, hospitalKey };
}

// 臨床計算使用原始檢驗列的值、單位與日期。
export function readRiskLabs(records) {
  if (records === null) return null;
  return { rows: uniqueRows(records).map((r) => {
    const orderCode = labOrderCode(orderCodeText(r.order_code)).toUpperCase();
    const itemName = String(r.assay_item_name ?? '').trim() || String(r.order_name ?? '');
    const unit = String(r.unit_data ?? '');
    const method = String(r.assay_method ?? '').trim();
    return {
      orderCode, itemName, unit, method,
      orderName: String(r.order_name ?? ''),
      specimens: specimensOf(r),
      abbr: labProcessor.getAbbreviation(orderCode, unit, itemName, method),
      date: r.real_inspect_date || r.recipe_date || '',
      collectionDate: r.real_inspect_date || '',
      time: collectionTime(r.real_inspect_date),
      ...labSource(r),
      value: r.assay_value,
    };
  }) };
}

export function analyzeLabs({ labdata }) {
  const records = Array.isArray(labdata) ? labdata : [];
  const series = new Map();
  const rows = [];
  for (const raw of uniqueRows(records)) {
    const date = raw.real_inspect_date || raw.recipe_date || '';
    const day = strictLabDay(date);
    const rawCode = orderCodeText(raw.order_code);
    const code = labOrderCode(rawCode).toUpperCase();
    const unit = raw.unit_data;
    const name = String(raw.assay_item_name ?? '').trim() || raw.order_name || '';
    const method = raw.assay_method || '';
    // 相同的遮蔽顯示值可能來自不同檢驗，序列鍵保留原代碼的正規化值。
    const key = JSON.stringify([rawCode.toUpperCase(), normItem(name), normUnit(unit)]);
    // 禁止以原專案去重或截取後的數值來還原原列。同日多筆保留各自的值與來源。
    const parsed = parseLabValue(raw.assay_value);
    const value = labResultText(raw.assay_value);
    const rawReference = raw.consult_value || '';
    const custom = getCustomReferenceRange(code);
    const verified = Object.hasOwn(LIPID_FACTORS, code) || code === '12015C' ? comparableReference(code, rawReference, unit, custom) : null;
    const reference = verified ? verified.reference : custom || labProcessor.parseReferenceRange(rawReference, code, raw.hosp);
    const customReference = verified ? verified.custom : !!custom;
    let status = resultStatus(parsed, reference, rawReference, customReference);
    if (verified && !reference) status = 'unknown';
    if (code === '09044C' && verified?.reference && parsed
      && compareLabThreshold({ ...parsed, value: lipidMgDl(code, parsed.value, unit) }, '>=', 190) === true) status = 'high';
    const row = {
      time: collectionTime(raw.real_inspect_date),
      date: dayNumberToISO(day) || redactFreeText(date),
      day,
      hosp: redactFreeText(String(raw.hosp ?? '').split(';')[0]),
      orderCode: code,
      orderName: redactFreeText(raw.order_name),
      itemName: redactFreeText(name),
      abbr: redactFreeText(labProcessor.getAbbreviation(code, unit, name, method)),
      raw: value,
      value: parsed?.op === '=' ? labProcessor.normalizeValue(value) : value,
      numeric: parsed?.op === '=' && day !== null ? parsed.value : null,
      unit: normUnit(unit) ? redactFreeText(unit) : '',
      method: normMethod(method) ? redactFreeText(method) : '',
      reference: redactFreeText(verified ? referenceText(reference) : getReferenceRangeDisplayText(rawReference, code, raw.hosp) || ''),
      referenceRange: verified ? reference : null,
      customReference,
      status: value === '無法判讀' ? 'uninterpretable' : status,
      type: code === '12111C' || (code === '09015C' && !raw.assay_tp_cname) || raw.assay_tp_cname === '試管TubeMethod'
        ? '生化學檢查' : raw.assay_tp_cname || '',
      seriesKey: key,
    };
    rows.push(row);
    if (!series.has(key)) {
      series.set(key, { key, orderCode: row.orderCode, points: [], methods: new Set() });
    }
    const s = series.get(key);
    s.points.push(row);
    const m = normMethod(row.method);
    if (m) s.methods.add(m);
  }

  const compareText = (a, b) => (a ?? '').localeCompare(b ?? '');
  const compareRows = (a, b) => (b.day ?? -Infinity) - (a.day ?? -Infinity)
    || compareText(b.date, a.date) || (b.time ?? -Infinity) - (a.time ?? -Infinity)
    || compareText(a.orderCode, b.orderCode) || compareText(a.itemName, b.itemName)
    || (a.numeric ?? Infinity) - (b.numeric ?? Infinity) || compareText(a.value, b.value)
    || compareText(a.hosp, b.hosp) || compareText(a.unit, b.unit) || compareText(a.method, b.method)
    || compareText(a.reference, b.reference) || compareText(a.status, b.status)
    || compareText(a.abbr, b.abbr) || Number(a.customReference) - Number(b.customReference);

  const seriesList = [...series.values()].map((s) => {
    s.points.sort(compareRows);
    const latest = latestRows(s.points);
    const [first] = latest;
    const older = s.points.filter((p) => p.day !== null && p.day < first.day);
    const previous = older.length ? latestRows(older) : [];
    const prev = latest.length === 1 && first.numeric !== null && previous.length === 1 && previous[0].numeric !== null
      ? previous[0] : null;
    const { itemName, abbr, unit } = first;
    const commonReference = agreedLabOutcome(latest, (p) => p.reference);
    const commonStatus = agreedLabOutcome(latest, (p) => p.status);
    return {
      key: s.key,
      orderCode: s.orderCode,
      itemName, abbr, unit,
      displayName: abbr && abbr.toLowerCase() !== itemName.toLowerCase() ? `${abbr}（${itemName}）` : itemName,
      methods: [...s.methods].sort(),
      mixedMethods: s.methods.size > 1,
      count: s.points.length,
      latest: latest.length === 1 ? {
        date: first.date, value: first.value, status: first.status, reference: first.reference, referenceRange: first.referenceRange,
        hosp: first.hosp, method: first.method,
      } : {
        date: first.date, value: null, status: commonStatus || 'multiple', reference: commonReference,
        referenceRange: commonReference ? first.referenceRange : null,
        values: latest.map(({ value, status, reference, hosp, method }) => ({ value, status, reference, hosp, method })),
      },
      previous: prev ? { date: prev.date, value: prev.value } : null,
      delta: prev ? Math.round((first.numeric - prev.numeric) * 1000) / 1000 : null,
      points: s.points.map(({ date, value, numeric, status, hosp, method, reference }) => ({ date, value, numeric, status, hosp, method, reference })),
    };
  });

  // 優先項目：依 PRIORITY_LABS 順序；CBC 只取常用項目
  const priority = [];
  PRIORITY_LABS.forEach((pl, order) => {
    const matches = seriesList
      .filter((s) => s.orderCode === pl.code)
      .filter((s) => pl.code !== '08011C' || CBC_SUMMARY_ITEMS.test(s.itemName.replace(/\s/g, '')))
      .sort((a, b) => b.latest.date.localeCompare(a.latest.date) || a.key.localeCompare(b.key));
    for (const s of matches) priority.push({ ...s, group: pl.label, order });
  });
  const priorityKeys = new Set(priority.map((s) => s.key));
  // 其他實際存在、有多次數值的項目
  const others = seriesList
    .filter((s) => !priorityKeys.has(s.key) && s.points.filter((p) => p.numeric !== null).length >= 2)
    .sort((a, b) => b.count - a.count || b.latest.date.localeCompare(a.latest.date) || a.key.localeCompare(b.key));

  rows.sort(compareRows);
  const abnormalRecent = rows.filter((r) => r.status === 'high' || r.status === 'low').slice(0, 30);
  return {
    priority,
    others,
    rows,
    abnormalRecent,
    latestDate: rows[0]?.date || '',
    totalRecords: records.length,
  };
}
