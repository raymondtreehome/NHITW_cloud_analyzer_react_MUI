// 「套用更新」後的健保雲端分頁自動重新整理（背景程式啟動時呼叫）。
// popup 按「套用更新」時寫入旗標（時間戳），使用者在擴充功能頁按 ↻ 後，新版背景程式啟動看到旗標，
// 就重新整理健保雲端分頁，讓頁面上的程式換成新版。旗標只用一次；超過 maxAgeMs 的旗標不動作。

export const PENDING_TAB_RELOAD_KEY = 'nhitwPendingTabReload';
export const NHI_TAB_PATTERN = 'https://medcloud2.nhi.gov.tw/*';

// api：{ storageGet(key) → Promise<value>, storageRemove(key) → Promise, queryTabs(pattern) → Promise<tabs>, reloadTab(id) }
export async function handlePendingTabReload(api, now = Date.now(), maxAgeMs = 600000) {
  const at = await api.storageGet(PENDING_TAB_RELOAD_KEY);
  if (!at) return { reloaded: 0, reason: 'no_flag' };
  await api.storageRemove(PENDING_TAB_RELOAD_KEY);
  if (now - at > maxAgeMs) return { reloaded: 0, reason: 'stale_flag' };
  const tabs = (await api.queryTabs(NHI_TAB_PATTERN)) || [];
  for (const t of tabs) api.reloadTab(t.id);
  return { reloaded: tabs.length, reason: 'ok' };
}
