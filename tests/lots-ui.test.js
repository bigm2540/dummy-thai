// หน้าจับไพ่: ใครต้องเลือก ข้อความ และเสียง (ตรรกะล้วนฝั่งหน้าเว็บ)
import test from 'node:test';
import assert from 'node:assert/strict';
import { lotWait, mustPick, tieHead, tieRule, lotTag, lotOrder, bestOf } from '../client/js/lots.js';
import { cues } from '../client/js/cues.js';

const nameOf = (id) => ({ a: 'คุณ', b: 'โต้ง', c: 'ปอ', d: 'มิ้นท์' })[id];
const g1 = { win: true, net: 20, ids: ['c', 'd'], picks: { c: 0 }, n: 5 }; const g2 = { win: false, net: -5, ids: ['a', 'b'], picks: {}, n: 5 };

test('คนที่ยังไม่เลือก และกลุ่มของเราขึ้นก่อน', () => {
  const l = { done: false, groups: [g1, g2] };
  assert.deepEqual([lotWait(l), mustPick(l, 'a'), mustPick(l, 'c'), mustPick(null, 'a')], [['d', 'a', 'b'], true, false, false]);
  assert.deepEqual([lotOrder(l, 'a')[0], lotOrder(l, 'c')[0]], [g2, g1]);
  assert.deepEqual(lotWait({ ...l, done: true }), []);
});
test('บอกว่าเท่ากันที่เท่าไร และใบใหญ่ได้อะไร', () => {
  assert.equal(tieHead(g2, nameOf), 'คุณกับโต้ง แต้มเท่ากันที่ −5');
  assert.match(tieHead({ ...g2, ids: ['a', 'b', 'c', 'd'] }, nameOf), /^ทั้ง 4 คน แต้มเท่ากัน/); // ชื่อยาว 4 ชื่อดันการ์ดตกจอเล็ก
  assert.deepEqual([tieRule(g1), tieRule(g2), tieRule({ ids: ['a', 'b', 'c'] })], ['ใบใหญ่สุดชนะรอบนี้', 'ใบใหญ่กว่าเสียน้อยกว่า', 'ใบใหญ่เสียน้อย ใบเล็กเสียมาก']);
  assert.deepEqual([lotTag({ tier: null }), lotTag({ tier: 0 }), lotTag({ tier: 2 })], ['ชนะ', 'เสียน้อย', 'เสียมาก']);
  assert.equal(bestOf({ ids: ['a', 'b'], results: { a: { amount: -2 }, b: { amount: -1 } } }), 'b');
});
test('เสียงน็อคดังตอนน็อค ไม่ดังซ้ำตอนจับไพ่ครบ', () => {
  const r = (x) => ({ playerIds: ['a', 'b', 'c', 'd'], currentSeat: 0, melds: [], discard: [], stockCount: 5, events: [], headId: 'D7', winnerId: 'c', ...x });
  const v = (round, x) => ({ code: 'X', you: 'a', status: 'PLAYING', players: [], round, ...x }); const lots = (picks) => ({ end: { type: 'KNOCK' }, groups: [{ ids: ['a', 'b'], picks }] });
  const play = v(r({ status: 'PLAYING' })); const wait = v(r({ status: 'LOTS', lots: lots({}) })); const one = v(r({ status: 'LOTS', lots: lots({ b: 1 }) }));
  const end = v(r({ status: 'ENDED', lots: lots({ b: 1, a: 2 }), events: [{ type: 'KNOCK', by: 'c', deltas: [{ id: 'a', amount: -1 }] }] }), { awaitingNextRound: true });
  const names = (p, q) => cues(p, q).map(([n]) => n);
  assert.deepEqual([names(play, wait), names(wait, one), names(one, end)], [['knock'], ['draw'], ['draw', 'meld', 'over']]);
});
