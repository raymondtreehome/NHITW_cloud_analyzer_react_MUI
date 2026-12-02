import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { URL } from 'node:url';
import { generateReport } from '../../src/report/index.js';
import { buildDemoSnapshot } from '../../src/report/demoData.js';
import { analyzeLabs, readRiskLabs } from '../../src/report/labAnalysis.js';

const now = new Date('2026-11-29T06:00:00Z');
const latest = '2026/11/25';
const older = '2026/06/25';
const lab = (order_code, assay_item_name, assay_value, unit_data, extra = {}) => ({
  order_code, assay_item_name, assay_value, unit_data, real_inspect_date: latest,
  hosp: '測試院;門診;1', consult_value: '', ...extra,
});
const egfr = (value, extra) => lab('09015C', 'eGFR', value, 'mL/min', extra);
const cre = (value, extra) => lab('09015C', 'Creatinine', value, 'mg/dL', extra);
const potassium = (value, extra) => lab('09022C', 'K', value, 'mmol/L', { consult_value: '[3.5][5.1]', ...extra });
const ldl = (value, extra) => lab('09044C', 'LDL-C', value, 'mg/dL', extra);
const acr = (value, extra) => lab('12111C', 'U-ACR', value, 'mg/g', extra);

async function report(rows, meds = []) {
  const snap = buildDemoSnapshot(now);
  snap.data.labdata.rObject = rows;
  snap.sources.labdata.recordCount = rows.length;
  snap.data.medication.rObject.find((r) => r.drug_atc7_code === 'A10BA02').drug_date = latest;
  for (const [name, atc, icd] of meds) {
    snap.data.medication.rObject.push({
      r: 900 + snap.data.medication.rObject.length, drug_code: name, drug_ename: name,
      drug_atc7_code: atc, drug_date: latest, day: 28, icd_code: icd,
    });
  }
  const { html } = await generateReport(snap);
  const data = JSON.parse(html.match(/<script type="application\/json" id="nhitw-data">([\s\S]*?)<\/script>/)[1]);
  return { html, data };
}

test('假資料尿 Cre 61.4 及血液與尿液記號矛盾時均排除', async () => {
  const fixture = JSON.parse(readFileSync(new URL('../test_data/Fake_Data_250402.json', import.meta.url)));
  const urine = fixture.lab.rObject.find((r) => r.order_code === '09016C' && r.assay_item_name === 'Creatinine(U)' && r.assay_value === '61.4');
  assert.ok(urine);
  const original = await report([urine]);
  assert.equal(original.data.risk.kdigo.egfrStatus, 'none');
  assert.equal(original.data.risk.preventInputs.egfr, null);
  assert.ok(!original.data.elderly.results.some((r) => r.id === 'STOPP-E6'));

  for (const excluded of [
    { ...urine, real_inspect_date: latest },
    cre('5', { inspect_mode: '尿液', order_name: 'Serum creatinine' }),
    cre('5', { assay_item_name: 'Creatinine(U)', inspect_mode: '血清' }),
    cre('5', { order_name: 'Ｕ－Ｃｒｅ', inspect_mode: 'Blood' }),
    cre('5', { order_name: 'Urine Creatinine' }),
    cre('5', { order_code: '09016C', inspect_mode: '血清' }),
  ]) {
    const { data } = await report([excluded, egfr('80', { real_inspect_date: older })]);
    assert.equal(data.risk.kdigo.egfrDate, '2026-06-25');
    assert.equal(data.risk.kdigo.egfr.value, 80);
    const pending = await report([excluded, egfr('80', { unit_data: '' })]);
    assert.deepEqual(pending.data.risk.kdigo.options, []);
  }
  for (const inspect_mode of ['血液', '血液(血清)', '血清', '血漿', 'Serum', 'Plasma', '']) {
    const { data } = await report([cre('1.2', { order_code: 'LOCAL-CRE', inspect_mode })]);
    assert.equal(data.risk.kdigo.egfr.origin, 'creatinine', inspect_mode);
  }
});

