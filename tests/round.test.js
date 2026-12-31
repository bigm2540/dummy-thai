// เทส M4a: เครื่องยนต์รอบ (สถานะ/จั่ว/เกิด/ฝาก/ทิ้ง/น็อค/PlayerView)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  startRound as dealRound, drawStock, pickDiscard, meld, layoff, discard, knock, allowedActions, totals, showSpeto,
  passTurn, nextDealerSeat,
} from '../server/game/round.js';
import { getPlayerView } from '../server/game/playerView.js';
import { isZeroSum } from '../server/game/scoring.js';
import { buildDeck } from '../server/game/deck.js';
import { drawLots } from './lots-helper.js';

// แจกไพ่ตายตัว (สำรับไม่สับ) — สำรับสุ่มทำให้บางรอบใบหัว/สเปโตไปชนกับสิ่งที่เทสตั้งไว้
const startRound = (opts) => dealRound({ deck: buildDeck(), ...opts });

const c = (id) => ({ id, suit: id[0], rank: id.slice(1) });
const cs = (...a) => a.map(c);
const P = ['A', 'B', 'C', 'D'];

test('startRound: สถานะเริ่มต้นถูกต้อง', () => {
  const s = startRound({ playerIds: P, dealerSeat: 0 });
  assert.equal(s.phase, 'DRAW');
  assert.equal(s.currentSeat, 0);
  assert.equal(s.stock.length, 23);
  P.forEach((id) => assert.equal(s.hands[id].length, 7));
  assert.equal(s.discard.length, 1);          // ไพ่หัว
  assert.equal(s.discard[0].id, s.headId);
});

test('drawStock: จั่วแล้วมือ +1, ไป ACTION; ผิดตา/ผิดช่วง → error', () => {
  const s = startRound({ playerIds: P });
  assert.throws(() => drawStock(s, 'B'), /ตาคุณ/);    // ยังไม่ใช่ตา B
  drawStock(s, 'A');
  assert.equal(s.hands.A.length, 8);
  assert.equal(s.phase, 'ACTION');
  assert.throws(() => drawStock(s, 'A'), /DRAW/);     // จั่วซ้ำไม่ได้
});

test('meld: เกิดชุดถูก → ลงโต๊ะ + hasMelded; ชุดผิด → error', () => {
  const s = startRound({ playerIds: P });
  drawStock(s, 'A');
  s.hands.A = cs('S7', 'H7', 'D7', 'C2', 'H2', 'D2', 'SK', 'C7');
  meld(s, 'A', ['S7', 'H7', 'D7']);
  assert.equal(s.melds.length, 1);
  assert.ok(s.playerStates.A.hasMelded);
  assert.equal(s.hands.A.length, 5);
  assert.throws(() => meld(s, 'A', ['SK', 'C7']), /ไม่ถูกกติกา/);
});

test('meld สเปโต → ได้โบนัส SPETO_MELD (+3/−1)', () => {
  const s = startRound({ playerIds: P });
  drawStock(s, 'A');
  s.hands.A = cs('C2', 'H2', 'D2', 'SK');     // C2 = สเปโต
  meld(s, 'A', ['C2', 'H2', 'D2']);
  const ev = s.events.find((e) => e.type === 'SPETO_MELD');
  assert.ok(ev);
  assert.equal(totals(s).A, 3);               // +3 จากคนอื่น 3 คน
  assert.ok(isZeroSum(totals(s)));
});

test('layoff: ต้องเกิดก่อน; แล้วฝากเข้าชุดได้', () => {
  const s = startRound({ playerIds: P });
  drawStock(s, 'A');
  s.hands.A = cs('S7', 'H7', 'D7', 'C7', 'SK');
  assert.throws(() => layoff(s, 'A', 'C7', 'meld1'), /เกิดของตัวเองก่อน/);
  meld(s, 'A', ['S7', 'H7', 'D7']);
  layoff(s, 'A', 'C7', 'meld1');              // ฝากใบที่ 4 เข้าตอง
  assert.equal(s.melds[0].cards.length, 4);
  assert.equal(s.hands.A.length, 1);
});

test('discard: ทิ้งแล้วไปกองทิ้ง + เลื่อนตา', () => {
  const s = startRound({ playerIds: P });
  drawStock(s, 'A');
  const before = s.discard.length;
  discard(s, 'A', s.hands.A[0].id);
  assert.equal(s.discard.length, before + 1);
  assert.equal(s.currentSeat, 1);             // ตา B
  assert.equal(s.phase, 'DRAW');
});

test('ทิ้งดัมมี่: ทิ้งใบที่ฝากเข้าชุดบนโต๊ะได้ → คนทิ้ง −3 / คนอื่น +1', () => {
  const s = startRound({ playerIds: P });
  s.phase = 'ACTION'; s.currentSeat = 0;
  s.melds = [{ id: 'm1', type: 'SET', ownerId: 'B',
    cards: cs('S7', 'H7', 'D7').map((x) => ({ card: x, placedBy: 'B' })) }];
  s.hands.A = cs('C7', 'S9');                  // C7 ฝากเข้าตอง 7 ได้
  discard(s, 'A', 'C7');
  const ev = s.events.find((e) => e.type === 'TING_DUMMY');
  assert.ok(ev, 'ต้องมี event TING_DUMMY');
  const t = totals(s);
  assert.equal(t.A, -3); assert.equal(t.B, 1); assert.equal(t.C, 1); assert.equal(t.D, 1);
  assert.ok(isZeroSum(t));
});

test('ทิ้งเต็ม: ทิ้งใบที่รวมกับกองทิ้งบนสุดเป็นชุดสมบูรณ์ → −3 / +1', () => {
  const s = startRound({ playerIds: P });
  s.phase = 'ACTION'; s.currentSeat = 0;
  s.discard = cs('H9', 'S7', 'H7');            // ก้นกอง H9, บนสุด S7,H7
  s.hands.A = cs('D7', 'S2');                  // ทิ้ง D7 → บนสุด 3 ใบ S7,H7,D7 = ตอง
  discard(s, 'A', 'D7');
  assert.ok(s.events.find((e) => e.type === 'TING_FULL'), 'ต้องมี TING_FULL');
  const t = totals(s);
  assert.equal(t.A, -3); assert.ok(isZeroSum(t));
});

test('ทิ้งเต็ม: ชุดในกองทิ้งไม่ต้องอยู่ติดกัน (ตองมีใบคั่น / เรียงสลับลำดับ / รวมไพ่หัว)', () => {
  for (const [pile, card] of [[['S7', 'H7', 'DK'], 'D7'], [['C5', 'H9', 'C7', 'D2'], 'C6'], [['HQ', 'S3', 'HK', 'S9'], 'HA']]) {
    const s = startRound({ playerIds: P });
    s.phase = 'ACTION'; s.currentSeat = 0;
    s.discard = cs(...pile); s.headId = pile[0];
    s.hands.A = cs(card, 'S2');
    discard(s, 'A', card);
    assert.equal(s.events.filter((e) => e.type === 'TING_FULL').length, 1, card);
    assert.deepEqual(totals(s), { A: -3, B: 1, C: 1, D: 1 });
  }
});

test('ทิ้งเต็ม: กองมีชุดอยู่แล้วแต่ใบที่ทิ้งไม่เกี่ยว → ไม่โดน', () => {
  const s = startRound({ playerIds: P });
  s.phase = 'ACTION'; s.currentSeat = 0;
  s.discard = cs('S7', 'H7', 'D7');
  s.hands.A = cs('DK', 'S2');
  discard(s, 'A', 'DK');
  assert.equal(s.events.length, 0);
});

test('ทิ้งเต็ม: ชุดที่มีใบคั่น คนถัดไปขุดไปเกิดได้จริง', () => {
  const s = startRound({ playerIds: P });
  s.phase = 'ACTION'; s.currentSeat = 0;
  s.discard = cs('S7', 'H7', 'DK');
  s.hands.A = cs('D7', 'S2'); s.hands.B = cs('C7', 'H4');
  discard(s, 'A', 'D7');
  pickDiscard(s, 'B', 0, { meldCardIds: ['H7', 'D7', 'C7'] }); // C7 จากมือ
  assert.deepEqual(s.hands.B.map((x) => x.id).sort(), ['DK', 'H4']);
});

test('ทิ้งปกติ: ไม่เข้าชุดบนโต๊ะ/กองทิ้ง → ไม่มีโทษ', () => {
  const s = startRound({ playerIds: P });
  s.phase = 'ACTION'; s.currentSeat = 0;
  s.discard = cs('H9', 'S7', 'H2');            // บนสุดไม่เป็นชุด
  s.hands.A = cs('DK', 'S2');
  discard(s, 'A', 'DK');
  assert.equal(s.events.length, 0);
});

