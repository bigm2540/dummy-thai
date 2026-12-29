// โมเมนต์ใหญ่ท้ายรอบ และตอนโชว์สเปโต 2 ใบ: เลือกภาพ ข้อความ ไพ่ และแต้มถูกคน
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { momentOf, MOMENT_ART, artOf } from '../client/js/moment.js';
import * as rm from '../server/room/roomManager.js';
import { botMove } from '../server/game/bot.js';
import { buildDeck, shuffle } from '../server/game/deck.js';

const c = (id) => ({ id, suit: id[0], rank: id.slice(1) });
const nameOf = (id) => ({ p1: 'คุณ', p2: 'โต้ง', p3: 'ปอ', p4: 'มิ้นท์' })[id];
const ds = (o) => Object.entries(o).map(([id, amount]) => ({ id, amount }));

test('ภาพทุกท่าของทุกตัวมีไฟล์จริง', () => {
  assert.equal(MOMENT_ART.length, 12);
  for (const f of MOMENT_ART) assert.ok(existsSync(new URL(`../client/${f}`, import.meta.url)), f);
  assert.equal(artOf('fool', 'p2'), 'img/fool-frog.webp');
});

test('โง่: ภาพเป็นคนโง่ โชว์ 2 ใบ (ใบที่ทิ้ง + ใบปิด) และแต้มทั้งสองฝั่ง', () => {
  const s = { winnerId: 'p3', rows: [], recap: [{ type: 'PEE' }, { type: 'KNOCK_NGOH', from: 'p2', picker: 'p3', card: c('H8'), meld: [], closeCard: c('SK') }] };
  const e = { type: 'KNOCK_NGOH', by: 'p3', note: 'โง่ (normal)', deltas: ds({ p2: -6, p3: 6 }) };
  const m = momentOf([{ type: 'PEE', by: 'p1' }, e], s, 'p1', nameOf);
  assert.deepEqual([m.kind, m.id, m.title, m.sub], ['fool', 'p2', 'โง่!', 'โต้งทิ้งให้ปอเกิดแล้วน็อค']);
  assert.deepEqual(m.cards.map((x) => [x.card.id, x.tag]), [['H8', 'ใบที่ทิ้ง'], ['SK', 'ใบปิด']]);
  assert.deepEqual(m.chips.map((x) => [x.id, x.amount]), [['p2', -6], ['p3', 6]]);
  assert.equal(momentOf([{ ...e, note: 'โง่มืดจนชนมืด (dark)' }], s, 'p1', nameOf).title, 'โง่มืด!');
});

test('น็อค: ภาพเป็นคนชนะกับใบปิด บอกแต้มเรา และแต้มพิเศษที่มาพร้อมกัน', () => {
  const s = { winnerId: 'p2', rows: [{ playerId: 'p2', hand: [c('SQ')] }] };
  const m = momentOf([
    { type: 'KNOCK', by: 'p2', note: 'น็อค (dark)', mult: 2, deltas: ds({ p2: 12, p1: -4, p3: -2, p4: -6 }) },
    { type: 'CLOSE_CARD', by: 'p2', note: '', deltas: ds({ p2: 3, p1: -1, p3: -1, p4: -1 }) },
    { type: 'AM_SPETO', by: 'p4', note: '', deltas: ds({ p4: -3 }) },
  ], s, 'p1', nameOf);
  assert.deepEqual([m.kind, m.id, m.title, m.sub], ['slam', 'p2', 'น็อคมืด!', 'โต้งชนะรอบนี้ คูณ 2']);
  assert.deepEqual(m.cards.map((x) => [x.card.id, x.tag]), [['SQ', 'ใบปิดพิเศษ +3']]);
  assert.deepEqual(m.chips.map((x) => [x.id, x.text, x.amount]), [['p2', '', 12], ['p1', '', -4], ['p4', 'อมสเปโต', -3]]);
});

test('โชว์สเปโต: 2♣ กับ Q♠ และไม่บังการเล่น', () => {
  const m = momentOf([{ type: 'SHOW_SPETO', by: 'p4', deltas: ds({ p4: 6, p1: -2, p2: -2, p3: -2 }) }], null, 'p1', nameOf);
  assert.deepEqual([m.kind, m.live, m.cards.map((x) => x.card.id), m.chips.map((x) => x.amount)], ['cheer', true, ['C2', 'SQ'], [6, -2]]);
  assert.equal(momentOf([{ type: 'PEE' }], null, 'p1', nameOf), null);
  assert.equal(momentOf([], null, 'p1', nameOf), null);
});

test('จบรอบจริง 200 รอบกับบอท: มีโมเมนต์ทุกรอบ ชื่อครบ และไพ่ตรงกับหน้าสรุป', () => {
  let x = 7; const rng = () => { x = (x * 48271) % 2147483647; return x / 2147483647; };
  const kinds = {};
  for (let n = 0; n < 200; n++) {
    const room = rm.createRoom({ hostName: 'A' });
    for (const name of ['B', 'C', 'D']) rm.joinRoom(room, { name });
    rm.startGame(room, { deck: shuffle(buildDeck(), rng) });
    let seen = 0; let last = [];
    for (let k = 0; k < 900 && !room.awaitingNextRound; k++) {
      const pid = room.round.playerIds[room.round.currentSeat];
      seen = room.round.events.length;
      rm.applyAction(room, pid, ...botMove(rm.getRoomView(room, pid).round, 'mid', rng));
      last = room.round.events.slice(seen);
    }
    const m = momentOf(last, room.lastSummary, 'p1', nameOf);
    kinds[m.kind] = (kinds[m.kind] ?? 0) + 1;
    assert.ok(m.title && !/undefined|null/.test(m.title + m.sub));
    assert.equal(m.cards.length, { fool: 2, slam: 1, cheer: 0 }[m.kind]);
    for (const q of m.cards) assert.ok(q.card.suit && q.card.rank);
    if (m.kind === 'fool') assert.ok(m.chips[0].amount < 0 && m.chips[1].amount > 0);
  }
  assert.ok(kinds.slam > 0 && kinds.fool > 0, JSON.stringify(kinds));
});
