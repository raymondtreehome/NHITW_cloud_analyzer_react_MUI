// 長期用藥分析。
//
// 沿用原專案：
//   - medicationProcessor.parseChronicMedCycles()：慢箋 cycle / 第 N/M 次判讀（sort_code 規則）
//   - medicationProcessor.rocToGregorianDate()：民國日期轉換
// 新增的只有「狀態判讀」與「檢視分組」，所有推導都保留 sourceIds 以便回溯原始紀錄。
//
// 臨床限制：狀態是由處方／調劑紀錄推估的「可能」用藥，不代表病人確實服用。

import { medicationProcessor } from '../utils/medicationProcessor.js';
import {
  toDayNumber, toNumber, dayNumberToISO, normalizeIngredient, normalizeSpace,
  detectRelease, detectForm, formClass, detectStrength, parseMedDaysFormText,
} from './util.js';
import { normalizeIcd } from './fluRiskRules.js';
import { medDaysRecords } from './fetchStatus.js';

export const MED_STATUS = Object.freeze({
  CURRENT: 'likely_current', // 可能持續使用
  EXPIRED: 'supply_expired', // 已超過推估供藥期間
  HISTORY: 'long_term_history', // 長期使用歷史
  UNKNOWN: 'undetermined', // 無法判定
  RECENT_SHORT: 'recent_short_term', // 近期短期用藥（非長期）
  PAST: 'past_short_term', // 過去短期用藥（只出現在完整歷史）
});

export const MED_STATUS_LABEL = Object.freeze({
  likely_current: '可能持續使用',
  supply_expired: '已超過推估供藥期間',
  long_term_history: '長期使用歷史',
  undetermined: '無法判定',
  recent_short_term: '近期短期用藥',
  past_short_term: '過去短期用藥',
});

// 狀態排序（越前面越優先顯示）
const STATUS_RANK = ['likely_current', 'undetermined', 'supply_expired', 'recent_short_term', 'long_term_history', 'past_short_term'];

// 需要時／單次使用：無法由天數推估連續供藥。ASORDER 若有給藥天數仍可推估。
const PRN_FREQ_RE = /PRN|需要時|STAT|ONCE|^ST$/i;

export const DEFAULT_MED_OPTIONS = Object.freeze({
  lookbackDays: 365, // 判斷長期用藥的回看期間
  minGraceDays: 7, // 供藥截止後的寬限（回診前後幾天常見）
  graceRatio: 0.25, // 寬限 = max(minGraceDays, 最近一次給藥天數 × ratio)
  historyGapDays: 180, // 斷藥超過此天數 → 長期使用歷史
  recentShortGapDays: 14, // 非長期藥在此天數內 → 近期短期用藥
  longTermSingleDays: 28, // 單次給藥 ≥ 28 天視為長期處方
  longTermCount: 3, // 回看期間開立 ≥ 3 次
  longTermTotalDays: 56, // 或 ≥ 2 次且累計 ≥ 56 天
});

function splitHosp(hospField) {
  const parts = String(hospField ?? '').split(';');
  return { name: parts[0] || '', visitType: parts[1] || '', hospId: parts[2] || '' };
}

// visitType → 事件型態。藥局 = 實際調劑；其餘 = 院所開立（可能院內調劑或釋出處方）
function eventKindOf(visitType) {
  if (visitType === '藥局') return 'dispense';
  if (visitType === '住診') return 'inpatient';
  return 'prescribe';
}

