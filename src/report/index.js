// 報告產生器入口：快照 → HTML。純函式（除 WebCrypto 取雜湊外無副作用）。

import { validateSnapshot, evaluateCompleteness, sourceRecords } from './snapshot.js';
import { analyzeMedications } from './medicationAnalysis.js';
import { analyzeLabs, readRiskLabs } from './labAnalysis.js';
import { analyzeControlled } from './controlledDrugs.js';
import { analyzeDiagnoses, assessFluRisk } from './diagnosisAnalysis.js';
import { analyzeAllergies } from './allergyAnalysis.js';
import { assessChildPugh } from './childPugh.js';
import { assessKdigo, assessAscvdStatus, preventInputs } from './riskScores.js';
import { buildContext, evaluateStoppStart, selectEgfrOptions, EVALUATED_IDS } from './stoppRules.js';
import { renderReportHtml } from './htmlReport.js';
import { taipeiYmd, toDayNumber } from './util.js';

export class ReportInputError extends Error {}

export async function generateReport(snapshot, { controlledTable = null, labSettings = {}, medOptions = {}, staleHours = 12, generatorVersion = '' } = {}) {
  const v = validateSnapshot(snapshot);
  if (!v.ok) throw new ReportInputError(`快照格式錯誤：${v.errors.join('；')}`);
  const completeness = evaluateCompleteness(snapshot);
  if (completeness.level === 'unusable') {
    throw new ReportInputError(`資料不可用：${completeness.issues.join('；')}`);
  }
  const refDate = new Date(snapshot.fetch.completedAt);
  const { y, m, d } = taipeiYmd(refDate);
  const refDay = toDayNumber(`${y}/${m}/${d}`);

  const medication = sourceRecords(snapshot, 'medication');
  const chronicStatus = snapshot.sources.chronicMed?.status;
  const chronicMed = chronicStatus === 'success' ? snapshot.data.chronicMed : null;
  const medDaysStatus = snapshot.sources.medDays?.status;
  const medDays = medDaysStatus === 'success' ? snapshot.data.medDays : null;
  const labRecords = sourceRecords(snapshot, 'labdata');

  // null = 來源沒拿到（失敗／未授權／逾時），與「查無資料」([]) 區分
  const med = medication === null ? null : analyzeMedications({ medication, chronicMed, medDays, refDay, options: medOptions });
  if (med && chronicMed === null && chronicStatus !== 'no_data') med.chronicUnavailable = true;
  const lab = labRecords === null ? null : analyzeLabs({ labdata: labRecords, settings: labSettings });
  const ctl = med === null ? null : analyzeControlled({ events: med.events, table: controlledTable, refDay });

  const diagnoses = analyzeDiagnoses({
    sources: Object.fromEntries(['medication', 'chinesemed', 'surgery', 'discharge'].map((k) => [k, sourceRecords(snapshot, k)])),
  });
  const flu = assessFluRisk({ diagnoses, birthday: snapshot.patient.birthday, refDate, med, sex: snapshot.patient.sex });

  const riskLab = readRiskLabs(labRecords);
  // 老人用藥安全：65 歲以上、且有西藥資料
  const context = med && Number.isInteger(snapshot.patient.age) && snapshot.patient.age >= 65
    ? buildContext({ med, diagnoses, lab, age: snapshot.patient.age, refDay }) : null;
  const kdigo = assessKdigo({
    lab: riskLab, refDay, patient: snapshot.patient,
    chooseOptions: (candidates, uacrThresholdDay, boundsPermitStage, bounds) =>
      selectEgfrOptions(context && { ...context, kdigo: { uacrThresholdDay } }, candidates, boundsPermitStage, bounds),
  });
  const risk = {
    kdigo,
    ascvd: assessAscvdStatus({ diagnoses, lab: riskLab, ckd: kdigo, refDay }),
    preventInputs: preventInputs({ patient: snapshot.patient, lab: riskLab, med, diagnoses, kdigo, refDay }),
    childPugh: assessChildPugh({ lab: riskLab, med, diagnoses, refDay }),
  };
  const allergy = analyzeAllergies(sourceRecords(snapshot, 'allergy'), snapshot.sources.allergy?.status, snapshot.sources.allergy?.reason || null);

  let elderly = null;
  if (context) {
    const evaluated = evaluateStoppStart({ ...context, kdigo, egfr: kdigo.egfr });
    elderly = {
      age: snapshot.patient.age,
      results: evaluated.filter((r) => !r.pending),
      pending: evaluated.filter((r) => r.pending),
      evaluatedCount: EVALUATED_IDS.length,
      unknownAtc: context.unknownAtc,
    };
  }

  const html = await renderReportHtml({ snapshot, completeness, med, lab, ctl, diagnoses, flu, risk, elderly, allergy, refDay, staleHours, generatorVersion });
  return {
    html,
    completeness,
    stats: {
      currentMeds: med ? med.counts.likely_current : null,
      labRecords: lab ? lab.rows.length : null,
      controlledRecords: ctl?.available ? ctl.records.length : null,
      diagnosisCodes: diagnoses.list.length,
      fluHighRisk: flu.anyHighRisk,
      allergyCount: allergy.allergies.length,
      elderlyFlags: elderly ? elderly.results.length : null,
    },
  };
}

export { validateSnapshot, evaluateCompleteness } from './snapshot.js';
export { buildReportFileName, sanitizeFileComponent } from './fileNaming.js';
