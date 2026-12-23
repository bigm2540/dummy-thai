// ฝั่งหน้าเว็บ: ตัวต่อ socket (session/เน็ตหลุด) และการ escape ชื่อ
import test from 'node:test';
import assert from 'node:assert/strict';
import { createNet, SESSION_KEY, OFFLINE_ERROR } from '../client/js/socket.js';
import { esc } from '../client/js/esc.js';

const memory = () => {
  const m = new Map();
  return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, v), removeItem: (k) => m.delete(k) };
};
function fakeSocket({ connected = true, reply = { ok: true }, fail = false } = {}) {
  const sent = [];
  return {
    connected, sent,
    on() {},
    timeout() { return { emit: (event, payload, cb) => { sent.push({ event, payload }); cb(fail ? new Error('timeout') : null, fail ? undefined : reply); } }; },
  };
}

test('emit: ส่งและได้คำตอบของเซิร์ฟเวอร์', async () => {
  const socket = fakeSocket({ reply: { ok: true, code: 'ABCD' } });
  assert.deepEqual(await createNet(socket, memory()).emit('room:create', { name: 'ก' }), { ok: true, code: 'ABCD' });
  assert.deepEqual(socket.sent, [{ event: 'room:create', payload: { name: 'ก' } }]);
});

test('emit: เน็ตหลุดไม่ฝากคำสั่งค้างคิว และไม่ตอบถือว่า offline', async () => {
  const down = fakeSocket({ connected: false });
  assert.deepEqual(await createNet(down, memory()).emit('game:action', {}), { ok: false, error: OFFLINE_ERROR, offline: true });
  assert.equal(down.sent.length, 0);
  const slow = await createNet(fakeSocket({ fail: true }), memory()).emit('room:rejoin', {});
  assert.equal(slow.ok, false);
  assert.equal(slow.offline, true);
});

test('session: เก็บ/อ่าน/ล้าง ใต้ dummy.session', () => {
  const storage = memory();
  const { session } = createNet(fakeSocket(), storage);
  assert.equal(session.load(), null);
  session.save('ABCD', 't1');
  assert.deepEqual(JSON.parse(storage.getItem(SESSION_KEY)), { code: 'ABCD', token: 't1' });
  assert.deepEqual(createNet(fakeSocket(), storage).session.load(), { code: 'ABCD', token: 't1' }); // หลังรีเฟรช
  session.clear();
  assert.equal(session.load(), null);
  assert.equal(storage.getItem(SESSION_KEY), null);
});

test('session: แท็บเดิมยังจำห้องตัวเอง แม้ storage ใช้ไม่ได้หรือถูกเขียนทับ', () => {
  const broken = { getItem() { throw new Error('no'); }, setItem() { throw new Error('no'); }, removeItem() { throw new Error('no'); } };
  const a = createNet(fakeSocket(), broken).session;
  a.save('ABCD', 't1');
  assert.deepEqual(a.load(), { code: 'ABCD', token: 't1' });
  a.clear();
  assert.equal(a.load(), null);
  const storage = memory();
  const b = createNet(fakeSocket(), storage).session;
  b.save('ABCD', 't1');
  storage.setItem(SESSION_KEY, JSON.stringify({ code: 'ZZZZ', token: 't2' }));
  assert.equal(b.load().code, 'ABCD');
});

test('esc: ชื่อที่เป็นโค้ดกลายเป็นข้อความธรรมดา', () => {
  assert.equal(esc('<img src=x>'), '&#60;img src=x&#62;');
  assert.equal(esc(`"'&`), '&#34;&#39;&#38;');
  assert.equal(esc('นนท์'), 'นนท์');
});
