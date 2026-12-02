/* global process */
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { URL } from 'node:url';
import { generateReport } from '../../src/report/index.js';
import { buildDemoSnapshot } from '../../src/report/demoData.js';

test('長期用藥表將慢箋開立院所及領藥藥局當作純文字', async () => {
  const snapshot = buildDemoSnapshot(new Date('2026-11-29T06:00:00Z'));
  const [prescription, pickup] = snapshot.data.chronicMed.rObject[0].chrDataN;
  prescription.hosp_abbr = '<b>INJECTED</b>';
  pickup.hosp_abbr = '<i>TEST PICKUP</i>';
  const { html } = await generateReport(snapshot);
  assert.doesNotMatch(html, /<b>INJECTED<\/b>|<i>TEST PICKUP<\/i>/);
  const notes = html.match(/<td class="notes">[^\n]*慢箋 [^\n]*INJECTED[^\n]*<\/td>/)?.[0];
  assert.ok(notes);
  assert.match(notes, /&lt;b&gt;INJECTED&lt;\/b&gt;/);
  assert.match(notes, /&lt;i&gt;TEST PICKUP&lt;\/i&gt;/);
});

test('UTC 主機在台北跨日後以台北日期為報告基準日並顯示台北擷取時間', () => {
  const index = new URL('../../src/report/index.js', import.meta.url);
  const demo = new URL('../../src/report/demoData.js', import.meta.url);
  const program = `
    import assert from 'node:assert/strict';
    import { generateReport } from ${JSON.stringify(index.href)};
    import { buildDemoSnapshot } from ${JSON.stringify(demo.href)};
    const snapshot = buildDemoSnapshot(new Date('2026-11-30T16:30:00Z'));
    snapshot.sources.medication.fetchedAt = '2026-11-30T15:59:00Z';
    const output = await generateReport(snapshot);
    assert.equal(Number(output.html.match(/data-ref-day="([0-9]+)"/)[1]), ${Date.UTC(2026, 11, 1) / 86400000});
    const header = output.html.split('<div class="when">')[1].split('</div>')[0];
    assert.equal(header, '擷取 2026-12-01 00:30（台北時間）');
    const sources = output.html.split('<details class="sources">')[1].split('</details>')[0];
    assert.ok(sources.includes('<th>擷取時間（台北）</th>'));
    assert.ok(sources.includes('<td>2026-11-30 23:59</td>'));
    assert.ok(sources.includes('<td>2026-12-01 00:30</td>'));
  `;
  execFileSync(process.execPath, ['--input-type=module', '-e', program], { env: { TZ: 'UTC' } });
});
