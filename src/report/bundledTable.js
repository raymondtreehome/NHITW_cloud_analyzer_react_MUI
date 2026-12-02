// 安裝包內附的管制藥品對照表（extension/controlled-table.json）自動載入。
// 背景程式啟動時呼叫：storage 沒有對照表、或內附版本較新時就載入；使用者手動匯入較新版本則保留。
// 對照表版本為資料日期 YYYY-MM-DD，可直接以字串比較。

import { validateControlledTable } from './controlledDrugs.js';

export const CONTROLLED_TABLE_KEY = 'nhitwControlledDrugTable';
export const BUNDLED_TABLE_FILE = 'controlled-table.json';

// api：{ fetchBundled() → Promise<table|null>, storageGet(key) → Promise, storageSet(key, value) → Promise }
export async function ensureBundledControlledTable(api) {
  let bundled;
  try {
    bundled = await api.fetchBundled();
  } catch {
    return { loaded: false, reason: 'no_bundled_table' };
  }
  if (!bundled) return { loaded: false, reason: 'no_bundled_table' };
  if (!validateControlledTable(bundled).ok) return { loaded: false, reason: 'invalid_bundled_table' };
  const current = await api.storageGet(CONTROLLED_TABLE_KEY);
  if (current && !current.demo && String(current.version || '') >= String(bundled.version || '')) {
    return { loaded: false, reason: 'current_is_same_or_newer' };
  }
  await api.storageSet(CONTROLLED_TABLE_KEY, bundled);
  return { loaded: true, version: bundled.version };
}
