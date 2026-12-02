/* global process */
// 入口守衛：--help 只印用法 exit 0；不認得的參數 exit 2；兩者都不寫檔。
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const SCRIPT = path.join(ROOT, 'tools', 'report', 'generate-demo.mjs');

function run(args) {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'nhitw-guard-'));
  const out = path.join(home, 'out.html');
  const r = spawnSync(process.execPath, [SCRIPT, ...args.map((a) => a.replace('{OUT}', out))], {
    env: { HOME: home, PATH: '/nonexistent' }, encoding: 'utf8',
  });
  const wrote = fs.existsSync(out);
  fs.rmSync(home, { recursive: true, force: true });
  return { status: r.status, stdout: r.stdout, stderr: r.stderr, wrote };
}

test('generate-demo --help：exit 0、不寫檔', () => {
  for (const flag of ['--help', '-h']) {
    const r = run([flag, '--out', '{OUT}']);
    assert.equal(r.status, 0);
    assert.match(r.stdout, /用法/);
    assert.equal(r.wrote, false);
  }
});

test('generate-demo 不認得或多餘的參數：exit 2、不寫檔', () => {
  for (const args of [['--bogus', '--out', '{OUT}'], ['extra', '--out', '{OUT}'], ['--out', '{OUT}', '--partial=1']]) {
    const r = run(args);
    assert.equal(r.status, 2, JSON.stringify(args));
    assert.equal(r.wrote, false);
  }
});

test('generate-demo 正常執行只寫 --out 指定的檔案', () => {
  const r = run(['--out', '{OUT}']);
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.wrote, true, '應寫出 --out 指定的檔案');
});

const BUILDER = path.join(ROOT, 'tools', 'report', 'build-controlled-table.mjs');
function runBuilder(args) {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'nhitw-guard-'));
  const out = path.join(home, 'table.json');
  const input = path.join(home, 'in.json');
  fs.writeFileSync(input, JSON.stringify([{ 許可證字號: '衛署藥製字第000001號', 管制藥品分類級別: '第四級管制藥品', 註銷狀態: '' }]));
  const r = spawnSync(process.execPath, [BUILDER, ...args.map((a) => a.replace('{OUT}', out).replace('{IN}', input))], {
    env: { HOME: home, PATH: '/nonexistent' }, encoding: 'utf8',
  });
  const wrote = fs.existsSync(out);
  const table = wrote ? JSON.parse(fs.readFileSync(out, 'utf8')) : null;
  fs.rmSync(home, { recursive: true, force: true });
  return { status: r.status, stdout: r.stdout, wrote, table };
}

test('build-controlled-table --help：exit 0、不寫檔', () => {
  const r = runBuilder(['--help', '--licence-json', '{IN}', '--out', '{OUT}']);
  assert.equal(r.status, 0);
  assert.match(r.stdout, /用法/);
  assert.equal(r.wrote, false);
});

test('build-controlled-table 不認得、多餘或缺少的參數：exit 2、不寫檔', () => {
  for (const args of [['--bogus', '--licence-json', '{IN}', '--out', '{OUT}'], ['x', '--licence-json', '{IN}', '--out', '{OUT}'], ['--out', '{OUT}'], ['--licence-json', '{IN}', '--out', '{OUT}', '--data-date', 'yesterday']]) {
    const r = runBuilder(args);
    assert.equal(r.status, 2, JSON.stringify(args));
    assert.equal(r.wrote, false);
  }
});

test('build-controlled-table 正常執行產生 v2 對照表', () => {
  const r = runBuilder(['--licence-json', '{IN}', '--out', '{OUT}', '--data-date', '2026-11-18']);
  assert.equal(r.status, 0);
  assert.equal(r.table.schema, 'nhitw-controlled-v2');
  assert.equal(r.table.entries.A000001.level, 4);
});

