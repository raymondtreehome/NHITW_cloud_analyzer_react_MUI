#!/usr/bin/env node
// 由食藥署開放資料產生管制藥品對照表（報告與 popup「匯入管制藥表」使用）。
//
// 官方依據：
//   1. 食藥署「全部藥品許可證資料集」（data.fda.gov.tw InfoId 36，JSON）的「管制藥品分類級別」
//   2. 健保署〈全民健康保險藥品編碼原則〉：健保藥品代碼第 1 碼為證別碼、第 2–7 碼為證號
//      （證別碼：A 衛署藥製、B 衛署藥輸、J 衛署菌疫製、K 衛署菌疫輸、N 內衛藥製、P 內衛藥輸、
//        R 內衛菌疫製、S 內衛菌疫輸、V 衛署罕藥輸、W 衛署罕藥製、Y 衛署罕菌疫輸、Z 衛署罕菌疫製；
//        衛部同類證別沿用相同證別碼）
// 輸出以「證別碼 + 6 位證號」為鍵；報告端再依編碼原則把健保代碼換算成這個鍵。
// 不使用藥名、成分或 ATC 推測。
//
// 用法：
//   node tools/report/build-controlled-table.mjs --licence-json <36_x.json> --out <檔案> [--data-date YYYY-MM-DD]
//   （官方下載為 zip：https://data.fda.gov.tw/data/opendata/export/36/json ，先解壓）
// 只讀 --licence-json、只寫 --out；不連網。

/* global process, console */
import fs from 'node:fs';
import crypto from 'node:crypto';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { fileURLToPath } from 'node:url';

const USAGE = `用法：node tools/report/build-controlled-table.mjs --licence-json <食藥署 InfoId 36 JSON> --out <輸出 JSON> [--data-date YYYY-MM-DD]
  --licence-json  食藥署全部藥品許可證資料集（解壓後的 JSON）
  --out           輸出的管制藥品對照表
  --data-date     資料下載日期（預設取檔案修改日期）
  -h, --help      顯示說明`;

// 許可證字號前綴 → 健保證別碼（依編碼原則；長的前綴先比對）
const PREFIX_TO_CODE = [
  ['內衛菌疫製', 'R'], ['內衛菌疫輸', 'S'], ['內衛藥製', 'N'], ['內衛藥輸', 'P'],
  ['衛署罕菌疫輸', 'Y'], ['衛部罕菌疫輸', 'Y'], ['衛署罕菌疫製', 'Z'], ['衛部罕菌疫製', 'Z'],
  ['衛署罕藥輸', 'V'], ['衛部罕藥輸', 'V'], ['衛署罕藥製', 'W'], ['衛部罕藥製', 'W'],
  ['衛署菌疫製', 'J'], ['衛部菌疫製', 'J'], ['衛署菌疫輸', 'K'], ['衛部菌疫輸', 'K'],
  ['衛署藥製', 'A'], ['衛部藥製', 'A'], ['衛署藥輸', 'B'], ['衛部藥輸', 'B'],
];
const LEVEL = { 第一級管制藥品: 1, 第二級管制藥品: 2, 第三級管制藥品: 3, 第四級管制藥品: 4 };

export function licenceKey(licenceNo) {
  const s = String(licenceNo || '').replace(/\s/g, '');
  const m = s.match(/^(.+?)字第(\d{6})號$/);
  if (!m) return null;
  const hit = PREFIX_TO_CODE.find(([p]) => m[1] === p);
  return hit ? `${hit[1]}${m[2]}` : null;
}

