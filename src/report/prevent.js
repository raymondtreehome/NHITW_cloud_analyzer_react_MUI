// AHA PREVENT 10 年風險（基礎模型）。公式依 preventr 套件 estimate_risk.R 的 prep_terms／run_models：
//   age=(age-55)/10；non-HDL=(TC-HDL)*0.02586-3.5（mmol/L）；HDL=(HDL*0.02586-1.3)/0.3；
//   SBP 分段於 110：(min(SBP,110)-110)/20、(max(SBP,110)-130)/20；BMI 分段於 30；
//   eGFR 分段於 60：(min(eGFR,60)-60)/-15、(max(eGFR,60)-90)/-15；含治療與年齡交互作用項；
//   risk = exp(x)/(1+exp(x))。
// 適用：30–79 歲、無已知心血管疾病。輸入範圍依 preventr helpers.R。
// 注意：本函式會以 Function.prototype.toString 嵌入報告的內嵌腳本，必須自給自足（不可引用模組內其他名稱）。

import { PREVENT_BASE_10YR } from './preventCoefficients.js';

export const PREVENT_RANGES = Object.freeze({
  age: [30, 79], sbp: [90, 180], tc: [130, 320], hdl: [20, 100], egfr: [15, 140], bmi: [18.5, 39.9],
});

// input：{ sex:'female'|'male', age, tcMgDl, hdlMgDl, sbp, egfr, dm, smoking, bpTx, statin, bmi? }
// 回傳 { ok, totalCvd, ascvd, heartFailure|null, errors[] }（風險為 0–1，四捨五入至小數 3 位）
export function computePrevent(input, coef) {
  var r = { age: [30, 79], sbp: [90, 180], tc: [130, 320], hdl: [20, 100], egfr: [15, 140], bmi: [18.5, 39.9] };
  var names = { age: '年齡', sbp: '收縮壓', tc: '總膽固醇', hdl: 'HDL-C', egfr: 'eGFR', bmi: 'BMI' };
  var vals = { age: input.age, sbp: input.sbp, tc: input.tcMgDl, hdl: input.hdlMgDl, egfr: input.egfr };
  var errors = [];
  if (input.sex !== 'female' && input.sex !== 'male') errors.push('性別未指定');
  for (var k in vals) {
    var v = vals[k];
    if (typeof v !== 'number' || !isFinite(v)) errors.push(names[k] + '未填');
    else if (v < r[k][0] || v > r[k][1]) errors.push(names[k] + ' ' + v + ' 超出適用範圍 ' + r[k][0] + '–' + r[k][1]);
  }
  ['dm', 'smoking', 'bpTx', 'statin'].forEach(function (b) {
    if (input[b] !== true && input[b] !== false) errors.push({ dm: '糖尿病', smoking: '抽菸', bpTx: '降血壓藥', statin: 'statin' }[b] + '未選');
  });
  var notes = [];
  var hasBmi = typeof input.bmi === 'number' && isFinite(input.bmi);
  // BMI 只用於心衰竭模型：超出範圍時只有心衰竭不算，整體心血管與 ASCVD 照算
  if (hasBmi && (input.bmi < r.bmi[0] || input.bmi > r.bmi[1])) { notes.push('BMI ' + (Math.round(input.bmi * 10) / 10) + ' 超出心衰竭模型適用範圍 18.5–39.9，心衰竭未計算'); hasBmi = false; }
  if (errors.length) return { ok: false, errors: errors, notes: notes, totalCvd: null, ascvd: null, heartFailure: null };

  var age = (input.age - 55) / 10;
  var nonhdl = (input.tcMgDl - input.hdlMgDl) * 0.02586 - 3.5;
  var hdl = (input.hdlMgDl * 0.02586 - 1.3) / 0.3;
  var sbpLt = (Math.min(input.sbp, 110) - 110) / 20;
  var sbpGe = (Math.max(input.sbp, 110) - 130) / 20;
  var bmiLt = hasBmi ? (Math.min(input.bmi, 30) - 25) / 5 : 0;
  var bmiGe = hasBmi ? (Math.max(input.bmi, 30) - 30) / 5 : 0;
  var egfrLt = (Math.min(input.egfr, 60) - 60) / -15;
  var egfrGe = (Math.max(input.egfr, 60) - 90) / -15;
  var dm = input.dm ? 1 : 0;
  var smk = input.smoking ? 1 : 0;
  var tx = input.bpTx ? 1 : 0;
  var st = input.statin ? 1 : 0;
  var terms = {
    age: age, nonhdl: nonhdl, hdl: hdl, sbp_lt110: sbpLt, sbp_ge110: sbpGe, dm: dm, smoking: smk,
    bmi_lt30: bmiLt, bmi_ge30: bmiGe, egfr_lt60: egfrLt, egfr_ge60: egfrGe, bptx: tx, statin: st,
    bptx_sbp: tx * sbpGe, statin_nonhdl: st * nonhdl, age_nonhdl: age * nonhdl, age_hdl: age * hdl,
    age_sbp: age * sbpGe, age_dm: age * dm, age_smoking: age * smk, age_bmi: age * bmiGe, age_egfr: age * egfrLt, const: 1,
  };
  function risk(model) {
    var c = coef[input.sex + '_' + model];
    var x = 0;
    for (var t in terms) x += (c[t] || 0) * terms[t];
    var p = Math.exp(x) / (1 + Math.exp(x));
    return Math.round(p * 1000) / 1000;
  }
  return { ok: true, errors: [], notes: notes, totalCvd: risk('total_cvd'), ascvd: risk('ascvd'), heartFailure: hasBmi ? risk('heart_failure') : null };
}

export function prevent10(input) {
  return computePrevent(input, PREVENT_BASE_10YR);
}

export { PREVENT_BASE_10YR };