test('ทิ้งดัมมี่ + ทิ้งเต็ม ซ้อนกัน → −6 / +2', () => {
  const s = startRound({ playerIds: P });
  s.phase = 'ACTION'; s.currentSeat = 0;
  s.melds = [{ id: 'm1', type: 'SET', ownerId: 'B',
    cards: cs('S7', 'H7', 'D7').map((x) => ({ card: x, placedBy: 'B' })) }];
  s.discard = cs('H9', 'C5', 'C6');            // C5,C6,C7 = เรียงดอกจิก (ทิ้งเต็ม)
  s.hands.A = cs('C7', 'S2');                  // C7 ฝากตอง 7 ได้ (ทิ้งดัมมี่) + ปิดเรียง
  discard(s, 'A', 'C7');
  assert.ok(s.events.find((e) => e.type === 'TING_DUMMY'));
  assert.ok(s.events.find((e) => e.type === 'TING_FULL'));
  const t = totals(s);
  assert.equal(t.A, -6); assert.equal(t.B, 2);
  assert.ok(isZeroSum(t));
});

test('ฝากสเปโตเข้าชุดตัวเอง: +3 / คนอื่นทุกคน −1', () => {
  const s = startRound({ playerIds: P });
  s.headId = 'X0'; s.phase = 'ACTION'; s.currentSeat = 0; s.turnNo = 3;
  s.melds = [{ id: 'm1', type: 'RUN', ownerId: 'A',
    cards: cs('C3', 'C4', 'C5').map((x) => ({ card: x, placedBy: 'A' })) }];
  s.playerStates.A = { hasMelded: true, firstMeldTurn: 1 };
  s.hands.A = cs('C2', 'SK');                    // C2 = สเปโต ต่อ C3 (เรียงดอกจิก)
  layoff(s, 'A', 'C2', 'm1');
  const ev = s.events.find((e) => e.type === 'SPETO_LAYOFF_SELF');
  assert.ok(ev);
  const t = totals(s);
  assert.equal(t.A, 3); assert.equal(t.B, -1); assert.equal(t.C, -1); assert.equal(t.D, -1);
  assert.ok(isZeroSum(t));
});

test('ฝากสเปโตเข้าชุดคนอื่น: +3 คนฝาก / −3 ผู้เสีย (placedBy ของใบที่ไปต่อ)', () => {
  const s = startRound({ playerIds: P });
  s.headId = 'X0'; s.phase = 'ACTION'; s.currentSeat = 0; s.turnNo = 3;
  // ชุดเจ้าของ B แต่ SJ เป็นไพ่ที่ C ฝากมาก่อน → A เอา SQ(สเปโต)ต่อปลาย SJ → C เสีย (ไม่ใช่ B)
  s.melds = [{ id: 'm1', type: 'RUN', ownerId: 'B', cards: [
    { card: c('S9'), placedBy: 'B' },
    { card: c('S10'), placedBy: 'B' },
    { card: c('SJ'), placedBy: 'C' },   // C ฝาก SJ มาก่อน → SQ ต่อ SJ → C เสีย
  ] }];
  s.playerStates.A = { hasMelded: true, firstMeldTurn: 1 };
  s.hands.A = cs('SQ', 'D2');
  layoff(s, 'A', 'SQ', 'm1');
  const ev = s.events.find((e) => e.type === 'SPETO_LAYOFF_OTHER');
  assert.ok(ev);
  const t = totals(s);
  assert.equal(t.A, 3); assert.equal(t.C, -3);   // ผู้เสีย = เจ้าของใบที่ไปต่อ (SJ = C)
  assert.equal(t.B ?? 0, 0); assert.equal(t.D ?? 0, 0);
  assert.ok(isZeroSum(t));
});

test('ฝากสเปโตเข้าตองคนอื่น (ไม่มีใบก่อนหน้า) → เจ้าของชุดเสีย', () => {
  const s = startRound({ playerIds: P });
  s.headId = 'X0'; s.phase = 'ACTION'; s.currentSeat = 0; s.turnNo = 3;
  s.melds = [{ id: 'm1', type: 'SET', ownerId: 'C',
    cards: cs('HQ', 'DQ', 'CQ').map((x) => ({ card: x, placedBy: 'C' })) }];
  s.playerStates.A = { hasMelded: true, firstMeldTurn: 1 };
  s.hands.A = cs('SQ', 'D2');                     // SQ = ควีนโพดำ (สเปโต) เข้าตองควีน
  layoff(s, 'A', 'SQ', 'm1');
  const t = totals(s);
  assert.equal(t.A, 3); assert.equal(t.C, -3);    // ตอง ไม่มีใบก่อนหน้า → เจ้าของ(C)เสีย
  assert.ok(isZeroSum(t));
});

test('โชว์สเปโต: มีครบ 2 ใบตอนแจก → +6 / คนอื่น −2 (ทำได้เฉพาะต้นรอบ)', () => {
  const s = startRound({ playerIds: P });
  s.hands.A = cs('C2', 'SQ', 'S5', 'S6', 'S7', 'S8', 'S9'); // ครบสเปโต 2 ใบ
  assert.ok(allowedActions(s, 'A').includes('SHOW_SPETO'));
  showSpeto(s, 'A');
  const t = totals(s);
  assert.equal(t.A, 6); assert.equal(t.B, -2); assert.equal(t.C, -2); assert.equal(t.D, -2);
  assert.ok(isZeroSum(t));
  assert.throws(() => showSpeto(s, 'A'), /โชว์สเปโตไปแล้ว/);   // ซ้ำไม่ได้
  // ไม่ครบ 2 ใบ → ไม่ได้
  s.hands.B = cs('C2', 'S5', 'S6', 'S7', 'S8', 'S9', 'S10');
  assert.throws(() => showSpeto(s, 'B'), /ครบ 2 ใบ/);
});

test('โชว์สเปโต: เล่นตาตัวเองแล้ว → โชว์ไม่ได้ (แต่คนยังไม่เล่นโชว์ได้ข้ามตา)', () => {
  const s = startRound({ playerIds: P });
  s.hands.A = cs('C2', 'SQ', 'S5', 'S6', 'S7', 'S8', 'S9');
  s.hands.B = cs('C2', 'SQ', 'H5', 'H6', 'H7', 'H8', 'H9'); // (สมมุติ — เทสเฉพาะ gate)
  drawStock(s, 'A');                              // A เล่นตาตัวเองแล้ว
  assert.throws(() => showSpeto(s, 'A'), /ก่อนเล่นตาแรก/);
  // B ยังไม่เล่น → ยังโชว์ได้ แม้จะเลย turn 1 / ไม่ใช่ตา B
  assert.ok(allowedActions(s, 'B').includes('SHOW_SPETO'));
  showSpeto(s, 'B');
  assert.ok(s.events.some((e) => e.type === 'SHOW_SPETO' && e.by === 'B'));
  assert.ok(isZeroSum(totals(s)));
});

test('โชว์สเปโต: คนที่เล่นตาตัวเองแล้ว ไม่มี SHOW_SPETO ใน allowedActions', () => {
  const s = startRound({ playerIds: P });
  s.hands.A = cs('C2', 'SQ', 'S5', 'S6', 'S7', 'S8', 'S9');
  assert.ok(allowedActions(s, 'A').includes('SHOW_SPETO'));
  drawStock(s, 'A');
  assert.ok(!allowedActions(s, 'A').includes('SHOW_SPETO'));
});

test('layoff สเปโต ไม่ยิง SPETO_MELD (ต้องเป็นฝากสเปโต ไม่ใช่เกิดสเปโต)', () => {
  const s = startRound({ playerIds: P });
  s.headId = 'X0'; s.phase = 'ACTION'; s.currentSeat = 0; s.turnNo = 3;
  s.melds = [{ id: 'm1', type: 'RUN', ownerId: 'A',
    cards: cs('C3', 'C4', 'C5').map((x) => ({ card: x, placedBy: 'A' })) }];
  s.playerStates.A = { hasMelded: true, firstMeldTurn: 1 };
  s.hands.A = cs('C2', 'SK');
  layoff(s, 'A', 'C2', 'm1');
  assert.ok(!s.events.some((e) => e.type === 'SPETO_MELD'));  // ไม่ใช่เกิดสเปโต
  assert.ok(s.events.some((e) => e.type === 'SPETO_LAYOFF_SELF'));
});

test('กฎเปิด: จั่วแล้วเกิดจากมือ (เปิดครั้งแรก) → ทิ้งไม่ได้ (ต้องน็อค)', () => {
  const s = startRound({ playerIds: P });
  drawStock(s, 'A');
  s.hands.A = cs('S7', 'H7', 'D7', 'SK', 'C7'); // ยังไม่เคยเปิด (C7 ฝากต่อได้ → ยังไปถึงน็อค)
  meld(s, 'A', ['S7', 'H7', 'D7']);             // เปิดจากมือ
  assert.equal(s.playerStates.A.openedFromHand, true);
  assert.ok(!allowedActions(s, 'A').includes('DISCARD')); // ห้ามทิ้ง
  assert.throws(() => discard(s, 'A', 'SK'), /เกิดครั้งแรกจากมือแล้ว/);
});

test('กฎเปิด: เปิดด้วยเก็บกอง → ทิ้งได้ปกติ (ไม่ติด flag)', () => {
  const s = startRound({ playerIds: P });
  s.headId = 'X0'; s.phase = 'DRAW'; s.currentSeat = 0;
  s.discard = cs('S9');
  s.hands.A = cs('H9', 'D9', 'SK', 'S2', 'S3');
  pickDiscard(s, 'A', 0, { meldCardIds: ['H9', 'D9'] }); // เปิดด้วยเก็บกอง S9
  assert.equal(s.playerStates.A.hasMelded, true);
  assert.equal(s.playerStates.A.openedFromHand, false);  // เปิดถูกทาง
  assert.ok(allowedActions(s, 'A').includes('DISCARD'));
  discard(s, 'A', 'SK');                                  // ทิ้งได้
  assert.equal(s.currentSeat, 1);
});

