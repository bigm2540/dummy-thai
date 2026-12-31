// จัดไพ่ก่อนโชว์ (พรี): เจ้าของตาลงแล้วย้อนได้ เพื่อนไม่เห็นและไม่ได้รับสัญญาณใดๆ จนกว่าจะจบตา
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as rm from '../server/room/roomManager.js';
import { createGameServer } from '../server/socket/handlers.js';
import { newEvents, justLaid, cues } from '../client/js/cues.js';
import { pickOptions, bestGroups, checkMeld, layoffTargets } from '../client/js/rules.js';
import { drawRoomLots } from './lots-helper.js';

const c = (id) => ({ id, suit: id[0], rank: id.slice(1) });
const cs = (t) => t.split(' ').filter(Boolean).map(c);
const view = (room, pid) => structuredClone(rm.getRoomView(room, pid, 0));
const throws = (fn, re) => assert.throws(fn, re);

// กองทิ้ง: หัว D7, C4, H5 · p1 ยังไม่เคยเกิด · p2 มีเรียง Q♣ K♣ A♣ บนโต๊ะแล้ว
function setup({ bots = false, ...opts } = {}) {
  const room = rm.createRoom({ hostName: 'นนท์', ...opts });
  for (const name of ['โต้ง', 'ปอ', 'มิ้นท์']) bots ? rm.addBot(room, 'mid') : rm.joinRoom(room, { name });
  rm.startGame(room, { rng: () => 0 });
  const r = room.round; const P = r.playerIds;
  r.headId = 'D7'; r.discard = cs('D7 C4 H5'); r.discardInfo = { C4: { by: P[2], turnNo: 7 }, H5: { by: P[3], turnNo: 8 } };
  r.hands[P[0]] = cs('H6 H7 H8 S9 D9 C9 CJ SK'); r.hands[P[1]] = cs('D2 D3 S7'); r.hands[P[2]] = cs('C2 SQ D4 H3'); r.hands[P[3]] = cs('S4 HA D10');
  r.melds = [{ id: 'm0', type: 'RUN', ownerId: P[1], cards: cs('CQ CK CA').map((card) => ({ card, placedBy: P[1] })) }];
  r.playerStates[P[1]].hasMelded = true; r.playerStates[P[1]].firstMeldTurn = 2;
  r.turnNo = 9; r.currentSeat = 0; r.phase = 'DRAW'; r.stock = cs('S2 D5 D6 S10 HJ');
  return { room, r, P, do: (p, a, x) => rm.applyAction(room, P[p], a, x) };
}
const PICK = { targetIndex: 2, plan: { meldCardIds: ['H6', 'H7'] } };

test('เกิดจากกองแล้วเพื่อนยังเห็นโต๊ะเดิมทุกอย่าง จนกว่าจะทิ้ง', () => {
  const g = setup(); const before = [1, 2, 3].map((i) => view(g.room, g.P[i]));
  g.do(0, 'PICK_DISCARD', PICK); g.do(0, 'MELD', { cardIds: ['S9', 'D9', 'C9'] }); g.do(0, 'LAYOFF', { cardId: 'CJ', meldId: 'm0' });
  [1, 2, 3].forEach((i, k) => assert.deepEqual(view(g.room, g.P[i]), before[k]));
  const me = view(g.room, g.P[0]).round;
  assert.deepEqual(me.draft, { steps: 3, cards: ['CJ', 'H5', 'H6', 'H7', 'S9', 'D9', 'C9'] });
  assert.equal(me.melds.length, 3); assert.equal(me.yourHand.length, 2);
  g.do(0, 'DISCARD', { cardId: 'SK' });
  const v = view(g.room, g.P[1]).round;
  assert.equal(v.melds.length, 3); assert.equal(v.handCounts[g.P[0]], 1); assert.equal(v.draft, undefined); assert.equal(g.room.draft, null);
});

