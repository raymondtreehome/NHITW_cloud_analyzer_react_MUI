// Child-Pugh 肝功能分級，作為劑量調整的參考起點，須臨床確認。
// Pugh RN, Br J Surg 1973；常用版本以 INR 取代 PT 秒數。
//
// 五項：總膽紅素、白蛋白、INR（雲端檢驗）＋腹水＋肝腦病變。
// - 肝腦病變：自動估算以「無」計 1 分。手算由醫師按實際分級選填。
// - 腹水：雲端沒有分級。有腹水診斷碼時推定「輕度」並標「依診斷碼」，否則假設「無」；醫師可在頁面改選。
// - 是否計算不以肝硬化診斷碼為前提（診斷碼不可全信）；只要檢驗齊就估算，診斷碼只當參考並標出。
//
// computeChildPugh 會以 toString() 嵌入報告頁面，函式內不可引用外部變數。

import { normalizeIcd } from './fluRiskRules.js';
import { dayNumberToISO, labResultText, labSelection, latestLabCandidates, selectLabBand, normalizeLabName, redactFreeText, strictLabDay } from './util.js';

export function computeChildPugh(input) {
  var errors = [];
  function band(v, lo, hi, higherIsWorse, label, min, max) {
    if (typeof v !== 'number' || isNaN(v)) { errors.push(label + '未填'); return null; }
    if (v < min || v > max) { errors.push(label + ' ' + v + ' 不合理（應在 ' + min + '–' + max + '）'); return null; }
    if (higherIsWorse) return v < lo ? 1 : (v <= hi ? 2 : 3);
    return v > hi ? 1 : (v >= lo ? 2 : 3);
  }
  var biliary = !!input.biliary;
  var encephalopathy = input.encephalopathy === undefined ? 'none' : input.encephalopathy;
  var encephalopathyPoints = { none: 1, grade12: 2, grade34: 3 };
  var pts = {
    bilirubin: biliary ? band(input.bilirubin, 4, 10, true, '總膽紅素', 0.01, 100) : band(input.bilirubin, 2, 3, true, '總膽紅素', 0.01, 100),
    albumin: band(input.albumin, 2.8, 3.5, false, '白蛋白', 0.5, 7),
    inr: band(input.inr, 1.7, 2.3, true, 'INR', 0.5, 15),
    ascites: { none: 1, mild: 2, moderate: 3 }[input.ascites] || null,
    encephalopathy: Object.hasOwn(encephalopathyPoints, encephalopathy) ? encephalopathyPoints[encephalopathy] : null,
  };
  if (!pts.ascites) errors.push('腹水未選');
  if (!pts.encephalopathy) errors.push('肝腦病變分級未選或無效');
  if (errors.length) return { ok: false, errors: errors, points: pts };
  var score = pts.bilirubin + pts.albumin + pts.inr + pts.ascites + pts.encephalopathy;
  return { ok: true, score: score, cls: score <= 6 ? 'A' : (score <= 9 ? 'B' : 'C'), points: pts, errors: [] };
}

function classOf(score) {
  return score <= 6 ? 'A' : score <= 9 ? 'B' : 'C';
}

// 肝硬化或其併發症：酒精性肝硬化／肝衰竭、毒性肝病伴肝硬化、慢性肝衰竭、膽汁性與其他肝硬化、門脈高壓、肝腎症候群、食道靜脈曲張
const CIRRHOSIS = ['K703', 'K704', 'K717', 'K721', 'K743', 'K744', 'K745', 'K746', 'K766', 'K767', 'I85'];
// 膽紅素切點改 4／10 只限 PBC（K74.3）與 PSC（K83.01，ICD-10-CM 2023）；
// K74.4／K74.5（繼發性／未特定膽汁性肝硬化）與 K83.0（2014 版，含 PSC 與其他膽管炎）只提示，不自動切換。
const BILIARY = ['K743', 'K8301'];
const BILIARY_HINT = ['K744', 'K745'];
const BILIARY_HINT_EXACT = ['K830'];
const CHRONIC_LIVER = ['B18', 'K70', 'K71', 'K73', 'K74', 'K75', 'K76'];
const ASCITES_DX = ['R18', 'K7011', 'K7031'];
const ASCITES_ATC = /^C03DA01/; // spironolactone（也常用於心衰竭、高血壓）

function hits(diagnoses, prefixes, exact = []) {
  return (diagnoses?.list || [])
    .filter((d) => { const c = normalizeIcd(d.code); return prefixes.some((p) => c.startsWith(p)) || exact.includes(c); })
    .map((d) => ({ code: d.displayCode, name: d.name, lastDate: d.lastDate, visitCount: d.visitCount }));
}

