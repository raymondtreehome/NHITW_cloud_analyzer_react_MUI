// Third-party source and reuse terms: see THIRD-PARTY-NOTICES.md.
// BMI 與「肥胖之類流感患者」檢核（公費流感抗病毒藥劑使用對象）。
//
// 條件（疾病管制署〈公費流感抗病毒藥劑使用對象一覽表〉114 年 8 月 1 日起版）：
//   「肥胖之類流感患者(BMI≧30或未滿18歲兒童青少年BMI超過同齡第95百分位)」
// 第 95 百分位表：同一覽表附件「未滿 18 歲兒童青少年 BMI 第 95 百分位一覽表」，
//   註明「以兒童及青少年生長身體質量指數（BMI）建議值(衛福部 102 年 6 月 11 日公布)肥胖為依據」。
//   下表逐字轉錄附件，並與衛福部原表「肥胖 BMI≧」欄逐列比對一致（2026-11-29）。
// 年紀欄每半歲一列：取「不超過實際年齡的最近一列」（例 12 歲 8 個月 → 12.5 列）。
// 衛福部原表肥胖欄為「BMI≧」，故以 ≧ 判定。
//
// 身高體重由醫師在報告頁輸入（雲端沒有）；計算函式會以 toString() 嵌入報告頁面，函式內不可引用外部變數。

export const CHILD_BMI_P95_SOURCE = '疾病管制署〈公費流感抗病毒藥劑使用對象一覽表〉（114年8月1日起）附件：未滿18歲兒童青少年BMI第95百分位一覽表（依衛福部102年6月11日公布兒童及青少年生長身體質量指數建議值之肥胖值）';

// [年紀, 男, 女]
export const CHILD_BMI_P95 = Object.freeze([
  [0.0, 15.8, 15.5], [0.5, 19.9, 19.6], [1.0, 19.2, 19.0], [1.5, 18.5, 18.2], [2.0, 18.3, 18.1], [2.5, 18.0, 17.9],
  [3.0, 17.8, 17.8], [3.5, 17.7, 17.8], [4.0, 17.6, 17.9], [4.5, 17.6, 18.0], [5.0, 17.7, 18.1], [5.5, 18.0, 18.3],
  [6.0, 18.5, 18.8], [6.5, 19.2, 19.2], [7.0, 20.3, 19.6], [7.5, 21.2, 20.3], [8.0, 21.6, 20.7], [8.5, 22.0, 21.0],
  [9.0, 22.3, 21.3], [9.5, 22.5, 21.6], [10, 22.7, 22.0], [10.5, 22.9, 22.3], [11, 23.2, 22.7], [11.5, 23.5, 23.1],
  [12, 23.9, 23.5], [12.5, 24.2, 23.9], [13, 24.5, 24.3], [13.5, 24.8, 24.6], [14, 25.0, 24.9], [14.5, 25.2, 25.1],
  [15, 25.4, 25.2], [15.5, 25.5, 25.3], [16, 25.6, 25.3], [16.5, 25.6, 25.3], [17, 25.6, 25.3], [17.5, 25.6, 25.3],
]);

// heightCm、weightKg → BMI（完整精度；顯示時才四捨五入到一位）；不合理數值回 null
export function bmiFromHeightWeight(heightCm, weightKg) {
  if (typeof heightCm !== 'number' || typeof weightKg !== 'number' || isNaN(heightCm) || isNaN(weightKg)) return null;
  if (heightCm < 30 || heightCm > 250 || weightKg < 1 || weightKg > 350) return null;
  var m = heightCm / 100;
  return weightKg / (m * m);
}

// 判定：BMI≧30 不論年齡都符合；未滿 18 歲（或年齡不明）另以同齡第 95 百分位（childThreshold）判定。
// isChild：true = 未滿 18 歲或年齡不明（不能排除兒童條件）；false = 確定 18 歲以上。
// 比較時容許 1e-9 的浮點誤差（160 cm、76.8 kg 算出 29.999999999999993 應視為 30）。
// 回傳 { obese: true|false|null, by: 'bmi30'|'child_p95'|null }；null = 無法判定
export function judgeObesity(bmi, isChild, childThreshold) {
  var EPS = 1e-9;
  if (typeof bmi !== 'number' || isNaN(bmi)) return { obese: null, by: null };
  if (bmi >= 30 - EPS) return { obese: true, by: 'bmi30' };
  if (!isChild) return { obese: false, by: null };
  if (typeof childThreshold !== 'number' || isNaN(childThreshold)) return { obese: null, by: null };
  return bmi >= childThreshold - EPS ? { obese: true, by: 'child_p95' } : { obese: false, by: null };
}

// ageMonths：足月齡；sex：'男'／'女'；table：CHILD_BMI_P95
// 回傳 { rule: 'adult'|'child_p95'|null, threshold, row, error }
export function obesityThreshold(ageMonths, sex, table) {
  if (typeof ageMonths !== 'number' || isNaN(ageMonths) || ageMonths < 0) return { rule: null, threshold: null, row: null, error: '年齡不明' };
  if (ageMonths >= 216) return { rule: 'adult', threshold: 30, row: null, error: null };
  var col = sex === '男' ? 1 : (sex === '女' ? 2 : 0);
  if (!col) return { rule: 'child_p95', threshold: null, row: null, error: '性別不明，無法查兒童第 95 百分位' };
  var row = null;
  for (var i = 0; i < table.length; i++) if (table[i][0] * 12 <= ageMonths) row = table[i];
  return { rule: 'child_p95', threshold: row[col], row: row[0], error: null };
}

export function assessObesity({ heightCm, weightKg, ageMonths, sex }) {
  const bmi = bmiFromHeightWeight(heightCm, weightKg);
  const t = obesityThreshold(ageMonths, sex, CHILD_BMI_P95);
  const j = judgeObesity(bmi === null ? NaN : bmi, t.rule !== 'adult', t.rule === 'child_p95' && t.threshold !== null ? t.threshold : NaN);
  return { bmi, ...t, ...j };
}