test('ย้อนทีละก้าวกลับไปถึงก่อนเกิดจากกอง แล้วเลือกจั่วแทนได้', () => {
  const g = setup(); const s0 = structuredClone(g.room.round);
  g.do(0, 'PICK_DISCARD', PICK); const s1 = structuredClone(g.room.round);
  g.do(0, 'MELD', { cardIds: ['S9', 'D9', 'C9'] }); g.do(0, 'UNDO'); assert.deepEqual(g.room.round, s1);
  g.do(0, 'UNDO'); assert.deepEqual(g.room.round, s0); assert.equal(g.room.round, g.r, 'object เดิม นาฬิกายังจำได้');
  assert.equal(view(g.room, g.P[0]).round.draft, undefined);
  throws(() => g.do(0, 'UNDO'), /ไม่มีอะไรให้ย้อน/);
  g.do(0, 'DRAW_STOCK'); assert.equal(g.room.round.phase, 'ACTION');
});

test('การจั่วย้อนไม่ได้ และเพื่อนเห็นว่าจั่วแล้วทันที', () => {
  const g = setup(); g.r.playerStates[g.P[0]].hasMelded = true; g.r.playerStates[g.P[0]].firstMeldTurn = 1;
  g.do(0, 'DRAW_STOCK'); throws(() => g.do(0, 'UNDO'), /ไม่มีอะไรให้ย้อน/);
  assert.equal(view(g.room, g.P[1]).round.handCounts[g.P[0]], 9);
  g.do(0, 'MELD', { cardIds: ['H6', 'H7', 'H8'] }); g.do(0, 'UNDO');
  throws(() => g.do(0, 'UNDO'), /ไม่มีอะไรให้ย้อน/); assert.equal(g.room.round.hands[g.P[0]].length, 9);
});

test('แต้มหัว ปี้ สเปโต ที่ได้จากร่าง หายไปเมื่อย้อน และเพื่อนไม่เห็นระหว่างจัด', () => {
  const g = setup(); const { r, P } = g;
  r.discard = cs('D7 S7'); r.discardInfo = { S7: { by: P[3], turnNo: 8 } }; r.hands[P[0]] = cs('H7 C2 S2 D2 SK S3'); r.hands[P[1]] = cs('D3');
  g.do(0, 'PICK_DISCARD', { targetIndex: 0, plan: { meldCardIds: ['S7', 'H7'] } });
  assert.deepEqual(g.room.round.events.map((e) => e.type).sort(), ['HEAD_MELD', 'PEE']); assert.equal(g.room.round.headMelded, true);
  g.do(0, 'MELD', { cardIds: ['C2', 'S2', 'D2'] }); assert.ok(g.room.round.events.some((e) => e.type === 'SPETO_MELD'));
  assert.deepEqual(view(g.room, P[3]).round.events, []); assert.equal(view(g.room, P[3]).round.scores[P[3]] ?? 0, 0);
  g.do(0, 'UNDO'); g.do(0, 'UNDO');
  assert.deepEqual(g.room.round.events, []); assert.equal(g.room.round.headMelded, false); assert.ok(!('dug' in g.room.round));
});

test('เกิดจากมือแล้วติดเงื่อนไขต้องน็อค ย้อนแล้วกลับมาทิ้งได้ปกติ', () => {
  const g = setup(); g.r.stock = cs('S8 D5'); g.r.hands[g.P[0]] = cs('H6 H7 H8 S9 D9 C9');
  g.do(0, 'DRAW_STOCK'); g.do(0, 'MELD', { cardIds: ['H6', 'H7', 'H8'] });
  throws(() => g.do(0, 'DISCARD', { cardId: 'S8' }), /./); assert.equal(view(g.room, g.P[0]).round.draft.steps, 1, 'ทิ้งไม่ผ่าน ร่างยังอยู่');
  g.do(0, 'UNDO'); g.do(0, 'DISCARD', { cardId: 'S8' }); assert.equal(g.room.round.currentSeat, 1);
});