// 檢驗值：'<2'、'≧3.5' 這類不等式保留運算子
function parseValue(v) {
  const m = String(v ?? '').trim().replace(/\s+/g, '').match(/^(<=|>=|<|>|≦|≧|≤|≥)?(\d+(?:\.\d+)?)$/);
  if (!m) return null;
  const op = { '<=': '<=', '≦': '<=', '≤': '<=', '>=': '>=', '≧': '>=', '≥': '>=', '<': '<', '>': '>' }[m[1]] || '=';
  return { op, value: Number(m[2]) };
}

// 合理範圍（與 computeChildPugh 相同；超出即不計分）
export const PLAUSIBLE = Object.freeze({ bilirubin: [0.01, 100], albumin: [0.5, 7], inr: [0.5, 15] });

// 單位：只認明確的相容單位（未標單位不假設，請醫師確認後手填）
const UNIT = {
  bilirubin(unit) {
    if (/^mg\/dl$/.test(unit)) return 1;
    if (/^(µ|μ|u)mol\/l$/.test(unit)) return 1 / 17.1;
    return null;
  },
  albumin(unit) {
    if (/^g\/dl$/.test(unit)) return 1;
    if (/^g\/l$/.test(unit)) return 0.1;
    return null;
  },
  inr(unit) {
    return /^(|-|inr|ratio)$/.test(unit) ? 1 : null;
  },
};

// 分帶：[下界, 下界含等號, 上界, 上界含等號, 分數]（與 computeChildPugh 相同切點）
const BANDS = {
  bilirubin: [[-Infinity, false, 2, false, 1], [2, true, 3, true, 2], [3, false, Infinity, false, 3]],
  bilirubinBiliary: [[-Infinity, false, 4, false, 1], [4, true, 10, true, 2], [10, false, Infinity, false, 3]],
  albumin: [[3.5, false, Infinity, false, 1], [2.8, true, 3.5, true, 2], [-Infinity, false, 2.8, false, 3]],
  inr: [[-Infinity, false, 1.7, false, 1], [1.7, true, 2.3, true, 2], [2.3, false, Infinity, false, 3]],
};

// 以「原單位」比較：把切點與合理範圍換到原單位（十進位取 12 位有效數字，避免 3×17.1 = 51.300000000000004）
const toOrig = (x, factor) => (Number.isFinite(x) ? Number((x / factor).toPrecision(12)) : x);

// 值所代表的區間（原單位，與合理範圍取交集）；空區間回 null
function valueInterval(kind, p, factor) {
  const [min, max] = PLAUSIBLE[kind].map((x) => toOrig(x, factor));
  const iv = {
    '=': [p.origValue, true, p.origValue, true], '<': [min, true, p.origValue, false], '<=': [min, true, p.origValue, true],
    '>': [p.origValue, false, max, true], '>=': [p.origValue, true, max, true],
  }[p.op];
  let [lo, loIn, hi, hiIn] = iv;
  if (lo < min) { lo = min; loIn = true; }
  if (hi > max) { hi = max; hiIn = true; }
  if (lo > hi || (lo === hi && !(loIn && hiIn))) return null;
  return [lo, loIn, hi, hiIn];
}

function possiblePoints(kind, p, biliary) {
  if (!p || p.value === null || !p.factor) return [];
  const iv = valueInterval(kind, p, p.factor);
  if (!iv) return [];
  const [lo, loIn, hi, hiIn] = iv;
  const bands = BANDS[kind === 'bilirubin' && biliary ? 'bilirubinBiliary' : kind];
  return bands.flatMap(([bl0, blIn, bh0, bhIn, pts]) => {
    const bl = toOrig(bl0, p.factor);
    const bh = toOrig(bh0, p.factor);
    const overlapsLow = hi > bl || (hi === bl && hiIn && blIn);
    const overlapsHigh = lo < bh || (lo === bh && loIn && bhIn);
    return overlapsLow && overlapsHigh ? [pts] : [];
  });
}

// 區間完全落在某一分帶才給分（例 '<2' → 1 分；'<3'、'≤2' 跨分帶 → null）。
function pointsFor(kind, p, biliary) {
  const bands = possiblePoints(kind, p, biliary);
  return bands.length === 1 ? bands[0] : null;
}

