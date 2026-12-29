// นาฬิกาต่อตาที่ต่อเข้ากับ socket จริง + เรทเงิน + เก็บกวาดห้องร้าง (fake io + นาฬิกาจำลอง)
import test from 'node:test';
import assert from 'node:assert/strict';
import { createGameServer } from '../server/socket/handlers.js';
import { DEAL_MS, LATE_MS } from '../server/room/roomManager.js';

function makeFakeIo() {
  const inbox = new Map(); // sid -> [view]
  let onConnection;
  return {
    on(ev, fn) { if (ev === 'connection') onConnection = fn; },
    to: (sid) => ({ emit(event, data) { if (event === 'room:update') inbox.set(sid, [...(inbox.get(sid) ?? []), structuredClone(data)]); } }),
    view: (sid) => inbox.get(sid)?.at(-1),
    connect(id) {
      const handlers = new Map();
      onConnection({ id, data: {}, on: (ev, fn) => handlers.set(ev, fn) });
      return {
        id,
        send(ev, payload) { let res; handlers.get(ev)(payload, (v) => { res = v; }); return res; },
        drop: () => handlers.get('disconnect')(),
      };
    },
  };
}

const MIN = 60_000;
const clock = (t) => t.mock.timers.enable({ apis: ['setTimeout', 'Date'] });

// ห้อง 4 คน · คืนตัวช่วยสำหรับคนที่ถึงตา
function setup({ turnSeconds = 30, start = true } = {}) {
  const io = makeFakeIo();
  const game = createGameServer(io, { rng: () => 0 });
  const socks = [io.connect('s0')];
  const made = socks[0].send('room:create', { name: 'A', turnSeconds });
  const { code } = made;
  const seats = [made];
  ['B', 'C', 'D'].forEach((name, i) => {
    socks.push(io.connect(`s${i + 1}`));
    seats.push(socks.at(-1).send('room:join', { code, name }));
  });
  if (start) assert.equal(socks[0].send('room:start', {}).ok, true);
  const room = game.rooms.get(code);
  const turn = () => seats.findIndex((s) => s.playerId === room.round.playerIds[room.round.currentSeat]);
  const view = (i = 0) => io.view(socks[i].id);
  let extra = 0;
  const rejoin = (i) => {
    socks[i] = io.connect(`r${++extra}`);
    assert.equal(socks[i].send('room:rejoin', { code, token: seats[i].token }).ok, true);
  };
  return { io, game, code, room, socks, seats, turn, view, rejoin };
}
const play = (g) => { // คนถึงตาจั่วแล้วทิ้งเอง
  const i = g.turn();
  assert.equal(g.socks[i].send('game:action', { type: 'DRAW_STOCK', payload: {} }).ok, true);
  const cardId = g.view(i).round.yourHand.at(-1).id;
  assert.equal(g.socks[i].send('game:action', { type: 'DISCARD', payload: { cardId } }).ok, true);
};
const allTimers = (game) => ['graceTimers', 'hostTimers', 'turnTimers', 'emptyTimers'].map((k) => game[k].size);

test('room:create รับ turnSeconds แล้วทุกคนได้ turnClock', (t) => {
  clock(t);
  const g = setup({ turnSeconds: 30 });
  for (let i = 0; i < 4; i++) assert.deepEqual(g.view(i).turnClock, { seconds: 30, leftMs: 30_000 + DEAL_MS });
  assert.equal(g.view().settings.turnSeconds, 30);
  assert.equal(g.game.turnTimers.size, 1);
});

test('ค่าเวลานอกตัวเลือก = ไม่จับ ไม่มีตัวจับเวลาเลย', (t) => {
  clock(t);
  for (const turnSeconds of [0, 31, '30', -1, null, {}]) {
    const g = setup({ turnSeconds });
    assert.equal(g.view().settings.turnSeconds, 0);
    assert.equal(g.view().turnClock, null);
    assert.equal(g.game.turnTimers.size, 0);
    const before = g.room.round.turnNo;
    t.mock.timers.tick(20 * MIN);
    assert.equal(g.room.round.turnNo, before);
  }
});

