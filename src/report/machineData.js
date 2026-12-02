// 報告內嵌的機器可讀資料（<script type="application/json" id="nhitw-data">）。
// 規格文件：docs/report/NHITW-DATA-SCHEMA.md。欄位直接取自報告的分析結果，與畫面一致。
// 不放完整身分證字號、健保雲端 token；姓名、生日等個資與 HTML 本身相同層級。

import { labResultText, parseRocBirthday } from './util.js';

export const MACHINE_DATA_SCHEMA_VERSION = 1;

// 民國生日固定 7 碼（YYYMMDD，左補 0）；不合曆法回傳 ''
export function normalizeRocBirthday(value) {
  return parseRocBirthday(value)?.roc7 || '';
}

function pick(obj, keys) {
  const out = {};
  for (const k of keys) out[k] = obj?.[k] ?? null;
  return out;
}

const labOut = (x) => (x ? pick(x, ['value', 'op', 'raw', 'unit', 'itemName', 'date', 'hosp', 'ageDays', 'issue', 'labSelection']) : null);
const elderlyRuleOut = (r) => ({ id: r.id, drugs: r.drugs, evidence: r.evidence, dxBased: r.evidence.some((e) => e.startsWith('〔診斷碼〕')),
  ...(r.labSelections?.length ? { labSelections: r.labSelections } : {}),
});
const labPointOut = (p) => ({ ...pick(p, ['status', 'reference', 'hosp', 'method']), value: labResultText(p.value) });

