// 「老人用藥安全（STOPP/START v3）」區塊：65 歲以上才顯示。
import { STOPP_START_V3, STOPP_START_V3_SOURCE } from './stoppStartV3.js';
import { DX_TAG } from './stoppRules.js';
import { DX_CHIP } from './htmlRisk.js';

function esc(v) {
  return String(v ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}
const TEXT = new Map(STOPP_START_V3.map((c) => [c.id, c]));

export function elderlyCard(elderly) {
  if (!elderly) return '';
  const s = elderly.results.filter((r) => r.id.startsWith('STOPP')).length;
  const t = elderly.results.filter((r) => r.id.startsWith('START')).length;
  const pending = elderly.pending?.length || 0;
  return `<div class="card"><h3>老人用藥（${esc(elderly.age)} 歲）</h3><div class="big${s + t ? ' warn-big' : ''}">${s + t}</div>
<small>可能不適當 ${s} 項、可能漏用 ${t} 項${pending ? `、待確認 ${pending} 項` : ''}（STOPP/START v3）</small></div>`;
}

export function renderElderlySection(elderly, options = []) {
  if (!elderly) return '';
  const rows = [...elderly.results, ...(elderly.pending || [])].map((r) => {
    const c = TEXT.get(r.id);
    const choices = r.pending && options.length > 0 && options.every((o) => Object.hasOwn(o.rules || {}, r.id));
    const type = r.pending ? `<span class="chip st-undetermined"${choices ? ' data-egfr-original' : ''}>待確認</span>`
      : r.id.startsWith('STOPP') ? '<span class="chip st-supply_expired">可能不適當</span>' : '<span class="chip st-recent_short_term">可能漏用</span>';
    const outcomes = choices ? `<div data-egfr-preview>${esc(r.evidence.at(-1))}${options.map((o, i) =>
      `<div>選項 ${i + 1}：<span data-egfr-result="${i}">${o.rules[r.id] === null ? '待確認' : o.rules[r.id] ? '符合' : '不符合'}</span></div>`).join('')}</div>` : '';
    const evidence = choices ? r.evidence.slice(0, -1) : r.evidence;
    return `<tr${choices ? ' data-egfr-outcomes' : ''}><td>${type}<div class="sub">${esc(r.id)}</div>${choices ? '<div aria-live="polite"><b data-egfr-selected hidden></b></div>' : ''}</td><td>${r.drugs.length ? r.drugs.map(esc).join('<br>') : '<span class="na">—</span>'}</td>
<td>${evidence.map((e) => (e.startsWith(DX_TAG) ? `${DX_CHIP}${esc(e.slice(DX_TAG.length))}` : esc(e))).join('<br>')}${outcomes}</td><td class="crit">${esc(c?.text || '')}${c?.footnote ? `<div class="sub">${esc(c.footnote)}</div>` : ''}</td></tr>`;
  }).join('');
  const src = STOPP_START_V3_SOURCE;
  return `<section id="elderly"><h2>老人用藥安全（STOPP/START v3）</h2>
${elderly.unknownAtc.length ? `<div class="banner warn">以下目前用藥缺 ATC 碼，未納入判斷：${elderly.unknownAtc.map(esc).join('、')}</div>` : ''}
${rows ? `<table class="sortable"><thead><tr><th>類型</th><th>藥品</th><th>依據（雲端資料）</th><th>條文（原文）</th></tr></thead><tbody>${rows}</tbody></table>`
    : '<p>自動判斷的條文中，未發現符合項目。</p>'}
<p class="hint">只針對推估仍在使用的藥。共 190 條（STOPP 133、START 57），本報告自動判斷其中 ${esc(elderly.evaluatedCount)} 條；其餘需要血壓、心跳、QTc、衰弱程度、適應症等雲端沒有的資訊，請自行評估。診斷碼可能為排除診斷；結果為提示，不代表應停藥或加藥。</p>
<p class="hint">出處：${esc(src.citation)} doi:${esc(src.doi)}。授權：${esc(src.license)}（${esc(src.licenseUrl)}）。變更：${esc(src.changes)}。</p>
</section>`;
}

export const ELDERLY_CSS = '.crit{font-size:12px;color:#444;max-width:520px}.chip[data-egfr-original][hidden]{display:none}';
