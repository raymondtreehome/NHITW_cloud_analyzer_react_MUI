// 歷次診斷碼整理與流感高風險族群檢核。
//
// 診斷碼來源：西藥用藥、中醫用藥、手術、出院病摘紀錄上的 icd_code（檢驗與影像紀錄無診斷碼）。
// 限制：健保雲端只在有用藥／處置的就醫留下診斷，單純看診沒有開藥的診斷不會出現；
//       每筆紀錄只有主診斷，次診斷不在雲端資料中。
// 檢核結果是「依診斷碼與年齡的提示」，不是公費資格的最終判定（重大傷病、孕產、BMI 等需醫師確認）。

import { obesityThreshold, CHILD_BMI_P95, CHILD_BMI_P95_SOURCE } from './bmi.js';
import { toDayNumber, dayNumberToISO, ageFromRocBirthday } from './util.js';
import { matchFluHighRisk, normalizeIcd, RULESET_VERSION } from './fluRiskRules.js';

const SOURCE_DEFS = [
  { key: 'medication', label: '西藥', date: (r) => r.drug_date, hosp: (r) => r.hosp },
  { key: 'chinesemed', label: '中醫', date: (r) => r.func_date, hosp: (r) => r.hosp },
  { key: 'surgery', label: '手術', date: (r) => r.exe_s_date || r.func_date, hosp: (r) => r.hosp },
  { key: 'discharge', label: '出院', date: (r) => r.out_date || r.in_date, hosp: (r) => r.hosp },
];

function splitHosp(h) {
  const parts = String(h ?? '').split(';');
  return { name: parts[0] || '', visitType: parts[1] || '' };
}

// sources: { medication: [...] | null, chinesemed: ..., ... }（null = 該來源未取得）
export function analyzeDiagnoses({ sources }) {
  const codes = new Map();
  const unavailable = [];
  for (const def of SOURCE_DEFS) {
    const rows = sources[def.key];
    if (rows === null || rows === undefined) { unavailable.push(def.label); continue; }
    const seenVisit = new Set();
    rows.forEach((r, i) => {
      const code = normalizeIcd(r.icd_code);
      if (!code) return;
      const day = toDayNumber(def.date(r));
      const hosp = splitHosp(def.hosp(r));
      const visitKey = `${def.key}|${day}|${hosp.name}|${code}`;
      if (seenVisit.has(visitKey)) return; // 同一次就醫的多筆藥品只算一次
      seenVisit.add(visitKey);
      if (!codes.has(code)) {
        codes.set(code, { code, name: r.icd_cname || '', visits: [], sources: new Set(), hosps: new Set(), risk: matchFluHighRisk(code) });
      }
      const c = codes.get(code);
      if (!c.name && r.icd_cname) c.name = r.icd_cname;
      c.visits.push({ day, date: dayNumberToISO(day), hosp: hosp.name, visitType: hosp.visitType, source: def.label, sourceId: `${def.key}-${r.r ?? i}` });
      c.sources.add(def.label);
      if (hosp.name) c.hosps.add(hosp.name);
    });
  }
  const list = [...codes.values()].map((c) => {
    c.visits.sort((a, b) => (b.day ?? -1) - (a.day ?? -1));
    const days = c.visits.map((v) => v.day).filter((d) => d !== null);
    return {
      code: c.code,
      displayCode: c.code.length > 3 ? `${c.code.slice(0, 3)}.${c.code.slice(3)}` : c.code,
      name: c.name,
      visitCount: new Set(c.visits.map((v) => `${v.day}|${v.hosp}`)).size,
      firstDate: days.length ? dayNumberToISO(Math.min(...days)) : '',
      lastDate: days.length ? dayNumberToISO(Math.max(...days)) : '',
      sources: [...c.sources],
      hosps: [...c.hosps],
      risk: c.risk,
      visits: c.visits,
    };
  }).sort((a, b) => (b.risk ? 1 : 0) - (a.risk ? 1 : 0) || b.lastDate.localeCompare(a.lastDate));
  return { list, unavailable };
}

// 年齡：以報告日計算足歲、足月齡；另依 115 年度疫苗計畫「接種年減出生年」計算
function ages(birthdayRoc, refDate) {
  const a = ageFromRocBirthday(birthdayRoc, refDate);
  return a ? { full: a.years, months: a.months, yearDiff: a.yearDiff } : null;
}

// 輔助提示（非官方代碼表）：目前可能持續使用的免疫抑制劑（ATC L04）
function immunosuppressantHints(med) {
  if (!med) return [];
  return med.products
    .filter((p) => p.status === 'likely_current' && /^L04/.test(p.atc7 || ''))
    .map((p) => `${p.name}（${p.atc7}）`);
}

export function assessFluRisk({ diagnoses, birthday, refDate, med, sex = '' }) {
  const hits = diagnoses.list.filter((d) => d.risk);
  const groups = new Map();
  for (const h of hits) {
    if (!groups.has(h.risk.group)) groups.set(h.risk.group, { group: h.risk.group, system: h.risk.system, codes: [], lastDate: '' });
    const g = groups.get(h.risk.group);
    g.codes.push({ code: h.displayCode, name: h.name, lastDate: h.lastDate, visitCount: h.visitCount, rule: h.risk.rule });
    if (h.lastDate > g.lastDate) g.lastDate = h.lastDate;
  }
  const a = ages(birthday, refDate);
  const criteria = [];
  if (a) {
    if (a.full < 5) criteria.push({ key: 'age_lt5', text: `未滿 5 歲（${a.full} 歲）`, basis: '公費流感抗病毒藥劑使用對象第四項' });
    if (a.full >= 65) criteria.push({ key: 'age_ge65', text: `65 歲以上（${a.full} 歲）`, basis: '公費流感抗病毒藥劑使用對象第四項' });
    if (a.yearDiff >= 50) criteria.push({ key: 'vaccine_ge50', text: `115 年度疫苗計畫 50 歲以上成人（接種年減出生年 ${a.yearDiff}）`, basis: '115 年度流感疫苗接種計畫 參' });
  }
  if (groups.size) {
    criteria.push({ key: 'chronic_icd', text: `具流感高風險慢性疾病診斷碼（${groups.size} 類）`, basis: '代碼一覽表' });
  }
  const immuno = immunosuppressantHints(med);
  return {
    rulesetVersion: RULESET_VERSION,
    age: a,
    criteria,
    groups: [...groups.values()].sort((x, y) => y.lastDate.localeCompare(x.lastDate)),
    hints: immuno.length ? [`目前可能使用免疫抑制劑（ATC L04，輔助提示）：${immuno.join('、')}`] : [],
    manualChecks: [
      '重大傷病（健保卡註記或證明）',
      '孕婦（孕婦健康手冊）或產後兩週內',
      '免疫不全或使用免疫抑制劑（上方提示僅供參考）',
      '罕見疾病（疫苗計畫）',
    ],
    // 肥胖：身高體重需在報告頁輸入；這裡先查好門檻
    obesity: { ageMonths: a ? a.months : null, sex, ...obesityThreshold(a ? a.months : NaN, sex, CHILD_BMI_P95), source: CHILD_BMI_P95_SOURCE },
    incompleteSources: diagnoses.unavailable,
    // 疫苗計畫 50 歲以上屬接種資格，不算「流感重症高風險」
    anyHighRisk: criteria.some((c) => c.key !== 'vaccine_ge50'),
  };
}