// 把 medication.rObject 的一筆紀錄轉為標準事件
export function normalizeMedicationRecord(rec, index) {
  const hosp = splitHosp(rec.hosp);
  const name = normalizeSpace(rec.drug_ename);
  const days = toNumber(rec.day);
  const date = toDayNumber(rec.drug_date);
  return {
    id: `med-${rec.r ?? index}`,
    source: 'medication',
    kind: eventKindOf(hosp.visitType),
    date,
    dateText: dayNumberToISO(date),
    drugCode: String(rec.drug_code ?? '').trim(),
    name,
    ingredient: normalizeSpace(rec.drug_ing_name),
    ingredientCode: rec.drug_ing_code || '',
    atc7: rec.drug_atc7_code || '',
    atc5Name: rec.drug_atc5_name || '',
    strength: detectStrength(name),
    form: detectForm(name),
    release: detectRelease(name),
    frequency: normalizeSpace(rec.drug_fre),
    days,
    qty: toNumber(rec.qty),
    hospName: hosp.name,
    hospId: rec.hosp_id || hosp.hospId,
    visitType: hosp.visitType,
    icdCode: normalizeIcd(rec.icd_code) ? String(rec.icd_code).trim() : '',
    icdName: rec.icd_cname || '',
    reportedDrugLeft: toNumber(rec.drug_left),
    chronic: null, // { seq, total, scriptKey }
  };
}

function scriptKeyOf(r) {
  return `${r.orig_func_seq_no}|${r.func_date}`;
}

// 慢箋：沿用原專案 parseChronicMedCycles() 取 pickups，再整理成「處方箋」層級資訊
export function analyzeChronicScripts(rawChronicMed) {
  const pickups = medicationProcessor.parseChronicMedCycles(rawChronicMed) || [];
  const payload = rawChronicMed?.rObject?.[0] || {};
  const allRecords = [
    ...(Array.isArray(payload.chrDataN) ? payload.chrDataN : []),
    ...(Array.isArray(payload.chrDataY) ? payload.chrDataY : []),
  ];

  const scripts = new Map();
  for (const r of allRecords) {
    if (!r?.orig_func_seq_no || !r?.func_date) continue;
    const key = scriptKeyOf(r);
    if (!scripts.has(key)) {
      scripts.set(key, {
        key,
        issueDate: toDayNumber(r.func_date),
        overdue: r.overdue === 'Y',
        prescriberHosp: '',
        drugs: new Map(),
        total: null,
      });
    }
    const s = scripts.get(key);
    if (Number(r.sort_code) === 1 && r.hosp_abbr) s.prescriberHosp = r.hosp_abbr;
    if (r.overdue === 'Y') s.overdue = true;
    if (r.order_code && !s.drugs.has(r.order_code)) {
      s.drugs.set(r.order_code, {
        drugCode: r.order_code,
        name: normalizeSpace(r.drug_ename || ''),
        daysPerFill: toNumber(r.order_drug_day),
        qtyPerFill: toNumber(r.order_qty),
        frequency: normalizeSpace(r.drug_fre || ''),
        pickups: [],
      });
    }
  }

  const pickupEvents = [];
  pickups.forEach((p, i) => {
    const r = p.record;
    const key = scriptKeyOf(r);
    const s = scripts.get(key);
    if (s && p.chronicTotal) s.total = p.chronicTotal;
    const date = toDayNumber(p.gregorianDate);
    const icd = String(r.icd9cm_code ?? '').trim();
    const ev = {
      id: `chr-${i}`,
      source: 'chronicMed',
      kind: p.isOriginal ? 'prescribe' : 'dispense',
      date,
      dateText: dayNumberToISO(date),
      drugCode: String(r.order_code ?? '').trim(),
      name: normalizeSpace(r.drug_ename || ''),
      ingredient: '',
      ingredientCode: '',
      atc7: '',
      atc5Name: '',
      strength: detectStrength(r.drug_ename || ''),
      form: detectForm(r.drug_ename || ''),
      release: detectRelease(r.drug_ename || ''),
      frequency: normalizeSpace(r.drug_fre || ''),
      days: toNumber(r.order_drug_day),
      qty: toNumber(r.order_qty),
      hospName: p.pickupHosp || '',
      hospId: r.hosp_id || '',
      visitType: p.isOriginal ? '慢箋原處方' : '慢箋續領',
      icdCode: normalizeIcd(icd) || /^(?:\d{3}|V\d{2}|E\d{3})(?:\.?\d{1,2})?$/i.test(icd) ? icd : '',
      icdName: r.icd_cname || '',
      reportedDrugLeft: null,
      chronic: { seq: p.chronicSeq, total: p.chronicTotal, scriptKey: key, overdue: r.overdue === 'Y' },
    };
    pickupEvents.push(ev);
    const drug = s?.drugs.get(ev.drugCode);
    if (drug) drug.pickups.push({ seq: p.chronicSeq, date, dateText: ev.dateText, hosp: ev.hospName, eventId: ev.id });
  });

  // 與原專案一致：已逾期且推不出可調劑次數的 cycle 不視為慢箋
  const scriptList = [...scripts.values()].filter((s) => s.total !== null || !s.overdue).map((s) => {
    const drugs = [...s.drugs.values()].map((d) => {
      d.pickups.sort((a, b) => a.seq - b.seq);
      const fills = s.total || null;
      const coverageEnd = (s.issueDate !== null && d.daysPerFill && fills)
        ? s.issueDate + d.daysPerFill * fills - 1 : null;
      return {
        ...d,
        pickedCount: d.pickups.length,
        remainingFills: fills ? Math.max(0, fills - d.pickups.length) : null,
        prescriptionCoverageEnd: coverageEnd,
        prescriptionCoverageEndText: dayNumberToISO(coverageEnd),
      };
    });
    return {
      key: s.key,
      issueDate: s.issueDate,
      issueDateText: dayNumberToISO(s.issueDate),
      prescriberHosp: s.prescriberHosp,
      overdue: s.overdue,
      totalFills: s.total,
      drugs,
    };
  }).sort((a, b) => (b.issueDate ?? 0) - (a.issueDate ?? 0));

  return { scripts: scriptList, pickupEvents };
}

