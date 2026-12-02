// 心血管與腎臟風險：KDIGO CKD 分期及 ASCVD 臨床狀態。
// 全部由雲端的診斷碼、檢驗、用藥推導，並附上依據（代碼、日期、檢驗值）讓醫師核對。
// 診斷碼可能是「排除診斷」或轉診時的暫定碼；結果是提示，不是確定診斷。

import { dayNumberToISO, parseLabValue, compareLabThreshold, labValueText, labResultText, normalizeLabName, strictLabDay, redactFreeText, ageFromRocBirthday, latestCollectionTime, latestLabCandidates, selectLabBand, selectLabPoint, labSelection, labSelectionText } from './util.js';
import { normalizeIcd } from './fluRiskRules.js';
import { selectThresholdResult, latestThresholdDay, lipidMgDl } from './labAnalysis.js';
import { derivedUrineRatios, reportedUrineRatio, toMgPerG } from './urineRatios.js';

// ---------- 診斷碼比對工具 ----------
// 規則寫法：'I20-I25'（三碼範圍）、'I702'（前綴，不含小數點）、'Z8673'
function compileRules(specs) {
  return specs.map((spec) => {
    const m = spec.match(/^([A-Z])(\d{2})-\1(\d{2})$/);
    if (m) return { spec, letter: m[1], from: Number(m[2]), to: Number(m[3]) };
    return { spec, prefix: spec.replace('.', '') };
  });
}
function matches(code, rules) {
  const c = normalizeIcd(code);
  if (!/^[A-Z]\d{2}/.test(c)) return null;
  for (const r of rules) {
    if (r.prefix ? c.startsWith(r.prefix) : (c[0] === r.letter && Number(c.slice(1, 3)) >= r.from && Number(c.slice(1, 3)) <= r.to)) return r.spec;
  }
  return null;
}
// diagnoses：analyzeDiagnoses().list；回傳符合的診斷（代碼、名稱、最近日期、次數）
function findDx(diagnoses, rules) {
  const compiled = compileRules(rules);
  return (diagnoses?.list || [])
    .map((d) => ({ d, rule: matches(d.code, compiled) }))
    .filter((x) => x.rule)
    .map(({ d, rule }) => ({ code: d.displayCode, name: d.name, lastDate: d.lastDate, visitCount: d.visitCount, rule }));
}

// ---------- ASCVD 臨床狀態 ----------
// 已有臨床 ASCVD（冠心病、缺血性中風／TIA、周邊動脈疾病、血管再通）→ 次級預防，風險計算器不適用。
export const ASCVD_RULES = Object.freeze({
  coronary: { label: '冠狀動脈疾病（心絞痛、心肌梗塞、慢性缺血性心臟病）', rules: ['I20-I25'] },
  cerebro: { label: '缺血性中風／暫時性腦缺血（含後遺症、病史）', rules: ['I63', 'G45', 'I693', 'Z8673'] },
  peripheral: { label: '周邊動脈疾病（下肢動脈粥樣硬化、周邊血管疾病）', rules: ['I702', 'I739'] },
  revasc: { label: '冠狀動脈繞道或支架病史', rules: ['Z951', 'Z955'] },
});
export const HIGH_RISK_RULES = Object.freeze({
  diabetes: { label: '糖尿病', rules: ['E08-E13'] },
  fh: { label: '家族性高膽固醇血症', rules: ['E7801'] },
});

export function assessAscvdStatus({ diagnoses, lab, ckd, refDay }) {
  const established = [];
  for (const [key, def] of Object.entries(ASCVD_RULES)) {
    const hits = findDx(diagnoses, def.rules);
    if (hits.length) established.push({ key, label: def.label, evidence: hits });
  }
  const other = [];
  for (const [key, def] of Object.entries(HIGH_RISK_RULES)) {
    const hits = findDx(diagnoses, def.rules);
    if (hits.length) other.push({ key, label: def.label, evidence: hits, basis: 'dx' });
  }
  const ckdDx = findDx(diagnoses, ['N18']);
  const g3Plus = ['G3a', 'G3b', 'G4', 'G5'].includes(ckd?.gStage);
  if (ckd?.egfrStatus === 'pending') {
    const date = ckd.egfrDate;
    other.push({ key: 'renalPending', label: `腎功能待確認（${date || '檢驗日期無法確認'}）`, evidence: [], basis: 'lab', status: 'pending', date });
  }
  if (ckd?.egfrStatus === 'confirmed' && g3Plus && ckd.chronic === 'yes') {
    other.push({ key: 'ckd', label: `慢性腎臟病 ${ckd.gStage}（eGFR ${egfrValueText(ckd.egfr)}，${egfrSourceText(ckd.egfr)}）`, evidence: [], basis: 'lab', status: 'confirmed', date: ckd.egfrDate, source: ckd.egfr.origin, labSelection: ckd.egfr.labSelection });
  } else if (ckdDx.length) {
    other.push({ key: 'ckd', label: `慢性腎臟病（${ckdDx.map((d) => d.code).join('、')}）`, evidence: ckdDx, basis: 'dx' });
  }
  const ldl = ldl190(lab, refDay);
  if (ldl) other.push(ldl);
  const incompleteSources = diagnoses?.unavailable || [];
  const secondaryPrevention = established.length > 0 ? true : incompleteSources.length ? null : false;
  return { established, other, secondaryPrevention, incompleteSources };
}

