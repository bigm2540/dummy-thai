// บอทที่ต่อเข้ากับ socket (fake io + นาฬิกาจำลอง): สร้างห้อง เติม/ปรับบอท ตัวจับเวลาบอท ห้องร้าง
import test from 'node:test';
import assert from 'node:assert/strict';
import { createGameServer, BOT_MIN_MS, BOT_MAX_MS } from '../server/socket/handlers.js';
import { DEAL_MS, DEFAULT_SETTINGS, botToPlay } from '../server/room/roomManager.js';

function makeFakeIo() {
  const inbox = new Map();
  let onConnection;
  return {
    on(ev, fn) { if (ev === 'connection') onConnection = fn; },
    to: (sid) => ({ emit(event, data) { if (event === 'room:update') inbox.set(sid, [...(inbox.get(sid) ?? []), structuredClone(data)]); } }),
    view: (sid) => inbox.get(sid)?.at(-1),
    connect(id) {
      const handlers = new Map();
      onConnection({ id, data: {}, on: (ev, fn) => handlers.set(ev, fn) });
      return {
        send(ev, payload = {}) { let res; handlers.get(ev)(payload, (v) => { res = v; }); return res; },
        drop: () => handlers.get('disconnect')(),
      };
    },
  };
}
// ล็อกการสุ่มในเทส ไพ่ที่แจกจะเหมือนเดิมทุกครั้ง (นาน ๆ ทีบอทน็อคจบรอบตั้งแต่ตาแรก ทำให้เทสแกว่ง)
function seeded(seed) { return () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 2 ** 32; }
function clock(t) {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'] });
  t.mock.method(Math, 'random', seeded(1));
}
const STEP = BOT_MAX_MS;

function solo(extra = {}, rng = () => 0) {
  const io = makeFakeIo();
  const game = createGameServer(io, { rng }); // ค่าเริ่มต้น = คนได้เริ่มก่อน
  const me = io.connect('s0');
  const made = me.send('room:create', { name: 'A', bots: ['easy', 'mid', 'hard'], ...extra });
  assert.equal(made.ok, true);
  return { io, game, me, made, room: game.rooms.get(made.code), view: () => io.view('s0') };
}
function myTurn(g) { // จั่วแล้วทิ้งใบแรกที่ทิ้งได้
  assert.equal(g.me.send('game:action', { type: 'DRAW_STOCK', payload: {} }).ok, true);
  const cardId = g.view().round.yourHand.at(-1).id;
  assert.equal(g.me.send('game:action', { type: 'DISCARD', payload: { cardId } }).ok, true);
}
function runBots(t, g, max = 200) {
  for (let i = 0; i < max && botToPlay(g.room); i++) t.mock.timers.tick(STEP + DEAL_MS);
}

test('คน 1 + บอท 3: เปิดห้องแล้วแจกเลย ไม่คิดเงิน คนเริ่มก่อน', (t) => {
  clock(t);
  const g = solo();
  assert.equal(g.view().status, 'PLAYING');
  assert.equal(g.view().pointsOnly, true);
  assert.deepEqual(g.view().players.map((p) => p.bot), [null, 'easy', 'mid', 'hard']);
  assert.equal(g.game.botTimers.size, 0);
  myTurn(g);
  assert.equal(g.game.botTimers.size, 1);
  const turnNo = g.room.round.turnNo;
  t.mock.timers.tick(BOT_MIN_MS - 1);
  assert.equal(g.room.round.phase, 'DRAW', 'บอทต้องไม่เดินเร็วกว่าเวลาคิดขั้นต่ำ');
  runBots(t, g);
  assert.ok(g.room.round.turnNo > turnNo);
  assert.equal(botToPlay(g.room), null);
});

