import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { URL } from 'node:url';
import { buildDemoSnapshot } from '../../src/report/demoData.js';
import { generateReport } from '../../src/report/index.js';
import { reportedUrineRatio } from '../../src/report/urineRatios.js';

const today = '2026/11/25';
const older = '2026/06/25';
const fixture = JSON.parse(readFileSync(new URL('../test_data/Fake_Data_250402.json', import.meta.url))).lab.rObject;
const rawLab = (order_code, assay_item_name, assay_value, unit_data, extra = {}) => ({
  order_code, assay_item_name, assay_value, unit_data, real_inspect_date: today, hosp: '甲院;門診;1', ...extra,
});
const alb = (value, extra) => rawLab('12111C', 'Micro-Albumin', value, 'mg/dL', extra);
const cre = (value, extra) => rawLab('09016C', 'Urine Creatinine', value, 'mg/dL', extra);
const egfr = () => rawLab('09015C', 'eGFR', '80', 'mL/min');
const label = '由尿微量白蛋白與尿肌酸酐推算';

async function report(rows) {
  const snapshot = buildDemoSnapshot(new Date('2026-11-29T06:00:00Z'));
  snapshot.data.labdata.rObject = rows;
  snapshot.sources.labdata.recordCount = rows.length;
  const { html } = await generateReport(snapshot);
  const data = JSON.parse(html.match(/<script type="application\/json" id="nhitw-data">([\s\S]*?)<\/script>/)[1]);
  const card = html.split('<h3>KDIGO 慢性腎臟病分期</h3>')[1].split('<div class="riskcard">')[0];
  return { html, card, data, kdigo: data.risk.kdigo };
}

test('原始假資料的四組 UACR、A 期及原始檢驗來源', async () => {
  const rows = fixture.filter((r) => r.order_code === '12111C' || r.order_code === '09016C');
  for (const [date, numerator, denominator, expected, stage] of [
    ['2024/12/27', '3.9', '64.7', 60.278207, 'A2'],
    ['2024/10/01', '2.3', '90.8', 25.330396, 'A1'],
    ['2024/07/01', '1.5', '39.9', 37.593985, 'A2'],
    ['2024/03/19', '3.0', '79.8', 37.593985, 'A2'],
  ]) {
    const pair = rows.filter((r) => r.real_inspect_date === date);
    assert.equal(pair.length, 2);
    assert.ok(pair.every((r) => r.inspect_mode === '血液'));
    const { kdigo, card, html, data } = await report(pair);
    const result = kdigo.albuminuria;
    assert.ok(result, date);
    assert.equal(result.value.toFixed(6), expected.toFixed(6));
    assert.equal(kdigo.aStage, stage);
    assert.equal(result.derived, true);
    assert.equal(result.labSelection.derived, true);
    assert.deepEqual(result.sources, result.labSelection.sources);
    assert.deepEqual(result.sources.map((s) => [s.hosp, s.date, s.raw, s.unit]), [
      ['XX診所', date.replaceAll('/', '-'), numerator, 'mg/dl'],
      ['XX診所', date.replaceAll('/', '-'), denominator, 'mg/dl'],
    ]);
    assert.match(card, new RegExp(label));
    assert.equal(data.labs.find((s) => s.orderCode === '12111C').points[0].value, numerator.replace(/\.0$/, ''));
    for (const row of pair) {
      assert.ok(card.includes(`原值 ${row.assay_value} ${row.unit_data}`));
      assert.ok(html.match(/<table id="hist-lab"[\s\S]*?<\/table>/)[0].includes(row.assay_item_name));
    }
  }
});

test('urine ACR 3.5 mg/g 用 12111C 與院所自訂碼皆顯示 A1', async () => {
  for (const code of ['12111C', 'LOCAL-ACR']) {
    const { kdigo, card } = await report([rawLab(code, 'urine ACR', '3.5', 'mg/g')]);
    assert.equal(kdigo.aStage, 'A1', code);
    assert.equal(kdigo.albuminuria.value, 3.5);
    assert.match(card, /UACR：3\.5 mg\/g/);
  }
});

