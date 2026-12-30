// กติกาแบบมีภาพ: ตัวอย่างไพ่ทุกชุดต้องได้ผลตรงกับกติกาจริงของเซิร์ฟเวอร์
import test from 'node:test';
import assert from 'node:assert/strict';
import { SETS, FOOL_CASES, FULL_CASES, PEE, TABS, rulebook } from '../client/js/rulebook.js';
import { startRound, pickDiscard, layoff, discard, knock } from '../server/game/round.js';
import { buildDeck } from '../server/game/deck.js';
import { isValidMeld } from '../server/game/meld.js';
import { meldedPoints, deadwoodPoints, DEFAULT_CONFIG } from '../server/game/scoring.js';

const c = (id) => ({ id, suit: id[0], rank: id.slice(1) });
const cs = (t) => t.split(' ').map(c);
function table(pile, thrown, hand, headId = 'X0') { // A ทิ้ง แล้ว B เล่นต่อ
  const s = startRound({ playerIds: ['A', 'B', 'C', 'D'], deck: buildDeck() });
  s.headId = headId; s.discard = [c('X0'), ...cs(pile)];
  for (const x of cs(pile)) s.discardInfo[x.id] = { by: 'C', turnNo: 3 };
  for (const p of s.playerIds) Object.assign(s.playerStates[p], { hasMelded: true, firstMeldTurn: 1 });
  Object.assign(s.hands, { A: [c(thrown), ...cs('D2 S3')], B: cs(hand), C: cs('D4 C10'), D: cs('C3 S7') });
  s.currentSeat = 0; s.turnNo = 5; s.phase = 'ACTION';
  discard(s, 'A', thrown); s.events = [];
  return s;
}
const pick = (s, take, meld) => pickDiscard(s, 'B', s.discard.findIndex((x) => x.id === take), { meldCardIds: meld.split(' ').filter((x) => x !== take) });

test('ตองกับเรียงในภาพ ถูกผิดตรงกับกติกาจริง', () => {
  for (const x of SETS) assert.equal(isValidMeld(cs(x.cards)), x.ok, x.cards);
});

test('ตัวอย่างโง่ทุกแบบ เล่นผ่านกติกาจริงแล้วได้ผลตามภาพ', () => {
  for (const x of FOOL_CASES) {
    const s = table('H5', 'H8', x.hand);
    if (x.shut === null) { assert.throws(() => pick(s, x.take, x.meld), /ใบปิด/, x.text); continue; }
    pick(s, x.take, x.meld);
    if (x.lay) layoff(s, 'B', x.lay, s.melds.at(-1).id);
    assert.deepEqual(s.hands.B.map((q) => q.id), [x.shut], x.text);
    knock(s, 'B', x.shut, () => 0);
    const e = s.events.find((q) => q.type === 'KNOCK_NGOH');
    assert.equal(!!e, x.fool, x.text);
    if (e) assert.equal(s.foolPickup.fool, 'A');
  }
});

test('ตัวอย่างเกิดจากชุดเต็ม: ต้องมีไพ่ในมือร่วม และจัดเป็นชุดอื่นได้', () => {
  for (const x of FULL_CASES) {
    const s = table('H5 H6', 'H7', x.hand);
    if (x.ok) { pick(s, x.take, x.meld); assert.equal(s.melds.length, 1, x.text); }
    else assert.throws(() => pick(s, x.take, x.meld), /ไพ่ในมือ/, x.text);
  }
});

test('ตัวอย่างปี้: สเปโตเสีย 3 มีหัวด้วยเสีย 6', () => {
  for (const [head, want] of [['X0', -3], ['H2', -6]]) {
    const s = table('H2', PEE.thrown, `${PEE.hand} SK D9`, head);
    pick(s, 'H2', PEE.meld);
    const e = s.events.find((q) => q.type === 'PEE');
    assert.equal(e.by, 'A');
    assert.equal(e.deltas.find((d) => d.id === 'A').amount, want);
  }
});

test('ตัวเลขแต้มที่เขียนในภาพ ตรงกับค่าจริง', () => {
  assert.deepEqual(['D2', 'S9', 'H10', 'SJ', 'DQ', 'CK', 'DA', 'C2', 'SQ'].map((x) => deadwoodPoints(c(x))), [5, 5, 10, 10, 10, 10, 15, 50, 50]);
  assert.equal(meldedPoints(c('D7'), 'D7'), 50);
  const { bonus, tingPenalty, amSpeto, lossTiers, knockMultiplier: k } = DEFAULT_CONFIG;
  assert.deepEqual([bonus.headMeld * 3, bonus.spetoMeld * 3, bonus.showSpeto * 3, bonus.closeCard * 3, tingPenalty * 3, amSpeto * 3], [3, 3, 6, 3, 3, 3]);
  assert.deepEqual([lossTiers, k.dark, k.color, k.darkColor], [[-1, -2, -3], 2, 2, 4]);
});

test('ภาพน็อคครบมืออย่างน้อย 8 ใบ (ลง 7 + ใบปิด)', () => {
  const f = { card: (x) => `<c ${x.id}>`, back: '' };
  const count = (tab, title) => rulebook(tab, f).split('<h3>').find((x) => x.startsWith(`${title}</h3>`)).match(/<c /g).length;
  assert.deepEqual([count('start', 'เป้าหมาย'), count('knock', 'น็อคมืด'), count('knock', 'น็อคสี')], [8, 8, 8]);
});

test('ทุกหมวดวาดได้ มีภาพไพ่ และหมวดที่ไม่รู้จักกลับหน้าแรก', () => {
  const f = { card: (x, o) => `<c ${x.id} ${o.cls}>`, back: '<b>' };
  for (const [k] of TABS) {
    const h = rulebook(k, f);
    assert.ok(h.includes('<c ') && !/undefined|null|NaN/.test(h), k);
    assert.ok(h.includes(`data-rt="${k}" aria-pressed="true"`));
  }
  assert.equal(rulebook(undefined, f), rulebook('start', f));
});