// ---------- KDIGO ----------
const G_BANDS = [
  ['G1', 90, Infinity], ['G2', 60, 90], ['G3a', 45, 60],
  ['G3b', 30, 45], ['G4', 15, 30], ['G5', -Infinity, 15],
];
const A_BANDS = [['A1', -Infinity, 30], ['A2', 30, 300, true], ['A3', 300, Infinity, false, true]];
const PCR_BANDS = [['A1', -Infinity, 150], ['A2', 150, 500, true], ['A3', 500, Infinity, false, true]];

function stageFor(point, bands) {
  return bands.find(([, lo, hi, includeHi, excludeLo]) =>
    (!Number.isFinite(lo) || compareLabThreshold(point, excludeLo ? '>' : '>=', lo) === true)
    && (!Number.isFinite(hi) || compareLabThreshold(point, includeHi ? '<=' : '<', hi) === true))?.[0] ?? null;
}

export const gStage = (value) => stageFor({ value }, G_BANDS);
export const aStage = (value) => stageFor({ value }, A_BANDS);
// KDIGO 2012／2024 熱圖（G 列 × A 欄）
const HEAT = {
  G1: ['low', 'moderate', 'high'], G2: ['low', 'moderate', 'high'], G3a: ['moderate', 'high', 'very_high'],
  G3b: ['high', 'very_high', 'very_high'], G4: ['very_high', 'very_high', 'very_high'], G5: ['very_high', 'very_high', 'very_high'],
};
export const HEAT_LABEL = { low: '低風險', moderate: '中度增加', high: '高風險', very_high: '極高風險' };
export function kdigoRisk(g, a) {
  if (!g || !a) return null;
  return HEAT[g][['A1', 'A2', 'A3'].indexOf(a)];
}

function ldl190(lab, refDay) {
  const rows = (lab?.rows || []).filter((r) => r.orderCode === '09044C' && !/\/HDL|ratio/i.test(r.itemName))
    .map((r) => ({ ...r, day: r.day ?? strictLabDay(r.date) }))
    .filter((r) => r.day !== null && (refDay === undefined || r.day <= refDay));
  const latest = latestThresholdDay(rows, (value, unit) => lipidMgDl('09044C', value, unit));
  if (!latest) return null;
  const { matches: meets, point, labSelection } = selectThresholdResult(latest, '>=', 190);
  if (meets === false) return null;
  const date = latest.date;
  return {
    key: 'ldl190', basis: 'lab', evidence: [], labSelection,
    label: meets ? `LDL-C ≥ 190 mg/dL（${labValueText(point)}；${labSelectionText(labSelection)}）`
      : `LDL-C ≥ 190 mg/dL 待確認（${labSelectionText(labSelection) || date}）`,
    ...(meets === null ? { status: 'pending', date } : {}),
  };
}

const isNhiEgfr = (r) => r.method === '健保署計算' || r.abbr === 'eGFR(健保署)';
const LAB_UNAVAILABLE = '檢驗資料未取得';
const normalizedUnit = (unit) => String(unit ?? '').normalize('NFKC').toLowerCase().replace(/\s/g, '');