test('คนอื่นย้อนแทนไม่ได้ · จบตาแล้วย้อนไม่ได้ · คำสั่งที่ถูกปฏิเสธไม่กระทบร่าง', () => {
  const g = setup(); g.do(0, 'PICK_DISCARD', PICK); const s = structuredClone(g.room.round);
  throws(() => g.do(1, 'UNDO'), /ยังไม่ถึงตาคุณ/); throws(() => g.do(0, 'MELD', { cardIds: ['H8', 'SK', 'CJ'] }), /./);
  assert.deepEqual(g.room.round, s); assert.equal(g.room.draft.moves.length, 1);
  g.do(0, 'DISCARD', { cardId: 'SK' }); throws(() => g.do(0, 'UNDO'), /ยังไม่ถึงตาคุณ/); throws(() => g.do(1, 'UNDO'), /ไม่มีอะไรให้ย้อน/);
});

test('เพื่อนโชว์สเปโตระหว่างที่เราจัดอยู่: ทุกคนเห็น ร่างยังลับ และย้อนแล้วแต้มโชว์ไม่หาย', () => {
  const g = setup(); g.do(0, 'PICK_DISCARD', PICK); const p = view(g.room, g.P[0]); g.do(2, 'SHOW_SPETO');
  const other = view(g.room, g.P[1]).round; assert.deepEqual(other.events.map((e) => e.type), ['SHOW_SPETO']); assert.equal(other.melds.length, 1);
  const me = view(g.room, g.P[0]); assert.equal(me.round.melds.length, 2); assert.deepEqual(newEvents(p.round.events, me.round.events).map((e) => e.type), ['SHOW_SPETO']);
  throws(() => g.do(2, 'SHOW_SPETO'), /ไปแล้ว/);
  g.do(0, 'UNDO'); assert.deepEqual(g.room.round.events.map((e) => e.type), ['SHOW_SPETO']); assert.equal(g.room.round.phase, 'DRAW');
});

test('หมดเวลาระหว่างจัด: ของที่ลงไว้นับเป็นลงแล้ว ระบบทิ้งให้ ทุกคนเห็นพร้อมกัน', () => {
  const g = setup(); g.do(0, 'PICK_DISCARD', PICK); rm.playTimeout(g.room);
  assert.equal(g.room.draft, null); assert.equal(g.room.round.currentSeat, 1); assert.equal(view(g.room, g.P[2]).round.melds.length, 2);
});

test('น็อคจากร่าง: คะแนนเท่ากับรอบที่ไม่เคยย้อน และรอบใหม่ไม่มีร่างค้าง', () => {
  const run = (undo) => { const g = setup(); g.r.hands[g.P[0]] = cs('H6 H7 S9 D9 C9 SK');
    if (undo) { g.do(0, 'PICK_DISCARD', { targetIndex: 2, plan: { meldCardIds: ['H6', 'H7'] } }); g.do(0, 'UNDO'); }
    g.do(0, 'PICK_DISCARD', PICK); if (undo) { g.do(0, 'MELD', { cardIds: ['S9', 'D9', 'C9'] }); g.do(0, 'UNDO'); }
    g.do(0, 'MELD', { cardIds: ['S9', 'D9', 'C9'] }); g.do(0, 'KNOCK', { faceDownCardId: 'SK' }); return g; };
  const a = run(false); const b = run(true); assert.deepEqual(b.room.lastSummary, a.room.lastSummary); assert.equal(b.room.lastSummary.recap[0].type, 'KNOCK_NGOH');
  throws(() => b.do(0, 'UNDO'), /รอบจบแล้ว/); rm.startNextRound(b.room); assert.equal(b.room.draft, null);
});

test('จบแมตช์กลางร่าง และบอท: ไม่มีร่างค้าง เพื่อนเห็นบอททีละก้าว', () => {
  const g = setup(); g.do(0, 'PICK_DISCARD', PICK); rm.closeRoom(g.room); assert.equal(g.room.draft, null); rm.newMatch(g.room); assert.equal(g.room.draft, null);
  const b = setup({ bots: true }); b.r.currentSeat = 1; b.r.discard = cs('D7 D4'); b.r.hands[b.P[1]] = cs('D2 D3 S7');
  b.do(1, 'PICK_DISCARD', { targetIndex: 1, plan: { meldCardIds: ['D2', 'D3'] } }); assert.equal(b.room.draft, null); assert.equal(view(b.room, b.P[0]).round.melds.length, 2);
});

