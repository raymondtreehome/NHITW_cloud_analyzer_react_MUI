import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { loadPlaywright } from './helpers/playwright.mjs';

function fixture(t, source) {
  const directory = mkdtempSync(join(tmpdir(), 'nhitw-playwright-'));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  if (source) {
    const pkg = join(directory, 'node_modules', 'playwright');
    mkdirSync(pkg, { recursive: true });
    writeFileSync(join(pkg, 'index.js'), source);
  }
  return join(directory, 'probe.cjs');
}

test('Playwright 本體找不到才略過，可從下一個位置載入', (t) => {
  const missing = fixture(t);
  assert.equal(loadPlaywright([missing]), null);
  const installed = fixture(t, 'module.exports = { loaded: true };');
  assert.deepEqual(loadPlaywright([missing, installed]), { loaded: true });
});

test('Playwright 本體可解析時，原生載入錯誤和缺少內部依賴都會拋出', (t) => {
  const nativeFailure = fixture(t, 'throw Object.assign(new Error("synthetic native error"), { code: "ERR_DLOPEN_FAILED" });');
  const dependencyFailure = fixture(t, 'require("nhitw-synthetic-missing-dependency");');
  const fallback = fixture(t, 'module.exports = { loaded: true };');
  assert.throws(() => loadPlaywright([nativeFailure, fallback]), { code: 'ERR_DLOPEN_FAILED' });
  assert.throws(() => loadPlaywright([dependencyFailure, fallback]), { code: 'MODULE_NOT_FOUND' });
});