const GFR_NAME = /\be?gfr(?:cr|cys)?\b|腎(?:絲球|小球)(?:過濾|濾過)率/;
const CRE_NAME = /\b(?:creatinine|cre|scr)\b|肌酸[酐肝]|肌酐/;
const CLEARANCE_NAME = /\b(?:ccr|clearance)\b|清除率/;
// 辨識已知檢體詞及其連寫形式，保留 uric acid、BUN、尿酸、尿素等檢驗名稱。
const URINE_SPECIMEN = /\b(?:u|ucr|ucre|ucreatinine|creatinineu|creatinineucr|urinary|\d+\s*(?:h|hrs?|hours?)\s*urine)\b|\burine(?=\b|creat)|尿(?!酸|素)/;
const OTHER_SPECIMEN = /\b(?:csf|dialysate|(?:body\s*)?fluids?|ascites|ascitic|pleural|peritoneal|synovial|amniotic|saliva|sputum|stool|semen|sweat|bile)(?=\b|creat)|腦脊髓液|腦脊液|透析液|腹水|胸水|胸膜液|體液|唾液|痰液|糞便|關節液|羊水|精液|汗液|膽汁|引流液/;
const CONCENTRATION_UNIT = /^(?:mg|mmol|[uμ]mol)\/(?:dl|l)$/;
const CRE_SOURCE = '由 Cre 推算（CKD-EPI 2021）';

export function egfrSourceText(p) {
  const selection = p.labSelection || labSelection(p, p.sameDayOtherCount || 0);
  return `${p.source || '院所'}，${labSelectionText(selection)}`;
}

export function egfrValueText(p) {
  return p.origin === 'creatinine' ? p.value.toFixed(1) : p.raw || labValueText(p);
}

function creatininePoint(row, patient, day) {
  const sex = patient?.sex;
  const age = ageFromRocBirthday(patient?.birthday, new Date(`${dayNumberToISO(day)}T00:00:00Z`))?.years;
  if (age === undefined || age < 18 || (sex !== '女' && sex !== '男')) return null;
  const unit = normalizedUnit(row.unit);
  const divisor = unit === 'mg/dl' ? 1 : /^[uμ]mol\/l$/.test(unit) ? 88.4 : null;
  const result = parseLabValue(row.value);
  if (!divisor || result?.op !== '=' || result.value <= 0) return null;
  // CKD-EPI 2021 creatinine equation (adults, without race).
  const female = sex === '女';
  const ratio = result.value / divisor / (female ? 0.7 : 0.9);
  const value = 142 * Math.min(ratio, 1) ** (female ? -0.241 : -0.302)
    * Math.max(ratio, 1) ** -1.2 * 0.9938 ** age * (female ? 1.012 : 1);
  return Number.isFinite(value) && value > 0 ? { value, op: '=', origin: 'creatinine', source: CRE_SOURCE } : null;
}

function kidneyDays(lab, refDay, patient) {
  const groups = new Map();
  let undated = 0;
  let future = 0;
  for (const row of lab?.rows || []) {
    const name = normalizeLabName(row.itemName);
    const namedEgfr = GFR_NAME.test(name);
    const clearance = CLEARANCE_NAME.test(name);
    const orderName = normalizeLabName(row.orderName);
    const specimens = (row.specimens || []).map(normalizeLabName);
    const nonBlood = ['09016C', '09040C', '12111C'].includes(row.orderCode)
      || [name, orderName, normalizeLabName(row.method), ...specimens].some((field) => URINE_SPECIMEN.test(field) || OTHER_SPECIMEN.test(field));
    if (nonBlood) continue;
    const u = normalizedUnit(row.unit);
    const knownCre = CRE_NAME.test(name) || CRE_NAME.test(orderName);
    const bloodCode = row.orderCode === '09015C';
    const creCandidate = !clearance && !namedEgfr && !/\bratio\b|比值/.test(name)
      && (knownCre || (bloodCode && (name === 'cr' || CONCENTRATION_UNIT.test(u))));
    const egfrCandidate = namedEgfr || (bloodCode && !clearance && !knownCre && !creCandidate);
    if (!egfrCandidate && !creCandidate) continue;
    const day = strictLabDay(row.date);
    if (day === null || (refDay !== undefined && day > refDay)) {
      if (egfrCandidate && day === null) undated++;
      else if (egfrCandidate) future++;
      continue;
    }
    const date = dayNumberToISO(day);
    const raw = labResultText(row.value);
    const unit = redactFreeText(row.unit || '');
    const hosp = redactFreeText(row.hosp || '');
    const meta = { day, date, time: row.time, raw, unit, hosp, hospitalKey: row.hospitalKey || hosp };
    const group = groups.get(day) || { reported: [], creatinine: [] };
    if (egfrCandidate) {
      // 接受 ml/min/1 的截短寫法與院所的 mim 錯字。原單位保留供核對。
      const filtrationUnit = /^ml\/mi[nm](?:\/(?:1|1\.73(?:m\^?2)?|\(1\.73m\^?2\)))?$/.test(u);
      const result = row.multiple ? null : parseLabValue(row.value);
      let issue = '';
      if (!namedEgfr || clearance) issue = '項目無法確認';
      else if (!u || u === '空白空白') issue = '未標單位';
      else if (!filtrationUnit) issue = CONCENTRATION_UNIT.test(u) ? `單位為 ${unit}，可能是 Cre` : `單位無法確認（${unit}）`;
      else if (!result || result.value < 0 || (result.op === '<' && result.value === 0)) issue = '數值無法判讀';
      const fromNhi = isNhiEgfr(row);
      const point = issue ? null : { ...result, ...meta, fromNhi, origin: 'reported', source: fromNhi ? '健保署計算' : '院所' };
      group.reported.push({ raw, time: meta.time, point, issue });
    } else {
      const point = row.multiple ? null : creatininePoint(row, patient, day);
      if (!point) continue;
      group.creatinine.push({ ...point, ...meta });
    }
    groups.set(day, group);
  }
  const days = [...groups.entries()].sort(([a], [b]) => b - a);
  return { days, undated, future };
}

