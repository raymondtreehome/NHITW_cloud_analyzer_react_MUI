#!/usr/bin/env node
// 在打包好的擴充套件（dist/）蓋上報告版本號：manifest.json 的 version_name。
// chrome://extensions 卡片、popup、報告頁尾、除錯紀錄都讀這個值，方便確認裝的是哪一版。
//   node tools/report/stamp-build.mjs --dist dist --build 20261128-ab12cd3
// 只改 --dist 底下的 manifest.json；不連網。

/* global process, console */
import fs from 'node:fs';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { fileURLToPath } from 'node:url';

const USAGE = `用法：node tools/report/stamp-build.mjs --dist <擴充套件資料夾> --build <版本號>
  --dist    打包後的擴充套件資料夾（含 manifest.json）
  --build   版本號，例如 20261128-ab12cd3（只允許英數、點、連字號）
  -h, --help`;

export function stampManifest(manifest, build) {
  return { ...manifest, version_name: `報告版 ${build}` };
}

function main() {
  let a;
  try {
    const parsed = parseArgs({ options: { dist: { type: 'string' }, build: { type: 'string' }, help: { type: 'boolean', short: 'h', default: false } }, strict: true, allowPositionals: false, tokens: true });
    // 每個選項只能出現一次（-hh、--build a --build b 都拒絕）；值以 - 開頭時須用 --x=值 明寫
    const seen = new Map();
    for (const t of parsed.tokens) {
      if (t.kind === 'option-terminator') throw new Error('不接受 --（本工具沒有位置參數）');
      if (t.kind !== 'option') continue;
      seen.set(t.name, (seen.get(t.name) || 0) + 1);
      if (seen.get(t.name) > 1) throw new Error(`選項 --${t.name} 重複`);
    }
    a = parsed.values;
  } catch (e) {
    console.error(`${e.message}\n${USAGE}`);
    process.exit(2);
  }
  if (a.help) { console.log(USAGE); process.exit(0); }
  if (!a.dist || !a.build) { console.error(USAGE); process.exit(2); }
  if (!/^[A-Za-z0-9.-]{1,40}$/.test(a.build)) { console.error('--build 只允許英數、點、連字號（最長 40）'); process.exit(2); }
  const file = path.resolve(a.dist, 'manifest.json');
  if (!fs.existsSync(file)) { console.error(`找不到 ${file}`); process.exit(2); }
  const m = stampManifest(JSON.parse(fs.readFileSync(file, 'utf8')), a.build);
  fs.writeFileSync(file, `${JSON.stringify(m, null, 2)}\n`, 'utf8');
  console.log(m.version_name);
}

// 直接執行時才跑 main（路徑含空白或經符號連結如 /tmp → /private/tmp 時也要認得）
function isMain() {
  // 兩邊都解開符號連結再比（--preserve-symlinks-main 時 import.meta.url 不解開）
  try { return fs.realpathSync(fileURLToPath(import.meta.url)) === fs.realpathSync(process.argv[1]); } catch { return false; }
}
if (process.argv[1] && isMain()) main();
