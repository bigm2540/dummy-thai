// เทส M5 ขั้น 1: roomManager (logic ห้องล้วน — ไม่มี socket)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  createRoom, joinRoom, leaveRoom, startGame, startNextRound, applyAction,
  markDisconnected, rejoinByToken, isGraceExpired, closeRoom, newMatch, getRoomView,
  playerById, MAX_PLAYERS,
} from '../server/room/roomManager.js';
import { isZeroSum } from '../server/game/scoring.js';
import { drawRoomLots } from './lots-helper.js';

// ตัวสร้างรหัส/โทเคนแบบกำหนดได้ (เทส)
let codeN = 0; let tokN = 0;
const genCode = () => `ROOM${codeN++}`;
const genToken = () => `tok${tokN++}`;
function makeFullRoom() {
  codeN = 0; tokN = 0;
  const room = createRoom({ hostName: 'A', genCode, genToken });
  joinRoom(room, { name: 'B' });
  joinRoom(room, { name: 'C' });
  joinRoom(room, { name: 'D' });
  return room;
}

test('createRoom: host เป็นคนแรก + status WAITING + มีรหัส/โทเคน', () => {
  codeN = 0; tokN = 0;
  const room = createRoom({ hostName: 'A', genCode, genToken });
  assert.equal(room.status, 'WAITING');
  assert.equal(room.code, 'ROOM0');
  assert.equal(room.players.length, 1);
  assert.equal(room.hostId, 'p1');
  assert.equal(room.players[0].name, 'A');
  assert.ok(room.players[0].token);
});

test('joinRoom: เพิ่มได้ถึง 4 คน, คนที่ 5 → error', () => {
  const room = makeFullRoom();
  assert.equal(room.players.length, MAX_PLAYERS);
  assert.deepEqual(room.players.map((p) => p.id), ['p1', 'p2', 'p3', 'p4']);
  assert.throws(() => joinRoom(room, { name: 'E' }), /เต็ม/);
});

test('joinRoom: เริ่มเกมแล้วเข้าไม่ได้', () => {
  const room = makeFullRoom();
  startGame(room, { rng: () => 0 });
  assert.throws(() => joinRoom(room, { name: 'E' }), /เริ่มแล้ว/);
});

test('leaveRoom (WAITING): ลบ + id เสถียร (ไม่จัดใหม่) + เรียง seat + ย้าย host', () => {
  codeN = 0; tokN = 0;
  const room = createRoom({ hostName: 'A', genCode, genToken });
  joinRoom(room, { name: 'B' });
  joinRoom(room, { name: 'C' });
  leaveRoom(room, 'p1'); // host ออก
  assert.equal(room.players.length, 2);
  assert.deepEqual(room.players.map((p) => p.id), ['p2', 'p3']);   // id เดิม ไม่ขยับ
  assert.deepEqual(room.players.map((p) => p.name), ['B', 'C']);
  assert.deepEqual(room.players.map((p) => p.seat), [0, 1]);        // seat เรียงใหม่
  assert.equal(room.hostId, 'p2'); // ย้าย host ไปคนแรกที่เหลือ (B = p2)
});

test('startGame: มีผู้เล่นหลุด (offline) → ปฏิเสธ', () => {
  const room = makeFullRoom();
  markDisconnected(room, 'p3', 1000);
  assert.throws(() => startGame(room, { rng: () => 0 }), /หลุด/);
});

test('startGame: ต้องครบ 4 คน + เริ่มรอบ (round พร้อมเล่น)', () => {
  codeN = 0; tokN = 0;
  const room = createRoom({ hostName: 'A', genCode, genToken });
  assert.throws(() => startGame(room), /ครบ 4 คน/);
  joinRoom(room, { name: 'B' }); joinRoom(room, { name: 'C' }); joinRoom(room, { name: 'D' });
  startGame(room, { rng: () => 0 });
  assert.equal(room.status, 'PLAYING');
  assert.ok(room.round);
  assert.equal(room.round.playerIds.length, 4);
  assert.equal(room.round.dealerSeat, 0);
  assert.equal(room.round.direction, 1);
});

test('applyAction: ส่งต่อไป engine (จั่ว→ทิ้ง เลื่อนตา)', () => {
  const room = makeFullRoom();
  startGame(room, { rng: () => 0 });
  applyAction(room, 'p1', 'DRAW_STOCK');
  assert.equal(room.round.phase, 'ACTION');
  const toDiscard = room.round.hands.p1[0].id;
  applyAction(room, 'p1', 'DISCARD', { cardId: toDiscard });
  assert.equal(room.round.currentSeat, 1); // ตา p2
});