test('UACR 和 UPCR 可辨識院所名稱、檢體字樣與比值單位', async () => {
  for (const [source, names] of [
    ['UACR', ['UACR', 'U-ACR', 'ACR', 'Albumin/Creatinine', 'Alb/Cre', 'MAU/Cr', 'Microalbumin/Creatinine ratio',
      '白蛋白/肌酸酐', '微白蛋白／肌酸酐比值', 'Ｕ ＡＣＲ', 'Urine Albumin/Creatinine', '尿 ACR', 'Micro-Albumin']],
    ['UPCR', ['UPCR', 'Urine PCR', 'Protein/Creatinine', 'TP/Cr', '蛋白/肌酸酐', '尿液總蛋白']],
  ]) {
    for (const name of names) {
      const { kdigo } = await report([rawLab('LOCAL', name, '8', 'µg/mg')]);
      assert.equal(kdigo.albuminuria?.source, source, name);
      assert.equal(kdigo.albuminuria.value, 8);
      assert.equal(kdigo.aStage, 'A1');
      assert.equal(kdigo.albuminuria.derived, undefined);
    }
  }
  assert.equal((await report([alb('5', { unit_data: 'mg/mmol' })])).kdigo.albuminuria?.value, 44.2);
  assert.equal((await report([rawLab('09038C', 'Serum albumin', '3.5', 'mg/g')])).kdigo.albuminuria, null);
});

test('可換算 mg/L、µmol/L、mmol/L，也支援名稱明示尿液的院所醫令', async () => {
  for (const [value, unit_data] of [['8840', 'µmol/L'], ['8.84', 'mmol/L']]) {
    const rows = [
      rawLab('LOCAL-ALB', 'Urine albumin', '30', 'mg/L'),
      rawLab('LOCAL-CRE', 'Creatinine(U)', value, unit_data),
    ];
    const { kdigo } = await report(rows);
    assert.equal(kdigo.albuminuria?.value, 30, unit_data);
    assert.equal(kdigo.aStage, 'A2');
  }
  for (const [numerator, value, stage] of [['299.99999999', 299.99999999, 'A2'], ['300', 300, 'A2'], ['300.00000001', 300.00000001, 'A3']]) {
    const { kdigo } = await report([alb(numerator, { unit_data: 'mg/L' }), cre('8.84', { unit_data: 'mmol/L' })]);
    assert.equal(kdigo.albuminuria?.value, value);
    assert.equal(kdigo.aStage, stage);
  }
});

test('來源不齊、日期院所或採檢時間不符、或不是確切正值時不配對', async () => {
  for (const rows of [
    [alb('6')], [cre('100')], [alb('6', { real_inspect_date: older }), cre('100')],
    [alb('6', { real_inspect_date: '', recipe_date: today }), cre('100')],
    [alb('6'), cre('100', { hosp: '乙院;門診;2' })],
    [alb('6'), cre('100', { hosp: '甲院;門診;2' })],
    [alb('6', { hosp: '' }), cre('100', { hosp: '' })],
    [alb('6', { real_inspect_date: `${today} 08:00` }), cre('100', { real_inspect_date: `${today} 09:00` })],
    [alb('6', { real_inspect_date: `${today} 08:00` }), cre('100')],
    [alb('<6'), cre('100')], [alb('6'), cre('0')], [alb('6/3'), cre('100')],
    [alb('6', { unit_data: 'g/L' }), cre('100')], [alb('6'), cre('100', { unit_data: 'mg/g' })],
  ]) {
    assert.equal((await report(rows)).kdigo.albuminuria, null, JSON.stringify(rows));
  }
});

test('尿檢醫令碼優先於檢體預設值，項目名或醫令名明示血液時排除', async () => {
  const { kdigo } = await report([alb('6', { specimen: '血液' }), cre('100', { inspect_mode: '血液' })]);
  assert.equal(kdigo.albuminuria?.value, 60);
  assert.equal(kdigo.egfrStatus, 'none');
  for (const rows of [
    [alb('6', { assay_item_name: 'Serum albumin' }), cre('100')],
    [alb('6', { assay_item_name: 'S-Alb' }), cre('100')],
    [alb('6', { order_name: '血清' }), cre('100')],
    [alb('6'), cre('100', { order_name: 'Plasma creatinine' })],
    [alb('6'), cre('100', { order_code: '09015C', assay_item_name: 'Creatinine', inspect_mode: '血液' })],
    [alb('6', { order_code: '09038C', assay_item_name: 'Albumin', inspect_mode: '血液' }), cre('100')],
    [alb('6', { order_code: 'LOCAL-ALB', inspect_mode: '尿液' }), cre('100')],
    [alb('6', { order_code: 'LOCAL-ALB', assay_item_name: 'Urine albumin', inspect_mode: '血清' }), cre('100')],
  ]) {
    assert.equal((await report(rows)).kdigo.albuminuria, null, JSON.stringify(rows));
  }
});