const STAMP = path.join(ROOT, 'tools', 'report', 'stamp-build.mjs');
function runStamp(args) {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'nhitw-guard-'));
  fs.writeFileSync(path.join(home, 'manifest.json'), JSON.stringify({ name: 'x', version: '26.0702.1' }));
  const before = fs.readFileSync(path.join(home, 'manifest.json'), 'utf8');
  const r = spawnSync(process.execPath, [STAMP, ...args.map((a) => a.replace('{DIST}', home))], { env: { HOME: home, PATH: '/nonexistent' }, encoding: 'utf8' });
  const after = fs.readFileSync(path.join(home, 'manifest.json'), 'utf8');
  fs.rmSync(home, { recursive: true, force: true });
  return { status: r.status, stdout: r.stdout, changed: before !== after, manifest: JSON.parse(after) };
}

test('stamp-build：--help／不認得參數／不合法版本號都不改檔', () => {
  assert.equal(runStamp(['--help', '--dist', '{DIST}', '--build', 'x']).changed, false);
  assert.equal(runStamp(['--help']).status, 0);
  for (const args of [['--bogus'], ['--dist', '{DIST}'], ['--dist', '{DIST}', '--build', 'a b'], ['--dist', '{DIST}', '--build', '1', 'extra'],
    ['-hh'], ['--help', '--bogus'], ['--b', 'x', '--dist', '{DIST}'], ['--build', 'a', '--build', 'b', '--dist', '{DIST}'],
    ['--dist', '{DIST}', '--dist=-x', '--build', 'a'], ['--build', '--dist', '{DIST}'], ['-h', '--dist', '{DIST}', '--build', 'a', '--bogus'],
    ['--dist', '{DIST}', '--build', 'a', '--']]) {
    const r = runStamp(args);
    assert.equal(r.status, 2, JSON.stringify(args));
    assert.equal(r.changed, false);
  }
});

test('stamp-build：寫入 version_name，version 不變', () => {
  const r = runStamp(['--dist', '{DIST}', '--build', '20261128-ab12cd3']);
  assert.equal(r.status, 0);
  assert.equal(r.manifest.version_name, '報告版 20261128-ab12cd3');
  assert.equal(r.manifest.version, '26.0702.1');
});

test('stamp-build：從含空白、經符號連結的路徑執行也會寫入', () => {
  const dir = fs.mkdtempSync(path.join('/tmp', 'nhitw sp-'));
  const copy = path.join(dir, 'stamp-build.mjs');
  fs.copyFileSync(STAMP, copy);
  fs.writeFileSync(path.join(dir, 'manifest.json'), JSON.stringify({ version: '1' }));
  const r = spawnSync(process.execPath, [copy, '--dist', dir, '--build', 'sp1'], { env: { HOME: dir, PATH: '/nonexistent' }, encoding: 'utf8' });
  const m = JSON.parse(fs.readFileSync(path.join(dir, 'manifest.json'), 'utf8'));
  fs.rmSync(dir, { recursive: true, force: true });
  assert.equal(r.status, 0, r.stderr);
  assert.equal(m.version_name, '報告版 sp1');
});

