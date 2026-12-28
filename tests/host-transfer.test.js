// โอนสิทธิ์เจ้าของห้องเมื่อหลุดครบ 120 วินาที (นาฬิกาจำลอง + fake io)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createGameServer } from '../server/socket/handlers.js';
import { goneState, hostNotice } from '../client/js/peers.js';

function setup(t, { start = true } = {}) {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  let onConnection = null; let seq = 0;
  const inbox = new Map();
  const io = {
    on(ev, fn) { if (ev === 'connection') onConnection = fn; },
    to: (sid) => ({ emit(event, data) { if (event === 'room:update') inbox.set(sid, structuredClone(data)); } }),
  };
  const server = createGameServer(io, { rng: () => 0 });
  const connect = () => {
    const handlers = new Map();
    const socket = {
      id: `s${++seq}`, data: {},
      on: (ev, fn) => handlers.set(ev, fn),
      call(ev, payload) { let res; handlers.get(ev)(payload, (v) => { res = v; }); return res; },
      drop() { handlers.get('disconnect')(); },
      view: () => inbox.get(socket.id),
    };
    onConnection(socket);
    return socket;
  };
  const sockets = [connect()];
  const first = sockets[0].call('room:create', { name: 'นนท์' });
  const { code } = first;
  const tokens = [first.token];
  for (const name of ['โต้ง', 'ปอ', 'มิ้นท์']) {
    const s = connect(); tokens.push(s.call('room:join', { code, name }).token); sockets.push(s);
  }
  if (start) sockets[0].call('room:start', {});
  const room = server.rooms.get(code);
  const tick = (seconds) => t.mock.timers.tick(seconds * 1000);
  const rejoin = (i) => { const s = connect(); assert.equal(s.call('room:rejoin', { code, token: tokens[i] }).ok, true); sockets[i] = s; return s; };
  return { room, sockets, tick, rejoin };
}

test('119 วินาทียังไม่โอน, ครบ 120 โอนให้ที่นั่งถัดไป โดยไพ่ แต้ม ตาเล่น ไม่เปลี่ยน', (t) => {
  const { room, sockets, tick } = setup(t);
  const before = structuredClone({ round: room.round, scores: room.players.map((p) => p.totalScore) });
  sockets[0].drop();
  tick(119);
  assert.equal(room.hostId, 'p1');
  tick(1);
  assert.equal(room.hostId, 'p2');
  assert.equal(sockets[2].view().hostId, 'p2', 'ทุกคนได้ view ใหม่');
  assert.deepEqual({ round: room.round, scores: room.players.map((p) => p.totalScore) }, before);
});

test('popup ยังขึ้นที่ 60 วินาที และเจ้าของใหม่เห็นเจ้าของเดิมว่าหลุดเกินเวลาทันที', (t) => {
  const { sockets, tick } = setup(t);
  sockets[0].drop();
  tick(59);
  assert.equal(sockets[1].view().players[0].overdue, false);
  tick(1);
  assert.equal(sockets[1].view().players[0].overdue, true);
  tick(60);
  const view = sockets[1].view();
  assert.deepEqual(goneState(view, new Set()).names, ['นนท์']);
  assert.equal(goneState(view, new Set()).fresh, true);
});

test('กลับมาก่อนครบ: ยกเลิกตัวจับเวลา หลุดใหม่เริ่มนับใหม่', (t) => {
  const { room, sockets, tick, rejoin } = setup(t);
  sockets[0].drop(); tick(119);
  const back = rejoin(0); tick(5);
  assert.equal(room.hostId, 'p1');
  back.drop(); tick(119);
  assert.equal(room.hostId, 'p1');
  tick(1);
  assert.equal(room.hostId, 'p2');
});

test('ข้ามคนที่หลุดอยู่ และวนรอบที่นั่ง', (t) => {
  const { room, sockets, tick } = setup(t);
  sockets[1].drop(); sockets[2].drop(); sockets[0].drop(); tick(120);
  assert.equal(room.hostId, 'p4');
  sockets[3].drop(); tick(120); // ไม่มีใครออนไลน์แล้ว
  assert.equal(room.hostId, 'p4');
});

test('เจ้าของใหม่หลุดต่อ โอนอีกทอด (วนกลับไปคนต้นโต๊ะได้)', (t) => {
  const { room, sockets, tick, rejoin } = setup(t);
  sockets[0].drop(); tick(120);
  rejoin(0);
  sockets[1].drop(); tick(120);
  assert.equal(room.hostId, 'p3');
  sockets[2].drop(); tick(120);
  assert.equal(room.hostId, 'p4');
  sockets[3].drop(); tick(120);
  assert.equal(room.hostId, 'p1');
});

