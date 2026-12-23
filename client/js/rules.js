// ตัวช่วยฝั่งหน้าจอ: บอกว่าไพ่ใบไหนใช้ทำอะไรได้ (คำนวณจากข้อมูลที่ผู้เล่นเห็นอยู่แล้วเท่านั้น)
// กติกาใช้ไฟล์ชุดเดียวกับเซิร์ฟเวอร์ (เซิร์ฟเฉพาะ meld.js, constants.js, timeout.js — ดู server/app.js)
import { isValidMeld, isValidSet, canLayOff, allMelds, finishStep } from '../../server/game/meld.js';
import { RANK_ORDER, isSpeto } from '../../server/game/constants.js';
import { discardRisk, timeoutMove } from '../../server/game/timeout.js';

export { isValidMeld, isValidSet, canLayOff, allMelds, finishStep, isSpeto, RANK_ORDER, discardRisk, timeoutMove };
export const meldCards = (m) => m.cards.map((mc) => mc.card);
const without = (cards, used) => { const u = new Set(used.map((c) => c.id)); return cards.filter((c) => !u.has(c.id)); };

// แบ่งไพ่ในมือเป็นชุดที่ไม่ทับกัน ให้ใช้ไพ่ได้มากที่สุด
export function bestGroups(hand) {
  const melds = allMelds(hand);
  let best = { n: 0, groups: [] };
  (function go(i, used, groups, n) {
    if (n > best.n) best = { n, groups: groups.slice() };
    for (let k = i; k < melds.length; k++) {
      if (melds[k].some((c) => used.has(c.id))) continue;
      const u = new Set(used); melds[k].forEach((c) => u.add(c.id));
      groups.push(melds[k]); go(k + 1, u, groups, n + melds[k].length); groups.pop();
    }
  })(0, new Set(), [], 0);
  return best.groups;
}

// ทุกทางที่เกิด/ฝากด้วยใบจากกองทิ้งได้ในตานี้
export function pickOptions(r) {
  const out = []; const hand = r.yourHand;
  r.discard.forEach((target, i) => {
    const above = r.discard.slice(i + 1);
    const inAbove = new Set(above.map((c) => c.id));
    for (const m of allMelds([target, ...above, ...hand])) {
      if (!m.some((c) => c.id === target.id)) continue;
      const extra = m.filter((c) => c.id !== target.id);
      const gain = without(above, extra);
      const fromHand = extra.filter((c) => !inAbove.has(c.id)).length;
      if (hand.length - fromHand + gain.length < 1) continue;
      const bonus = m.reduce((s, c) => s + (c.id === r.headId ? 3 : 0) + (isSpeto(c) ? 3 : 0), 0);
      out.push({ i, target, cards: m, gain, bonus, head: m.some((c) => c.id === r.headId), speto: m.some(isSpeto), plan: { meldCardIds: extra.map((c) => c.id) } });
    }
    if (r.youMelded) {
      for (const m of r.melds) {
        if (!canLayOff(target, meldCards(m))) continue;
        const bonus = (target.id === r.headId ? 3 : 0) + (isSpeto(target) ? 3 : 0);
        out.push({ i, target, meld: m, gain: above, bonus, head: target.id === r.headId, speto: isSpeto(target), plan: { layoffMeldId: m.id } });
      }
    }
  });
  return out.sort((a, b) => b.bonus - a.bonus || a.gain.length - b.gain.length || (b.cards?.length ?? 1) - (a.cards?.length ?? 1));
}

// ตรวจไพ่ที่เลือกว่าเกิดได้ไหม พร้อมเหตุผลที่คนอ่านรู้เรื่อง
export function checkMeld(sel, r) {
  if (sel.length < 3) return { ok: false, why: '' };
  if (!isValidMeld(sel)) return { ok: false, why: 'ไพ่ที่เลือกยังไม่เป็นตองหรือเรียง' };
  if (r.yourHand.length - sel.length < 1) return { ok: false, why: 'ต้องเหลือใบปิดไว้ 1 ใบ' };
  if (!r.youMelded || r.openedFromHand) {
    if (!finishStep(without(r.yourHand, sel), [...r.melds.map(meldCards), sel])) {
      return { ok: false, why: r.openedFromHand ? 'ลงชุดนี้แล้วจะน็อคไม่ได้' : 'เกิดครั้งแรกต้องใช้ใบจากกองทิ้ง เว้นแต่ลงหมดมือได้ในตานี้' };
    }
  }
  return { ok: true, name: isValidSet(sel) ? 'ตอง' : 'เรียง' };
}

// ชุดบนโต๊ะที่ฝากใบนี้ได้
export function layoffTargets(card, r) {
  if (!r.youMelded || r.yourHand.length <= 1) return [];
  return r.melds.filter((m) => canLayOff(card, meldCards(m)) && (!r.openedFromHand
    || finishStep(without(r.yourHand, [card]), r.melds.map((x) => (x === m ? [...meldCards(x), card] : meldCards(x))))));
}

// ใครจ่ายใคร: จับคู่ยอดเสียกับยอดได้จนหมด
export function settle(rows) {
  const lose = rows.filter((x) => x.money < 0).map((x) => ({ ...x, left: -x.money })).sort((a, b) => b.left - a.left);
  const win = rows.filter((x) => x.money > 0).map((x) => ({ ...x, left: x.money })).sort((a, b) => b.left - a.left);
  const out = [];
  while (lose.length && win.length) {
    const amt = Math.min(lose[0].left, win[0].left);
    out.push({ from: lose[0].playerId, to: win[0].playerId, amount: amt });
    lose[0].left -= amt; win[0].left -= amt;
    if (!lose[0].left) lose.shift(); if (!win[0].left) win.shift();
  }
  return out;
}