test('กฎเปิด: เปิดแล้ว (เก็บกอง) ตาต่อไปจั่วแล้วเกิดจากมือ + ทิ้งได้', () => {
  const s = startRound({ playerIds: P });
  s.phase = 'ACTION'; s.currentSeat = 0;
  s.playerStates.A = { hasMelded: true, firstMeldTurn: 1, shownSpeto: false, hasPlayed: true, openedFromHand: false };
  s.hands.A = cs('S7', 'H7', 'D7', 'SK', 'S9');
  meld(s, 'A', ['S7', 'H7', 'D7']);             // เปิดแล้ว → เกิดจากมือได้ ไม่ติด flag
  assert.equal(s.playerStates.A.openedFromHand, false);
  discard(s, 'A', 'SK');                          // ทิ้งได้
  assert.equal(s.currentSeat, 1);
});

test('กฎเปิด: น็อคมืดจากมือ (จั่ว→ลงหมด→น็อค) ทำได้', () => {
  const s = startRound({ playerIds: P });
  s.phase = 'ACTION'; s.currentSeat = 0; s.turnNo = 6; s.headId = 'X0';
  // A ยังไม่เคยเปิด → เกิด 2 ชุดจากมือ เหลือใบปิด 1 แล้วน็อค (น็อคมืด)
  s.hands.A = cs('S4', 'S5', 'S6', 'H7', 'D7', 'C7', 'SK');
  meld(s, 'A', ['S4', 'S5', 'S6']);             // เปิดจากมือ → openedFromHand
  assert.equal(s.playerStates.A.openedFromHand, true);
  meld(s, 'A', ['H7', 'D7', 'C7']);             // ลงต่อ เหลือ SK
  assert.equal(s.hands.A.length, 1);
  ['B', 'C', 'D'].forEach((id) => { s.hands[id] = cs('H3'); s.playerStates[id] = { hasMelded: false, firstMeldTurn: null }; });
  knock(s, 'A', 'SK', () => 0);                   // น็อคมืด → legit
  assert.equal(s.status, 'ENDED');
  assert.equal(s.playerStates.A.openedFromHand, false); // ปลดล็อกแล้ว
  const ev = s.events.find((e) => e.type === 'KNOCK');
  assert.match(ev.note, /dark/);                  // เป็นน็อคมืด
  assert.ok(isZeroSum(totals(s)));
});

test('allowedActions: ตามช่วง + เฉพาะตาตัวเอง', () => {
  const s = startRound({ playerIds: P });
  assert.deepEqual(allowedActions(s, 'A'), ['DRAW_STOCK', 'PICK_DISCARD']);
  assert.deepEqual(allowedActions(s, 'B'), []); // ไม่ใช่ตา B
  drawStock(s, 'A');
  // ยังไม่เปิด → ยังไม่มี LAYOFF (ฝากได้ต่อเมื่อเปิดแล้ว)
  assert.deepEqual(allowedActions(s, 'A'), ['MELD', 'DISCARD']);
  s.playerStates.A.hasMelded = true; // เปิดแล้ว → ฝากได้
  assert.ok(allowedActions(s, 'A').includes('LAYOFF'));
  s.hands.A = cs('SK'); // เหลือ 1 ใบ → น็อคได้
  assert.ok(allowedActions(s, 'A').includes('KNOCK'));
});

test('PlayerView: เห็นไพ่ตัวเอง แต่มือคนอื่นเห็นแค่จำนวน (กันโกง)', () => {
  const s = startRound({ playerIds: P });
  const v = getPlayerView(s, 'A');
  assert.equal(v.yourHand.length, 7);                 // เห็นไพ่ตัวเอง
  assert.equal(typeof v.handCounts.B, 'number');      // คนอื่นเห็นแค่จำนวน
  assert.equal(v.handCounts.B, 7);
  assert.equal(typeof v.stockCount, 'number');        // กองจั่วเห็นแค่จำนวน
  assert.ok(!('hands' in v));                         // ไม่หลุดมือทุกคน
  assert.ok(Array.isArray(v.discard));                // กองทิ้งสาธารณะ
});

test('เก็บกอง (เกิด): ขุดใบบนสุดมาเกิดตอง + ใบที่ติดมาเข้ามือ', () => {
  const s = startRound({ playerIds: P });
  s.phase = 'DRAW'; s.currentSeat = 0; s.headId = 'X0';
  s.discard = cs('D3', 'H5', 'S9');          // S9 = ใบบนสุด (index 2)
  s.hands.A = cs('H9', 'D9', 'SK', 'SQ', 'SJ', 'S10', 'S8');
  pickDiscard(s, 'A', 2, { meldCardIds: ['H9', 'D9'] }); // เอา S9 + H9,D9 = ตอง 9
  assert.equal(s.melds.length, 1);
  assert.equal(s.melds[0].cards.length, 3);
  assert.ok(!s.hands.A.find((c) => c.id === 'H9'));   // ออกจากมือ
  assert.deepEqual(s.discard.map((c) => c.id), ['D3', 'H5']); // เหลือในกอง
  assert.equal(s.phase, 'ACTION');
});

test('เก็บกอง (เกิดหัว): ขุดถึงก้นกอง = ได้ทั้งกอง + HEAD_MELD + headMelded', () => {
  const s = startRound({ playerIds: P });
  s.phase = 'DRAW'; s.currentSeat = 0; s.headId = 'D3';
  s.discard = cs('D3', 'H5', 'S9');          // D3 = ไพ่หัว (ก้นกอง index 0)
  s.hands.A = cs('D4', 'D5', 'SK', 'SQ', 'SJ', 'S10', 'S8');
  pickDiscard(s, 'A', 0, { meldCardIds: ['D4', 'D5'] }); // เกิดเรียง D3-D4-D5
  assert.ok(s.headMelded);
  assert.ok(s.events.some((e) => e.type === 'HEAD_MELD'));
  assert.ok(s.hands.A.find((c) => c.id === 'H5')); // ใบเหนือหัวเข้ามือ
  assert.ok(s.hands.A.find((c) => c.id === 'S9'));
  assert.equal(s.discard.length, 0);              // ขุดทั้งกอง
  assert.ok(isZeroSum(totals(s)));
});

test('เก็บกอง: ไพ่หัวเป็นสเปโต (SQ) → ได้ทั้ง HEAD_MELD + SPETO_MELD', () => {
  const s = startRound({ playerIds: P });
  s.phase = 'DRAW'; s.currentSeat = 0; s.headId = 'SQ';
  s.discard = cs('SQ', 'H5');                 // SQ = หัว + สเปโต
  s.hands.A = cs('SK', 'SA', 'D2', 'D3', 'D4', 'D5', 'D6'); // SQ-SK-SA เรียง
  pickDiscard(s, 'A', 0, { meldCardIds: ['SK', 'SA'] });
  assert.ok(s.events.some((e) => e.type === 'HEAD_MELD'));
  assert.ok(s.events.some((e) => e.type === 'SPETO_MELD'));
  assert.ok(isZeroSum(totals(s)));
});

test('เก็บกอง: เกิดจนมือเหลือ 0 → ปฏิเสธ (ต้องเหลือใบปิด)', () => {
  const s = startRound({ playerIds: P });
  s.phase = 'DRAW'; s.currentSeat = 0; s.headId = 'X0';
  s.discard = cs('S9');
  s.hands.A = cs('H9', 'D9');                 // 2 ใบ ประกอบกับ S9 เป็นตอง → มือ 0
  assert.throws(() => pickDiscard(s, 'A', 0, { meldCardIds: ['H9', 'D9'] }), /ใบปิด/);
});

// ตัวอย่างจากผู้ใช้: กอง 4♥ 5♥ A♥ J♥ 9♥ · A เกิด 6-7-8♥ · B ถือ A♦ A♠ 2♥
function userExample({ melded }) {
  const s = startRound({ playerIds: P });
  s.phase = 'DRAW'; s.currentSeat = 1; s.turnNo = 6; s.headId = 'X0';
  s.discard = cs('H4', 'H5', 'HA', 'HJ', 'H9');
  s.melds = [{ id: 'm1', type: 'RUN', ownerId: 'A', cards: cs('H6', 'H7', 'H8').map((x) => ({ card: x, placedBy: 'A' })) }];
  s.playerStates.B = { ...s.playerStates.B, hasMelded: melded, firstMeldTurn: melded ? 2 : null };
  s.hands.B = cs('DA', 'SA', 'H2', 'SK');
  return s;
}

test('เก็บกองมาฝากตรงๆ ไม่ได้ แม้เกิดแล้ว → ปฏิเสธ และ state ไม่เปลี่ยน', () => {
  for (const melded of [true, false]) {
    for (const targetIndex of [0, 1, 4]) { // 4♥ 5♥ 9♥ ต่อเรียง 6-7-8♥ ได้ แต่เอาจากกองมาฝากเลยไม่ได้
      const s = userExample({ melded });
      const before = structuredClone(s);
      assert.throws(() => pickDiscard(s, 'B', targetIndex, { layoffMeldId: 'm1' }), /เกิด/);
      assert.deepEqual(s, before);
    }
  }
});