// ---------- ผ่าน socket ----------
function wire() {
  const out = {}; let onConn; const io = { on: (e, f) => { onConn = f; }, to: (sid) => ({ emit: (e, d) => { (out[sid] ??= []).push([e, structuredClone(d)]); } }) };
  const server = createGameServer(io, { rng: () => 0 });
  const join = (id) => { const h = {}; onConn({ id, data: {}, on: (e, f) => { h[e] = f; } }); return (e, p) => { let r; h[e](p, (x) => { r = x; }); return r; }; };
  const s = [0, 1, 2, 3].map((i) => join(`s${i}`)); const { code, token } = s[0]('room:create', { name: 'A', turnSeconds: 60 });
  for (const i of [1, 2, 3]) s[i]('room:join', { code, name: `N${i}` }); s[0]('room:start', {});
  return { out, s, server, code, token, join, room: server.rooms.get(code), n: () => [0, 1, 2, 3].map((i) => out[`s${i}`].length), done: () => server.destroyRoom(code) };
}
test('ระหว่างจัดและย้อน เพื่อนไม่ได้รับข้อความใดๆ · หลุดแล้วกลับมาร่างยังอยู่ · นาฬิกาไม่เริ่มใหม่', () => {
  const w = wire(); const r = w.room.round; const P = r.playerIds; r.discard = cs('D7 H5'); r.hands[P[0]] = cs('H6 H7 SK S3'); r.headId = 'D7';
  const before = w.n(); const { clock } = w.room; const go = (type, payload) => w.s[0]('game:action', { type, payload });
  assert.ok(go('PICK_DISCARD', { targetIndex: 1, plan: { meldCardIds: ['H6', 'H7'] } }).ok); assert.ok(go('UNDO').ok); assert.ok(go('PICK_DISCARD', { targetIndex: 1, plan: { meldCardIds: ['H6', 'H7'] } }).ok);
  assert.deepEqual(w.n(), [before[0] + 3, before[1], before[2], before[3]]); assert.equal(w.room.clock, clock); assert.ok(w.server.turnTimers.has(w.code));
  const again = w.join('s9'); assert.ok(again('room:rejoin', { code: w.code, token: w.token }).ok); assert.equal(w.out.s9.at(-1)[1].round.draft.steps, 1);
  assert.equal(w.out.s1.at(-1)[1].round.melds.length, 0, 'เพื่อนที่ได้ view ใหม่ตอนมีคนต่อกลับ ก็ยังไม่เห็น');
  again('game:action', { type: 'DISCARD', payload: { cardId: 'SK' } }); assert.equal(w.out.s1.at(-1)[1].round.melds.length, 1); w.done();
});

// ---------- หน้าเว็บ ----------
test('สรุปว่าเพื่อนลงอะไรตอนจบตา · เสียงย้อนไม่ใช่เสียงทิ้ง', () => {
  const g = setup(); const a = view(g.room, g.P[1]); const m0 = view(g.room, g.P[0]);
  g.do(0, 'PICK_DISCARD', PICK); const m1 = view(g.room, g.P[0]); g.do(0, 'UNDO'); const m2 = view(g.room, g.P[0]);
  assert.deepEqual(cues(m0, m1).map((x) => x[0]), ['meld']); assert.deepEqual(cues(m1, m2).map((x) => x[0]), ['draw']);
  g.do(0, 'PICK_DISCARD', PICK); g.do(0, 'LAYOFF', { cardId: 'CJ', meldId: 'm0' }); g.do(0, 'DISCARD', { cardId: 'SK' });
  const b = view(g.room, g.P[1]); const x = justLaid(a.round, b.round, g.P[1]);
  assert.equal(x.by, g.P[0]); assert.equal(x.sets.length, 1); assert.equal(x.lay, 1); assert.equal(x.done, true); assert.deepEqual(new Set(x.ids), new Set(['H5', 'H6', 'H7', 'CJ']));
  assert.equal(justLaid(m0.round, view(g.room, g.P[0]).round, g.P[0]), null); assert.equal(justLaid(b.round, b.round, g.P[2]), null);
});