test('三筆 eGFR 80 合併並計來源，先保留同日院所與 Cre，有空位才列較舊值', async () => {
  const copies = [1, 2, 3].map((i) => egfr('80', { r: i, hosp: `測試院${i};門診;${i}`, assay_method: '健保署計算' }));
  const rows = [...copies, copies[0], egfr('12'), cre('5'), egfr('35', { real_inspect_date: older })];
  const { data, html } = await report(rows);
  const options = data.risk.kdigo.options;
  assert.equal(data.risk.kdigo.egfrStatus, 'pending');
  assert.deepEqual(options.map((o) => [o.stage, o.source, o.older]), [
    ['G2', 'reported', false], ['G5', 'reported', false], ['G5', 'creatinine', false],
  ]);
  assert.equal(options[0].sourceCount, 3);
  assert.equal(options[1].rules['STOPP-E6'], true);
  assert.match(html, /3 個來源/);
  assert.equal((html.match(/name="egfr-option"/g) || []).length >= 3, true);

  const resend = await report([copies[0], copies[0], copies[0], egfr('12'), cre('5'), egfr('35', { real_inspect_date: older })]);
  assert.equal(resend.data.risk.kdigo.options[0].sourceCount, 1);
  assert.ok(resend.data.risk.kdigo.options.some((o) => o.stage === 'G5' && o.rules['STOPP-E6'] === true));

  const fallback = await report([...copies, egfr('12'), egfr('35', { real_inspect_date: older })]);
  assert.deepEqual(fallback.data.risk.kdigo.options.map((o) => [o.egfr, o.older]), [[80, false], [12, false], [35, true]]);

  const hf = await report([egfr('30'), egfr('31'), egfr('35'), egfr('42'), egfr('80', { unit_data: '' })], [['TEST LOOP', 'C03CA01', 'I50.9']]);
  assert.deepEqual(hf.data.risk.kdigo.options.map((o) => o.egfr), [30, 31, 35]);
  assert.deepEqual(hf.data.risk.kdigo.options.slice(0, 2).map((o) => o.rules['START-B7']), [false, true]);
});

const acei = [['TEST ACEI', 'C09AA01', 'I10']];

test('同層跨門檻的界限不蓋過已命中的血鉀、LDL 與血鈉，16:00 則以較晚列判斷', async () => {
  const morning = { real_inspect_date: `${latest} 08:00`, hosp: '甲院;門診;1' };
  const meds = [...acei, ['TEST SSRI', 'N06AB06', 'F32.9']];
  const sodium = (v, extra) => lab('09021C', 'Na', v, 'mmol/L', extra);
  for (const later of [false, true]) {
    const bounds = { hosp: '乙院;門診;2', ...(later ? { real_inspect_date: `${latest} 16:00` } : {}) };
    const { data } = await report([
      potassium('5.8', morning), potassium('<6.2', bounds), ldl('210', morning), ldl('<240', bounds),
      sodium('128', morning), sodium('>125', bounds),
    ], meds);
    const { results, pending } = data.elderly;
    for (const [id, raw] of [['STOPP-B12', '5.8'], ['STOPP-D6', '128']]) {
      assert.equal(pending.some((r) => r.id === id), later, id);
      assert.deepEqual(results.find((r) => r.id === id)?.labSelections.map((s) => [s.raw, s.hosp]), later ? undefined : [[raw, '甲院']]);
    }
    const ldlFlag = data.risk.ascvd.other.find((r) => r.key === 'ldl190');
    assert.equal(ldlFlag.status === 'pending', later);
    assert.equal(ldlFlag.labSelection.raw, later ? '<240' : '210');
    assert.equal(ldlFlag.labSelection.hosp, later ? '乙院' : '甲院');
  }
});

test('K 5.0 搭配確定超標或跨門檻的界限，分別命中或待確認', async () => {
  const initial = potassium('5.0', { real_inspect_date: `${latest} 08:00` });
  for (const [raw, hit] of [['>5.5', true], ['<6.2', false]]) {
    const bounds = [potassium(raw, { hosp: '乙院;門診;2' })];
    if (hit) bounds.push(potassium('<6.3'));
    const { data } = await report([initial, ...bounds], acei);
    assert.equal(data.elderly.pending.some((r) => r.id === 'STOPP-B12'), !hit);
    const rule = (hit ? data.elderly.results : data.elderly.pending).find((r) => r.id === 'STOPP-B12');
    assert.deepEqual(rule?.labSelections.map((s) => [s.raw, s.hosp]), [[raw, '乙院']]);
  }
});