test('applyAction: ผิดตา → โยน error จาก engine', () => {
  const room = makeFullRoom();
  startGame(room, { rng: () => 0 });
  assert.throws(() => applyAction(room, 'p2', 'DRAW_STOCK'), /ตาคุณ/);
});

test('จบรอบ → สะสม totalScore + lastSummary + awaitingNextRound (zero-sum)', () => {
  const room = makeFullRoom();
  startGame(room, { rng: () => 0 });
  // จัดฉากน็อค: p1 เกิด 2 ชุดเหลือใบปิด 1
  const r = room.round;
  r.phase = 'ACTION'; r.currentSeat = 0; r.turnNo = 3; r.headId = 'X0';
  r.melds = [
    { id: 'm1', type: 'RUN', ownerId: 'p1', cards: ['S4','S5','S6'].map((id) => ({ card: { id, suit: id[0], rank: id.slice(1) }, placedBy: 'p1' })) },
    { id: 'm2', type: 'SET', ownerId: 'p1', cards: ['H7','D7','C7'].map((id) => ({ card: { id, suit: id[0], rank: id.slice(1) }, placedBy: 'p1' })) },
  ];
  r.hands.p1 = [{ id: 'SK', suit: 'S', rank: 'K' }];
  r.playerStates.p1 = { hasMelded: true, firstMeldTurn: 1, hasPlayed: true, shownSpeto: false };
  ['p2', 'p3', 'p4'].forEach((id) => {
    r.hands[id] = [{ id: 'H3', suit: 'H', rank: '3' }];
    r.playerStates[id] = { hasMelded: true, firstMeldTurn: 1, hasPlayed: true, shownSpeto: false };
  });
  applyAction(room, 'p1', 'KNOCK', { faceDownCardId: 'SK' });
  assert.equal(room.round.status, 'LOTS'); // แต้มเท่ากันทั้งสามคน ยังไม่คิดแต้มจนกว่าจะเลือกการ์ดครบ
  assert.ok(!room.awaitingNextRound);
  drawRoomLots(room);
  assert.equal(room.round.status, 'ENDED');
  assert.ok(room.awaitingNextRound);
  assert.ok(room.lastSummary);
  // คะแนนสะสม = คะแนนรอบ (รอบแรก) + zero-sum
  const sum = room.players.reduce((a, p) => a + p.totalScore, 0);
  assert.equal(sum, 0);
  assert.ok(room.players[0].totalScore > 0); // p1 น็อคได้บวก
  const row = room.lastSummary.rows.find((x) => x.playerId === 'p1');
  assert.ok(row.breakdown.some((b) => b.type === 'KNOCK'));
});

test('สรุปรอบ: ใบที่ฝากบอกว่าอยู่ในชุดของใคร', () => {
  const room = makeFullRoom();
  startGame(room, { rng: () => 0 });
  const mk = (id) => ({ id, suit: id[0], rank: id.slice(1) }); const put = (pid, ids) => ids.map((id) => ({ card: mk(id), placedBy: pid }));
  const r = room.round; r.phase = 'ACTION'; r.currentSeat = 0; r.turnNo = 9; r.headId = 'X0';
  r.melds = [{ id: 'm1', type: 'RUN', ownerId: 'p1', cards: put('p1', ['S4', 'S5', 'S6']) }, { id: 'm2', type: 'RUN', ownerId: 'p2', cards: [...put('p2', ['D8', 'D9', 'D10']), ...put('p1', ['DJ']), ...put('p3', ['DQ'])] }];
  r.hands.p1 = [mk('CK')]; r.playerStates.p1 = { hasMelded: true, firstMeldTurn: 1, hasPlayed: true, shownSpeto: false };
  applyAction(room, 'p1', 'KNOCK', { faceDownCardId: 'CK' });
  const to = (id) => room.lastSummary.rows.find((x) => x.playerId === id).laid.map((x) => `${x.id}>${x.to}`);
  assert.deepEqual(to('p1'), ['S4>p1', 'S5>p1', 'S6>p1', 'DJ>p2']);
  assert.deepEqual(to('p3'), ['DQ>p2']);
});