export function buildTable(records, { dataDate, sourceName, sha256 }) {
  const known = new Map(); // key -> [{licenceNo, level|null, cancelled}]
  const unmappedControlled = [];
  for (const r of records) {
    const level = LEVEL[r['管制藥品分類級別']] || null;
    const key = licenceKey(r['許可證字號']);
    if (!key) {
      if (level) unmappedControlled.push(r['許可證字號']);
      continue;
    }
    if (!known.has(key)) known.set(key, []);
    known.get(key).push({ licenceNo: r['許可證字號'], level, cancelled: !!r['註銷狀態'], name: r['英文品名'] || r['中文品名'] || '' });
  }
  const entries = {};
  let ambiguous = 0;
  for (const [key, list] of known) {
    const levels = [...new Set(list.map((x) => x.level))];
    if (levels.length === 1 && levels[0] === null) continue;
    if (levels.length > 1) {
      ambiguous += 1;
      entries[key] = { ambiguous: true, licences: list.map((x) => `${x.licenceNo}:${x.level ?? '非管制'}`) };
      continue;
    }
    const lead = list.find((x) => !x.cancelled) || list[0];
    entries[key] = { level: levels[0], licenceNo: lead.licenceNo, name: lead.name, cancelled: list.every((x) => x.cancelled) };
  }
  // 證別不在編碼原則表內的管制證（例：藥陸輸、成製）：無法確知健保代碼怎麼編，
  // 把可能同號的 A（製）／B（輸）鍵標為無法判定，避免誤判成非管制
  for (const no of unmappedControlled) {
    const m = String(no).replace(/\s/g, '').match(/^(.+?)字第(\d{6})號$/);
    if (!m) continue;
    const key = `${m[1].includes('製') ? 'A' : 'B'}${m[2]}`;
    const prev = entries[key];
    entries[key] = {
      ambiguous: true,
      licences: [...(prev?.licences || (prev ? [`${prev.licenceNo}:${prev.level}`] : [])), `${no}:管制（證別不在編碼原則表）`],
    };
    if (!prev?.ambiguous) ambiguous += 1;
  }
  return {
    schema: 'nhitw-controlled-v2',
    keyType: 'licence',
    source: '食藥署全部藥品許可證資料集（InfoId 36）＋健保署全民健康保險藥品編碼原則',
    version: dataDate,
    generatedAt: new Date().toISOString().slice(0, 10),
    mappingMethod: '健保代碼第1碼證別碼＋第2–7碼證號 → 許可證',
    sourceFile: { name: sourceName, sha256, records: records.length },
    stats: { controlledKeys: Object.keys(entries).length - ambiguous, ambiguousKeys: ambiguous, knownLicenceKeys: known.size, unmappedControlled: unmappedControlled.length },
    unmappedControlled,
    entries,
    // 所有可對應的許可證鍵：用來區分「查得到、非管制」與「查不到許可證（無法判定）」
    known: [...known.keys()].sort().join(','),
  };
}

function main() {
  let args;
  try {
    const parsed = parseArgs({
      options: {
        'licence-json': { type: 'string' }, out: { type: 'string' }, 'data-date': { type: 'string' },
        help: { type: 'boolean', short: 'h', default: false },
      },
      strict: true, allowPositionals: false, tokens: true,
    });
    const seen = new Set();
    for (const token of parsed.tokens) {
      if (token.kind === 'option-terminator') throw new Error('不接受 --（本工具沒有位置參數）');
      if (token.kind !== 'option') continue;
      if (seen.has(token.name)) throw new Error(`選項 --${token.name} 重複`);
      seen.add(token.name);
    }
    args = parsed.values;
  } catch (e) {
    console.error(`${e.message}\n${USAGE}`);
    process.exit(2);
  }
  if (args.help) { console.log(USAGE); process.exit(0); }
  if (!args['licence-json'] || !args.out) { console.error(USAGE); process.exit(2); }
  if (args['data-date'] && !/^\d{4}-\d{2}-\d{2}$/.test(args['data-date'])) { console.error('--data-date 格式須為 YYYY-MM-DD'); process.exit(2); }
  const file = path.resolve(args['licence-json']);
  const buf = fs.readFileSync(file);
  const records = JSON.parse(buf.toString('utf8'));
  if (!Array.isArray(records) || !records.length || !('管制藥品分類級別' in records[0])) {
    console.error('輸入不是食藥署許可證資料集（缺「管制藥品分類級別」欄位）');
    process.exit(2);
  }
  const dataDate = args['data-date'] || fs.statSync(file).mtime.toISOString().slice(0, 10);
  const table = buildTable(records, { dataDate, sourceName: path.basename(file), sha256: crypto.createHash('sha256').update(buf).digest('hex') });
  fs.writeFileSync(path.resolve(args.out), JSON.stringify(table), 'utf8');
  console.log(JSON.stringify({ out: path.resolve(args.out), ...table.stats }));
}

// 直接執行時才跑 main（路徑含空白或經符號連結時也要認得）
function isMain() {
  // 兩邊都解開符號連結再比（--preserve-symlinks-main 時 import.meta.url 不解開）
  try { return fs.realpathSync(fileURLToPath(import.meta.url)) === fs.realpathSync(process.argv[1]); } catch { return false; }
}
if (process.argv[1] && isMain()) main();
