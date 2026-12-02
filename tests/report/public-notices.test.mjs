import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { URL } from 'node:url';
import { generateReport } from '../../src/report/index.js';
import { buildDemoSnapshot } from '../../tools/report/demoSnapshot.mjs';

const read = (path) => readFileSync(new URL(`../../${path}`, import.meta.url), 'utf8');
const datedNote = /(?<!\d)\d{4}[-/]\d{2}[-/]\d{2}(?!\d).{0,20}(?:診間|錄影|現場|實測|抄下病人)/u;

test('每份離線 HTML 在收合頁尾附 preventr 的完整 MIT 授權', async () => {
  const notices = read('THIRD-PARTY-NOTICES.md');
  const [, license] = notices.match(/## PREVENT 係數[\s\S]*?```text\n([\s\S]*?)\n```/);
  const { html } = await generateReport(buildDemoSnapshot());
  const footer = html.match(/<footer>([\s\S]*?)<\/footer>/)?.[1];
  const notice = footer?.match(/<details>\s*<summary>[^<]*preventr[^<]*MIT License[^<]*<\/summary>\s*<pre>([\s\S]*?)<\/pre>\s*<\/details>/);
  assert.ok(notice);
  assert.equal(notice[1].replaceAll('&quot;', '"'), license);
});

test('架構與資料格式變更紀錄以公開可讀的描述取代開發代號', () => {
  assert.doesNotMatch(read('docs/report/ARCHITECTURE.md'), /\bM[1-5](?:-[A-Z])?\b/);
  assert.doesNotMatch(read('docs/report/NHITW-DATA-SCHEMA.md').split('## 變更紀錄')[1], /第[一二三四五六七八九十\d]+輪(?:複審|審查)/);
});

test('資料格式以 HIS 藥品主檔說明健保碼對照', () => {
  assert.match(read('docs/report/NHITW-DATA-SCHEMA.md'), /與 HIS 藥品主檔健保碼直接比對/);
});

test('Popup 的過敏資料來源有中文標籤', () => {
  assert.match(read('src/components/ReportPanel.jsx'), /\bSOURCE_LABEL\s*=\s*\{[^}]*\ballergy:\s*'過敏'/);
});

test('除錯說明交代 requestId 可連回報告及院內資料處理方式', () => {
  for (const file of ['src/components/ReportPanel.jsx', 'native-host/windows/INSTALL-zh-TW.txt', 'docs/report/ARCHITECTURE.md']) {
    const text = read(file);
    assert.match(text, /不含姓名和身分證號.*requestId.*對應.*報告.*院內資料/, file);
    assert.doesNotMatch(text, /不含個資/, file);
  }
});

test('架構與程式註解只留可重現的換卡和寫入行為', () => {
  const architecture = read('docs/report/ARCHITECTURE.md');
  const content = read('src/legacyContent.js');
  for (const text of [architecture, content]) {
    assert.match(text, /IMUE0009/);
    assert.match(text, /document.*capture/);
    assert.doesNotMatch(text, datedNote);
  }
  assert.match(architecture, /本機路徑.*SMB.*ContainsKey/);
});

test('日期檢查攔截日期開頭的敘事，保留技術文件內的日期', () => {
  for (const note of [
    '// 2050-01-01 09:30 診間錄影',
    '/* 2050-01-01 診間錄影 */',
    '- 2050-01-01：診間錄影',
    '// 2050-01-01 上午在診間錄影',
    '- 2050-01-01 複查時抄下病人姓名',
    '// 複查紀要 2050-01-01 上午在診間',
    '### [2050/01/01] 現場紀要',
    ' * 2050-01-01 09:30:10 實測',
    `// 2050-01-01 ${'字'.repeat(19)}診間`,
  ]) assert.match(note, datedNote);
  for (const heading of [
    '## 2050-01-01 更新 schema 規格',
    '## 2050-01-01 更新 schema 的病人欄位',
    '## 2050-01-01 更新病人姓名欄位',
    '## 接口規格（2050-01-01）',
    '- 2050-01-01：版本 2',
    '// 2050-01-01 更新規格\n// 診間',
    `// 2050-01-01 ${'字'.repeat(20)}診間`,
  ]) assert.doesNotMatch(heading, datedNote);
});

test('變更聲明記載比較全部 13 條 eGFR 用藥條文', () => {
  assert.match(read('MODIFICATIONS.md'), /stoppRules\.js[^\n]+全部 13 條 eGFR 用藥條文/);
});

test('修改檔案具 Apache 變更聲明，第三方內容具個別授權與來源', () => {
  const manifest = read('MODIFICATIONS.md');
  for (const file of ['.gitattributes', '.gitignore', 'scripts/build.js', 'src/background.js', 'src/components/PopupSettings.jsx', 'src/contentScript.jsx', 'src/legacyContent.js']) {
    assert.ok(manifest.includes(`\`${file}\``), file);
    assert.match(read(file).split('\n')[0], /Modified.*MODIFICATIONS\.md/);
  }
  for (const file of ['package.json', 'public/manifest.json']) {
    assert.ok(manifest.includes(`\`${file}\``), file);
    assert.ok(JSON.parse(read(file)));
  }
  const notices = read('THIRD-PARTY-NOTICES.md');
  assert.match(notices, /## KDIGO 2024[\s\S]*?分期切點與風險熱圖分層[\s\S]*?未轉錄指引原文/);
  for (const pattern of [/CC BY 4\.0/, /10\.1007\/s41999-023-00777-y/, /31e742cdd569/, /Copyright \(c\) (?:\d{4} )?Martin Mayer/,
    /Permission is hereby granted/, /THE SOFTWARE IS PROVIDED "AS IS"/, /data\.gov\.tw\/dataset\/9122/, /政府資料開放授權條款第 1 版/,
    /全民健康保險藥品編碼原則/, /115 年度流感疫苗接種計畫/, /BMI 第 95 百分位/, /著作權法第 9 條/, /CKD-EPI 2021/]) {
    assert.match(notices, pattern);
  }
  for (const name of ['preventCoefficients', 'fluRiskRules', 'bmi', 'stoppStartV3']) {
    assert.match(read(`src/report/${name}.js`).split('\n')[0], /THIRD-PARTY-NOTICES\.md/);
  }
});

test('package.json 內有變更聲明，Chrome manifest 依格式以清單說明', () => {
  assert.equal(JSON.parse(read('package.json'))['//'], 'Modified for the offline HTML report module (2026). See MODIFICATIONS.md.');
  assert.equal(Object.hasOwn(JSON.parse(read('public/manifest.json')), '//'), false);
  assert.match(read('MODIFICATIONS.md'), /public\/manifest\.json.*格式不允許註解.*無法辨識的鍵.*Chrome.*警告/);
});