test('stamp-build：經真正的符號連結執行（含 --preserve-symlinks-main）時守衛照常', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nhitw-link-'));
  const link = path.join(dir, 'link.mjs');
  fs.symlinkSync(STAMP, link);
  const manifest = path.join(dir, 'manifest.json');
  const go = (args, extraEnv = {}) => {
    fs.writeFileSync(manifest, JSON.stringify({ version: '1' }));
    const r = spawnSync(process.execPath, [link, ...args], { env: { HOME: dir, PATH: '/nonexistent', ...extraEnv }, encoding: 'utf8' });
    return { status: r.status, m: JSON.parse(fs.readFileSync(manifest, 'utf8')) };
  };
  try {
    for (const env of [{}, { NODE_OPTIONS: '--preserve-symlinks-main' }]) {
      const ok = go(['--dist', dir, '--build', 'L1'], env);
      assert.deepEqual([ok.status, ok.m.version_name], [0, '報告版 L1'], JSON.stringify(env));
      const bad = go(['--bogus'], env);
      assert.deepEqual([bad.status, bad.m.version_name], [2, undefined], JSON.stringify(env));
    }
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('build-controlled-table 與 stamp-build：拒絕含糊或多餘的 token，所有可能目標保持原樣', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nhitw-guard-targets-'));
  try {
    const targets = ['licence.json', 'table.json', '-alternate.json', 'manifest.json', '-alternate/manifest.json'];
    const licence = [{ 許可證字號: '衛署藥製字第000001號', 管制藥品分類級別: '', 註銷狀態: '' }];
    const initial = [JSON.stringify(licence), '{"entries":{"A000001":{"level":4}}}', '{"entries":{"A000001":{"level":4}}}', '{"version":"1"}', '{"version":"2"}'];
    fs.mkdirSync(path.join(dir, '-alternate'));
    targets.forEach((target, i) => fs.writeFileSync(path.join(dir, target), initial[i]));
    const options = {
      cwd: dir, env: { HOME: dir, PATH: '/nonexistent', OUT: '-alternate.json', DIST: '-alternate', BUILD: 'unexpected', NHITW_SKIP_CHECKS: '1' },
      input: '--out=-alternate.json --dist=-alternate', encoding: 'utf8',
    };
    const commands = [
      [BUILDER, ['--licence-json', 'licence.json', '--out', 'table.json'],
        [['--out=-alternate.json'], ['--licence-json', 'licence.json'], ['--data-date', '2026-11-29', '--data-date', '2026-11-28'], ['--'], ['extra'], ['-hh'], ['--bogus'], ['--help', '--bogus'], ['--o', '-alternate.json']]],
      [STAMP, ['--dist', '.', '--build', 'test'],
        [['--dist=-alternate'], ['--build', 'other'], ['--'], ['extra'], ['-hh'], ['--bogus'], ['--help', '--bogus'], ['--b', 'other']]],
    ];
    for (const [script, valid, invalid] of commands) {
      const check = (args, status) => {
        const result = spawnSync(process.execPath, [script, ...args], options);
        const current = targets.map((target) => fs.readFileSync(path.join(dir, target), 'utf8'));
        assert.deepEqual([result.status, current], [status, initial], JSON.stringify(args));
        if (status === 0) assert.match(result.stdout, /用法/);
      };
      for (const extra of invalid) check([...valid, ...extra], 2);
      for (const flag of ['-h', '--help']) check([...valid, flag], 0);
    }
    for (const [script, args] of [
      [BUILDER, ['--licence-json', 'licence.json', '--out', '--help']],
      [STAMP, ['--dist', '--help', '--build', 'test']],
      [BUILDER, []], [STAMP, []],
    ]) {
      const result = spawnSync(process.execPath, [script, ...args], options);
      assert.equal(result.status, 2, JSON.stringify(args));
      assert.deepEqual(targets.map((target) => fs.readFileSync(path.join(dir, target), 'utf8')), initial);
    }
    const conflictingOptions = {
      ...options,
      env: { ...options.env, OUT: 'table.json', DIST: '.' },
      input: '--out=table.json --dist=. --build=stdin',
    };
    const stamp = spawnSync(process.execPath, [STAMP, '--dist=-alternate', '--build=-explicit'], conflictingOptions);
    assert.equal(stamp.status, 0, stamp.stderr);
    assert.equal(JSON.parse(fs.readFileSync(path.join(dir, targets[4]), 'utf8')).version_name, '報告版 -explicit');
    const builder = spawnSync(process.execPath, [BUILDER, '--licence-json', 'licence.json', '--out=-alternate.json'], conflictingOptions);
    assert.equal(builder.status, 0, builder.stderr);
    assert.equal(JSON.parse(fs.readFileSync(path.join(dir, targets[2]), 'utf8')).schema, 'nhitw-controlled-v2');
    for (const i of [0, 1, 3]) assert.equal(fs.readFileSync(path.join(dir, targets[i]), 'utf8'), initial[i]);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

function extensionBuildFixture(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nhitw-extension-build-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const esbuild = 'node_modules/esbuild';
  for (const subdir of ['scripts', 'home', 'bin', 'dist', '-alternate', 'public/images', esbuild]) {
    fs.mkdirSync(path.join(dir, subdir), { recursive: true });
  }
  const write = (name, content, options) => fs.writeFileSync(path.join(dir, name), content, options);
  const read = (name) => fs.readFileSync(path.join(dir, name), 'utf8');
  fs.copyFileSync(path.join(ROOT, 'scripts/build.js'), path.join(dir, 'scripts/build.js'));
  write('package.json', '{"type":"module"}');
  write(`${esbuild}/package.json`, '{"type":"module","main":"index.js"}');
  write(`${esbuild}/index.js`, `import { writeFileSync } from 'node:fs';
export function build({ outfile }) { writeFileSync(outfile, 'stub bundle'); }
`);
  for (const command of ['zip', 'powershell']) write(`bin/${command}`, '#!/bin/sh\nexit 97\n', { mode: 0o755 });
  write('public/manifest.json', '{}');
  write('public/popup.html', '<title>Synthetic</title>');
  write('dist/manifest.json', 'old manifest');
  write('-alternate/manifest.json', 'other manifest');
  write('LICENSE', 'synthetic license');
  write('THIRD-PARTY-NOTICES.md', 'synthetic notices');

  const run = (...args) => spawnSync(process.execPath, [path.join(dir, 'scripts/build.js'), ...args], {
    cwd: path.join(dir, '-alternate'), encoding: 'utf8',
    env: { HOME: path.join(dir, 'home'), PATH: path.join(dir, 'bin'), DIST: '-alternate', NHITW_SKIP_CHECKS: '1', npm_config_zip: 'true' },
    input: '--zip --dist=-alternate',
  });
  const assertUntouched = () => {
    assert.deepEqual(fs.readdirSync(path.join(dir, 'dist')), ['manifest.json']);
    assert.deepEqual(fs.readdirSync(path.join(dir, '-alternate')), ['manifest.json']);
    assert.deepEqual(fs.readdirSync(path.join(dir, 'home')), []);
    assert.equal(read('dist/manifest.json'), 'old manifest');
    assert.equal(read('-alternate/manifest.json'), 'other manifest');
    assert.equal(fs.existsSync(path.join(dir, 'zip')), false);
  };
  return { dir, run, read, assertUntouched };
}

test('build.js：單獨的 -h 或 --help 只印用法，不建置或寫檔', (t) => {
  const { run, assertUntouched } = extensionBuildFixture(t);
  for (const help of ['-h', '--help']) {
    const result = run(help);
    assert.equal(result.status, 0, result.stderr);
    assert.match(result.stdout, /^Usage:/);
    assert.equal(result.stderr, '');
    assertUntouched();
  }
});

test('build.js：未知、縮寫、重複及多餘參數 exit 2 且不寫檔', (t) => {
  const cases = [
    ['--bogus'], ['--b'], ['--z'], ['-hh'], ['--'], ['extra'], ['--test', '--'],
    ['--zip', '--zip'], ['--zip', '--alpha'], ['--help', '--help'], ['--help', '--bogus'],
    ['--help', 'extra'], ['--zip=-alternate'], ['--zip', '-alternate'], ['--zip', '--help'],
  ];
  cases.forEach((args) => {
    const { run, assertUntouched } = extensionBuildFixture(t);
    const result = run(...args);
    assert.deepEqual([result.status, result.stdout], [2, ''], JSON.stringify(args));
    assertUntouched();
  });
});

test('build.js：建置複製兩份授權，環境變數、stdin 與 cwd 不改變目標', (t) => {
  const { dir, run, read } = extensionBuildFixture(t);
  const result = run();
  assert.equal(result.status, 0, result.stderr);
  for (const file of ['LICENSE', 'THIRD-PARTY-NOTICES.md']) assert.equal(read(`dist/${file}`), read(file));
  assert.deepEqual(fs.readdirSync(path.join(dir, '-alternate')), ['manifest.json']);
  assert.equal(read('-alternate/manifest.json'), 'other manifest');
  assert.equal(fs.existsSync(path.join(dir, 'zip')), false);
});
