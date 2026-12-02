// 報告版本號（打包時由 tools/report/stamp-build.mjs 寫入 manifest version_name）
export function reportBuild() {
  try {
    const m = chrome.runtime.getManifest();
    return m.version_name || `未標示（${m.version}）`;
  } catch {
    return '未知';
  }
}