// 項目辨識（正向）：總膽紅素 09029C 名稱為總量或未註明種類；排除直接、間接及結合型子項。
// 名稱同時有總量與直接記號（例 'Total bilirubin (Direct + Indirect)'、'Direct bilirubin (total panel)'）→ 有疑義，不計分。
// 白蛋白 09038C 排除尿液與比值；INR 為 08026C 名稱含 INR 的子項。單位不相容的列不算這一項。
const TOTAL_BIL = /\b(?:t|total|tbil(?:i|irubin)?)\b|總/;
const FRACTION_BIL = /\b(?:d|i|[di]bil(?:i|irubin)?|direct|indirect|(?:un)?conjugated)\b|直接|間接|結合/;
function bilKind(name) {
  const normalized = normalizeLabName(name);
  if (!FRACTION_BIL.test(normalized)) return 'total';
  return TOTAL_BIL.test(normalized) ? 'ambiguous' : 'fraction';
}
const IS = {
  bilirubin: (r) => r.orderCode === '09029C' && bilKind(r.itemName || '') !== 'fraction',
  albumin: (r) => r.orderCode === '09038C' && !/\/|ratio|urine|尿|micro/i.test(r.itemName || ''),
  inr: (r) => r.orderCode === '08026C' && /INR/i.test(r.itemName || ''),
};
const normUnit = (u) => String(u || '').toLowerCase().replace(/\s+/g, '').replace(/^空白空白$/, '');

// 最新日保留最晚已知時間與缺時間的候選，取較不利值。有疑義時請醫師手填。
const round6 = (x) => Number(x.toFixed(6));
function evalRow(kind, x, refDay) {
  const { r, day, factor } = x;
  const base = {
    raw: labResultText(r.value), unit: redactFreeText(r.unit || ''),
    itemName: redactFreeText(r.itemName || ''), date: redactFreeText(dayNumberToISO(day) || r.date),
    hosp: redactFreeText(r.hosp), time: r.time, ageDays: day !== null && refDay !== undefined ? refDay - day : null,
  };
  const fail = (issue, op = null) => ({ ...base, value: null, op, factor: null, issue });
  const unreadable = (issue, op) => ({ ...fail(issue, op), unreadable: true });
  if (day === null) return fail('檢驗日期無法判讀');
  if (refDay !== undefined && day > refDay) return fail('檢驗日期晚於擷取日');
  if (r.multiple) return fail(`最新一筆為多個數值合併（${base.raw}）`);
  if (kind === 'bilirubin' && bilKind(r.itemName) === 'ambiguous') return fail(`項目名稱「${base.itemName}」同時含總量與分型記號，有疑義，無法確定是總膽紅素`);
  if (factor === null) return fail(`單位「${base.unit || '未標'}」無法確定`);
  const pv = parseValue(r.value);
  if (!pv) return unreadable('數值無法判讀');
  const [min, max] = PLAUSIBLE[kind];
  if (pv.op === '=') {
    // 確切值：換算後取 6 位小數，自動計分與頁面預填用同一個數字
    const value = factor === 1 ? pv.value : round6(pv.value * factor);
    if (value < min || value > max) return unreadable(`數值 ${base.raw} 不合理`, pv.op);
    return { ...base, value, origValue: value, op: '=', factor: 1, issue: null, prefill: factor === 1 ? String(pv.value) : String(value) };
  }
  // 不等式：在原單位比較切點；不預填
  const bounded = { ...base, value: pv.value * factor, origValue: pv.value, op: pv.op, factor, issue: null, prefill: '' };
  return valueInterval(kind, bounded, factor) ? bounded : unreadable(`數值 ${base.raw} 不合理`, pv.op);
}

function latestLab(lab, kind, refDay, biliary) {
  const rows = (lab?.rows || [])
    .filter((r) => IS[kind](r))
    .map((r) => {
      const unit = normUnit(r.unit);
      return { r, day: strictLabDay(r.date), time: r.time, factor: UNIT[kind](unit), ptSeconds: kind === 'inr' && /^(?:s|secs?|seconds?|秒|秒鐘)\.?$/.test(unit) };
    });
  if (!rows.length) return null;
  // 日期不明的候選無法與已知日期排序，交由醫師確認；已知為未來的列不參與比較。
  const invalid = rows.find((x) => x.day === null);
  if (invalid) return evalRow(kind, invalid, refDay);
  const eligible = rows.filter((x) => refDay === undefined || x.day <= refDay);
  if (!eligible.length) return evalRow(kind, rows[0], refDay);
  const top = Math.max(...eligible.map((x) => x.day));
  const sameDay = eligible.filter((x) => x.day === top);
  // PT 秒數有明確的項目歸屬。其餘列含缺單位時，仍須評估同日歧義。
  const candidates = sameDay.filter((x) => !x.ptSeconds);
  const pool = candidates.length ? candidates : sameDay;
  const recent = latestLabCandidates(pool);
  const multi = recent.find((x) => x.r.multiple);
  if (multi) return evalRow(kind, multi, refDay);
  const evals = recent.map((x) => evalRow(kind, x, refDay)).sort((a, b) =>
    a.raw.localeCompare(b.raw) || a.unit.localeCompare(b.unit) || a.itemName.localeCompare(b.itemName) || (a.hosp || '').localeCompare(b.hosp || ''));
  const chosen = selectLabBand(evals.filter((e) => !e.issue), kind === 'albumin' ? -1 : 1, (point) => possiblePoints(kind, point, biliary));
  // 缺時間且沒有可用數值的列只在已有最高分帶時不影響計分。
  const worstConfirmed = pointsFor(kind, chosen, biliary) === 3;
  const bad = evals.find((e) => e.issue && !(worstConfirmed && e.time == null && e.unreadable));
  if (bad) return evals.length === 1 ? bad : { ...bad, issue: `同一天有 ${evals.length} 筆結果，其中一筆${bad.issue}` };
  return { ...chosen, labSelection: labSelection(chosen, pool.length - 1) };
}

