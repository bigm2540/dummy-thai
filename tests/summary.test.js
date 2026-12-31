// หน้าสรุปรอบ: ข้อความที่ผู้เล่นเห็น และตัวเลข เกิด − ค้าง = สุทธิ
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { flat, sign, knockName, isShut, heroText, whyRank, recapItems } from '../client/js/summary.js';
import * as rm from '../server/room/roomManager.js';
import { botMove } from '../server/game/bot.js';
import { buildDeck, shuffle } from '../server/game/deck.js';
import { drawRoomLots } from './lots-helper.js';

const nameOf = (id) => ({ p1: 'คุณ', p2: 'โต้ง', p3: 'ปอ', p4: 'มิ้นท์' })[id];
const card = { id: 'S9', suit: 'S', rank: '9' };
const row = (playerId, net, extra = {}) => ({ playerId, net, dark: false, hand: [card], breakdown: [], ...extra });
const knock = { type: 'KNOCK', note: 'knock (dark)', mult: 2 };
const out = { type: 'STOCK_OUT' };

test('ตัวเลขใช้เครื่องหมายลบตัวยาว และสมการไม่ใส่ +', () => {
  assert.deepEqual([flat(45), flat(0), flat(-10)], ['45', '0', '−10']);
  assert.deepEqual([sign(8), sign(0), sign(-6)], ['+8', '0', '−6']);
  assert.equal(knockName('x (darkColor)'), 'น็อคมืดสี');
  assert.equal(knockName(undefined), 'น็อค');
});

test('น็อค: คนชนะได้ใบปิด พร้อมตัวคูณและแต้มน็อค', () => {
  const s = { winnerId: 'p1', rows: [row('p1', 60, { breakdown: [{ type: 'KNOCK', amount: 12 }] }), row('p2', 10)] };
  assert.deepEqual(heroText(s, knock, nameOf), { winnerId: 'p1', how: 'น็อคมืด', sub: 'คูณ 2 ได้แต้มน็อค +12', shutCard: card });
  assert.ok(isShut(s, knock, s.rows[0]));
  assert.ok(!isShut(s, knock, s.rows[1]));
});

test('กองหมด: ไม่มีใบปิด และถ้าสุทธิเท่าผู้ชนะต้องบอกว่าเท่ากับใคร', () => {
  const s = { winnerId: 'p1', rows: [row('p1', 20), row('p2', 5)] };
  const solo = heroText(s, out, nameOf);
  assert.equal(solo.shutCard, null);
  assert.equal(solo.sub, 'กองหมด ไม่มีใครน็อค จึงไม่มีใบปิด');
  assert.ok(!isShut(s, out, s.rows[0]));
  s.rows.push(row('p3', 20), row('p4', 20));
  assert.equal(heroText(s, out, nameOf).sub, 'กองหมด สุทธิเท่ากับปอกับมิ้นท์ จับไพ่ชนะ');
});

test('มีคนโง่: บอกว่าใครจ่าย และไม่ต้องเทียบแต้มสุทธิ', () => {
  const end = { type: 'KNOCK_NGOH', note: 'ngoh (normal)' };
  const s = { winnerId: 'p1', rows: [row('p1', 40), row('p2', 0, { breakdown: [{ type: 'KNOCK_NGOH', amount: -9 }] })] };
  assert.equal(heroText(s, end, nameOf).sub, 'โต้งโง่ จ่ายแทนทั้งวง');
  assert.match(whyRank(s, end, nameOf), /ไม่ต้องเทียบ/);
});

test('มีคนโง่: บอกที่มาของยอด ว่าจ่ายแทนใครเท่าไร แล้วคูณเท่าไร', () => {
  const end = { type: 'KNOCK_NGOH', note: 'โง่ (normal)', mult: 1, shares: { p2: 3, p3: 3, p4: 1 } };
  const s = { winnerId: 'p1', rows: [row('p1', 40), row('p2', 0, { breakdown: [{ type: 'KNOCK_NGOH', amount: -7 }] }), row('p3', -35, { dark: true }), row('p4', 90)] };
  assert.equal(whyRank(s, end, nameOf), 'คนโง่จ่ายแทนทั้งวง: มิ้นท์ 1 + โต้ง 3 (โง่) + ปอ 3 (มืด) = 7');
  assert.ok(whyRank(s, { ...end, mult: 2 }, nameOf).endsWith('= 7 คูณ 2 = 14'));
});