test('同日先配同時間再選最晚，無時間取較高且結果不受輸入順序影響', async () => {
  const early = { real_inspect_date: `${today} 08:00` };
  const late = { real_inspect_date: `${today} 10:00` };
  const timed = [alb('10', early), cre('100', early), alb('5', late), cre('200', late)];
  assert.equal((await report(timed)).kdigo.albuminuria?.value, 25);
  const untimed = [alb('10'), alb('5'), cre('200'), cre('100')];
  for (const rows of [untimed, [...untimed].reverse()]) {
    const p = (await report(rows)).kdigo.albuminuria;
    assert.equal(p?.value, 100);
    assert.equal(p.labSelection.sameDayOtherCount, 3);
    assert.deepEqual(p.sources.map((s) => s.raw), ['10', '100']);
  }
});

test('同日無時間的尿液配對參與較高推算比值選擇', async () => {
  const morning = { real_inspect_date: `${today} 08:00` };
  const afternoon = { real_inspect_date: `${today} 16:00` };
  const untimed = { hosp: '乙院;門診;2' };
  const rows = [alb('90', morning), cre('100', morning), alb('1', afternoon), cre('100', afternoon), alb('50', untimed), cre('100', untimed)];
  const { kdigo } = await report(rows);
  assert.equal(kdigo.aStage, 'A3');
  assert.equal(kdigo.albuminuria.value, 500);
  assert.deepEqual(kdigo.albuminuria.sources.map((s) => [s.raw, s.hosp]), [['50', '乙院'], ['100', '乙院']]);
});

test('假資料 T-Protein(U) 與 Creatinine(U) 推算 UPCR 並用於 A 期', async () => {
  const rows = fixture.filter((r) => r.real_inspect_date === '2024/10/17' && ['09016C', '09040C'].includes(r.order_code));
  const { kdigo, card } = await report(rows);
  assert.equal(kdigo.albuminuria?.source, 'UPCR');
  assert.equal(kdigo.albuminuria.value.toFixed(6), '177.524430');
  assert.equal(kdigo.aStage, 'A2');
  assert.match(card, /由尿總蛋白與尿肌酸酐推算/);
});

test('同日院所直接比值優先，不同日可採較新的推算值', async () => {
  const pair = [alb('40'), cre('100')];
  const reported = rawLab('LOCAL-ACR', 'urine ACR', '5', 'mg/g', { hosp: '乙院;門診;2' });
  const same = (await report([...pair, reported])).kdigo.albuminuria;
  assert.equal(same?.value, 5);
  assert.equal(same.derived, undefined);
  const latest = (await report([...pair, { ...reported, real_inspect_date: older }])).kdigo.albuminuria;
  assert.equal(latest?.value, 400);
  assert.equal(latest.derived, true);
  const pending = (await report([...pair, { ...reported, assay_item_name: 'UACR', unit_data: '?' }])).kdigo;
  assert.equal(pending.albuminuria, null);
  assert.match(pending.albuminuriaIssue, /單位無法換算/);
});

test('推算 UACR 用於 KDIGO 持續性、START-E4 和 START-J1 並附兩筆依據', async () => {
  const prior = { real_inspect_date: older };
  const { kdigo, card, data } = await report([egfr(), alb('40'), cre('100'), alb('6', prior), cre('100', prior)]);
  assert.equal(kdigo.aStage, 'A3');
  assert.equal(kdigo.chronic, 'yes');
  assert.equal(kdigo.chronicLabSelection.derived, true);
  assert.match(card, new RegExp(`較早異常值.*${label}`));
  for (const id of ['START-E4', 'START-J1']) {
    const result = data.elderly.results.find((r) => r.id === id);
    assert.ok(result, id);
    assert.ok(result.evidence.some((line) => line.includes(label)));
    assert.deepEqual(result.labSelections.find((s) => s.derived)?.sources, kdigo.albuminuria.sources);
  }
});

