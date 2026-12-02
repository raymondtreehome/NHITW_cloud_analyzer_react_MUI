// STOPP/START v3 自動判斷規則（僅限可由健保雲端資料判斷的條文）。
// 條文原文見 stoppStartV3.js；本檔把其中一部分轉為規則（依 CC BY 4.0 標示為改作）。
// 原則：
//   - 藥物以 ATC（drug_atc7_code）判斷；複方另以成分名比對。ATC 缺漏的品項無法判斷。
//   - 診斷碼來自雲端主診斷，可能為排除診斷；每筆結果附依據供醫師核對。
//   - 「目前使用」＝ 推估仍在供藥期間（likely_current／recent_short_term，或供藥截止在 7 天內）。
//   - 用藥期間以實際涵蓋天數（各次給藥區間聯集，避免開立＋調劑重複計算）判斷。
//   - 只提示，不建議停用；需要血壓、心跳、QTc、衰弱、適應症等資訊的條文不自動判斷。

import { compareLabThreshold, labSelectionText, labValueText, parseLabValue, selectLabPoint, toDayNumber } from './util.js';
import { normalizeIcd } from './fluRiskRules.js';
import { egfrSourceText, egfrValueText } from './riskScores.js';
import { latestThresholdDay, selectThresholdResult } from './labAnalysis.js';

// ---------- 藥物分類 ----------
const ATC = {
  nsaid: /^M01A[A-H]/, cox2: /^M01AH/, ssri: /^N06AB/, loop: /^C03C/, aceiArb: /^C09[A-D]/,
  mra: /^C03DA/, kSparing: /^C03DB/, bb: /^C07/, centralAh: /^C02A/, antipsychotic: /^N05A(?!N)/,
  corticoSys: /^H02AB/, antiplatelet: /^B01AC/, vka: /^B01AA/, dabigatran: /^B01AE07/, fxa: /^B01AF/,
  ticlopidine: /^B01AC05/, aspirin: /^(B01AC06|N02BA01)/, clopidogrel: /^B01AC04/,
  tca: /^N06AA/, achei: /^N06DA/, memantine: /^N06DX01/, bzd: /^(N05BA|N05CD|N03AE01)/, zdrug: /^N05CF/,
  antiepileptic: /^N03A/, firstGenAh: /^(R06A[ABCD]|R06AE0[1-5]|R06AX0[27]|N05BB01)/, opioid: /^N02A/,
  antidepressant: /^N06A/, alphaBlocker: /^(C02CA|G04CA)/, silodosin: /^G04CA04/,
  oabAntimusc: /^G04BD(?!12)/, prochlorMetoclo: /^(N05AB04|A03FA01)/, ppi: /^A02BC/, h2ra: /^A02BA/,
  theophylline: /^R03DA04/, copdInhaled: /^(R03A|R03BA|R03BB)/, lama: /^(R03BB|R03AL)/,
  colchicine: /^M04AC01/, xoi: /^M04AA/, bisphos: /^(M05BA|M05BB)/, mtx: /^(L01BA01|L04AX03)/, folic: /^B03BB01/,
  nitrofurantoin: /^J01XE01/, digoxin: /^C01AA05/, tzd: /^A10BG/, sglt2: /^A10BK/, estrogenSys: /^(G03C|G03F)/,
  androgen: /^G03B/, desmopressin: /^H01BA02/, duloxetine: /^N06AX21/, megestrol: /^(L02AB01|G03AC05)/,
  laxative: /^A06A/, statin: /^C10(AA|BA|BX)/, antiParkAntichol: /^(N04AA01|N04AA02|N04AA04|N04AB02|M03BC01)/,
  intestinalAntispasm: /^(A03A[AB]|A03B)/, vitD: /^A11CC/,
  // STOPP-D14 註腳列舉的強效抗膽鹼藥
  potentAntichol: /^(N06AA|R06A[ABCD]|R06AE0[1-5]|R06AX0[27]|N05BB01|G04BD(?!12)|N05AA01|N05AH02|N05AC02|A04AD01|A03BB01|N04AA04|N04AC01|M03BX02)/,
  // STOPP-C14 列舉的 P-gp 抑制劑
  pgpInhib: /^(C01BD01|J01FA|C07AG02|L04AD01|C01BD07|J02AC02|J02AB02|P01BC01|M09AA01|C01EB18|L02BA01|B01AC24|C08DA01)/,
};
const ING = {
  thiazide: /HYDROCHLOROTHIAZIDE|CHLORTHALIDONE|CHLORTALIDONE|INDAPAMIDE|CHLOROTHIAZIDE|METOLAZONE|BENDROFLUMETHIAZIDE/i,
  veraDilt: /VERAPAMIL|DILTIAZEM/i,
  metformin: /METFORMIN/i,
  longSu: /GLIBENCLAMIDE|GLYBURIDE|CHLORPROPAMIDE|GLIMEPIRIDE/i,
  tzd: /PIOGLITAZONE|ROSIGLITAZONE/i,
  sglt2: /GLIFLOZIN/i,
};
const THIAZIDE_ATC = /^(C03A|C03B|C03EA|C07B|C09BA|C09DA|C09DX01)/;