test('ครบเวลา: ระบบเล่นแทนและทุกคนได้ lastAuto · ก่อนครบยังไม่เล่น', (t) => {
  clock(t);
  const g = setup();
  const first = g.seats[g.turn()].playerId;
  t.mock.timers.tick(30_000 + DEAL_MS + LATE_MS - 1);
  assert.equal(g.room.round.turnNo, 1);
  t.mock.timers.tick(1);
  assert.equal(g.room.round.turnNo, 2);
  for (let i = 0; i < 4; i++) {
    assert.equal(g.view(i).lastAuto.by, first);
    assert.equal(g.view(i).lastAuto.seq, 1);
    assert.equal(g.view(i).turnClock.leftMs, 30_000);
  }
});

test('เล่นทันเวลา: ตัวจับเวลาของตาเก่าไม่ยิง ตาใหม่นับเต็มเวลา', (t) => {
  clock(t);
  const g = setup();
  t.mock.timers.tick(30_000);
  play(g);
  t.mock.timers.tick(DEAL_MS + LATE_MS + 5_000); // เลยกำหนดของตาแรกไปแล้ว
  assert.equal(g.room.round.turnNo, 2);
  assert.equal(g.view().lastAuto, null);
  t.mock.timers.tick(30_000);
  assert.equal(g.room.round.turnNo, 3);
  assert.equal(g.game.turnTimers.size, 1);
});

test('หลุด/รีเฟรชกลางตา: นาฬิกาเดินต่อ ไม่ได้เวลาเพิ่ม', (t) => {
  clock(t);
  const g = setup();
  const i = g.turn();
  t.mock.timers.tick(20_000);
  g.socks[i].drop();
  t.mock.timers.tick(5_000);
  g.rejoin(i);
  assert.deepEqual(g.view(i).turnClock, { seconds: 30, leftMs: 30_000 + DEAL_MS - 25_000 });
  t.mock.timers.tick(30_000 + DEAL_MS - 25_000 + LATE_MS);
  assert.equal(g.room.round.turnNo, 2);
});

test('คนที่หลุดอยู่ตอนขึ้นตาได้ 10 วิ · หมดเวลา 2 ตาติดก็เหลือ 10 วิ', (t) => {
  clock(t);
  const g = setup();
  const second = (g.turn() + g.room.round.direction + 4) % 4;
  g.socks[second].drop();
  play(g);
  assert.equal(g.turn(), second);
  assert.equal(g.room.clock.seconds, 10);
  g.rejoin(second);
  const seen = [];
  for (let n = 0; n < 12; n++) {
    if (g.turn() === second) seen.push(g.room.clock.seconds);
    t.mock.timers.tick(g.view().turnClock.leftMs + LATE_MS);
    if (g.room.awaitingNextRound) break;
  }
  assert.equal(seen.at(-1), 10);
});

test('จบรอบ จบแมตช์ เริ่มแมตช์ใหม่ ลบห้อง: ไม่มีตัวจับเวลาตาค้าง', (t) => {
  clock(t);
  const g = setup();
  for (let n = 0; n < 200 && !g.room.awaitingNextRound; n++) t.mock.timers.tick(31_000 + DEAL_MS);
  assert.equal(g.room.awaitingNextRound, true);
  assert.equal(g.game.turnTimers.size, 0);
  assert.equal(g.view().turnClock, null);
  const host = g.socks[0];
  for (const other of g.socks.slice(1)) assert.equal(other.send('round:ready', {}).ok, true);
  assert.equal(host.send('round:next', {}).ok, true);
  assert.equal(g.game.turnTimers.size, 1);
  assert.equal(host.send('room:close', {}).ok, true);
  assert.equal(g.game.turnTimers.size, 0);
  assert.equal(host.send('room:newMatch', {}).ok, true);
  assert.equal(g.game.turnTimers.size, 0);
  assert.equal(host.send('room:start', {}).ok, true);
  assert.equal(g.game.turnTimers.size, 1);
  g.game.destroyRoom(g.code);
  assert.deepEqual(allTimers(g.game), [0, 0, 0, 0]);
});

test('เล่นแทนพลาด: log ครั้งเดียว ไม่ล้ม ไม่วนตั้งใหม่', (t) => {
  clock(t);
  const log = t.mock.method(console, 'error', () => {});
  const g = setup();
  const pid = g.room.round.playerIds[g.room.round.currentSeat];
  g.room.round.hands[pid] = []; // สถานะพังโดยจงใจ
  g.room.round.phase = 'ACTION';
  t.mock.timers.tick(10 * MIN);
  assert.equal(log.mock.callCount(), 1);
  assert.equal(g.game.turnTimers.size, 0);
});

