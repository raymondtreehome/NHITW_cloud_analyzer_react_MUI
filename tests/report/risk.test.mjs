// 心血管與腎臟風險：PREVENT、KDIGO、ASCVD 狀態
import test from 'node:test';
import assert from 'node:assert/strict';
import { prevent10 } from '../../src/report/prevent.js';
import { gStage, aStage, kdigoRisk, assessKdigo, assessAscvdStatus } from '../../src/report/riskScores.js';
import { analyzeDiagnoses } from '../../src/report/diagnosisAnalysis.js';
import { generateReport } from '../../src/report/index.js';
import { REPORT_SCRIPT } from '../../src/report/reportScript.js';
import { buildDemoSnapshot } from '../../tools/report/demoSnapshot.mjs';

test('PREVENT：與 preventr 官方測試案例一致', () => {
  const base = { age: 50, sbp: 160, bpTx: true, tcMgDl: 200, hdlMgDl: 45, statin: false, dm: true, smoking: false, egfr: 90, bmi: 35 };
  const f = prevent10({ ...base, sex: 'female' });
  assert.deepEqual([f.totalCvd, f.ascvd, f.heartFailure], [0.147, 0.092, 0.081]);
  const m = prevent10({ ...base, sex: 'male' });
  assert.deepEqual([m.totalCvd, m.ascvd, m.heartFailure], [0.163, 0.102, 0.106]);
  const m59 = prevent10({ sex: 'male', age: 59, sbp: 148, bpTx: false, tcMgDl: 200, hdlMgDl: 60, statin: true, dm: false, smoking: true, egfr: 67 });
  assert.deepEqual([m59.totalCvd, m59.ascvd, m59.heartFailure], [0.099, 0.062, null]);
});

test('PREVENT：缺值與超出範圍不計算', () => {
  const r = prevent10({ sex: 'male', age: 85, sbp: NaN, tcMgDl: 200, hdlMgDl: 45, egfr: 90, dm: false, bpTx: false, statin: false, smoking: null });
  assert.equal(r.ok, false);
  assert.ok(r.errors.some((e) => /年齡 85 超出/.test(e)));
  assert.ok(r.errors.some((e) => /收縮壓未填/.test(e)));
  assert.ok(r.errors.some((e) => /抽菸未選/.test(e)));
});

test('報告內嵌腳本的 PREVENT 與 Node 版本相同', () => {
  const fnSrc = REPORT_SCRIPT.match(/var computePrevent = (function[\s\S]*?\n\s*\});\n\s*var pvBtn/);
  assert.ok(fnSrc, '找不到嵌入的 computePrevent');
  const coef = JSON.parse(REPORT_SCRIPT.match(/var PREVENT_COEF = (\{.*?\});/)[1]);
  const fn = new Function(`return (${fnSrc[1]});`)();
  const input = { sex: 'female', age: 50, sbp: 160, bpTx: true, tcMgDl: 200, hdlMgDl: 45, statin: false, dm: true, smoking: false, egfr: 90, bmi: 35 };
  assert.deepEqual(fn(input, coef), prevent10(input));
});

test('KDIGO：G／A 切點與熱圖', () => {
  assert.deepEqual([90, 89.9, 60, 59, 45, 44, 30, 29, 15, 14.9].map(gStage), ['G1', 'G2', 'G2', 'G3a', 'G3a', 'G3b', 'G3b', 'G4', 'G4', 'G5']);
  assert.deepEqual([29.9, 30, 300, 300.1].map(aStage), ['A1', 'A2', 'A2', 'A3']);
  assert.equal(kdigoRisk('G2', 'A1'), 'low');
  assert.equal(kdigoRisk('G3a', 'A1'), 'moderate');
  assert.equal(kdigoRisk('G3b', 'A2'), 'very_high');
  assert.equal(kdigoRisk('G4', 'A1'), 'very_high');
  assert.equal(kdigoRisk('G3a', null), null);
});