test('เก็บ A มาเกิดตองก่อน แล้ว 9♥ ที่ติดมาฝากได้ ส่วน 4♥ 5♥ ยังอยู่ในกอง', () => {
  for (const melded of [true, false]) {
    const s = userExample({ melded });
    pickDiscard(s, 'B', 2, { meldCardIds: ['DA', 'SA'] });
    assert.deepEqual(s.discard.map((x) => x.id), ['H4', 'H5']);
    assert.deepEqual(s.hands.B.map((x) => x.id), ['H2', 'SK', 'HJ', 'H9']);
    layoff(s, 'B', 'H9', 'm1');
    assert.deepEqual(s.melds[0].cards.map((mc) => mc.card.id), ['H6', 'H7', 'H8', 'H9']);
  }
});

test('เก็บชุดเต็มในกองมาเกิดโดยไม่มีไพ่ในมือร่วม → ปฏิเสธ และ state ไม่เปลี่ยน', () => {
  const s = startRound({ playerIds: P });
  Object.assign(s, { phase: 'DRAW', currentSeat: 0, headId: 'X0', discard: cs('H5', 'H6', 'H7') });
  s.hands.A = cs('H8', 'SK');
  const before = structuredClone(s);
  assert.throws(() => pickDiscard(s, 'A', 0, { meldCardIds: ['H6', 'H7'] }), /ไพ่ในมือ/);
  assert.deepEqual(s, before);
  pickDiscard(s, 'A', 0, { meldCardIds: ['H6', 'H7', 'H8'] }); // มีไพ่ในมือร่วม → เกิดได้
  assert.equal(s.melds[0].cards.length, 4);
});

test('ติดมาเข้ามือแล้ว ชุดที่เคยเต็มในกองลงต่อได้', () => {
  const s = startRound({ playerIds: P });
  Object.assign(s, { phase: 'DRAW', currentSeat: 0, headId: 'X0', discard: cs('C9', 'H5', 'H6', 'H7') });
  s.hands.A = cs('H9', 'D9', 'SK');
  pickDiscard(s, 'A', 0, { meldCardIds: ['H9', 'D9'] });
  meld(s, 'A', ['H5', 'H6', 'H7']);
  assert.deepEqual(s.hands.A.map((x) => x.id), ['SK']);
});

test('ต้องเหลือใบปิด ≥1: เกิด/ฝาก จนมือเหลือ 0 → ปฏิเสธ', () => {
  const s = startRound({ playerIds: P });
  drawStock(s, 'A');
  // เกิดจนมือเหลือ 0 → ห้าม
  s.hands.A = cs('S7', 'H7', 'D7');
  assert.throws(() => meld(s, 'A', ['S7', 'H7', 'D7']), /ใบปิด/);
  // ฝากใบสุดท้าย → ห้าม
  s.melds = [{ id: 'm1', type: 'SET', ownerId: 'A', cards: cs('S7', 'H7', 'D7').map((x) => ({ card: x, placedBy: 'A' })) }];
  s.playerStates.A = { hasMelded: true, firstMeldTurn: 1 };
  s.hands.A = cs('C7'); // เหลือ 1 ใบ จะฝากให้เหลือ 0
  assert.throws(() => layoff(s, 'A', 'C7', 'm1'), /ใบปิด/);
});

test('ทิ้งใบสุดท้ายไม่ได้ (เหลือ 1 ใบต้องน็อค)', () => {
  const s = startRound({ playerIds: P });
  drawStock(s, 'A');
  s.hands.A = cs('SK'); // เหลือ 1 ใบ
  assert.throws(() => discard(s, 'A', 'SK'), /น็อค/);
});

