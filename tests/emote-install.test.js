// สติกเกอร์แชทฝั่งหน้าเว็บ และการปักเกมไว้หน้าจอมือถือ
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { STICKERS, emoteText } from '../server/game/emotes.js';
import { bubbleSpot, emoteButtons, preloadStickers, stickerSrc } from '../client/js/chatter.js';
import { installWay, createInstaller, INSTALL_HELP } from '../client/js/install.js';
import { createApp } from '../server/app.js';

const file = (p) => new URL(`../client/${p}`, import.meta.url);
const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Version/18.0 Mobile Safari/604.1';
const ANDROID = 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 Chrome/130.0 Mobile Safari/537.36';

test('รหัสสติกเกอร์ไม่ซ้ำ ทุกรหัสมีปุ่ม และรหัสแปลกไม่มีข้อความ', () => {
  const ids = STICKERS.map(([k]) => k);
  assert.equal(new Set(ids).size, ids.length);
  for (const id of ids) assert.ok(emoteButtons().includes(`data-emo="${id}"`), id);
  assert.equal(emoteText('hurry'), 'เร็วหน่อย');
  for (const bad of ['constructor', '__proto__', '', undefined, 3]) assert.equal(emoteText(bad), null);
});

test('สติกเกอร์ครบ 16 ภาพ คำอยู่ในภาพ ปุ่มไม่มีตัวหนังสือซ้ำ ไม่มีอิโมจิ และเสิร์ฟได้จริง', async () => {
  assert.equal(STICKERS.length, 16);
  const html = emoteButtons();
  assert.equal(html.replace(/<[^>]*>/g, ''), ''); // คำวาดอยู่ในภาพแล้ว ไม่มีข้อความซ้ำใต้ภาพ
  assert.doesNotMatch(html, /\p{Extended_Pictographic}/u);
  for (const [id, label] of STICKERS) assert.ok(html.includes(`aria-label="${label}"><img src="${stickerSrc(id)}"`), id);
  assert.match(readFileSync(file('img/chat-open.svg'), 'utf8'), /^<svg xmlns=/); // ปุ่มเปิดแชทเป็นภาพวาด ไม่ใช่อิโมจิ
  assert.doesNotMatch(readFileSync(file('js/ui.js'), 'utf8'), /💬/);
  const loaded = preloadStickers(class { });
  assert.deepEqual(loaded.map((i) => i.src), STICKERS.map(([id]) => stickerSrc(id)));
  const { server, io } = createApp();
  await new Promise((done) => server.listen(0, '127.0.0.1', done));
  try {
    for (const [id] of STICKERS) {
      const res = await fetch(`http://127.0.0.1:${server.address().port}/${stickerSrc(id)}`);
      assert.equal(res.headers.get('content-type'), 'image/webp', id);
      const b = Buffer.from(await res.arrayBuffer());
      assert.equal(b.toString('ascii', 0, 4) + b.toString('ascii', 8, 12), 'RIFFWEBP', id);
    }
  } finally { server.closeAllConnections(); await io.close(); }
});

test('ลูกโป่งคำพูดไม่ล้นขอบจอ และไม่มีป้ายให้เกาะก็ขึ้นกลางจอด้านบน', () => {
  const size = { w: 140, h: 40 }; const screen = { w: 360, h: 640 };
  assert.deepEqual(bubbleSpot({ left: 60, top: 100, height: 20 }, size, screen), { left: 56, top: 90 });
  assert.deepEqual(bubbleSpot({ left: 330, top: 630, height: 20 }, size, screen), { left: 214, top: 594 });
  assert.deepEqual(bubbleSpot({ left: 0, top: 0, height: 10 }, size, screen), { left: 6, top: 6 });
  assert.deepEqual(bubbleSpot(null, size, screen), { left: 110, top: 64 });
  assert.deepEqual(bubbleSpot(null, size, screen, 2), { left: 110, top: 172 });
});

test('วิธีติดตั้งตรงกับเครื่อง', () => {
  assert.equal(installWay({ ua: IPHONE }), 'ios');
  assert.equal(installWay({ ua: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) Safari', touches: 5 }), 'ios');
  assert.equal(installWay({ ua: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) Safari' }), 'none');
  assert.equal(installWay({ ua: ANDROID, prompt: true }), 'prompt');
  assert.equal(installWay({ ua: ANDROID }), 'menu');
  assert.equal(installWay({ ua: `${IPHONE} Line/14.1.0` }), 'inapp');
  assert.equal(installWay({ ua: `${ANDROID} [FB_IAB/FB4A;FBAV/480]` }), 'inapp');
  assert.equal(installWay({ ua: IPHONE, standalone: true }), 'done');
  for (const way of ['ios', 'menu', 'inapp']) assert.ok(INSTALL_HELP[way], way);
});

test('คำขอติดตั้งของเบราว์เซอร์ถูกเก็บไว้ใช้ครั้งเดียว และติดตั้งแล้วเลิกชวน', async () => {
  const on = {}; let changes = 0; let asked = 0;
  const win = { navigator: { userAgent: ANDROID, maxTouchPoints: 5 }, matchMedia: () => ({ matches: false }), addEventListener: (k, fn) => { on[k] = fn; } };
  const installer = createInstaller(win, () => { changes += 1; });
  on.beforeinstallprompt({ preventDefault() {}, prompt: async () => { asked += 1; } });
  assert.equal(installer.way(), 'prompt');
  await installer.prompt(); await installer.prompt();
  assert.equal(asked, 1);
  assert.equal(installer.way(), 'menu');
  on.appinstalled();
  assert.equal(installer.way(), 'done');
  assert.equal(changes, 3);
});

test('ไฟล์แอป: manifest ชนิดถูกต้อง ไอคอนมีจริงและขนาดตรง', async () => {
  const { server, io } = createApp();
  await new Promise((done) => server.listen(0, '127.0.0.1', done));
  try {
    const base = `http://127.0.0.1:${server.address().port}`;
    const res = await fetch(`${base}/manifest.webmanifest`);
    assert.match(res.headers.get('content-type'), /application\/manifest\+json/);
    const m = await res.json();
    assert.equal(m.display, 'standalone');
    const size = (p) => { const b = readFileSync(file(p)); return `${b.readUInt32BE(16)}x${b.readUInt32BE(20)}`; }; // หัวไฟล์ PNG
    for (const icon of m.icons) {
      assert.equal(size(icon.src), icon.sizes, icon.src);
      assert.equal((await fetch(`${base}/${icon.src}`)).headers.get('content-type'), 'image/png');
    }
    assert.equal(size('img/apple-touch-icon.png'), '180x180');
    const html = readFileSync(file('index.html'), 'utf8');
    for (const href of ['manifest.webmanifest', 'img/apple-touch-icon.png', 'img/icon-192.png']) {
      assert.ok(html.includes(`href="${href}"`) && existsSync(file(href)), href);
    }
  } finally { server.closeAllConnections(); await io.close(); }
});
