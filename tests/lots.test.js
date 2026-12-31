// แต้มเท่ากัน → กดเลือกการ์ด · กติกาโง่ 2 แบบ (ตั้งตอนสร้างห้อง)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as rm from '../server/room/roomManager.js';
import { createGameServer } from '../server/socket/handlers.js';
import { startRound, knock, passTurn, pickDiscard, pickLot, lotsPending, tiedGroups, totals, LOT_CARDS } from '../server/game/round.js';
import { getPlayerView } from '../server/game/playerView.js';
import { DEFAULT_CONFIG, isZeroSum } from '../server/game/scoring.js';
import { RANK_ORDER } from '../server/game/constants.js';
import { buildDeck } from '../server/game/deck.js';

const c = (id) => ({ id, suit: id[0], rank: id.slice(1) });
const cs = (t) => t.split(' ').map(c);
const P = ['A', 'B', 'C', 'D'];
const put = (id, ownerId, t) => ({ id, type: 'RUN', ownerId, cards: cs(t).map((card) => ({ card, placedBy: ownerId })) });
const val = (card) => RANK_ORDER[card.rank];

// A จั่วแล้วเหลือใบปิด SK · hands = ไพ่ค้างของคนอื่น · dark = ใครไม่เคยเกิด
function scene({ hands = { B: 'S5', C: 'D5', D: 'HK' }, dark = [], config = DEFAULT_CONFIG, turnNo = 9 } = {}) {
  const s = startRound({ playerIds: P, deck: buildDeck(), config });
  Object.assign(s, { headId: 'X0', phase: 'ACTION', currentSeat: 0, turnNo, melds: [put('m1', 'A', 'S7 H7 D7')] });
  s.hands = { A: cs('SK'), ...Object.fromEntries(Object.entries(hands).map(([k, v]) => [k, cs(v)])) };
  for (const id of P) s.playerStates[id] = { hasMelded: !dark.includes(id), firstMeldTurn: dark.includes(id) ? null : 1, hasPlayed: true, shownSpeto: false };
  return s;
}
const end = (s) => { knock(s, 'A', 'SK'); return s; };
const all = (s) => { for (const id of lotsPending(s)) pickLot(s, id, s.lots.groups.find((g) => g.ids.includes(id)).ids.indexOf(id)); return s; };

test('คนแพ้แต้มเท่ากัน 2 คน: หยุดรอเลือกการ์ด ยังไม่คิดแต้ม · ใบใหญ่กว่าเสียน้อยกว่า', () => {
  for (let n = 0; n < 60; n++) {
    const s = end(scene());
    assert.equal(s.status, 'LOTS'); assert.equal(s.events.length, 0); assert.equal(s.winnerId, 'A');
    const [g] = s.lots.groups;
    assert.deepEqual(g.ids, ['B', 'C']); assert.equal(g.win, false); assert.equal(g.cards.length, LOT_CARDS);
    assert.equal(new Set(g.cards.map((x) => x.rank)).size, LOT_CARDS); // ไม่มีทางเท่ากันอีก
    assert.ok(g.cards.every((x) => x.rank !== '2' && x.rank !== 'Q'));
    pickLot(s, 'C', 4); assert.equal(s.status, 'LOTS');
    pickLot(s, 'B', 1); assert.equal(s.status, 'ENDED');
    const t = totals(s); const high = val(g.cards[1]) > val(g.cards[4]) ? 'B' : 'C';
    assert.equal(t[high], -1); assert.equal(t[high === 'B' ? 'C' : 'B'], -2); assert.equal(t.D, -3); assert.equal(t.A, 6);
  }
});

test('เท่ากัน 3 คน และเท่ากัน 2 คู่ซ้อนตอนกองหมด: ตัดสินครบทุกช่อง', () => {
  const s = all(end(scene({ hands: { B: 'S5', C: 'D5', D: 'H5' } })));
  assert.deepEqual(['B', 'C', 'D'].map((id) => totals(s)[id]).sort(), [-1, -2, -3]);
  const o = scene({ hands: { B: 'S5', C: 'DK', D: 'HK' } });
  Object.assign(o, { melds: [], phase: 'DRAW', stock: [], lastTurn: true }); o.hands.A = cs('H5');
  passTurn(o, 'A');
  assert.deepEqual(o.lots.groups.map((g) => [g.win, g.ids]), [[true, ['A', 'B']], [false, ['C', 'D']]]);
  const [w] = o.lots.groups; pickLot(o, 'A', 0); pickLot(o, 'B', 1); assert.equal(o.status, 'LOTS'); // ต้องครบทุกกลุ่ม
  pickLot(o, 'C', 0); pickLot(o, 'D', 1); assert.equal(o.status, 'ENDED');
  assert.equal(o.winnerId, val(w.cards[0]) > val(w.cards[1]) ? 'A' : 'B');
  assert.deepEqual(Object.values(totals(o)).sort((a, b) => a - b), [-3, -2, -1, 6]); assert.ok(isZeroSum(totals(o)));
});