// 慢箋 pickup 與 medication 紀錄去重：同藥碼、同日期 → 視為同一筆，掛上慢箋資訊
function mergeChronicEvents(medEvents, pickupEvents) {
  const index = new Map();
  for (const ev of medEvents) {
    const k = `${ev.drugCode}|${ev.date}`;
    if (!index.has(k)) index.set(k, []);
    index.get(k).push(ev);
  }
  const extra = [];
  for (const p of pickupEvents) {
    const candidates = index.get(`${p.drugCode}|${p.date}`) || [];
    // 原處方對應非藥局紀錄；續領對應藥局紀錄；找不到同型態才退而求其次
    const preferred = candidates.find((c) => !c.chronic && (p.kind === 'dispense' ? c.kind === 'dispense' : c.kind !== 'dispense'))
      || candidates.find((c) => !c.chronic);
    if (preferred) {
      preferred.chronic = p.chronic;
      preferred.mergedFrom = p.id;
    } else {
      extra.push(p);
    }
  }
  return [...medEvents, ...extra];
}

function parseMedDaysEntries(rawMedDays) {
  const out = [];
  const outer = rawMedDays?.rObject;
  if (!Array.isArray(outer)) return out;
  let i = 0;
  for (const block of outer) {
    const records = medDaysRecords(block);
    const list = Array.isArray(records) ? records : [];
    for (const r of list) {
      const text = String(r.ingredient ?? '');
      const cut = text.search(/[，,](?=[^，,]*$)/);
      const ingPart = cut >= 0 ? text.slice(0, cut) : text;
      const formPart = cut >= 0 ? text.slice(cut + 1) : '';
      const { form, release } = parseMedDaysFormText(formPart);
      out.push({
        id: `md-${i++}`,
        ingredientText: normalizeSpace(text),
        ingredientKey: ingredientTokenKey(ingPart),
        form,
        release,
        remainingDays: toNumber(r.pres_med_day) ?? 0,
        endDate: toDayNumber(r.edate),
        endDateText: dayNumberToISO(toDayNumber(r.edate)),
        lastPrescribeDate: toDayNumber(r.funcDate),
        daysPerFill: toNumber(r.order_drug_day),
        groupCode: r.drug_group_code || '',
        atc5Name: r.atc5 || '',
        matchedProducts: [],
      });
    }
  }
  return out;
}