test('直接比值排除明示非尿液的列，尿檢專用碼可採用血液預設值', async () => {
  for (const row of [
    rawLab('09038C', 'ACR', '400', 'mg/g', { specimen: '血清' }),
    rawLab('LOCAL-PCR', 'Protein/Creatinine', '550', 'mg/g', { inspect_mode: '腹水' }),
    rawLab('12111C', 'UACR', '400', 'mg/g', { specimen_type: '血漿' }),
    rawLab('LOCAL-ACR', 'ACR', '400', 'mg/g', { inspect_mode: '血液' }),
    rawLab('12111C', 'UACR', '400', 'mg/g', { inspect_mode: '血液', specimen: '透析液' }),
    rawLab('12111C', 'UACR', '400', 'mg/g', { specimen: '血液', order_name: '尿液／胸水' }),
    rawLab('12111C', 'UACR', '400', 'mg/g', { order_name: '血液 UACR' }),
    rawLab('12111C', 'CSF U-ACR', '400', 'mg/g'),
  ]) {
    const { kdigo, data } = await report([egfr(), row]);
    assert.equal(kdigo.albuminuria, null, JSON.stringify(row));
    assert.equal(kdigo.albuminuriaIssue, null, JSON.stringify(row));
    assert.ok(![...data.elderly.results, ...data.elderly.pending].some((r) => ['START-E4', 'START-J1'].includes(r.id)));
  }
  const { kdigo } = await report([rawLab('12111C', 'U-ACR', '3.5', 'mg/g', { specimen: '血液' })]);
  assert.deepEqual([kdigo.albuminuria?.value, kdigo.aStage], [3.5, 'A1']);
  assert.equal(kdigo.albuminuria.derived, undefined);
});

test('不同採樣方式排除後再選 UACR／UPCR 的代表配對', async () => {
  const mismatches = [
    [alb('40', { inspect_mode: '24 小時尿' }), cre('100', { specimen: '隨機尿' })],
    [alb('40', { assay_item_name: 'Micro-Albumin (24hr)' }), cre('100', { assay_method: 'spot' })],
    [alb('40', { order_name: '全日尿微量白蛋白' }), cre('100', { specimen_type: '晨尿' })],
    [alb('40', { assay_method: '24h' }), cre('100', { assay_item_name: 'Creatinine(U) (random)' })],
    [rawLab('09040C', 'T-Protein(U)', '60', 'mg/dL', { specimen: '全日尿' }), cre('100', { inspect_mode: '單次尿' })],
    [alb('40', { specimen: '晨尿' }), cre('100', { specimen: '隨機尿' })],
    [alb('40', { specimen: '晨尿', assay_method: '24hr' }), cre('100')],
  ];
  for (const pair of mismatches) {
    const { kdigo, data } = await report([egfr(), ...pair]);
    assert.equal(kdigo.albuminuria, null, JSON.stringify(pair));
    assert.ok(!data.elderly.results.some((r) => ['START-E4', 'START-J1'].includes(r.id)));
  }
  const [numerator, incompatible] = mismatches[0];
  const compatible = cre('200', { assay_method: '24hr urine' });
  const { kdigo } = await report([numerator, incompatible, compatible]);
  assert.equal(kdigo.albuminuria?.value, 200);
  assert.equal(kdigo.albuminuria.labSelection.sameDayOtherCount, 0);
  assert.equal(kdigo.albuminuria.sources[1].raw, '200');
});

test('採樣方式同類或未標可配對，名稱中的採樣提示可辨識', async () => {
  for (const pair of [
    [alb('40', { order_code: 'LOCAL-ALB', assay_item_name: '24hUrine Micro-Albumin' }), cre('100', { order_name: '全日尿肌酸酐' })],
    [alb('40', { assay_item_name: '微量白蛋白（單次尿）' }), cre('100', { assay_item_name: 'Creatinine (random urine)' })],
    [alb('40', { assay_item_name: '晨尿微量白蛋白' }), cre('100', { assay_item_name: 'First morning urine creatinine' })],
    [alb('40', { specimen: 'spot urine' }), cre('100')],
    [alb('40'), cre('100')],
  ]) {
    const { kdigo } = await report(pair);
    assert.equal(kdigo.albuminuria?.value, 400, JSON.stringify(pair));
  }
});