test('สุ่มได้บอทเริ่มก่อน: บอทรอแจกไพ่จบแล้วเดินเอง จนถึงตาคน', (t) => {
  clock(t);
  const g = solo({ turnSeconds: 30 }, () => 0.5);
  assert.equal(g.view().round.currentSeat, 2);
  assert.equal(g.game.botTimers.size, 1);
  assert.equal(g.game.turnTimers.size, 0, 'ตาบอทไม่ตั้งนาฬิกาเล่นแทน');
  t.mock.timers.tick(DEAL_MS + BOT_MIN_MS - 1);
  assert.equal(g.room.round.phase, 'DRAW', 'ต้องรอแจกไพ่จบก่อน');
  runBots(t, g);
  assert.equal(g.room.round.currentSeat, 0);
  assert.equal(g.game.turnTimers.size, 1);
});

test('bots ผิดรูปแบบ → ปฏิเสธ และไม่มีห้องค้าง', () => {
  const io = makeFakeIo(); const game = createGameServer(io); const me = io.connect('s0');
  for (const bots of [null, 'easy', {}, ['god'], ['easy', null], ['easy', 'easy', 'easy', 'easy']]) {
    const res = me.send('room:create', { name: 'A', bots });
    assert.equal(res.ok, false, JSON.stringify(bots));
  }
  assert.equal(game.rooms.size, 0);
  assert.equal(me.send('room:create', { name: 'A', bots: [] }).ok, true);
  assert.equal([...game.rooms.values()][0].status, 'WAITING');
});

test('คน 2 + บอท 2: host เติม/เอาออก/ปรับระดับได้ คนอื่นทำไม่ได้', (t) => {
  clock(t);
  const io = makeFakeIo(); const game = createGameServer(io);
  const host = io.connect('s0'); const pal = io.connect('s1');
  const { code } = host.send('room:create', { name: 'A', moneyRate: 10 });
  pal.send('room:join', { code, name: 'B' });
  const room = game.rooms.get(code);
  for (const [ev, p] of [['bot:add', { level: 'easy' }], ['bot:remove', { id: 'p3' }], ['bot:level', { id: 'p3', level: 'hard' }]]) {
    assert.match(pal.send(ev, p).error, /host/);
  }
  assert.equal(host.send('bot:add', { level: 'god' }).ok, false);
  assert.equal(host.send('bot:add', { level: 'easy' }).ok, true);
  assert.equal(host.send('bot:add', {}).ok, true);
  assert.equal(host.send('bot:add', { level: 'easy' }).ok, false);
  const gone = room.players[3].id;
  assert.equal(host.send('bot:remove', { id: gone }).ok, true);
  assert.equal(host.send('bot:remove', { id: room.players[1].id }).ok, false, 'เอาคนออกด้วย bot:remove ไม่ได้');
  assert.equal(host.send('bot:add', { level: 'hard' }).ok, true);
  assert.equal(host.send('room:start').ok, true);
  assert.equal(io.view('s1').pointsOnly, true);
  assert.equal(host.send('bot:add', { level: 'easy' }).ok, false);
  assert.equal(host.send('bot:remove', { id: room.players[2].id }).ok, false);
  assert.equal(host.send('bot:level', { id: room.players[2].id, level: 'hard' }).ok, true);
  assert.equal(io.view('s1').players[2].bot, 'hard');
});

test('เพื่อนเข้าห้องรอที่เต็มด้วยบอทได้ และเข้าไม่ได้หลังแจกแล้ว', (t) => {
  clock(t);
  const io = makeFakeIo(); const game = createGameServer(io);
  const host = io.connect('s0'); const pal = io.connect('s1');
  const { code } = host.send('room:create', { name: 'A' });
  for (let i = 0; i < 3; i++) host.send('bot:add', { level: 'mid' });
  assert.equal(pal.send('room:join', { code, name: 'B' }).ok, true);
  assert.deepEqual(game.rooms.get(code).players.map((p) => !!p.bot), [false, true, true, false]);
  host.send('room:start');
  assert.match(io.connect('s2').send('room:join', { code, name: 'C' }).error, /เริ่มแล้ว/);
});