test('คนมืดเสียมากอยู่แล้ว ไม่ต้องเลือก · แต้มไม่เท่ากันจบทันที · กองหมดแย่งกันชนะ คนมืดได้เลือกด้วย', () => {
  assert.equal(end(scene({ dark: ['B'] })).status, 'ENDED');
  assert.equal(end(scene({ hands: { B: 'S5', C: 'DK', D: 'H5 HK' } })).status, 'ENDED');
  const list = [{ id: 'A', net: 1, forcedBig: true }, { id: 'B', net: 1 }, { id: 'C', net: 0, forcedBig: true }, { id: 'D', net: 0 }];
  assert.deepEqual(tiedGroups({ type: 'STOCK_OUT', list }, DEFAULT_CONFIG).map((g) => g.ids), [['A', 'B']]);
});

test('เลือกผิดเงื่อนไขถูกปฏิเสธ และไม่เปลี่ยนอะไร', () => {
  const s = end(scene());
  for (const [id, i, why] of [['D', 0, /ไม่ต้องเลือก/], ['A', 0, /ไม่ต้องเลือก/], ['B', 5, /ไม่มีการ์ดใบนี้/], ['B', -1, /ไม่มีการ์ดใบนี้/], ['B', 0.5, /ไม่มีการ์ดใบนี้/]]) assert.throws(() => pickLot(s, id, i), why);
  pickLot(s, 'B', 2); assert.throws(() => pickLot(s, 'B', 3), /ไปแล้ว/); assert.throws(() => pickLot(s, 'C', 2), /มีคนเลือก/);
  pickLot(s, 'C', 3); assert.throws(() => pickLot(s, 'C', 0), /ไม่มีการ์ดให้เลือก/);
});

test('ยุติธรรม: 6000 รอบ เลือกตำแหน่งเดิมตลอด แต่ละคนได้เสียน้อยราวหนึ่งในสาม', () => {
  const low = { B: 0, C: 0, D: 0 };
  for (let n = 0; n < 6000; n++) { const s = all(end(scene({ hands: { B: 'S5', C: 'D5', D: 'H5' } }))); low[Object.keys(low).find((id) => totals(s)[id] === -1)]++; }
  for (const v of Object.values(low)) assert.ok(Math.abs(v - 2000) < 200, JSON.stringify(low));
});

test('ความลับ: ก่อนเลือกครบ ไม่มีใครเห็นหน้าการ์ด · ครบแล้วเห็นหน้าและผลตรงกับแต้ม', () => {
  const s = end(scene());
  for (const id of P) {
    const [g] = getPlayerView(s, id).lots.groups;
    assert.deepEqual(Object.keys(g).sort(), ['auto', 'ids', 'n', 'net', 'picks', 'win']);
  }
  pickLot(s, 'B', 0); assert.ok(!('cards' in getPlayerView(s, 'B').lots.groups[0]));
  pickLot(s, 'C', 1); const { lots } = getPlayerView(s, 'D'); const [g] = lots.groups;
  assert.equal(lots.done, true); assert.equal(g.cards.length, LOT_CARDS);
  for (const id of g.ids) { assert.equal(g.results[id].amount, totals(s)[id]); assert.equal(g.results[id].tier, -totals(s)[id] - 1); }
});

// ---------- กติกาโง่ ----------
// B ทิ้ง S9 ให้ A เกิดแล้วน็อค
function foolScene(ngohRule, { hands = { B: 'S5', C: 'D7', D: 'HK' }, dark = [], first = 1, turnNo = 9 } = {}) {
  const s = scene({ hands, dark, config: { ...DEFAULT_CONFIG, ngohRule }, turnNo });
  s.melds = first === null ? [] : [put('m1', 'A', 'S5 S6 S7')];
  s.playerStates.A = { hasMelded: first !== null, firstMeldTurn: first, hasPlayed: true, shownSpeto: false };
  s.hands.A = cs('H9 D9 CK'); s.phase = 'DRAW'; s.discard = cs('X0 S9'); s.discardInfo = { S9: { by: 'B', turnNo: turnNo - 1 } };
  pickDiscard(s, 'A', 1, { meldCardIds: ['H9', 'D9'] }); knock(s, 'A', 'CK'); return s;
}
const types = (s) => s.events.map((e) => e.type);

