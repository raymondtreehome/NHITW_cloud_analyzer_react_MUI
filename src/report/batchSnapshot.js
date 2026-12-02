// legacyContent 的 nhitwReportBatchCompleted 事件 → 報告快照（純函式）。
// 只複製報告需要的五個來源；資料深複製，之後 window.* 被清空或改寫都不影響快照。
// 不放 token；身分證字號只放遮罩字串。

import { SCHEMA_VERSION, REPORT_SOURCES, maskNationalId } from './snapshot.js';
import { toSourceStatus } from './fetchStatus.js';
import { normalizeSex } from './fileNaming.js';
import { ageFromRocBirthday, parseRocBirthday } from './util.js';

// 性別：先用 token 的 UserSex；無法辨識時以身分證字號第 2 碼（第一個數字）判斷：
// 本國身分證 1=男、2=女；新式居留證 8=男、9=女。其他格式不推測。
export function sexOf(payload) {
  const fromToken = normalizeSex(payload?.UserSex);
  if (fromToken) return fromToken;
  const id = String(payload?.UserID || '').trim().toUpperCase();
  if (!/^[A-Z][0-9]{9}$/.test(id)) return '';
  return { 1: '男', 2: '女', 8: '男', 9: '女' }[id[1]] || '';
}

function clone(v) {
  return v === undefined ? undefined : JSON.parse(JSON.stringify(v));
}

export function buildSnapshotFromBatch({ detail, payload, requestId, now, trigger = 'auto' }) {
  const byType = new Map((detail.results || []).filter(Boolean).map((r) => [r.dataType, r]));
  const sources = {};
  const data = {};
  for (const { key } of REPORT_SOURCES) {
    const r = byType.get(key);
    sources[key] = toSourceStatus(r);
    data[key] = clone(r?.data) || { rObject: [] };
  }
  const completedAt = new Date(detail.completedAt);
  return {
    schemaVersion: SCHEMA_VERSION,
    requestId,
    generatedAt: now.toISOString(),
    patient: {
      name: String(payload?.UserName || ''),
      maskedId: maskNationalId(payload?.UserID || ''),
      sex: sexOf(payload),
      birthday: parseRocBirthday(payload?.UserBirthday)?.roc7 || String(payload?.UserBirthday || ''),
      age: ageFromRocBirthday(payload?.UserBirthday, completedAt)?.years ?? null,
      idVerified: true,
    },
    fetch: { startedAt: detail.startedAt, completedAt: detail.completedAt, trigger },
    sources,
    data,
  };
}
