// 單一、自包含、可離線開啟的 HTML 報告。
// - 不引用任何外部資源（CDN、字型、圖片、API）；CSP default-src 'none'。
// - 所有資料內容一律經 esc() 跳脫後以靜態 HTML 輸出；內嵌腳本只做顯示切換，不使用 innerHTML。
// - 趨勢圖於產生時即畫成 inline SVG，不需 JavaScript 也看得到。

import { REPORT_SCRIPT } from './reportScript.js';
import { MED_STATUS, MED_STATUS_LABEL } from './medicationAnalysis.js';
import { REPORT_SOURCES } from './snapshot.js';
import { labResultText, parseRocBirthday, redactFreeText } from './util.js';
import { LEVEL_LABEL } from './controlledDrugs.js';
import { buildMachineData, serializeForScriptTag, MACHINE_DATA_SCHEMA_VERSION } from './machineData.js';
import { renderRiskSection, RISK_CSS } from './htmlRisk.js';
import { renderAllergyStrip, renderAllergySection, ALLERGY_CSS } from './htmlAllergy.js';
import { elderlyCard, renderElderlySection, ELDERLY_CSS } from './htmlElderly.js';

// 同 THIRD-PARTY-NOTICES.md。獨立 HTML 內嵌 PREVENT 係數，須附版權與許可文字。
const PREVENT_MIT_LICENSE = `MIT License

Copyright (c) Martin Mayer

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.`;