test('同院所依有效代碼配對，欠一側代碼才比名稱', async () => {
  for (const [a, b, expected] of [
    [{ hosp: '甲院全名;門診;1' }, { hosp: '甲院;門診;1' }, 400],
    [{ hosp: '甲院全名', hosp_id: 1 }, { hosp: '甲院;門診;1' }, 400],
    [{ hosp: '甲院;門診;1' }, { hosp: '甲院;門診;2' }, null],
    [{ hosp: '甲院', hosp_id: '1' }, { hosp: '甲院' }, 400],
    [{ hosp: '甲院' }, { hosp: '甲院' }, 400],
    [{ hosp: '甲院' }, { hosp: '甲院全名;門診;1' }, null],
    [{ hosp: '甲院;門診;0000000000' }, { hosp: '乙院;門診;0000000000' }, null],
    [{ hosp: '甲院;門診;0000000000' }, { hosp: '甲院;門診;1' }, 400],
  ]) {
    const { kdigo } = await report([alb('40', a), cre('100', b)]);
    assert.equal(kdigo.albuminuria?.value ?? null, expected, JSON.stringify([a, b]));
  }
});

for (const [caseName, other] of [
  ['同日另有可推算的 400', [alb('40'), cre('100')]],
  ['只有舊的院所直接比值 3.5', [rawLab('12111C', 'U-ACR', '3.5', 'mg/g', { real_inspect_date: older })]],
]) {
  test(`U-ACR (spot) 單位不明且${caseName}，KDIGO 與兩條 START 都待確認`, async () => {
    const unreadable = rawLab('12111C', 'U-ACR (spot)', '400', '?');
    const { kdigo, card, data } = await report([egfr(), unreadable, ...other]);
    assert.equal(kdigo.albuminuria, null);
    assert.equal(kdigo.aStage, null);
    assert.match(kdigo.albuminuriaIssue, /待確認（2026-11-25，單位無法換算/);
    assert.match(card, /UACR 待確認/);
    for (const id of ['START-E4', 'START-J1']) {
      assert.ok(!data.elderly.results.some((r) => r.id === id), id);
      const rule = data.elderly.pending.find((r) => r.id === id);
      assert.ok(rule?.evidence.some((line) => /UACR .*待確認（2026-11-25）/.test(line)), id);
    }
  });
}

test('直接比值的上游縮寫或明確尿液名稱保留未知單位的候選', async () => {
  for (const row of [
    rawLab('12111C', '院所原報 U-ACR 光度法', '400', '?'),
    rawLab('09040C', '院所原報 UPCR 光度法', '550', ''),
    rawLab('LOCAL-PCR', 'Protein / Creatinine (random)', '550', '?'),
    rawLab('09040C', 'PCR', '550', '', { specimen: '晨尿' }),
  ]) {
    const { kdigo } = await report([row]);
    assert.equal(kdigo.albuminuria, null);
    assert.match(kdigo.albuminuriaIssue, /單位無法換算/, JSON.stringify(row));
  }
});

for (const [caseName, upcrDate, pcrValue, pcrUnit] of [
  ['同日 Ct', today, '29', 'Ct'],
  ['隔天陰性', '2026/11/24', '陰性', ''],
]) {
  test(`尿液核酸 PCR（${caseName}）不會遮掉 UPCR 100 mg/g`, async () => {
    const pcr = rawLab('LOCAL-TB-PCR', 'PCR', pcrValue, pcrUnit, { specimen: '尿液' });
    const upcr = rawLab('09040C', 'UPCR', '100', 'mg/g', { real_inspect_date: upcrDate });
    const { kdigo, card } = await report([egfr(), pcr, upcr]);
    assert.deepEqual([kdigo.gStage, kdigo.aStage], ['G2', 'A1']);
    assert.equal(kdigo.albuminuria?.source, 'UPCR');
    assert.equal(kdigo.albuminuria?.value, 100);
    assert.equal(kdigo.albuminuriaIssue, null);
    assert.match(card, /UPCR：100 mg\/g/);
    const only = (await report([pcr])).kdigo;
    assert.equal(only.albuminuria, null);
    assert.equal(only.albuminuriaIssue, null);
  });
}

test('單有尿液檢體或尿液前綴不足以辨識裸 PCR／ACR', async () => {
  for (const name of ['PCR', 'Urine PCR', 'ACR', '尿 ACR']) {
    const row = rawLab('LOCAL', name, '29', 'Ct', { specimen: '尿液' });
    const { kdigo } = await report([row]);
    assert.equal(kdigo.albuminuria, null, name);
    assert.equal(kdigo.albuminuriaIssue, null, name);
  }
});

