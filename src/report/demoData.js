// 合成測試資料（非真實病患）：沒有健保雲端環境時，用來測試「瀏覽器產生 HTML → Native Messaging → 寫入 → 開啟」。
// 日期以今天為基準往回推，讓用藥狀態、管制藥期間篩選、檢驗趨勢都有內容。

function ymd(now, daysAgo) {
  const d = new Date(now);
  d.setDate(d.getDate() - daysAgo);
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}/${p(d.getMonth() + 1)}/${p(d.getDate())}`;
}

export function buildDemoSnapshot(now = new Date()) {
  const dateAgo = (daysAgo) => ymd(now, daysAgo);
  const roc = (daysAgo) => dateAgo(daysAgo).replace(/^\d{4}/, (year) => String(Number(year) - 1911));
  let r = 0;
  const med = (daysAgo, code, name, ing, atc, atcName, fre, day, qty, hosp, icd, icdName) => ({
    r: ++r, hosp, drug_code: code, drug_ename: name, drug_ing_name: ing, drug_atc7_code: atc, drug_atc5_name: atcName,
    drug_date: dateAgo(daysAgo), drug_fre: fre, day, qty, drug_left: 0, icd_code: icd, icd_cname: icdName,
  });
  const clinic = '測試診所;門診;0000000001';
  const pharmacy = '測試藥局;藥局;0000000002';
  const medication = [];
  for (const d of [5, 33, 61, 89]) {
    medication.push(med(d, 'AC585341G0', 'Metformin F.C. Tablets 500mg "TEST"', 'Metformin Hcl', 'A10BA02', 'Biguanides', 'BID', 28, 56, clinic, 'E1121', '第二型糖尿病，伴有糖尿病的腎臟病變'));
    medication.push(med(d, 'AB48089100', 'DIAMIN MR TABLETS 30MG (GLICLAZIDE)', 'Gliclazide', 'A10BB09', 'Sulfonamides, Urea Derivatives', 'QD', 28, 28, clinic, 'E1121', '第二型糖尿病，伴有糖尿病的腎臟病變'));
  }
  medication.push(med(120, 'BC24000999', 'SYNTHETIC-STATIN F.C. TABLETS 20MG', 'Atorvastatin', 'C10AA05', 'HMG CoA reductase inhibitors', 'HS', 28, 28, clinic, 'E785', '高血脂症'));
  medication.push(med(20, 'AC429481G0', 'GENDERGIN TABLET 0.25MG (ALPRAZOLAM)', 'Alprazolam', 'N05BA12', 'Benzodiazepine derivatives', 'HS', 14, 14, clinic, 'F410', '恐慌症'));
  medication.push(med(19, 'AC429481G0', 'GENDERGIN TABLET 0.25MG (ALPRAZOLAM)', 'Alprazolam', 'N05BA12', 'Benzodiazepine derivatives', 'HS', 14, 14, pharmacy, 'F410', '恐慌症'));
  medication.push(med(100, 'AC429481G0', 'GENDERGIN TABLET 0.25MG (ALPRAZOLAM)', 'Alprazolam', 'N05BA12', 'Benzodiazepine derivatives', 'HS', 28, 28, clinic, 'F410', '恐慌症'));
  medication.push(med(3, 'AC57777100', 'UTRAPHEN F.C. TABLETS 37.5MG/325MG', 'Tramadol Hcl；Acetaminophen', 'N02AJ13', 'Opioids in combination', 'PRN', 3, 6, clinic, 'M545', '下背痛'));

  const lab = (daysAgo, code, item, value, unit, ref, type) => ({
    hosp: '測試診所;門診;0000000001', order_code: code, assay_item_name: item, assay_value: String(value), unit_data: unit,
    consult_value: ref, real_inspect_date: dateAgo(daysAgo), recipe_date: dateAgo(daysAgo), assay_tp_cname: type, assay_method: '',
  });
  const labdata = [];
  [[5, 7.8], [95, 8.4], [185, 9.1]].forEach(([d, v]) => labdata.push(lab(d, '09006C', 'HbA1c', v, '%', '[4][5.6]', '生化學檢查')));
  [[5, 1.3], [95, 1.2], [185, 1.1]].forEach(([d, v]) => labdata.push(lab(d, '09015C', 'Creatinine', v, 'mg/dL', '[0.7][1.3]', '生化學檢查')));
  [[5, 132], [185, 155]].forEach(([d, v]) => labdata.push(lab(d, '09044C', 'LDL-C', v, 'mg/dL', '[][100]', '生化學檢查')));
  labdata.push(lab(5, '09022C', 'K', 4.1, 'mEq/L', '[3.5][5.1]', '生化學檢查'));
  labdata.push(lab(5, '09029C', 'T-Bilirubin', 1.2, 'mg/dL', '[0.3][1.2]', '生化學檢查'));
  labdata.push(lab(5, '09038C', 'Albumin', 3.9, 'g/dL', '[3.5][5.2]', '生化學檢查'));
  labdata.push(lab(5, '08026C', 'PT INR', 1.1, '', '[0.8][1.2]', '血液學檢查'));
  const allergy = [
    { upload_flag: 'I', data_type: '健保卡上傳', drug_name: 'PENICILLIN', allerg_severity_level: '3-輕度', sympton_name: '皮疹;;', upload_d: roc(400), hosp: '測試醫院;0000000003', drug_ing_code: null, allerg_drug_group: null, del_reason: null },
    { upload_flag: 'I', data_type: '健保卡上傳', drug_name: 'NP', upload_d: roc(30), hosp: '測試診所;0000000001' },
  ];

  const chronicMed = {
    rObject: [{
      chrDataN: [
        { sort_code: '1', orig_func_seq_no: '0123', func_date: roc(33), func_seq_no: '0123', hosp_abbr: '測試診所', order_code: 'AC585341G0', drug_ename: 'Metformin F.C. Tablets 500mg "TEST"', order_qty: 56, order_drug_day: 28, drug_fre: 'BID', overdue: 'N' },
        { sort_code: '3', orig_func_seq_no: '0123', func_date: roc(33), func_seq_no: 'IC02', rel_date: roc(5), hosp_abbr: '測試藥局', order_code: 'AC585341G0', order_qty: 56, order_drug_day: 28, drug_fre: 'BID', chr_num: '3', overdue: 'N' },
      ],
      chrDataY: [],
    }],
  };
  const medDays = { rObject: [{ robject: [{ ingredient: 'METFORMIN , 一般錠劑膠囊劑 ', pres_med_day: '23', edate: dateAgo(-23), drug_group_code: 'A10MET21211', atc5: 'BIGUANIDES' }] }] };

  const t = now.toISOString();
  const ok = (rows) => ({ status: rows.length ? 'success' : 'no_data', fetchedAt: t, recordCount: rows.length });
  const birthYear = now.getFullYear() - 1911 - 66;
  return {
    schemaVersion: 1,
    requestId: `demo-${now.getTime().toString(36)}`,
    generatedAt: t,
    patient: { name: '測試病患', maskedId: 'Z12****789', sex: '男', birthday: `${String(birthYear).padStart(3, '0')}0101`, age: 66, idVerified: true },
    fetch: { startedAt: t, completedAt: t, trigger: 'demo' },
    sources: {
      medication: ok(medication), chronicMed: { status: 'success', fetchedAt: t, recordCount: 1 }, labdata: ok(labdata),
      medDays: { status: 'success', fetchedAt: t, recordCount: 1 }, allergy: ok(allergy), patientsummary: { status: 'no_data', fetchedAt: t, recordCount: 0 },
      chinesemed: { status: 'no_data', fetchedAt: t, recordCount: 0 }, surgery: { status: 'no_data', fetchedAt: t, recordCount: 0 }, discharge: { status: 'no_data', fetchedAt: t, recordCount: 0 },
    },
    data: {
      medication: { rObject: medication }, chronicMed, labdata: { rObject: labdata }, medDays, allergy: { rObject: allergy },
      patientsummary: { rObject: [] }, chinesemed: { rObject: [] }, surgery: { rObject: [] }, discharge: { rObject: [] },
    },
  };
}