export function childPughInputs({ lab, med, diagnoses, refDay }) {
  const cur = (re) => (med?.products || []).filter((p) => (p.status === 'likely_current' || p.status === 'recent_short_term') && re.test(p.atc7 || ''));
  const ascitesDx = hits(diagnoses, ASCITES_DX);
  const biliaryDx = hits(diagnoses, BILIARY);
  const biliary = biliaryDx.length > 0;
  const bilirubinOption = (useBiliary) => {
    const result = latestLab(lab, 'bilirubin', refDay, useBiliary);
    return { result, pending: result !== null && pointsFor('bilirubin', result, useBiliary) === null };
  };
  const bilirubinOptions = { standard: bilirubinOption(false), biliary: bilirubinOption(true) };
  return {
    bilirubin: bilirubinOptions[biliary ? 'biliary' : 'standard'].result,
    bilirubinOptions,
    albumin: latestLab(lab, 'albumin', refDay),
    inr: latestLab(lab, 'inr', refDay),
    cirrhosisDx: hits(diagnoses, CIRRHOSIS),
    chronicLiverDx: hits(diagnoses, CHRONIC_LIVER),
    biliary: { value: biliary, basis: biliary ? 'dx' : 'default', dx: biliaryDx, hintDx: hits(diagnoses, BILIARY_HINT, BILIARY_HINT_EXACT) },
    ascites: {
      estimate: ascitesDx.length ? 'mild' : 'none',
      basis: ascitesDx.length ? 'dx' : 'assumed',
      dx: ascitesDx,
      meds: cur(ASCITES_ATC).map((p) => redactFreeText(p.name)),
    },
  };
}

const ASCITES_PTS = { none: 1, mild: 2, moderate: 3 };

// 機器可讀摘要：估計分級（含哪些項目依診斷碼推定）＋腹水 1–3 分的範圍（膽紅素切點與估計值相同）
export function assessChildPugh({ lab, med, diagnoses, refDay }) {
  const inp = childPughInputs({ lab, med, diagnoses, refDay });
  const labPoints = {};
  for (const k of ['bilirubin', 'albumin', 'inr']) labPoints[k] = pointsFor(k, inp[k], inp.biliary.value);
  const labsComplete = labPoints.bilirubin !== null && labPoints.albumin !== null && labPoints.inr !== null;
  let scoreRange = null;
  let classRange = null;
  let estimatedScore = null;
  if (labsComplete) {
    const base = labPoints.bilirubin + labPoints.albumin + labPoints.inr + 1; // 自動估算以無肝腦病變計
    scoreRange = [base + 1, base + 3];
    classRange = [classOf(scoreRange[0]), classOf(scoreRange[1])];
    estimatedScore = base + ASCITES_PTS[inp.ascites.estimate];
  }
  const dxDependent = [];
  if (inp.ascites.basis === 'dx') dxDependent.push('ascites');
  if (inp.biliary.basis === 'dx') dxDependent.push('biliary');
  const stale = ['bilirubin', 'albumin', 'inr'].filter((k) => inp[k] && inp[k].ageDays !== null && inp[k].ageDays > 90);
  const labIssues = ['bilirubin', 'albumin', 'inr']
    .filter((k) => inp[k] && labPoints[k] === null)
    .map((k) => ({ item: k, issue: inp[k].issue || `「${inp[k].raw}」無法確定落在哪個分帶` }));
  const assumptions = [
    '自動估算的肝腦病變以「無」計（1 分）。',
    inp.ascites.basis === 'dx' ? '腹水依診斷碼推定輕度（2 分）。' : '腹水假設無（1 分）。',
    '腹水與肝腦病變的假設可能低估分級。缺項時分級僅供參考。',
  ];
  return {
    ...inp,
    labUnavailable: lab === null,
    labPoints,
    encephalopathyPoints: 1,
    assumptions,
    labsComplete,
    estimatedScore,
    estimatedClass: estimatedScore === null ? null : classOf(estimatedScore),
    dxDependent,
    scoreRange,
    classRange,
    staleLabs: stale,
    labIssues,
  };
}