test('โง่แบบจ่ายแทนทั้งวง (ค่าเริ่มต้น) เหมือนเดิมทุกอย่าง และแต้มเท่ากันไม่ต้องเลือกการ์ด', () => {
  assert.equal(DEFAULT_CONFIG.ngohRule, 'all');
  assert.deepEqual(totals(foolScene('all')), { A: 6, B: -6 });
  const tie = foolScene('all', { hands: { B: 'S5', C: 'D5', D: 'H5' } }); assert.equal(tie.status, 'ENDED'); assert.deepEqual(totals(tie), { A: 6, B: -6 });
});

test('โง่แบบจ่ายคนละแต้ม: ทุกคนยังเสียน้อย/กลาง/มากตามแต้ม แล้วคนโง่จ่ายเพิ่มคนละ 1', () => {
  const s = foolScene('each'); // B −5 (เสียน้อย) C −5? → D7 = 5 แต้มเท่ากัน จึงต้องเลือกการ์ด
  assert.equal(s.status, 'LOTS'); all(s);
  const u = foolScene('each', { hands: { B: 'S5', C: 'DK', D: 'HK H5' } });
  assert.deepEqual(types(u), ['KNOCK', 'NGOH_EACH']); assert.equal(u.direction, -1);
  // น็อค A+6 B−1 C−2 D−3 · โง่ B−3 คนอื่น +1
  assert.deepEqual(totals(u), { A: 7, B: -4, C: -1, D: -2 });
  const e = u.events[1]; assert.equal(e.by, 'B'); assert.deepEqual([e.recap.from, e.recap.picker, e.recap.card.id, e.recap.closeCard.id], ['B', 'A', 'S9', 'CK']);
});

test('โง่แบบจ่ายคนละแต้ม + น็อคมืด: เสียน้อย/กลาง/มากคูณ 2 แต่ค่าโง่ยังคนละ 1 · คนโง่ที่มืดเสียมาก', () => {
  const s = foolScene('each', { hands: { B: 'S5', C: 'DK', D: 'HK H5' }, first: null, turnNo: 3 });
  assert.deepEqual(totals(s), { A: 13, B: -5, C: -3, D: -5 }); assert.ok(isZeroSum(totals(s)));
  const d = foolScene('each', { hands: { B: 'S5', C: 'DK', D: 'HK H5' }, dark: ['B'] });
  assert.equal(totals(d).B, -6); assert.ok(isZeroSum(totals(d)));
});

test('สร้างห้อง: กติกาโง่ค่าผิดกลับเป็นค่าเริ่มต้น ทุกคนเห็นในห้อง และคงเดิมตอนเริ่มแมตช์ใหม่', () => {
  for (const [v, want] of [['each', 'each'], ['all', 'all'], [undefined, 'all'], ['x', 'all'], [{}, 'all']]) assert.equal(rm.getRoomView(rm.createRoom({ hostName: 'A', ngohRule: v }), 'p1').ngohRule, want);
  const r = rm.createRoom({ hostName: 'A', ngohRule: 'each' }); for (const name of 'BCD') rm.joinRoom(r, { name }); rm.startGame(r); assert.equal(r.round.config.ngohRule, 'each'); rm.closeRoom(r); rm.newMatch(r); assert.equal(r.config.ngohRule, 'each');
});

