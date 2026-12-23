// จับเวลาต่อตา: หมดเวลาแล้วระบบทำอะไรแทน + นาฬิกาของห้อง + เสียงตามจังหวะ
import test from 'node:test';
import assert from 'node:assert/strict';
import * as rm from '../server/room/roomManager.js';
import { timeoutDiscard, timeoutMove, discardRisk } from '../server/game/timeout.js';
import { getPlayerView } from '../server/game/playerView.js';
import { allMelds } from '../server/game/meld.js';
import { buildDeck, shuffle } from '../server/game/deck.js';
import { cues } from '../client/js/cues.js';

const deckAll = buildDeck();
const c = (id) => { const x = deckAll.find((k) => k.id === id); assert.ok(x, `ไม่มีไพ่ ${id}`); return x; };
const seeded = (s) => () => { s = (s * 1103515245 + 12345) % 2147483648; return s / 2147483648; };
const view = (hand, o = {}) => ({ phase: 'ACTION', yourHand: hand, melds: [], discard: [], drawnId: null, lastTurn: false, openedFromHand: false, ...o });
const byRank = (rank, n) => deckAll.filter((k) => k.rank === rank && !(rank === '2' || rank === 'Q')).slice(0, n);
const room4 = (turnSeconds, seed = 7) => {
  const rng = seeded(seed);
  const room = rm.createRoom({ hostName: 'a', settings: { ...rm.DEFAULT_SETTINGS, turnSeconds } });
  ['b', 'c', 'd'].forEach((name) => rm.joinRoom(room, { name }));
  rm.startGame(room, { deck: shuffle(buildDeck(), rng) });
  return { room, rng };
};
const now = (room) => room.round.playerIds[room.round.currentSeat];

