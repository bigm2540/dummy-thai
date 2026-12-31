// ระบบคะแนน — แต้มสุทธิ, จัดอันดับ, คะแนนน็อค, โบนัส, บทลงโทษ (zero-sum)
// อ้างอิง: docs/01-กติกาเกม.md ข้อ 7-9 · docs/07-การคิดเงิน.md

import { faceValue, isSpeto } from './constants.js';

// ค่าคะแนนทั้งหมด (custom ได้ตอนสร้างห้อง)
export const DEFAULT_CONFIG = Object.freeze({
  lossTiers: [-1, -2, -3],                        // เสียน้อย / กลาง / มาก
  knockMultiplier: { normal: 1, dark: 2, color: 2, darkColor: 4 },
  // โบนัส: perOther = คนอื่นจ่ายคนละเท่าไร (ผู้ทำได้ = perOther × จำนวนคนอื่น) → zero-sum
  bonus: { headMeld: 1, spetoMeld: 1, closeCard: 1, showSpeto: 2 },
  spetoLayoffOther: 3,                            // ฝากสเปโตเข้าชุดคนอื่น (1-ต่อ-1)
  spetoLayoffSelf: 1,                             // ฝากเข้าชุดตัวเอง (คนอื่นจ่ายคนละ)
  tingPenalty: 1,                                 // ทิ้งดัมมี่/เต็ม (คนทิ้งจ่ายคนอื่นคนละ)
  peeBoth: 2, peeSingle: 1,                        // ปี้ (คนทิ้งจ่ายคนอื่นคนละ)
  ngohRule: 'all',                                // คนโง่จ่ายแบบไหน (ดู NGOH_RULES) ตั้งตอนสร้างห้อง
  ngohEach: 1,                                    // แบบ each: คนโง่จ่ายคนอื่นคนละ (ไม่คูณตามแบบน็อค)
  amSpeto: 1,                                     // อมสเปโต (ผู้อมจ่ายคนอื่นคนละ ต่อ 1 ใบ)
  moneyRate: 1,                                   // บาทต่อคะแนน
});

// all = คนโง่จ่ายแทนทั้งวง คนอื่นไม่เสีย
// each = คนโง่จ่ายคนอื่นคนละแต้มเหมือนปี้ แล้วทุกคนยังเสียน้อย/กลาง/มากตามแต้มสุทธิเหมือนน็อคปกติ
export const NGOH_RULES = Object.freeze(['all', 'each']);
export const cleanNgohRule = (v) => (NGOH_RULES.includes(v) ? v : DEFAULT_CONFIG.ngohRule);

// ---------- แต้มไพ่ (สำหรับจัดอันดับ) ----------

// ไพ่ค้างมือ: สเปโต=50, อื่นๆ=หน้าไพ่
export function deadwoodPoints(card) {
  return isSpeto(card) ? 50 : faceValue(card.rank);
}

// ไพ่ที่เกิด: ไพ่หัว=50 (100 ถ้าเป็นสเปโต), สเปโต=50, อื่นๆ=หน้าไพ่
export function meldedPoints(card, headId) {
  if (card.id === headId) return isSpeto(card) ? 100 : 50;
  if (isSpeto(card)) return 50;
  return faceValue(card.rank);
}

// แต้มสุทธิ = แต้มที่เกิด − แต้มค้างมือ
export function playerNet({ melded = [], hand = [] }, headId) {
  const m = melded.reduce((s, c) => s + meldedPoints(c, headId), 0);
  const h = hand.reduce((s, c) => s + deadwoodPoints(c), 0);
  return m - h;
}

// ---------- delta helpers (ทุกตัว zero-sum) ----------
// คืน array ของ { id, amount }

// ผู้ทำเก็บจากคนอื่นคนละ perOther (เกิดหัว/สเปโต/ใบปิด/โชว์/ฝากตัวเอง)
export function collectFromOthers(achieverId, allIds, perOther) {
  const others = allIds.filter((id) => id !== achieverId);
  return [
    { id: achieverId, amount: perOther * others.length },
    ...others.map((id) => ({ id, amount: -perOther })),
  ];
}

// ผู้ทำจ่ายให้คนอื่นคนละ perOther (ทิ้งดัมมี่/เต็ม, ปี้, อม)
export function payToOthers(actorId, allIds, perOther) {
  const others = allIds.filter((id) => id !== actorId);
  return [
    { id: actorId, amount: -perOther * others.length },
    ...others.map((id) => ({ id, amount: perOther })),
  ];
}

// โอน 1-ต่อ-1 (ฝากสเปโตคนอื่น, โง่)
export function payOne(fromId, toId, amount) {
  return [
    { id: fromId, amount: -amount },
    { id: toId, amount: amount },
  ];
}

// เรียง net มาก→น้อย · เสมอ → ดูการ์ดที่แต่ละคนเปิดได้ (lot น้อยกว่า = อยู่หน้า) · ไม่มีการ์ด → จับสลากให้ ทุกคนมีโอกาสเท่ากันแม้เสมอกัน 3-4 คน
export function sortByNet(list, rng = Math.random) {
  return list.map((l) => ({ l, lot: l.lot ?? rng() })).sort((a, b) => b.l.net - a.l.net || a.lot - b.lot).map((x) => x.l);
}