test('คนแพ้สุทธิเท่ากัน: บอกชื่อ ส่วนคนมืดไม่นับว่าเท่า', () => {
  const s = { winnerId: 'p1', rows: [row('p1', 50), row('p2', -5), row('p3', -5), row('p4', -5, { dark: true })] };
  const why = whyRank(s, knock, nameOf);
  assert.ok(why.includes('คนมืด'));
  assert.ok(why.endsWith(' โต้งกับปอสุทธิเท่ากันที่ −5 จับไพ่ตัดสิน'));
  s.lots = { groups: [{ win: false, net: -5, ids: ['p2', 'p3'], picks: { p2: 1, p3: 0 }, cards: [{ rank: '9' }, { rank: 'K' }] }] };
  assert.ok(whyRank(s, knock, nameOf).endsWith('จับไพ่ตัดสิน โต้งได้ K ปอได้ 9'));
});

test('โง่แบบจ่ายคนละแต้ม: ยังบอกแต้มน็อค ใครโง่ และเทียบสุทธิตามปกติ', () => {
  const s = { winnerId: 'p1', rows: [row('p1', 60, { breakdown: [{ type: 'KNOCK', amount: 6 }, { type: 'NGOH_EACH', amount: 1 }] }), row('p2', 10, { breakdown: [{ type: 'KNOCK', amount: -1, tier: 0 }, { type: 'NGOH_EACH', amount: -3 }] }), row('p3', 5), row('p4', 0)],
    recap: [{ type: 'NGOH_EACH', from: 'p2', picker: 'p1', card, meld: [card], closeCard: card }] };
  const end = { type: 'KNOCK', note: 'น็อค (normal)', mult: 1 };
  assert.equal(heroText(s, end, nameOf).sub, 'ได้แต้มน็อค +6 โต้งโง่จ่ายเพิ่ม +1');
  assert.match(whyRank(s, end, nameOf), /^คนแพ้เทียบแต้มสุทธิกัน.*โต้งโง่ จ่ายเพิ่มให้คนอื่นคนละ 1$/);
  assert.deepEqual([recapItems(s, nameOf)[0].title, recapItems(s, nameOf)[0].fool], ['โต้งโง่', true]);
});

test('ข้อมูลไม่ครบ (ไม่มีเหตุการณ์จบ หรือเซิร์ฟเวอร์รุ่นก่อน) ไม่พัง', () => {
  const s = { winnerId: 'p1', rows: [row('p1', 0, { hand: undefined }), row('p2', 0, { hand: undefined })] };
  assert.equal(heroText(s, undefined, nameOf).how, 'ชนะ');
  assert.equal(heroText(s, out, nameOf).sub, 'กองหมด ไม่มีใครน็อค จึงไม่มีใบปิด');
  assert.equal(whyRank(s, knock, nameOf), '');
});

test('จำลองจบรอบจริง 200 รอบ: เกิด − ค้าง = สุทธิ ทุกแถว และคนน็อคมีใบปิดเสมอ', () => {
  let x = 11; const rng = () => { x = (x * 48271) % 2147483647; return x / 2147483647; };
  const deck = () => shuffle(buildDeck(), rng);
  const ends = {};
  for (let n = 0; n < 200; n++) {
    const room = rm.createRoom({ hostName: 'A' });
    for (const name of ['B', 'C', 'D']) rm.joinRoom(room, { name });
    rm.startGame(room, { deck: deck() });
    for (let step = 0; !room.awaitingNextRound; step++) {
      assert.ok(step < 2000, 'รอบไม่จบ');
      const pid = room.round.playerIds[room.round.currentSeat];
      rm.applyAction(room, pid, ...botMove(rm.getRoomView(room, pid).round, 'mid', rng));
      drawRoomLots(room, rng);
    }
    const s = room.lastSummary; const end = room.round.events.find((e) => /KNOCK|STOCK/.test(e.type));
    for (const r of s.rows) assert.equal(r.laidPoints - r.handPoints, r.net);
    const hero = heroText(s, end, (id) => id);
    assert.equal(Boolean(hero.shutCard), end.type !== 'STOCK_OUT', end.type);
    ends[end.type] = (ends[end.type] || 0) + 1;
  }
  assert.ok(ends.KNOCK > 0);
});

test('กองหมด แย่งกันชนะ 3 คน: สองคนที่แพ้สุทธิเท่าผู้ชนะ ต้องเห็นผลจับไพ่ด้วย', () => {
  const s = { winnerId: 'p1', rows: [row('p1', 5), row('p2', 5), row('p3', 5), row('p4', -5)],
    lots: { groups: [{ win: true, net: 5, ids: ['p1', 'p2', 'p3'], picks: { p1: 0, p2: 1, p3: 2 }, cards: [{ rank: 'A' }, { rank: 'K' }, { rank: '9' }] }] } };
  assert.ok(whyRank(s, out, nameOf).includes('โต้งกับปอสุทธิเท่ากันที่ 5 จับไพ่ตัดสิน คุณได้ A โต้งได้ K ปอได้ 9'));
});
