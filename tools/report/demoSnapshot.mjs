// 由原專案示範資料（tests/test_data，非真實病患）組出報告快照，供測試與示範報告使用。
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');

export function readJson(rel) {
  return JSON.parse(fs.readFileSync(path.join(ROOT, rel), 'utf8'));
}

export function buildDemoSnapshot({
  dataFile = 'tests/test_data/Fake_Data_250402.json',
  chronicFile = 'tests/report/fixtures/chronicMed_synthetic.json',
  completedAt = '2025-03-25T09:00:00+08:00',
  overrides = {},
} = {}) {
  const d = readJson(dataFile);
  const chronic = chronicFile ? readJson(chronicFile) : null;
  const t = new Date(completedAt).toISOString();
  const src = (rObject, extra = {}) => ({
    status: Array.isArray(rObject) && rObject.length ? 'success' : 'no_data',
    fetchedAt: t,
    recordCount: Array.isArray(rObject) ? rObject.length : 0,
    ...extra,
  });
  const snap = {
    schemaVersion: 1,
    requestId: 'demo-0001',
    generatedAt: t,
    patient: {
      name: '示範病患', maskedId: 'Z99****999', sex: '男', birthday: '0500101', age: 64, idVerified: true,
    },
    fetch: { startedAt: t, completedAt: t, trigger: 'demo' },
    sources: {
      medication: src(d.medication.rObject),
      chronicMed: chronic ? { status: 'success', fetchedAt: t, recordCount: 1 } : { status: 'no_data', fetchedAt: t, recordCount: 0 },
      labdata: src(d.lab.rObject),
      medDays: src(d.medDays.rObject),
      allergy: src(d.allergy.rObject),
      patientsummary: src(d.patientSummary.rObject),
      chinesemed: src(d.chinesemed.rObject),
      surgery: src(d.surgery.rObject),
      discharge: src(d.discharge.rObject),
    },
    data: {
      medication: { rObject: d.medication.rObject },
      chronicMed: chronic ? { rObject: chronic.rObject } : { rObject: [] },
      labdata: { rObject: d.lab.rObject },
      medDays: { rObject: d.medDays.rObject },
      allergy: { rObject: d.allergy.rObject },
      patientsummary: { rObject: d.patientSummary.rObject },
      chinesemed: { rObject: d.chinesemed.rObject },
      surgery: { rObject: d.surgery.rObject },
      discharge: { rObject: d.discharge.rObject },
    },
  };
  for (const [k, v] of Object.entries(overrides)) snap[k] = typeof v === 'object' && !Array.isArray(v) ? { ...snap[k], ...v } : v;
  return snap;
}

export { ROOT };
