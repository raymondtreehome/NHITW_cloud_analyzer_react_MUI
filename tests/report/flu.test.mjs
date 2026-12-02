// 流感高風險族群檢核與診斷碼整理
import test from 'node:test';
import assert from 'node:assert/strict';
import { FLU_HIGH_RISK_GROUPS, matchFluHighRisk } from '../../src/report/fluRiskRules.js';
import { analyzeDiagnoses, assessFluRisk } from '../../src/report/diagnosisAnalysis.js';

// 疾管署〈公費流感抗病毒藥劑使用對象一覽表〉第六項註 2 原文（與 115 年度疫苗計畫附件 1 代碼欄相同）
const OFFICIAL = 'B20 , Z21 , D80-84 , D86 , D89 , E08-13 , E66 , E85 , G09 , G20 , G30-32 , G35-37 , G40 , G45-46 , G65 , G70 , G72 , I00-02 , I05-09 , I11-13 , I20-22 , I24-25 , I27-28 , I34-37 , I42-43 , I44-45 , I47-49 , I50-51 , I60-62 , I63 , I67-69 , I70 , I71, I72 , I73-74 , I77 , I79 , J40-45 , J47 , J60-70 , J82 , J84 , J96 , J98 , J99 , K70-72 , K73-76 , B18-19 , M05-06 , M30-31 , M32-34 , M35 , M94.1 , N00-01 , N03 , N05 , N04 , N18-19 , N26-27 , Q89.01 , Z90.81';

test('規則表與官方代碼清單逐項一致', () => {
  const official = OFFICIAL.split(',').map((s) => s.trim()).sort();
  const ours = FLU_HIGH_RISK_GROUPS.flatMap((g) => g.codes).sort();
  assert.deepEqual(ours, official);
});

test('代碼比對：範圍、細碼、小數點代碼與邊界', () => {
  const yes = ['E1121', 'E08', 'E139', 'I119', 'I13', 'E6601', 'M941', 'M9410', 'Q8901', 'Z9081', 'J45909', 'K760', 'B181', 'N189', 'D84', 'I63', 'G40909', 'Z21'];
  const no = ['I10', 'E14', 'E07', 'M940', 'Q8900', 'Z908', 'Z9089', 'N20', 'D85', 'I64', 'J46', 'I23', 'I26', 'K77', 'B17', '', 'XYZ'];
  for (const c of yes) assert.ok(matchFluHighRisk(c), `${c} 應為高風險`);
  for (const c of no) assert.equal(matchFluHighRisk(c), null, `${c} 不應為高風險`);
  assert.equal(matchFluHighRisk('E11.21').group, '糖尿病'); // 有小數點也可
  assert.equal(matchFluHighRisk('I119').group, '高血壓疾病（不含單純高血壓 I10）');
});

test('診斷整理：同次就醫多筆藥只算一次、來源未取得要標示', () => {
  const med = [
    { icd_code: 'E1121', icd_cname: '糖尿病', drug_date: '2025/03/01', hosp: 'A診所;門診;1' },
    { icd_code: 'E1121', icd_cname: '糖尿病', drug_date: '2025/03/01', hosp: 'A診所;門診;1' },
    { icd_code: 'E1121', icd_cname: '糖尿病', drug_date: '2025/02/01', hosp: 'A診所;門診;1' },
    { icd_code: 'I10', icd_cname: '高血壓', drug_date: '2025/02/01', hosp: 'A診所;門診;1' },
  ];
  const d = analyzeDiagnoses({ sources: { medication: med, chinesemed: [], surgery: null, discharge: [] } });
  const dm = d.list.find((x) => x.code === 'E1121');
  assert.equal(dm.visitCount, 2);
  assert.equal(dm.displayCode, 'E11.21');
  assert.equal(dm.lastDate, '2025-03-01');
  assert.equal(d.list[0].code, 'E1121'); // 高風險排前面
  assert.deepEqual(d.unavailable, ['手術']);
});

test('檢核：年齡門檻與疫苗 50 歲不算重症高風險', () => {
  const empty = { list: [], unavailable: [] };
  const ref = new Date(2025, 2, 25);
  const r1 = assessFluRisk({ diagnoses: empty, birthday: '0500101', refDate: ref, med: null }); // 64 歲、接種年減出生年 65
  assert.equal(r1.anyHighRisk, false);
  assert.ok(r1.criteria.some((c) => c.key === 'vaccine_ge50'));
  const r2 = assessFluRisk({ diagnoses: empty, birthday: '0490101', refDate: ref, med: null }); // 65 歲
  assert.ok(r2.criteria.some((c) => c.key === 'age_ge65'));
  assert.equal(r2.anyHighRisk, true);
  const r3 = assessFluRisk({ diagnoses: empty, birthday: '1110601', refDate: ref, med: null }); // 3 歲
  assert.ok(r3.criteria.some((c) => c.key === 'age_lt5'));
  const dx = analyzeDiagnoses({ sources: { medication: [{ icd_code: 'J449', drug_date: '2024/01/01', hosp: 'A;門診;1' }], chinesemed: [], surgery: [], discharge: [] } });
  const r4 = assessFluRisk({ diagnoses: dx, birthday: '0800101', refDate: ref, med: null });
  assert.equal(r4.anyHighRisk, true);
  assert.equal(r4.groups[0].group, '支氣管炎與其他慢性阻塞性肺疾病');
  const med = { products: [{ status: 'likely_current', atc7: 'L04AX03', name: 'METHOTREXATE' }] };
  assert.equal(assessFluRisk({ diagnoses: empty, birthday: '0800101', refDate: ref, med }).hints.length, 1);
});
