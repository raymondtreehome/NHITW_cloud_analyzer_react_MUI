import test from 'node:test';
import assert from 'node:assert/strict';
import { runInNewContext } from 'node:vm';
import { setImmediate, setTimeout, clearTimeout } from 'node:timers';
import { atob, Buffer } from 'node:buffer';
import { fileURLToPath, URL } from 'node:url';
import { buildSync } from 'esbuild';

/* global EventTarget, Event, CustomEvent, AbortController */

test('換卡、批次進度與略過擷取的報告事件不出現在 window 或 document', async () => {
  const { outputFiles: [bundle] } = buildSync({
    entryPoints: [fileURLToPath(new URL('../../src/legacyContent.js', import.meta.url))],
    bundle: true, write: false, format: 'iife',
  });
  const window = Object.assign(new EventTarget(), {
    location: { href: 'https://medcloud2.nhi.gov.tw/imu/IMUE1000/IMUE0008' },
  });
  const document = new EventTarget();
  const observed = [];
  const names = [
    'nhitwReportSwitchClicked', 'nhitwReportBatchStarted', 'nhitwReportSourceDone',
    'nhitwReportBatchCompleted', 'nhitwReportFetchSkipped',
  ];
  for (const [name, target] of Object.entries({ window, document })) {
    for (const type of names) target.addEventListener(type, () => observed.push(`${name} ${type}`));
  }
  const upstream = [];
  window.addEventListener('dataFetchCompleted', (event) => upstream.push(event.detail));
  const row = { drug_code: 'TEST000001', drug_ename: 'Synthetic record' };
  const expiration = Math.floor(Date.now() / 1000) + 3600;
  const fakeToken = (exp) => `fake.${Buffer.from(JSON.stringify({ UserID: 'Z100000001', Permission: '2.1', exp })).toString('base64url')}.fake`;
  let token = fakeToken(expiration);

  runInNewContext(bundle.text, {
    window, document, EventTarget, Event, CustomEvent, AbortController, atob,
    console: { log() {}, warn() {}, error() {} },
    sessionStorage: { getItem: () => token }, localStorage: { setItem() {} },
    setInterval: () => 0, setTimeout, clearTimeout,
    chrome: {
      runtime: { onMessage: { addListener() {} }, sendMessage() {} },
      storage: { sync: { get: (defaults, callback) => callback(defaults) } },
    },
    fetch: async (url) => ({
      ok: true, json: async () => url.includes('imue0008s05') ? { chrDataN: [], chrDataY: [] } : { rObject: [row] },
    }),
  });
  await new Promise((resolve) => setImmediate(resolve));
  const click = new Event('click');
  Object.defineProperty(click, 'target', { value: { closest: () => ({ textContent: '請換卡再按我' }) } });
  document.dispatchEvent(click);
  token = null;
  window.fetchNHI_Data();
  token = fakeToken(1);
  window.fetchNHI_Data();

  assert.equal(upstream.length, 2);
  const [batch, switchEvent] = upstream;
  assert.equal(batch.find((source) => source.dataType === 'medication').data.rObject[0], row);
  assert.equal(switchEvent.switching, true);
  assert.deepEqual(observed, []);
});