test('สรุปรอบ: ไพ่ค้างมือ แต้มรายใบ สุทธิ และช่องเสียน้อย/กลาง/มาก', () => {
  const room = makeFullRoom();
  startGame(room, { rng: () => 0 });
  const mk = (id) => ({ id, suit: id[0], rank: id.slice(1) });
  const r = room.round; const by = (pid, ids) => ({ id: `m${ids[0]}`, type: 'RUN', ownerId: pid, cards: ids.map((id) => ({ card: mk(id), placedBy: pid })) });
  r.phase = 'ACTION'; r.currentSeat = 0; r.turnNo = 9; r.headId = 'H4';
  r.melds = [by('p1', ['S4', 'S5', 'S6']), by('p2', ['H4', 'H5', 'H6']), by('p3', ['D8', 'D9', 'D10'])];
  r.hands = { p1: [mk('CK')], p2: [mk('SQ'), mk('H2')], p3: [mk('SA'), mk('D3')], p4: [mk('C9')] };
  for (const id of ['p1', 'p2', 'p3', 'p4']) r.playerStates[id] = { hasMelded: id !== 'p4', firstMeldTurn: id === 'p4' ? null : 1, hasPlayed: true, shownSpeto: false };
  assert.equal(getRoomView(room, 'p1').lastSummary, null); // ยังไม่จบรอบ ห้ามเห็นมือเพื่อน
  applyAction(room, 'p1', 'KNOCK', { faceDownCardId: 'CK' }); // ดอกเดียวล้วน = น็อคสี คูณ 2
  const row = (id) => getRoomView(room, 'p1').lastSummary.rows.find((x) => x.playerId === id);
  const pick = ({ laidPoints, handPoints, net, dark }) => ({ laidPoints, handPoints, net, dark });
  assert.deepEqual(pick(row('p2')), { laidPoints: 60, handPoints: 55, net: 5, dark: false }); // หัว 50 + 5 + 5 · Q♠ 50 + 5
  assert.deepEqual(pick(row('p3')), { laidPoints: 20, handPoints: 20, net: 0, dark: false });
  assert.deepEqual(pick(row('p4')), { laidPoints: 0, handPoints: 5, net: -5, dark: true });
  assert.deepEqual(row('p3').laid.map((x) => [x.id, x.to]), [['D8', 'p3'], ['D9', 'p3'], ['D10', 'p3']]);
  assert.deepEqual(row('p2').hand.map((x) => [x.id, x.pts]), [['SQ', 50], ['H2', 5]]);
  const lose = (id) => { const b = row(id).breakdown.find((x) => x.type === 'KNOCK'); return [b.tier, b.mult, b.amount]; };
  assert.deepEqual([lose('p2'), lose('p3'), lose('p4')], [[0, 2, -2], [1, 2, -4], [2, 2, -6]]);
  assert.equal(row('p1').breakdown.find((x) => x.type === 'KNOCK').tier, undefined);
});

test('startGame: สุ่มคนเริ่มได้ครบทุกที่นั่ง รวมแมตช์ใหม่', () => {
  const room = makeFullRoom();
  for (const [value, seat] of [[0, 0], [0.25, 1], [0.5, 2], [0.999, 3]]) {
    startGame(room, { rng: () => value });
    assert.equal(room.round.dealerSeat, seat);
    assert.equal(room.round.currentSeat, seat);
    closeRoom(room);
    newMatch(room);
  }
});

test('startNextRound: คนน็อครอบก่อนเริ่มก่อน', () => {
  for (const seat of [0, 1, 2, 3]) {
    const room = makeFullRoom();
    startGame(room, { rng: () => 0.5 });
    const r = room.round;
    const pid = r.playerIds[seat];
    r.currentSeat = seat; r.phase = 'ACTION';
    r.hands[pid] = [{ id: 'S5', suit: 'S', rank: '5' }];
    r.playerStates[pid] = { hasMelded: true, firstMeldTurn: 0, hasPlayed: true, shownSpeto: false };
    applyAction(room, pid, 'KNOCK', { faceDownCardId: 'S5' });
    startNextRound(room);
    assert.equal(room.round.dealerSeat, seat);
    assert.equal(room.round.currentSeat, seat);
  }
});