test('เรทเงิน: รับจำนวนเต็ม 1–9999 และไม่ส่งมาใช้ค่าเริ่มต้น', () => {
  const io = makeFakeIo();
  const game = createGameServer(io, { rng: () => 0 });
  for (const [moneyRate, want] of [[1, 1], [9999, 9999], [undefined, 1]]) {
    const s = io.connect(`ok${want}${moneyRate}`);
    const res = s.send('room:create', { name: 'A', moneyRate });
    assert.equal(res.ok, true);
    assert.equal(game.rooms.get(res.code).config.moneyRate, want);
  }
  const rooms = game.rooms.size;
  for (const [i, moneyRate] of [0, -5, 1.5, 10_000, Infinity, -Infinity, NaN, 1e21, null, '5', '', true, [5], {}].entries()) {
    const res = io.connect(`bad${i}`).send('room:create', { name: 'A', moneyRate });
    assert.deepEqual(res, { ok: false, error: 'เรทเงินต้องเป็นจำนวนเต็ม 1 ถึง 9999 บาท' }, String(moneyRate));
  }
  assert.equal(game.rooms.size, rooms);
});

test('ทุกคนกดออก: ลบห้องทันที ไม่เหลือ conns หรือตัวจับเวลา', (t) => {
  clock(t);
  const g = setup({ start: false });
  g.socks.forEach((s) => assert.equal(s.send('room:leave', {}).ok, true));
  assert.equal(g.game.rooms.size, 0);
  assert.equal(g.game.conns.size, 0);
  assert.deepEqual(allTimers(g.game), [0, 0, 0, 0]);
});

test('ห้องรอที่หลุดหมดจนถูกเอาออกครบ: ลบห้อง', (t) => {
  clock(t);
  const g = setup({ start: false });
  g.socks.forEach((s) => s.drop());
  t.mock.timers.tick(MIN);
  assert.equal(g.game.rooms.size, 0);
  assert.equal(g.game.conns.size, 0);
  assert.deepEqual(allTimers(g.game), [0, 0, 0, 0]);
});

for (const [label, finish] of [['กลางแมตช์', false], ['หน้าคิดเงิน', true]]) {
  test(`${label}หลุดครบ 4 คน: ครบ 30 นาทีลบห้องพร้อมตัวจับเวลา`, (t) => {
    clock(t);
    const g = setup();
    if (finish) g.socks[0].send('room:close', {});
    g.socks.forEach((s) => s.drop());
    t.mock.timers.tick(30 * MIN - 1);
    assert.equal(g.game.rooms.size, 1);
    t.mock.timers.tick(1);
    assert.equal(g.game.rooms.size, 0);
    assert.equal(g.game.conns.size, 0);
    assert.deepEqual(allTimers(g.game), [0, 0, 0, 0]);
  });
}

test('มีคนกลับมาก่อน 30 นาที: ยกเลิกการลบ ยังเห็นยอด และหลุดใหม่นับใหม่', (t) => {
  clock(t);
  const g = setup();
  g.socks[0].send('room:close', {});
  g.socks.forEach((s) => s.drop());
  t.mock.timers.tick(29 * MIN);
  g.rejoin(2);
  assert.equal(g.view(2).finalSummary.length, 4);
  t.mock.timers.tick(5 * 60 * MIN); // ยังมีคนออนไลน์ ห้ามลบ
  assert.equal(g.game.rooms.size, 1);
  g.socks[2].drop();
  t.mock.timers.tick(30 * MIN - 1);
  assert.equal(g.game.rooms.size, 1);
  t.mock.timers.tick(1);
  assert.equal(g.game.rooms.size, 0);
});

test('socket เดียวเปิดห้องซ้ำ: ห้องเก่าไม่ค้างเป็นออนไลน์', (t) => {
  clock(t);
  const io = makeFakeIo();
  const game = createGameServer(io, { rng: () => 0 });
  const s = io.connect('one');
  const a = s.send('room:create', { name: 'A' });
  const b = s.send('room:create', { name: 'A' });
  assert.equal(game.rooms.get(a.code).players[0].connected, false);
  t.mock.timers.tick(MIN);
  assert.deepEqual([...game.rooms.keys()], [b.code]);
});