test('ตัวจับเวลาบอท: broadcast ซ้ำไม่ตั้งซ้อนและไม่เริ่มนับใหม่', (t) => {
  clock(t);
  t.mock.method(Math, 'random', () => 0);
  const g = solo();
  myTurn(g);
  t.mock.timers.tick(BOT_MIN_MS - 100);
  const timer = g.game.botTimers.get(g.room.code);
  g.me.send('bot:level', { id: g.room.players[1].id, level: 'hard' });
  g.game.broadcast(g.room.code);
  assert.equal(g.game.botTimers.get(g.room.code), timer);
  t.mock.timers.tick(100);
  assert.equal(g.room.round.phase === 'ACTION' || g.room.round.turnNo > 2, true, 'ครบเวลาเดิมต้องเดิน');
});

test('ไม่มีคนออนไลน์ → บอทหยุด · กลับมา → เดินต่อ · ครบเวลาแล้วลบห้อง', (t) => {
  clock(t);
  const g = solo({ turnSeconds: 30 });
  myTurn(g);
  g.me.drop();
  assert.equal(g.game.botTimers.size, 0);
  assert.equal(g.game.turnTimers.size, 0);
  assert.equal(g.game.emptyTimers.size, 1);
  const before = JSON.stringify(g.room.round);
  t.mock.timers.tick(5 * 60_000);
  assert.equal(JSON.stringify(g.room.round), before);
  const back = g.io.connect('s9');
  assert.equal(back.send('room:rejoin', { code: g.room.code, token: g.made.token }).ok, true);
  assert.equal(g.game.botTimers.size, 1);
  assert.equal(g.game.emptyTimers.size, 0);
  assert.equal(g.io.view('s9').turnClock.leftMs, 30_000);
  runBots(t, g);
  assert.equal(botToPlay(g.room), null);
  back.drop();
  t.mock.timers.tick(DEFAULT_SETTINGS.emptyRoomSeconds * 1000);
  assert.equal(g.game.rooms.size, 0);
  assert.equal(g.game.botTimers.size + g.game.turnTimers.size + g.game.emptyTimers.size, 0);
});

test('คนหลุดในห้องรอจนครบ grace → เหลือแต่บอท ห้องถูกลบ', (t) => {
  clock(t);
  const io = makeFakeIo(); const game = createGameServer(io); const me = io.connect('s0');
  me.send('room:create', { name: 'A', bots: ['easy'] });
  me.drop();
  t.mock.timers.tick(DEFAULT_SETTINGS.graceSeconds * 1000);
  assert.equal(game.rooms.size, 0);
});

test('นาฬิกาต่อตาไม่เล่นแทนบอท แม้บอทจะใช้เวลานานกว่าเวลาต่อตา', (t) => {
  clock(t);
  const g = solo({ turnSeconds: 30 });
  myTurn(g);
  assert.equal(g.game.turnTimers.size, 0);
  runBots(t, g);
  assert.equal(g.room.lastAuto, undefined);
  assert.equal(g.game.turnTimers.size, 1, 'กลับมาตาคน ต้องจับเวลาต่อ');
});

test('เล่นจนจบรอบ แจกรอบใหม่ จบแมตช์ → ตัวจับเวลาบอทถูกล้าง', (t) => {
  clock(t);
  const g = solo({ turnSeconds: 30 });
  for (let i = 0; i < 100 && !g.room.awaitingNextRound; i++) {
    runBots(t, g);
    if (!g.room.awaitingNextRound) t.mock.timers.tick(31_000 + DEAL_MS); // ตาคน: ให้ระบบเล่นแทน
  }
  assert.equal(g.room.awaitingNextRound, true);
  assert.equal(g.game.botTimers.size, 0);
  assert.equal(g.me.send('round:next').ok, true);
  assert.equal(g.room.round.turnNo, 1);
  assert.equal(g.game.botTimers.size, 1, 'เจ้ามือรอบสองเป็นบอท ต้องเดินเอง');
  assert.equal(g.me.send('room:close').ok, true);
  assert.equal(g.game.botTimers.size, 0);
});
