// 報告檔名：<姓名>-<年齡>Y<性別>-<擷取月日>-<時分>.html（例：王小明-76Y男-1123-0930.html）
//
// 使用者決定（2026-11-23）：檔名以姓名、年齡、性別方便辨識；不用金鑰或身分證衍生碼。
//   - 年齡取擷取時的足歲；性別由 token 的 UserSex 正規化為 男／女，無法辨識時省略。
//   - 每次產生都是新檔，永不覆蓋：同一位病患重新查詢會多一份時間較晚的檔案；
//     同名不同人也不會互相覆蓋。醫師以時間最新的一份為準。
//   - 時間取「資料擷取完成時間」，因此較舊的查詢即使較晚寫入，檔名時間仍較早。
// 同一分鐘的檔名衝突由寫入端自動加 -2、-3 尾碼。

const WINDOWS_RESERVED = /^(CON|PRN|AUX|NUL|COM[1-9]|LPT[1-9])$/i;
const MAX_NAME_CHARS = 40;

export function sanitizeFileComponent(input, fallback = '未知') {
  let s = String(input ?? '').normalize('NFC');
  // eslint-disable-next-line no-control-regex -- 刻意移除控制字元
  s = s.replace(/[\u0000-\u001f\u007f]/g, '');
  s = s.replace(/[<>:"/\\|?*]/g, '_');
  s = s.replace(/\s+/g, ' ').trim();
  s = s.replace(/[. ]+$/g, ''); // Windows 不允許結尾的點與空白
  if (WINDOWS_RESERVED.test(s)) s = `_${s}`;
  if ([...s].length > MAX_NAME_CHARS) s = [...s].slice(0, MAX_NAME_CHARS).join('');
  return s || fallback;
}

function stamp(date) {
  const p = (n) => String(n).padStart(2, '0');
  return `${p(date.getMonth() + 1)}${p(date.getDate())}-${p(date.getHours())}${p(date.getMinutes())}`;
}

export function normalizeSex(sex) {
  const s = String(sex ?? '').trim().toUpperCase();
  if (['M', '男', '1', 'MALE'].includes(s)) return '男';
  if (['F', '女', '2', 'FEMALE'].includes(s)) return '女';
  return '';
}

// time：資料擷取完成時間（Date 或 ISO 字串），以本機時區顯示；age 為足歲（null 時省略）
export function buildReportFileName({ name, age = null, sex = '', time }) {
  const t = time instanceof Date ? time : new Date(time);
  if (Number.isNaN(t.getTime())) throw new Error('buildReportFileName：時間無效');
  const ageText = Number.isInteger(age) && age >= 0 && age < 150 ? `${age}Y` : '';
  const who = `${ageText}${normalizeSex(sex)}`;
  return `${sanitizeFileComponent(name)}${who ? `-${who}` : ''}-${stamp(t)}.html`;
}