// ---------- 診斷碼 ----------
export const DX = {
  dementia: ['F01', 'F02', 'F03', 'G30', 'G310', 'G3183'], delirium: ['F05'], parkinsonism: ['G20', 'G21', 'G3183'],
  angleGlaucoma: ['H402'], conduction: ['I44', 'I45'], bph: ['N40'], constipation: ['K590'], retention: ['R33'],
  orthostatic: ['I951'], syncope: ['R55'], bradyBlock: ['R001', 'I441', 'I442', 'I443'], seizure: ['G40', 'R56'],
  pud: ['K25-K28'], giBleed: ['K920', 'K921', 'K922'], erosiveEso: ['K20', 'K210'], dysphagia: ['R13'], copd: ['J44'],
  oa: ['M15-M19'], gout: ['M10', 'M1A'], arthritis: ['M05-M19'], upperGi: ['R13', 'K20', 'K21', 'K25-K29', 'K920', 'K921', 'K922'],
  hf: ['I50', 'I110', 'I130', 'I132'], af: ['I48'], vte: ['I26', 'I80', 'I82', 'Z8671'], breastCa: ['C50', 'Z853'],
  falls: ['R296', 'Z9181'], urge: ['N3941', 'R3915', 'N3281'], incontFreq: ['N394', 'R35', 'R32', 'N3281'],
  chronicLiver: ['K70-K77'], t2dm: ['E11'], dm: ['E08-E13'], mechValve: ['Z952'], mitralStenosis: ['I050', 'I052', 'I342'],
  stent: ['Z955'], acs: ['I21', 'I22', 'I24'], carotid: ['I652'],
  ascvd: ['I20-I25', 'I63', 'G45', 'I693', 'Z8673', 'I702', 'I739', 'Z951', 'Z955'],
};

function compile(specs) {
  return specs.map((spec) => {
    const m = spec.match(/^([A-Z])(\d{2})-\1(\d{2})$/);
    return m ? { letter: m[1], from: Number(m[2]), to: Number(m[3]) } : { prefix: spec };
  });
}
function codeMatches(code, compiled) {
  const c = normalizeIcd(code);
  return compiled.some((r) => (r.prefix ? c.startsWith(r.prefix) : (c[0] === r.letter && Number(c.slice(1, 3)) >= r.from && Number(c.slice(1, 3)) <= r.to)));
}

// ---------- 情境 ----------
const PRN_RE = /PRN|需要時|STAT|ONCE|^ST$/i;

function coverageDays(events, fromDay, toDay) {
  const covered = new Set();
  for (const e of events) {
    if (e.kind === 'inpatient' || e.date === null || !(e.days > 0)) continue;
    for (let d = e.date; d < e.date + e.days; d++) if (d >= fromDay && d <= toDay) covered.add(d);
  }
  return covered.size;
}

export function buildContext({ med, diagnoses, lab, kdigo, age, refDay }) {
  const eventsByCode = new Map();
  for (const e of med?.events || []) {
    if (!eventsByCode.has(e.drugCode)) eventsByCode.set(e.drugCode, []);
    eventsByCode.get(e.drugCode).push(e);
  }
  const active = (med?.products || []).filter((p) => p.status === 'likely_current' || p.status === 'recent_short_term'
    || (p.supplyEnd !== null && p.supplyEnd >= refDay - 7))
    .map((p) => ({ ...p, events: eventsByCode.get(p.drugCode) || [], regular: !PRN_RE.test(p.latest?.frequency || '') }));
  const recentLabs = (orderCode, withinDays) => (lab?.rows || [])
    .filter((r) => r.orderCode === orderCode && r.day !== null && r.day >= refDay - withinDays && r.day <= refDay);
  const ctx = {
    age, refDay, kdigo, active,
    unknownAtc: active.filter((p) => !p.atc7).map((p) => p.name),
    drugs(re, ingRe) { return active.filter((p) => (p.atc7 && re && re.test(p.atc7)) || (ingRe && ingRe.test(`${p.ingredient} ${p.name}`))); },
    // 期間：最近 window 天內涵蓋 ≥ minDays
    lasting(p, minDays, window) { return coverageDays(p.events, refDay - window + 1, refDay) >= minDays; },
    dx(key, withinDays = null) {
      const rules = compile(DX[key]);
      return (diagnoses?.list || []).filter((d) => codeMatches(d.code, rules))
        .filter((d) => withinDays === null || (toDayNumber(d.lastDate) ?? -Infinity) >= refDay - withinDays)
        .map((d) => `${DX_TAG}${d.displayCode} ${d.name}（最近 ${d.lastDate}）`);
    },
    dxVisitDates(key) {
      const rules = compile(DX[key]);
      const dates = new Set();
      for (const d of diagnoses?.list || []) if (codeMatches(d.code, rules)) for (const v of d.visits) dates.add(v.date);
      return dates.size;
    },
    lab(orderCode, withinDays) {
      return latestThresholdDay(recentLabs(orderCode, withinDays), (value, unit) =>
        /^(?:mmol|meq)\/l$/i.test(String(unit ?? '').normalize('NFKC').replace(/\s/g, '')) ? value : null);
    },
    hasLabResult(orderCode, withinDays) {
      return recentLabs(orderCode, withinDays).some((r) => !r.multiple && parseLabValue(r.value));
    },
    labAvailable: lab != null,
    egfr: kdigo?.egfr ?? null,
  };
  return ctx;
}