function labRow(date, abbr, itemName, value, unit, orderCode) {
  return { date, day: Math.floor(Date.parse(date) / 86400000), abbr, itemName, value: String(value), unit, orderCode, hosp: 'A', multiple: false };
}

test('KDIGO：優先健保署 eGFR、UACR mg/mmol 換算、持續性判斷、UPCR 替代', () => {
  const lab = { rows: [
    labRow('2025-03-01', 'eGFR', 'eGFR', 50, 'ml/min', '09015C'),
    labRow('2025-03-01', 'eGFR(健保署)', 'eGFR', 48, 'ml/min', '09015C'),
    labRow('2024-10-01', 'eGFR(健保署)', 'eGFR', 55, 'ml/min', '09015C'),
    labRow('2025-03-01', 'UACR', 'U-ACR', 5, 'mg/mmol', '12111C'),
  ] };
  const k = assessKdigo({ lab, refDay: Math.floor(Date.parse('2025-03-25') / 86400000) });
  assert.equal(k.egfr.value, 48);
  assert.equal(k.egfr.source, '健保署計算');
  assert.equal(k.gStage, 'G3a');
  assert.equal(k.albuminuria.value, 44.2);
  assert.equal(k.aStage, 'A2');
  assert.equal(k.risk, 'high');
  assert.equal(k.chronic, 'yes');
  const k2 = assessKdigo({ lab: { rows: [labRow('2025-03-01', 'eGFR', 'eGFR', 70, 'mL/min', '09015C'), labRow('2025-03-01', 'UPCR', 'UPCR', 600, 'mg/g', '09040C')] } });
  assert.equal(k2.aStage, 'A3');
  assert.equal(k2.albuminuria.source, 'UPCR');
  assert.equal(k2.chronic, 'not_shown');
  const k3 = assessKdigo({ lab: { rows: [labRow('2025-03-01', 'UACR', 'UACR', 10, 'mg/dL', '12111C')] } });
  assert.equal(k3.aStage, null); // 單位無法換算不猜
});

function dx(rows) {
  return analyzeDiagnoses({ sources: { medication: rows.map(([code, date]) => ({ icd_code: code, icd_cname: code, drug_date: date, hosp: 'A;門診;1' })), chinesemed: [], surgery: [], discharge: [] } });
}

test('ASCVD：臨床 ASCVD → 次級預防；糖尿病／LDL≥190 列為高風險狀態', () => {
  const s = assessAscvdStatus({ diagnoses: dx([['I251', '2024/01/01']]), lab: { rows: [] }, ckd: null });
  assert.equal(s.secondaryPrevention, true);
  assert.equal(s.established[0].key, 'coronary');
  const s2 = assessAscvdStatus({ diagnoses: dx([['E119', '2024/01/01'], ['I10', '2024/01/01']]), lab: { rows: [labRow('2025-01-01', 'LDL', 'LDL-C', 195, 'mg/dL', '09044C')] }, ckd: { egfrStatus: 'confirmed', egfrDate: '2025-01-01', gStage: 'G3b', egfr: { value: 40 }, chronic: 'yes' } });
  assert.equal(s2.secondaryPrevention, false);
  assert.deepEqual(s2.other.map((x) => x.key).sort(), ['ckd', 'diabetes', 'ldl190']);
});

test('報告與 nhitw-data 含心腎風險', async () => {
  const { html } = await generateReport(buildDemoSnapshot(), {});
  assert.match(html, /id="risk"/);
  assert.match(html, /id="pv-calc"/);
  const d = JSON.parse(html.match(/<script type="application\/json" id="nhitw-data">([\s\S]*?)<\/script>/)[1]);
  assert.equal(d.risk.kdigo.gStage, 'G3a');
  assert.equal(d.risk.ascvd.secondaryPrevention, false);
  assert.equal(d.risk.preventInputs.sex, 'male');
  assert.equal(d.risk.preventInputs.sbp, null);
});
