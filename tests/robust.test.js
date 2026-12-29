// ข้อมูลผิดรูปแบบผ่าน socket จริง: เซิร์ฟเวอร์ต้องไม่ล่ม ตอบ ok:false และสถานะเกมไม่เปลี่ยน
import test from 'node:test';
import assert from 'node:assert/strict';
import { io as connect } from 'socket.io-client';
import { createApp } from '../server/app.js';
import * as rm from '../server/room/roomManager.js';
import { buildDeck } from '../server/game/deck.js';

const EVENTS = ['room:create', 'room:join', 'room:rejoin', 'room:start', 'game:action',
  'round:next', 'round:ready', 'room:close', 'room:newMatch', 'room:leave', 'peer:resolve'];
const JUNK = [null, 0, 5, 'x', true, [], [1, 2], {}, { code: { toString: 1 }, token: [], name: 5, type: {}, decision: 1 }];

async function withGame(run) {
  const { server, io, game } = createApp();
  await new Promise((done) => server.listen(0, '127.0.0.1', done));
  const base = `http://127.0.0.1:${server.address().port}`;
  const clients = [];
  const client = async () => {
    const s = connect(base, { transports: ['websocket'], reconnection: false });
    clients.push(s);
    await new Promise((done, fail) => { s.once('connect', done); s.once('connect_error', fail); });
    return s;
  };
  try { await run({ base, client, game }); } finally {
    clients.forEach((c) => c.close());
    await new Promise((done) => io.close(done));
    for (const code of [...game.rooms.keys()]) game.destroyRoom(code);
  }
}
const send = (s, ev, ...args) => s.timeout(2000).emitWithAck(ev, ...args);

async function table({ client, game }) {
  const socks = [await client()];
  const first = await send(socks[0], 'room:create', { name: 'A' });
  const { code } = first;
  const seats = [first];
  for (const name of ['B', 'C', 'D']) {
    socks.push(await client());
    seats.push(await send(socks.at(-1), 'room:join', { code, name }));
  }
  assert.equal((await send(socks[0], 'room:start', {})).ok, true);
  const room = game.rooms.get(code);
  const turn = () => socks[seats.findIndex((s) => s.playerId === room.round.playerIds[room.round.currentSeat])];
  return { socks, room, turn };
}
const snap = (room) => JSON.stringify({ round: room.round, players: room.players, status: room.status });

test('ยิงข้อมูลผิดรูปแบบทุก event: เซิร์ฟเวอร์ยังอยู่และห้องอื่นเล่นต่อได้', () => withGame(async (ctx) => {
  const other = await table(ctx);
  const before = snap(other.room);
  for (const ev of EVENTS) {
    for (const junk of JUNK) {
      const bad = await ctx.client();
      const res = await send(bad, ev, junk);
      assert.equal(typeof res.ok, 'boolean', `${ev} ${JSON.stringify(junk)}`);
      if (ev !== 'room:create') assert.equal(res.ok, false, `${ev} ${JSON.stringify(junk)}`);
      bad.emit(ev, junk);   // ไม่มี callback
      bad.emit(ev);         // ไม่มีอะไรเลย
      bad.emit(ev, junk, junk);
    }
    const none = await ctx.client();
    assert.equal(typeof (await send(none, ev)).ok, 'boolean', `${ev} ส่งแต่ callback`);
  }
  // ชื่อ event ที่ Node ถือเป็นพิเศษ
  const bad = await ctx.client();
  bad.emit('error'); bad.emit('error', 'x'); bad.emit('__proto__', null); bad.emit('constructor', 5);
  await send(bad, 'room:join', {});
  assert.equal((await fetch(`${ctx.base}/health`)).status, 200);
  assert.equal(snap(other.room), before);
  assert.equal((await send(other.turn(), 'game:action', { type: 'DRAW_STOCK', payload: {} })).ok, true);
}));