// จัดฉากปี้: กองมี pile อยู่ก่อน → B ทิ้ง x → C ขุดจาก pile[0] แล้วเกิดด้วย use (ไพ่อื่นในกอง+ในมือ)
function peeScene({ head = 'X0', pile, x, hand, use }) {
  const s = startRound({ playerIds: P });
  s.headId = head; s.discard = cs(...pile); s.events = [];
  s.phase = 'ACTION'; s.currentSeat = 1; s.turnNo = 1;
  s.hands.B = cs(x, 'S5');
  discard(s, 'B', x);
  s.hands.C = cs(...hand, 'SK', 'S9');
  pickDiscard(s, 'C', 0, { meldCardIds: use });
  assert.ok(isZeroSum(totals(s)));
  const pee = s.events.filter((e) => e.type === 'PEE');
  assert.ok(pee.length <= 1);
  return pee[0] && { by: pee[0].by, note: pee[0].note, amount: pee[0].deltas.find((d) => d.id === pee[0].by).amount };
}
test('ปี้หัว: หัวอยู่ในกอง + ใบที่ทิ้ง + มือใบเดียว → −1/คน', () => {
  assert.deepEqual(peeScene({ head: 'C3', pile: ['C3'], x: 'C4', hand: ['C5'], use: ['C4', 'C5'] }),
    { by: 'B', note: 'ปี้ หัว (C4)', amount: -3 });
});
test('ปี้สเปโต: 2♣ อยู่ในกอง ทิ้ง 2♥ คนเก็บมี 2♦ → −1/คน', () => {
  assert.deepEqual(peeScene({ pile: ['C2'], x: 'H2', hand: ['D2'], use: ['H2', 'D2'] }),
    { by: 'B', note: 'ปี้ สเปโต (H2)', amount: -3 });
});
test('ปี้หัว+สเปโต: อยู่ในกองทั้งคู่ → −2/คน', () => {
  assert.deepEqual(peeScene({ head: 'C3', pile: ['C3', 'C2'], x: 'C5', hand: ['C4'], use: ['C2', 'C5', 'C4'] }),
    { by: 'B', note: 'ปี้ หัว+สเปโต (C5)', amount: -6 });
});
test('ปี้หัว+สเปโต: หัวอยู่ในกอง สเปโตมาจากมือคนเก็บ → −2/คน', () => {
  assert.deepEqual(peeScene({ head: 'C3', pile: ['C3'], x: 'C4', hand: ['C2'], use: ['C4', 'C2'] }),
    { by: 'B', note: 'ปี้ หัว+สเปโต (C4)', amount: -6 });
});
test('ปี้สเปโต: กองมี 2♥ ทิ้ง 2♠ คนเก็บมี 2♣ → คนทิ้ง 2♠ เสีย', () => {
  assert.deepEqual(peeScene({ pile: ['H2'], x: 'S2', hand: ['C2'], use: ['S2', 'C2'] }),
    { by: 'B', note: 'ปี้ สเปโต (S2)', amount: -3 });
});
test('ไม่ปี้: กองมี 2♥ ทิ้ง 2♠ คนเก็บเกิดด้วย 2♦ (ไม่มีสเปโต)', () => {
  assert.equal(peeScene({ pile: ['H2'], x: 'S2', hand: ['D2'], use: ['S2', 'D2'] }), undefined);
});
test('ปี้สเปโต: ใช้กับ Q♠ ในมือคนเก็บด้วย (เรียง J-Q-K และตอง Q)', () => {
  assert.equal(peeScene({ pile: ['SJ'], x: 'SK', hand: ['SQ'], use: ['SK', 'SQ'] })?.note, 'ปี้ สเปโต (SK)');
  assert.equal(peeScene({ pile: ['HQ'], x: 'DQ', hand: ['SQ'], use: ['DQ', 'SQ'] })?.note, 'ปี้ สเปโต (DQ)');
});
test('ไม่ปี้: สเปโตในมือ แต่ต้องใช้ไพ่ในมือ 2 ใบ', () => {
  assert.equal(peeScene({ pile: [], x: 'S2', hand: ['C2', 'D2'], use: ['C2', 'D2'] }), undefined);
});
test('ปี้: ใบเดียวก็เกิดได้ แต่คนเก็บลงยาวกว่านั้น → ยังปี้', () => {
  assert.equal(peeScene({ head: 'C3', pile: ['C3'], x: 'C4', hand: ['C5', 'C6'], use: ['C4', 'C5', 'C6'] })?.amount, -3);
});
test('ปี้สเปโต: ใบที่ทิ้งเป็นสเปโตเอง กองมี 2♥ ทิ้ง 2♣ คนเก็บมี 2♦ → −1/คน', () => {
  assert.deepEqual(peeScene({ pile: ['H2'], x: 'C2', hand: ['D2'], use: ['C2', 'D2'] }),
    { by: 'B', note: 'ปี้ สเปโต (C2)', amount: -3 });
});
test('ปี้หัว+สเปโต: หัวอยู่ในกอง ทิ้งสเปโตเอง → −2/คน', () => {
  assert.deepEqual(peeScene({ head: 'C3', pile: ['C3'], x: 'C2', hand: ['C4'], use: ['C2', 'C4'] }),
    { by: 'B', note: 'ปี้ หัว+สเปโต (C2)', amount: -6 });
});
test('ไม่ปี้: ทิ้ง 2♣ ใบเดียว ในกองไม่มีใบเข้าชุด คนเก็บต้องใช้ 2 ใบจากมือ', () => {
  const s = startRound({ playerIds: P });
  s.headId = 'X0'; s.discard = cs('H9'); s.events = [];
  s.phase = 'ACTION'; s.currentSeat = 1; s.turnNo = 1;
  s.hands.B = cs('C2', 'S5'); discard(s, 'B', 'C2');
  s.hands.C = cs('H2', 'D2', 'SK');
  pickDiscard(s, 'C', 1, { meldCardIds: ['H2', 'D2'] });
  assert.ok(s.events.some((e) => e.type === 'SPETO_MELD'));
  assert.ok(!s.events.some((e) => e.type === 'PEE'));
});
test('ไม่ปี้: คนเก็บต้องใช้ไพ่ในมือ 2 ใบ', () => {
  assert.equal(peeScene({ head: 'C3', pile: ['C3'], x: 'C6', hand: ['C4', 'C5'], use: ['C6', 'C4', 'C5'] }), undefined);
});
test('ไม่ปี้: เก็บหัวไปเกิดโดยไม่ได้ใช้ใบที่เพิ่งทิ้ง', () => {
  assert.equal(peeScene({ head: 'C3', pile: ['C3'], x: 'H9', hand: ['C4', 'C5'], use: ['C4', 'C5'] }), undefined);
});
// กองมี 3♠ 2♣ (สเปโต) → A ทิ้ง 2♥ → ผ่านไป wait คนที่ไม่มีใครเอา → คนถัดไปมี 2♦ 5♥ เก็บไปเกิด
function peeAfter(wait) {
  const s = startRound({ playerIds: P });
  s.headId = 'X0'; s.discard = cs('S3', 'C2'); s.events = [];
  s.phase = 'ACTION'; s.currentSeat = 0; s.turnNo = 1;
  s.hands.A = cs('H2', 'S6'); discard(s, 'A', 'H2');
  const junk = ['D8', 'CJ', 'S10', 'HK'];
  for (let i = 0; i < wait; i++) {
    const pid = P[(1 + i) % 4];
    s.hands[pid] = cs(junk[i], 'S7'); drawStock(s, pid); discard(s, pid, junk[i]);
  }
  const taker = P[(1 + wait) % 4];
  s.hands[taker] = cs('D2', 'H5', 'SK');
  pickDiscard(s, taker, 1, { meldCardIds: ['H2', 'D2'] });
  return s.events.filter((e) => e.type === 'PEE').map((e) => [e.by, e.note, e.deltas.find((d) => d.id === e.by).amount]);
}
test('ปี้: มีผลจนวนครบ 1 รอบ (คนถัดไปทั้ง 3 คนเอาไปเกิดได้ คนทิ้งเสียหมด)', () => {
  for (const wait of [0, 1, 2]) assert.deepEqual(peeAfter(wait), [['A', 'ปี้ สเปโต (H2)', -3]], `ผ่านไป ${wait} คน`);
});
test('ปี้หมดอายุ: วนครบรอบแล้วไม่มีใครเกิด → ไม่คิดค่าปี้ ไม่ว่าใครเอาไปใช้', () => {
  assert.deepEqual(peeAfter(3), []); // กลับมาถึง A เอง
  assert.deepEqual(peeAfter(4), []); // เลยไปถึง B รอบใหม่
});
// สเปโตอยู่ในมือคนเก็บ: กองมี 2♥ → A ทิ้ง 2♠ → ผ่านไป wait คน → คนถัดไปมี 2♣
function handSpetoAfter(wait) {
  const s = startRound({ playerIds: P });
  s.headId = 'X0'; s.discard = cs('H2'); s.events = [];
  s.phase = 'ACTION'; s.currentSeat = 0; s.turnNo = 1;
  s.hands.A = cs('S2', 'S6'); discard(s, 'A', 'S2');
  const junk = ['D8', 'CJ', 'S10', 'HK'];
  for (let i = 0; i < wait; i++) {
    const pid = P[(1 + i) % 4];
    s.hands[pid] = cs(junk[i], 'S7'); drawStock(s, pid); discard(s, pid, junk[i]);
  }
  const taker = P[(1 + wait) % 4];
  s.hands[taker] = cs('C2', 'H5', 'SK');
  pickDiscard(s, taker, 0, { meldCardIds: ['S2', 'C2'] });
  return s.events.filter((e) => e.type === 'PEE').map((e) => e.by);
}
test('ปี้สเปโตจากมือคนเก็บ: มีอายุ 1 รอบเหมือนปี้อื่น', () => {
  for (const wait of [0, 1, 2]) assert.deepEqual(handSpetoAfter(wait), ['A'], `ผ่านไป ${wait} คน`);
  assert.deepEqual(handSpetoAfter(3), []);
  assert.deepEqual(handSpetoAfter(4), []);
});
test('ปี้สเปโต: เก็บใบลึกกว่า แล้วเอาใบที่ติดมือมาเกิดกับสเปโตในตาเดียวกัน → ยังปี้', () => {
  const s = startRound({ playerIds: P });
  s.headId = 'X0'; s.discard = cs('S9', 'H2'); s.events = [];
  s.phase = 'ACTION'; s.currentSeat = 1; s.turnNo = 1;
  s.hands.B = cs('S2', 'S5');
  discard(s, 'B', 'S2');
  s.hands.C = cs('S10', 'SJ', 'C2', 'H5', 'D7');
  pickDiscard(s, 'C', 0, { meldCardIds: ['S10', 'SJ'] });
  meld(s, 'C', ['H2', 'S2', 'C2']);
  assert.deepEqual(s.events.filter((e) => e.type === 'PEE').map((e) => [e.by, e.note]), [['B', 'ปี้ สเปโต (S2)']]);
  assert.ok(isZeroSum(totals(s)));
});

// ขุดใบลึกกว่าไปเกิด แล้วใบที่ติดมือลงต่อในตาเดียวกัน
function peeLater({ nextTurn = false, twoFromHand = false } = {}) {
  const s = startRound({ playerIds: P });
  s.headId = 'X0'; s.discard = cs('S9', 'C2'); s.events = [];
  s.phase = 'ACTION'; s.currentSeat = 1; s.turnNo = 1;
  s.hands.B = cs('H2', 'S5');
  discard(s, 'B', 'H2');
  s.hands.C = cs('S10', 'SJ', 'D2', 'H5', 'D7', 'S2');
  pickDiscard(s, 'C', 0, { meldCardIds: ['S10', 'SJ'] });
  if (nextTurn) { s.turnNo += 4; }
  meld(s, 'C', twoFromHand ? ['C2', 'D2', 'S2'] : ['C2', 'H2', 'D2']);
  assert.ok(isZeroSum(totals(s)));
  return s.events.filter((e) => e.type === 'PEE').map((e) => [e.by, e.note]);
}
test('ปี้: ใบที่ขุดติดมือแล้วลงต่อในตาเดียวกัน (มือเดิมใบเดียว) → โดน', () => {
  assert.deepEqual(peeLater(), [['B', 'ปี้ สเปโต (H2)']]);
});
test('ไม่ปี้: ใบที่ติดมือเก็บไว้ลงตาหลัง นับเป็นไพ่ในมือแล้ว', () => {
  assert.deepEqual(peeLater({ nextTurn: true }), []);
});
test('ไม่ปี้: ขุดใบพิเศษติดมือแล้วลงต่อด้วยไพ่ในมือเดิม 2 ใบ', () => {
  assert.deepEqual(peeLater({ twoFromHand: true }), []);
});
test('โง่: B ทิ้ง → C เก็บไปน็อค (ปกติ) → B จ่ายแทนทั้งวง −6, A/D = 0, วนทิศ', () => {
  const s = startRound({ playerIds: P });
  s.headId = 'X0';
  // B ทิ้ง S9 ตา 4 (ไม่ใช่ต้นรอบ → ไม่ชนมืด)
  s.phase = 'ACTION'; s.currentSeat = 1; s.turnNo = 4; s.direction = 1;
  s.hands.B = cs('S9', 'S5'); discard(s, 'B', 'S9'); // → C ตา 5
  assert.equal(s.currentSeat, 2);
  // C เก็บ S9 ไปเกิดตอง 9 แล้วเหลือใบปิด 1 → น็อค
  s.melds = [{ id: 'm1', type: 'RUN', ownerId: 'C', cards: cs('H4','H5','H6').map((x)=>({card:x,placedBy:'C'})) }];
  s.playerStates.C = { hasMelded: true, firstMeldTurn: 2 };
  s.hands.C = cs('H9', 'D9', 'SK');             // เกิด 9 ใช้ S9 + H9,D9, เหลือ SK ปิด
  pickDiscard(s, 'C', s.discard.length - 1, { meldCardIds: ['H9', 'D9'] });
  assert.equal(s.hands.C.length, 1);
  s.hands.A = cs('S2'); s.playerStates.A = { hasMelded: true, firstMeldTurn: 1 };
  s.hands.D = cs('S3'); s.playerStates.D = { hasMelded: true, firstMeldTurn: 1 };
  knock(s, 'C', 'SK', () => 0);
  const ev = s.events.find((e) => e.type === 'KNOCK_NGOH');
  assert.ok(ev, 'ต้องเป็นโง่ (KNOCK_NGOH)');
  assert.match(ev.note, /^โง่ /);
  const t = totals(s);
  assert.equal(t.C, 6); assert.equal(t.B, -6);
  assert.equal(t.A ?? 0, 0); assert.equal(t.D ?? 0, 0); // A/D ไม่เสีย
  assert.equal(s.direction, -1);               // วนทิศ
  assert.ok(isZeroSum(t));
});