test('หลุดทั้งห้อง: คนแรกที่กลับมาได้สิทธิ์ คนถัดมาไม่ได้', (t) => {
  const { room, sockets, tick, rejoin } = setup(t);
  for (const s of sockets) s.drop();
  tick(120);
  assert.equal(room.hostId, 'p1');
  const third = rejoin(2);
  assert.equal(room.hostId, 'p3');
  assert.equal(third.view().hostId, 'p3');
  rejoin(0);
  assert.equal(room.hostId, 'p3');
});

test('เจ้าของเดิมกลับมาหลังโอน: เล่นต่อได้แต่สั่งแบบเจ้าของไม่ได้', (t) => {
  const { room, sockets, tick, rejoin } = setup(t);
  sockets[0].drop(); tick(120);
  const old = rejoin(0);
  assert.equal(room.hostId, 'p2');
  assert.match(old.call('room:close', {}).error, /host/);
  assert.match(old.call('round:next', {}).error, /host/);
  assert.match(old.call('peer:resolve', { decision: 'end' }).error, /host/);
  assert.equal(room.status, 'PLAYING');
  assert.equal(old.call('game:action', { type: 'DRAW_STOCK' }).ok, true);
});

test('เจ้าของใหม่เริ่มรอบถัดไปและจบแมตช์ได้', (t) => {
  const { room, sockets, tick } = setup(t);
  sockets[0].drop(); tick(120);
  room.awaitingNextRound = true;
  assert.equal(sockets[1].call('round:next', {}).ok, true);
  assert.equal(sockets[1].call('peer:resolve', { decision: 'end' }).ok, true);
  assert.equal(room.status, 'FINISHED');
});

test('โอนได้ระหว่างรอเริ่มรอบใหม่', (t) => {
  const { room, sockets, tick } = setup(t);
  room.awaitingNextRound = true;
  sockets[0].drop(); tick(120);
  assert.equal(room.hostId, 'p2');
});

test('ห้องรอ: ยังเอาคนหลุดออกที่ 60 วินาทีแบบเดิม ไม่มีตัวจับเวลา 120', (t) => {
  const { room, sockets, tick } = setup(t, { start: false });
  sockets[0].drop(); tick(60);
  assert.equal(room.players.length, 3);
  assert.equal(room.hostId, 'p2');
  tick(60);
  assert.equal(room.hostId, 'p2');
});

test('แผ่นเพื่อนหลุด: บอกทุกชื่อ กดรอต่อแล้วไม่เด้งซ้ำจนมีคนหลุดเพิ่ม กลับครบจึงปิด', (t) => {
  const { sockets, tick, rejoin } = setup(t);
  const host = sockets[0];
  sockets[1].drop(); tick(60);
  let state = goneState(host.view(), new Set());
  assert.deepEqual(state.names, ['โต้ง']);
  assert.equal(state.fresh, true);
  let asked = state.ids;
  assert.equal(goneState(host.view(), asked).fresh, false);

  sockets[2].drop(); tick(60);
  state = goneState(host.view(), asked);
  assert.deepEqual(state.names, ['โต้ง', 'ปอ']);
  assert.equal(state.fresh, true);
  asked = state.ids;

  rejoin(1);
  state = goneState(host.view(), asked);
  assert.deepEqual(state.names, ['ปอ']);
  assert.equal(state.fresh, false);
  asked = state.ids;

  rejoin(2);
  assert.deepEqual(goneState(host.view(), asked).names, []);
  assert.deepEqual(goneState(sockets[3].view(), new Set()).names, [], 'คนที่ไม่ใช่เจ้าของไม่เห็น');
});

test('ข้อความโอนสิทธิ์: เจ้าของใหม่กับคนอื่นเห็นต่างกัน และไม่บอกตอนห้องรอ', (t) => {
  const { sockets, tick, rejoin } = setup(t);
  const marks = sockets.map((s) => hostNotice('', s.view()).mark);
  sockets[0].drop(); tick(120);
  assert.equal(hostNotice(marks[1], sockets[1].view()).text, 'คุณเป็นเจ้าของห้องแทนแล้ว');
  assert.equal(hostNotice(marks[2], sockets[2].view()).text, 'โต้ง เป็นเจ้าของห้องแทนแล้ว');
  assert.equal(hostNotice(marks[0], rejoin(0).view()).text, 'โต้ง เป็นเจ้าของห้องแทนแล้ว');
  const again = hostNotice(marks[2], sockets[2].view()).mark;
  assert.equal(hostNotice(again, sockets[2].view()).text, '', 'ไม่บอกซ้ำ');
  assert.equal(hostNotice(marks[2], { ...sockets[2].view(), status: 'WAITING' }).text, '');
});

