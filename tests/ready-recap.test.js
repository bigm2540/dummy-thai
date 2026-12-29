// เฉลยท้ายรอบ (ไพ่ใบที่ทำให้โง่/ปี้) + ปุ่ม "พร้อม" ก่อนแจกรอบใหม่
import test from 'node:test';
import assert from 'node:assert/strict';
import * as rm from '../server/room/roomManager.js';
import { createGameServer } from '../server/socket/handlers.js';
import { recapItems } from '../client/js/summary.js';

const c = (id) => ({ id, suit: id[0], rank: id.slice(1) });
const nameOf = (id) => ({ p1: 'คุณ', p2: 'โต้ง', p3: 'ปอ', p4: 'มิ้นท์' })[id];

function fullRoom() {
  const room = rm.createRoom({ hostName: 'A' });
  ['B', 'C', 'D'].forEach((name) => rm.joinRoom(room, { name }));
  rm.startGame(room, { rng: () => 0 });
  return room;
}
// p1 ทิ้ง 8♥ แล้ว p2 (มี 6♥ 7♥ K♠) เล่นต่อ
function afterDiscard(pile = []) {
  const room = fullRoom();
  const r = room.round;
  r.headId = 'X0';
  r.discard = pile.map(c);
  r.hands.p1 = [c('H8'), c('D2')];
  r.hands.p2 = [c('H6'), c('H7'), c('SK')];
  r.hands.p3 = [c('D3')];
  r.hands.p4 = [c('D4')];
  r.currentSeat = 0; r.phase = 'ACTION';
  r.playerStates.p1.hasMelded = true;
  rm.applyAction(room, 'p1', 'DISCARD', { cardId: 'H8' });
  return room;
}
const ids = (cards) => cards.map((x) => x.id).sort();

test('เฉลยโง่: ใบที่ทิ้ง ชุดที่เก็บไปเกิด และใบปิด', () => {
  const room = afterDiscard();
  rm.applyAction(room, 'p2', 'PICK_DISCARD', { targetIndex: 0, plan: { meldCardIds: ['H6', 'H7'] } });
  rm.applyAction(room, 'p2', 'KNOCK', { faceDownCardId: 'SK' });
  const [fool, ...rest] = room.lastSummary.recap;
  assert.equal(rest.length, 0);
  assert.equal(fool.type, 'KNOCK_NGOH');
  assert.deepEqual([fool.from, fool.picker, fool.card.id, fool.closeCard.id], ['p1', 'p2', 'H8', 'SK']);
  assert.deepEqual(ids(fool.meld), ['H6', 'H7', 'H8']);

  const [item] = recapItems(room.lastSummary, nameOf);
  assert.equal(item.title, 'คุณโง่');
  assert.deepEqual(item.steps.map((q) => q.text), ['คุณทิ้ง', 'โต้งเก็บไปเกิด', 'โต้งปิดด้วย']);
  assert.deepEqual(ids(item.steps[2].cards), ['SK']);
});

test('เฉลยปี้: บอกใครทิ้ง ใครเก็บ และได้อะไร', () => {
  const room = afterDiscard();
  room.round.headId = 'H8';
  room.round.hands.p2 = [c('D8'), c('S8'), c('SK'), c('C3')];
  // หัว: ใช้ไพ่ในมือ 2 ใบ ไม่นับปี้ ส่วนชุดที่ใช้ใบเดียวจากมือกับใบในกองนับ
  room.round.discard = [c('C8'), c('H8')];
  room.round.discardInfo.C8 = { by: 'p4', turnNo: 0 };
  rm.applyAction(room, 'p2', 'PICK_DISCARD', { targetIndex: 0, plan: { meldCardIds: ['H8', 'D8'] } });
  rm.applyAction(room, 'p2', 'DISCARD', { cardId: 'C3' });
  const pee = room.round.events.filter((e) => e.type === 'PEE');
  assert.ok(pee.length >= 1);
  assert.equal(pee[0].recap.picker, 'p2');
  assert.ok(pee[0].recap.meld.some((x) => x.id === pee[0].recap.card.id));

  const items = recapItems({ recap: pee.map((e) => ({ type: e.type, ...e.recap })) }, nameOf);
  assert.match(items[0].title, /โดนปี้ \(หัว\)/);
  assert.equal(items[0].steps.length, 2);
  assert.equal(items[0].fool, false);
});