test('KDIGO 保留確定 A3 與持續異常，A 期和兩條 START 各自核對界限', async () => {
  const morning = { real_inspect_date: `${latest} 08:00`, hosp: '甲院;門診;1' };
  const bound = { hosp: '乙院;門診;2' };
  const prior = acr('120', { real_inspect_date: older });
  for (const [value, limit, stage, e4Hit] of [['500', '<600', 'A3', true], ['120', '<600', null, false], ['120', '<300', 'A2', false]]) {
    const { data, html } = await report([egfr('80'), prior, acr(value, morning), acr(limit, bound)]);
    const { kdigo } = data.risk;
    assert.deepEqual([kdigo.aStage, kdigo.chronic], [stage, 'yes']);
    assert.equal(kdigo.albuminuria.labSelection.raw, stage ? value : limit);
    const { results, pending } = data.elderly;
    assert.equal(results.some((r) => r.id === 'START-E4'), e4Hit);
    assert.equal(pending.some((r) => r.id === 'START-E4'), stage === null);
    assert.equal(results.find((r) => r.id === 'START-J1')?.labSelections[0].hosp, '甲院');
    if (stage === null) assert.match(html, /UACR 待確認.*分期/);
  }
  const upcr = (v, extra) => lab('09040C', 'UPCR', v, 'mg/g', extra);
  const { data } = await report([egfr('80'), upcr('600', morning), upcr('<700', bound)]);
  assert.deepEqual([data.risk.kdigo.aStage, data.risk.kdigo.albuminuria.labSelection.raw], ['A3', '600']);
});

test('Child-Pugh 依確定分帶選值，只有還可能更嚴重才待確認', async () => {
  const morning = { real_inspect_date: `${latest} 08:00`, hosp: '甲院;門診;1' };
  const bound = { hosp: '乙院;門診;2' };
  const bil = (v, extra) => lab('09029C', 'Total Bilirubin', v, 'mg/dL', extra);
  for (const [value, limit, biliary, grade] of [['5.0', '<6', false, 3], ['2.5', '<6', false, null],
    ['2.5', '<3', false, 2], ['5.0', '<6', true, 2], ['5.0', '>=10', true, null]]) {
    const diagnoses = biliary ? [['TEST PBC', 'A05AA02', 'K74.3']] : [];
    const { data } = await report([bil(value, morning), bil(limit, bound)], diagnoses);
    const cp = data.risk.childPugh;
    assert.equal(cp.biliary.value, biliary);
    assert.equal(cp.labPoints.bilirubin, grade);
    assert.equal(cp.bilirubinMgDl.labSelection.hosp, grade === null ? '乙院' : '甲院');
  }
});

test('PREVENT 血脂用能確定的較不利值，較不利界限本身成立時留白', async () => {
  const morning = { real_inspect_date: `${latest} 08:00`, hosp: '甲院;門診;1' };
  const bound = { hosp: '乙院;門診;2' };
  const tc = (v, extra) => lab('09001C', 'Total cholesterol', v, 'mg/dL', extra);
  const hdl = (v, extra) => lab('09043C', 'HDL-C', v, 'mg/dL', extra);
  for (const [limits, expected, hosp] of [[['<240', '>30'], [210, 45], '甲院'], [['>230', '<40'], [null, null], '乙院']]) {
    const { data, html } = await report([tc('210', morning), hdl('45', morning), tc(limits[0], bound), hdl(limits[1], bound)]);
    const { preventInputs, preventLabSelections } = data.risk;
    assert.deepEqual([preventInputs.tcMgDl, preventInputs.hdlMgDl], expected);
    assert.deepEqual([preventLabSelections.tcMgDl.hosp, preventLabSelections.hdlMgDl.hosp], [hosp, hosp]);
    if (expected[0] === null) {
      assert.match(html, /id="pv-tc" step="1" value=""><\/label><span class="sub">檢驗值僅有界限,請手動填/);
      assert.match(html, /id="pv-hdl" step="1" value=""><\/label><span class="sub">檢驗值僅有界限,請手動填/);
    }
  }
});

