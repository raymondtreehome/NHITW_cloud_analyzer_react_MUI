// Third-party attribution and MIT license: see THIRD-PARTY-NOTICES.md.
// PREVENT 10 年基礎模型係數（Khan SS et al. Circulation 2024;149:430-449）
// 來源：R 套件 preventr（github.com/martingmayer/preventr，commit 31e742cdd569）R/sysdata.rda 的 base_10yr，原值轉錄。
// 項目順序與原表相同：
//   age: Age per 10 years
//   nonhdl: non-HDL-C per 1 mmol/L
//   hdl: HDL-C per 0.3 mmol/L
//   sbp_lt110: SBP <110 per 20 mmHg
//   sbp_ge110: SBP ≥110 per 20 mmHg
//   dm: Diabetes
//   smoking: Current smoking
//   bmi_lt30: BMI <30, per 5 kg/m2
//   bmi_ge30: BMI 30+, per 5 kg/m2
//   egfr_lt60: eGFR <60, per -15 ml
//   egfr_ge60: eGFR 60+, per -15 ml
//   bptx: Anti-hypertensive use
//   statin: Statin use
//   bptx_sbp: Treated SBP ≥110 mm Hg per 20 mm Hg
//   statin_nonhdl: Treated non-HDL-C
//   age_nonhdl: Age per 10yr * non-HDL-C per 1 mmol/L
//   age_hdl: Age per 10yr * HDL-C per 0.3 mmol/L
//   age_sbp: Age per 10yr * SBP ≥110 mm Hg per 20 mmHg
//   age_dm: Age per 10yr * diabetes
//   age_smoking: Age per 10yr * current smoking
//   age_bmi: Age per 10yr * BMI 30+ per 5 kg/m2
//   age_egfr: Age per 10yr * eGFR <60, per -15 ml
//   const: Constant
export const PREVENT_BASE_10YR = {
  "female_total_cvd": {
    "age": 0.7939329,
    "nonhdl": 0.0305239,
    "hdl": -0.1606857,
    "sbp_lt110": -0.2394003,
    "sbp_ge110": 0.3600781,
    "dm": 0.8667604,
    "smoking": 0.5360739,
    "bmi_lt30": 0.0,
    "bmi_ge30": 0.0,
    "egfr_lt60": 0.6045917,
    "egfr_ge60": 0.0433769,
    "bptx": 0.3151672,
    "statin": -0.1477655,
    "bptx_sbp": -0.0663612,
    "statin_nonhdl": 0.1197879,
    "age_nonhdl": -0.0819715,
    "age_hdl": 0.0306769,
    "age_sbp": -0.0946348,
    "age_dm": -0.27057,
    "age_smoking": -0.078715,
    "age_bmi": 0.0,
    "age_egfr": -0.1637806,
    "const": -3.307728
  },
  "male_total_cvd": {
    "age": 0.7688528,
    "nonhdl": 0.0736174,
    "hdl": -0.0954431,
    "sbp_lt110": -0.4347345,
    "sbp_ge110": 0.3362658,
    "dm": 0.7692857,
    "smoking": 0.4386871,
    "bmi_lt30": 0.0,
    "bmi_ge30": 0.0,
    "egfr_lt60": 0.5378979,
    "egfr_ge60": 0.0164827,
    "bptx": 0.288879,
    "statin": -0.1337349,
    "bptx_sbp": -0.0475924,
    "statin_nonhdl": 0.150273,
    "age_nonhdl": -0.0517874,
    "age_hdl": 0.0191169,
    "age_sbp": -0.1049477,
    "age_dm": -0.2251948,
    "age_smoking": -0.0895067,
    "age_bmi": 0.0,
    "age_egfr": -0.1543702,
    "const": -3.031168
  },
  "female_ascvd": {
    "age": 0.719883,
    "nonhdl": 0.1176967,
    "hdl": -0.151185,
    "sbp_lt110": -0.0835358,
    "sbp_ge110": 0.3592852,
    "dm": 0.8348585,
    "smoking": 0.4831078,
    "bmi_lt30": 0.0,
    "bmi_ge30": 0.0,
    "egfr_lt60": 0.4864619,
    "egfr_ge60": 0.0397779,
    "bptx": 0.2265309,
    "statin": -0.0592374,
    "bptx_sbp": -0.0395762,
    "statin_nonhdl": 0.0844423,
    "age_nonhdl": -0.0567839,
    "age_hdl": 0.0325692,
    "age_sbp": -0.1035985,
    "age_dm": -0.2417542,
    "age_smoking": -0.0791142,
    "age_bmi": 0.0,
    "age_egfr": -0.1671492,
    "const": -3.819975
  },
  "male_ascvd": {
    "age": 0.7099847,
    "nonhdl": 0.1658663,
    "hdl": -0.1144285,
    "sbp_lt110": -0.2837212,
    "sbp_ge110": 0.3239977,
    "dm": 0.7189597,
    "smoking": 0.3956973,
    "bmi_lt30": 0.0,
    "bmi_ge30": 0.0,
    "egfr_lt60": 0.3690075,
    "egfr_ge60": 0.0203619,
    "bptx": 0.2036522,
    "statin": -0.0865581,
    "bptx_sbp": -0.0322916,
    "statin_nonhdl": 0.114563,
    "age_nonhdl": -0.0300005,
    "age_hdl": 0.0232747,
    "age_sbp": -0.0927024,
    "age_dm": -0.2018525,
    "age_smoking": -0.0970527,
    "age_bmi": 0.0,
    "age_egfr": -0.1217081,
    "const": -3.500655
  },
  "female_heart_failure": {
    "age": 0.8998235,
    "nonhdl": 0.0,
    "hdl": 0.0,
    "sbp_lt110": -0.4559771,
    "sbp_ge110": 0.3576505,
    "dm": 1.038346,
    "smoking": 0.583916,
    "bmi_lt30": -0.0072294,
    "bmi_ge30": 0.2997706,
    "egfr_lt60": 0.7451638,
    "egfr_ge60": 0.0557087,
    "bptx": 0.3534442,
    "statin": 0.0,
    "bptx_sbp": -0.0981511,
    "statin_nonhdl": 0.0,
    "age_nonhdl": 0.0,
    "age_hdl": 0.0,
    "age_sbp": -0.0946663,
    "age_dm": -0.3581041,
    "age_smoking": -0.1159453,
    "age_bmi": -0.003878,
    "age_egfr": -0.1884289,
    "const": -4.310409
  },
  "male_heart_failure": {
    "age": 0.8972642,
    "nonhdl": 0.0,
    "hdl": 0.0,
    "sbp_lt110": -0.6811466,
    "sbp_ge110": 0.3634461,
    "dm": 0.923776,
    "smoking": 0.5023736,
    "bmi_lt30": -0.0485841,
    "bmi_ge30": 0.3726929,
    "egfr_lt60": 0.6926917,
    "egfr_ge60": 0.0251827,
    "bptx": 0.2980922,
    "statin": 0.0,
    "bptx_sbp": -0.0497731,
    "statin_nonhdl": 0.0,
    "age_nonhdl": 0.0,
    "age_hdl": 0.0,
    "age_sbp": -0.1289201,
    "age_dm": -0.3040924,
    "age_smoking": -0.1401688,
    "age_bmi": 0.0068126,
    "age_egfr": -0.1797778,
    "const": -3.946391
  }
};