const orderPoints = (a, b) => Number(!!b.fromNhi) - Number(!!a.fromNhi) || a.value - b.value
  || a.op.localeCompare(b.op) || a.hosp.localeCompare(b.hosp) || a.raw.localeCompare(b.raw)
  || a.unit.localeCompare(b.unit) || a.hospitalKey.localeCompare(b.hospitalKey);
const pointStage = (p) => stageFor(p, G_BANDS);

function overlapsGStage(point, stage) {
  const [, lo, hi] = G_BANDS.find(([name]) => name === stage);
  return (!Number.isFinite(lo) || compareLabThreshold(point, '>=', lo) !== false)
    && (!Number.isFinite(hi) || compareLabThreshold(point, '<', hi) !== false);
}

function assessKidneyDay({ reported, creatinine }) {
  const sameDayOtherCount = reported.length + creatinine.length - 1;
  const withCount = (point) => ({ ...point, sameDayOtherCount });
  const reportTime = latestCollectionTime(reported);
  const allReported = reported.map((r) => r.point).filter(Boolean).map(withCount).sort(orderPoints);
  const allCre = creatinine.map(withCount).sort(orderPoints);
  const reportedPoints = latestLabCandidates(allReported, reportTime);
  const creOptions = latestLabCandidates(allCre, Math.max(reportTime, latestCollectionTime(creatinine)));
  const points = reported.length ? reportedPoints : creOptions;
  const issues = latestLabCandidates(reported, reportTime).filter((r) => r.issue).map((r) => `${r.issue}（原值 ${r.raw}）`);
  const stages = new Set(reportedPoints.map(pointStage));
  if (stages.has(null)) issues.push('結果值域跨分期（同日 eGFR 界限值）');
  else if (stages.size > 1) issues.push('同日結果分期不一致');
  return {
    point: issues.length ? null : selectLabPoint(points, -1, { preferExact: true }),
    issue: issues.length ? [...new Set(issues)].sort().join('、') : null,
    reportedPoints,
    reportedOptions: reportedPoints.filter(pointStage),
    creOptions,
    alternatives: [...allReported.filter(pointStage), ...allCre],
  };
}

function kidneyOptions(latest, earlier) {
  const grouped = new Map();
  const add = (p, reason, older = false) => {
    const stage = pointStage(p);
    const key = JSON.stringify([p.value, p.op, stage, older]);
    const sourceKey = JSON.stringify([p.origin, p.source, p.hospitalKey]);
    if (!grouped.has(key)) grouped.set(key, { sources: new Set() });
    const group = grouped.get(key);
    if (!group.option || (!older && p.origin === group.option.source && p.time != null && group.option.point.time == null)) {
      group.option = {
        source: p.origin, sourceLabel: p.source, date: p.date, value: p.raw, unit: p.unit, hosp: p.hosp,
        egfr: p.value, op: p.op, stage, reason, older, labSelection: labSelection(p, p.sameDayOtherCount), point: p,
      };
    }
    group.sources.add(sourceKey);
  };
  const reported = [...latest.reportedOptions].sort((a, b) => Number(b.op === '=') - Number(a.op === '='));
  for (const p of reported) add(p, '同日結果可判讀，請核對同日其他結果');
  for (const p of latest.creOptions) add(p, '同日可用的 Cre');
  if (earlier) add(earlier, '較舊的已確認結果，請核對是否仍適用', true);
  return [...grouped.values()].map(({ option, sources }) => ({ ...option, sourceCount: sources.size }));
}