// 鹽類與連接詞不參與成分比對（Amlodipine Besylate ≡ Amlodipine）
const SALT_WORDS = new Set(['AND', 'WITH', 'EQ', 'HCL', 'SODIUM', 'POTASSIUM', 'CALCIUM', 'MAGNESIUM', 'BESYLATE', 'BESILATE',
  'MALEATE', 'HYDROCHLORIDE', 'MESYLATE', 'MESILATE', 'TARTRATE', 'SUCCINATE', 'FUMARATE', 'CITRATE', 'SULFATE', 'SULPHATE',
  'ACETATE', 'HYDROBROMIDE', 'DIHYDRATE', 'MONOHYDRATE', 'TRIHYDRATE', 'HEMIHYDRATE', 'ANHYDROUS', 'BROMIDE', 'CHLORIDE',
  'PHOSPHATE', 'NITRATE', 'LACTATE', 'GLUCONATE', 'MAGNESIUM']);

// 成分比對鍵：只取英文成分字（≥3 字母），去掉含量與單位，排序後串接
function ingredientTokenKey(text) {
  const words = normalizeIngredient(text)
    .replace(/\d+(\.\d+)?\s*(MG|MCG|G|IU|ML|%|U)\b/g, ' ')
    .split(/[^A-Z]+/)
    .filter((w) => w.length >= 3 && !SALT_WORDS.has(w));
  return [...new Set(words)].sort().join('+');
}

function graceFor(lastDays, opt) {
  return Math.max(opt.minGraceDays, Math.round((lastDays || 0) * opt.graceRatio));
}