const names = (ps) => ps.map((p) => p.name);
function distinctIngredients(ps) {
  const m = new Map();
  for (const p of ps) { const k = String(p.ingredient || p.name).toUpperCase(); if (!m.has(k)) m.set(k, p); }
  return [...m.values()];
}
// 依據來自診斷碼者加上前綴（診斷碼可能是排除診斷或暫定碼，報告上要特別標出）
export const DX_TAG = '〔診斷碼〕';
const hit = (drugs, evidence, selections = []) => {
  const labSelections = selections.filter(Boolean);
  return { drugs, evidence: evidence.filter(Boolean), ...(labSelections.length ? { labSelections } : {}) };
};
const pendingEgfr = (drugs, evidence = [], selections = []) => ({
  ...hit(drugs, [...evidence, '請確認腎功能後再判斷此條文'], selections),
  pending: true,
});
const pendingLab = (drugs, evidence, selections) => ({ ...hit(drugs, evidence, selections), pending: true });
const egfrEvidence = (p) => p ? `eGFR ${egfrValueText(p)}（${egfrSourceText(p)}）` : '';

const egfrCondition = (c, op, cut) => compareLabThreshold(c.egfr, op, cut);

function labCondition(day, name, comparison, cut, unit) {
  if (!day) return { matches: false, evidence: '' };
  const { matches, point, labSelection } = selectThresholdResult(day, comparison, cut);
  const condition = `${name} ${comparison} ${cut} ${unit}`;
  const detail = labSelectionText(labSelection) || day.date;
  const evidence = matches === null ? `${condition} 待確認（${detail}）`
    : matches ? `${name} ${labValueText(point)} ${unit}（${detail}）` : '';
  return { matches, evidence, labSelection };
}

function uacrCondition(c, comparison, cut) {
  const albumin = c.kdigo?.albuminuria;
  const day = c.kdigo?.uacrThresholdDay || (albumin?.source === 'UACR'
    ? { date: albumin.date, point: albumin, labSelection: albumin.labSelection } : null);
  return labCondition(day, 'UACR', comparison, cut, 'mg/g');
}

