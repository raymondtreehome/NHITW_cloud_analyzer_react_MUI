// 健保雲端頁面右上角的小狀態條（不是彈出視窗）：告訴使用者何時可以取出健保卡。
// - pointer-events: none，不擋住頁面操作；不顯示姓名或任何病歷內容。
// - 可在 popup 關閉（reportPageIndicator）。

const ID = 'nhitw-report-chip';

const STYLE = {
  grey: ['#455A64', '#ECEFF1'],
  green: ['#1B5E20', '#C8E6C9'],
  orange: ['#E65100', '#FFE0B2'],
  red: ['#B71C1C', '#FFCDD2'],
};

export function indicatorView(status) {
  if (!status) return null;
  const p = status.progress || {};
  const prog = p.total ? ` ${Math.min(p.done, p.total)}/${p.total}` : '';
  switch (status.state) {
    case 'SWITCHING': return { text: '換人中…請勿取卡', tone: 'grey' };
    case 'FETCHING': return { text: `擷取中${prog}…請勿取卡`, tone: 'grey' };
    case 'VALIDATING': return { text: '核對資料中…請勿取卡', tone: 'grey' };
    case 'READY': return { text: '✓ 擷取完成，可取卡', tone: 'green' };
    case 'GENERATING':
    case 'SAVING': return { text: '✓ 可取卡｜報告儲存中', tone: 'green' };
    case 'COMPLETED': return { text: '✓ 可取卡｜報告已儲存', tone: 'green' };
    case 'PARTIAL': return { text: '可取卡｜報告已儲存（部分資料失敗）', tone: 'orange' };
    case 'FAILED': return { text: `✗ ${status.message || '失敗'}`.slice(0, 60), tone: status.cardReleasable ? 'orange' : 'red' };
    case 'ORPHANED': return { text: '✗ 擴充套件已更新，請按 F5 重新整理此頁後再換卡', tone: 'red' };
    default: return null;
  }
}

// 擴充套件被重新載入或更新後，已開著的分頁裡的舊程式與擴充套件斷線（無法存檔、無法記錄）
export const ORPHANED_STATUS = Object.freeze({ state: 'ORPHANED' });

export function renderIndicator(doc, status, enabled) {
  let el = doc.getElementById(ID);
  const view = enabled ? indicatorView(status) : null;
  if (!view) {
    if (el) el.style.display = 'none';
    return;
  }
  if (!el) {
    el = doc.createElement('div');
    el.id = ID;
    el.setAttribute('role', 'status');
    Object.assign(el.style, {
      position: 'fixed', top: '6px', right: '8px', zIndex: '2147483646', pointerEvents: 'none',
      padding: '4px 10px', borderRadius: '12px', font: 'bold 13px "Microsoft JhengHei", sans-serif',
      boxShadow: '0 1px 4px rgba(0,0,0,.25)', maxWidth: '420px',
    });
    (doc.body || doc.documentElement).appendChild(el);
  }
  const [fg, bg] = STYLE[view.tone];
  el.style.color = fg;
  el.style.background = bg;
  el.style.display = 'block';
  el.textContent = view.text;
}