test('裸 PCR／ACR 依比值單位、對應醫令或明確醫令名辨識', async () => {
  for (const [row, source, value] of [
    [rawLab('LOCAL', 'PCR', '0.100', 'g/g'), 'UPCR', 100],
    [rawLab('LOCAL', 'ACR', '0.030', 'g/g'), 'UACR', 30],
    [rawLab('LOCAL', 'PCR', '100', 'mg/g'), 'UPCR', 100],
    [rawLab('09040C', 'PCR', '100', 'mg/g'), 'UPCR', 100],
    [rawLab('12111C', 'ACR', '3.5', 'mg/g'), 'UACR', 3.5],
    [rawLab('LOCAL', 'PCR', '100', '?', { order_name: 'Total Protein/Creatinine' }), null, null],
    [rawLab('LOCAL', 'ACR', '3.5', '?', { order_name: 'Albumin/Creatinine' }), null, null],
    [rawLab('LOCAL', 'U-ACR (spot)', '400', '?'), null, null],
  ]) {
    const { kdigo } = await report([row]);
    assert.equal(kdigo.albuminuria?.source ?? null, source, JSON.stringify(row));
    assert.equal(kdigo.albuminuria?.value ?? null, value, JSON.stringify(row));
    if (value === null) assert.match(kdigo.albuminuriaIssue, /單位無法換算/, JSON.stringify(row));
  }
});

for (const [code, name, value, unit, extra, expected] of [
  ['09038C', 'ACR', '3.5', 'mg/g', {}, null],
  ['12345C', 'Urine ACR', '3.5', 'mg/g', {}, null],
  ['12182C', 'PCR', '29', 'Ct', { specimen: '尿液' }, null],
  ['12111C', 'Urine ACR', '3.5', 'mg/g', {}, 3.5],
  ['LOCAL-ACR', 'urine ACR', '3.5', 'mg/g', {}, 3.5],
  ['１２３４５ｃ', 'UACR', '3.5', 'mg/g', {}, null],
  ['12345c', 'UPCR', '550', '?', {}, null],
  ['１２１１１ｃ', 'Urine ACR', '3.5', 'mg/g', { specimen: '血液' }, 3.5],
]) {
  test(`醫令碼優先辨識直接比值：${code} / ${name} / ${value} ${unit}`, async () => {
    const { kdigo, card } = await report([rawLab(code, name, value, unit, extra)]);
    assert.equal(kdigo.albuminuria?.value ?? null, expected);
    assert.equal(kdigo.aStage, expected === null ? null : 'A1');
    assert.equal(kdigo.albuminuriaIssue, null);
    if (expected !== null) {
      assert.equal(kdigo.albuminuria.source, 'UACR');
      assert.match(card, /UACR：3\.5 mg\/g/);
    }
  });
}

for (const abbr of ['UACR', 'UPCR']) {
  test(`非白名單健保碼優先於上游 ${abbr} 縮寫`, () => {
    for (const unit of ['mg/g', '?']) {
      assert.equal(reportedUrineRatio({ orderCode: '12345C', itemName: '院所檢驗', abbr, unit }), null, unit);
    }
  });
}

for (const [name, pair] of [
  ['UACR 分子', [rawLab('09038C', 'Urine albumin', '6', 'mg/dL'), cre('100')]],
  ['UPCR 分子', [rawLab('12345C', 'Urine total protein', '20', 'mg/dL'), cre('100')]],
  ['尿肌酸酐分母', [alb('6'), rawLab('０９０１５ｃ', 'Urine creatinine', '100', 'mg/dL')]],
]) {
  test(`非白名單健保碼不參與推算：${name}`, async () => {
    const { kdigo } = await report(pair);
    assert.equal(kdigo.albuminuria, null);
    assert.equal(kdigo.albuminuriaIssue, null);
  });
}

test('全形小寫白名單醫令碼可參與濃度配對', async () => {
  const { kdigo } = await report([
    alb('6', { order_code: '１２１１１ｃ', specimen: '血液' }),
    cre('100', { order_code: '０９０１６ｃ', assay_item_name: 'Creatinine', specimen: '血液' }),
  ]);
  assert.equal(kdigo.albuminuria?.value, 60);
  assert.equal(kdigo.albuminuria.derived, true);
});