// ---------- ห้องจริงผ่าน socket ----------
function table(t, { bots = [], turnSeconds = 30 } = {}) {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'] });
  const sent = {}; let hook; const io = { on: (_e, f) => { hook = f; }, to: (sid) => ({ emit: (e, d) => { if (e === 'room:update') sent[sid] = structuredClone(d); } }) };
  const server = createGameServer(io, { rng: () => 0 });
  const join = (id) => { const h = {}; const sock = { id, data: {}, on: (e, f) => { h[e] = f; } }; hook(sock); return { sock, view: () => sent[id], send: (e, p) => { let r; h[e](p, (x) => { r = x; }); return r; }, drop: () => h.disconnect() }; };
  const seats = [join('s0')]; const made = seats[0].send('room:create', { name: 'A', turnSeconds, bots });
  for (let i = 1 + bots.length; i < 4; i++) { const s = join(`s${i}`); s.token = s.send('room:join', { code: made.code, name: `N${i}` }).token; seats.push(s); }
  const room = server.rooms.get(made.code);
  if (room.status === 'WAITING') seats[0].send('room:start', {});
  const r = room.round; const ids = r.playerIds;
  const setHands = (hands) => {
    Object.assign(r, { headId: 'X0', phase: 'ACTION', currentSeat: 0, turnNo: 9, melds: [put('m1', ids[0], 'S7 S8 S9')] });
    ids.forEach((id, i) => { r.hands[id] = cs(['SK', ...hands][i]); r.playerStates[id] = { hasMelded: true, firstMeldTurn: 1, hasPlayed: true, shownSpeto: false }; });
    assert.equal(seats[0].send('game:action', { type: 'KNOCK', payload: { faceDownCardId: 'SK' } }).ok, true);
  };
  return { server, room, seats, ids, setHands, join, made, tick: (ms) => t.mock.timers.tick(ms) };
}
const lot = (s, index) => s.send('game:action', { type: 'PICK_LOT', payload: { index } });

test('ห้องคนล้วน: เลือกครบแล้วสรุป · นาฬิกาต่อตาหยุด · ข้อมูลผิดถูกปฏิเสธ · คนอื่นเห็นว่าใครเลือกใบไหน', (t) => {
  const g = table(t); g.setHands(['S5', 'D5', 'HK']); const [a, b, d3] = g.seats;
  assert.equal(b.view().round.status, 'LOTS'); assert.equal(b.view().turnClock, null); assert.equal(b.view().lotLeftMs, rm.LOT_MS); assert.equal(g.server.turnTimers.size, 0);
  assert.equal(lot(b, '1').ok, false); assert.equal(lot(b, undefined).ok, false); assert.equal(lot(a, 0).ok, false); assert.equal(b.send('game:action', { type: 'DRAW_STOCK', payload: {} }).ok, false); assert.equal(b.send('game:action', { type: 'UNDO', payload: {} }).ok, false);
  assert.equal(lot(b, 3).ok, true); assert.deepEqual(a.view().round.lots.groups[0].picks, { [g.ids[1]]: 3 }); assert.equal(a.view().round.lots.groups[0].cards, undefined);
  assert.equal(lot(d3, 1).ok, true); assert.equal(a.view().awaitingNextRound, true); assert.equal(a.view().lastSummary.lots.done, true); assert.equal(g.server.lotTimers.size, 0);
  assert.equal(a.view().players.reduce((x, p) => x + p.totalScore, 0), 0);
});

test('หมดเวลา 30 วิ: ระบบเลือกแทนเฉพาะคนที่ยังไม่เลือก และบอกว่าใครถูกเลือกให้', (t) => {
  const g = table(t); g.setHands(['S5', 'D5', 'HK']); lot(g.seats[1], 0); g.tick(rm.LOT_MS); assert.equal(g.room.round.status, 'LOTS');
  g.tick(rm.LATE_MS); assert.equal(g.room.round.status, 'ENDED'); assert.deepEqual(g.seats[0].view().round.lots.groups[0].auto, [g.ids[2]]);
});

test('ห้องไม่จับเวลาก็ไม่ค้าง · หลุดอยู่รอ 5 วิแล้วเลือกให้ · กลับมาทันยังเลือกเองได้', (t) => {
  const g = table(t, { turnSeconds: 0 }); g.setHands(['S5', 'D5', 'HK']); const b = g.seats[1]; b.drop(); g.tick(3000); assert.equal(g.room.round.status, 'LOTS');
  const back = g.join('sB'); assert.equal(back.send('room:rejoin', { code: g.made.code, token: b.token }).ok, true); assert.equal(back.view().round.lots.groups[0].n, 5); g.tick(4000); assert.equal(lot(back, 2).ok, true);
  g.seats[2].drop(); g.tick(rm.LOT_AWAY_MS); assert.equal(g.room.round.status, 'ENDED');
});

