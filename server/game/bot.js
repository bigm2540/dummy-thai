// บอทเล่นไพ่ — ตรรกะล้วน รับ "มุมมองรอบ" (getPlayerView) ของบอทตัวเอง จึงเห็นเท่าที่คนเห็น ไม่แอบดูไพ่ใคร
// เรียกซ้ำทีละก้าวจนจบตา → [action, payload] แบบเดียวกับ timeoutMove
import { allMelds, canLayOff, finishStep } from './meld.js';
import { buildDeck } from './deck.js';
import { RANK_ORDER, faceValue, isSpeto } from './constants.js';
import { discardRisk } from './timeout.js';
import { pickOptions, bestGroups } from '../../client/js/rules.js';

export const BOT_LEVELS = Object.freeze(['easy', 'mid', 'hard']); // มือใหม่ / พอตัว / เซียน
const DECK = buildDeck();
const BIG = 11;
const meldCards = (m) => m.cards.map((mc) => mc.card);
const least = (list, cost) => list.reduce((b, x) => { const v = cost(x); return !b || v < b.v ? { x, v } : b; }, null)?.x;

export function botMove(r, level = 'mid', rng = Math.random) {
  const hand = r.yourHand;
  if (r.allowedActions.includes('SHOW_SPETO')) return ['SHOW_SPETO', {}];
  if (r.phase === 'DRAW') {
    const o = PICK[level](r, rng);
    if (o) return ['PICK_DISCARD', { targetIndex: o.i, plan: o.plan }];
    return r.lastTurn ? ['PASS', {}] : ['DRAW_STOCK', {}];
  }
  if (hand.length === 1) return ['KNOCK', { faceDownCardId: hand[0].id }];
  // ลงหมดมือได้ในตานี้ → น็อค (พอตัวมองออกบ้าง มือใหม่มองไม่ออก ยกเว้นเปิดจากมือไปแล้วซึ่งถอยไม่ได้)
  // มือใหญ่มากไม่ต้องหา: โอกาสหมดมือแทบไม่มี และการค้นกินเวลาเครื่อง
  if (r.openedFromHand || (hand.length <= BIG && (level === 'hard' || (level === 'mid' && rng() < W.midFinish)))) {
    const s = finishStep(hand, r.melds, r.youMelded);
    if (s?.meld) return ['MELD', { cardIds: s.meld.map((c) => c.id) }];
    if (s?.layoff) return ['LAYOFF', { cardId: s.layoff.id, meldId: r.melds[s.index].id }];
  }
  if (r.youMelded) {
    const sees = (p) => level === 'hard' || rng() < (level === 'mid' ? W.midSees : p); // มือใหม่มองข้ามบ่อย พอตัวหลุดบ้าง
    const g = bestGroups(hand).find((m) => hand.length - m.length >= 1);
    if (g && sees(0.75)) return ['MELD', { cardIds: g.map((c) => c.id) }];
    for (const c of hand) {
      const m = r.melds.find((x) => canLayOff(c, meldCards(x)));
      if (m && sees(0.45)) return ['LAYOFF', { cardId: c.id, meldId: m.id }];
    }
  }
  return ['DISCARD', { cardId: DROP[level](r, rng).id }];
}

// ---------- เลือกเกิดจากกองหรือจั่ว ----------
const PICK = {
  easy: (r, rng) => pickOptions(r).find((o) => o.gain.length <= 2 && rng() < 0.45),
  mid: (r) => pickOptions(r).find((o) => o.bonus > 0 || o.gain.length <= (r.youMelded ? 2 : 4)),
  hard: (r) => {
    const opts = pickOptions(r).map((o) => ({ o, v: afterPick(o, r) }));
    const best = opts.reduce((b, x) => (!b || x.v > b.v ? x : b), null);
    return best && best.v > handValue(r.yourHand, r.melds.map(meldCards), r.youMelded) + W.draw ? best.o : null;
  },
};
// น้ำหนักของเซียน จูนจากการจำลองแข่งกันเอง
export const W = { draw: 0.4, left: 0.5, open: 2.5, speto: 2, finish: 7, point: 0.02, near: 0.3, feed1: 0.6, feed2: 0.4, fool: 4, keep: 2, pile: 1.5, midFinish: 0.4, midSees: 0.75, midCare: 0.65 };

