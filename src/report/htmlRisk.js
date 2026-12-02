// 「心血管、腎臟與肝臟風險」區塊：ASCVD 狀態＋PREVENT 計算器、KDIGO 熱圖、Child-Pugh。
import { egfrSourceText, egfrValueText, HEAT_LABEL, kdigoRisk } from './riskScores.js';
import { labSelectionText, labValueText, redactFreeText } from './util.js';

function esc(value) {
  return redactFreeText(value ?? '')
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

// 依診斷碼推得的項目一律加這個標記（診斷碼可能是排除診斷或暫定碼）
export const DX_CHIP = '<span class="dxflag" title="依診斷碼推得，可能為排除診斷或暫定碼，請核對">依診斷碼</span>';

function evidenceList(evidence) {
  if (!evidence || !evidence.length) return '';
  return `<div class="sub">${evidence.slice(0, 4).map((e) => `${esc(e.code)} ${esc(e.name)}（${esc(e.visitCount)} 次，最近 ${esc(e.lastDate)}）`).join('<br>')}${evidence.length > 4 ? `<br>…另 ${evidence.length - 4} 個代碼` : ''}</div>`;
}

function ascvdCard(ascvd, pv) {
  const missing = ascvd.incompleteSources.length
    ? `<p class="warn-text">部分診斷來源未取得（${ascvd.incompleteSources.map(esc).join('、')}）。</p>` : '';
  const other = ascvd.other.filter((x) => x.status !== 'pending');
  const pending = ascvd.other.filter((x) => x.status === 'pending').map((x) => `<p class="warn-text">${esc(x.label)}</p>`).join('');
  if (ascvd.secondaryPrevention) {
    return `<div class="riskcard"><h3>ASCVD</h3>
<p><b class="warn-big">已有臨床 ASCVD（次級預防）</b>${DX_CHIP}：PREVENT 等初級預防風險計算不適用。</p>
<ul>${ascvd.established.map((x) => `<li>${esc(x.label)}${DX_CHIP}${evidenceList(x.evidence)}</li>`).join('')}</ul>
${other.length ? `<p class="hint">其他高風險狀態：${other.map((x) => `${esc(x.label)}${x.basis === 'dx' ? DX_CHIP : ''}`).join('、')}</p>` : ''}
${pending}${missing}<p class="hint">依診斷碼判斷，可能含排除診斷或暫定碼，請核對。</p></div>`;
  }
  const num = (id, key, step = '1') => `<label>${esc({ age: '年齡', tcMgDl: '總膽固醇 mg/dL', hdlMgDl: 'HDL-C mg/dL', egfr: 'eGFR', sbp: '收縮壓 mmHg', bmi: 'BMI（選填）' }[key])}
<input type="number" id="${id}" step="${step}" value="${esc(pv[key].value ?? '')}"></label><span class="sub"${key === 'egfr' ? ' id="pv-egfr-source"' : ''}>${esc(pv[key].source)}</span>`;
  // 有／無／未確認三態：雲端無法確定（null）時兩個都不選，醫師須作答才算得出來
  const chk = (id, key, label) => `<span>${esc(label)}${(pv[key].basis || []).includes('dx') ? DX_CHIP : ''}</span> <label><input type="radio" name="${id}" id="${id}-y"${pv[key].value === true ? ' checked' : ''}> 有</label> <label><input type="radio" name="${id}" id="${id}-n"${pv[key].value === false ? ' checked' : ''}> 無</label><span class="sub">${esc(pv[key].source)}</span>`;
  return `<div class="riskcard"><h3>ASCVD：PREVENT 10 年風險</h3>
${missing || '<p class="hint">已取得的診斷碼未見臨床 ASCVD。</p>'}
<p class="hint">下列數值已由雲端預填（可修改），請補上<b>今日收縮壓</b>與<b>是否抽菸</b>後按「計算」。適用 30–79 歲、無已知心血管疾病者；PREVENT 以美國族群建立，尚未在台灣驗證，僅供參考。</p>
${other.length ? `<p class="warn-text">高風險狀態：${other.map((x) => `${esc(x.label)}${x.basis === 'dx' ? DX_CHIP : ''}`).join('、')}</p>` : ''}
${pending}
<div class="pvform">
<div>${num('pv-age', 'age')}</div>
<div><label>性別 <select id="pv-sex"><option value="">未選</option><option value="male"${pv.sex.value === 'male' ? ' selected' : ''}>男</option><option value="female"${pv.sex.value === 'female' ? ' selected' : ''}>女</option></select></label></div>
<div>${num('pv-tc', 'tcMgDl')}</div>
<div>${num('pv-hdl', 'hdlMgDl')}</div>
<div>${num('pv-egfr', 'egfr', '0.1')}</div>
<div class="need">${num('pv-sbp', 'sbp')}</div>
<div class="need"><span>抽菸</span> <label><input type="radio" name="pv-smk" id="pv-smk-y"> 有</label> <label><input type="radio" name="pv-smk" id="pv-smk-n"> 無</label><span class="sub">${esc(pv.smoking.source)}</span></div>
<div class="tri">${chk('pv-dm', 'dm', '糖尿病')}</div>
<div class="tri">${chk('pv-bptx', 'bpTx', '使用降血壓藥')}</div>
<div class="tri">${chk('pv-statin', 'statin', '使用 statin')}</div>
<div><span>身高／體重（選填，心衰竭風險用）</span><span><input type="number" class="hw-h" step="0.1" min="30" max="250"> cm <input type="number" class="hw-w" step="0.1" min="1" max="350"> kg</span><span class="sub">BMI <b class="bmi-val">—</b>（與流感區的身高體重連動）</span></div>
</div>
${missing ? '<p><label><input type="checkbox" id="pv-confirm"> 已確認無已知心血管疾病，適用 PREVENT</label></p>' : ''}
<button type="button" id="pv-calc">計算</button> <span id="pv-out" class="pvout"></span>
<p class="hint">係數：AHA PREVENT 基礎模型（Khan SS, Circulation 2024），計算於本頁內完成，不連網。</p></div>`;
}

const KDIGO_STAGE_HINT = 'G1–G2 合併 A1 且無其他腎損傷證據時不符合 CKD。分期依本卡採用的檢驗。';
const KDIGO_WAIT = '待選擇 eGFR 後判斷';

function chronicText({ chronic, chronicEvidence }) {
  return {
    yes: `持續 ≥3 個月：是（較早異常值 ${chronicEvidence}）`,
    not_shown: '持續 ≥3 個月：雲端資料中未見 3 個月前的異常值（CKD 診斷需異常持續 >3 個月）',
    normal: '持續 ≥3 個月：未見異常（eGFR ≥60 且無白蛋白尿證據）',
    unknown: '持續 ≥3 個月：待確認（資料不足）',
  }[chronic];
}

function egfrOptions(options) {
  if (!options.length) return '';
  return `<fieldset><legend>請核對後選擇 eGFR</legend>${options.map((o, i) => {
    const source = [o.older ? '較舊' : '', o.sourceLabel, o.hosp, o.date].filter(Boolean).join('，');
    const result = `eGFR ${egfrValueText({ value: o.egfr, op: o.op, origin: o.source, raw: o.value })}（${o.stage}）`;
    const { aStage, risk } = o.kdigo;
    return `<div><label><input type="radio" name="egfr-option" value="${i}" autocomplete="off"
      data-stage="${esc(result)}" data-source="${esc(source)}" data-exact="${o.op === '=' ? esc(o.egfr) : ''}"
      data-g="${esc(o.stage)}" data-a="${esc(aStage)}" data-risk="${esc(risk)}" data-risk-label="${esc(HEAT_LABEL[risk])}"
      data-chronic="${esc(chronicText(o.kdigo))}" data-stage-hint="${esc(aStage ? KDIGO_STAGE_HINT : 'A 期待確認。')}">
      選項 ${i + 1}：${esc(source)}，原值 ${esc(o.value)} ${esc(o.unit)} → ${esc(result)}。</label>
      <div class="sub">${esc(o.reason)}（${esc(o.sourceCount)} 個來源）${o.labSelection?.sameDayOtherCount ? `，同日另有 ${esc(o.labSelection.sameDayOtherCount)} 筆` : ''}</div></div>`;
  }).join('')}</fieldset>`;
}

function kdigoCard(k) {
  const gs = ['G1', 'G2', 'G3a', 'G3b', 'G4', 'G5'];
  const as = ['A1', 'A2', 'A3'];
  const pending = k.egfrStatus === 'pending';
  const pendingWithoutOptions = pending && !k.options.length;
  const grange = { G1: '≥90', G2: '60–89', G3a: '45–59', G3b: '30–44', G4: '15–29', G5: '<15' };
  const grid = `<table class="heat" id="kdigo-heatmap"><thead><tr><th></th>${as.map((a) => `<th>${a}<div class="sub">${{ A1: '<30', A2: '30–300', A3: '>300' }[a]}</div></th>`).join('')}</tr></thead><tbody>${
    gs.map((g) => `<tr><th>${g}<div class="sub">${grange[g]}</div></th>${as.map((a) => {
      const here = !pending && (k.gStage === g && (!k.aStage || k.aStage === a) || !k.gStage && k.aStage === a);
      return `<td class="h-${kdigoRisk(g, a)}${here ? ' here' : ''}" data-g="${g}" data-a="${a}">${here ? '●' : ''}</td>`;
    }).join('')}</tr>`).join('')}</tbody></table>`;
  const currentValues = k.egfrRawValues.length ? `，原值 ${k.egfrRawValues.map(esc).join('、')}` : '';
  const pendingEgfr = k.egfrDate
    ? `待確認（${esc(k.egfrDate)}${currentValues}）。${esc(k.egfrIssue)}` : esc(k.egfrIssue || '待確認');
  const egfrText = (p) => `${esc(egfrValueText(p))}${p.origin === 'creatinine' ? `，${esc(egfrSourceText(p))}` : `（${esc(p.date)}，${esc(p.source)}）${p.labSelection ? `（${esc(labSelectionText(p.labSelection))}）` : ''}`}`;
  const alternatives = k.egfrAlternatives.filter((p) => p.date === k.egfrDate);
  const sameStage = alternatives.length > 0 && alternatives.every((p) => p.stage === k.gStage);
  return `<div class="riskcard"><h3>KDIGO 慢性腎臟病分期</h3>
<p class="score" aria-live="polite">${pending ? '<b id="kdigo-selection" class="warn-text">腎功能待確認</b>' : `${k.gStage ? `<b>${esc(k.gStage)}</b>` : 'G ?'} / ${k.aStage ? `<b>${esc(k.aStage)}</b>` : 'A ?'}`} <span id="kdigo-risk" class="lvl${k.risk ? ` h-${esc(k.risk)}` : ''}"${k.risk ? '' : ' hidden'}>${esc(HEAT_LABEL[k.risk])}</span></p>
<p>eGFR：${pending ? pendingEgfr : k.egfr ? `採用 ${egfrText(k.egfr)}` : esc(k.egfrIssue || '查無')}<br>
${sameStage ? `同日另有 ${alternatives.length} 筆結果，分期相同<br>${alternatives.map(egfrText).join('<br>')}<br>` : k.egfrComparison ? `同日另一來源 eGFR：${egfrText(k.egfrComparison)}<br>` : ''}
${!pending && !sameStage && k.egfrRawValues.length > 1 ? `同日原值：${k.egfrRawValues.map(esc).join('、')}<br>` : ''}
${k.albuminuria ? `${esc(k.albuminuria.source)}：${esc(labValueText(k.albuminuria))} mg/g（${esc(labSelectionText(k.albuminuria.labSelection) || k.albuminuria.date)}）${k.albuminuriaIssue ? `<br>${esc(k.albuminuriaIssue)}` : ''}` : `UACR／UPCR：${esc(k.albuminuriaIssue || '查無')}`}</p>
${egfrOptions(k.options)}
<p class="hint" id="kdigo-chronic">${pendingWithoutOptions ? '待確認，請核對原始檢驗' : pending ? `持續 ≥3 個月：${KDIGO_WAIT}` : esc(chronicText(k))}</p>
${grid}
${k.notes.length ? `<p class="warn-text">${k.notes.map(esc).join('；')}</p>` : ''}
${pendingWithoutOptions ? '' : `<p class="hint" id="kdigo-stage-hint">${pending ? `分期：${KDIGO_WAIT}` : KDIGO_STAGE_HINT}</p>`}</div>`;
}

function childPughCard(cp) {
  if (!cp) return '';
  // 輸入框預填：數值完整精度（最多 6 位有效數字）；不等式或無法判讀時留空讓醫師填
  const v = (x) => esc(x?.prefill || '');
  const src = (x, code) => {
    if (!x) return cp.labUnavailable ? '檢驗資料未取得' : `查無（${code}）`;
    const shown = `${esc(x.raw)}${x.unit ? ` ${esc(x.unit)}` : ''}`;
    const conv = x.value !== null && x.op === '=' && String(x.value) !== x.raw ? `（換算 ${esc(Number(x.value.toPrecision(4)))}）` : '';
    return `${shown}${conv}\u3000${esc(x.date)} ${esc(x.hosp)}${x.labSelection?.sameDayOtherCount ? `（同日另有 ${esc(x.labSelection.sameDayOtherCount)} 筆）` : ''}${x.ageDays > 90 ? '（超過 3 個月）' : ''}${x.issue ? `<br><span class="warn-text">${esc(x.issue)}，請手填</span>` : ''}${x.note ? `<br>${esc(x.note)}` : ''}`;
  };
  const bilirubinMode = cp.biliary.value ? 'biliary' : 'standard';
  const activeBilirubin = cp.bilirubinOptions[bilirubinMode];
  const bilirubinPending = '同日檢驗在此切點下無法確定分帶，請核對後手填';
  const bilirubinSources = Object.entries(cp.bilirubinOptions).map(([mode, { result, pending }]) =>
    `<span id="cp-bil-${mode}" class="sub" data-prefill="${pending ? '' : v(result)}" data-pending="${pending}"${mode === bilirubinMode ? '' : ' hidden'}>${result ? src(result, '09029C') : ''}</span>`).join('');
  const bilirubinUnavailable = activeBilirubin.result ? '' : `<span class="sub">${src(null, '09029C')}</span>`;
  const dxList = (list) => list.slice(0, 3).map((d) => `${esc(d.code)}（最近 ${esc(d.lastDate)}）`).join('、');
  const asc = cp.ascites;
  const ascSrc = [asc.dx.length ? `${DX_CHIP} ${dxList(asc.dx)} → 推定輕度` : '雲端無腹水診斷碼 → 假設無', asc.meds.length ? `使用 ${asc.meds.slice(0, 2).map(esc).join('、')}（也常用於心衰竭）` : ''].filter(Boolean).join('；');
  const radio = (name, value, label, selected) =>
    `<label><input type="radio" name="${name}" value="${value}"${selected === value ? ' checked' : ''}> ${label}</label>`;
  const dxNote = cp.dxDependent.length
    ? `${DX_CHIP}${cp.dxDependent.map((k) => ({ ascites: '腹水', biliary: '膽道疾病切點' }[k])).join('、')}依診斷碼推定，請確認`
    : '';
  const est = cp.labsComplete
    ? `<p class="score">依擷取當下的檢驗估計 <b>${esc(cp.estimatedScore)} 分，Class ${esc(cp.estimatedClass)}</b>\u3000${dxNote}</p>
<p class="hint">腹水不確定時範圍 ${esc(cp.scoreRange[0])}–${esc(cp.scoreRange[1])} 分（Class ${esc(cp.classRange[0])}${cp.classRange[0] !== cp.classRange[1] ? `–${esc(cp.classRange[1])}` : ''}）。</p>`
    : `<p class="warn-text">檢驗不齊或無法判定，無法估算${cp.labIssues.length ? `（${cp.labIssues.map((i) => `${({ bilirubin: '總膽紅素', albumin: '白蛋白', inr: 'INR' })[i.item]}：${esc(i.issue)}`).join('；')}）` : ''}；可手動補值後計算。</p>`;
  const cirr = cp.cirrhosisDx.length
    ? `<p class="hint">肝硬化相關診斷碼${DX_CHIP}：${dxList(cp.cirrhosisDx)}</p>`
    : `<p class="hint">雲端未見肝硬化診斷碼${cp.chronicLiverDx.length ? `（慢性肝病${DX_CHIP}：${dxList(cp.chronicLiverDx)}）` : ''}；仍依檢驗估算。</p>`;
  return `<div class="riskcard"><h3>Child-Pugh 肝功能分級</h3>
<p class="hint">劑量調整的參考起點，須臨床確認。</p>
${est}
<ul class="hint" aria-label="自動估算假設">${cp.assumptions.map((assumption) => `<li>${esc(assumption)}</li>`).join('')}</ul>
${cirr}
<div class="pvform">
<div><label>總膽紅素 mg/dL <input type="number" id="cp-bil" step="0.1" value="${activeBilirubin.pending ? '' : v(activeBilirubin.result)}" aria-describedby="cp-bil-status"></label>${bilirubinSources}${bilirubinUnavailable}<span id="cp-bil-status" class="warn-text" aria-live="polite" data-pending-message="${bilirubinPending}">${activeBilirubin.pending ? bilirubinPending : ''}</span></div>
<div><label>白蛋白 g/dL <input type="number" id="cp-alb" step="0.1" value="${v(cp.albumin)}"></label><span class="sub">${src(cp.albumin, '09038C')}</span></div>
<div><label>INR <input type="number" id="cp-inr" step="0.01" value="${v(cp.inr)}"></label><span class="sub">${src(cp.inr, '08026C')}</span></div>
<div class="need"><span>腹水${asc.basis === 'dx' ? DX_CHIP : ''}</span> ${radio('cp-asc', 'none', '無', asc.estimate)} ${radio('cp-asc', 'mild', '輕度', asc.estimate)} ${radio('cp-asc', 'moderate', '中重度', asc.estimate)}<span class="sub">${ascSrc}</span></div>
<div class="need" role="group" aria-label="肝腦病變"><span>肝腦病變</span> ${radio('cp-he', 'none', '無（1 分）', 'none')} ${radio('cp-he', 'grade12', '輕度 grade 1–2（2 分）', 'none')} ${radio('cp-he', 'grade34', '重度 grade 3–4（3 分）', 'none')}</div>
<div class="wide"><label><input type="checkbox" id="cp-biliary"${cp.biliary.value ? ' checked' : ''}> 原發膽汁性膽管炎（PBC）／原發硬化性膽管炎（PSC）（膽紅素切點改 4／10）${cp.biliary.basis === 'dx' ? `${DX_CHIP} ${dxList(cp.biliary.dx)}` : ''}</label>${cp.biliary.hintDx.length ? `<span class="sub">${DX_CHIP}${dxList(cp.biliary.hintDx)}：可能為 PBC／PSC 以外的膽道疾病，未自動勾選，請確認</span>` : ''}</div>
</div>
<button type="button" id="cp-calc" class="calc">重新計算</button> <span id="cp-out" class="pvout" aria-live="polite"></span>
<p class="hint">A：5–6 分、B：7–9 分、C：10–15 分。</p></div>`;
}

export function renderRiskSection(risk) {
  if (!risk) return '';
  return `<section id="risk"><h2>心血管、腎臟與肝臟風險</h2>
<div class="riskgrid">${ascvdCard(risk.ascvd, risk.preventInputs)}${kdigoCard(risk.kdigo)}${childPughCard(risk.childPugh)}</div>
</section>`;
}

export const RISK_CSS = `
.riskgrid{display:flex;flex-wrap:wrap;gap:12px}.riskcard{flex:1 1 360px;border:1px solid #ccc;border-radius:6px;padding:6px 12px}
.riskcard h3{margin:4px 0}.score{font-size:16px}
.pvform{display:grid;grid-template-columns:repeat(auto-fill,minmax(200px,1fr));gap:6px;margin:6px 0}.pvform>div{display:flex;flex-direction:column}
.pvform input[type=number]{width:90px}.pvform input.hw-h,.pvform input.hw-w{width:64px}.pvform .wide{grid-column:1/-1}.pvform .need{background:#fff8e1;border-radius:4px;padding:2px 4px}
#pv-calc,#cp-calc{border:1px solid #1565c0;background:#1565c0;color:#fff;border-radius:4px;padding:4px 14px;cursor:pointer}.pvout{font-weight:bold;margin-left:8px}
table.heat{width:auto;border-collapse:collapse}table.heat td{width:56px;height:24px;text-align:center;font-size:16px}
.h-low{background:#a5d6a7}.h-moderate{background:#fff59d}.h-high{background:#ffb74d}.h-very_high{background:#e57373}
table.heat td.here{outline:3px solid #000;outline-offset:-3px}
.dxflag{display:inline-block;margin:0 4px;padding:0 5px;border:1px solid #6a1b9a;border-radius:8px;color:#6a1b9a;background:#f3e5f5;font-size:11px;font-weight:normal;vertical-align:middle;white-space:nowrap}
`;
