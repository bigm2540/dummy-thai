// เสิร์ฟไฟล์ครบตามที่หน้าเว็บ import และไม่เปิดไฟล์อื่นของเซิร์ฟเวอร์
import test from 'node:test';
import assert from 'node:assert/strict';
import { createApp } from '../server/app.js';

async function withServer(run) {
  const { server, io } = createApp();
  await new Promise((done) => server.listen(0, '127.0.0.1', done));
  try { await run(`http://127.0.0.1:${server.address().port}`); } finally { server.closeAllConnections(); await io.close(); }
}

test('หน้าเว็บ: ทุกไฟล์ที่ import ต่อกันมาโหลดได้', () => withServer(async (base) => {
  const html = await (await fetch(`${base}/`)).text();
  const queue = [...html.matchAll(/(?:src|href)="((?!data:|#)[^"]+)"/g)].map((m) => new URL(m[1], `${base}/`).href);
  assert.ok(queue.some((u) => u.endsWith('/js/ui.js')));
  const seen = new Set();
  while (queue.length) {
    const url = queue.pop();
    if (seen.has(url)) continue;
    seen.add(url);
    const res = await fetch(url);
    assert.equal(res.status, 200, url);
    if (!url.endsWith('.js') || url.includes('/socket.io/')) continue;
    assert.match(res.headers.get('content-type'), /javascript/);
    for (const m of (await res.text()).matchAll(/^(?:import|export)\s[^'"]*?from\s+'([^']+)'/gm)) queue.push(new URL(m[1], url).href);
  }
  assert.ok(seen.has(`${base}/server/game/meld.js`));
  assert.ok(seen.has(`${base}/server/game/constants.js`));
}));

test('เซิร์ฟเฉพาะ meld.js กับ constants.js ของฝั่งเซิร์ฟเวอร์', () => withServer(async (base) => {
  for (const path of ['/server/game/round.js', '/server/game/deck.js', '/server/room/roomManager.js', '/server/socket/handlers.js', '/server/app.js', '/package.json', '/server/game/..%2froom/roomManager.js']) {
    assert.equal((await fetch(base + path)).status, 404, path);
  }
  assert.deepEqual(await (await fetch(`${base}/health`)).json(), { ok: true });
}));