// ---------- หลุดหลังจบแมตช์ (HANDOFF ข้อ 9) ----------
const end = (sockets) => assert.equal(sockets[0].call('room:close', {}).ok, true);

test('หลุดตอนจบแมตช์: ขึ้นว่าหลุด ไม่ถูกเอาออก และกลับมายังเห็นสรุปยอด', (t) => {
  const { room, sockets, tick, rejoin } = setup(t);
  end(sockets);
  const summary = structuredClone(room.finalSummary);
  sockets[1].drop();
  assert.equal(sockets[0].view().players[1].connected, false);
  tick(600);
  assert.equal(room.players.length, 4);
  const back = rejoin(1).view();
  assert.equal(back.status, 'FINISHED');
  assert.deepEqual(back.finalSummary, summary);
});

test('แมตช์ใหม่: คนที่หลุดทั้งก่อนและหลังจบแมตช์ขึ้นว่าหลุด เริ่มไม่ได้ และนับ 60 วินาทีใหม่', (t) => {
  const { room, sockets, tick } = setup(t);
  sockets[1].drop(); tick(50);   // หลุดตั้งแต่กลางแมตช์
  end(sockets);
  sockets[2].drop(); tick(5);    // หลุดหลังจบแมตช์
  assert.equal(sockets[0].call('room:newMatch', {}).ok, true);
  assert.deepEqual(sockets[0].view().players.map((p) => p.connected), [true, false, false, true]);
  assert.match(sockets[0].call('room:start', {}).error, /หลุด/);
  tick(59);
  assert.equal(room.players.length, 4, 'นับใหม่จากตอนกดแมตช์ใหม่');
  tick(1);
  assert.deepEqual(room.players.map((p) => p.id), ['p1', 'p4']);
});

test('แมตช์ใหม่: กลับมาก่อนครบได้ที่เดิม แล้วเริ่มเกมได้', (t) => {
  const { room, sockets, tick, rejoin } = setup(t);
  end(sockets);
  sockets[2].drop();
  sockets[0].call('room:newMatch', {});
  tick(59);
  assert.equal(rejoin(2).view().you, 'p3');
  tick(600);
  assert.deepEqual(room.players.map((p) => p.id), ['p1', 'p2', 'p3', 'p4']);
  assert.equal(sockets[0].call('room:start', {}).ok, true);
});

test('เจ้าของห้องหลุดหน้าคิดเงิน: 119 ยังไม่โอน, 120 โอน แล้วคนใหม่เริ่มแมตช์ใหม่ได้', (t) => {
  const { room, sockets, tick } = setup(t);
  end(sockets);
  const marks = sockets.map((s) => hostNotice('', s.view()).mark);
  sockets[0].drop(); tick(119);
  assert.equal(room.hostId, 'p1');
  tick(1);
  assert.equal(room.hostId, 'p2');
  assert.equal(hostNotice(marks[1], sockets[1].view()).text, 'คุณเป็นเจ้าของห้องแทนแล้ว');
  assert.equal(sockets[1].call('room:newMatch', {}).ok, true);
  tick(60);
  assert.deepEqual(room.players.map((p) => p.id), ['p2', 'p3', 'p4']);
});

test('หน้าคิดเงินหลุดกันหมด: คนแรกที่กลับมาเป็นเจ้าของห้อง', (t) => {
  const { room, sockets, tick, rejoin } = setup(t);
  end(sockets);
  for (const s of [...sockets]) s.drop();
  tick(120);
  rejoin(2);
  assert.equal(room.hostId, 'p3');
});

test('เจ้าของกดออกหน้าคิดเงิน: สิทธิ์ไปคนที่ออนไลน์ ไม่ใช่คนที่หลุดอยู่', (t) => {
  const { room, sockets } = setup(t);
  end(sockets);
  sockets[1].drop();
  sockets[0].call('room:leave', {});
  assert.equal(room.hostId, 'p3');
});

test('เจ้าของกดออกตอนคนอื่นหลุดหมด: คนแรกที่กลับมาได้สิทธิ์', (t) => {
  const { room, sockets, rejoin } = setup(t);
  end(sockets);
  for (const s of sockets.slice(1)) s.drop();
  sockets[0].call('room:leave', {});
  rejoin(3);
  assert.equal(room.hostId, 'p4');
});