test('08:00 的正常鉀與 LDL 不排除無時間的較高值', async () => {
  const morning = { real_inspect_date: `${latest} 08:00` };
  const untimed = { hosp: '乙院;門診;2' };
  const { data } = await report([potassium('4.1', morning), potassium('6.2', untimed), ldl('120', morning), ldl('240', untimed)], acei);
  const k = data.elderly.results.find((r) => r.id === 'STOPP-B12')?.labSelections[0];
  const ld = data.risk.ascvd.other.find((r) => r.key === 'ldl190')?.labSelection;
  assert.deepEqual([k?.raw, k?.hosp, ld?.raw, ld?.hosp], ['6.2', '乙院', '240', '乙院']);
  const summary = data.labs.find((s) => s.orderCode === '09022C').latest;
  assert.equal(summary.value, null);
  assert.deepEqual(new Set(summary.values.map((p) => p.value)), new Set(['4.1', '6.2']));
});

test('同日無時間的較高 UACR 與 UPCR 參與分期和用藥判斷', async () => {
  const morning = { real_inspect_date: `${latest} 08:00` };
  const untimed = { hosp: '乙院;門診;2' };
  const { data } = await report([egfr('80'), acr('10', morning), acr('500', untimed)]);
  assert.equal(data.risk.kdigo.aStage, 'A3');
  assert.equal(data.risk.kdigo.albuminuria.value, 500);
  assert.equal(data.risk.kdigo.albuminuria.labSelection.hosp, '乙院');
  for (const id of ['START-E4', 'START-J1']) {
    const selection = data.elderly.results.find((r) => r.id === id)?.labSelections[0];
    assert.deepEqual([selection?.raw, selection?.hosp], ['500', '乙院']);
  }
  const upcr = (value, extra) => lab('09040C', 'UPCR', value, 'mg/g', extra);
  const fallback = await report([egfr('80'), upcr('100', morning), upcr('600', untimed)]);
  const { aStage, albuminuria } = fallback.data.risk.kdigo;
  assert.deepEqual([aStage, albuminuria.source, albuminuria.value, albuminuria.labSelection.hosp], ['A3', 'UPCR', 600, '乙院']);
});

test('Child-Pugh 與 PREVENT 保留無時間的較不利檢驗及其來源', async () => {
  const morning = { real_inspect_date: `${latest} 08:00` };
  const untimed = { hosp: '乙院;門診;2' };
  const { data } = await report([
    lab('09029C', 'Total Bilirubin', '1.0', 'mg/dL', morning), lab('09029C', 'Total Bilirubin', '5.0', 'mg/dL', untimed),
    lab('09001C', 'Total cholesterol', '180', 'mg/dL', morning), lab('09001C', 'Total cholesterol', '220', 'mg/dL', untimed),
    lab('09043C', 'HDL-C', '50', 'mg/dL', morning), lab('09043C', 'HDL-C', '35', 'mg/dL', untimed),
  ]);
  const { childPugh, preventInputs, preventLabSelections } = data.risk;
  assert.deepEqual([childPugh.bilirubinMgDl.value, childPugh.labPoints.bilirubin], [5, 3]);
  assert.equal(childPugh.bilirubinMgDl.labSelection.hosp, '乙院');
  assert.deepEqual([preventInputs.tcMgDl, preventInputs.hdlMgDl], [220, 35]);
  assert.deepEqual([preventLabSelections.tcMgDl.hosp, preventLabSelections.hdlMgDl.hosp], ['乙院', '乙院']);
});