// ---------- จำลอง ----------
test('สุ่มลงสุ่มย้อน 150 รอบ: เพื่อนไม่เห็นอะไรระหว่างตา ย้อนครบได้สถานะเดิมเป๊ะ และไพ่ครบ 52 ใบ', () => {
  let seed = 7; const rnd = () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648; }; const any = (a) => a[Math.floor(rnd() * a.length)]; let undone = 0; let drafts = 0;
  const count = (r) => r.stock.length + r.discard.length + Object.values(r.hands).flat().length + r.melds.flatMap((m) => m.cards).length;
  for (let n = 0; n < 150; n++) {
    const room = rm.createRoom({ hostName: 'A' }); for (const name of 'BCD') rm.joinRoom(room, { name }); rm.startGame(room, { rng: rnd });
    for (let t = 0; t < 90 && !room.awaitingNextRound; t++) {
      const r = room.round; const pid = r.playerIds[r.currentSeat]; const friend = r.playerIds.find((p) => p !== pid); const act = (a, p) => rm.applyAction(room, pid, a, p);
      const me = () => view(room, pid).round; const turn = r.turnNo; const stack = []; let seen = view(room, friend);
      const step = (a, p) => { const s = structuredClone(room.round); try { act(a, p); } catch { return; } stack.push(s); drafts++; };
      for (let k = 0; k < 9 && room.round.status === 'PLAYING' && room.round.turnNo === turn; k++) {
        if (stack.length && rnd() < 0.4) { act('UNDO'); undone++; assert.deepEqual(room.round, stack.pop()); }
        else if (room.round.phase === 'DRAW') { const o = pickOptions(me()); if (o.length && rnd() < 0.8) { const q = any(o); step('PICK_DISCARD', { targetIndex: q.i, plan: q.plan }); } else { const v = me(); act(v.lastTurn ? 'PASS' : 'DRAW_STOCK'); seen = view(room, friend); continue; } }
        else { const v = me(); const g = bestGroups(v.yourHand).filter((x) => checkMeld(x, v).ok); const l = v.yourHand.flatMap((q) => layoffTargets(q, v).map((m) => [q, m])); if (g.length && rnd() < 0.7) step('MELD', { cardIds: any(g).map((q) => q.id) }); else if (l.length) { const [q, m] = any(l); step('LAYOFF', { cardId: q.id, meldId: m.id }); } else break; }
        assert.deepEqual(view(room, friend), seen); assert.equal(count(room.round), 52); assert.equal(room.draft?.moves.length ?? 0, stack.length);
      }
      if (!room.awaitingNextRound && room.round.status === 'PLAYING' && room.round.turnNo === turn) rm.playTimeout(room);
      drawRoomLots(room, rnd);
    }
    assert.equal(room.draft, null);
  }
  assert.ok(undone > 300 && drafts > 600, `${undone} / ${drafts}`);
});

test('ตาสุดท้าย เกิดจากกองแล้วผ่านไม่ได้ ต้องเล่นต่อหรือย้อนก่อน', () => {
  const g = setup(); g.r.lastTurn = true; g.r.stock = [];
  g.do(0, 'PICK_DISCARD', PICK); throws(() => g.do(0, 'PASS'), /ทำตอนนี้ไม่ได้/);
  assert.equal(g.room.round.status, 'PLAYING'); assert.equal(g.room.draft.moves.length, 1);
  g.do(0, 'UNDO'); g.do(0, 'PASS'); assert.equal(g.room.round.status, 'ENDED');
});