export function buildMachineData({ snapshot, completeness, med, lab, ctl, flu, risk = null, elderly = null, allergy = null, generatorVersion = '' }) {
  const p = snapshot.patient;
  const sources = {};
  for (const [k, v] of Object.entries(snapshot.sources || {})) {
    sources[k] = { status: v.status, reason: v.reason || null, recordCount: v.recordCount ?? 0, fetchedAt: v.fetchedAt || null, httpStatus: v.httpStatus ?? null };
  }
  return {
    schema: 'nhitw-data',
    schemaVersion: MACHINE_DATA_SCHEMA_VERSION,
    requestId: snapshot.requestId,
    generatorVersion: generatorVersion || null,
    generatedAt: snapshot.generatedAt,
    patient: {
      name: p.name || '',
      sex: p.sex === '男' || p.sex === '女' ? p.sex : '',
      // 晚於擷取日（年齡算不出來）的生日不輸出，避免讀取端拿來比對
      birthday: p.age === null || p.age === undefined ? '' : normalizeRocBirthday(p.birthday),
      age: Number.isInteger(p.age) ? p.age : null,
      maskedId: p.maskedId || '',
    },
    fetch: { startedAt: snapshot.fetch.startedAt, completedAt: snapshot.fetch.completedAt },
    completeness: { level: completeness.level, issues: completeness.issues },
    sources,
    products: med ? med.products.map((x) => ({
      drugCode: x.drugCode,
      name: x.name,
      ingredient: x.ingredient,
      atc7: x.atc7,
      atc5Name: x.atc5Name,
      strength: x.strength,
      form: x.form,
      formClass: x.formClass,
      release: x.release,
      status: x.status,
      longTerm: x.longTerm,
      supplyEnd: x.supplyEndText || null,
      gapDays: x.gapDays,
      lastPrescribeDate: x.lastPrescribeDate || null,
      lastPrescribeHosp: x.lastPrescribeHosp || null,
      lastPrescribeHospId: x.lastPrescribeHospId || null,
      lastDispenseDate: x.lastDispenseDate || null,
      lastDispenseHosp: x.lastDispenseHosp || null,
      lastDispenseHospId: x.lastDispenseHospId || null,
      latest: pick(x.latest, ['date', 'hosp', 'visitType', 'kind', 'frequency', 'days', 'qty']),
      chronic: x.chronic.map((c) => pick(c, ['issueDate', 'prescriberHosp', 'overdue', 'totalFills', 'pickedCount', 'remainingFills', 'prescriptionCoverageEnd'])),
      medDays: x.medDays.map((m) => pick(m, ['remainingDays', 'endDate', 'groupCode'])),
      reasons: x.reasons,
      notes: x.notes,
      sourceIds: x.sourceIds,
    })) : null,
    events: med ? med.events.map((e) => ({
      id: e.id,
      source: e.source,
      kind: e.kind,
      date: e.dateText || null,
      drugCode: e.drugCode,
      name: e.name,
      ingredient: e.ingredient,
      atc7: e.atc7,
      frequency: e.frequency,
      days: e.days,
      qty: e.qty,
      hosp: e.hospName,
      hospId: e.hospId || null,
      visitType: e.visitType,
      icdCode: e.icdCode,
      icdName: e.icdName,
      chronic: e.chronic ? { seq: e.chronic.seq, total: e.chronic.total } : null,
    })) : null,
    controlled: ctl ? {
      available: ctl.available,
      reason: ctl.reason || null,
      table: ctl.tableInfo ? pick(ctl.tableInfo, ['source', 'version', 'demo']) : null,
      summary: (ctl.summary || []).map((s) => ({ ...pick(s, ['drugCode', 'name', 'level', 'latestDate', 'firstDate']), windows: s.windows })),
      records: (ctl.records || []).map((r) => pick(r, ['drugCode', 'level', 'licenceNo', 'dateText', 'prescribeDate', 'prescribeHosp', 'dispenseDate', 'dispenseHosp', 'qty', 'days', 'frequency'])),
      unknown: (ctl.unknown || []).map((u) => pick(u, ['drugCode', 'name', 'reason'])),
    } : null,
    labs: lab ? [...lab.priority, ...lab.others].map((s) => ({
      orderCode: s.orderCode,
      itemName: s.itemName,
      abbr: s.abbr,
      unit: s.unit,
      group: s.group || null,
      latest: {
        ...pick(s.latest, ['date', 'status', 'reference']),
        value: s.latest.values ? null : labResultText(s.latest.value),
        ...(s.latest.values ? { values: s.latest.values.map(labPointOut) } : {}),
      },
      previous: s.previous ? { date: s.previous.date, value: labResultText(s.previous.value) } : null,
      points: s.points.map((p) => ({ date: p.date, ...labPointOut(p) })),
      count: s.count,
    })) : null,
    risk: risk ? {
      kdigo: pick(risk.kdigo, ['egfr', 'egfrComparison', 'egfrAlternatives', 'egfrStatus', 'egfrDate', 'egfrRawValues', 'egfrIssue', 'options', 'albuminuria', 'albuminuriaIssue', 'gStage', 'aStage', 'risk', 'meetsCkdByLab', 'chronic', 'chronicEvidence', 'chronicLabSelection', 'notes']),
      ascvd: {
        secondaryPrevention: risk.ascvd.secondaryPrevention,
        incompleteSources: risk.ascvd.incompleteSources,
        established: risk.ascvd.established.map((x) => ({ key: x.key, label: x.label, basis: 'dx', codes: x.evidence.map((e) => e.code) })),
        basis: 'dx',
        other: risk.ascvd.other.map((x) => ({
          key: x.key, label: x.label, basis: x.basis,
          ...(x.status ? { status: x.status, date: x.date } : {}),
          ...(x.source ? { source: x.source } : {}),
          ...(x.labSelection ? { labSelection: x.labSelection } : {}),
        })),
      },
      preventInputs: Object.fromEntries(Object.entries(risk.preventInputs).map(([k, v]) => [k, v.value])),
      preventInputBasis: Object.fromEntries(Object.entries(risk.preventInputs).filter(([, v]) => v.basis).map(([k, v]) => [k, v.basis])),
      preventLabSelections: Object.fromEntries(Object.entries(risk.preventInputs).filter(([, v]) => v.labSelection).map(([k, v]) => [k, v.labSelection])),
      childPugh: risk.childPugh ? {
        estimatedScore: risk.childPugh.estimatedScore,
        estimatedClass: risk.childPugh.estimatedClass,
        dxDependent: risk.childPugh.dxDependent,
        scoreRange: risk.childPugh.scoreRange,
        classRange: risk.childPugh.classRange,
        labsComplete: risk.childPugh.labsComplete,
        labUnavailable: risk.childPugh.labUnavailable,
        labPoints: risk.childPugh.labPoints,
        encephalopathyPoints: risk.childPugh.encephalopathyPoints,
        assumptions: risk.childPugh.assumptions,
        // 檢驗物件只輸出文件列出的欄位（不含內部用的 factor／prefill）
        bilirubinMgDl: labOut(risk.childPugh.bilirubin),
        albuminGDl: labOut(risk.childPugh.albumin),
        inr: labOut(risk.childPugh.inr),
        staleLabs: risk.childPugh.staleLabs,
        labIssues: risk.childPugh.labIssues,
        ascites: { estimate: risk.childPugh.ascites.estimate, basis: risk.childPugh.ascites.basis, codes: risk.childPugh.ascites.dx.map((d) => d.code), meds: risk.childPugh.ascites.meds },
        biliary: { value: risk.childPugh.biliary.value, basis: risk.childPugh.biliary.basis, codes: risk.childPugh.biliary.dx.map((d) => d.code), hintCodes: risk.childPugh.biliary.hintDx.map((d) => d.code) },
        cirrhosisDxCodes: risk.childPugh.cirrhosisDx.map((d) => d.code),
      } : null,
    } : null,
    allergy: allergy ? {
      status: allergy.status,
      reason: allergy.reason || null,
      unrecognizedCount: allergy.unrecognizedCount || 0,
      records: allergy.allergies.map((a) => pick(a, ['date', 'hosp', 'hospId', 'drugNames', 'nameMissing', 'matchKeys', 'drugNameRaw', 'drugIngCode', 'drugGroup', 'symptoms', 'severity', 'occurDate', 'uploadFlag', 'possiblyDeleted', 'delReason', 'dataType', 'dataSource'])),
      noAllergyDeclarations: allergy.noAllergyDeclarations,
    } : null,
    elderly: elderly ? {
      criteria: 'STOPP/START v3 (CC BY 4.0)',
      evaluatedCount: elderly.evaluatedCount,
      results: elderly.results.map(elderlyRuleOut),
      pending: (elderly.pending || []).map(elderlyRuleOut),
      unknownAtc: elderly.unknownAtc,
    } : null,
    fluRisk: flu ? {
      anyHighRisk: flu.anyHighRisk,
      rulesetVersion: flu.rulesetVersion,
      criteria: flu.criteria.map((c) => pick(c, ['key', 'text'])),
      groups: flu.groups.map((g) => ({ group: g.group, codes: g.codes.map((c) => c.code) })),
      manualChecks: flu.manualChecks,
      obesity: flu.obesity ? pick(flu.obesity, ['ageMonths', 'sex', 'rule', 'threshold', 'row', 'error']) : null,
    } : null,
  };
}

// 放進 <script type="application/json"> 的安全序列化：跳脫 < > & 與 U+2028/2029，資料無法跳出標籤
export function serializeForScriptTag(obj) {
  return JSON.stringify(obj)
    .replace(/</g, '\\u003c')
    .replace(/>/g, '\\u003e')
    .replace(/&/g, '\\u0026')
    .replace(/\u2028/g, '\\u2028')
    .replace(/\u2029/g, '\\u2029');
}
