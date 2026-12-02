// 過敏紀錄（健保雲端「過敏紀錄」頁籤，/imu/api/imue0040/imue0040s02/get-data）。
//
// 欄位：upload_d（民國 YYY/MM/DD）、drug_name（以 ; 分隔，可能多個）、sympton_name（; 分隔）、
// allerg_severity_level、hosp（院所;代碼）、drug_ing_code（成分碼）、allerg_drug_group（藥物類別）、
// upload_flag（I／D；D 的意義官方未說明，可能是刪除，保守起見照列並標註）、del_reason、data_type、data_source、occur_date。
// 只有「整個藥名欄都是明確的無過敏詞」（NP、NKDA、無過敏…）且沒有成分碼、類別、症狀時，才另列為「聲明無過敏」；
// 藥名空白但有成分碼、類別或症狀的紀錄照列（藥名標「未填」），不丟棄。
// 輸出欄位為固定白名單；雲端回傳的其他欄位一律不帶出（避免未審核的欄位寫進共用資料夾的報告）。
//
// 雲端只有院所有上傳的過敏才會出現：查無紀錄 ≠ 沒有過敏。

import { redactFreeText } from './util.js';

const NO_ALLERGY = /^(N\.?P\.?|NKDA|NKA|無|無過敏|未過敏|否認過敏|否認|NONE|NIL)$/i;
const BLANK = /^(未記錄|空白|-|—)?$/;

function rocToIso(s) {
  const m = String(s || '').trim().match(/^(\d{2,3})[/-](\d{1,2})[/-](\d{1,2})$/);
  if (!m) return null;
  const p = (n) => String(n).padStart(2, '0');
  return `${Number(m[1]) + 1911}-${p(m[2])}-${p(m[3])}`;
}

function splitList(s) {
  return redactFreeText(String(s || '')).split(/[;；]/).map((x) => x.replace(/\s+/g, ' ').trim()).filter((x) => x && !BLANK.test(x));
}

// 比對用鍵：NFKC（全形轉半形）、大寫、只留英數與中文，例如 "Penicillin G" → "PENICILLING"、"ＡＳＰＩＲＩＮ" → "ASPIRIN"。
// 沒有任何英數或中文時回 ''（呼叫端不得用空鍵比對）。
export function allergyMatchKey(name) {
  return String(name || '').normalize('NFKC').toUpperCase().replace(/[^0-9A-Z\u4e00-\u9fff]+/g, '');
}

// 所有輸出的文字都先去識別（院所自由輸入，可能夾帶證號或憑證）
const str = (v) => (v === null || v === undefined || String(v).trim() === '' ? null : redactFreeText(String(v).trim()));

// records: rObject 陣列；null = 來源沒拿到（失敗／逾時／未授權）
// reason：來源的 reason（例 'not_listed' = 權限清單未列，雲端未提供此頁籤）
export function analyzeAllergies(records, status, reason = null) {
  if (records === null) return { status: status || 'failed', reason, allergies: [], noAllergyDeclarations: [], unrecognizedCount: 0 };
  const allergies = [];
  const noAllergyDeclarations = [];
  let unrecognizedCount = 0; // 有列但看不出任何內容（不可當成查無）
  for (const r of records) {
    if (!r || typeof r !== 'object') { unrecognizedCount += 1; continue; }
    const date = rocToIso(r.upload_d) || str(r.upload_d);
    const hosp = str(String(r.hosp || '').split(';')[0]);
    const names = splitList(r.drug_name);
    const drugs = names.filter((n) => !NO_ALLERGY.test(n));
    const symptoms = splitList(r.sympton_name);
    const severity = str(r.allerg_severity_level);
    const evidence = str(r.drug_ing_code) || str(r.allerg_drug_group) || symptoms.length || severity;
    const flag = str(r.upload_flag);
    const possiblyDeleted = flag === 'D' || str(r.del_reason) !== null;
    if (!drugs.length && !evidence) {
      if (names.length) noAllergyDeclarations.push({ date, hosp, text: names.join('；'), uploadFlag: flag, possiblyDeleted, delReason: str(r.del_reason) });
      else unrecognizedCount += 1;
      continue;
    }
    const nameMissing = drugs.length === 0;
    const shown = nameMissing ? ['（藥名未填）'] : drugs;
    const hospParts = String(r.hosp || '').split(';');
    allergies.push({
      date,
      hosp,
      hospId: str(hospParts[hospParts.length - 1]) && /^\d{10}$/.test(hospParts[hospParts.length - 1].trim()) ? hospParts[hospParts.length - 1].trim() : null,
      occurDate: rocToIso(r.occur_date) || str(r.occur_date),
      drugIngCode: str(r.drug_ing_code),
      drugGroup: str(r.allerg_drug_group),
      uploadFlag: flag,
      possiblyDeleted,
      delReason: str(r.del_reason),
      dataType: str(r.data_type),
      dataSource: str(r.data_source),
      drugNames: shown,
      nameMissing,
      matchKeys: nameMissing ? [] : drugs.map(allergyMatchKey).filter(Boolean),
      drugNameRaw: redactFreeText(String(r.drug_name || '')),
      symptoms,
      severity,
    });
  }
  allergies.sort((a, b) => String(b.date || '').localeCompare(String(a.date || '')));
  return { status: status || (allergies.length || noAllergyDeclarations.length ? 'success' : 'no_data'), reason, allergies, noAllergyDeclarations, unrecognizedCount };
}

// 報告表格用：同一藥名（比對鍵）合併，列出最近日期、筆數、院所、症狀
export function groupAllergies(allergies) {
  const map = new Map();
  for (const a of allergies) {
    a.drugNames.forEach((name) => {
      const key = a.nameMissing ? `?${a.drugIngCode || ''}|${a.drugGroup || ''}` : (allergyMatchKey(name) || `#${name}`);
      const g = map.get(key) || { name, latestDate: null, count: 0, hosps: [], symptoms: [], severities: [], ingCodes: [], groups: [], deletedCount: 0, dFlagCount: 0, delReasonCount: 0 };
      g.count += 1;
      if (a.possiblyDeleted) g.deletedCount += 1;
      if (a.uploadFlag === 'D') g.dFlagCount += 1;
      else if (a.delReason) g.delReasonCount += 1;
      if (a.date && (!g.latestDate || a.date > g.latestDate)) { g.latestDate = a.date; g.name = name; }
      const add = (arr, v) => { if (v && !arr.includes(v)) arr.push(v); };
      add(g.hosps, a.hosp);
      a.symptoms.forEach((x) => add(g.symptoms, x));
      add(g.severities, a.severity);
      add(g.ingCodes, a.drugIngCode);
      add(g.groups, a.drugGroup);
      map.set(key, g);
    });
  }
  return [...map.values()].sort((x, y) => String(y.latestDate || '').localeCompare(String(x.latestDate || '')));
}