export function esc(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

const SOURCE_STATUS_LABEL = {
  success: '完成', no_data: '無資料', failed: '擷取失敗', unauthorized: '未授權', timeout: '逾時',
};

function sourceLabel(src) {
  if (src.status === 'no_data' && src.reason === 'not_listed') return '健保雲端未提供';
  return SOURCE_STATUS_LABEL[src.status] || src.status;
}
const RELEASE_LABEL = { standard: '', modified: '緩釋', enteric: '腸溶', orodispersible: '口溶' };
const FORM_LABEL = {
  oral_solid: '錠劑／膠囊', tablet: '錠劑', capsule: '膠囊', injection: '注射', inhalation: '吸入', topical: '外用',
  liquid: '口服液', granule: '散劑／顆粒', unknown: '劑型未明',
};
const KIND_LABEL = { prescribe: '院所開立', dispense: '藥局調劑', inpatient: '住院用藥' };
const LAB_STATUS = { high: '↑', low: '↓', normal: '' };

const taipeiDateTime = new Intl.DateTimeFormat('sv-SE', {
  timeZone: 'Asia/Taipei', dateStyle: 'short', timeStyle: 'short', hourCycle: 'h23',
});

function fmtDateTime(iso) {
  if (!iso) return '';
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? iso : taipeiDateTime.format(d);
}

function formText(p) {
  const parts = [p.strength, FORM_LABEL[p.formClass] || FORM_LABEL[p.form] || '', RELEASE_LABEL[p.release] || ''].filter(Boolean);
  return parts.join(' ');
}

function statusChip(status) {
  return `<span class="chip st-${esc(status)}">${esc(MED_STATUS_LABEL[status] || status)}</span>`;
}

// ---------- 頁首與資料完整度 ----------

function renderHeader(snap, completeness, navHtml, stripHtml = '') {
  const p = snap.patient;
  // 生日：不合曆法或晚於擷取日時標明，不當成正常生日顯示
  const bd = p.birthday ? (parseRocBirthday(p.birthday) ? (p.age === null || p.age === undefined ? `生日 ${p.birthday}（晚於擷取日或無法計算年齡）` : `生日 ${p.birthday}`) : `生日格式不符（${p.birthday}）`) : '';
  const who = [p.maskedId, p.sex, p.age !== null && p.age !== undefined ? `${p.age} 歲` : '', bd]
    .filter(Boolean).map(esc).join('\u3000');
  const notListed = REPORT_SOURCES.filter((s) => snap.sources[s.key]?.reason === 'not_listed').map((s) => s.label);
  const banner = {
    complete: notListed.length
      ? `<div class="banner ok">資料來源皆已處理；其中健保雲端未提供：${notListed.map(esc).join('、')}（權限清單未列，本報告未查詢，通常表示無紀錄）。</div>`
      : '<div class="banner ok">資料來源皆已完成擷取。</div>',
    partial: `<div class="banner warn"><b>資料不完整：</b>${completeness.issues.map(esc).join('；')}。相關區塊可能缺漏，請勿視為「無資料」。</div>`,
    unusable: `<div class="banner err"><b>資料不可用：</b>${completeness.issues.map(esc).join('；')}</div>`,
  }[completeness.level];
  const rows = REPORT_SOURCES.map((s) => {
    const src = snap.sources[s.key] || { status: 'failed' };
    const cls = src.status === 'success' || src.status === 'no_data' ? 'ok' : 'bad';
    return `<tr><td>${esc(s.label)}</td><td class="${cls}">${esc(sourceLabel(src))}</td>`
      + `<td>${esc(src.recordCount ?? '')}</td><td>${esc(fmtDateTime(src.fetchedAt))}</td><td>${esc(redactFreeText(src.message || ''))}</td></tr>`;
  }).join('');
  const levelChip = {
    complete: '<span class="lvl ok">資料完整</span>',
    partial: '<span class="lvl warn">資料不完整</span>',
    unusable: '<span class="lvl err">資料不可用</span>',
  }[completeness.level];
  // 姓名列與頁籤一起固定在畫面頂端（捲動時仍看得到是哪位病患）
  return `
<div id="topbar">
<header>
  <div class="who"><h1>${esc(p.name || '（姓名未取得）')}</h1><span class="sub">${who}</span>${levelChip}</div>
  <div class="when">擷取 ${esc(fmtDateTime(snap.fetch.completedAt))}（台北時間）</div>
</header>
${stripHtml}
${navHtml}
</div>
<div id="stale-banner" class="banner warn" hidden>此報告已產生超過 <span id="stale-age"></span> 小時，內容可能已過期，請以健保雲端最新資料為準。</div>
${banner}
${p.idVerified ? '' : '<div class="banner err">擷取期間病患識別不一致。</div>'}
<details class="sources"><summary>資料來源狀態</summary>
<table><thead><tr><th>來源</th><th>狀態</th><th>筆數</th><th>擷取時間（台北）</th><th>說明</th></tr></thead><tbody>${rows}</tbody></table>
</details>`;
}

// ---------- 摘要 ----------

function latestLabHtml(latest, unit, withSource = false) {
  const value = (p) => `<b class="lab-${esc(p.status)}">${esc(labResultText(p.value))}${LAB_STATUS[p.status] || ''}</b> ${esc(unit)}`;
  const source = (p) => `${p.hosp ? `（${esc(p.hosp)}）` : ''} 參考值 ${esc(p.reference || '—')}`;
  if (!latest.values) return `${value(latest)} <small>${esc(latest.date)}</small>${withSource ? ` ${source(latest)}` : ''}`;
  const status = LAB_STATUS[latest.status] || '';
  const points = latest.values.map((p) => `<li>${value(p)}${withSource ? ` ${source(p)}` : ''}</li>`).join('');
  return `<span class="lab-${esc(latest.status)}">當日多值${status}</span> <small>${esc(latest.date)}</small><ul>${points}</ul>`;
}

function renderSummary(med, lab, ctl, flu, elderly = null) {
  const current = med ? med.counts[MED_STATUS.CURRENT] : null;
  const keyLabs = lab ? lab.priority.filter((s) => ['09006C', '09015C', '09044C', '09005C'].includes(s.orderCode)).slice(0, 6) : [];
  const labHtml = lab === null ? '<p class="na">檢驗資料未取得</p>'
    : keyLabs.length ? `<ul>${keyLabs.map((s) => `<li><b>${esc(s.displayName)}</b> ${latestLabHtml(s.latest, s.unit)}</li>`).join('')}</ul>`
      : '<p class="na">無重點檢驗紀錄</p>';
  let ctlHtml;
  if (!ctl) ctlHtml = '<p class="na">用藥資料未取得</p>';
  else if (!ctl.available) ctlHtml = `<p class="na">${esc(ctl.reason)}</p>`;
  else {
    const n90 = ctl.summary.filter((s) => s.windows['90'].count > 0);
    ctlHtml = n90.length
      ? `<ul>${n90.map((s) => `<li>${esc(s.levelLabel)} ${esc(s.name)}：30 天內 ${esc(s.windows['30'].count)} 次、90 天內 ${esc(s.windows['90'].count)} 次（最近 ${esc(s.latestDate)}）</li>`).join('')}</ul>`
      : '<p>90 天內無可辨識的管制藥品開立紀錄</p>';
  }
  return `
<section id="summary" class="cards">
  <div class="card"><h3>可能持續使用的長期藥物</h3><div class="big">${esc(current ?? '—')}</div>
    ${med ? `<small>已超過推估供藥期間 ${esc(med.counts[MED_STATUS.EXPIRED])}、無法判定 ${esc(med.counts[MED_STATUS.UNKNOWN])}</small>` : '<small class="na">用藥資料未取得</small>'}</div>
  <div class="card"><h3>重點檢驗（最新）</h3>${labHtml}</div>
  <div class="card"><h3>管制藥品</h3>${ctlHtml}</div>
  ${fluCard(flu)}
  ${elderlyCard(elderly)}
</section>`;
}

// ---------- 長期用藥 ----------

function medRow(p) {
  const chronic = p.chronic.map((c) => `慢箋 ${esc(c.issueDate)} ${esc(c.prescriberHosp)}：已領 ${esc(c.pickedCount)}/${esc(c.totalFills ?? '?')}`
    + `${c.overdue ? '（已逾期）' : ''}${c.prescriptionCoverageEnd ? `，處方可涵蓋至 ${esc(c.prescriptionCoverageEnd)}` : ''}`
    + (c.pickups.length ? `；領藥 ${c.pickups.map((x) => `#${esc(x.seq)} ${esc(x.date)} ${esc(x.hosp)}`).join('、')}` : '')).join('<br>');
  const medDays = p.medDays.map((m) => `健保署餘藥 ${m.remainingDays} 天（至 ${m.endDate}）`).join('；');
  const notes = [...p.notes.map(esc), chronic, esc(medDays)].filter(Boolean).join('<br>');
  return `<tr data-date="${esc(p.latest.date)}">
<td>${statusChip(p.status)}</td>
<td><b>${esc(p.name)}</b><div class="sub">${esc(p.ingredient)}</div></td>
<td>${esc(p.drugCode)}</td>
<td>${esc(p.atc7)}<div class="sub">${esc(p.atc5Name)}</div></td>
<td>${esc(formText(p))}</td>
<td>${esc(p.lastPrescribeDate)}<div class="sub">${esc(p.lastPrescribeHosp)}</div></td>
<td>${esc(p.lastDispenseDate)}<div class="sub">${esc(p.lastDispenseHosp)}</div></td>
<td>${esc(p.latest.frequency)}</td>
<td data-v="${esc(p.latest.days ?? '')}">${esc(p.latest.days ?? '')}</td>
<td data-v="${esc(p.latest.qty ?? '')}">${esc(p.latest.qty ?? '')}</td>
<td>${esc(p.supplyEndText)}</td>
<td class="notes">${notes}<div class="why">${esc(p.reasons.join('；'))}</div></td>
</tr>`;
}

const MED_HEAD = `<thead><tr><th data-sort="txt">狀態</th><th data-sort="txt">商品名／成分</th><th data-sort="txt">健保代碼</th><th data-sort="txt">ATC</th>
<th>含量／劑型</th><th data-sort="txt">最近開立</th><th data-sort="txt">最近調劑</th><th>頻次</th><th data-sort="num">天數</th><th data-sort="num">總量</th>
<th data-sort="txt">推估供藥至</th><th>依據／慢箋／餘藥</th></tr></thead>`;

function renderMedications(med, medSource) {
  if (!med) return '<section id="meds"><h2>目前長期用藥</h2><p class="na">西藥用藥紀錄未取得，無法判斷目前用藥。</p></section>';
  if (!med.events.length) {
    const why = medSource?.reason === 'not_listed' ? '（健保雲端權限清單未列西藥用藥，通常表示近期無用藥紀錄）' : '';
    return `<section id="meds"><h2>目前長期用藥</h2><p>健保雲端查無西藥用藥紀錄${esc(why)}。</p></section>`;
  }
  const mainStatuses = new Set([MED_STATUS.CURRENT, MED_STATUS.UNKNOWN, MED_STATUS.EXPIRED]);
  const main = med.products.filter((p) => mainStatuses.has(p.status));
  const history = med.products.filter((p) => p.status === MED_STATUS.HISTORY);
  const short = med.products.filter((p) => p.status === MED_STATUS.RECENT_SHORT);

  const byIngredient = med.ingredientGroups.filter((g) => g.formulations.some((f) => mainStatuses.has(f.status)));
  const productByKey = new Map(med.products.map((p) => [p.key, p]));
  const ingRows = byIngredient.map((g) => {
    const forms = g.formulations.map((f) => {
      const names = f.products.map((k) => productByKey.get(k)).map((p) => `${p.name}（${p.drugCode}，最近 ${p.latest.date}）`);
      return `<li>${statusChip(f.status)} <b>${esc([f.strength, FORM_LABEL[f.formClass] || '', RELEASE_LABEL[f.release] || ''].filter(Boolean).join(' ') || '含量／劑型未明')}</b>`
        + `${f.supplyEndText ? ` 推估供藥至 ${esc(f.supplyEndText)}` : ''}<div class="sub">${names.map(esc).join('<br>')}</div></li>`;
    }).join('');
    return `<tr><td>${statusChip(g.status)}</td><td><b>${esc(g.ingredient)}</b></td><td>${esc(g.atc7)}<div class="sub">${esc(g.atc5Name)}</div></td><td><ul class="plain">${forms}</ul></td></tr>`;
  }).join('');

  const unmatched = med.unmatchedMedDays.filter((m) => m.remainingDays > 0);
  return `
<section id="meds"><h2>目前長期用藥</h2>
<p class="hint">依處方日期、給藥天數、重複開立、慢箋續領與健保署餘藥資料推估，僅供臨床參考，不代表病人確實服用。「院所開立」與「藥局調劑」分列。</p>
<div class="toggle"><button type="button" class="active" data-view-group="med" data-view-target="med-by-product">依商品品項</button><button type="button" data-view-group="med" data-view-target="med-by-ingredient">依成分合併</button></div>
<div id="med-by-product" data-view-panel="med">
<table class="sortable meds">${MED_HEAD}<tbody>${main.map(medRow).join('') || '<tr><td colspan="12" class="na">無</td></tr>'}</tbody></table>
</div>
<div id="med-by-ingredient" data-view-panel="med" hidden>
<p class="hint">同成分合併顯示；不同含量、劑型或緩釋／腸溶分列，供藥期間不跨配方合併。</p>
<table class="meds"><thead><tr><th>狀態</th><th>成分</th><th>ATC</th><th>配方與品項</th></tr></thead><tbody>${ingRows || '<tr><td colspan="4" class="na">無</td></tr>'}</tbody></table>
</div>
${unmatched.length ? `<details><summary>健保署餘藥資料未對應到用藥紀錄（${unmatched.length}）</summary><ul>${unmatched.map((m) => `<li>${esc(m.ingredientText)}：剩 ${esc(m.remainingDays)} 天（至 ${esc(m.endDateText)}）</li>`).join('')}</ul></details>` : ''}
<details><summary>近期短期用藥（${short.length}）</summary><table class="sortable meds">${MED_HEAD}<tbody>${short.map(medRow).join('')}</tbody></table></details>
<details><summary>長期使用歷史（${history.length}）</summary><table class="sortable meds">${MED_HEAD}<tbody>${history.map(medRow).join('')}</tbody></table></details>
</section>`;
}

function renderChronic(med) {
  if (!med || !med.chronicScripts.length) return '';
  const rows = med.chronicScripts.map((s) => s.drugs.map((d) => `<tr data-date="${esc(s.issueDateText)}">
<td>${esc(s.issueDateText)}</td><td>${esc(s.prescriberHosp)}</td><td>${s.overdue ? '已逾期' : '效期內'}</td>
<td>${esc(d.name || d.drugCode)}<div class="sub">${esc(d.drugCode)}</div></td><td>${esc(d.daysPerFill ?? '')}</td>
<td>${esc(d.pickedCount)}/${esc(s.totalFills ?? '?')}</td><td>${esc(d.prescriptionCoverageEndText)}</td>
<td>${d.pickups.map((p) => `#${esc(p.seq)} ${esc(p.dateText)} ${esc(p.hosp)}`).join('<br>')}</td></tr>`).join('')).join('');
  return `<section id="chronic"><h2>慢性病連續處方箋</h2>
<table class="sortable"><thead><tr><th data-sort="txt">開立日</th><th>開立院所</th><th>效期</th><th>藥品</th><th>每次天數</th><th>已領次數</th><th>處方可涵蓋至</th><th>實際領藥（日期／藥局）</th></tr></thead><tbody>${rows}</tbody></table></section>`;
}

// ---------- 檢驗 ----------

function parseRefBand(ref) {
  const s = String(ref || '');
  let m = s.match(/^(-?\d+(?:\.\d+)?)\s*-\s*(-?\d+(?:\.\d+)?)$/);
  if (m) return { lo: Number(m[1]), hi: Number(m[2]) };
  m = s.match(/^<\s*(-?\d+(?:\.\d+)?)$/);
  if (m) return { lo: null, hi: Number(m[1]) };
  m = s.match(/^>\s*(-?\d+(?:\.\d+)?)$/);
  if (m) return { lo: Number(m[1]), hi: null };
  return null;
}

const METHOD_COLORS = ['#1565c0', '#6a1b9a', '#00838f', '#ef6c00'];

export function trendSvg(series) {
  const pts = series.points.filter((p) => p.numeric !== null && p.date).slice().reverse();
  if (pts.length < 2) return '';
  const W = 360; const H = 120; const L = 40; const R = 8; const T = 8; const B = 20;
  const days = pts.map((p) => Date.parse(p.date) / 86400000);
  const vals = pts.map((p) => p.numeric);
  const reference = series.latest.referenceRange;
  const band = reference ? { lo: reference.min, hi: reference.max } : parseRefBand(series.latest.reference);
  let lo = Math.min(...vals); let hi = Math.max(...vals);
  if (band?.lo !== null && band?.lo !== undefined) lo = Math.min(lo, band.lo);
  if (band?.hi !== null && band?.hi !== undefined) hi = Math.max(hi, band.hi);
  if (hi === lo) { hi += 1; lo -= 1; }
  const pad = (hi - lo) * 0.1; lo -= pad; hi += pad;
  const d0 = Math.min(...days); const d1 = Math.max(...days) === d0 ? d0 + 1 : Math.max(...days);
  const x = (d) => L + ((d - d0) / (d1 - d0)) * (W - L - R);
  const y = (v) => T + (1 - (v - lo) / (hi - lo)) * (H - T - B);
  let svg = `<svg class="trend" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" role="img" aria-label="${esc(series.displayName)} 趨勢">`;
  if (band) {
    const yTop = band.hi !== null ? y(band.hi) : T;
    const yBot = band.lo !== null ? y(band.lo) : H - B;
    svg += `<rect x="${L}" y="${yTop.toFixed(1)}" width="${W - L - R}" height="${Math.max(0, yBot - yTop).toFixed(1)}" fill="#e8f5e9"/>`;
  }
  svg += `<line x1="${L}" y1="${H - B}" x2="${W - R}" y2="${H - B}" stroke="#999"/>`;
  svg += `<text x="${L - 4}" y="${T + 8}" text-anchor="end" font-size="9">${esc(+hi.toPrecision(3))}</text>`;
  svg += `<text x="${L - 4}" y="${H - B}" text-anchor="end" font-size="9">${esc(+lo.toPrecision(3))}</text>`;
  svg += `<text x="${L}" y="${H - 6}" font-size="9">${esc(pts[0].date)}</text>`;
  svg += `<text x="${W - R}" y="${H - 6}" text-anchor="end" font-size="9">${esc(pts[pts.length - 1].date)}</text>`;
  const methods = [...new Set(pts.map((p) => (p.method || '').toLowerCase()))];
  methods.forEach((m, mi) => {
    const color = METHOD_COLORS[mi % METHOD_COLORS.length];
    const mp = pts.map((p, i) => ({ p, i })).filter(({ p }) => (p.method || '').toLowerCase() === m);
    if (mp.length > 1) {
      svg += `<polyline fill="none" stroke="${color}" stroke-width="1.5" points="${mp.map(({ i }) => `${x(days[i]).toFixed(1)},${y(vals[i]).toFixed(1)}`).join(' ')}"/>`;
    }
    for (const { p, i } of mp) {
      const fill = p.status === 'high' || p.status === 'low' ? '#c62828' : color;
      svg += `<circle cx="${x(days[i]).toFixed(1)}" cy="${y(vals[i]).toFixed(1)}" r="3" fill="${fill}"><title>${esc(`${p.date} ${labResultText(p.value)} ${p.hosp} ${p.method}`)}</title></circle>`;
    }
  });
  svg += '</svg>';
  return svg;
}

function labCard(s) {
  const pts = s.points.slice(0, 8).map((p) => `<tr><td>${esc(p.date)}</td><td class="lab-${esc(p.status)}">${esc(labResultText(p.value))}${LAB_STATUS[p.status] || ''}</td><td>${esc(p.hosp)}</td><td>${esc(p.method)}</td><td>${esc(p.reference)}</td></tr>`).join('');
  const methodNote = s.mixedMethods ? `<div class="warn-text">此序列含不同檢驗方法標示（${s.methods.map(esc).join('、')}），圖中分線顯示，數值未合併。</div>` : '';
  return `<div class="labcard">
<h4>${esc(s.displayName)} <small>${esc(s.unit)}\u3000${esc(s.orderCode)}</small></h4>
<div class="latest">最新 ${latestLabHtml(s.latest, s.unit, true)}
${s.previous ? `<br>前次 ${esc(labResultText(s.previous.value))}（${esc(s.previous.date)}）` : ''}</div>
${methodNote}${trendSvg(s)}
<details><summary>最近 ${Math.min(8, s.points.length)} / ${esc(s.count)} 筆</summary><table><thead><tr><th>日期</th><th>數值</th><th>院所</th><th>方法</th><th>參考值</th></tr></thead><tbody>${pts}</tbody></table></details>
</div>`;
}

function renderLabs(lab) {
  if (!lab) return '<section id="labs"><h2>檢驗報告</h2><p class="na">檢驗資料未取得，無法顯示。</p></section>';
  if (!lab.rows.length) {
    const message = lab.totalRecords ? '已取得檢驗紀錄，但無法整理成檢驗趨勢。' : '健保雲端查無檢驗紀錄。';
    return `<section id="labs"><h2>檢驗報告</h2><p>${message}</p></section>`;
  }
  const groups = new Map();
  for (const s of lab.priority) {
    if (!groups.has(s.group)) groups.set(s.group, []);
    groups.get(s.group).push(s);
  }
  const prio = [...groups.entries()].map(([g, list]) => `<h3>${esc(g)}</h3><div class="labgrid">${list.map(labCard).join('')}</div>`).join('');
  const others = lab.others.slice(0, 40).map(labCard).join('');
  return `<section id="labs"><h2>檢驗報告</h2>
<p class="hint">檢驗原值逐筆顯示，不同單位分列。確切數值可繪製趨勢，綠色區帶為最新一筆的參考範圍，紅點為異常值。</p>
${prio || (lab.rows.every((r) => r.status === 'uninterpretable') ? '<p>已取得檢驗紀錄，但無法整理成檢驗趨勢。</p>' : '<p class="na">無重點檢驗項目</p>')}
${others ? `<details><summary>其他有多次數值的檢驗（${lab.others.length}）</summary><div class="labgrid">${others}</div></details>` : ''}
</section>`;
}

// ---------- 管制藥品 ----------

function renderControlled(ctl) {
  if (!ctl) return '<section id="controlled"><h2>管制藥品開立紀錄</h2><p class="na">西藥用藥紀錄未取得。</p></section>';
  if (!ctl.available) return `<section id="controlled"><h2>管制藥品開立紀錄</h2><div class="banner warn">${esc(ctl.reason)}</div></section>`;
  const winKeys = ['30', '90', '180', 'all'];
  const winLabel = { 30: '30 天', 90: '90 天', 180: '180 天', all: '全部' };
  const sumRows = ctl.summary.map((s) => `<tr><td>${esc(s.levelLabel)}</td><td><b>${esc(s.name)}</b><div class="sub">${esc(s.ingredient)} ${esc(s.strength)}</div></td><td>${esc(s.drugCode)}</td>
${winKeys.map((w) => `<td data-window-col="${w}"${w === 'all' ? '' : ' hidden'}>${esc(s.windows[w].count)} 次／共 ${esc(s.windows[w].totalQty)}${s.windows[w].qtyMissing ? `（${esc(s.windows[w].qtyMissing)} 筆缺數量）` : ''}／${esc(s.windows[w].totalDays)} 天</td>`).join('')}
<td>${esc(s.latestDate)}<div class="sub">${esc(s.latestHosp)}</div></td></tr>`).join('');
  const recRows = ctl.records.map((r) => `<tr data-day="${esc(r.date)}" data-date="${esc(r.dateText)}">
<td>${esc(r.dateText)}</td><td>${esc(r.levelLabel)}</td><td><b>${esc(r.name)}</b><div class="sub">${esc(r.ingredient)} ${esc(r.strength)}</div></td><td>${esc(r.drugCode)}<div class="sub">${esc(r.licenceNo)}</div></td>
<td>${esc(r.prescribeDate)}<div class="sub">${esc(r.prescribeHosp)}</div></td><td>${esc(r.dispenseDate)}<div class="sub">${esc(r.dispenseHosp)}</div></td>
<td data-v="${esc(r.qty ?? '')}">${esc(r.qty ?? '')}</td><td>${esc(r.unit || '未提供')}</td><td>${esc(r.days ?? '')}</td><td>${esc(r.frequency)}</td><td>${esc(r.chronic)}</td></tr>`).join('');
  const info = ctl.tableInfo;
  const unknownHtml = ctl.unknown.length
    ? `<details><summary>無法判定是否為管制藥的品項（${ctl.unknown.length}）</summary><p class="hint">以下品項無法依官方編碼原則對應到許可證，不代表非管制藥，請自行確認。</p><table><thead><tr><th>健保代碼</th><th>藥品</th><th>原因</th><th>筆數</th><th>最近</th></tr></thead><tbody>${ctl.unknown.map((u) => `<tr><td>${esc(u.drugCode)}</td><td>${esc(u.name)}</td><td>${esc(u.reason)}</td><td>${esc(u.count)}</td><td>${esc(u.latestDate)}</td></tr>`).join('')}</tbody></table></details>`
    : '';
  return `<section id="controlled"><h2>管制藥品開立紀錄</h2>
${info.demo ? '<div class="banner err">示範用對照表，非官方資料，不得用於臨床。</div>' : ''}
${ctl.unknown.length ? `<div class="banner warn">有 ${ctl.unknown.length} 個品項無法判定是否為管制藥（見下方清單）。</div>` : ''}
<p class="hint">${esc(ctl.coverageNote)} 數量只在同一健保藥品代碼內加總，不同品項或單位不加總。對照表：${esc(info.source)} 版本 ${esc(info.version)}${info.mappingMethod ? `（${esc(info.mappingMethod)}）` : ''}。</p>
<div class="toggle">${winKeys.map((w) => `<button type="button" data-window-btn="${w}"${w === 'all' ? ' class="active"' : ''}>${winLabel[w]}</button>`).join('')}</div>
${ctl.summary.length ? `<table><thead><tr><th>級別</th><th>藥品</th><th>健保代碼</th><th>期間內：次數／處方總量／天數</th><th>最近</th></tr></thead><tbody>${sumRows}</tbody></table>` : '<p>此資料範圍內無可辨識的管制藥品紀錄。</p>'}
${unknownHtml}
${ctl.records.length ? `<h3>逐筆紀錄</h3><table id="ctl-records" class="sortable"><thead><tr><th data-sort="txt">日期</th><th data-sort="txt">級別</th><th data-sort="txt">藥品</th><th>健保代碼／許可證</th><th>開立日／院所</th><th>實際調劑日／藥局</th><th data-sort="num">處方數量</th><th>單位</th><th data-sort="num">天數</th><th>頻次</th><th>慢箋</th></tr></thead><tbody>${recRows}</tbody></table>` : ''}
</section>`;
}

// ---------- 診斷碼與流感高風險 ----------

function fluCard(flu) {
  if (!flu) return '';
  const crit = flu.criteria.filter((c) => c.key !== 'vaccine_ge50');
  const vac = flu.criteria.find((c) => c.key === 'vaccine_ge50');
  const body = crit.length
    ? `<div class="big warn-big">符合</div><ul>${crit.map((c) => `<li>${esc(c.text)}</li>`).join('')}${flu.groups.slice(0, 4).map((g) => `<li>${esc(g.group)}（${esc(g.codes.map((c) => c.code).join('、'))}）</li>`).join('')}</ul>`
    : '<div class="big">未發現</div><small>依診斷碼與年齡未發現；仍須確認下列人工項目</small>';
  return `<div class="card"><h3>流感重症高風險族群</h3>${body}${vac ? `<small>${esc(vac.text)}</small>` : ''}</div>`;
}

// 肥胖之類流感患者：身高體重由醫師輸入，門檻（成人 30／未滿 18 歲同齡第 95 百分位）已依年齡性別查好
function renderBmiCheck(ob) {
  if (!ob) return '';
  let rule;
  if (ob.rule === 'adult') rule = '18 歲以上：BMI ≧ 30';
  else if (ob.rule === 'child_p95' && ob.threshold !== null) rule = `BMI ≧ 30，或未滿 18 歲：${esc(ob.sex)}性 ${esc(ob.row)} 歲列第 95 百分位 BMI ≧ ${esc(ob.threshold)}（實際 ${Math.floor(ob.ageMonths / 12)} 歲 ${ob.ageMonths % 12} 個月）`;
  else rule = `BMI ≧ 30 一律符合；未滿 18 歲的第 95 百分位門檻無法查：${esc(ob.error || '')}`;
  return `<div class="bmiCheck" id="flu-bmi" data-rule="${esc(ob.rule || '')}" data-threshold="${esc(ob.threshold ?? '')}" data-error="${esc(ob.error || '')}">
<b>肥胖檢核</b>\u3000身高 <input type="number" class="hw-h" step="0.1" min="30" max="250"> cm\u3000體重 <input type="number" class="hw-w" step="0.1" min="1" max="350"> kg\u3000→ BMI <b class="bmi-val">—</b>\u3000<span id="flu-bmi-out"></span>
<div class="sub">${rule}。依〈公費流感抗病毒藥劑使用對象一覽表〉（114 年 8 月 1 日起）「肥胖之類流感患者」；兒童門檻為附件第 95 百分位一覽表（衛福部 102 年 6 月 11 日公布 BMI 建議值之肥胖值）。身高體重與下方 PREVENT 連動。</div>
</div>`;
}

function renderDiagnoses(diagnoses, flu) {
  if (!diagnoses) return '';
  const unavailable = diagnoses.unavailable.length
    ? `<div class="banner warn">以下來源未取得，診斷清單可能不完整：${diagnoses.unavailable.map(esc).join('、')}</div>` : '';
  const groups = flu.groups.map((g) => `<tr><td>${esc(g.system)}</td><td><b>${esc(g.group)}</b></td>
<td>${g.codes.map((c) => `${esc(c.code)} ${esc(c.name)}（${esc(c.visitCount)} 次，最近 ${esc(c.lastDate)}）`).join('<br>')}</td></tr>`).join('');
  const rows = diagnoses.list.map((d) => `<tr data-date="${esc(d.lastDate)}"><td>${d.risk ? '<span class="chip st-supply_expired">高風險</span>' : ''}</td>
<td>${esc(d.displayCode)}</td><td>${esc(d.name)}${d.risk ? `<div class="sub">${esc(d.risk.group)}（${esc(d.risk.rule)}）</div>` : ''}</td>
<td data-v="${esc(d.visitCount)}">${esc(d.visitCount)}</td><td>${esc(d.firstDate)}</td><td>${esc(d.lastDate)}</td><td>${esc(d.hosps.slice(0, 3).join('、'))}${d.hosps.length > 3 ? '…' : ''}</td><td>${esc(d.sources.join('、'))}</td></tr>`).join('');
  return `<section id="diagnoses"><h2>流感高風險檢核與歷次診斷</h2>
${unavailable}
<div class="fluBox ${flu.anyHighRisk ? 'hit' : ''}">
<p><b>${flu.anyHighRisk ? '依診斷碼／年齡，符合流感重症高風險族群條件：' : '依診斷碼與年齡未發現高風險條件。'}</b></p>
${flu.criteria.length ? `<ul>${flu.criteria.map((c) => `<li>${esc(c.text)} <small>（${esc(c.basis)}）</small></li>`).join('')}</ul>` : ''}
${groups ? `<table><thead><tr><th>系統</th><th>高風險慢性疾病</th><th>診斷碼（次數、最近日期）</th></tr></thead><tbody>${groups}</tbody></table>` : ''}
${renderBmiCheck(flu.obesity)}
${flu.hints.length ? `<p class="warn-text">${flu.hints.map(esc).join('<br>')}</p>` : ''}
<p class="hint">需人工確認（雲端資料無法判斷）：${flu.manualChecks.map(esc).join('、')}。</p>
<p class="hint">規則：${esc(flu.rulesetVersion)}。診斷碼僅來自有用藥或處置的就醫紀錄（主診斷），單純看診未開藥者不會出現；結果為提示，不是公費資格的最終判定。</p>
</div>
<details><summary>歷次診斷碼（${diagnoses.list.length}）</summary>
${filterBar('dx-list', diagnoses.list.length)}
<table id="dx-list" class="sortable"><thead><tr><th></th><th data-sort="txt">診斷碼</th><th data-sort="txt">名稱</th><th data-sort="num">就醫次數</th><th data-sort="txt">首次</th><th data-sort="txt">最近</th><th>院所</th><th>來源</th></tr></thead><tbody>${rows}</tbody></table>
</details>
</section>`;
}

// ---------- 完整歷史 ----------

function filterBar(tableId, total) {
  return `<div class="filters">搜尋 <input type="search" data-filter-text="${tableId}"> 日期 <input type="date" data-filter-from="${tableId}"> ～ <input type="date" data-filter-to="${tableId}"> 顯示 <span data-filter-count="${tableId}">${total}</span> 筆</div>`;
}

function renderHistory(med, lab) {
  const medRows = med ? med.events.map((e) => `<tr data-date="${esc(e.dateText)}"><td>${esc(e.dateText)}</td><td>${esc(KIND_LABEL[e.kind] || e.kind)}</td>
<td>${esc(e.hospName)}<div class="sub">${esc(e.visitType)}</div></td><td>${esc(e.name)}<div class="sub">${esc(e.ingredient)}</div></td><td>${esc(e.drugCode)}</td>
<td>${esc(e.frequency)}</td><td data-v="${esc(e.days ?? '')}">${esc(e.days ?? '')}</td><td data-v="${esc(e.qty ?? '')}">${esc(e.qty ?? '')}</td>
<td>${e.chronic ? `${esc(e.chronic.seq)}/${esc(e.chronic.total ?? '?')}` : ''}</td><td>${esc(e.icdCode)} ${esc(e.icdName)}</td><td class="sub">${esc(e.source)}</td></tr>`).join('') : '';
  const labRows = lab ? lab.rows.map((r) => `<tr data-date="${esc(r.date)}"><td>${esc(r.date)}</td><td>${esc(r.hosp)}</td><td>${esc(r.orderCode)}</td>
<td>${esc(r.itemName)}${r.abbr ? `<div class="sub">${esc(r.abbr)}</div>` : ''}</td><td class="lab-${esc(r.status)}">${esc(labResultText(r.value))}${LAB_STATUS[r.status] || ''}</td>
<td>${esc(r.unit)}</td><td>${esc(r.reference)}${r.customReference ? '<div class="sub">自訂參考值</div>' : ''}</td><td>${esc(r.method)}</td></tr>`).join('') : '';
  return `<section id="history"><h2>完整歷史資料</h2>
<details${med ? '' : ' class="na"'}><summary>完整藥歷（${med ? med.events.length : '未取得'}）</summary>
${med ? `${filterBar('hist-med', med.events.length)}<table id="hist-med" class="sortable"><thead><tr><th data-sort="txt">日期</th><th data-sort="txt">類型</th><th data-sort="txt">院所</th><th data-sort="txt">藥品</th><th>健保代碼</th><th>頻次</th><th data-sort="num">天數</th><th data-sort="num">總量</th><th>慢箋</th><th>診斷</th><th>來源</th></tr></thead><tbody>${medRows}</tbody></table>` : ''}
</details>
<details><summary>完整檢驗紀錄（${lab ? lab.rows.length : '未取得'}）</summary>
${lab ? `${filterBar('hist-lab', lab.rows.length)}<table id="hist-lab" class="sortable"><thead><tr><th data-sort="txt">日期</th><th data-sort="txt">院所</th><th data-sort="txt">醫令</th><th data-sort="txt">項目</th><th>數值</th><th>單位</th><th>參考值</th><th>方法</th></tr></thead><tbody>${labRows}</tbody></table>` : ''}
</details>
</section>`;
}

const CSS = `
*{box-sizing:border-box}body{font-family:"Microsoft JhengHei","PingFang TC","Noto Sans TC",sans-serif;margin:0;padding:12px 18px;color:#222;font-size:14px;line-height:1.45}
#topbar{position:sticky;top:0;z-index:5;background:#fff;margin:0 -18px;padding:4px 18px 0;box-shadow:0 2px 4px rgba(0,0,0,.08)}
header{display:flex;justify-content:space-between;align-items:baseline;border-bottom:2px solid #1565c0;padding-bottom:4px;gap:10px}
.who{display:flex;align-items:baseline;gap:10px;flex-wrap:wrap}
h1{margin:0;font-size:24px}
.lvl{font-size:12px;border-radius:10px;padding:1px 8px}.lvl.ok{background:#e8f5e9;color:#2e7d32}.lvl.warn{background:#fff3e0;color:#e65100}.lvl.err{background:#ffebee;color:#c62828}h2{border-left:5px solid #1565c0;padding-left:8px;margin-top:26px}h3{margin:14px 0 6px}
.sub{color:#666;font-size:12px}.when{text-align:right;color:#555;font-size:13px}
nav{background:#fff;padding:5px 0}nav a{margin-right:14px;color:#1565c0;text-decoration:none;font-weight:bold}
.banner{padding:8px 12px;border-radius:4px;margin:8px 0}.banner.ok{background:#e8f5e9}.banner.warn{background:#fff3e0;border:1px solid #ef6c00}.banner.err{background:#ffebee;border:1px solid #c62828}
.cards{display:flex;gap:12px;flex-wrap:wrap;margin-top:10px}.card{flex:1 1 260px;border:1px solid #ccc;border-radius:6px;padding:8px 12px}.card h3{margin:0 0 4px;font-size:15px}.big{font-size:34px;font-weight:bold;color:#1565c0}
.card ul{margin:4px 0;padding-left:18px}
table{border-collapse:collapse;width:100%;margin:6px 0}th,td{border:1px solid #ddd;padding:4px 6px;vertical-align:top;text-align:left}th{background:#f2f5fa;position:sticky;top:var(--topbar-h,80px)}
section{scroll-margin-top:calc(var(--topbar-h,80px) + 6px)}
table.sortable th[data-sort]{cursor:pointer}th[data-dir=asc]::after{content:" ▲"}th[data-dir=desc]::after{content:" ▼"}
.chip{display:inline-block;border-radius:10px;padding:1px 8px;font-size:12px;white-space:nowrap}
.st-likely_current{background:#c8e6c9}.st-supply_expired{background:#ffe0b2}.st-long_term_history{background:#e0e0e0}.st-undetermined{background:#e1bee7}.st-recent_short_term{background:#bbdefb}.st-past_short_term{background:#f5f5f5}
.notes{font-size:12px}.why{color:#888;font-size:11px}.hint{color:#555;font-size:12px}.na{color:#999}
.ok{color:#2e7d32}.bad{color:#c62828;font-weight:bold}.warn-text{color:#ef6c00;font-size:12px}
.lab-high,.lab-low{color:#c62828;font-weight:bold}
.bmiCheck{margin:8px 0;padding:6px 8px;background:#fff8e1;border-radius:4px}.bmiCheck input{width:80px}.bmi-hit{color:#c62828;font-weight:bold}.bmi-no{color:#2e7d32}
.fluBox{border:1px solid #ccc;border-radius:6px;padding:6px 12px}.fluBox.hit{border-color:#ef6c00;background:#fff8f0}.warn-big{color:#ef6c00}
.labgrid{display:flex;flex-wrap:wrap;gap:10px}.labcard{border:1px solid #ddd;border-radius:6px;padding:6px 8px;width:380px}.labcard h4{margin:0 0 4px}.latest{font-size:13px}
.toggle button,[data-window-btn]{border:1px solid #1565c0;background:#fff;color:#1565c0;padding:3px 10px;margin-right:4px;border-radius:4px;cursor:pointer}
.toggle button.active{background:#1565c0;color:#fff}ul.plain{list-style:none;padding:0;margin:0}ul.plain li{margin-bottom:4px}
.filters{margin:6px 0}.filters input{margin:0 4px}details{margin:8px 0}summary{cursor:pointer;font-weight:bold}
footer{margin-top:30px;border-top:1px solid #ccc;padding-top:8px;color:#666;font-size:12px}
footer pre{white-space:pre-wrap;overflow-wrap:anywhere}
@media print{nav,.toggle,.filters,#stale-banner{display:none}#topbar{position:static;box-shadow:none}th{position:static}details{display:block}}
`;

async function sha256Base64(text) {
  const bytes = new TextEncoder().encode(text);
  const digest = new Uint8Array(await globalThis.crypto.subtle.digest('SHA-256', bytes));
  let bin = '';
  for (const b of digest) bin += String.fromCharCode(b);
  return btoa(bin);
}

export async function renderReportHtml({ snapshot, completeness, med, lab, ctl, diagnoses = null, flu = null, risk = null, elderly = null, allergy = null, refDay, meta = {}, staleHours = 12, generatorVersion = '' }) {
  const scriptHash = await sha256Base64(REPORT_SCRIPT);
  const csp = `default-src 'none'; style-src 'unsafe-inline'; img-src data:; script-src 'sha256-${scriptHash}'; base-uri 'none'; form-action 'none'`;
  const metaTags = Object.entries({
    'nhitw-report-schema': '1',
    'nhitw-report-request-id': snapshot.requestId,
    'nhitw-report-generated-at': snapshot.generatedAt,
    'nhitw-report-completeness': completeness.level,
    'nhitw-report-data-schema': String(MACHINE_DATA_SCHEMA_VERSION),
    'nhitw-report-generator': generatorVersion || '未知',
    ...meta,
  }).map(([k, v]) => `<meta name="${esc(k)}" content="${esc(v)}">`).join('\n');
  const title = `${snapshot.patient.name || '病患'} 用藥與檢驗總覽`;
  return `<!DOCTYPE html>
<html lang="zh-Hant"><head><meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="${esc(csp)}">
<meta name="referrer" content="no-referrer">
<meta name="robots" content="noindex,nofollow">
${metaTags}
<title>${esc(title)}</title>
<style>${CSS}${RISK_CSS}${ELDERLY_CSS}${ALLERGY_CSS}</style></head>
<body data-generated="${esc(snapshot.generatedAt)}" data-ref-day="${esc(refDay)}" data-stale-hours="${esc(staleHours)}">
${renderHeader(snapshot, completeness, `<nav>${allergy ? '<a href="#allergy">過敏</a>' : ''}<a href="#meds">長期用藥</a><a href="#labs">檢驗</a><a href="#controlled">管制藥品</a>${diagnoses ? '<a href="#diagnoses">流感高風險／診斷</a>' : ''}${risk ? '<a href="#risk">心腎肝風險</a>' : ''}${elderly ? '<a href="#elderly">老人用藥</a>' : ''}${med?.chronicScripts.length ? '<a href="#chronic">慢箋</a>' : ''}<a href="#history">完整歷史</a></nav>`, renderAllergyStrip(allergy))}
${renderSummary(med, lab, ctl, flu, elderly)}
${renderAllergySection(allergy)}
${renderMedications(med, snapshot.sources.medication)}
${renderLabs(lab)}
${renderControlled(ctl)}
${renderDiagnoses(diagnoses, flu)}
${renderRiskSection(risk)}
${renderElderlySection(elderly, risk?.kdigo?.options)}
${renderChronic(med)}
${renderHistory(med, lab)}
<footer>本報告由 NHITW Cloud Analyzer 報告模組依健保雲端資料自動產生，僅供院內合法授權之診療參考。用藥狀態為推估，不代表病人確實服用。管制藥品開立量不等於實際服用量。本報告實際呈現的資料可在相應區塊核對。部分計算（如 PREVENT、Child-Pugh、肥胖檢核、待確認的 eGFR 選項）會用到醫師在頁面上手填或選取的數值。<br>本報告內含姓名、生日、部分身分證號，請勿另存或外傳。每次產生新檔，共用資料夾的舊檔不會自動刪除，請依院內規定定期清理。<br><b>免責聲明：</b>本報告的計算、分期與用藥提示由程式自動推導，可能因資料缺漏、院所格式差異或程式錯誤而不正確，不保證正確，亦非醫療器材或診斷；請以原始資料與臨床判斷為準。
<details><summary>PREVENT 係數取自 R 套件 preventr（MIT License）</summary>
<pre>${esc(PREVENT_MIT_LICENSE)}</pre></details>
報告產生器：${esc(generatorVersion || '未知')}</footer>
<script type="application/json" id="nhitw-data">${serializeForScriptTag(buildMachineData({ snapshot, completeness, med, lab, ctl, flu, risk, elderly, allergy, generatorVersion }))}</script>
<script>${REPORT_SCRIPT}</script>
</body></html>`;
}

export { LEVEL_LABEL };