// 排序使用已驗證日期；無日期的列保留提示，且不參與分期或持續性。
function labDays(lab, pred, label, refDay, { convert, unit, fallback, allowUntimedBelowRange = false }) {
  if (lab === null) return { days: [{ issue: LAB_UNAVAILABLE }] };
  const groups = new Map();
  const candidates = (lab?.rows || []).filter(pred);
  let undated = 0;
  for (const row of candidates) {
    const day = strictLabDay(row.date);
    if (day === null) {
      undated++;
      continue;
    }
    if (refDay !== undefined && day > refDay) continue;
    if (!groups.has(day)) groups.set(day, []);
    groups.get(day).push(row);
  }
  for (const day of fallback?.keys() || []) {
    if (!groups.has(day)) groups.set(day, []);
  }
  if (!groups.size && candidates.length) {
    const issue = undated ? '檢驗日期無法判讀' : '檢驗日期晚於擷取日';
    return { days: [{ issue: `${label} ${issue}` }] };
  }
  const days = [...groups.entries()].sort(([a], [b]) => b - a).map(([day, selected]) => {
    const date = dayNumberToISO(day);
    if (!selected.length) {
      const points = fallback.get(day);
      return { date, points: latestLabCandidates(points), sameDayOtherCount: points.length - 1 };
    }
    let hasUntimedUnreadable = false;
    const points = latestLabCandidates(selected).flatMap((r) => {
      const text = String(r.value ?? '').normalize('NFKC').replace(/−/g, '-').trim();
      const p = r.multiple ? null : parseLabValue(text);
      const belowRange = p?.op.startsWith('<') && (p.value < 0 || (p.value === 0 && p.op === '<'));
      if (belowRange && allowUntimedBelowRange && r.time == null && Number.isFinite(convert(0, r.unit, '0'))) {
        hasUntimedUnreadable = true;
        return [];
      }
      if (!p || p.value < 0 || belowRange) return [undefined];
      const value = convert(p.value, r.unit, text);
      return [Number.isFinite(value) ? { ...p, value, day, date, time: r.time, unit: r.unit, raw: r.value, hosp: r.hosp } : null];
    });
    const fail = (reason) => ({ date, issue: `${label} 待確認（${date}，${reason}）` });
    if (points.includes(undefined) || (hasUntimedUnreadable && !points.length)) return fail('數值無法判讀');
    if (points.includes(null)) return fail(`單位無法換算為 ${unit}`);
    return { date, points, sameDayOtherCount: selected.length - 1, hasUntimedUnreadable };
  });
  return { days, dateNote: undated ? `另有 ${undated} 筆 ${label} 檢驗日期無法判定` : null };
}

function albuminBands(point, bands) {
  return bands.flatMap(([, lo, hi, includeHi, excludeLo], i) => {
    const overlapsLow = !Number.isFinite(lo) || compareLabThreshold(point, excludeLo ? '>' : '>=', lo) !== false;
    const overlapsHigh = !Number.isFinite(hi) || compareLabThreshold(point, includeHi ? '<=' : '<', hi) !== false;
    return overlapsLow && overlapsHigh ? [i + 1] : [];
  });
}

function kidneyAssessment({ egfr, pending = false, alb, albSource, albThreshold, earlierAlb, earlierConfirmed }) {
  const g = pointStage(egfr);
  const a = pending ? null : stageFor(alb, albSource === 'UACR' ? A_BANDS : PCR_BANDS);
  const egfrAbn = compareLabThreshold(egfr, '<', 60) === true;
  const albAbn = !pending && albThreshold === true;

  // 同項檢驗都確定異常且至少間隔 90 天，才能判為持續異常。
  const earlierEgfr = egfrAbn ? earlierConfirmed.find((p) => egfr.day - p.day >= 90 && compareLabThreshold(p, '<', 60) === true) : null;
  const priorAlb = albAbn ? earlierAlb : null;
  const chronicLabSelection = earlierEgfr ? labSelection(earlierEgfr, earlierEgfr.sameDayOtherCount) : priorAlb?.labSelection || null;
  let chronic = 'unknown';
  let chronicEvidence = null;
  if (earlierEgfr || priorAlb) {
    chronic = 'yes';
    chronicEvidence = earlierEgfr
      ? `eGFR ${egfrValueText(earlierEgfr)}（${egfrSourceText(earlierEgfr)}）`
      : `${albSource} ${labValueText(priorAlb.point)} mg/g（${labSelectionText(chronicLabSelection)}）`;
  } else if (egfrAbn || albAbn) {
    chronic = 'not_shown';
  } else if (compareLabThreshold(egfr, '>=', 60) === true
    && albThreshold === false) {
    chronic = 'normal';
  }
  const risk = kdigoRisk(g, a);
  return {
    gStage: g, aStage: a, risk, riskLabel: HEAT_LABEL[risk] || '',
    meetsCkdByLab: egfrAbn || albAbn, chronic, chronicEvidence, chronicLabSelection,
  };
}

