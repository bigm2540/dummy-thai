// กติกาฝั่งหน้าเว็บ (client/js/rules.js) — ใช้ meld.js ชุดเดียวกับเซิร์ฟเวอร์
import test from 'node:test';
import assert from 'node:assert/strict';
import * as rules from '../client/js/rules.js';
import * as serverMeld from '../server/game/meld.js';

const c = (id) => ({ id, suit: id[0], rank: id.slice(1) });
const cs = (...ids) => ids.map(c);
const meld = (id, ownerId, ...ids) => ({ id, ownerId, cards: cs(...ids).map((card) => ({ card, byPlayerId: ownerId })) });
const round = (over = {}) => ({
  yourHand: [], discard: [], melds: [], headId: null, youMelded: true, openedFromHand: false, ...over,
});

test('rules: ฟังก์ชันที่สองฝั่งใช้ร่วมกันเป็นตัวเดียวกันจริง', () => {
  assert.equal(rules.finishStep, serverMeld.finishStep);
  assert.equal(rules.allMelds, serverMeld.allMelds);
  assert.equal(rules.isValidMeld, serverMeld.isValidMeld);
});

test('allMelds: ได้ทั้งตองและเรียง ไม่เอาชุดผิด', () => {
  const out = rules.allMelds(cs('S7', 'H7', 'D7', 'S8', 'S9', 'C2')).map((m) => m.map((x) => x.id).sort().join(',')).sort();
  assert.deepEqual(out, ['D7,H7,S7', 'S7,S8,S9']);
});

test('bestGroups: ชุดไม่ทับกันและคลุมไพ่ได้มากสุด', () => {
  const groups = rules.bestGroups(cs('S7', 'H7', 'D7', 'S8', 'S9', 'S10', 'C2'));
  const ids = groups.flat().map((x) => x.id);
  assert.equal(ids.length, 6);
  assert.equal(new Set(ids).size, 6);
  assert.ok(!ids.includes('C2'));
});

test('pickOptions: เสนอเฉพาะใบที่เก็บได้จริง และต้องเหลือใบให้ทิ้ง', () => {
  const r = round({ yourHand: cs('S7', 'H7', 'C2'), discard: cs('D7', 'CK') });
  const opts = rules.pickOptions(r);
  assert.equal(opts.length, 1);
  assert.equal(opts[0].i, 0);
  assert.deepEqual(opts[0].plan.meldCardIds.sort(), ['H7', 'S7']);
  assert.deepEqual(opts[0].gain.map((x) => x.id), ['CK']);
  // มือหมดพอดีหลังเก็บ = ไม่มีใบทิ้ง → เก็บไม่ได้
  assert.deepEqual(rules.pickOptions(round({ yourHand: cs('S7', 'H7'), discard: cs('D7') })), []);
});

test('pickOptions: ฝากจากกองตรงๆ ไม่ได้ ทั้งก่อนและหลังเกิด', () => {
  const base = { yourHand: cs('C2', 'CK'), discard: cs('C7'), melds: [meld('M1', 'B', 'S7', 'H7', 'D7')] };
  assert.deepEqual(rules.pickOptions(round({ ...base, youMelded: false })), []);
  assert.deepEqual(rules.pickOptions(round(base)), []);
});

test('pickOptions: ตัวอย่างผู้ใช้ เก็บได้ทางเดียวคือ A (ตอง A) แล้ว J♥ 9♥ ติดมา', () => {
  const r = round({ yourHand: cs('DA', 'SA', 'H2'), discard: cs('H4', 'H5', 'HA', 'HJ', 'H9'), melds: [meld('M1', 'A', 'H6', 'H7', 'H8')] });
  const opts = rules.pickOptions(r);
  assert.equal(opts.length, 1);
  assert.equal(opts[0].target.id, 'HA');
  assert.deepEqual(opts[0].plan.meldCardIds.sort(), ['DA', 'SA']);
  assert.deepEqual(opts[0].gain.map((x) => x.id), ['HJ', 'H9']);
});

test('pickOptions: ชุดเต็มในกองยกมาเกิดเลยไม่ได้ ต้องมีไพ่ในมือร่วม', () => {
  const pile = cs('H5', 'H6', 'H7');
  assert.deepEqual(rules.pickOptions(round({ yourHand: cs('SK', 'DK'), discard: pile })), []);
  const opts = rules.pickOptions(round({ yourHand: cs('H8', 'S5', 'D5', 'SK'), discard: pile }));
  assert.ok(opts.length && opts.every((o) => o.plan.meldCardIds.some((id) => ['H8', 'S5', 'D5'].includes(id))));
  assert.ok(opts.some((o) => o.cards.map((x) => x.id).sort().join() === 'D5,H5,S5')); // จัดเป็นตอง 5 ก็ได้
});