test('น็อคธรรมดาไม่มีเฉลย และเซิร์ฟเวอร์รุ่นก่อน (ไม่ส่ง recap) ไม่พัง', () => {
  const room = afterDiscard(['H5']);
  rm.applyAction(room, 'p2', 'PICK_DISCARD', { targetIndex: 0, plan: { meldCardIds: ['H6', 'H7'] } }); // ขุดลึก ไม่โง่
  rm.applyAction(room, 'p2', 'DISCARD', { cardId: 'SK' });
  assert.ok(!room.round.events.some((e) => e.type === 'KNOCK_NGOH'));
  assert.deepEqual(recapItems({}, nameOf), []);
});

function ended() {
  const room = afterDiscard();
  rm.applyAction(room, 'p2', 'PICK_DISCARD', { targetIndex: 0, plan: { meldCardIds: ['H6', 'H7'] } });
  rm.applyAction(room, 'p2', 'KNOCK', { faceDownCardId: 'SK' });
  return room;
}

test('พร้อม: รอเฉพาะเพื่อนที่เป็นคนจริงและออนไลน์ เจ้าของห้องไม่ต้องกด', () => {
  const room = ended();
  assert.deepEqual(rm.waitingReady(room), ['p2', 'p3', 'p4']);
  room.players[2].bot = 'mid';
  rm.markDisconnected(room, 'p4');
  assert.deepEqual(rm.waitingReady(room), ['p2']);
  rm.markReady(room, 'p2');
  rm.markReady(room, 'p2'); // กดซ้ำไม่นับเพิ่ม
  assert.deepEqual(room.ready, ['p2']);
  assert.deepEqual(rm.waitingReady(room), []);
  rm.requireReady(room);
});

test('พร้อม: ยังไม่ครบแจกไม่ได้ แต่ครบเวลารอแล้วแจกได้ และรอบใหม่ล้างรายชื่อ', () => {
  const room = ended();
  const soon = room.readyUntil - 1;
  assert.throws(() => rm.requireReady(room, soon), /B, C, D กดพร้อมก่อน/);
  rm.requireReady(room, room.readyUntil);
  assert.equal(rm.getRoomView(room, 'p1', soon).readyLeftMs, 1);
  rm.markReady(room, 'p3');
  rm.startNextRound(room);
  assert.deepEqual([room.ready, room.readyUntil], [[], null]);
  assert.deepEqual(rm.getRoomView(room, 'p1').readyWait, []);
  assert.throws(() => rm.markReady(room, 'p2'), /ยังไม่จบรอบ/);
});

test('round:ready ผ่าน socket: เจ้าของห้องแจกได้เมื่อเพื่อนกดครบ', () => {
  const views = new Map(); let onConnection;
  const server = createGameServer({
    on: (_ev, fn) => { onConnection = fn; },
    to: (sid) => ({ emit: (ev, data) => { if (ev === 'room:update') views.set(sid, structuredClone(data)); } }),
  }, { rng: () => 0 });
  const socks = [0, 1, 2, 3].map((i) => {
    const handlers = new Map();
    onConnection({ id: `s${i}`, data: {}, on: (ev, fn) => handlers.set(ev, fn) });
    return (ev, payload = {}) => { let res; handlers.get(ev)(payload, (v) => { res = v; }); return res; };
  });
  const { code } = socks[0]('room:create', { name: 'A' });
  ['B', 'C', 'D'].forEach((name, i) => socks[i + 1]('room:join', { code, name }));
  socks[0]('room:start');
  const room = server.rooms.get(code);
  assert.match(socks[1]('round:ready').error, /ยังไม่จบรอบ/);
  room.awaitingNextRound = true; room.readyUntil = Date.now() + 60_000;
  assert.match(socks[0]('round:next').error, /กดพร้อมก่อน/);
  for (const send of socks.slice(1)) assert.equal(send('round:ready').ok, true);
  assert.deepEqual(views.get('s0').readyWait, []);
  assert.deepEqual(views.get('s0').ready, ['p2', 'p3', 'p4']);
  assert.equal(socks[0]('round:next').ok, true);
});