export function assessKdigo({ lab, refDay, patient, chooseOptions }) {
  const { days, undated, future } = kidneyDays(lab, refDay, patient);
  const [latestDay, latestRows] = days[0] || [];
  const egfrDate = dayNumberToISO(latestDay) || null;
  const egfrRawValues = latestRows ? latestRows.reported.map((r) => r.raw).sort() : [];
  const latest = latestRows ? assessKidneyDay(latestRows) : { reportedPoints: [], reportedOptions: [], creOptions: [], alternatives: [] };
  const earlierConfirmed = days.slice(1).map(([, rows]) => assessKidneyDay(rows).point).filter(Boolean);
  const derived = derivedUrineRatios(lab, refDay);
  const ratioDays = (label) => labDays(lab, (row) => reportedUrineRatio(row) === label, label, refDay, {
    convert: toMgPerG, unit: 'mg/g', fallback: derived[label], allowUntimedBelowRange: true,
  });
  const uacr = ratioDays('UACR');
  const uacrThresholdDay = uacr.days[0]?.date ? uacr.days[0] : null;
  const albSource = uacr.days.length ? 'UACR' : 'UPCR';
  const { days: albDays, dateNote: albuminuriaDateNote } = uacr.days.length ? uacr : ratioDays('UPCR');
  const [albuminDay, ...olderAlbuminDays] = albDays;
  const albuminBandList = albSource === 'UACR' ? A_BANDS : PCR_BANDS;
  const albuminPoint = selectLabBand(albuminDay?.points || [], 1, (point) => albuminBands(point, albuminBandList));
  const albuminStage = stageFor(albuminPoint, albuminBandList);
  const unresolvedBelowRange = albuminDay?.hasUntimedUnreadable && albuminStage !== 'A3';
  const alb = unresolvedBelowRange ? null : albuminPoint;
  const albuminSelection = labSelection(alb, albuminDay?.sameDayOtherCount);
  const stageIssue = unresolvedBelowRange ? '數值無法判讀' : alb && !albuminStage ? '界限無法確定分期' : null;
  const albuminuriaIssue = albuminDay?.issue || (stageIssue ? `${albSource} 待確認（${albuminDay.date}，${stageIssue}）` : null);
  const albuminCut = albSource === 'UACR' ? 30 : 150;
  const albuminStatus = (day) => selectThresholdResult(day, '>=', albuminCut);
  const latestAlb = albuminDay ? albuminStatus(albuminDay) : { matches: false };
  const albThreshold = latestAlb.matches;
  const earlierAlb = albThreshold === true ? olderAlbuminDays.map(albuminStatus)
    .find(({ matches, point }) => matches === true && latestAlb.point.day - point.day >= 90) : null;
  const bounds = latest.reportedPoints.filter((p) => p.op !== '=');
  // 已有可判讀的院所／健保署 eGFR 時，Cre 仍作對照。代表值須與同日其他可採用結果一致。
  const comparable = latest.point && chooseOptions
    ? kidneyOptions(latest.reportedOptions.length ? { ...latest, creOptions: [] } : latest) : [];
  const comparison = comparable.length > 1 ? chooseOptions(comparable, uacrThresholdDay, true, bounds) : null;
  const conflict = comparison && !comparison.selected;
  const issue = latest.issue || (conflict ? '同日結果的分期或用藥條文判斷不一致' : null);
  const candidates = issue ? kidneyOptions(latest, earlierConfirmed[0]) : [];
  // 同日跨期界限不能選用，仍可排除擬自動採用的分期。
  const proposedStage = candidates.find((o) => !o.older)?.stage;
  const boundsPermitStage = !proposedStage || bounds.every((p) => overlapsGStage(p, proposedStage));
  const { selected, options, boundsConflict } = chooseOptions?.(candidates, uacrThresholdDay, boundsPermitStage, bounds)
    ?? { selected: null, options: candidates };
  const egfr = selected?.point || (conflict ? null : latest.point) || null;
  const egfrStatus = egfr ? 'confirmed' : (latestRows || undated || future) ? 'pending' : 'none';
  const noDateIssue = undated ? 'eGFR 檢驗日期無法判讀' : future ? 'eGFR 檢驗日期晚於擷取日' : null;
  const boundIssue = boundsConflict || comparison?.boundsConflict ? '同日 eGFR 界限值的用藥條文結果不一致或無法判定'
    : !boundsPermitStage ? '同日 eGFR 界限值排除候選分期' : '';
  const egfrIssue = egfr ? null : [issue, boundIssue].filter(Boolean).join('；')
    || (!latestRows ? noDateIssue : null) || (lab === null ? LAB_UNAVAILABLE : null);
  const assessment = { alb, albSource, albThreshold, earlierAlb, earlierConfirmed };
  const ageDays = (p) => (refDay !== undefined ? refDay - p.day : null);
  const egfrOut = (p) => p ? {
    value: p.value, op: p.op, date: p.date, source: p.source, origin: p.origin, raw: p.raw, unit: p.unit, hosp: p.hosp, ageDays: ageDays(p),
    labSelection: labSelection(p, p.sameDayOtherCount),
  } : null;
  const alternatives = egfr ? latest.alternatives.filter((p) => p !== egfr) : [];
  const todayStages = [...latest.reportedOptions, ...latest.creOptions].map(pointStage);
  const listedStages = new Set(options.map((o) => o.stage));
  const omitted = options.length && new Set(todayStages).size > 3 ? todayStages.filter((s) => !listedStages.has(s)).length : 0;
  return {
    egfr: egfrOut(egfr),
    egfrComparison: egfrOut(egfr?.origin === 'reported' && (selectLabPoint(latest.creOptions, -1)
      || latest.reportedOptions.find((p) => p.fromNhi !== egfr.fromNhi))),
    egfrAlternatives: alternatives.map((p) => ({ ...egfrOut(p), stage: pointStage(p) })),
    options: options.map(({ point, ...option }) => {
      const { aStage, risk, chronic, chronicEvidence } = kidneyAssessment({ ...assessment, egfr: point });
      return { ...option, kdigo: { aStage, risk, chronic, chronicEvidence } };
    }),
    egfrStatus,
    egfrDate,
    egfrRawValues,
    egfrIssue,
    albuminuria: alb ? {
      value: alb.value, op: alb.op, date: alb.date, source: albSource, unit: 'mg/g', ageDays: ageDays(alb), labSelection: albuminSelection,
      ...(alb.derived ? { derived: true, sources: alb.sources } : {}),
    } : null,
    uacrThresholdDay,
    albuminuriaIssue,
    ...kidneyAssessment({ ...assessment, egfr, pending: egfrStatus === 'pending' }),
    notes: [
      alb && albSource === 'UPCR' ? '無 UACR，以 UPCR 對應 A 期（<150／150–500／>500 mg/g）' : '',
      selected && latest.issue ? `同日另有結果待核對（${latest.issue}）` : '',
      omitted ? `另有 ${omitted} 筆其他分期的結果未列為選項，請核對原始值` : '',
      albuminuriaDateNote,
      undated && days.length ? `另有 ${undated} 筆 eGFR 檢驗日期無法判定` : '',
    ].filter(Boolean),
  };
}