test('startNextRound: กองหมดให้คนจั่วใบสุดท้ายเริ่ม แม้ไม่ใช่คนชนะรอบ', () => {
  const room = makeFullRoom();
  startGame(room, { rng: () => 0 });
  // จบรอบแรกแบบกองหมด (เร็วๆ)
  const r = room.round;
  r.phase = 'DRAW'; r.currentSeat = 0; r.stock = [{ id: 'S6', suit: 'S', rank: '6' }];
  ['p1', 'p2', 'p3', 'p4'].forEach((id) => {
    r.hands[id] = [{ id: 'S5', suit: 'S', rank: '5' }];
    r.playerStates[id] = { hasMelded: id === 'p3', firstMeldTurn: 1, hasPlayed: true, shownSpeto: false };
  });
  r.headId = 'X0';
  r.melds = [{ id: 'm1', type: 'SET', ownerId: 'p3', cards: ['S7', 'H7', 'D7'].map((id) => ({ card: { id, suit: id[0], rank: id.slice(1) }, placedBy: 'p3' })) }];
  applyAction(room, 'p1', 'DRAW_STOCK');       // p1 จั่วใบสุดท้าย กองหมด
  applyAction(room, 'p1', 'DISCARD', { cardId: 'S6' });
  applyAction(room, 'p2', 'PASS');             // ไม่มีใครน็อค จบรอบ
  assert.ok(room.awaitingNextRound);
  assert.equal(r.winnerId, 'p3');              // คนชนะกับคนจั่วใบสุดท้ายเป็นคนละคน
  assert.equal(room.dealerSeat, 0);
  startNextRound(room, { rng: () => 0 });
  assert.equal(room.round.dealerSeat, 0);
  assert.equal(room.round.currentSeat, 0);
  assert.ok(!room.awaitingNextRound);
});

test('reconnect: หลุด → connected=false, rejoin ด้วย token กลับที่นั่งเดิม', () => {
  const room = makeFullRoom();
  startGame(room, { rng: () => 0 });
  const tokenP2 = room.players[1].token;
  markDisconnected(room, 'p2', 1000);
  assert.equal(playerById(room, 'p2').connected, false);
  assert.equal(isGraceExpired(room, 'p2', 1000 + 59_000), false); // ยังไม่เกิน 60 วิ
  assert.equal(isGraceExpired(room, 'p2', 1000 + 61_000), true);  // เกินแล้ว
  const p = rejoinByToken(room, tokenP2);
  assert.equal(p.id, 'p2');
  assert.equal(p.connected, true);
  assert.equal(p.disconnectedAt, null);
  assert.throws(() => rejoinByToken(room, 'ไม่มีจริง'), /โทเคน/);
});

test('getRoomView: ซ่อนมือคนอื่น + ไม่หลุด token', () => {
  const room = makeFullRoom();
  startGame(room, { rng: () => 0 });
  const view = getRoomView(room, 'p1');
  assert.equal(view.you, 'p1');
  assert.equal(view.players.length, 4);
  assert.ok(!JSON.stringify(view).includes('tok')); // ไม่มี token รั่ว
  assert.ok(view.round.yourHand.length >= 7);        // เห็นมือตัวเอง
  assert.equal(view.round.hands, undefined);          // ไม่เห็น hands ดิบ
});

test('closeRoom: FINISHED + สรุปเงินรวม (= total × rate)', () => {
  const room = makeFullRoom();
  startGame(room, { rng: () => 0 });
  room.players[0].totalScore = 10;
  room.players[1].totalScore = -10;
  closeRoom(room);
  assert.equal(room.status, 'FINISHED');
  const f = getRoomView(room, 'p1').finalSummary;
  assert.equal(f.find((x) => x.playerId === 'p1').money, 10 * room.config.moneyRate);
});

test('createRoom: ตั้งเรทเงิน (moneyRate) → config + เงินสรุปใช้เรทนั้น', () => {
  codeN = 0; tokN = 0;
  const room = createRoom({ hostName: 'A', moneyRate: 5, genCode, genToken });
  assert.equal(room.config.moneyRate, 5);
  room.players[0].totalScore = 4;
  closeRoom(room);
  assert.equal(room.finalSummary[0].money, 20); // 4 × 5
});

test('newMatch: จบแมตช์แล้วเริ่มใหม่ → รีเซ็ตคะแนน กลับ WAITING + เริ่มได้อีก', () => {
  const room = makeFullRoom();
  startGame(room, { rng: () => 0 });
  room.players[0].totalScore = 10; room.players[1].totalScore = -10;
  closeRoom(room);
  newMatch(room);
  assert.equal(room.status, 'WAITING');
  assert.ok(room.players.every((p) => p.totalScore === 0));
  assert.equal(room.round, null);
  assert.equal(room.dealerSeat, 0);
  startGame(room, { rng: () => 0 });          // เริ่มแมตช์ใหม่ได้
  assert.equal(room.status, 'PLAYING');
});

test('newMatch: ยังไม่จบแมตช์ → ปฏิเสธ', () => {
  const room = makeFullRoom();
  assert.throws(() => newMatch(room), /จบแมตช์/);
});