test('finishStep: บอกก้าวต่อไปจนเหลือใบเดียว หรือ null ถ้าทางตัน', () => {
  assert.deepEqual(rules.finishStep(cs('SK'), []), { done: true });
  assert.equal(rules.finishStep(cs('SK', 'S9'), []), null);
  assert.equal(rules.finishStep(cs('C7', 'SK'), [meld('M1', 'A', 'S7', 'H7', 'D7')]).index, 0);
  assert.equal(rules.finishStep(cs('C2', 'H2', 'D2', 'SK'), []).meld.length, 3);
  // ยังไม่เปิด → ฝากไม่ได้
  assert.equal(rules.finishStep(cs('C7', 'SK'), [cs('S7', 'H7', 'D7')], false), null);
});

test('discardRisk: ดัมมี่ / เต็ม / ทั้งคู่ / ใบธรรมดา', () => {
  const melds = [meld('M1', 'B', 'S7', 'H7', 'D7')];
  assert.deepEqual(rules.discardRisk(c('C7'), round({ melds })), { names: ['ทิ้งดัมมี่'], cost: 3 });
  assert.deepEqual(rules.discardRisk(c('D7'), round({ discard: cs('S7', 'H7') })), { names: ['ทิ้งเต็ม'], cost: 3 });
  assert.deepEqual(rules.discardRisk(c('C7'), round({ melds, discard: cs('C5', 'C6') })), { names: ['ทิ้งดัมมี่', 'ทิ้งเต็ม'], cost: 6 });
  assert.deepEqual(rules.discardRisk(c('C3'), round()), { names: [], cost: 0 });
});

test('checkMeld: ผ่านและบอกเหตุที่ไม่ผ่าน', () => {
  const r = round({ yourHand: cs('S7', 'H7', 'D7', 'SK', 'C7') });
  assert.deepEqual(rules.checkMeld(cs('S7', 'H7', 'D7'), r), { ok: true, name: 'ตอง' });
  assert.deepEqual(rules.checkMeld(cs('S7', 'H7'), r), { ok: false, why: '' }); // ยังเลือกไม่ครบ ไม่ต้องบ่น
  assert.match(rules.checkMeld(cs('S7', 'H7', 'SK'), r).why, /ยังไม่เป็นตองหรือเรียง/);
  assert.match(rules.checkMeld(cs('S7', 'H7', 'D7'), round({ yourHand: cs('S7', 'H7', 'D7') })).why, /เหลือใบปิดไว้ 1 ใบ/);
  // เปิดครั้งแรกจากมือแล้วน็อคไม่ได้ = ทางตัน
  assert.match(rules.checkMeld(cs('S7', 'H7', 'D7'), round({ yourHand: cs('S7', 'H7', 'D7', 'SK', 'S9'), youMelded: false })).why, /ใช้ใบจากกองทิ้ง/);
});

test('layoffTargets: เฉพาะชุดที่ฝากได้ และต้องเปิดแล้ว', () => {
  const r = round({ yourHand: cs('C7', 'SK'), melds: [meld('M1', 'B', 'S7', 'H7', 'D7'), meld('M2', 'B', 'C2', 'C3', 'C4')] });
  assert.deepEqual(rules.layoffTargets(c('C7'), r).map((m) => m.id), ['M1']);
  assert.deepEqual(rules.layoffTargets(c('C7'), { ...r, youMelded: false }), []);
  assert.deepEqual(rules.layoffTargets(c('C7'), { ...r, yourHand: cs('C7') }), []);
});

test('settle: โอนน้อยครั้ง ยอดรวมตรง', () => {
  const pay = rules.settle([
    { playerId: 'A', money: 50 }, { playerId: 'B', money: -30 }, { playerId: 'C', money: -20 }, { playerId: 'D', money: 0 },
  ]);
  assert.deepEqual(pay, [{ from: 'B', to: 'A', amount: 30 }, { from: 'C', to: 'A', amount: 20 }]);
  assert.deepEqual(rules.settle([{ playerId: 'A', money: 0 }]), []);
});
