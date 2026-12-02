// Third-party source and reuse terms: see THIRD-PARTY-NOTICES.md.
// 流感高風險族群檢核規則（官方資料逐字轉錄，勿自行增減）。
//
// 來源（兩份文件的 ICD-10-CM 代碼範圍相同）：
//   1. 衛生福利部〈115 年度流感疫苗接種計畫〉附件 1「高風險慢性病人疾病代碼一覽表」（中華民國 115 年 7 月）
//   2. 疾病管制署〈公費流感抗病毒藥劑使用對象一覽表〉第六項註 2「流感高風險慢性疾病之 ICD CODE」（PDF 建立日期 2024-07-23）
// 備註：附件 1 腦梗塞列英文名稱欄另有「P91: Neonatal cerebral infarction」、缺血性心臟病列有「I5A」，
//       但代碼欄只列 I63、I20-22／I24-25，抗病毒藥劑一覽表也未列，故不納入。
// 每年疾管署公告新版時，須以新版逐字更新本檔並更新 RULESET_VERSION。

export const RULESET_VERSION = '115年度流感疫苗接種計畫附件1（115年7月）＝公費流感抗病毒藥劑使用對象一覽表（2024-07）第六項';

export const RULESET_SOURCES = Object.freeze([
  '衛生福利部〈115 年度流感疫苗接種計畫〉附件 1 高風險慢性病人疾病代碼一覽表',
  '疾病管制署〈公費流感抗病毒藥劑使用對象一覽表〉',
]);

// 範圍寫法同官方文件：'D80-84' = D80～D84 所有細碼；'M94.1' = M94.1 及其細碼
export const FLU_HIGH_RISK_GROUPS = Object.freeze([
  { system: '感染症', name: '人類免疫不全病毒疾病或感染', codes: ['B20', 'Z21'] },
  { system: '血液和造血器官及涉及免疫機轉的疾患', name: '免疫缺乏症', codes: ['D80-84'] },
  { system: '血液和造血器官及涉及免疫機轉的疾患', name: '類肉瘤病與其他', codes: ['D86', 'D89'] },
  { system: '內分泌、營養和代謝疾病', name: '糖尿病', codes: ['E08-13'] },
  { system: '內分泌、營養和代謝疾病', name: '肥胖症', codes: ['E66'] },
  { system: '內分泌、營養和代謝疾病', name: '類澱粉變性', codes: ['E85'] },
  { system: '神經系統與感覺器官的疾病', name: '中樞神經系統發炎性疾病的後遺症', codes: ['G09'] },
  { system: '神經系統與感覺器官的疾病', name: '帕金森氏病', codes: ['G20'] },
  { system: '神經系統與感覺器官的疾病', name: '阿茲海默氏病與其他神經退化性疾病', codes: ['G30-32'] },
  { system: '神經系統與感覺器官的疾病', name: '多發性硬化症與其他脫髓鞘疾病', codes: ['G35-37'] },
  { system: '神經系統與感覺器官的疾病', name: '癲癇及重覆發作', codes: ['G40'] },
  { system: '神經系統與感覺器官的疾病', name: '短暫性腦缺血發作與腦血管疾病所致的腦血管症候群', codes: ['G45-46'] },
  { system: '神經系統與感覺器官的疾病', name: '發炎性及毒性多發神經病變後遺症', codes: ['G65'] },
  { system: '神經系統與感覺器官的疾病', name: '重症肌無力', codes: ['G70'] },
  { system: '神經系統與感覺器官的疾病', name: '其他及未特定之肌病變', codes: ['G72'] },
  { system: '循環系統疾病', name: '風濕熱與慢性風濕性心臟病', codes: ['I00-02', 'I05-09'] },
  { system: '循環系統疾病', name: '高血壓疾病（不含單純高血壓 I10）', codes: ['I11-13'] },
  { system: '循環系統疾病', name: '心絞痛與其他缺血性心臟病', codes: ['I20-22', 'I24-25'] },
  { system: '循環系統疾病', name: '肺性心臟病', codes: ['I27-28'] },
  { system: '循環系統疾病', name: '瓣膜疾病', codes: ['I34-37'] },
  { system: '循環系統疾病', name: '心肌病變', codes: ['I42-43'] },
  { system: '循環系統疾病', name: '心臟傳導疾病', codes: ['I44-45', 'I47-49'] },
  { system: '循環系統疾病', name: '心衰竭與其他', codes: ['I50-51'] },
  { system: '循環系統疾病', name: '非外傷性腦出血', codes: ['I60-62'] },
  { system: '循環系統疾病', name: '腦梗塞', codes: ['I63'] },
  { system: '循環系統疾病', name: '其他腦血管疾病或其後遺症', codes: ['I67-69'] },
  { system: '循環系統疾病', name: '動脈粥樣硬化', codes: ['I70'] },
  { system: '循環系統疾病', name: '動脈瘤', codes: ['I71', 'I72'] },
  { system: '循環系統疾病', name: '其他血管疾病', codes: ['I73-74', 'I77', 'I79'] },
  { system: '呼吸系統疾病', name: '支氣管炎與其他慢性阻塞性肺疾病', codes: ['J40-45'] },
  { system: '呼吸系統疾病', name: '支氣管擴張症', codes: ['J47'] },
  { system: '呼吸系統疾病', name: '肺沉著症及外因所致之肺疾病', codes: ['J60-70'] },
  { system: '呼吸系統疾病', name: '其他肺部疾病', codes: ['J82', 'J84', 'J96', 'J98', 'J99'] },
  { system: '消化系統疾病', name: '慢性肝炎與肝硬化', codes: ['K70-72', 'K73-76', 'B18-19'] },
  { system: '肌肉骨骼系統及結締組織疾病', name: '類風濕性關節炎', codes: ['M05-06'] },
  { system: '肌肉骨骼系統及結締組織疾病', name: '全身性自體免疫症候群', codes: ['M30-31', 'M32-34'] },
  { system: '肌肉骨骼系統及結締組織疾病', name: '其他結締組織疾病', codes: ['M35', 'M94.1'] },
  { system: '生殖泌尿系統疾病', name: '腎炎症候群', codes: ['N00-01', 'N03', 'N05'] },
  { system: '生殖泌尿系統疾病', name: '腎病症候群', codes: ['N04'] },
  { system: '生殖泌尿系統疾病', name: '慢性腎衰竭及腎衰竭未明示者', codes: ['N18-19'] },
  { system: '生殖泌尿系統疾病', name: '腎臟萎縮', codes: ['N26-27'] },
  { system: '先天性畸形、變形與染色體異常', name: '先天或後天脾臟缺損', codes: ['Q89.01', 'Z90.81'] },
]);

