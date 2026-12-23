// กันเกมค้าง + ข้อมูลที่ส่งให้หน้าเว็บ + ชื่อผู้เล่น
import test from 'node:test';
import assert from 'node:assert/strict';
import { startRound, drawStock, meld, layoff, discard, knock } from '../server/game/round.js';
import { getPlayerView } from '../server/game/playerView.js';
import { buildDeck } from '../server/game/deck.js';
import { createRoom, joinRoom, cleanName, MAX_NAME_LENGTH } from '../server/room/roomManager.js';

const c = (id) => ({ id, suit: id[0], rank: id.slice(1) });
const cs = (...ids) => ids.map(c);
const table = (id, ownerId, ...ids) => ({ id, ownerId, cards: cs(...ids).map((card) => ({ card, byPlayerId: ownerId })) });

// ตา A ช่วง ACTION พร้อมมือที่กำหนด
function actionState(hand) {
  const s = startRound({ playerIds: ['A', 'B', 'C', 'D'], deck: buildDeck() });
  s.currentSeat = s.playerIds.indexOf('A');
  drawStock(s, 'A');
  s.hands.A = cs(...hand);
  return s;
}

test('กันค้าง: เปิดครั้งแรกจากมือแล้วน็อคไม่ได้ → ปฏิเสธ และ state ไม่เปลี่ยน', () => {
  const s = actionState(['S7', 'H7', 'D7', 'SK', 'S9']);
  const before = structuredClone(s);
  assert.throws(() => meld(s, 'A', ['S7', 'H7', 'D7']), /เกิดครั้งแรกต้องใช้ใบจากกองทิ้ง/);
  assert.deepEqual(s, before);
  discard(s, 'A', 'SK'); // ยังเล่นต่อได้ตามปกติ
  assert.equal(s.hands.A.length, 4);
});

test('กันค้าง: เปิดจากมือแล้วลงต่อจนเหลือใบเดียวได้ → น็อคได้จริง', () => {
  const s = actionState(['S7', 'H7', 'D7', 'C2', 'H2', 'D2', 'SK']);
  meld(s, 'A', ['S7', 'H7', 'D7']);
  meld(s, 'A', ['C2', 'H2', 'D2']);
  knock(s, 'A', 'SK');
  assert.equal(s.status, 'ENDED');
});

test('กันค้าง: หลังเปิดจากมือ ลงชุดที่ทำให้ตันไม่ได้ แต่ชุดที่ไปต่อได้ยังลงได้', () => {
  const s = actionState(['S7', 'H7', 'D7', 'S3', 'S4', 'S5', 'S6', 'D6', 'C6', 'SK']);
  meld(s, 'A', ['S7', 'H7', 'D7']);
  const before = structuredClone(s);
  // ลง 4-5-6 จะเหลือ D6 C6 ค้าง
  assert.throws(() => meld(s, 'A', ['S4', 'S5', 'S6']), /น็อคไม่ได้/);
  assert.deepEqual(s, before);
  meld(s, 'A', ['S3', 'S4', 'S5']);
  meld(s, 'A', ['S6', 'D6', 'C6']);
  knock(s, 'A', 'SK');
  assert.equal(s.status, 'ENDED');
});

test('กันค้าง: ฝากที่ทำให้น็อคไม่ได้ → ปฏิเสธ และ state ไม่เปลี่ยน', () => {
  // ฝาก C7 เข้าเรียง C4-C6 ได้ แต่ S2 กับ SK จะค้างในมือ 2 ใบ
  const s = actionState(['C7', 'S2', 'SK']);
  s.melds = [table('M9', 'B', 'C4', 'C5', 'C6')];
  Object.assign(s.playerStates.A, { hasMelded: true, openedFromHand: true });
  const before = structuredClone(s);
  assert.throws(() => layoff(s, 'A', 'C7', 'M9'), /น็อคไม่ได้/);
  assert.deepEqual(s, before);
});

test('playerView: มี lastTurn และ events โดยไม่หลุดไพ่คนอื่น/กองจั่ว', () => {
  const s = startRound({ playerIds: ['A', 'B', 'C', 'D'], deck: buildDeck() });
  s.lastTurn = true;
  const view = getPlayerView(s, 'A');
  assert.equal(view.lastTurn, true);
  assert.deepEqual(view.events, s.events);
  const json = JSON.stringify(view);
  const hidden = [...s.hands.B, ...s.hands.C, ...s.hands.D, ...s.stock];
  assert.ok(hidden.length > 30);
  for (const card of hidden) assert.ok(!json.includes(`"${card.id}"`), `ไพ่ลับหลุด: ${card.id}`);
});

test('ชื่อผู้เล่น: ตัดช่องว่าง จำกัด 12 ตัว และมีชื่อสำรอง', () => {
  assert.equal(MAX_NAME_LENGTH, 12);
  assert.equal(cleanName('  นนท์  '), 'นนท์');
  assert.equal(cleanName('a'.repeat(30)), 'a'.repeat(12));
  assert.equal(cleanName('abcdefghijk 😀'), 'abcdefghijk'); // ไม่ตัดอีโมจิครึ่งตัว
  assert.equal(cleanName(undefined), '');
  assert.equal(cleanName({ x: 1 }), '');
  const room = createRoom({ hostName: '   ' });
  assert.equal(room.players[0].name, 'ผู้เล่น 1');
  assert.equal(joinRoom(room, { name: 'x'.repeat(50) }).name.length, 12);
});