// มือนี้ดีแค่ไหน (หน่วยประมาณคะแนนในวง)
function handValue(hand, table, opened) {
  const used = new Set(bestGroups(hand).flat().map((c) => c.id));
  const left = hand.filter((c) => !used.has(c.id) && !(opened && table.some((m) => canLayOff(c, m))));
  const near = left.filter((c) => left.some((o) => o !== c && linked(c, o))).length;
  return -W.left * left.length + W.near * near - W.speto * left.filter(isSpeto).length
    - W.point * left.reduce((s, c) => s + faceValue(c.rank), 0) + (opened ? W.open : 0);
}
function afterPick(o, r) {
  const used = new Set((o.cards ?? [o.target]).map((c) => c.id));
  const hand = [...r.yourHand.filter((c) => !used.has(c.id)), ...o.gain];
  const table = r.melds.map((m) => (m === o.meld ? [...meldCards(m), o.target] : meldCards(m)));
  if (o.cards) table.push(o.cards);
  const laid = (o.cards ?? [o.target]).reduce((s, c) => s + faceValue(c.rank), 0);
  if (hand.length <= BIG && finishStep(hand, table, true)) return W.finish * (r.youMelded ? 1 : 2) + o.bonus;
  return handValue(hand, table, true) + o.bonus + W.point * laid;
}
const linked = (a, b) => a.rank === b.rank || (a.suit === b.suit && Math.abs(RANK_ORDER[a.rank] - RANK_ORDER[b.rank]) <= 2);

// ---------- เลือกใบทิ้ง ----------
const DROP = {
  easy: (r, rng) => {
    const used = new Set(bestGroups(r.yourHand).flat().map((c) => c.id));
    const free = r.yourHand.filter((c) => !used.has(c.id));
    const from = free.length ? free : r.yourHand;
    const safe = from.filter((c) => !discardRisk(c, r).cost); // เห็นว่าจะเสียแต้มแค่บางครั้ง
    const list = safe.length && rng() < 0.4 ? safe : from;
    return list[Math.floor(rng() * list.length)];
  },
  mid: (r, rng) => {
    const hand = r.yourHand;
    const careful = rng() < W.midCare; // บางตาก็ลืมดูว่าใบนี้ทิ้งแล้วเสียแต้ม
    const gap = (a, b) => Math.abs(RANK_ORDER[a.rank] - RANK_ORDER[b.rank]);
    const keep = (c) => hand.reduce((s, o) => s + (o === c ? 0 : o.rank === c.rank ? 3 : o.suit === c.suit && gap(o, c) <= 2 ? 4 - gap(o, c) : 0), 0);
    return least(hand, (c) => keep(c) + (careful ? discardRisk(c, r).cost * 3 : 0) + (isSpeto(c) ? 5 : 0));
  },
  hard: (r) => {
    const { yourHand: hand, discard: pile } = r;
    const seen = new Set([...hand, ...pile, ...r.melds.flatMap(meldCards)].map((c) => c.id));
    const unseen = DECK.filter((c) => !seen.has(c.id)); // นับไพ่: ใบที่ยังไม่โผล่ อยู่ในมือเพื่อนหรือกองจั่ว
    const others = r.playerIds.filter((id) => id !== r.you);
    const held = others.reduce((s, id) => s + r.handCounts[id], 0) / Math.max(1, unseen.length); // โอกาสที่ใบหนึ่งอยู่ในมือใครสักคน
    const next = r.playerIds[((r.currentSeat + r.direction) % 4 + 4) % 4];
    const few = r.handCounts[next] <= 4 ? 1 : 0; // คนถัดไปใกล้น็อค ระวังโง่
    const groups = new Set(bestGroups(hand).flat().map((c) => c.id));
    const special = (c) => isSpeto(c) || c.id === r.headId;
    return least(hand, (c) => {
      let cost = discardRisk(c, r).cost;
      // ใบเดียวจากมือเพื่อนก็เกิดได้ (ถ้ามีหัวหรือสเปโตในชุดด้วย = โดนปี้)
      for (const u of unseen) {
        const m = allMelds([...pile, c, u]).filter((x) => x.includes(c) && x.includes(u));
        if (!m.length) continue;
        const pee = m.some((x) => x.some((q) => q !== u && special(q))) ? 3 : 0;
        cost += held * (W.feed1 + pee + few * W.fool / 3);
      }
      const mates = unseen.filter((u) => linked(u, c));
      for (let i = 0; i < mates.length; i++) for (let j = i + 1; j < mates.length; j++) if (allMelds([c, mates[i], mates[j]]).length) cost += held * held * (W.feed2 / 3 + few * W.fool / 9);
      // ของที่เสียไปจากมือเรา: ชุดที่ครบแล้ว / ใบที่รอเข้าชุดและยังมีใบให้ลุ้น / ใบที่ใช้กับกองได้ตาหน้า
      if (groups.has(c.id)) cost += 4;
      for (const o of hand) if (o !== c && linked(o, c)) cost += W.keep * unseen.filter((u) => allMelds([c, o, u]).length).length / 2;
      if (allMelds([...pile, ...hand]).some((m) => m.includes(c) && m.some((q) => pile.includes(q)))) cost += W.pile;
      if (isSpeto(c)) cost += 2;
      return cost - W.point * faceValue(c.rank);
    });
  },
};
