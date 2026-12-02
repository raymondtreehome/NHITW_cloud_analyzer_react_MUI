// 模擬寫入程式（僅供端到端測試）：協定與 Windows 版相同，寫入 FAKE_HOST_OUT 指定的暫存資料夾，永不覆蓋。
import fs from 'node:fs';
import path from 'node:path';
/* global process, Buffer */
const OUT = process.env.FAKE_HOST_OUT;
// Chrome 送完訊息不會關 stdin（等回應），所以要依長度前綴讀，不能等 end
let buf = Buffer.alloc(0);
let done = false;
process.stdin.on('data', (c) => {
  buf = Buffer.concat([buf, c]);
  if (done || buf.length < 4) return;
  const len = buf.readUInt32LE(0);
  if (buf.length < 4 + len) return;
  done = true;
  const msg = JSON.parse(buf.subarray(4, 4 + len).toString('utf8'));
  let resp;
  if (msg.type === 'check') resp = { ok: fs.existsSync(OUT), writable: true };
  else if (msg.type === 'write') {
    let name = msg.fileName; let n = 2;
    while (fs.existsSync(path.join(OUT, name))) name = msg.fileName.replace(/\.html$/, `-${n++}.html`);
    fs.writeFileSync(path.join(OUT, name), msg.html, { flag: 'wx' });
    resp = { ok: true, written: true, status: 'created', fileName: name };
  } else resp = { ok: false, error: 'unknown_type' };
  const out = Buffer.from(JSON.stringify(resp), 'utf8');
  const hdr = Buffer.alloc(4); hdr.writeUInt32LE(out.length, 0);
  process.stdout.write(Buffer.concat([hdr, out]), () => process.exit(0));
});