test('บอทเท่ากับคน: บอทรอให้คนเลือกก่อน แล้วค่อยเลือกต่อ', (t) => {
  const g = table(t, { bots: ['easy', 'mid', 'hard'] }); const me = g.room.round.playerIds.indexOf(g.room.players[0].id); assert.equal(me, 0);
  // กองหมด: ทุกคนแต้มเท่ากัน คนจริงอยู่ในกลุ่มด้วย
  const r = g.room.round; Object.assign(r, { headId: 'X0', phase: 'DRAW', stock: [], lastTurn: true, currentSeat: 0, turnNo: 30, melds: [], discard: cs('X0') });
  g.ids.forEach((id, i) => { r.hands[id] = cs(['S5', 'D5', 'H5', 'C5'][i]); r.playerStates[id] = { hasMelded: true, firstMeldTurn: 1, hasPlayed: true, shownSpeto: false }; });
  assert.equal(g.seats[0].send('game:action', { type: 'PASS', payload: {} }).ok, true); g.tick(20_000); assert.deepEqual(r.lots.groups[0].picks, {});
  lot(g.seats[0], 4); g.tick(rm.LOT_BOT_MS); assert.equal(Object.keys(r.lots.groups[0].picks).length, 2); g.tick(rm.LOT_BOT_MS); g.tick(rm.LOT_BOT_MS); assert.equal(r.status, 'ENDED'); assert.deepEqual(r.lots.groups[0].auto, []);
});

test('จบแมตช์กลางการเลือกการ์ด: ระบบเลือกที่เหลือให้ แต้มรอบนั้นไม่หาย และตัวจับเวลาไม่ค้าง', (t) => {
  const g = table(t); g.setHands(['S5', 'D5', 'HK']); assert.equal(g.room.round.status, 'LOTS'); lot(g.seats[1], 2); const { round } = g.room; assert.equal(g.seats[0].send('room:close', {}).ok, true); g.tick(60_000);
  assert.equal(g.room.status, 'FINISHED'); assert.equal(g.server.lotTimers.size, 0);
  assert.equal(round.status, 'ENDED'); assert.equal(round.lots.groups[0].picks[g.ids[1]], 2); assert.equal(round.lots.groups[0].auto.length, 1);
  const got = g.room.finalSummary.map((x) => x.totalScore); assert.deepEqual(got, g.room.lastSummary.rows.map((x) => x.roundScore)); assert.ok(got.some((n) => n > 0)); assert.equal(got.reduce((a, n) => a + n, 0), 0);
});

test('จบแมตช์ตอนยังเล่นอยู่หรือจบรอบแล้ว: ไม่คิดแต้มเพิ่มหรือคิดซ้ำ', (t) => {
  const r = rm.createRoom({ hostName: 'A' }); for (const name of 'BCD') rm.joinRoom(r, { name }); rm.startGame(r); rm.closeRoom(r); assert.ok(r.players.every((p) => p.totalScore === 0));
  const h = table(t); h.setHands(['S5', 'D5', 'HK']); lot(h.seats[1], 0); lot(h.seats[2], 1); assert.equal(h.room.round.status, 'ENDED');
  const was = h.room.players.map((p) => p.totalScore); rm.closeRoom(h.room); assert.deepEqual(h.room.players.map((p) => p.totalScore), was);
});

test('กองหมดแล้วเท่ากันเฉพาะคนแพ้: บอกผู้ชนะได้เลย · เท่ากันที่หนึ่ง: ยังไม่บอก', () => {
  const at = (...nets) => { const ids = ['a', 'b', 'c', 'd']; const end = { type: 'STOCK_OUT', by: null, list: ids.map((id, i) => ({ id, net: nets[i] })) };
    const groups = tiedGroups(end, { ngohRule: 'all' }).map((q) => ({ ...q, cards: [], picks: {}, auto: [] }));
    return getPlayerView({ ...startRound({ playerIds: ids, deck: buildDeck(), config: DEFAULT_CONFIG }), status: 'LOTS', lots: { end, groups } }, 'a').lots.end.by; };
  assert.deepEqual([at(9, 5, 5, 1), at(1, 5, 9, 5), at(9, 9, 5, 5)], ['a', 'c', null]);
});

test('เลือกการ์ดเองแล้วถือว่ากลับมา: ตาถัดไปได้เวลาเต็ม', (t) => {
  const g = table(t); g.setHands(['S5', 'D5', 'HK']); g.room.idle = { [g.ids[1]]: rm.IDLE_AFTER };
  assert.equal(lot(g.seats[1], 0).ok, true); assert.equal(g.room.idle[g.ids[1]], 0);
});