// ---------- จัดอันดับผู้แพ้ ----------
// losers: [{ id, net, forcedBig }]  (forcedBig=true ถ้าโง่/มืด)
// คืน { [id]: tierAmount } (ก่อนคูณตัวคูณน็อค)
export function rankLosers(losers, config = DEFAULT_CONFIG, rng = Math.random) {
  const tiers = config.lossTiers;            // [-1,-2,-3] (น้อย→มาก)
  const bigTier = tiers[tiers.length - 1];   // -3
  const result = {};

  const forced = losers.filter((l) => l.forcedBig);
  const rest = losers.filter((l) => !l.forcedBig);

  for (const l of forced) result[l.id] = bigTier; // โง่/มืด = เสียมากเสมอ

  // ที่เหลือ: เรียง net มาก→น้อย (เสมอ → สุ่ม) ลงช่องที่เหลือ เริ่มจากเสียน้อย
  const sorted = sortByNet(rest, rng);
  const restTiers = tiers.slice(0, rest.length); // ช่องที่เหลือ (เริ่มจากเสียน้อย)
  sorted.forEach((l, i) => { result[l.id] = restTiers[i]; });

  return result;
}

// ---------- placement (ผลแพ้ชนะประจำรอบ) ----------

// น็อคปกติ: จัดอันดับผู้แพ้ → คูณตัวคูณ → คนน็อคเก็บผลรวม (zero-sum)
export function placementNormal(knockerId, losers, knockType, config = DEFAULT_CONFIG, rng = Math.random) {
  const mult = config.knockMultiplier[knockType] ?? 1;
  const ranked = rankLosers(losers, config, rng);
  const deltas = {};
  let sum = 0;
  for (const [id, tier] of Object.entries(ranked)) {
    deltas[id] = tier * mult;
    sum += deltas[id];
  }
  deltas[knockerId] = -sum; // คนน็อคได้ = ผลรวมที่ผู้แพ้เสีย
  return deltas;
}

// ใครเสียช่องไหน → { mult, tiers: { [id]: 0 เสียน้อย | 1 เสียกลาง | 2 เสียมาก } } (ให้หน้าจอเรียกชื่อถูก)
export function lossTiersOf(deltas, knockType, config = DEFAULT_CONFIG) {
  const mult = config.knockMultiplier[knockType] ?? 1;
  const tiers = {};
  for (const [id, amount] of Object.entries(deltas)) {
    const i = config.lossTiers.indexOf(amount / mult);
    if (i >= 0) tiers[id] = i;
  }
  return { mult, tiers };
}

// น็อคจากการโง่: คนโง่จ่ายแทนทั้งวง = ยอดที่คนแพ้ทั้ง 3 คนต้องเสียรวมกัน × ตัวคูณ (คนอื่น 0)
// คนโง่และคนมืดนับเสียมาก (3) · ที่เหลือเสียน้อย/กลางตามแต้มสุทธิ → มืดอื่น 0/1/2 คน = 6/7/9
// losers: เหมือน rankLosers และต้องมีคนโง่อยู่ด้วย
// multOverride: ใส่ตัวคูณตรงๆ (เช่น โง่มืดจนชนมืด = ×4) ทับค่าจาก knockType
// คืน { deltas, shares: { [id]: ส่วนของแต่ละคนก่อนคูณ (เลขบวก) }, mult }
export function placementNgoh(knockerId, foolId, losers, knockType, config = DEFAULT_CONFIG, multOverride = null, rng = Math.random) {
  const mult = multOverride ?? config.knockMultiplier[knockType] ?? 1;
  const ranked = rankLosers(losers.map((l) => (l.id === foolId ? { ...l, forcedBig: true } : l)), config, rng);
  const shares = Object.fromEntries(Object.entries(ranked).map(([id, tier]) => [id, -tier]));
  const amount = Object.values(shares).reduce((a, b) => a + b, 0) * mult;
  return { deltas: { [knockerId]: amount, [foolId]: -amount }, shares, mult };
}

// ---------- รวม + เงิน ----------

// รวม delta หลายชุดเป็นคะแนนต่อคน
// รับได้ทั้ง array ของ {id, amount} (helpers) และ object {id: amount} (placement)
export function aggregate(...deltaLists) {
  const total = {};
  for (const d of deltaLists) {
    if (Array.isArray(d)) {
      for (const { id, amount } of d) total[id] = (total[id] || 0) + amount;
    } else {
      for (const [id, amount] of Object.entries(d)) total[id] = (total[id] || 0) + amount;
    }
  }
  return total;
}

// ตรวจ zero-sum (ผลรวมทุกคน = 0)
export function isZeroSum(totals) {
  return Object.values(totals).reduce((a, b) => a + b, 0) === 0;
}

// คะแนน → เงิน
export function toMoney(score, rate = DEFAULT_CONFIG.moneyRate) {
  return score * rate;
}