function analyzeProduct(key, events, refDay, scriptsByDrug, opt) {
  events.sort((a, b) => (b.date ?? -1) - (a.date ?? -1));
  const latest = events[0];
  const withName = events.find((e) => e.name) || latest;
  const withIng = events.find((e) => e.ingredient) || latest;
  const withAtc = events.find((e) => e.atc7) || latest;
  const outpatient = events.filter((e) => e.kind !== 'inpatient');
  const lookStart = refDay - opt.lookbackDays;
  const recent = outpatient.filter((e) => e.date !== null && e.date >= lookStart);
  const reasons = [];
  const notes = [];

  const supplyEvents = outpatient.filter((e) => e.date !== null && e.days && e.days > 0 && !PRN_FREQ_RE.test(e.frequency));
  const supplyEnd = supplyEvents.reduce((m, e) => Math.max(m, e.date + e.days - 1), -Infinity);
  const supplyEndDay = Number.isFinite(supplyEnd) ? supplyEnd : null;
  const latestSupply = supplyEvents[0] || null;

  const chronicLinked = events.some((e) => e.chronic);
  const scripts = scriptsByDrug.get(key) || [];
  const activeScripts = scripts.filter((s) => !s.script.overdue && s.drug.prescriptionCoverageEnd !== null
    && s.drug.prescriptionCoverageEnd >= refDay);

  const totalDays = recent.reduce((s, e) => s + (e.days && e.days > 0 ? e.days : 0), 0);
  const maxDays = recent.reduce((m, e) => Math.max(m, e.days || 0), 0);
  const visitDays = new Set(recent.map((e) => e.date)).size;

  let longTerm = false;
  if (chronicLinked || scripts.length) { longTerm = true; reasons.push('慢性病連續處方箋'); }
  if (visitDays >= opt.longTermCount) { longTerm = true; reasons.push(`近 ${opt.lookbackDays} 天內 ${visitDays} 個日期開立／調劑`); }
  if (visitDays >= 2 && totalDays >= opt.longTermTotalDays) { longTerm = true; reasons.push(`近 ${opt.lookbackDays} 天累計 ${totalDays} 天`); }
  if (maxDays >= opt.longTermSingleDays) { longTerm = true; reasons.push(`單次給藥 ${maxDays} 天`); }
  // 回看期間以外有長期處方 → 歷史長期用藥
  if (!longTerm) {
    const olderLong = outpatient.some((e) => (e.days || 0) >= opt.longTermSingleDays) || new Set(outpatient.map((e) => e.date)).size >= opt.longTermCount;
    if (olderLong) { longTerm = true; reasons.push('回看期間以前曾長期開立'); }
  }

  let status;
  let gapDays = null;
  const prnOnly = outpatient.length > 0 && outpatient.every((e) => PRN_FREQ_RE.test(e.frequency));
  const daysMissing = latest && latest.kind !== 'inpatient' && !(latest.days > 0);

  const grace = graceFor(latestSupply?.days, opt);
  const coveredBySupply = supplyEndDay !== null && supplyEndDay >= refDay;
  const coveredByGrace = supplyEndDay !== null && !coveredBySupply && supplyEndDay + grace >= refDay;
  const coveredByScript = activeScripts.length > 0;
  if (supplyEndDay !== null) gapDays = refDay - supplyEndDay;

  const repeated = longTerm || visitDays >= 2;
  const latestOutDate = outpatient.find((e) => e.date !== null)?.date ?? null;
  const sinceLatest = latestOutDate !== null ? refDay - latestOutDate : null;
  if (outpatient.length === 0) {
    status = MED_STATUS.PAST;
    notes.push('僅有住院用藥紀錄');
  } else if ((prnOnly || (daysMissing && supplyEndDay === null)) && !repeated) {
    // 單次的需要時／急診用藥：不列入長期用藥，依日期歸類
    status = sinceLatest !== null && sinceLatest <= opt.recentShortGapDays ? MED_STATUS.RECENT_SHORT : MED_STATUS.PAST;
    notes.push(prnOnly ? `頻次 ${latest.frequency || '未記錄'}` : '缺少給藥天數');
  } else if (prnOnly) {
    status = MED_STATUS.UNKNOWN;
    notes.push(`重複開立但頻次為 ${latest.frequency || '未記錄'}，無法推估供藥期間`);
  } else if (daysMissing && supplyEndDay === null) {
    status = MED_STATUS.UNKNOWN;
    notes.push('缺少給藥天數');
  } else if (longTerm && (coveredBySupply || coveredByGrace || coveredByScript)) {
    status = MED_STATUS.CURRENT;
    if (coveredBySupply) notes.push(`推估供藥至 ${dayNumberToISO(supplyEndDay)}`);
    else if (coveredByGrace) notes.push(`供藥已於 ${dayNumberToISO(supplyEndDay)} 截止，仍在 ${grace} 天寬限內`);
    if (coveredByScript) notes.push('慢箋仍在效期內且尚有可調劑次數');
  } else if (longTerm && gapDays !== null && gapDays <= opt.historyGapDays) {
    status = MED_STATUS.EXPIRED;
    notes.push(`推估供藥於 ${dayNumberToISO(supplyEndDay)} 截止，已超過 ${gapDays} 天`);
  } else if (longTerm) {
    status = MED_STATUS.HISTORY;
    if (gapDays !== null) notes.push(`最後推估供藥截止 ${dayNumberToISO(supplyEndDay)}（${gapDays} 天前）`);
  } else if (gapDays !== null && gapDays <= opt.recentShortGapDays) {
    status = MED_STATUS.RECENT_SHORT;
  } else {
    status = MED_STATUS.PAST;
  }
  if (daysMissing && status !== MED_STATUS.UNKNOWN) notes.push('最近一筆紀錄缺少給藥天數');
  if (latest?.reportedDrugLeft > 0) notes.push(`最近就醫時院所申報餘藥 ${latest.reportedDrugLeft} 天`);

  const lastPrescribe = events.find((e) => e.kind === 'prescribe' || e.kind === 'inpatient') || null;
  const lastDispense = events.find((e) => e.kind === 'dispense') || null;

  return {
    key,
    drugCode: latest.drugCode,
    name: withName.name,
    ingredient: withIng.ingredient,
    ingredientCode: withIng.ingredientCode,
    atc7: withAtc.atc7,
    atc5Name: withAtc.atc5Name,
    strength: withName.strength,
    form: withName.form,
    formClass: formClass(withName.form),
    release: withName.release,
    status,
    statusLabel: MED_STATUS_LABEL[status],
    longTerm,
    reasons,
    notes,
    latest: {
      date: latest.dateText,
      hosp: latest.hospName,
      visitType: latest.visitType,
      frequency: latest.frequency,
      days: latest.days,
      qty: latest.qty,
      kind: latest.kind,
    },
    lastPrescribeDate: lastPrescribe?.dateText || '',
    lastPrescribeHosp: lastPrescribe?.hospName || '',
    lastPrescribeHospId: lastPrescribe?.hospId || '',
    lastDispenseDate: lastDispense?.dateText || '',
    lastDispenseHosp: lastDispense?.hospName || '',
    lastDispenseHospId: lastDispense?.hospId || '',
    supplyEnd: supplyEndDay,
    supplyEndText: dayNumberToISO(supplyEndDay),
    gapDays,
    chronic: scripts.map((s) => ({
      scriptKey: s.script.key,
      issueDate: s.script.issueDateText,
      prescriberHosp: s.script.prescriberHosp,
      overdue: s.script.overdue,
      totalFills: s.script.totalFills,
      pickedCount: s.drug.pickedCount,
      remainingFills: s.drug.remainingFills,
      prescriptionCoverageEnd: s.drug.prescriptionCoverageEndText,
      pickups: s.drug.pickups.map((p) => ({ seq: p.seq, date: p.dateText, hosp: p.hosp })),
    })),
    medDays: [],
    eventCount: events.length,
    sourceIds: events.map((e) => e.id),
  };
}

