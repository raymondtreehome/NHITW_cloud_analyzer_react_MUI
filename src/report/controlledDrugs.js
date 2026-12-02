// 管制藥品開立紀錄。
//
// 分類只看官方資料，不以藥名關鍵字或 ATC 推測：
//   健保代碼 →（健保署〈全民健康保險藥品編碼原則〉第 1 碼證別碼、第 2–7 碼證號）→ 許可證
//   → 食藥署許可證資料集的「管制藥品分類級別」。
// 對照表由 tools/report/build-controlled-table.mjs 產生（schema nhitw-controlled-v2）。
// 判讀結果三種：controlled（第 N 級）、not_controlled（查得到許可證且非管制）、unknown（無法判定，報告另列）。
// 未載入對照表時，報告明示「無法辨識」，不得顯示為「無管制藥」。
//
// 資料涵蓋限制：原專案未擷取健保雲端「特定管制用藥」（節點 2.2）專區，
// 這裡只分析一般西藥用藥紀錄（imue0008s02）與慢箋資料中可辨識的品項。

import { dayNumberToISO } from './util.js';

export const LEVEL_LABEL = Object.freeze({ 1: '第一級', 2: '第二級', 3: '第三級', 4: '第四級' });
export const WINDOWS = Object.freeze([30, 90, 180, null]); // null = 全部

const CERT_CODES = new Set(['A', 'B', 'J', 'K', 'N', 'P', 'R', 'S', 'V', 'W', 'Y', 'Z']);

export function validateControlledTable(table) {
  const errors = [];
  if (!table || typeof table !== 'object') return { ok: false, errors: ['對照表不是物件'] };
  if (table.schema !== 'nhitw-controlled-v2' || table.keyType !== 'licence') errors.push('schema 必須為 nhitw-controlled-v2（請用 build-controlled-table.mjs 重新產生）');
  if (!table.source) errors.push('缺少 source（資料來源）');
  if (!table.version) errors.push('缺少 version');
  if (typeof table.known !== 'string') errors.push('缺少 known（全部許可證鍵）');
  if (!table.entries || typeof table.entries !== 'object') errors.push('缺少 entries');
  else {
    for (const [key, e] of Object.entries(table.entries)) {
      if (!/^[A-Z]\d{6}$/.test(key)) { errors.push(`${key}: 鍵格式錯誤`); break; }
      if (!e?.ambiguous && ![1, 2, 3, 4].includes(e?.level)) { errors.push(`${key}: level 必須為 1–4`); break; }
    }
  }
  return { ok: errors.length === 0, errors };
}

// 依健保署編碼原則把健保代碼換算成「證別碼 + 6 位證號」；無法換算回傳 { key:null, reason }
export function nhiCodeToLicenceKey(code) {
  const c = String(code || '').trim().toUpperCase();
  if (!/^[A-Z][0-9A-Z][0-9]{5}[0-9A-Z]{3}$/.test(c)) return { key: null, reason: '健保代碼格式不符 10 碼編碼原則' };
  if (c[0] === 'X') return { key: null, reason: '專案進口（無許可證）' };
  if (!CERT_CODES.has(c[0])) return { key: null, reason: `證別碼 ${c[0]} 不在編碼原則表` };
  // 第 2 碼：無品質條件時為證號第 1 位數字；有品質條件時以 A/B/C/D 取代（證號第 1 位為 0 的情形）
  let first;
  if (/[0-9]/.test(c[1])) first = c[1];
  else if ('ABCD'.includes(c[1])) first = '0';
  else return { key: null, reason: `第 2 碼 ${c[1]} 無法換算證號` };
  return { key: `${c[0]}${first}${c.slice(2, 7)}`, reason: '' };
}

let knownCache = { table: null, set: null };
function knownSet(table) {
  if (knownCache.table !== table) knownCache = { table, set: new Set(table.known.split(',')) };
  return knownCache.set;
}

export function classifyControlled(code, table) {
  const { key, reason } = nhiCodeToLicenceKey(code);
  if (!key) return { status: 'unknown', reason };
  const e = table.entries[key];
  if (e?.ambiguous) return { status: 'unknown', reason: `同號許可證級別不一致或證別無法對應（${e.licences.join('；')}）`, key };
  if (e) return { status: 'controlled', level: e.level, licenceNo: e.licenceNo, key };
  if (knownSet(table).has(key)) return { status: 'not_controlled', key };
  return { status: 'unknown', reason: '對照表中查無此許可證（可能為新證，請更新對照表）', key };
}

// 一筆院所紀錄 + 稍後同藥同量的藥局紀錄 → 視為同一張處方（開立 + 實際調劑），數量只算一次
function pairPrescriptionsWithDispenses(events) {
  const prescribes = events.filter((e) => e.kind !== 'dispense').sort((a, b) => a.date - b.date);
  const dispenses = events.filter((e) => e.kind === 'dispense').sort((a, b) => a.date - b.date);
  const used = new Set();
  const items = [];
  for (const p of prescribes) {
    const d = dispenses.find((x) => !used.has(x.id) && x.drugCode === p.drugCode && x.qty === p.qty
      && x.date >= p.date && x.date - p.date <= 3 && !p.chronic);
    if (d) used.add(d.id);
    items.push({ prescribe: p, dispense: d || null });
  }
  for (const d of dispenses) {
    if (!used.has(d.id)) items.push({ prescribe: null, dispense: d });
  }
  return items;
}