test('UACR、Child-Pugh 與 PREVENT 忽略明確較早的無效值，缺時間仍待確認', async () => {
  const late = { real_inspect_date: `${latest} 16:00` };
  const bil = (value, extra) => lab('09029C', 'Total Bilirubin', value, 'mg/dL', extra);
  const tc = (value, extra) => lab('09001C', 'Total cholesterol', value, 'mg/dL', extra);
  for (const [invalidTime, expected] of [[{ real_inspect_date: `${latest} 08:00` }, [50, 1, 200]], [undefined, [null, null, null]]]) {
    const { data: { risk } } = await report([
      acr('50', late), acr('***', invalidTime), bil('1', late), bil('***', invalidTime), tc('200', late), tc('***', invalidTime),
    ]);
    assert.deepEqual([risk.kdigo.albuminuria?.value ?? null, risk.childPugh.labPoints.bilirubin, risk.preventInputs.tcMgDl], expected);
  }
});

test('無時間的不可判讀鉀、LDL 與鈉使正常值待確認，已命中則保留', async () => {
  const sodium = (value, extra) => lab('09021C', 'Na', value, 'mmol/L', extra);
  const meds = [...acei, ['TEST THIAZIDE', 'C03AA03', 'I10'], ['TEST SSRI', 'N06AB06', 'F32.9']];
  const invalid = { hosp: '乙院;門診;2' };
  for (const knownTime of [undefined, { real_inspect_date: `${latest} 08:00` }]) {
    for (const [k, ld, na, hit] of [['4.1', '120', '135', false], ['5.8', '210', '128', true]]) {
      const { data } = await report([
        potassium(k, knownTime), potassium('***', invalid), ldl(ld, knownTime), ldl('***', invalid), sodium(na, knownTime), sodium('***', invalid),
      ], meds);
      const flag = data.risk.ascvd.other.find((r) => r.key === 'ldl190');
      assert.ok(flag);
      assert.equal(flag.status === 'pending', !hit);
      for (const id of ['STOPP-B9', 'STOPP-B12', 'STOPP-D6']) {
        assert.equal(data.elderly.results.some((r) => r.id === id), hit, id);
        assert.equal(data.elderly.pending.some((r) => r.id === id), !hit, id);
      }
    }
  }
});

test('LDL、鉀與鈉的較晚不可判讀檢驗使用藥與風險門檻待確認', async () => {
  const sodium = (value, options) => lab('09021C', 'Na', value, 'mmol/L', options);
  const meds = [...acei, ['TEST THIAZIDE', 'C03AA01', 'I10'], ['TEST SSRI', 'N06AB03', 'F32.9']];
  const early = { real_inspect_date: `${latest} 08:00` };
  const late = { real_inspect_date: `${latest} 16:00` };
  for (const [validTime, invalidTime, pending] of [[early, late, true], [late, early, false], [late, late, true]]) {
    const { data } = await report([
      ldl('210', validTime), ldl('***', invalidTime),
      potassium('5.8', validTime), potassium('***', invalidTime),
      sodium('128', validTime), sodium('***', invalidTime),
    ], meds);
    const ldlFlag = data.risk.ascvd.other.find((r) => r.key === 'ldl190');
    assert.ok(ldlFlag);
    assert.equal(ldlFlag.status === 'pending', pending);
    for (const id of ['STOPP-B9', 'STOPP-B12', 'STOPP-D6']) {
      assert.equal(data.elderly.pending.some((r) => r.id === id), pending, id);
      assert.equal(data.elderly.results.some((r) => r.id === id), !pending, id);
    }
  }
});

test('全形小寫醫令碼在檢驗摘要、ASCVD 與 STOPP 使用同一標準碼', async () => {
  const rows = [
    ldl('210', { order_code: '　０９０４４ｃ ' }), ldl('170', { real_inspect_date: older }),
    potassium('5.8', { order_code: ' ０９０２２ｃ　' }),
  ];
  const { priority } = analyzeLabs({ labdata: rows });
  assert.deepEqual(priority.map((s) => [s.orderCode, s.latest.value, s.count]), [
    ['09044C', '210', 2], ['09022C', '5.8', 1],
  ]);
  const { data } = await report(rows, acei);
  assert.ok(data.risk.ascvd.other.some((r) => r.key === 'ldl190' && r.labSelection.raw === '210'));
  assert.ok(data.elderly.results.some((r) => r.id === 'STOPP-B12' && r.labSelections[0].raw === '5.8'));
});