export { dayNumberToISO };

// ---------- PREVENT 輸入預填（醫師須補收縮壓與抽菸） ----------
const BP_ATC = /^C0[23789]/; // 利尿劑、β 阻斷劑、鈣離子阻斷劑、RAS 抑制劑、其他降壓藥
const STATIN_ATC = /^C10(AA|BA|BX)/;
const DM_ATC = /^A10/;

function currentProducts(med, re) {
  return (med?.products || []).filter((p) => p.status === 'likely_current' && re.test(p.atc7 || ''));
}

export function preventInputs({ patient, lab, med, diagnoses, kdigo, refDay }) {
  const sex = patient.sex === '女' ? 'female' : patient.sex === '男' ? 'male' : null;
  const lipidInput = (code, label, direction, pred) => {
    const convert = (value, unit) => lipidMgDl(code, value, unit);
    const { days, dateNote } = labDays(lab, pred, label, refDay, { convert, unit: 'mg/dL' });
    const { points = [], issue, sameDayOtherCount } = days[0] || {};
    const exact = selectLabPoint(points.filter((p) => p.op === '='), direction);
    // 預填需有確切值。若界限能確定更不利，留白並顯示該界限供核對。
    const point = exact ? selectLabPoint(points.filter((p) =>
      compareLabThreshold(p, direction > 0 ? '>' : '<', exact.value) === true), direction) || exact : selectLabPoint(points, direction);
    if (!point) return { value: null, source: issue || '查無' };
    const selection = labSelection(point, sameDayOtherCount);
    if (point.op !== '=') return { value: null, source: `檢驗值僅有界限，請手動填（${labSelectionText(selection)}）`, labSelection: selection };
    const old = refDay !== undefined && refDay - point.day > 365 ? '（超過一年）' : '';
    return { value: point.value, source: `${labSelectionText(selection)}${old}${dateNote ? `（${dateNote}）` : ''}`, labSelection: selection };
  };
  const dmDx = findDx(diagnoses, ['E08-E13']);
  const dmMeds = currentProducts(med, DM_ATC);
  const bpMeds = currentProducts(med, BP_ATC);
  const statins = currentProducts(med, STATIN_ATC);
  const egfr = kdigo?.egfr;
  const exactEgfr = egfr?.op === '=';
  return {
    age: { value: Number.isInteger(patient.age) ? patient.age : null, source: '健保卡' },
    sex: { value: sex, source: '健保卡' },
    tcMgDl: lipidInput('09001C', '總膽固醇', 1, (r) => r.orderCode === '09001C'),
    hdlMgDl: lipidInput('09043C', 'HDL-C', -1, (r) => r.orderCode === '09043C' && !/\/HDL|ratio/i.test(r.itemName || '')),
    egfr: {
      value: exactEgfr ? egfr.value : null,
      labSelection: egfr?.labSelection,
      source: kdigo?.egfrStatus === 'pending'
        ? `腎功能待確認${kdigo.egfrDate ? `（${kdigo.egfrDate}）` : ''}${kdigo.options.length ? '，請在 KDIGO 選擇或手動填寫' : '，請手動填寫'}`
        : egfr ? `${egfrSourceText(egfr)}${egfr.ageDays > 365 ? '（超過一年）' : ''}${exactEgfr ? '' : '，檢驗值僅有界限，請手動填寫'}`
          : (kdigo?.egfrIssue || '查無'),
    },
    // basis：判斷時參考的資料來源（「否」也是依診斷碼與用藥未見而來）。
    // 診斷或用藥來源沒拿到時，沒找到 ≠ 沒有：value 為 null，請醫師確認。
    dm: dmDx.length > 0 || dmMeds.length > 0
      ? { value: true, basis: ['dx', 'med'], source: [dmDx.length ? `診斷 ${dmDx.slice(0, 2).map((d) => d.code).join('、')}` : '', dmMeds.length ? `用藥 ${dmMeds.slice(0, 2).map((p) => p.name).join('、')}` : ''].filter(Boolean).join('；') }
      : (med === null || (diagnoses?.unavailable || []).length
        ? { value: null, basis: ['dx', 'med'], source: `${med === null ? '西藥用藥' : diagnoses.unavailable.join('、')}資料未取得，無法確認是否有糖尿病，請確認` }
        : { value: false, basis: ['dx', 'med'], source: '無糖尿病診斷碼或用藥' }),
    bpTx: med === null ? { value: null, source: '西藥用藥資料未取得，請確認' } : { value: bpMeds.length > 0, source: bpMeds.length ? `目前可能使用：${bpMeds.slice(0, 3).map((p) => p.name).join('、')}${bpMeds.length > 3 ? '…' : ''}（可能用於其他適應症，請確認）` : '無可能持續使用的降壓藥' },
    statin: med === null ? { value: null, source: '西藥用藥資料未取得，請確認' } : { value: statins.length > 0, source: statins.length ? `目前可能使用：${statins.map((p) => p.name).join('、')}` : '無可能持續使用的 statin' },
    sbp: { value: null, source: '健保雲端無血壓，請填今日測量值' },
    smoking: { value: null, source: '健保雲端無抽菸資料，請詢問' },
    bmi: { value: null, source: '選填，用於心衰竭風險' },
  };
}