test('game:action ผิดชนิดจากคนถึงตา: ok:false และรอบไม่เปลี่ยน', () => withGame(async (ctx) => {
  const t = await table(ctx);
  const me = t.turn();
  const check = async (type, payload) => {
    const before = snap(t.room);
    const res = await send(me, 'game:action', { type, payload });
    const label = `${JSON.stringify(type)} ${JSON.stringify(payload)}`;
    assert.equal(res.ok, false, label);
    assert.match(res.error, /[ก-๙]/, label);
    assert.equal(snap(t.room), before, label);
  };
  for (const type of ['constructor', '__proto__', 'toString', 'hasOwnProperty', '', 5, null, {}, ['DRAW_STOCK'], { toString: 1 }]) await check(type, {});
  for (const payload of [5, 'x', [], true]) await check('DRAW_STOCK', payload);
  const pid = t.room.round.playerIds[t.room.round.currentSeat];
  const id = t.room.round.hands[pid][0].id;
  const DRAW_BAD = [null, {}, { targetIndex: 'x', plan: {} }, { targetIndex: 0 }, { targetIndex: 0, plan: null },
    { targetIndex: 0, plan: 5 }, { targetIndex: 0, plan: { meldCardIds: 5 } }, { targetIndex: 0, plan: { meldCardIds: 'ab' } },
    { targetIndex: 99, plan: { meldCardIds: [id] } }, { targetIndex: 0, plan: { meldCardIds: [id, id] } },
    { targetIndex: 0, plan: { layoffMeldId: {} } }];
  for (const payload of DRAW_BAD) await check('PICK_DISCARD', payload);
  await check('PASS', {});
  assert.equal((await send(me, 'game:action', { type: 'DRAW_STOCK', payload: {} })).ok, true);
  for (const payload of [null, {}, 5, { cardIds: 5 }, { cardIds: null }, { cardIds: 'abc' }, { cardIds: [null] }, { cardIds: [id, id, id] }]) await check('MELD', payload);
  for (const type of ['LAYOFF', 'DISCARD', 'KNOCK']) {
    for (const payload of [null, {}, { cardId: 5 }, { cardId: { toString: 1 } }, { faceDownCardId: [] }, { cardId: id, meldId: 5 }]) {
      if (type === 'DISCARD' && payload?.cardId === id) continue;
      await check(type, payload);
    }
  }
}));

test('คำสั่งที่ถูกปฏิเสธกลางทางไม่ทิ้งร่องรอย (สิทธิ์โชว์สเปโตยังอยู่)', () => {
  const room = rm.createRoom({ hostName: 'a' });
  ['b', 'c', 'd'].forEach((name) => rm.joinRoom(room, { name }));
  rm.startGame(room, { deck: buildDeck() });
  const pid = room.round.playerIds[room.round.currentSeat];
  const before = JSON.stringify(room.round);
  assert.throws(() => rm.applyAction(room, pid, 'PICK_DISCARD', { targetIndex: 0, plan: { meldCardIds: [] } }), /ชุด/);
  assert.equal(JSON.stringify(room.round), before);
});

test('ส่งใบในกองที่ขุดซ้ำเพื่อปั๊มไพ่ไม่ได้', () => {
  const room = rm.createRoom({ hostName: 'a' });
  ['b', 'c', 'd'].forEach((name) => rm.joinRoom(room, { name }));
  rm.startGame(room, { deck: buildDeck() });
  const s = room.round;
  const pid = s.playerIds[s.currentSeat];
  const [a, b] = buildDeck().filter((c) => c.rank === '9');
  s.discard = [a, b];
  const before = JSON.stringify(s);
  assert.throws(() => rm.applyAction(room, pid, 'PICK_DISCARD', { targetIndex: 0, plan: { meldCardIds: [b.id, b.id] } }), /ข้อมูลคำสั่ง/);
  assert.equal(JSON.stringify(room.round), before);
});
