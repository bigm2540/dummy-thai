// ชุดไพ่ (ตอง/เรียง) + การฝาก + กฎเก็บกอง
// อ้างอิงกติกา: docs/01-กติกาเกม.md ข้อ 5.1, 6

import { RANK_ORDER } from './constants.js';

// ตอง (Set): เลขเดียวกัน 3 ใบขึ้นไป ต่างดอกทั้งหมด (ห้ามดอกซ้ำ)
export function isValidSet(cards) {
  if (!Array.isArray(cards) || cards.length < 3) return false;
  const rank = cards[0].rank;
  if (!cards.every((c) => c.rank === rank)) return false;
  const suits = new Set(cards.map((c) => c.suit));
  return suits.size === cards.length; // ไม่มีดอกซ้ำ (สูงสุด 4 ใบ)
}

// เรียง (Run): ดอกเดียวกัน เรียงเลขติดกัน 3 ใบขึ้นไป
// A เป็นตัวสูงเท่านั้น (Q-K-A ได้ / A-2-3 ไม่ได้ / ต่อวนไม่ได้) — RANK_ORDER ให้ A=14
export function isValidRun(cards) {
  if (!Array.isArray(cards) || cards.length < 3) return false;
  const suit = cards[0].suit;
  if (!cards.every((c) => c.suit === suit)) return false;
  const orders = cards.map((c) => RANK_ORDER[c.rank]).sort((a, b) => a - b);
  for (let i = 1; i < orders.length; i++) {
    if (orders[i] !== orders[i - 1] + 1) return false; // ต้องติดกัน ไม่ซ้ำ
  }
  return true;
}

// เป็นชุดที่ถูกต้องไหม (ตองหรือเรียง)
export function isValidMeld(cards) {
  return isValidSet(cards) || isValidRun(cards);
}

// ฝากได้ไหม: ไพ่ 1 ใบ ต่อเข้าชุดที่เกิดแล้ว (meldCards) ได้หรือไม่
export function canLayOff(card, meldCards) {
  if (isValidSet(meldCards)) {
    if (meldCards.length >= 4) return false; // ตองเต็ม 4 ดอกแล้ว
    return card.rank === meldCards[0].rank && !meldCards.some((c) => c.suit === card.suit);
  }
  if (isValidRun(meldCards)) {
    if (card.suit !== meldCards[0].suit) return false;
    const orders = meldCards.map((c) => RANK_ORDER[c.rank]);
    const min = Math.min(...orders);
    const max = Math.max(...orders);
    const v = RANK_ORDER[card.rank];
    return v === min - 1 || v === max + 1; // ต่อหัวหรือท้าย (A สูงสุด=14 ต่อวนไม่ได้)
  }
  return false;
}

// กฎเก็บกอง: ขุดกองทิ้งจาก targetIndex ขึ้นไปถึงใบบนสุด
// discard: index 0 = ก้นกอง (ไพ่หัว) ... ใบท้าย = บนสุด
// คืน { target, picked, remaining }
//  - target   = ใบเป้าหมาย (ต้องเอาไปเกิด/ฝากทันที)
//  - picked   = ใบที่อยู่เหนือเป้าหมาย (เก็บเข้ามือได้)
//  - remaining = กองทิ้งที่เหลือ (ต่ำกว่าเป้าหมาย)
export function digDiscard(discard, targetIndex) {
  if (!Number.isInteger(targetIndex) || targetIndex < 0 || targetIndex >= discard.length) {
    throw new Error(`ตำแหน่งขุดกองทิ้งไม่ถูกต้อง: ${targetIndex}`);
  }
  const taken = discard.slice(targetIndex);
  return {
    target: taken[0],
    picked: taken.slice(1),
    remaining: discard.slice(0, targetIndex),
  };
}

// ทุกชุดที่ประกอบได้จากไพ่กองหนึ่ง
export function allMelds(cards) {
  const out = [];
  const byRank = {};
  const bySuit = {};
  for (const c of cards) { (byRank[c.rank] ??= []).push(c); (bySuit[c.suit] ??= []).push(c); }
  for (const g of Object.values(byRank)) {
    if (g.length < 3) continue;
    out.push(g.slice());
    if (g.length === 4) for (let i = 0; i < 4; i++) out.push(g.filter((_, k) => k !== i));
  }
  for (const g of Object.values(bySuit)) {
    g.sort((a, b) => RANK_ORDER[a.rank] - RANK_ORDER[b.rank]);
    for (let i = 0; i < g.length; i++) {
      for (let j = i + 1; j < g.length && RANK_ORDER[g[j].rank] === RANK_ORDER[g[j - 1].rank] + 1; j++) {
        if (j - i >= 2) out.push(g.slice(i, j + 1));
      }
    }
  }
  return out;
}

// ทิ้งเต็ม: ใบที่ทิ้ง + ไพ่ในกองทิ้ง (ไม่ต้องอยู่ติดกัน) เป็นตอง/เรียงไหม → คืนชุดนั้น หรือ null
// ขุดกองแล้วใบที่ไม่ใช้ติดเข้ามือได้ จึงขุดชุดที่มีใบอื่นคั่นอยู่ได้เหมือนกัน
export function fullWith(pile, card) {
  return allMelds([...pile, card]).find((m) => m.some((c) => c.id === card.id)) ?? null;
}

// ลงไพ่ต่อจนเหลือใบเดียว (พร้อมน็อค) ได้ไหม → คืน "ก้าวแรก" หรือ null · { done: true } = เหลือใบเดียวแล้ว
// melds = ชุดบนโต๊ะ (array ของไพ่ หรือ meld ของ engine) · opened = เกิดแล้ว จึงฝากได้
// ใช้ร่วมกันทั้งเซิร์ฟเวอร์ (กันเกมค้าง) และหน้าเว็บ
export function finishStep(hand, melds, opened = true) {
  const seen = new Set();
  const flat = melds.map((m) => (Array.isArray(m) ? m : m.cards.map((mc) => mc.card)));
  const ids = (cards) => cards.map((c) => c.id).sort().join();
  const without = (cards, used) => cards.filter((c) => !used.some((u) => u.id === c.id));
  const go = (h, t, open) => {
    if (h.length === 1) return { done: true };
    const key = `${ids(h)}|${t.map(ids).join('/')}`;
    if (seen.has(key)) return null;
    seen.add(key);
    for (const m of allMelds(h)) {
      if (h.length - m.length < 1) continue;
      if (go(without(h, m), [...t, m], true)) return { meld: m };
    }
    if (open) {
      for (const c of h) {
        const k = t.findIndex((m) => canLayOff(c, m));
        if (k >= 0 && go(without(h, [c]), t.map((m, x) => (x === k ? [...m, c] : m)), true)) return { layoff: c, index: k };
      }
    }
    return null;
  };
  return go(hand, flat, opened);
}