test('เลือกใบทิ้ง: ไม่ทิ้งใบที่โดนโทษถ้ามีทางเลี่ยง', () => {
  const [k1, k2, k3, k4] = byRank('K', 4); const five = byRank('5', 1)[0];
  const r = view([k4, five], { melds: [{ id: 'm', cards: [k1, k2, k3].map((card) => ({ card })) }], drawnId: k4.id });
  assert.equal(discardRisk(k4, r).cost > 0, true);
  assert.equal(timeoutDiscard(r).id, five.id);
});
test('เลือกใบทิ้ง: ไม่แตกตอง และทิ้งใบเพิ่งจั่วก่อน', () => {
  const nines = byRank('9', 3); const [four] = byRank('4', 1); const [k] = byRank('K', 1);
  assert.equal(timeoutDiscard(view([...nines, four, k], { drawnId: four.id })).id, four.id);
  assert.equal(timeoutDiscard(view([...nines, four, k])).id, k.id); // ไม่มีใบเพิ่งจั่ว → แต้มสูงก่อน
});
test('ตาสุดท้ายที่กองหมด ระบบผ่านให้ · เหลือใบเดียว ระบบน็อคให้', () => {
  assert.deepEqual(timeoutMove(view([], { phase: 'DRAW', lastTurn: true }))[0], 'PASS');
  const [k] = byRank('K', 1);
  assert.deepEqual(timeoutMove(view([k])), ['KNOCK', { faceDownCardId: k.id }]);
});
test('ค่าเวลาที่ไม่อยู่ในตัวเลือก = ไม่จับ', () => {
  assert.deepEqual([30, 60, 0, 31, -5, Infinity, NaN, null, undefined, '60', {}].map(rm.cleanTurnSeconds), [30, 60, 0, 0, 0, 0, 0, 0, 0, 0, 0]);
});
test('ไม่จับเวลา = ไม่มีนาฬิกา', () => {
  const { room } = room4(0);
  assert.equal(rm.syncClock(room, 0), null);
  assert.equal(rm.getRoomView(room, now(room), 0).turnClock ?? null, null);
});
test('นาฬิกาเดินทั้งตา ไม่เริ่มใหม่หลังจั่ว และเริ่มใหม่เมื่อเปลี่ยนตา', () => {
  const { room } = room4(30); const pid = now(room);
  assert.equal(rm.syncClock(room, 0), 30000 + rm.DEAL_MS + rm.LATE_MS);
  rm.applyAction(room, pid, 'DRAW_STOCK', {});
  assert.equal(rm.syncClock(room, 20000), 10000 + rm.DEAL_MS + rm.LATE_MS);
  const r = getPlayerView(room.round, pid); rm.applyAction(room, pid, ...timeoutMove(r));
  assert.equal(rm.syncClock(room, 21000), 30000 + rm.LATE_MS);
});
test('หมดเวลาติดกัน 2 ตา เหลือตาละ 10 วิ · กลับมาเล่นเองได้เวลาเต็ม', () => {
  const { room } = room4(60); const pid = now(room); const seen = [];
  for (let i = 0; i < 40 && room.round.status === 'PLAYING' && seen.length < 4; i++) {
    if (now(room) === pid) {
      seen.push(rm.turnBudget(room));
      if (seen.length === 3) rm.applyAction(room, pid, 'DRAW_STOCK', {});
    }
    rm.playTimeout(room);
    if (seen.length === 3 && now(room) !== pid) room.idle = { ...room.idle, [pid]: 0 };
  }
  assert.deepEqual(seen.slice(0, 3), [60, 60, 10]);
  assert.equal(seen[3], 60);
});
test('คนหลุดได้ตาละ 10 วิ', () => {
  const { room } = room4(60); room.players.find((p) => p.id === now(room)).connected = false;
  assert.equal(rm.turnBudget(room), 10);
});
test('เกิดจากมือแล้วปล่อยหมดเวลา: ระบบลงต่อจนน็อคให้ ไม่ค้าง', () => {
  const { room } = room4(30); const pid = now(room); const run = ['5', '6', '7'].map((k) => deckAll.find((x) => x.rank === k && x.suit === deckAll[0].suit));
  const nines = byRank('9', 3); const [k] = byRank('K', 1);
  const mine = [...nines, ...run, k]; const ids = new Set(mine.map((x) => x.id));
  const rest = buildDeck().filter((x) => !ids.has(x.id));
  room.round.hands[pid] = mine; room.round.phase = 'ACTION';
  for (const p of room.round.playerIds) if (p !== pid) room.round.hands[p] = rest.splice(0, 7);
  rm.applyAction(room, pid, 'MELD', { cardIds: nines.map((x) => x.id) });
  assert.equal(getPlayerView(room.round, pid).openedFromHand, true);
  assert.equal(rm.playTimeout(room).action, 'KNOCK');
  assert.equal(room.round.winnerId, pid);
});
test('เล่นด้วยการหมดเวลาล้วน/สลับเกิดเอง 400 รอบ จบทุกรอบ ไม่มี error และเลี่ยงโทษเมื่อเลี่ยงได้', () => {
  for (let s = 1; s <= 400; s++) {
    const { room, rng } = room4(30, s);
    for (let i = 0; i < 400 && room.round.status === 'PLAYING'; i++) {
      const pid = now(room); const r0 = getPlayerView(room.round, pid);
      if (s % 2 && rng() < 0.6) { // คนเล่นเองครึ่งทางแล้วปล่อยหมดเวลา
        if (r0.phase === 'DRAW' && r0.allowedActions.includes('DRAW_STOCK')) rm.applyAction(room, pid, 'DRAW_STOCK', {});
        const r1 = getPlayerView(room.round, pid);
        for (const m of allMelds(r1.yourHand)) { try { rm.applyAction(room, pid, 'MELD', { cardIds: m.map((x) => x.id) }); break; } catch { /* กติกาไม่ให้ลง */ } }
        if (room.round.status !== 'PLAYING') break;
      }
      const v = structuredClone(getPlayerView(room.round, pid)); // view ชี้ของจริงอยู่ ต้องสำเนาก่อนเล่น
      const a = rm.playTimeout(room);
      assert.equal(a.by, pid);
      if (v.phase === 'ACTION' && a.action === 'DISCARD' && v.yourHand.some((k) => !discardRisk(k, v).cost)) {
        assert.equal(discardRisk(v.yourHand.find((k) => k.id === a.cardId), v).cost, 0);
      }
    }
    assert.notEqual(room.round.status, 'PLAYING', `รอบ seed ${s} ไม่จบ`);
  }
});
test('เสียง: จั่ว ทิ้ง ถึงตาเรา และเงียบเมื่อไม่มีอะไรเปลี่ยน', () => {
  const { room } = room4(0); const a = now(room);
  const snap = (p) => structuredClone(rm.getRoomView(room, p));
  const names = (o, n) => cues(o, n).map(([k]) => k);
  let o = snap(a); assert.deepEqual(names(o, snap(a)), []);
  assert.deepEqual(names(null, o), []);
  rm.applyAction(room, a, 'DRAW_STOCK', {}); let n = snap(a); assert.deepEqual(names(o, n), ['draw']);
  const b = room.round.playerIds.map((p) => p); const before = Object.fromEntries(b.map((p) => [p, snap(p)]));
  rm.applyAction(room, a, ...timeoutMove(getPlayerView(room.round, a)));
  const next = now(room);
  assert.ok(names(before[next], snap(next)).includes('discard'));
  assert.equal(names(before[next], snap(next)).at(-1), 'turn');
  assert.ok(!names(before[a], snap(a)).includes('turn'));
});
