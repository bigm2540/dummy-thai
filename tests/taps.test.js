// กันแตะเบิ้ล: แตะ "ย้อน" หรือ "เกิด" รัวแค่ไหนก็ต้องไม่จั่ว ไม่จบรอบ ไม่น็อค
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createTapGuard, createStepGuard, SWAP_MS, STEP_MS, SPOT_MS } from '../client/js/taps.js';
import { foldOwn } from '../client/js/cues.js';

const mk = () => { let t = 1000; const g = createTapGuard(() => t); return { g, go: (ms) => { t += ms; } }; };
const DRAFT = ['undo', 'meld', 'layoff', 'discard'];

for (const final of ['draw', 'pass']) test(`ย้อนก้าวสุดท้ายแล้วแตะรัวต่อ ไม่โดน ${final} จนกว่าจะหยุดแตะ`, () => {
  const { g, go } = mk(); g.seen([final, 'pick']); g.tap('pick'); g.seen(DRAFT); go(SWAP_MS);
  assert.equal(g.tap('undo'), true); g.seen([final, 'pick']);
  for (let i = 0; i < 30; i++) { go(i % 2 ? 120 : 700); assert.equal(g.tap(final), false, `ครั้งที่ ${i}`); g.seen([final, 'pick']); }
  go(SWAP_MS); assert.equal(g.tap(final), true);
});
test('ย้อนรัวหลายก้าวไม่สะดุด', () => {
  const { g, go } = mk(); g.seen(DRAFT);
  for (let i = 0; i < 4; i++) { assert.equal(g.tap('undo'), true); g.seen(i === 1 ? ['undo', 'meld'] : DRAFT); go(100); }
});
test('แตะเกิดซ้ำแล้วเหลือใบเดียว ไม่โดนน็อคหรือย้อน', () => {
  const { g, go } = mk(); g.seen(DRAFT); go(SWAP_MS); g.tap('meld'); g.seen(['undo', 'knock']); go(150);
  assert.equal(g.tap('knock'), false); go(150); assert.equal(g.tap('undo'), false); go(SWAP_MS); assert.equal(g.tap('knock'), true);
});
test('เกิดจากกองแล้วรีบแตะย้อนทุกครึ่งวินาที: ย้อนได้เมื่อครบเวลา ไม่ถูกยืดออกไป และไม่ไปโดนจั่ว', () => {
  const { g, go } = mk(); g.seen(['draw', 'pick']); g.tap('pick'); g.seen(DRAFT);
  go(400); assert.equal(g.tap('undo'), false); go(500); assert.equal(g.tap('undo'), true); g.seen(['draw', 'pick']);
  for (let i = 0; i < 10; i++) { go(500); assert.equal(g.tap('draw'), false); }
});
test('คนเล่นเร็วไม่สะดุด: ถึงตาแล้วจั่วได้ทันที และจั่วแล้วทิ้งได้ทันที', () => {
  const { g, go } = mk(); g.seen(['draw', 'pick']); g.tap('draw'); g.seen(['meld', 'layoff', 'discard']); go(50); assert.equal(g.tap('discard'), true);
  g.seen([]); go(100); g.seen(['draw', 'pick']); assert.equal(g.tap('draw'), true);
});
test('รวมโบนัสของคนที่เพิ่งลงเป็นป้ายเดียว พร้อมผลต่อเรา แต่ปี้กับทิ้งเต็มยังแยกป้าย', () => {
  const pay = (p, q) => [{ id: 'p', amount: p }, { id: 'me', amount: q }];
  const a = { type: 'HEAD_MELD', by: 'p', deltas: pay(9, -3) }; const b = { type: 'SPETO_LAYOFF_SELF', by: 'p', deltas: pay(9, -3) };
  const pee = { type: 'PEE', by: 'me', deltas: pay(3, -9) }; const full = { type: 'TING_FULL', by: 'p', deltas: pay(-9, 3) };
  assert.deepEqual(foldOwn([a, pee, b, full], 'p', 'me'), { own: [a, b], rest: [pee, full], total: 18, mine: -6 });
});
test('แตะ "ไปต่อ" ซ้ำช้าๆ ไม่ไปโดนปุ่มของหน้าถัดไป และปุ่มอื่นไม่ถูกกัน', () => {
  let t = 0; const g = createStepGuard(() => t); g.step();
  for (let i = 0; i < 6; i++) { t += 550; for (const n of ['next', 'end', 'endnow', 'goneend', 'ready', 'cont', 'lot']) assert.equal(g.soon(n), true, `${n} ครั้งที่ ${i}`); }
  assert.equal(g.soon('sound'), false); t += STEP_MS; assert.equal(g.soon('end'), false);
});
test('แตะซ้ำจุดเดิมทุก 1 วินาที ไม่ไปโดนปุ่มจบแมตช์ แจกรอบใหม่ หรือแชท', () => {
  let t = 0; const g = createStepGuard(() => t); g.tap(250, 800); g.step();
  for (let i = 0; i < 6; i++) { t += 1000; for (const n of ['end', 'endnow', 'goneend', 'next', 'emotes']) assert.equal(g.soon(n, 262, 790), true, `${n} ครั้งที่ ${i}`); }
  assert.equal(g.soon('end', 100, 800), false); // ปุ่มคนละจุดกดได้ปกติ
  assert.equal(g.soon('sound', 250, 800), false);
  t += SPOT_MS; assert.equal(g.soon('end', 250, 800), false); // หยุดแตะแล้วกดได้
});
test('เปลี่ยนหน้าโดยไม่ได้แตะ หรือกดด้วยคีย์บอร์ด: ไม่กันตามจุด', () => {
  let t = 0; const g = createStepGuard(() => t); g.tap(250, 800); t += SPOT_MS; g.step(); t += STEP_MS;
  assert.equal(g.soon('end', 250, 800), false);
  g.tap(0, 0); g.step(); t += STEP_MS; assert.equal(g.soon('end', 0, 0), false);
});
test('การ์ดคว่ำ: แตะรัวตั้งแต่หน้าขึ้น ใบต้องติดเมื่อครบช่วงกัน', () => {
  let t = 0; const g = createStepGuard(() => t); g.step();
  t = 100; assert.equal(g.soon('lot'), true); t = 700; assert.equal(g.soon('lot'), true); t = 1300; assert.equal(g.soon('lot'), false);
});