test('不同的遮蔽醫令碼各自保留在完整紀錄，不產生跨檢驗趨勢', async () => {
  const rows = [
    lab('LOCAL/TBIL', 'RESULT', '1.2', 'mg/dL', { real_inspect_date: older }),
    lab('LOCAL/GLU', 'RESULT', '150', 'mg/dL'),
  ];
  const analysis = analyzeLabs({ labdata: rows });
  assert.equal(new Set(analysis.rows.map((r) => r.seriesKey)).size, 2);
  assert.deepEqual(analysis.others, []);
  const { data, html } = await report(rows);
  const history = html.match(/<table id="hist-lab"[\s\S]*?<\/table>/)[0];
  assert.match(history, /2026-06-25[^\n]*\n[^\n]*>RESULT<[^\n]*>1\.2</);
  assert.match(history, /2026-11-25[^\n]*\n[^\n]*>RESULT<[^\n]*>150</);
  assert.doesNotMatch(html, /<svg class="trend"|LOCAL\/(?:TBIL|GLU)/);
  assert.deepEqual(data.labs, []);
});

test('同一遮蔽醫令碼的全形與大小寫異體共用序列與去重鍵', async () => {
  const glucose = lab('LOCAL/GLU', 'RESULT', '150', 'mg/dL');
  const glucoseAlias = { ...glucose, order_code: '　ｌｏｃａｌ／ｇｌｕ ' };
  const distinctCode = { ...glucose, order_code: 'LOCAL/TBIL' };
  const sameDay = [glucose, glucoseAlias, distinctCode];
  assert.equal(analyzeLabs({ labdata: sameDay }).rows.length, 2);
  assert.equal(readRiskLabs(sameDay).rows.length, 2);

  const { data, html } = await report([
    glucose, glucoseAlias, lab('local/glu', 'RESULT', '135', 'mg/dL', { real_inspect_date: older }),
    lab('LOCAL/TBIL', 'RESULT', '1.4', 'mg/dL'),
    lab('　ｌｏｃａｌ／ｔｂｉｌ ', 'RESULT', '1.2', 'mg/dL', { real_inspect_date: older }),
  ]);
  const series = data.labs.map((s) => [s.latest.value, s.previous?.value, s.count, s.orderCode]);
  assert.deepEqual(series.sort(), [['1.4', '1.2', 2, ''], ['150', '135', 2, '']]);
  assert.doesNotMatch(html, /LOCAL\/(?:TBIL|GLU)/i);
});

test('STOPP-B12 與 LDL ≥190 採同日較高值，未知單位待確認', async () => {
  const cases = [
    { values: [potassium('5.8'), potassium('6.1', { unit_data: 'mEq/L' }), ldl('195'), ldl('210')], state: 'hit' },
    { values: [potassium('>5.5'), potassium('6.1'), ldl('195'), ldl('5.5', { unit_data: 'mmol/L' })], state: 'hit' },
    { values: [potassium('4.1'), potassium('6.1'), ldl('180'), ldl('210')], state: 'hit' },
    { values: [potassium('5.8'), potassium('6.1', { unit_data: 'U' }), ldl('195'), ldl('210', { unit_data: 'U' })], state: 'pending' },
    { values: [potassium('4.1'), potassium('5.3'), ldl('160'), ldl('180')], state: 'clear' },
    { values: [potassium('5.8'), potassium('AB12345678'), ldl('195'), ldl('***')], state: 'hit' },
  ];
  for (const { values, state } of cases) {
    for (const rows of [values, [...values].reverse()]) {
      const { data, html } = await report(rows, acei);
      const ld = data.risk.ascvd.other.find((r) => r.key === 'ldl190');
      assert.equal(data.elderly.results.some((r) => r.id === 'STOPP-B12'), state === 'hit');
      assert.equal(data.elderly.pending.some((r) => r.id === 'STOPP-B12'), state === 'pending');
      assert.equal(!!ld && ld.status !== 'pending', state === 'hit');
      assert.equal(ld?.status === 'pending', state === 'pending');
      if (state === 'pending') {
        assert.match(html, /待確認<\/span><div class="sub">STOPP-B12/);
        assert.match(html, /LDL-C ≥ 190 mg\/dL 待確認/);
      }
    }
  }

  const sodium = (value, options) => lab('09021C', 'Na', value, 'mmol/L', options);
  const meds = [['TEST THIAZIDE', 'C03AA03', 'I10'], ['TEST SSRI', 'N06AB06', 'F32.9']];
  const hit = await report([sodium('127'), sodium('129')], meds);
  const split = await report([sodium('127'), sodium('130')], meds);
  for (const id of ['STOPP-B9', 'STOPP-D6']) {
    assert.ok(hit.data.elderly.results.some((r) => r.id === id), id);
    assert.ok(split.data.elderly.results.some((r) => r.id === id), id);
  }
});