export function analyzeControlled({ events, table, refDay }) {
  if (!table) {
    return { available: false, reason: '未載入官方管制藥品對照表，無法辨識管制藥品', records: [], summary: [], tableInfo: null };
  }
  const v = validateControlledTable(table);
  if (!v.ok) {
    return { available: false, reason: `管制藥品對照表格式錯誤：${v.errors.slice(0, 3).join('；')}`, records: [], summary: [], tableInfo: null };
  }
  const verdicts = new Map();
  for (const e of events || []) {
    if (e.drugCode && !verdicts.has(e.drugCode)) verdicts.set(e.drugCode, classifyControlled(e.drugCode, table));
  }
  const hits = (events || []).filter((e) => e.date !== null && verdicts.get(e.drugCode)?.status === 'controlled');
  const items = pairPrescriptionsWithDispenses(hits);

  // 無法判定的品項另列（以健保代碼為單位）
  const unknownMap = new Map();
  for (const e of events || []) {
    const v = e.drugCode ? verdicts.get(e.drugCode) : { status: 'unknown', reason: '無健保代碼' };
    if (v.status !== 'unknown') continue;
    const k = e.drugCode || `name:${e.name}`;
    if (!unknownMap.has(k)) unknownMap.set(k, { drugCode: e.drugCode, name: e.name, reason: v.reason, count: 0, latestDate: e.dateText });
    const u = unknownMap.get(k);
    u.count += 1;
    if (e.dateText > u.latestDate) u.latestDate = e.dateText;
  }

  const records = items.map((it, i) => {
    const base = it.prescribe || it.dispense;
    const entry = verdicts.get(base.drugCode);
    return {
      id: `ctl-${i}`,
      drugCode: base.drugCode,
      name: base.name,
      ingredient: base.ingredient,
      strength: base.strength,
      form: base.form,
      level: entry.level,
      levelLabel: LEVEL_LABEL[entry.level],
      licenceNo: entry.licenceNo || '',
      prescribeDate: it.prescribe ? it.prescribe.dateText : '',
      prescribeHosp: it.prescribe ? it.prescribe.hospName : '',
      dispenseDate: it.dispense ? it.dispense.dateText : '',
      dispenseHosp: it.dispense ? it.dispense.hospName : '',
      date: base.date,
      dateText: dayNumberToISO(Math.min(...[it.prescribe?.date, it.dispense?.date].filter((x) => x !== undefined && x !== null))),
      qty: base.qty,
      unit: '', // 原始資料（imue0008s02）未提供計量單位
      days: base.days,
      frequency: base.frequency,
      visitType: base.visitType,
      chronic: base.chronic ? `${base.chronic.seq}/${base.chronic.total ?? '?'}` : '',
      sourceIds: [it.prescribe?.id, it.dispense?.id].filter(Boolean),
    };
  }).sort((a, b) => b.date - a.date);

  // 累計：只在同一健保藥品代碼內加總（同代碼 = 同品項同含量同劑型，單位一致）
  const byCode = new Map();
  for (const r of records) {
    if (!byCode.has(r.drugCode)) byCode.set(r.drugCode, []);
    byCode.get(r.drugCode).push(r);
  }
  const summary = [...byCode.entries()].map(([code, rs]) => {
    const windows = {};
    for (const w of WINDOWS) {
      const inWin = rs.filter((r) => w === null || r.date >= refDay - w + 1);
      const qtyKnown = inWin.filter((r) => r.qty !== null);
      windows[w === null ? 'all' : String(w)] = {
        count: inWin.length,
        totalQty: qtyKnown.reduce((s, r) => s + r.qty, 0),
        qtyMissing: inWin.length - qtyKnown.length,
        totalDays: inWin.reduce((s, r) => s + (r.days > 0 ? r.days : 0), 0),
      };
    }
    const latest = rs[0];
    return {
      drugCode: code,
      name: latest.name,
      ingredient: latest.ingredient,
      strength: latest.strength,
      level: latest.level,
      levelLabel: latest.levelLabel,
      latestDate: latest.dateText,
      latestHosp: latest.prescribeHosp || latest.dispenseHosp,
      windows,
      firstDate: rs[rs.length - 1].dateText,
    };
  }).sort((a, b) => a.level - b.level || b.latestDate.localeCompare(a.latestDate));

  return {
    available: true,
    reason: '',
    records,
    summary,
    unknown: [...unknownMap.values()].sort((a, b) => b.latestDate.localeCompare(a.latestDate)),
    tableInfo: { source: table.source, version: table.version, generatedAt: table.generatedAt || '', mappingMethod: table.mappingMethod || '', demo: !!table.demo },
    coverageNote: '僅涵蓋一般西藥用藥紀錄與慢箋資料；未包含健保雲端「特定管制用藥」專區。開立量不等於實際服用量。',
  };
}