// ---------- 規則 ----------
// 每條：id（對應原文）、run(ctx) → null 或 { drugs[], evidence[] }
export const RULES = [
  // A
  { id: 'STOPP-A3', run(c) {
    const classes = [['NSAID', ATC.nsaid], ['SSRI', ATC.ssri], ['loop diuretic', ATC.loop], ['ACE inhibitor', /^C09A|^C09B/], ['anticoagulant', /^(B01AA|B01AE|B01AF)/], ['antipsychotic', ATC.antipsychotic], ['opioid', ATC.opioid]];
    const ev = []; const ds = [];
    for (const [label, re] of classes) {
      const ps = distinctIngredients(c.drugs(re).filter((p) => p.regular));
      if (ps.length >= 2) { ev.push(`同類 ${label} ${ps.length} 種`); ds.push(...names(ps)); }
    }
    return ds.length ? hit(ds, ev) : null;
  } },
  // B
  { id: 'STOPP-B3', run(c) { const b = c.drugs(ATC.bb); const v = c.drugs(null, ING.veraDilt); return b.length && v.length ? hit(names([...b, ...v]), ['β 阻斷劑＋verapamil／diltiazem']) : null; } },
  { id: 'STOPP-B9', run(c) {
    const t = c.drugs(THIAZIDE_ATC, ING.thiazide); if (!t.length) return null;
    const k = labCondition(c.lab('09022C', 30), 'K', '<', 3, 'mmol/L');
    const na = labCondition(c.lab('09021C', 30), 'Na', '<', 130, 'mmol/L');
    const gout = c.dx('gout');
    const ev = [k.matches && k.evidence, na.matches && na.evidence, gout.length ? `${DX_TAG}痛風：${gout[0].slice(DX_TAG.length)}` : ''];
    const selections = [k.labSelection, na.labSelection];
    if (ev.some(Boolean)) return hit(names(t), ev, selections);
    return k.matches === null || na.matches === null ? pendingLab(names(t), [k.evidence, na.evidence], selections) : null;
  } },
  { id: 'STOPP-B11', run(c) { const d = c.drugs(ATC.centralAh); return d.length ? hit(names(d), ['中樞作用降壓藥']) : null; } },
  { id: 'STOPP-B12', run(c) {
    const d = c.drugs(ATC.aceiArb); if (!d.length) return null;
    const k = labCondition(c.lab('09022C', 30), 'K', '>', 5.5, 'mmol/L');
    return k.matches === null ? pendingLab(names(d), [k.evidence], [k.labSelection]) : k.matches ? hit(names(d), [k.evidence], [k.labSelection]) : null;
  } },
  { id: 'STOPP-B13', run(c) {
    const m = c.drugs(ATC.mra); const k = [...c.drugs(ATC.aceiArb), ...c.drugs(ATC.kSparing)];
    if (!m.length || !k.length || !c.labAvailable) return null;
    return c.hasLabResult('09022C', 183) ? null : hit(names([...m, ...k]), ['近 6 個月雲端未見可判讀的血鉀結果']);
  } },
  { id: 'STOPP-B17', run(c) { const d = c.drugs(ATC.nsaid).filter((p) => c.lasting(p, 90, 120)); const a = c.dx('ascvd'); return d.length && a.length ? hit(names(d), [a[0], '長期 NSAID（近 120 天用藥 ≥90 天）']) : null; } },
  { id: 'STOPP-B18', run(c) { const d = c.drugs(ATC.antipsychotic).filter((p) => c.lasting(p, 90, 120)); const a = c.dx('ascvd'); return d.length && a.length ? hit(names(d), [a[0], '長期抗精神病藥']) : null; } },
  { id: 'STOPP-B19', run(c) { const d = [...c.drugs(ATC.nsaid), ...c.drugs(ATC.corticoSys)]; const hf = c.dx('hf'); const loop = c.drugs(ATC.loop); return d.length && hf.length && loop.length ? hit(names(d), [hf[0], `使用 loop 利尿劑：${loop[0].name}`]) : null; } },
  // C
  { id: 'STOPP-C3', run(c) {
    const a = c.drugs(ATC.aspirin).filter((p) => c.lasting(p, 28, 60)); const cl = c.drugs(ATC.clopidogrel).filter((p) => c.lasting(p, 28, 60));
    const stroke = c.dx('ascvd').filter((x) => /^(I63|G45|I69\.3|Z86\.73)/.test(x.slice(DX_TAG.length)));
    if (!a.length || !cl.length || !stroke.length) return null;
    if (c.dx('stent', 365).length || c.dx('acs', 365).length || c.dx('carotid').length) return null;
    return hit(names([...a, ...cl]), [stroke[0], 'aspirin＋clopidogrel ≥4 週', `${DX_TAG}近 12 個月無支架／急性冠症候群碼，無頸動脈狹窄碼`]);
  } },
  { id: 'STOPP-C4', run(c) {
    const ap = c.drugs(ATC.antiplatelet); const oac = c.drugs(/^(B01AA|B01AE07|B01AF)/); const af = c.dx('af');
    if (!ap.length || !oac.length || !af.length) return null;
    if (c.dx('stent').length || c.dx('ascvd').some((x) => /^I2[0-5]/.test(x.slice(DX_TAG.length)))) return null;
    return hit(names([...ap, ...oac]), [af[0], '抗血小板＋抗凝血', `${DX_TAG}無冠狀動脈支架或冠心病診斷碼`]);
  } },
  { id: 'STOPP-C6', run(c) { const d = c.drugs(ATC.ticlopidine); return d.length ? hit(names(d), ['ticlopidine']) : null; } },
  { id: 'STOPP-C10', run(c) { const n = c.drugs(ATC.nsaid); const o = c.drugs(/^(B01AA|B01AE07|B01AF)/); return n.length && o.length ? hit(names([...n, ...o]), ['NSAID＋抗凝血劑']) : null; } },
  { id: 'STOPP-C11', usesEgfr: true, run(c) {
    const v = c.drugs(ATC.vka); const af = c.dx('af'); if (!v.length || !af.length) return null;
    if (c.dx('mechValve').length || c.dx('mitralStenosis').length) return null;
    const evidence = [af[0], `${DX_TAG}無機械瓣膜、二尖瓣狹窄碼`];
    const matches = egfrCondition(c, '>=', 15);
    if (matches === null) return pendingEgfr(names(v), [...evidence, egfrEvidence(c.egfr)], [c.egfr?.labSelection]);
    if (!matches) return null;
    return hit(names(v), [...evidence, '使用 VKA；eGFR ≥15（是否為第一線請確認）', egfrEvidence(c.egfr)], [c.egfr.labSelection]);
  } },
  { id: 'STOPP-C13', run(c) { const d = c.drugs(ATC.dabigatran); const v = c.drugs(null, ING.veraDilt); return d.length && v.length ? hit(names([...d, ...v]), ['dabigatran＋diltiazem／verapamil']) : null; } },
  { id: 'STOPP-C14', run(c) { const d = c.drugs(/^(B01AE07|B01AF)/); const p = c.drugs(ATC.pgpInhib); return d.length && p.length ? hit(names([...d, ...p]), ['DOAC＋P-gp 抑制劑']) : null; } },
  { id: 'STOPP-C15', run(c) { const d = [...c.drugs(ATC.estrogenSys), ...c.drugs(ATC.androgen)].filter((p) => p.formClass !== 'topical'); const v = c.dx('vte'); return d.length && v.length ? hit(names(d), [v[0]]) : null; } },
  { id: 'STOPP-C16', run(c) { const a = c.drugs(/^B01AC06/).filter((p) => p.regular); return a.length && !c.dx('ascvd').length ? hit(names(a), ['低劑量 aspirin', `${DX_TAG}未見心血管疾病（可能為初級預防，請確認）`]) : null; } },
  // D
  { id: 'STOPP-D1', run(c) {
    const t = c.drugs(ATC.tca); if (!t.length) return null;
    const ev = ['dementia', 'angleGlaucoma', 'conduction', 'bph', 'constipation', 'falls', 'retention', 'orthostatic'].flatMap((k) => c.dx(k).slice(0, 1));
    return ev.length ? hit(names(t), ev) : null;
  } },
  { id: 'STOPP-D4', run(c) {
    // 條文列舉：acepromazine、chlorpromazine、clozapine、flupenthixol、fluphenazine、levomepromazine、olanzapine、pipothiazine、promazine、thioridazine
    const d = c.drugs(/^(N05AA0[1-4]|N05AB02|N05AF01|N05AH02|N05AH03|N05AC02|N05AC04)/); const ev = [...c.dx('bph').slice(0, 1), ...c.dx('retention').slice(0, 1)];
    return d.length && ev.length ? hit(names(d), ev) : null;
  } },
  { id: 'STOPP-D6', run(c) {
    const d = c.drugs(ATC.ssri); if (!d.length) return null;
    const na = labCondition(c.lab('09021C', 90), 'Na', '<', 130, 'mmol/L');
    return na.matches === null ? pendingLab(names(d), [na.evidence], [na.labSelection]) : na.matches ? hit(names(d), [na.evidence], [na.labSelection]) : null;
  } },
  { id: 'STOPP-D8', run(c) { const d = c.drugs(ATC.bzd).filter((p) => c.lasting(p, 28, 60)); return d.length ? hit(names(d), ['苯二氮平類：近 60 天用藥 ≥28 天']) : null; } },
  { id: 'STOPP-D11', run(c) { const d = c.drugs(ATC.zdrug).filter((p) => c.lasting(p, 14, 30)); return d.length ? hit(names(d), ['Z-drug：近 30 天用藥 ≥14 天']) : null; } },
  { id: 'STOPP-D12', run(c) { const d = c.drugs(ATC.antipsychotic).filter((p) => !/^(N05AH02|N05AH04)/.test(p.atc7)); const pk = c.dx('parkinsonism'); return d.length && pk.length ? hit(names(d), [pk[0]]) : null; } },
  { id: 'STOPP-D13', run(c) { const d = c.drugs(ATC.antiParkAntichol); const ap = c.drugs(ATC.antipsychotic); return d.length && ap.length ? hit(names([...d, ...ap]), ['抗膽鹼抗巴金森藥＋抗精神病藥（是否用於錐體外症候群請確認）']) : null; } },
  { id: 'STOPP-D14', run(c) { const d = c.drugs(ATC.potentAntichol); const ev = [...c.dx('dementia').slice(0, 1), ...c.dx('delirium').slice(0, 1)]; return d.length && ev.length ? hit(names(d), ev) : null; } },
  { id: 'STOPP-D17', run(c) { const d = c.drugs(ATC.achei); const ev = [...c.dx('bradyBlock').slice(0, 1), ...c.dx('syncope').slice(0, 1)]; return d.length && ev.length ? hit(names(d), ev) : null; } },
  { id: 'STOPP-D18', run(c) { const d = c.drugs(ATC.achei); const b = [...c.drugs(ATC.bb), ...c.drugs(ATC.digoxin), ...c.drugs(null, ING.veraDilt)]; return d.length && b.length ? hit(names([...d, ...b]), ['AChEI＋易致心搏過緩藥']) : null; } },
  { id: 'STOPP-D19', run(c) { const d = c.drugs(ATC.memantine); const s = c.dx('seizure'); return d.length && s.length ? hit(names(d), [s[0]]) : null; } },
  // E（腎功能）
  ...[
    ['STOPP-E1', ATC.digoxin, null, 30, '（劑量 ≥125µg/day 與是否 >90 天請確認）', 90],
    ['STOPP-E2', ATC.dabigatran, null, 30, ''], ['STOPP-E3', ATC.fxa, null, 15, ''], ['STOPP-E4', ATC.nsaid, null, 50, ''],
    ['STOPP-E5', ATC.colchicine, null, 10, ''], ['STOPP-E6', /^A10BA02/, ING.metformin, 30, ''], ['STOPP-E7', ATC.mra, null, 30, ''],
    ['STOPP-E8', ATC.nitrofurantoin, null, 45, ''], ['STOPP-E9', ATC.bisphos, null, 30, ''], ['STOPP-E10', ATC.mtx, null, 30, ''],
  ].map(([id, re, ing, cut, note]) => ({ id, usesEgfr: true, run(c) {
    const matches = egfrCondition(c, '<', cut);
    if (matches === false) return null;
    const d = c.drugs(re, ing);
    if (!d.length) return null;
    if (matches === null) return pendingEgfr(names(d), [egfrEvidence(c.egfr)], [c.egfr?.labSelection]);
    return hit(names(d), [`eGFR ${egfrValueText(c.egfr)}（${egfrSourceText(c.egfr)}；符合 < ${cut}）${note}`], [c.egfr.labSelection]);
  } })),
  // F
  { id: 'STOPP-F1', run(c) { const d = c.drugs(ATC.prochlorMetoclo); const pk = c.dx('parkinsonism'); return d.length && pk.length ? hit(names(d), [pk[0]]) : null; } },
  { id: 'STOPP-F5', run(c) {
    const d = c.drugs(ATC.corticoSys); const ev = [...c.dx('pud').slice(0, 1), ...c.dx('erosiveEso').slice(0, 1)];
    return d.length && ev.length && !c.drugs(ATC.ppi).length ? hit(names(d), [...ev, '未併用 PPI']) : null;
  } },
  { id: 'STOPP-F7', run(c) { const d = c.drugs(ATC.antipsychotic); const s = c.dx('dysphagia'); return d.length && s.length ? hit(names(d), [s[0]]) : null; } },
  { id: 'STOPP-F8', run(c) { const d = c.drugs(ATC.megestrol); return d.length ? hit(names(d), ['megestrol（是否用於增加食慾請確認）']) : null; } },
  // G
  { id: 'STOPP-G1', run(c) { const t = c.drugs(ATC.theophylline); const copd = c.dx('copd'); return t.length && copd.length && !c.drugs(ATC.copdInhaled).length ? hit(names(t), [copd[0], '無其他 COPD 吸入藥']) : null; } },
  { id: 'STOPP-G3', run(c) { const d = c.drugs(ATC.lama); const ev = [...c.dx('angleGlaucoma').slice(0, 1), ...c.dx('retention').slice(0, 1), ...c.dx('bph').slice(0, 1)]; return d.length && ev.length ? hit(names(d), ev) : null; } },
  // H
  { id: 'STOPP-H1', run(c) {
    const d = c.drugs(ATC.nsaid).filter((p) => !ATC.cox2.test(p.atc7)); const ev = [...c.dx('pud').slice(0, 1), ...c.dx('giBleed').slice(0, 1)];
    return d.length && ev.length && !c.drugs(ATC.ppi).length && !c.drugs(ATC.h2ra).length ? hit(names(d), [...ev, '未併用 PPI／H2RA']) : null;
  } },
  { id: 'STOPP-H6', run(c) {
    const d = [...c.drugs(ATC.nsaid), ...c.drugs(ATC.colchicine)].filter((p) => c.lasting(p, 90, 120)); const g = c.dx('gout');
    return d.length && g.length && !c.drugs(ATC.xoi).length ? hit(names(d), [g[0], '長期使用，未併用 xanthine-oxidase 抑制劑']) : null;
  } },
  { id: 'STOPP-H7', run(c) { const n = c.drugs(ATC.nsaid); const s = c.drugs(ATC.corticoSys); const a = c.dx('arthritis'); return n.length && s.length && a.length ? hit(names([...n, ...s]), [a[0]]) : null; } },
  { id: 'STOPP-H8', run(c) { const d = c.drugs(ATC.bisphos).filter((p) => p.formClass !== 'injection'); const g = c.dx('upperGi', 365); return d.length && g.length ? hit(names(d), [g[0]]) : null; } },
  { id: 'STOPP-H9', run(c) { const d = c.drugs(ATC.opioid).filter((p) => c.lasting(p, 90, 120)); const o = c.dx('oa'); return d.length && o.length ? hit(names(d), [o[0], '長期鴉片類（是否用於骨關節炎請確認）']) : null; } },
  // I
  { id: 'STOPP-I1', run(c) { const d = c.drugs(ATC.oabAntimusc); const x = c.dx('dementia'); return d.length && x.length ? hit(names(d), [x[0]]) : null; } },
  { id: 'STOPP-I2', run(c) { const d = c.drugs(ATC.oabAntimusc); const x = c.dx('angleGlaucoma'); return d.length && x.length ? hit(names(d), [x[0]]) : null; } },
  { id: 'STOPP-I4', run(c) { const d = c.drugs(ATC.oabAntimusc); const x = c.dx('constipation'); return d.length && x.length ? hit(names(d), [x[0]]) : null; } },
  { id: 'STOPP-I5', run(c) { const d = c.drugs(ATC.alphaBlocker).filter((p) => !ATC.silodosin.test(p.atc7)); const ev = [...c.dx('orthostatic').slice(0, 1), ...c.dx('syncope').slice(0, 1)]; return d.length && ev.length ? hit(names(d), ev) : null; } },
  { id: 'STOPP-I7', run(c) { const d = c.drugs(ATC.duloxetine); const x = c.dx('urge'); return d.length && x.length ? hit(names(d), [x[0]]) : null; } },
  // J
  { id: 'STOPP-J1', run(c) { const d = c.drugs(/^(A10BB01|A10BB02|A10BB12)/, ING.longSu); const x = c.dx('t2dm'); return d.length && x.length ? hit(names(d), [x[0]]) : null; } },
  { id: 'STOPP-J2', run(c) { const d = c.drugs(ATC.tzd, ING.tzd); const x = c.dx('hf'); return d.length && x.length ? hit(names(d), [x[0]]) : null; } },
  { id: 'STOPP-J5', run(c) { const d = c.drugs(ATC.estrogenSys).filter((p) => p.formClass !== 'topical'); const x = c.dx('breastCa'); return d.length && x.length ? hit(names(d), [x[0]]) : null; } },
  { id: 'STOPP-J6', run(c) { const d = c.drugs(ATC.estrogenSys).filter((p) => p.formClass !== 'topical'); const x = c.dx('vte'); return d.length && x.length ? hit(names(d), [x[0]]) : null; } },
  { id: 'STOPP-J10', run(c) { const d = c.drugs(ATC.desmopressin); const x = c.dx('incontFreq'); return d.length && x.length ? hit(names(d), [x[0]]) : null; } },
  // K（跌倒）：需反覆跌倒的診斷碼
  ...[
    ['STOPP-K1', ATC.bzd], ['STOPP-K2', ATC.antipsychotic], ['STOPP-K4', ATC.zdrug], ['STOPP-K5', ATC.antiepileptic],
    ['STOPP-K6', ATC.firstGenAh], ['STOPP-K7', ATC.opioid], ['STOPP-K8', ATC.antidepressant], ['STOPP-K9', /^C02CA/],
    ['STOPP-K10', /^G04CA(?!04)/], ['STOPP-K11', ATC.centralAh], ['STOPP-K12', ATC.oabAntimusc],
  ].map(([id, re]) => ({ id, run(c) { const d = c.drugs(re); const f = c.dx('falls'); return d.length && f.length ? hit(names(d), [f[0]]) : null; } })),
  // L
  { id: 'STOPP-L2', run(c) { const d = c.drugs(ATC.opioid).filter((p) => p.regular); return d.length && !c.drugs(ATC.laxative).length ? hit(names(d), ['規律使用鴉片類，未見緩瀉劑']) : null; } },
  { id: 'STOPP-L6', run(c) {
    const liver = c.dx('chronicLiver'); if (!liver.length) return null;
    const d = c.drugs(/^N02BE01/).filter((p) => {
      const mg = Number(String(p.strength || '').match(/^(\d+(?:\.\d+)?)MG$/)?.[1]);
      return mg && p.latest?.qty && p.latest?.days ? (mg * p.latest.qty) / p.latest.days >= 3000 : false;
    });
    return d.length ? hit(names(d), [liver[0], '每日 acetaminophen ≥3 g（僅依單方 acetaminophen 處方估算，採最近一次處方總量／天數）']) : null;
  } },
  // M（抗膽鹼負擔）
  { id: 'STOPP-M1', run(c) {
    const ps = distinctIngredients([...c.drugs(ATC.oabAntimusc), ...c.drugs(ATC.intestinalAntispasm), ...c.drugs(ATC.tca), ...c.drugs(ATC.firstGenAh), ...c.drugs(ATC.antipsychotic), ...c.drugs(ATC.potentAntichol)]);
    return ps.length >= 2 ? hit(names(ps), [`同時使用 ${ps.length} 種抗膽鹼作用藥`]) : null;
  } },
  // START
  { id: 'START-B2', run(c) { const a = c.dx('ascvd'); return a.length && !c.drugs(ATC.statin).length ? hit([], [a[0], '未見 statin（臨終或中重度衰弱者除外）']) : null; } },
  { id: 'START-B7', usesEgfr: true, run(c) {
    const hf = c.dx('hf');
    if (!hf.length || c.drugs(ATC.mra).length) return null;
    const matches = egfrCondition(c, '>', 30);
    const evidence = [hf[0], egfrEvidence(c.egfr), '未見 MRA'];
    if (matches === null) return pendingEgfr([], evidence, [c.egfr?.labSelection]);
    return matches ? hit([], evidence, [c.egfr.labSelection]) : null;
  } },
  { id: 'START-B8', run(c) { const hf = c.dx('hf'); return hf.length && !c.drugs(ATC.sglt2, ING.sglt2).length ? hit([], [hf[0], '未見 SGLT2 抑制劑']) : null; } },
  { id: 'START-C1', run(c) { const af = c.dx('af'); return af.length && !c.drugs(/^(B01AA|B01AE07|B01AF)/).length ? hit([], [af[0], '未見口服抗凝血劑']) : null; } },
  { id: 'START-C2', run(c) { const a = c.dx('ascvd'); return a.length && !c.drugs(ATC.antiplatelet).length && !c.drugs(/^(B01AA|B01AE07|B01AF)/).length ? hit([], [a[0], '未見抗血小板或抗凝血劑']) : null; } },
  { id: 'START-E4', run(c) {
    if (c.drugs(ATC.aceiArb).length) return null;
    const al = uacrCondition(c, '>', 300);
    const evidence = [al.evidence, '以 UACR 近似 24 小時尿白蛋白 >300 mg', '未見 ACEI／ARB'];
    return al.matches === null ? pendingLab([], evidence, [al.labSelection]) : al.matches ? hit([], evidence, [al.labSelection]) : null;
  } },
  { id: 'START-F3', run(c) { const n = c.drugs(ATC.nsaid); return n.length && !c.drugs(ATC.ppi).length ? hit(names(n), ['使用 NSAID，未見 PPI']) : null; } },
  { id: 'START-H2', run(c) { const s = c.drugs(ATC.corticoSys).filter((p) => c.lasting(p, 90, 120)); return s.length && !c.drugs(ATC.bisphos).length && !c.drugs(ATC.vitD).length ? hit(names(s), ['長期全身性類固醇，未見雙磷酸鹽或維生素 D']) : null; } },
  { id: 'START-H8', run(c) { const n = c.dxVisitDates('gout'); return n >= 2 && !c.drugs(ATC.xoi).length ? hit([], [`${DX_TAG}痛風診斷 ${n} 個就醫日`, '未見 xanthine-oxidase 抑制劑']) : null; } },
  { id: 'START-H9', run(c) { const m = c.drugs(ATC.mtx); return m.length && !c.drugs(ATC.folic).length ? hit(names(m), ['使用 methotrexate，未見葉酸']) : null; } },
  { id: 'START-J1', usesEgfr: true, run(c) {
    const dm = c.dx('dm');
    if (!dm.length || c.drugs(ATC.aceiArb).length) return null;
    const al = uacrCondition(c, '>=', 30);
    const matches = egfrCondition(c, '>=', 30);
    if (al.matches === false || matches === false) return null;
    const evidence = [dm[0], al.evidence, egfrEvidence(c.egfr), '未見 ACEI／ARB'];
    const selections = [al.labSelection, c.egfr?.labSelection];
    if (matches === null) return pendingEgfr([], evidence, selections);
    return al.matches === null ? pendingLab([], evidence, selections) : hit([], evidence, selections);
  } },
];