test('START-E4 與 START-J1 採較高 UACR，未知單位待確認', async () => {
  const hit = await report([egfr('80'), acr('310'), acr('38', { unit_data: 'mg/mmol' })]);
  assert.ok(hit.data.elderly.results.some((r) => r.id === 'START-E4'));
  assert.ok(hit.data.elderly.results.some((r) => r.id === 'START-J1'));
  const split = await report([egfr('80'), acr('20'), acr('330')]);
  const unknown = await report([egfr('80'), acr('350', { unit_data: 'mg/g/U' }), acr('330')]);
  for (const id of ['START-E4', 'START-J1']) {
    assert.ok(split.data.elderly.results.some((r) => r.id === id));
    assert.ok(unknown.data.elderly.pending.some((r) => r.id === id));
    assert.ok(!unknown.data.elderly.results.some((r) => r.id === id));
  }
});

test('無採檢時間的同日鉀摘要逐筆標示且 HTML 與 JSON 不受列序影響', async () => {
  const rows = [potassium('4.1', { r: 1 }), potassium('5.8', { r: 2 })];
  const a = await report(rows);
  const b = await report([...rows].reverse());
  assert.equal(a.html === b.html, true);
  assert.deepEqual(a.data, b.data);
  const k = a.data.labs.find((s) => s.orderCode === '09022C');
  assert.equal(k.latest.status, 'multiple');
  assert.deepEqual(k.latest.values.map((v) => [v.value, v.status]), [['4.1', 'normal'], ['5.8', 'high']]);
  assert.match(a.html, /當日多值/);

  const high = await report([potassium('5.8'), potassium('6.1')]);
  assert.equal(high.data.labs.find((s) => s.orderCode === '09022C').latest.status, 'high');
  const low = await report([potassium('3.2'), potassium('3.4')]);
  assert.equal(low.data.labs.find((s) => s.orderCode === '09022C').latest.status, 'low');
  const timed = await report([
    potassium('5.8', { real_inspect_date: `${latest} 08:00:00` }),
    potassium('4.1', { real_inspect_date: `${latest} 10:00:00` }),
  ]);
  assert.equal(timed.data.labs.find((s) => s.orderCode === '09022C').latest.value, '4.1');
});

test('相同 r 與原始內容的 K 只保留一筆，另一筆相同結果但不同 r 仍保留', async () => {
  const row = potassium('5.8', { r: 18 });
  const previous = potassium('4.1', { r: 12, real_inspect_date: older });
  const { data, html } = await report([row, { ...row }, previous]);
  const k = data.labs.find((s) => s.orderCode === '09022C');
  assert.deepEqual(k.points.map((p) => p.value), ['5.8', '4.1']);
  const hist = html.match(/<table id="hist-lab"[\s\S]*?<\/table>/)[0];
  const trend = html.match(/<svg class="trend"[\s\S]*?<\/svg>/)[0];
  assert.equal((hist.match(/>5\.8/g) || []).length, 1);
  assert.equal((trend.match(/2026-11-25 5\.8/g) || []).length, 1);
  const separate = await report([row, { ...row, r: 19 }, previous]);
  assert.equal(separate.data.labs.find((s) => s.orderCode === '09022C').points.length, 3);
  const unkeyed = potassium('5.8');
  const noId = await report([unkeyed, { ...unkeyed }, previous]);
  assert.equal(noId.data.labs.find((s) => s.orderCode === '09022C').points.length, 2);
});
