#!/usr/bin/env node
/* global process, console, Buffer */
// 以原專案示範資料產生一份離線 HTML 示範報告。
//   node tools/report/generate-demo.mjs [--out <檔案>] [--partial]
// 只讀 tests/ 下的示範／合成資料，只寫 --out 指定的檔案（預設 dist-report/demo-report.html）。
import fs from 'node:fs';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { generateReport } from '../../src/report/index.js';
import { buildDemoSnapshot, readJson, ROOT } from './demoSnapshot.mjs';

const USAGE = `用法：node tools/report/generate-demo.mjs [--out <檔案>] [--partial]
  --out       輸出 HTML 路徑（預設 dist-report/demo-report.html）
  --partial   模擬「檢驗擷取失敗」的不完整報告
  -h, --help  顯示說明`;

let args;
try {
  args = parseArgs({
    options: {
      out: { type: 'string' },
      partial: { type: 'boolean', default: false },
      help: { type: 'boolean', short: 'h', default: false },
    },
    strict: true,
    allowPositionals: false,
  }).values;
} catch (e) {
  console.error(`${e.message}\n${USAGE}`);
  process.exit(2);
}
if (args.help) {
  console.log(USAGE);
  process.exit(0);
}

const out = path.resolve(args.out || path.join(ROOT, 'dist-report', 'demo-report.html'));
const snapshot = buildDemoSnapshot();
if (args.partial) {
  snapshot.sources.labdata = { status: 'failed', fetchedAt: snapshot.generatedAt, recordCount: 0, httpStatus: 500, message: 'HTTP 500' };
  snapshot.data.labdata = { rObject: [] };
}
const table = readJson('tests/report/fixtures/controlled_table_subset.json');
const { html, completeness, stats } = await generateReport(snapshot, { controlledTable: table });
fs.mkdirSync(path.dirname(out), { recursive: true });
fs.writeFileSync(out, html, 'utf8');
console.log(JSON.stringify({ out, bytes: Buffer.byteLength(html), completeness: completeness.level, stats }));
