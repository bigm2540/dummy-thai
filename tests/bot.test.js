// บอท: ห้อง + ฝีมือ 3 ระดับ
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as rm from '../server/room/roomManager.js';
import { botMove, BOT_LEVELS } from '../server/game/bot.js';
import { buildDeck, shuffle } from '../server/game/deck.js';
import { getPlayerView } from '../server/game/playerView.js';

function seeded(a) { return () => { a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
const withBots = (...lv) => { const room = rm.createRoom({ hostName: 'นนท์', moneyRate: 5 }); lv.forEach((l) => rm.addBot(room, l)); return room; };

test('เติมบอทครบ 4 เริ่มได้ + แต่ละตัวคนละระดับ คนละชื่อ', () => {
  const room = withBots('easy', 'mid', 'hard');
  const v = rm.getRoomView(room, room.hostId);
  assert.deepEqual(v.players.map((p) => p.bot), [null, 'easy', 'mid', 'hard']);
  assert.equal(new Set(v.players.map((p) => p.name)).size, 4);
  assert.equal(v.pointsOnly, true);
  assert.ok(!JSON.stringify(v).includes(room.players[1].token));
  assert.throws(() => rm.addBot(room, 'mid'), /เต็ม/);
  rm.startGame(room);
  assert.throws(() => rm.addBot(room, 'mid'), /รอเริ่ม/);
  assert.throws(() => rm.removeBot(room, room.players[1].id), /รอเริ่ม/);
});

test('ระดับที่ไม่มี / ปรับระดับคนจริง → ปฏิเสธ · ปรับบอทกลางเกมได้', () => {
  const room = withBots('easy', 'easy', 'easy');
  for (const bad of ['god', undefined, null, {}]) assert.throws(() => rm.setBotLevel(room, 'p2', bad), /ระดับ/);
  assert.throws(() => rm.setBotLevel(room, room.hostId, 'easy'), /ไม่พบบอท/);
  assert.throws(() => rm.removeBot(room, room.hostId), /ไม่พบบอท/);
  rm.startGame(room);
  rm.setBotLevel(room, 'p3', 'hard');
  assert.deepEqual(room.players.map((p) => p.bot), [null, 'easy', 'hard', 'easy']);
});

test('เพื่อนเข้าห้องที่เต็มด้วยบอท → บอทตัวท้ายลุกให้ · คนครบ 4 แล้วกลับมาคิดเงิน', () => {
  const room = withBots('easy', 'mid', 'hard');
  const a = rm.joinRoom(room, { name: 'โต้ง' });
  assert.equal(a.seat, 3);
  assert.deepEqual(room.players.map((p) => p.bot), [null, 'easy', 'mid', null]);
  rm.joinRoom(room, { name: 'ปอ' }); rm.joinRoom(room, { name: 'มิ้นท์' });
  assert.equal(rm.isPointsOnly(room), false);
  assert.equal(new Set(room.players.map((p) => p.id)).size, 4);
  assert.throws(() => rm.joinRoom(room, { name: 'เกิน' }), /เต็ม/);
});

test('บอทไม่มีวันเป็นเจ้าของห้อง และห้องที่เหลือแต่บอทถือว่าว่าง', () => {
  const room = withBots('easy', 'mid');
  const pal = rm.joinRoom(room, { name: 'โต้ง' });
  rm.startGame(room);
  rm.markDisconnected(room, room.hostId);
  assert.equal(rm.transferHost(room, room.hostId)?.id, pal.id);
  rm.closeRoom(room);
  rm.leaveRoom(room, pal.id);
  assert.equal(rm.playerById(room, room.hostId).bot, null);
  rm.leaveRoom(room, room.hostId);
  assert.equal(room.players.length, 0);
});

test('โทเคนของบอทใช้เข้าห้องไม่ได้', () => {
  const room = withBots('easy');
  assert.throws(() => rm.rejoinByToken(room, room.players[1].token), /โทเคน/);
});

test('บอทเห็นเท่าที่คนเห็น: ไพ่ในมือคนอื่นเปลี่ยน คำตอบของบอทไม่เปลี่ยน', () => {
  const rng = seeded(4);
  const room = withBots('hard', 'hard', 'hard'); rm.startGame(room, { deck: shuffle(buildDeck(), rng), rng: () => 0 });
  room.round.currentSeat = 1; const id = 'p2';
  for (const lv of BOT_LEVELS) {
    const before = botMove(getPlayerView(room.round, id), lv, seeded(1));
    const alt = structuredClone(room.round); [alt.hands.p1, alt.hands.p3] = [alt.hands.p3, alt.hands.p1]; alt.stock.reverse();
    assert.deepEqual(botMove(getPlayerView(alt, id), lv, seeded(1)), before);
  }
});

function play(levels, rounds, seed) {
  const rng = seeded(seed); const pts = levels.map(() => 0);
  for (let n = 0; n < rounds; n++) {
    const room = rm.createRoom({ hostName: 'a' }); for (let i = 1; i < 4; i++) rm.joinRoom(room, { name: `b${i}` });
    rm.startGame(room, { deck: shuffle(buildDeck(), rng), rng: () => 0 }); const r = room.round; r.currentSeat = n % 4; r.dealerSeat = n % 4;
    for (let g = 0; r.status === 'PLAYING'; g++) {
      assert.ok(g < 900, 'รอบค้าง'); const pid = r.playerIds[r.currentSeat];
      rm.applyAction(room, pid, ...botMove(getPlayerView(r, pid), levels[r.playerIds.indexOf(pid)], rng)); // เดินผิดกติกา = โยน error = เทสตก
    }
    assert.equal(room.players.reduce((s, p) => s + p.totalScore, 0), 0); // ได้กับเสียต้องหักกันหมด
    room.players.forEach((p, i) => { pts[i] += p.totalScore; });
  }
  return pts.map((x) => x / rounds);
}
test('ฝีมือเรียงตามระดับ และไม่มีรอบไหนค้างหรือเดินผิดกติกา', () => {
  const [hard, mid1, easy, mid2] = play(['hard', 'mid', 'easy', 'mid'], 300, 11);
  assert.ok(easy < Math.min(mid1, mid2) - 1, `มือใหม่ ${easy} พอตัว ${mid1}/${mid2}`);
  assert.ok(hard > (mid1 + mid2) / 2, `เซียน ${hard} พอตัว ${mid1}/${mid2}`);
});
test('playBot เล่นจนจบรอบได้ และไม่เล่นแทนคน', () => {
  const room = withBots('easy', 'mid', 'hard'); rm.startGame(room, { deck: shuffle(buildDeck(), seeded(9)), rng: () => 0 });
  assert.equal(rm.botToPlay(room), null); assert.equal(rm.playBot(room), null);
  for (let g = 0; g < 900 && !room.awaitingNextRound; g++) if (!rm.playBot(room, Math.random)) rm.playTimeout(room);
  assert.equal(room.awaitingNextRound, true);
});