test('โง่ + ใบปิดพิเศษ: โบนัสใบปิดคิดแยกซ้อน (คนอื่นทุกคนรวมคนโง่ −1, คนน็อค +3)', () => {
  const s = startRound({ playerIds: P });
  s.headId = 'X0';
  s.phase = 'ACTION'; s.currentSeat = 1; s.turnNo = 4; s.direction = 1;
  s.hands.B = cs('S9', 'S5'); discard(s, 'B', 'S9'); // B ทิ้ง S9 → C
  s.playerStates.C = { hasMelded: true, firstMeldTurn: 2 }; // เกิดมาก่อน → ไม่มืด
  s.hands.C = cs('H9', 'D9', 'C2');                  // เกิด 9 ใช้ S9+H9,D9 เหลือ C2 (สเปโต=ใบปิดพิเศษ)
  pickDiscard(s, 'C', s.discard.length - 1, { meldCardIds: ['H9', 'D9'] });
  assert.equal(s.hands.C.length, 1);
  s.hands.A = cs('S2'); s.playerStates.A = { hasMelded: true, firstMeldTurn: 1 };
  s.hands.D = cs('S3'); s.playerStates.D = { hasMelded: true, firstMeldTurn: 1 };
  knock(s, 'C', 'C2', () => 0);
  assert.ok(s.events.some((e) => e.type === 'KNOCK_NGOH'));
  assert.ok(s.events.some((e) => e.type === 'CLOSE_CARD')); // ใบปิดพิเศษคิดแยก
  const t = totals(s);
  // โง่: C+6/B−6 · ใบปิด: C+3, B/A/D −1 → C=9, B=−7, A=−1, D=−1
  assert.equal(t.C, 9); assert.equal(t.B, -7);
  assert.equal(t.A, -1); assert.equal(t.D, -1);
  assert.ok(isZeroSum(t));
});

test('โง่มืดจนชนมืด: น็อคมืดตั้งแต่ต้นรอบ → ×4 = −24', () => {
  const s = startRound({ playerIds: P });
  s.headId = 'X0';
  s.phase = 'ACTION'; s.currentSeat = 1; s.turnNo = 2; // ต้นรอบ (≤4)
  s.hands.B = cs('S9', 'S5'); discard(s, 'B', 'S9');   // → C ตา 3
  // C เกิดครั้งแรกตานี้ (มืด) ด้วยการเก็บกอง แล้วน็อค
  s.hands.C = cs('H9', 'D9', 'SK');
  pickDiscard(s, 'C', s.discard.length - 1, { meldCardIds: ['H9', 'D9'] });
  // playerStates.C.firstMeldTurn ถูกตั้ง = turnNo ปัจจุบัน (3) จาก placeMeld → มืด
  s.hands.A = cs('S2'); s.playerStates.A = { hasMelded: true, firstMeldTurn: 1 };
  s.hands.D = cs('S3'); s.playerStates.D = { hasMelded: true, firstMeldTurn: 1 };
  knock(s, 'C', 'SK', () => 0);
  const ev = s.events.find((e) => e.type === 'KNOCK_NGOH');
  assert.ok(ev); assert.match(ev.note, /ชนมืด/);
  const t = totals(s);
  assert.equal(t.C, 24); assert.equal(t.B, -24);
  assert.ok(isZeroSum(t));
});

// เคสจากหน้าจอจริง: เจ๊เกียวเสียน้อย 1 + คนมืด 3 + คนโง่ 3 = 7
function ngohRound({ darkIds = [], turnNo = 4 } = {}) {
  const s = startRound({ playerIds: P });
  s.headId = 'X0';
  s.phase = 'ACTION'; s.currentSeat = 1; s.turnNo = turnNo; s.direction = 1;
  s.hands.B = cs('S9', 'S5'); discard(s, 'B', 'S9');
  if (turnNo > 4) s.playerStates.C = { hasMelded: true, firstMeldTurn: 2 };
  s.hands.C = cs('H9', 'D9', 'SK');
  pickDiscard(s, 'C', s.discard.length - 1, { meldCardIds: ['H9', 'D9'] });
  for (const [id, card] of [['A', 'S2'], ['B', 'S5'], ['D', 'S3']]) {
    s.hands[id] = cs(card);
    s.playerStates[id] = darkIds.includes(id) ? { hasMelded: false } : { hasMelded: true, firstMeldTurn: 1 };
  }
  knock(s, 'C', 'SK', () => 0);
  return s;
}

test('โง่ + คนมืดอื่น 1 คน → คนโง่จ่าย 7, คนมืดไม่เสีย', () => {
  const s = ngohRound({ darkIds: ['A'], turnNo: 8 });
  const ev = s.events.find((e) => e.type === 'KNOCK_NGOH');
  assert.deepEqual(totals(s), { C: 7, B: -7 });
  assert.deepEqual(ev.shares, { D: 1, A: 3, B: 3 });
  assert.equal(ev.mult, 1);
});

test('โง่ + คนมืดอื่น 2 คน → คนโง่จ่าย 9', () => {
  assert.deepEqual(totals(ngohRound({ darkIds: ['A', 'D'], turnNo: 8 })), { C: 9, B: -9 });
});

test('โง่มืดจนชนมืด + คนมืดอื่น 1 คน → 7 × 4 = 28', () => {
  const s = ngohRound({ darkIds: ['A'], turnNo: 2 });
  assert.deepEqual(totals(s), { C: 28, B: -28 });
  assert.equal(s.events.find((e) => e.type === 'KNOCK_NGOH').mult, 4);
});

test('ไม่โง่: น็อคด้วยการจั่วกอง (ไม่ได้เก็บกองทิ้งสด) → placement ปกติ', () => {
  const s = startRound({ playerIds: P });
  s.phase = 'ACTION'; s.currentSeat = 0; s.turnNo = 3; s.headId = 'D9';
  s.melds = [
    { id: 'm1', type: 'RUN', ownerId: 'A', cards: cs('S4','S5','S6').map((x)=>({card:x,placedBy:'A'})) },
    { id: 'm2', type: 'SET', ownerId: 'A', cards: cs('H7','D7','C7').map((x)=>({card:x,placedBy:'A'})) },
  ];
  s.hands.A = cs('SK'); s.playerStates.A = { hasMelded: true, firstMeldTurn: 1 };
  s.hands.B = cs('S2','H3'); s.playerStates.B = { hasMelded: true, firstMeldTurn: 1 };
  s.hands.C = cs('SA'); s.playerStates.C = { hasMelded: true, firstMeldTurn: 1 };
  s.hands.D = cs('DK'); s.playerStates.D = { hasMelded: true, firstMeldTurn: 1 };
  knock(s, 'A', 'SK', () => 0);
  drawLots(s);
  assert.ok(s.events.some((e) => e.type === 'KNOCK'));
  assert.ok(!s.events.some((e) => e.type === 'KNOCK_NGOH'));
});

test('knock: น็อคสำเร็จ → ผู้ชนะ + จบรอบ + zero-sum + มี event KNOCK', () => {
  const s = startRound({ playerIds: P });
  // จัดฉากน็อค: A เกิด 2 ชุด (6 ใบ) เหลือใบปิด 1
  s.phase = 'ACTION'; s.currentSeat = 0; s.turnNo = 3; s.headId = 'D9';
  s.melds = [
    { id: 'm1', type: 'RUN', ownerId: 'A', cards: cs('S4', 'S5', 'S6').map((x) => ({ card: x, placedBy: 'A' })) },
    { id: 'm2', type: 'SET', ownerId: 'A', cards: cs('H7', 'D7', 'C7').map((x) => ({ card: x, placedBy: 'A' })) },
  ];
  s.hands.A = cs('SK');                       // ใบปิด
  s.playerStates.A = { hasMelded: true, firstMeldTurn: 1 };
  s.hands.B = cs('S2', 'H3'); s.playerStates.B = { hasMelded: true, firstMeldTurn: 1 };
  s.hands.C = cs('SA'); s.playerStates.C = { hasMelded: true, firstMeldTurn: 1 };
  s.hands.D = cs('SQ', 'DK'); s.playerStates.D = { hasMelded: false, firstMeldTurn: null }; // มืด + ถือ SQ(สเปโต)

  knock(s, 'A', 'SK', () => 0);
  assert.equal(s.status, 'ENDED');
  assert.equal(s.winnerId, 'A');
  assert.ok(s.events.some((e) => e.type === 'KNOCK'));
  assert.ok(s.events.some((e) => e.type === 'AM_SPETO')); // D อม SQ
  assert.ok(isZeroSum(totals(s)));            // เงินสมดุล
  assert.ok(totals(s).A > 0);                 // ผู้ชนะได้คะแนนบวก
});