// 主函式
export function analyzeMedications({ medication, chronicMed, medDays, refDay, options = {} }) {
  const opt = { ...DEFAULT_MED_OPTIONS, ...options };
  const medRecords = Array.isArray(medication) ? medication : [];
  const medEvents = medRecords.map((r, i) => normalizeMedicationRecord(r, i));

  const { scripts, pickupEvents } = chronicMed ? analyzeChronicScripts(chronicMed) : { scripts: [], pickupEvents: [] };
  const events = mergeChronicEvents(medEvents, pickupEvents);

  // 合成的慢箋事件回填藥名／成分／ATC（以同藥碼最新的 medication 紀錄為準）
  const infoByCode = new Map();
  for (const e of medEvents) {
    if (!e.drugCode) continue;
    const cur = infoByCode.get(e.drugCode);
    if (!cur || (e.date ?? 0) > (cur.date ?? 0)) infoByCode.set(e.drugCode, e);
  }
  for (const e of events) {
    if (e.source !== 'chronicMed') continue;
    const info = infoByCode.get(e.drugCode);
    if (info) {
      e.name = e.name || info.name;
      e.ingredient = info.ingredient;
      e.ingredientCode = info.ingredientCode;
      e.atc7 = info.atc7;
      e.atc5Name = info.atc5Name;
      e.strength = e.strength || info.strength;
      e.form = e.form !== 'unknown' ? e.form : info.form;
      e.release = e.release !== 'standard' ? e.release : info.release;
    }
    if (!e.name) e.name = e.drugCode;
  }

  // 依商品（健保藥品代碼）分組
  const byProduct = new Map();
  for (const e of events) {
    const key = e.drugCode || `name:${e.name}`;
    if (!byProduct.has(key)) byProduct.set(key, []);
    byProduct.get(key).push(e);
  }
  const scriptsByDrug = new Map();
  for (const s of scripts) {
    for (const d of s.drugs) {
      if (!scriptsByDrug.has(d.drugCode)) scriptsByDrug.set(d.drugCode, []);
      scriptsByDrug.get(d.drugCode).push({ script: s, drug: d });
    }
  }
  const products = [...byProduct.entries()].map(([key, evs]) => analyzeProduct(key, evs, refDay, scriptsByDrug, opt));

  // 健保署餘藥：以「成分 + 劑型大類 + 釋放型態」對應，不跨劑型
  const medDaysEntries = parseMedDaysEntries(medDays);
  for (const md of medDaysEntries) {
    if (!md.ingredientKey) continue;
    for (const p of products) {
      if (ingredientTokenKey(p.ingredient || p.name) !== md.ingredientKey) continue;
      if (p.formClass !== md.form) continue;
      if (p.release !== md.release) continue;
      md.matchedProducts.push(p.key);
      p.medDays.push({
        remainingDays: md.remainingDays,
        endDate: md.endDateText,
        groupCode: md.groupCode,
        ingredientText: md.ingredientText,
        sourceId: md.id,
      });
      // 餘藥 > 0 且藥物為長期型態 → 提升為可能持續使用
      if (md.remainingDays > 0 && p.longTerm && (p.status === MED_STATUS.EXPIRED || p.status === MED_STATUS.HISTORY)) {
        p.status = MED_STATUS.CURRENT;
        p.statusLabel = MED_STATUS_LABEL[p.status];
        p.notes.push(`健保署餘藥資料：剩 ${md.remainingDays} 天（至 ${md.endDateText}）`);
      }
    }
  }

  products.sort((a, b) => {
    const r = STATUS_RANK.indexOf(a.status) - STATUS_RANK.indexOf(b.status);
    if (r) return r;
    return (a.atc7 || 'ZZZ').localeCompare(b.atc7 || 'ZZZ') || a.name.localeCompare(b.name);
  });

  // 依成分合併檢視：同成分為一組，組內依「劑型大類／釋放型態／含量」再分，不跨配方合併天數
  const groups = new Map();
  for (const p of products) {
    const gk = ingredientTokenKey(p.ingredient) || `name:${p.name}`;
    if (!groups.has(gk)) groups.set(gk, { key: gk, ingredient: p.ingredient || p.name, atc7: p.atc7, atc5Name: p.atc5Name, formulations: new Map() });
    const g = groups.get(gk);
    const fk = `${p.formClass}|${p.release}|${p.strength || '?'}`;
    if (!g.formulations.has(fk)) {
      g.formulations.set(fk, { key: fk, formClass: p.formClass, release: p.release, strength: p.strength, products: [] });
    }
    g.formulations.get(fk).products.push(p.key);
  }
  const productByKey = new Map(products.map((p) => [p.key, p]));
  const ingredientGroups = [...groups.values()].map((g) => {
    const formulations = [...g.formulations.values()].map((f) => {
      const ps = f.products.map((k) => productByKey.get(k));
      const best = ps.slice().sort((a, b) => STATUS_RANK.indexOf(a.status) - STATUS_RANK.indexOf(b.status))[0];
      const supplyEnd = ps.reduce((m, p) => (p.supplyEnd !== null && p.supplyEnd > m ? p.supplyEnd : m), -Infinity);
      return { ...f, status: best.status, statusLabel: best.statusLabel, supplyEndText: Number.isFinite(supplyEnd) ? dayNumberToISO(supplyEnd) : '' };
    });
    const best = formulations.slice().sort((a, b) => STATUS_RANK.indexOf(a.status) - STATUS_RANK.indexOf(b.status))[0];
    return { ...g, formulations, status: best.status, statusLabel: best.statusLabel };
  }).sort((a, b) => STATUS_RANK.indexOf(a.status) - STATUS_RANK.indexOf(b.status) || a.ingredient.localeCompare(b.ingredient));

  const counts = {};
  for (const s of Object.values(MED_STATUS)) counts[s] = 0;
  for (const p of products) counts[p.status] += 1;

  events.sort((a, b) => (b.date ?? -1) - (a.date ?? -1));

  return {
    products,
    ingredientGroups,
    chronicScripts: scripts,
    medDays: medDaysEntries,
    unmatchedMedDays: medDaysEntries.filter((m) => m.matchedProducts.length === 0),
    events,
    counts,
    options: opt,
  };
}
