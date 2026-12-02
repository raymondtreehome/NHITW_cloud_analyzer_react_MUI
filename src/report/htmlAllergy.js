// 過敏紀錄：頂列固定一行摘要（捲動時仍看得到）＋完整表格區塊。
import { groupAllergies } from './allergyAnalysis.js';
function esc(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

const NOT_FETCHED = { failed: '查詢失敗', timeout: '查詢逾時', unauthorized: '無權限' };

export function renderAllergyStrip(allergy) {
  if (!allergy) return '';
  if (NOT_FETCHED[allergy.status]) {
    return `<div class="allergy-strip bad">⚠ 過敏紀錄${NOT_FETCHED[allergy.status]}：無法確認雲端過敏史，請到健保雲端「過敏紀錄」頁籤確認。</div>`;
  }
  if (!allergy.allergies.length && allergy.unrecognizedCount) {
    return `<div class="allergy-strip bad">⚠ 過敏紀錄有 ${esc(allergy.unrecognizedCount)} 筆內容無法辨識：請到健保雲端「過敏紀錄」頁籤確認。</div>`;
  }
  if (!allergy.allergies.length) {
    return allergy.reason === 'not_listed'
      ? '<div class="allergy-strip none">過敏：健保雲端未提供「過敏紀錄」頁籤（通常表示無上傳紀錄；不代表沒有過敏，請詢問病人）</div>'
      : '<div class="allergy-strip none">過敏：雲端查詢無過敏上傳紀錄（不代表沒有過敏，請詢問病人）</div>';
  }
  const names = groupAllergies(allergy.allergies).map((g) => g.name);
  return `<div class="allergy-strip hit"><a href="#allergy">⚠ 過敏：${names.slice(0, 8).map(esc).join('、')}${names.length > 8 ? `…等 ${names.length} 項` : ''}</a></div>`;
}

export function renderAllergySection(allergy) {
  if (!allergy) return '';
  let body;
  if (NOT_FETCHED[allergy.status]) {
    body = `<p class="warn-text">過敏紀錄${NOT_FETCHED[allergy.status]}，以下不是「無過敏」。</p>`;
  } else if (!allergy.allergies.length && allergy.unrecognizedCount) {
    body = `<p class="warn-text">雲端回傳 ${esc(allergy.unrecognizedCount)} 筆過敏紀錄，但內容無法辨識（沒有藥名、成分碼、類別、症狀或嚴重度）。這不是「無過敏」，請到健保雲端確認。</p>`;
  } else if (!allergy.allergies.length) {
    body = allergy.reason === 'not_listed'
      ? '<p class="na">健保雲端未提供「過敏紀錄」頁籤（權限清單未列，通常表示無上傳紀錄），本報告未查詢此項。請另外詢問病人。</p>'
      : '<p class="na">雲端查詢無過敏上傳紀錄。只有院所有上傳的過敏才會出現在雲端，請另外詢問病人。</p>';
  } else {
    body = `<table><thead><tr><th>過敏藥物</th><th>症狀</th><th>嚴重度</th><th>最近上傳</th><th>筆數</th><th>院所</th></tr></thead><tbody>${
      groupAllergies(allergy.allergies).map((g) => `<tr><td><b>${esc(g.name)}</b>${g.groups.length ? `<div class="sub">類別 ${g.groups.map(esc).join('、')}</div>` : ''}${g.ingCodes.length ? `<div class="sub">成分碼 ${g.ingCodes.map(esc).join('、')}</div>` : ''}${g.dFlagCount ? `<div class="sub">其中 ${esc(g.dFlagCount)} 筆標記 D（可能為刪除，請核對）</div>` : ''}${g.delReasonCount ? `<div class="sub">${esc(g.delReasonCount)} 筆有刪除原因（請核對）</div>` : ''}</td>`
        + `<td>${esc(g.symptoms.join('、'))}</td><td>${esc(g.severities.join('、'))}</td><td>${esc(g.latestDate || '')}</td><td>${esc(g.count)}</td><td>${esc(g.hosps.slice(0, 3).join('、'))}${g.hosps.length > 3 ? '…' : ''}</td></tr>`).join('')
    }</tbody></table>`;
  }
  const decls = allergy.noAllergyDeclarations;
  const flagged = decls.filter((d) => d.possiblyDeleted);
  const flagText = (d) => (d.uploadFlag === 'D' ? '標記 D' : '有刪除原因');
  const decl = decls.length
    ? `<p class="hint">另有 ${decls.length} 筆「無過敏」上傳紀錄（${decls.slice(0, 3).map((d) => `${esc(d.date || '')} ${esc(d.hosp || '')}${d.possiblyDeleted ? `（${flagText(d)}）` : ''}`).join('、')}${decls.length > 3 ? '…' : ''}）${flagged.length ? `；其中 ${flagged.length} 筆標記 D 或有刪除原因` : ''}。</p>`
    : '';
  const unrec = allergy.allergies.length && allergy.unrecognizedCount ? `<p class="warn-text">另有 ${esc(allergy.unrecognizedCount)} 筆紀錄內容無法辨識，請到健保雲端確認。</p>` : '';
  return `<section id="allergy"><h2>過敏紀錄</h2>${body}${unrec}${decl}
<p class="hint">來源：健保雲端「過敏紀錄」。藥名為院所上傳的文字，可能是商品名、成分名或藥物類別，比對時請一併考慮同類藥物。</p></section>`;
}

export const ALLERGY_CSS = `
.allergy-strip{padding:3px 12px;font-size:14px}.allergy-strip.hit{background:#c62828;color:#fff;font-weight:bold}
.allergy-strip.hit a{color:#fff;text-decoration:none}.allergy-strip.bad{background:#ffcdd2;color:#b71c1c;font-weight:bold}
.allergy-strip.none{background:#eceff1;color:#455a64}
`;