test('ตาสุดท้าย: ทิ้งใบจั่วสุดท้าย → คนถัดไปเข้าตาสุดท้าย (จั่วไม่ได้)', () => {
  const s = startRound({ playerIds: P });
  s.headId = 'X0'; s.phase = 'DRAW'; s.currentSeat = 0; s.turnNo = 9;
  s.stock = cs('S5');                            // เหลือใบจั่วใบเดียว
  s.hands.A = cs('H2', 'H3', 'SK');
  drawStock(s, 'A');                             // A จั่วใบสุดท้าย → กองหมด
  assert.equal(s.stock.length, 0);
  assert.equal(s.lastTurn, false);               // A ยังเล่นตาปกติ
  discard(s, 'A', 'SK');                         // A ทิ้ง (ไม่น็อค) → B เข้าตาสุดท้าย
  assert.equal(s.lastTurn, true);
  assert.equal(s.currentSeat, 1);
  const acts = allowedActions(s, 'B');
  assert.ok(!acts.includes('DRAW_STOCK'));       // จั่วไม่ได้
  assert.ok(acts.includes('PICK_DISCARD') && acts.includes('PASS'));
});

test('ตาสุดท้าย: จั่วไม่ได้ + ผ่าน → จบรอบ จัดอันดับแต้มสุทธิ (zero-sum)', () => {
  const s = startRound({ playerIds: P });
  s.headId = 'X0'; s.phase = 'DRAW'; s.currentSeat = 1; s.turnNo = 10;
  s.stock = []; s.lastTurn = true;
  s.melds = [{ id: 'm1', type: 'SET', ownerId: 'B', cards: cs('S7','H7','D7').map((x)=>({card:x,placedBy:'B'})) }];
  s.playerStates.B = { hasMelded: true, firstMeldTurn: 3 };
  s.hands.A = cs('SK'); s.hands.B = cs('S6'); s.hands.C = cs('SQ','SJ'); s.hands.D = cs('S8');
  ['A','C','D'].forEach((id) => { s.playerStates[id] = { hasMelded: false, firstMeldTurn: null }; });
  assert.deepEqual(allowedActions(s, 'B'), ['PICK_DISCARD', 'PASS']);
  assert.throws(() => drawStock(s, 'B'), /กองจั่วหมด/);
  passTurn(s, 'B');
  assert.equal(s.status, 'ENDED');
  assert.ok(s.events.some((e) => e.type === 'STOCK_OUT'));
  assert.ok(isZeroSum(totals(s)));
});

test('ตาสุดท้าย: เก็บกอง+น็อค → จบแบบมีคนน็อค (เป็นโง่ เพราะเก็บไพ่สด)', () => {
  const s = startRound({ playerIds: P });
  s.headId = 'X0'; s.phase = 'DRAW'; s.currentSeat = 2; s.turnNo = 11;
  s.stock = []; s.lastTurn = true;
  s.discard = cs('H3', 'S9'); s.discardInfo = { S9: { by: 'B', turnNo: 10 } }; // B ทิ้ง S9 ตาที่แล้ว
  s.melds = [{ id: 'm1', type: 'RUN', ownerId: 'C', cards: cs('H4','H5','H6').map((x)=>({card:x,placedBy:'C'})) }];
  s.playerStates.C = { hasMelded: true, firstMeldTurn: 5 };
  s.hands.C = cs('H9', 'D9', 'SK');
  pickDiscard(s, 'C', s.discard.length - 1, { meldCardIds: ['H9', 'D9'] }); // เก็บ S9 เกิดตอง 9
  assert.equal(s.hands.C.length, 1);
  ['A','B','D'].forEach((id) => { s.hands[id] = cs('S2'); s.playerStates[id] = { hasMelded: true, firstMeldTurn: 1 }; });
  knock(s, 'C', 'SK', () => 0);
  assert.equal(s.status, 'ENDED');
  assert.ok(s.events.some((e) => e.type === 'KNOCK_NGOH')); // เก็บไพ่สดน็อค = โง่
  assert.ok(isZeroSum(totals(s)));
});

test('ตาสุดท้าย: เก็บกองแล้วทิ้ง (ไม่น็อค) → จบรอบทันที', () => {
  const s = startRound({ playerIds: P });
  s.headId = 'X0'; s.phase = 'DRAW'; s.currentSeat = 1; s.turnNo = 12;
  s.stock = []; s.lastTurn = true;
  s.discard = cs('H3', 'S9'); s.discardInfo = { S9: { by: 'A', turnNo: 11 } };
  s.hands.B = cs('H9', 'D9', 'SK', 'SA'); s.playerStates.B = { hasMelded: false, firstMeldTurn: null };
  pickDiscard(s, 'B', s.discard.length - 1, { meldCardIds: ['H9', 'D9'] }); // เกิด 9 เหลือ SK,SA
  assert.equal(s.phase, 'ACTION');
  ['A','C','D'].forEach((id) => { s.hands[id] = cs('S2'); s.playerStates[id] = { hasMelded: true, firstMeldTurn: 1 }; });
  discard(s, 'B', 'SK');                          // ทิ้ง (ไม่น็อค) → จบรอบ
  drawLots(s);                                    // A C D แต้มเท่ากัน
  assert.equal(s.status, 'ENDED');
  assert.ok(s.events.some((e) => e.type === 'STOCK_OUT'));
  assert.ok(isZeroSum(totals(s)));
});

test('กองหมด: คนจั่วใบสุดท้ายเริ่มรอบถัดไป · มีคนน็อคในตาสุดท้าย คนน็อคเริ่ม', () => {
  const lastDraw = () => {
    const s = startRound({ playerIds: P });
    s.headId = 'X0'; s.phase = 'DRAW'; s.currentSeat = 0; s.turnNo = 9;
    s.stock = cs('D9');
    s.hands.A = cs('H2', 'S9');
    s.hands.B = cs('H9', 'C9', 'SK'); s.playerStates.B = { hasMelded: true, firstMeldTurn: 1 };
    s.melds = [{ id: 'm1', type: 'RUN', ownerId: 'B', cards: cs('D5', 'D6', 'D7').map((x) => ({ card: x, placedBy: 'B' })) }];
    drawStock(s, 'A'); discard(s, 'A', 'S9');
    return s;
  };
  const passed = lastDraw();
  passTurn(passed, 'B', () => 0);
  assert.equal(passed.winnerId, 'B');          // คนชนะรอบไม่ใช่คนจั่วใบสุดท้าย
  assert.equal(nextDealerSeat(passed), 0);
  const knocked = lastDraw();
  pickDiscard(knocked, 'B', knocked.discard.length - 1, { meldCardIds: ['H9', 'C9'] });
  knock(knocked, 'B', 'SK', () => 0);
  assert.equal(nextDealerSeat(knocked), 1);
});

test('คนเริ่มรอบถัดไป = คนน็อค ไม่ขึ้นกับทิศเล่น', () => {
  const s = startRound({ playerIds: P, dealerSeat: 0 });
  for (const direction of [1, -1]) {
    P.forEach((id, seat) => assert.equal(nextDealerSeat({ ...s, direction, winnerId: id }), seat));
  }
});

test('startRound รับ direction (วนทิศคงอยู่ข้ามรอบ)', () => {
  const s = startRound({ playerIds: P, dealerSeat: 1, direction: -1 });
  assert.equal(s.direction, -1);
  s.phase = 'ACTION'; s.currentSeat = 1; s.hands.B = cs('H2', 'H3', 'SK');
  discard(s, 'B', 'SK');
  assert.equal(s.currentSeat, 0);                // เล่นทวน: 1 + (−1) = 0
});

test('กองหมด: ผู้ชนะถือสเปโต(ไม่ได้เกิด) → เสียค่าอมด้วย (ไม่ยกเว้นผู้ชนะ)', () => {
  const s = startRound({ playerIds: P });
  s.headId = 'X0'; s.phase = 'DRAW'; s.currentSeat = 1; s.turnNo = 15; s.stock = []; s.lastTurn = true;
  s.melds = [{ id: 'm1', type: 'RUN', ownerId: 'B',
    cards: cs('S3','S4','S5','S6','S7','S8','S9').map((x) => ({ card: x, placedBy: 'B' })) }];
  s.playerStates.B = { hasMelded: true, firstMeldTurn: 3, hasPlayed: true, shownSpeto: false };
  s.hands.B = cs('C2');                           // ถือสเปโต C2 (net = 35 − 50 = −15)
  ['A','C','D'].forEach((id) => {
    s.hands[id] = cs('SA','SK','S10');            // net −35 (ไม่มีสเปโต)
    s.playerStates[id] = { hasMelded: false, firstMeldTurn: null, hasPlayed: true, shownSpeto: false };
  });
  passTurn(s, 'B', () => 0);
  assert.equal(s.winnerId, 'B');                  // แต้มสูงสุด
  const am = s.events.filter((e) => e.type === 'AM_SPETO');
  assert.equal(am.length, 1); assert.equal(am[0].by, 'B'); // ผู้ชนะถือสเปโต → เสียอม
  assert.ok(isZeroSum(totals(s)));
});

