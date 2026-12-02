import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { URL } from 'node:url';

const setup = readFileSync(new URL('../../native-host/windows/setup.ps1', import.meta.url), 'utf8');

test('Windows 安裝入口先驗完整參數，再碰觸檔案、登錄或互動提示', () => {
  const [guard, install] = setup.split('[Console]::OutputEncoding');
  assert.match(guard, /\$args\.Count -eq 1.*-h.*--help.*\{ Write-Output \$Usage; exit 0 \}/);
  assert.match(guard, /switch -CaseSensitive -Exact/);
  assert.match(guard, /if \(-not \$Seen\.Add\(\$a\)\).*exit 2/);
  assert.match(guard, /default \{[^\n]*exit 2/);
  assert.match(guard, /if \(\$i -ge \$args\.Count\).*exit 2/);
  assert.match(guard, /IsNullOrWhiteSpace\(\$value\).*StartsWith\('-'\).*exit 2/);
  assert.match(guard, /IsInputRedirected[\s\S]*?exit 2/);
  assert.doesNotMatch(guard, /\$env:|Read-Host|Test-Path|New-Item|Copy-Item|Remove-Item|Set-Clipboard|Start-Process|& powershell/);
  assert.match(install, /if \(-not \$Go\)[\s\S]*?Read-Host[\s\S]*?exit 0[\s\S]*?New-Item/);
});

test('Windows 安裝只在未指定 --no-browser 時開啟 Chrome', () => {
  assert.match(setup, /--no-browser\s+[^\n]*\n/);
  assert.match(setup, /if \(-not \$NoBrowser\) \{\s*try \{ Start-Process 'chrome\.exe' 'chrome:\/\/extensions' \}/);
  assert.equal([...setup.matchAll(/Start-Process/g)].length, 1);
});
