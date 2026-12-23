// หมดเวลาแล้วระบบเล่นแทนยังไง (ตรรกะล้วน ใช้ร่วมกันทั้งเซิร์ฟเวอร์และหน้าเว็บที่โชว์ล่วงหน้าว่าจะทิ้งใบไหน)
// หลักคิด: ระบบไม่คิดกลยุทธ์แทน (ไม่เกิด/ไม่ฝากให้เอง) แค่ทำให้ตาจบโดยเจ้าของมือเสียหายน้อยที่สุด
import { allMelds, canLayOff, isValidMeld, finishStep } from './meld.js';
import { RANK_ORDER, faceValue, isSpeto } from './constants.js';

const meldCards = (m) => m.cards.map((mc) => mc.card);

// โทษที่จะโดนทันทีถ้าทิ้งใบนี้ (เกณฑ์เดียวกับ applyDiscardPenalties ใน round.js)
export function discardRisk(card, r) {
  const names = [];
  if (r.melds.some((m) => canLayOff(card, meldCards(m)))) names.push('ทิ้งดัมมี่');
  const pile = [...r.discard, card];
  for (let k = 3; k <= pile.length; k++) if (isValidMeld(pile.slice(-k))) { names.push('ทิ้งเต็ม'); break; }
  return { names, cost: names.length * 3 };
}

// ใบที่ระบบจะทิ้งให้: ไม่โดนโทษ > ไม่ใช่สเปโต > ไม่แตกตอง/เรียง > ใบที่เพิ่งจั่ว > ไม่แตกคู่ > แต้มหน้าไพ่สูง
export function timeoutDiscard(r) {
  const hand = r.yourHand;
  const inSet = new Set(allMelds(hand).flat().map((c) => c.id));
  const near = (c) => hand.filter((o) => o.id !== c.id && (o.rank === c.rank
    || (o.suit === c.suit && Math.abs(RANK_ORDER[o.rank] - RANK_ORDER[c.rank]) <= 2))).length;
  const key = (c) => [discardRisk(c, r).cost, +isSpeto(c), +inSet.has(c.id), +(c.id !== r.drawnId), near(c), -faceValue(c.rank)];
  const less = (a, b) => { const i = a.findIndex((v, k) => v !== b[k]); return i >= 0 && a[i] < b[i]; };
  return hand.reduce((best, c) => (!best || less(key(c), key(best)) ? c : best), null);
}

// ก้าวถัดไปที่ระบบทำแทน (เรียกซ้ำจนจบตา) · r = มุมมองรอบของคนที่หมดเวลา → [action, payload]
export function timeoutMove(r) {
  if (r.phase === 'DRAW') return r.lastTurn ? ['PASS', {}] : ['DRAW_STOCK', {}];
  const hand = r.yourHand;
  if (hand.length === 1) return ['KNOCK', { faceDownCardId: hand[0].id }]; // เหลือใบเดียวทิ้งไม่ได้ ต้องน็อค
  if (r.openedFromHand) { // เกิดจากมือแล้วทิ้งไม่ได้ → ลงต่อตามทางที่เซิร์ฟเวอร์รับประกันไว้แล้วจนน็อค
    const s = finishStep(hand, r.melds);
    if (s?.meld) return ['MELD', { cardIds: s.meld.map((c) => c.id) }];
    if (s?.layoff) return ['LAYOFF', { cardId: s.layoff.id, meldId: r.melds[s.index].id }];
  }
  return ['DISCARD', { cardId: timeoutDiscard(r).id }];
}