test('กองหมด: แต้มเท่ากัน → เลือกการ์ดหาผู้ชนะ', () => {
  const mk = () => {
    const s = startRound({ playerIds: P });
    s.headId = 'X0'; s.phase = 'DRAW'; s.currentSeat = 0; s.turnNo = 15; s.stock = []; s.lastTurn = true;
    P.forEach((id) => {
      s.hands[id] = cs('S5');                      // ทุกคน net เท่ากัน (−5)
      s.playerStates[id] = { hasMelded: true, firstMeldTurn: 1, hasPlayed: true, shownSpeto: false };
    });
    return s;
  };
  const a = mk(); passTurn(a, 'A', () => 0.9);
  const b = mk(); passTurn(b, 'A', () => 0.1);
  assert.equal(a.status, 'LOTS'); assert.equal(a.winnerId, null);
  drawLots(a); drawLots(b);
  assert.ok(isZeroSum(totals(a))); assert.ok(isZeroSum(totals(b)));
  assert.ok(a.winnerId && b.winnerId);            // มีผู้ชนะเสมอ
});

test('knock type: น็อคมืด (เกิดครั้งแรกตานี้) + น็อคสี (ดอกเดียวล้วน)', () => {
  const s = startRound({ playerIds: P });
  s.phase = 'ACTION'; s.currentSeat = 0; s.turnNo = 5; s.headId = 'D9';
  // A เกิดทั้งหมดเป็นโพดำล้วน ในตานี้ (turn 5) = มืด + สี
  s.melds = [
    { id: 'm1', type: 'RUN', ownerId: 'A', cards: cs('S4', 'S5', 'S6').map((x) => ({ card: x, placedBy: 'A' })) },
    { id: 'm2', type: 'RUN', ownerId: 'A', cards: cs('S8', 'S9', 'S10').map((x) => ({ card: x, placedBy: 'A' })) },
  ];
  s.hands.A = cs('SK');
  s.playerStates.A = { hasMelded: true, firstMeldTurn: 5 }; // เกิดครั้งแรกตานี้ = มืด
  ['B', 'C', 'D'].forEach((id) => { s.hands[id] = cs('H3'); s.playerStates[id] = { hasMelded: false, firstMeldTurn: null }; });

  knock(s, 'A', 'SK', () => 0);
  const ev = s.events.find((e) => e.type === 'KNOCK');
  assert.match(ev.note, /darkColor/);         // มืด + สี → มืดสี
  assert.ok(isZeroSum(totals(s)));
});

// โง่: หยิบใบที่คนก่อนหน้าเพิ่งทิ้งใบเดียวไปเกิด (เจ้าของเคาะ 2026-12-28)
// กองมี H5 แล้ว A ทิ้ง last → B (ตา turnNo) เลือกหยิบใบบนสุด (top) หรือขุด H5 (dig)
function digRound({ last = 'S9', hand, turnNo = 6, dark = false }) {
  const s = startRound({ playerIds: P });
  s.headId = 'X0';
  s.discard = cs('X0', 'H5');
  s.discardInfo = { H5: { by: 'C', turnNo: 1 } };
  s.melds = [{ id: 't0', type: 'SET', ownerId: 'D', cards: cs('H9', 'D9', 'C9').map((x) => ({ card: x, placedBy: 'D' })) }];
  for (const id of ['A', 'C', 'D']) { s.hands[id] = cs('S2'); s.playerStates[id] = { hasMelded: true, firstMeldTurn: 1 }; }
  s.playerStates.B = { hasMelded: !dark, firstMeldTurn: dark ? null : 1 };
  s.phase = 'ACTION'; s.currentSeat = 0; s.turnNo = turnNo - 1;
  s.hands.A = cs(last, 'S3'); discard(s, 'A', last);
  s.events = []; // ตัดโทษตอนทิ้งออก ดูเฉพาะผลน็อค
  s.hands.B = cs(...hand);
  return s;
}
const dig = (s, ...ids) => pickDiscard(s, 'B', 1, { meldCardIds: ids });
const top = (s, ...ids) => pickDiscard(s, 'B', s.discard.length - 1, { meldCardIds: ids });
const assertFool = (s) => {
  assert.ok(s.events.some((e) => e.type === 'KNOCK_NGOH'));
  assert.equal(s.direction, -1);
  assert.ok(isZeroSum(totals(s)));
};
const assertNormalKnock = (s) => {
  drawLots(s); // คนอื่นถือไพ่เท่ากันหมดในฉากนี้
  assert.ok(s.events.some((e) => e.type === 'KNOCK'));
  assert.ok(!s.events.some((e) => e.type === 'KNOCK_NGOH'));
  assert.equal(s.direction, 1);
  assert.ok(isZeroSum(totals(s)));
};

test('โง่: หยิบใบที่เพิ่งทิ้งใบเดียว ลง 6-7-8 ปิดด้วยใบอื่น', () => {
  const s = digRound({ last: 'H8', hand: ['H6', 'H7', 'SK'] });
  top(s, 'H6', 'H7');
  knock(s, 'B', 'SK', () => 0);
  assertFool(s);
});

test('ไม่โง่: ขุดใบลึก ลง 5-6-7-8 แม้ใบที่เพิ่งทิ้งอยู่ในชุด', () => {
  const s = digRound({ last: 'H8', hand: ['H6', 'H7', 'SK'] });
  dig(s, 'H6', 'H7', 'H8');
  knock(s, 'B', 'SK', () => 0);
  assertNormalKnock(s);
});

test('ไม่โง่: ขุดใบลึก ลง 5-6-7 โดยใบที่เพิ่งทิ้งคือ 6', () => {
  const s = digRound({ last: 'H6', hand: ['H7', 'SK'] });
  dig(s, 'H6', 'H7');
  knock(s, 'B', 'SK', () => 0);
  assertNormalKnock(s);
});

test('ไม่โง่: ขุดใบลึกได้ตอง ใบที่เพิ่งทิ้งอยู่ในตอง', () => {
  const s = digRound({ last: 'S5', hand: ['D5', 'SK'] });
  dig(s, 'D5', 'S5');
  knock(s, 'B', 'SK', () => 0);
  assertNormalKnock(s);
});

test('ไม่โง่: ใบที่เพิ่งทิ้งแค่ติดมือ แล้วใช้เป็นใบปิด', () => {
  const s = digRound({ hand: ['H6', 'H7'] });
  dig(s, 'H6', 'H7');
  knock(s, 'B', 'S9', () => 0);
  assertNormalKnock(s);
});

test('ไม่โง่: ใบที่ติดมือลงแยกเป็นอีกชุด', () => {
  const s = digRound({ hand: ['H6', 'H7', 'S7', 'S8', 'SK'] });
  dig(s, 'H6', 'H7');
  meld(s, 'B', ['S7', 'S8', 'S9']);
  knock(s, 'B', 'SK', () => 0);
  assertNormalKnock(s);
});

test('ไม่โง่: ใบที่ติดมือฝากเข้าชุดคนอื่น', () => {
  const s = digRound({ last: 'S9', hand: ['H6', 'H7', 'SK'] });
  dig(s, 'H6', 'H7');
  layoff(s, 'B', 'S9', 't0');
  knock(s, 'B', 'SK', () => 0);
  assertNormalKnock(s);
});

test('ไม่โง่: ลง 5-6-7 ก่อน แล้วฝากใบที่ติดมือต่อชุดตัวเอง', () => {
  const s = digRound({ last: 'H8', hand: ['H6', 'H7', 'SK'] });
  dig(s, 'H6', 'H7');
  layoff(s, 'B', 'H8', s.melds.at(-1).id);
  knock(s, 'B', 'SK', () => 0);
  assertNormalKnock(s);
});

test('ไม่โง่: น็อคมืดต้นรอบ ใบที่เพิ่งทิ้งเป็นใบปิด → น็อคมืดปกติ ไม่ใช่โง่มืดจนชนมืด', () => {
  const s = digRound({ hand: ['H6', 'H7'], turnNo: 3, dark: true });
  dig(s, 'H6', 'H7');
  knock(s, 'B', 'S9', () => 0);
  assertNormalKnock(s);
  assert.equal(s.events.find((e) => e.type === 'KNOCK').note, 'น็อค (darkColor)');
});

test('ไม่โง่: เกิดด้วยใบของคนก่อนๆ ใบที่คนก่อนหน้าทิ้งแค่ติดมือ → ไม่มีใครโง่', () => {
  const s = startRound({ playerIds: P });
  s.headId = 'X0';
  s.discard = cs('X0', 'S9', 'SK'); // A ทิ้ง S9 (ตา 5) · B ทิ้ง SK (ตา 6) · C ตา 7
  s.discardInfo = { S9: { by: 'A', turnNo: 5 }, SK: { by: 'B', turnNo: 6 } };
  s.phase = 'DRAW'; s.currentSeat = 2; s.turnNo = 7;
  s.melds = [{ id: 't0', type: 'RUN', ownerId: 'C', cards: cs('D5', 'D6', 'D7').map((x) => ({ card: x, placedBy: 'C' })) }];
  for (const id of ['A', 'B', 'D']) { s.hands[id] = cs('S2'); s.playerStates[id] = { hasMelded: true, firstMeldTurn: 1 }; }
  s.playerStates.C = { hasMelded: true, firstMeldTurn: 1 };
  s.hands.C = cs('H9', 'D9');
  pickDiscard(s, 'C', 1, { meldCardIds: ['H9', 'D9'] });
  knock(s, 'C', 'SK', () => 0);
  assertNormalKnock(s);
});