// 編譯：'D80-84' → { letter:'D', from:80, to:84 }；'M94.1' → { prefix:'M941' }
function compile(spec) {
  const range = spec.match(/^([A-Z])(\d{2})-(\d{2})$/);
  if (range) return { letter: range[1], from: Number(range[2]), to: Number(range[3]), spec };
  const exact = spec.match(/^([A-Z]\d{2})(?:\.([0-9A-Z]+))?$/);
  if (exact) return { prefix: exact[1] + (exact[2] || ''), spec };
  throw new Error(`無法解析代碼規則 ${spec}`);
}

const COMPILED = FLU_HIGH_RISK_GROUPS.map((g) => ({ ...g, matchers: g.codes.map(compile) }));

// 健保資料的診斷碼不含小數點（例 E1121）；先正規化再比對
export function normalizeIcd(code) {
  const text = String(code ?? '').trim().toUpperCase();
  return /^[A-Z]\d[A-Z0-9](?:\.?[A-Z0-9]{1,4})?$/.test(text) ? text.replace('.', '') : '';
}

export function matchFluHighRisk(code) {
  const c = normalizeIcd(code);
  if (!/^[A-Z]\d{2}/.test(c)) return null;
  const letter = c[0];
  const num = Number(c.slice(1, 3));
  for (const g of COMPILED) {
    for (const m of g.matchers) {
      if (m.prefix ? c.startsWith(m.prefix) : (letter === m.letter && num >= m.from && num <= m.to)) {
        return { group: g.name, system: g.system, rule: m.spec };
      }
    }
  }
  return null;
}