export const EVALUATED_IDS = Object.freeze(RULES.map((r) => r.id));
const CHOICE_RULES = RULES.filter((r) => r.usesEgfr);

function evaluateEgfrOption(ctx, egfr) {
  return Object.fromEntries(CHOICE_RULES.map((rule) => {
    const result = ctx && rule.run({ ...ctx, egfr });
    return [rule.id, !ctx || result?.pending ? null : !!result];
  }));
}

function preferredEgfrOption(options) {
  const reported = options.filter((o) => o.source === 'reported');
  const points = (reported.length ? reported : options).map((o) => o.point);
  const point = selectLabPoint(points, -1, { preferExact: true });
  return options.find((o) => o.point === point);
}

function stageRepresentative(variants, otherStages) {
  // 保留同一期內會改變判斷，且其他分期未提供的條文結果。
  const coverage = (option) => CHOICE_RULES.filter(({ id }) =>
    variants.some((v) => v.rules[id] !== option.rules[id])
    && otherStages.every((v) => v.rules[id] !== option.rules[id])).length;
  return variants.reduce((best, option) => coverage(option) > coverage(best) ? option : best);
}

export function selectEgfrOptions(ctx, candidates, boundsPermitStage, bounds = []) {
  const withRules = (option) => ({ ...option, rules: evaluateEgfrOption(ctx, option.point) });
  const sameDay = candidates.filter((o) => !o.older).map(withRules);
  const outcomeKey = (o) => JSON.stringify([o.stage, ...Object.values(o.rules)]);
  const distinct = new Map();
  for (const o of sameDay) {
    const key = outcomeKey(o);
    if (!distinct.has(key)) distinct.set(key, o);
  }
  const boundsConflict = sameDay.length > 0 && bounds.some((point) => {
    const rules = evaluateEgfrOption(ctx, point);
    return sameDay.some((option) => CHOICE_RULES.some(({ id }) => rules[id] !== option.rules[id]));
  });
  if (sameDay.length > 1 && distinct.size === 1 && boundsPermitStage && !boundsConflict) {
    return { selected: preferredEgfrOption(sameDay), options: [] };
  }
  const byStage = new Map();
  for (const option of distinct.values()) {
    if (!byStage.has(option.stage)) byStage.set(option.stage, []);
    byStage.get(option.stage).push(option);
  }
  const stages = [...byStage.values()].slice(0, 3);
  const selected = new Set(stages.map((variants) =>
    stageRepresentative(variants, stages.filter((group) => group !== variants).flat())));
  for (const o of [...distinct.values(), ...sameDay]) {
    if (selected.size === 3) break;
    selected.add(o);
  }
  const options = sameDay.filter((o) => selected.has(o));
  const older = options.length < 3 ? candidates.find((o) => o.older) : null;
  if (older) options.push(withRules(older));
  return { selected: null, options, boundsConflict };
}

export function evaluateStoppStart(ctx) {
  const results = [];
  for (const r of RULES) {
    let res = null;
    try { res = r.run(ctx); } catch { res = null; }
    if (res) results.push({ id: r.id, ...res });
  }
  return results;
}
