// เครื่องยนต์รอบ (M4a) — สถานะรอบ + ลำดับตา + เกิด/ฝาก/ทิ้ง/น็อค + คิดคะแนนจบรอบ
// อ้างอิง: docs/01-กติกาเกม.md, docs/02-ออกแบบ-data-model.md
// หมายเหตุ: เก็บกอง/เกิดหัว/บทลงโทษการทิ้ง(ปี้/โง่/ทิ้งดัมมี่-เต็ม)/วนทิศ = M4b

import { buildDeck, shuffle, deal } from './deck.js';
import { isValidSet, isValidRun, isValidMeld, canLayOff, digDiscard, allMelds, fullWith, finishStep } from './meld.js';
import { isSpeto, RANK_ORDER, SPETO_IDS } from './constants.js';
import * as score from './scoring.js';

// ---------- helpers ----------
const currentPlayer = (s) => s.playerIds[s.currentSeat];
export const cardsPlacedBy = (s, pid) =>
  s.melds.flatMap((m) => m.cards).filter((mc) => mc.placedBy === pid).map((mc) => mc.card);

function requireTurn(s, pid) {
  if (s.status !== 'PLAYING') throw new Error('รอบจบแล้ว');
  if (currentPlayer(s) !== pid) throw new Error('ยังไม่ถึงตาคุณ');
}
function requirePhase(s, phase) {
  if (s.phase !== phase) throw new Error(`ทำตอนนี้ไม่ได้ (ต้องเป็นช่วง ${phase})`);
}
function takeFromHand(s, pid, cardIds) {
  const hand = s.hands[pid];
  const taken = [];
  for (const id of cardIds) {
    const i = hand.findIndex((c) => c.id === id);
    if (i < 0) throw new Error(`ไม่มีไพ่ ${id} ในมือ`);
    taken.push(hand[i]);
    hand.splice(i, 1);
  }
  return taken;
}
function objToDeltas(obj) {
  return Object.entries(obj).map(([id, amount]) => ({ id, amount }));
}
function addEvent(s, deltas, type, by, note, extra) {
  s.events.push({ type, by, note, turnNo: s.turnNo, deltas, ...extra });
}
function advanceTurn(s) {
  const n = s.playerIds.length;
  s.currentSeat = ((s.currentSeat + s.direction) % n + n) % n;
  s.turnNo += 1;
  s.phase = 'DRAW';
  s.drawnId = null;
}

// คะแนนสะสมในรอบ (รวมทุก event)
export function totals(s) {
  return score.aggregate(...s.events.map((e) => e.deltas));
}

// ---------- เริ่มรอบ ----------
// direction: ทิศเล่น (+1 ตามเข็ม / −1 ทวน) — ส่งต่อจากรอบก่อน (โง่ทำให้วนกลับด้านถาวรจนกว่าจะโง่อีก)
export function startRound({ playerIds, dealerSeat = 0, direction = 1, config = score.DEFAULT_CONFIG, deck } = {}) {
  const dk = deck || shuffle(buildDeck());
  const dealt = deal(dk, { players: playerIds.length });
  const hands = {};
  const playerStates = {};
  playerIds.forEach((id, i) => {
    hands[id] = dealt.hands[i];
    playerStates[id] = {
      hasMelded: false, firstMeldTurn: null, shownSpeto: false, hasPlayed: false,
      openedFromHand: false, // เปิดครั้งแรกจากมือ (จั่วแล้วเกิด) → ต้องน็อคตานั้น ไม่งั้นผิดกติกา
    };
  });
  return {
    playerIds,
    dealerSeat,
    currentSeat: dealerSeat,
    direction,
    turnNo: 1,
    phase: 'DRAW',
    stock: dealt.stock,
    discard: dealt.discard, // [head]
    headId: dealt.head.id,
    melds: [],
    meldSeq: 0,
    headMelded: false, // เกิดหัวได้ครั้งเดียวต่อรอบ
    discardInfo: {},   // { [cardId]: { by, turnNo } } — ใครทิ้ง/ตาไหน (สำหรับปี้/โง่) ไพ่หัวไม่นับ
    foolPickup: null,  // { knocker, turnNo, fool, card, meld } — หยิบใบที่เพิ่งถูกทิ้งใบเดียวไปเกิด (ถ้าน็อคตานี้ = โง่)
    drawnId: null,     // ใบที่เพิ่งจั่วในตานี้ (หมดเวลา = ระบบทิ้งใบนี้ก่อน)
    lastTurn: false,   // ตาสุดท้าย (กองจั่วหมด) — จั่วไม่ได้ เก็บกอง+น็อคเท่านั้น
    lastDrawerId: null, // คนจั่วใบสุดท้ายของกอง
    starterId: null,   // คนเริ่มรอบถัดไป เมื่อไม่ใช่คนชนะ (กองหมด)
    hands,
    playerStates,
    status: 'PLAYING',
    lots: null,        // แต้มเท่ากันตอนจบรอบ → รอคนที่เท่ากันกดเลือกการ์ด (ดู "แต้มเท่ากัน")
    winnerId: null,
    events: [],
    config,
  };
}

// ---------- ขั้นจั่ว ----------
export function drawStock(s, pid) {
  requireTurn(s, pid);
  requirePhase(s, 'DRAW');
  s.playerStates[pid].hasPlayed = true; // เริ่มเล่นตาตัวเอง → หมดสิทธิ์โชว์สเปโต
  if (s.stock.length === 0) {
    throw new Error('กองจั่วหมด — ตาสุดท้าย จั่วไม่ได้ (เกิดจากกองแล้วน็อค หรือผ่าน)');
  }
  const card = s.stock.shift();
  s.hands[pid].push(card);
  if (s.stock.length === 0) s.lastDrawerId = pid;
  s.drawnId = card.id;
  s.phase = 'ACTION';
  return s;
}

// ผ่านตาสุดท้าย (ไม่น็อค) → จบรอบทันที จัดอันดับแต้มสุทธิ
export function passTurn(s, pid, rng = Math.random) {
  requireTurn(s, pid);
  requirePhase(s, 'DRAW'); // เกิดจากกองแล้วต้องเล่นต่อหรือย้อน ผ่านไม่ได้ (ตรงกับ allowedActions)
  s.playerStates[pid].hasPlayed = true;
  if (!s.lastTurn) throw new Error('ผ่านตาได้เฉพาะตาสุดท้าย (กองจั่วหมด)');
  endRoundStockOut(s, rng);
  return s;
}

// เก็บกอง: ขุดกองทิ้งจาก targetIndex — ใบเป้าหมายต้องเอาไปเกิดเป็นชุดของตัวเองทันที, ที่เหลือเข้ามือ
// ฝากจากกองตรงๆ ไม่ได้ (แม้เกิดแล้ว) — ใบที่ติดมือค่อยฝากทีหลังด้วย layoff()
// ชุดที่เกิดต้องมีไพ่จากมืออย่างน้อย 1 ใบ เก็บชุดที่อยู่ในกองล้วนๆ (เช่นที่เพิ่งทิ้งเต็ม) ไปเกิดไม่ได้
// plan: { meldCardIds: [...] } ไพ่ที่เอามาเกิดร่วมกับ target
export function pickDiscard(s, pid, targetIndex, plan = {}) {
  requireTurn(s, pid);
  requirePhase(s, 'DRAW');
  if (!plan.meldCardIds) throw new Error('เก็บจากกองต้องเอาใบนั้นมาเกิดก่อน แล้วค่อยฝากใบที่ติดมา');
  const topId = s.discard[s.discard.length - 1]?.id; // ใบบนสุด (ใบที่ทิ้งล่าสุด) — ใช้ตัดสินโง่
  const { target, picked, remaining } = digDiscard(s.discard, targetIndex);

  // ไพ่ที่จะเอามาเข้าชุดกับ target ได้ทั้งจาก "มือ" และ "ใบที่ขุดติดมา" (picked)
  const fromHand = [];
  const meldExtra = plan.meldCardIds.map((id) => {
    const inPicked = picked.find((c) => c.id === id);
    if (inPicked) return inPicked;
    const inHand = s.hands[pid].find((c) => c.id === id);
    if (inHand) { fromHand.push(id); return inHand; }
    throw new Error(`ไม่มีไพ่ ${id} ในมือหรือในกองที่ขุด`);
  });
  const cards = [target, ...meldExtra];
  if (!isValidMeld(cards)) throw new Error('ไพ่ที่ขุดประกอบเป็นชุดไม่ได้');
  if (!fromHand.length) throw new Error('ต้องมีไพ่ในมือร่วมเกิดอย่างน้อย 1 ใบ');
  const pickedUnused = picked.filter((c) => !plan.meldCardIds.includes(c.id));
  if (s.hands[pid].length - fromHand.length + pickedUnused.length < 1) {
    throw new Error('ต้องเหลือใบปิดอย่างน้อย 1 ใบ — ถ้าจะลงหมดให้น็อค');
  }
  s.playerStates[pid].hasPlayed = true; // เริ่มเล่นตาตัวเอง → หมดสิทธิ์โชว์สเปโต
  s.discard = remaining;
  takeFromHand(s, pid, fromHand);
  s.hands[pid].push(...pickedUnused);
  noteDug(s, pickedUnused);
  placeMeld(s, pid, cards);
  applyMeldBonuses(s, pid, cards);
  applyPee(s, pid, cards, fromHand);

  // โง่: หยิบใบที่คนก่อนหน้าเพิ่งทิ้งใบเดียว (ใบบนสุด) ไปเกิดกับไพ่ในมือ แล้วน็อคตานี้
  // ขุดตั้งแต่ใบที่ลึกกว่านั้น ไม่โง่ แม้ใบบนสุดจะอยู่ในชุดด้วย
  const top = target.id === topId && s.discardInfo[topId];
  s.foolPickup = (top && top.turnNo === s.turnNo - 1 && top.by !== pid)
    ? { knocker: pid, turnNo: s.turnNo, fool: top.by, card: target, meld: cards }
    : null;

  s.phase = 'ACTION';
  return s;
}

// ใบที่ขุดติดมือในตานี้ ถ้าลงต่อในตาเดียวกันยังนับเป็น "มาจากกอง" (ปี้) ไม่ใช่ไพ่ในมือเดิม
const noteDug = (s, cards) => { s.dug = { turnNo: s.turnNo, ids: cards.map((c) => c.id) }; };

// ปี้: ทิ้งแล้วคนเก็บใช้ไพ่ในมือแค่ใบเดียวก็เกิดได้ และชุดนั้นมีหัว/สเปโต
// สเปโตนับทุกที่: อยู่ในกองก่อนแล้ว เป็นใบที่ทิ้ง หรือเป็นใบเดียวจากมือคนเก็บ · ต้องใช้ไพ่ในมือ 2 ใบขึ้นไปไม่นับ
// หมดอายุเมื่อวนครบรอบกลับมาถึงคนทิ้ง · ได้ทั้งหัว+สเปโต = peeBoth (−2/คน), อย่างเดียว = peeSingle (−1/คน)
function applyPee(s, digger, meldCards, fromHand) {
  const hand = meldCards.filter((c) => fromHand.includes(c.id));
  const pile = meldCards.filter((c) => !fromHand.includes(c.id));
  const thrownAt = (c) => s.discardInfo[c.id]?.turnNo ?? 0; // ไพ่หัวที่หงายตอนแจก = 0
  for (const x of pile) {
    const by = s.discardInfo[x.id]?.by;
    if (!by || by === digger || s.turnNo - thrownAt(x) >= s.playerIds.length) continue;
    // ลงเกินจำเป็นได้ (เช่นลงเรียง 4) จึงดูว่ามีไพ่ในมือใบเดียวที่พอให้เกิดหรือไม่ แล้วยึดทางที่ได้ใบพิเศษมากสุด
    const upToX = pile.filter((c) => c === x || thrownAt(c) < thrownAt(x)); // กองตอนที่เพิ่งทิ้ง x
    const kinds = [[], ...hand.map((c) => [c])]
      .flatMap((one) => allMelds([...upToX, ...one]))
      .filter((m) => m.includes(x))
      .map((m) => [m.some((c) => c.id === s.headId) && 'หัว', m.some(isSpeto) && 'สเปโต'].filter(Boolean))
      .reduce((best, k) => (k.length > best.length ? k : best), []);
    if (!kinds.length) continue;
    const per = kinds.length === 2 ? s.config.peeBoth : s.config.peeSingle;
    addEvent(s, score.payToOthers(by, s.playerIds, per), 'PEE', by, `ปี้ ${kinds.join('+')} (${x.id})`,
      { recap: { from: by, picker: digger, card: x, meld: meldCards, kinds } }); // ใช้เฉลยท้ายรอบ
  }
}

// ---------- ขั้นแอคชัน ----------
// วางชุดที่เกิดลงโต๊ะ + ตั้ง hasMelded/firstMeldTurn
function placeMeld(s, pid, cards) {
  const m = {
    id: `meld${++s.meldSeq}`,
    type: isValidSet(cards) ? 'SET' : 'RUN',
    ownerId: pid,
    cards: cards.map((c) => ({ card: c, placedBy: pid })),
  };
  s.melds.push(m);
  const ps = s.playerStates[pid];
  ps.hasMelded = true;
  if (ps.firstMeldTurn === null) ps.firstMeldTurn = s.turnNo;
  return m;
}

// โบนัสตอนเกิด: เกิดหัว (ครั้งเดียว/รอบ) + เกิดสเปโต (หัวอาจเป็นสเปโตได้ทั้งคู่)
function applyMeldBonuses(s, pid, cards) {
  for (const c of cards) {
    if (c.id === s.headId && !s.headMelded) {
      s.headMelded = true;
      addEvent(s, score.collectFromOthers(pid, s.playerIds, s.config.bonus.headMeld),
        'HEAD_MELD', pid, `เกิดหัว ${c.id}`);
    }
    if (isSpeto(c)) {
      addEvent(s, score.collectFromOthers(pid, s.playerIds, s.config.bonus.spetoMeld),
        'SPETO_MELD', pid, `เกิดสเปโต ${c.id}`);
    }
  }
}

// ฝากสเปโต: เข้าชุดตัวเอง = +3/คนอื่น−1 · เข้าชุดคนอื่น = +3/ผู้เสีย−3 (ผู้เสีย=placedBy ใบที่ไปต่อ)
function applySpetoLayoff(s, layer, meld, card) {
  if (meld.ownerId === layer) {
    addEvent(s, score.collectFromOthers(layer, s.playerIds, s.config.spetoLayoffSelf),
      'SPETO_LAYOFF_SELF', layer, `ฝากสเปโตเข้าชุดตัวเอง ${card.id}`);
  } else {
    const payer = spetoNeighborPlacedBy(meld, card);
    addEvent(s, score.payOne(payer, layer, s.config.spetoLayoffOther),
      'SPETO_LAYOFF_OTHER', layer, `ฝากสเปโต ${card.id} → ผู้เสีย ${payer}`);
  }
}

// หา "ใบที่สเปโตไปต่อ" — เรียง: ไพ่อันดับติดกัน (±1); ตอง: ไม่มีใบก่อนหน้า → เจ้าของชุดเสีย
function spetoNeighborPlacedBy(meld, speto) {
  const ro = RANK_ORDER[speto.rank];
  const neighbor = meld.cards.find(
    (mc) => mc.card.id !== speto.id && Math.abs(RANK_ORDER[mc.card.rank] - ro) === 1,
  );
  return neighbor ? neighbor.placedBy : meld.ownerId;
}

// โชว์สเปโต: ได้ครบ 2 ใบตอนแจก → โชว์รับโบนัส +6/คนอื่น−2 (โชว์ได้จนกว่าจะเล่นตาแรกของตัวเอง)
export function showSpeto(s, pid) {
  if (s.status !== 'PLAYING') throw new Error('รอบจบแล้ว');
  const ps = s.playerStates[pid];
  if (ps.hasPlayed) throw new Error('โชว์สเปโตได้ก่อนเล่นตาแรกของตัวเองเท่านั้น');
  if (ps.shownSpeto) throw new Error('โชว์สเปโตไปแล้ว');
  const hand = s.hands[pid];
  if (!SPETO_IDS.every((id) => hand.some((c) => c.id === id))) {
    throw new Error('ต้องมีสเปโตครบ 2 ใบ (2♣ + Q♠) ตอนแจก');
  }
  ps.shownSpeto = true;
  addEvent(s, score.collectFromOthers(pid, s.playerIds, s.config.bonus.showSpeto),
    'SHOW_SPETO', pid, 'โชว์สเปโตครบ 2 ใบ');
  return s;
}

export function meld(s, pid, cardIds) {
  requireTurn(s, pid);
  requirePhase(s, 'ACTION');
  const cards = cardIds.map((id) => s.hands[pid].find((c) => c.id === id));
  if (cards.some((c) => !c)) throw new Error('ไม่มีไพ่บางใบในมือ');
  if (!isValidMeld(cards)) throw new Error('ชุดไพ่ไม่ถูกกติกา (ต้องเป็นตอง/เรียง)');
  if (s.hands[pid].length - cardIds.length < 1) {
    throw new Error('ต้องเหลือใบปิดอย่างน้อย 1 ใบ — ถ้าจะลงหมดให้น็อค');
  }
  const openingFromHand = !s.playerStates[pid].hasMelded; // ครั้งแรกของคนนี้ + ลงจากมือ
  // กันเกมค้าง: เปิดจากมือแล้วทิ้งไม่ได้ → ทุกก้าวต้องยังไปต่อจนน็อคได้ (เช็กก่อนแก้ state)
  if (openingFromHand || s.playerStates[pid].openedFromHand) {
    const rest = s.hands[pid].filter((c) => !cardIds.includes(c.id));
    if (!finishStep(rest, [...s.melds, cards])) {
      throw new Error(openingFromHand
        ? 'เกิดครั้งแรกต้องใช้ใบจากกองทิ้ง เว้นแต่ลงหมดมือได้ในตานี้'
        : 'ลงชุดนี้แล้วจะน็อคไม่ได้');
    }
  }
  takeFromHand(s, pid, cardIds);
  const m = placeMeld(s, pid, cards);
  // กฎ: เปิดครั้งแรกต้องเก็บกอง/หัว — เปิดจากมือได้เฉพาะถ้าจะน็อคมืดตานี้ (ตั้ง flag, บล็อกตอนทิ้ง)
  if (openingFromHand) s.playerStates[pid].openedFromHand = true;
  applyMeldBonuses(s, pid, cards); // หัวอยู่ในกองทิ้งเสมอ → ไม่เกิดหัวจากมือ แต่เกิดสเปโตได้
  const dug = s.dug?.turnNo === s.turnNo ? s.dug.ids : [];
  applyPee(s, pid, cards, cardIds.filter((id) => !dug.includes(id)));
  return m;
}

export function layoff(s, pid, cardId, meldId) {
  requireTurn(s, pid);
  requirePhase(s, 'ACTION');
  if (!s.playerStates[pid].hasMelded) throw new Error('ต้องเกิดของตัวเองก่อนถึงจะฝากได้');
  const m = s.melds.find((x) => x.id === meldId);
  if (!m) throw new Error('ไม่พบชุดที่จะฝาก');
  const card = s.hands[pid].find((c) => c.id === cardId);
  if (!card) throw new Error(`ไม่มีไพ่ ${cardId} ในมือ`);
  if (!canLayOff(card, m.cards.map((mc) => mc.card))) throw new Error('ฝากเข้าชุดนี้ไม่ได้');
  if (s.hands[pid].length <= 1) {
    throw new Error('ต้องเหลือใบปิดอย่างน้อย 1 ใบ — ถ้าจะลงหมดให้น็อค');
  }
  if (s.playerStates[pid].openedFromHand) { // กันเกมค้าง แบบเดียวกับ meld()
    const rest = s.hands[pid].filter((c) => c.id !== cardId);
    const table = s.melds.map((x) => {
      const inMeld = x.cards.map((mc) => mc.card);
      return x === m ? [...inMeld, card] : inMeld;
    });
    if (!finishStep(rest, table)) throw new Error('ฝากใบนี้แล้วจะน็อคไม่ได้');
  }
  takeFromHand(s, pid, [cardId]);
  m.cards.push({ card, placedBy: pid });
  // ไพ่หัวอยู่ก้นกอง เอาออกได้ทางเกิดเท่านั้น จึงมีแค่โบนัสฝากสเปโต (ไม่ใช่เกิดสเปโต)
  if (isSpeto(card)) applySpetoLayoff(s, pid, m, card);
  return s;
}

// ---------- จบตา: ทิ้ง / น็อค ----------

// โทษการทิ้ง (คิดทันทีจากข้อมูลสาธารณะ) — ทิ้งดัมมี่ + ทิ้งเต็ม ซ้อนกันได้
function applyDiscardPenalties(s, pid, card) {
  // ทิ้งดัมมี่: ใบที่ทิ้งฝากเข้าชุดบนโต๊ะได้
  const dummy = s.melds.some((m) => canLayOff(card, m.cards.map((mc) => mc.card)));
  if (dummy) {
    addEvent(s, score.payToOthers(pid, s.playerIds, s.config.tingPenalty),
      'TING_DUMMY', pid, `ทิ้งดัมมี่ ${card.id}`);
  }
  // ทิ้งเต็ม: ใบที่ทิ้ง + กองทิ้ง เป็นชุดสมบูรณ์ที่ขุดได้
  if (fullWith(s.discard.slice(0, -1), card)) {
    addEvent(s, score.payToOthers(pid, s.playerIds, s.config.tingPenalty),
      'TING_FULL', pid, `ทิ้งเต็ม ${card.id}`);
  }
}

export function discard(s, pid, cardId) {
  requireTurn(s, pid);
  requirePhase(s, 'ACTION');
  if (s.playerStates[pid].openedFromHand) {
    throw new Error('เกิดครั้งแรกจากมือแล้ว ต้องลงต่อให้น็อคในตานี้ ทิ้งไม่ได้');
  }
  if (s.hands[pid].length <= 1) {
    throw new Error('เหลือไพ่ใบเดียว — ต้องน็อค (ทิ้งใบสุดท้ายไม่ได้)');
  }
  const [card] = takeFromHand(s, pid, [cardId]);
  s.discard.push(card);
  s.discardInfo[card.id] = { by: pid, turnNo: s.turnNo }; // ใครทิ้ง/ตาไหน (ปี้/โง่)
  applyDiscardPenalties(s, pid, card); // ทิ้งดัมมี่/ทิ้งเต็ม (คิดทันที)
  if (s.lastTurn) { endRoundStockOut(s); return s; } // ทิ้งในตาสุดท้าย = ไม่น็อค → จบรอบ
  advanceTurn(s);
  if (s.stock.length === 0) s.lastTurn = true; // กองจั่วหมดแล้ว → คนถัดไปเล่นตาสุดท้าย
  return s;
}

function detectKnockType(s, knocker) {
  const dark = s.playerStates[knocker].firstMeldTurn === s.turnNo; // เกิดครั้งแรกตานี้ = น็อคมืด
  const laid = cardsPlacedBy(s, knocker);
  const color = laid.length > 0 && laid.every((c) => c.suit === laid[0].suit);
  if (dark && color) return 'darkColor';
  if (dark) return 'dark';
  if (color) return 'color';
  return 'normal';
}

export function knock(s, pid, faceDownCardId, rng = Math.random) {
  requireTurn(s, pid);
  requirePhase(s, 'ACTION');
  const hand = s.hands[pid];
  if (hand.length !== 1) throw new Error('น็อคได้เมื่อเหลือไพ่ใบเดียว (ใบปิด)');
  if (hand[0].id !== faceDownCardId) throw new Error('ใบปิดไม่ตรง');
  s.playerStates[pid].openedFromHand = false; // น็อค = เปิดจากมือถูกกติกา (น็อคมืด) แล้ว

  const knockType = detectKnockType(s, pid);
  const faceDown = hand[0];
  s.winnerId = pid;

  // ผู้แพ้ = อีก 3 คน
  const losers = s.playerIds.filter((id) => id !== pid).map((id) => ({
    id,
    net: score.playerNet({ melded: cardsPlacedBy(s, id), hand: s.hands[id] }, s.headId),
    forcedBig: !s.playerStates[id].hasMelded, // มืด = ไม่เกิดเลย → เสียมาก
  }));

  // โง่: ตานี้คนน็อคหยิบใบที่เพิ่งถูกทิ้งใบเดียวไปเกิด → คนทิ้งใบนั้นจ่ายตาม config.ngohRule + วนทิศ
  const f = s.foolPickup;
  const ngoh = f && f.knocker === pid && f.turnNo === s.turnNo ? { fool: f.fool, card: f.card, meld: f.meld } : null;
  closeRound(s, { type: 'KNOCK', by: pid, knockType, closeCard: faceDown, ngoh, list: losers }, rng);
  return s;
}

// กองจั่วหมด ไม่มีคนน็อค → คนแต้มสุทธิสูงสุดชนะ (ไล่อันดับเหมือนน็อคปกติ ×1)
// อมสเปโต: ทุกคนที่ถือ รวมผู้ชนะ (ไม่ได้เกิด=เสียอม)
function endRoundStockOut(s, rng = Math.random) {
  const list = s.playerIds.map((id) => ({
    id,
    net: score.playerNet({ melded: cardsPlacedBy(s, id), hand: s.hands[id] }, s.headId),
    forcedBig: !s.playerStates[id].hasMelded,
  }));
  closeRound(s, { type: 'STOCK_OUT', by: null, knockType: 'normal', closeCard: null, ngoh: null, list }, rng);
}

// ---------- แต้มเท่ากัน: คนที่เท่ากันกดเลือกการ์ดคว่ำคนละใบ ----------
// end = เรื่องจบรอบที่ยังไม่คิดแต้ม · s.lots = { end, groups } · status = 'LOTS' จนทุกคนเลือกครบ แล้วจึงคิดแต้มเป็น 'ENDED'
// การ์ดเป็นสำรับแยก เลขไม่ซ้ำกันในกลุ่ม จึงไม่มีทางเท่ากันอีก · ใบใหญ่กว่าชนะ/เสียน้อยกว่า
export const LOT_CARDS = 5; // มากกว่าคนที่เท่ากันเสมอ (สูงสุด 4) คนสุดท้ายจึงยังได้เลือก
const LOT_RANKS = Object.keys(RANK_ORDER).filter((r) => r !== '2' && r !== 'Q'); // เลี่ยงเลขที่ชวนให้นึกว่าเป็นสเปโต

// กลุ่มที่ต้องตัดสินด้วยการ์ด: เฉพาะที่เท่ากันแล้วผลต่าง
export function tiedGroups(end, config) {
  if (end.ngoh && config.ngohRule === 'all') return []; // จ่ายแทนทั้งวง: ใครน้อยใครกลางยอดเท่าเดิม
  const top = end.type === 'STOCK_OUT' ? Math.max(...end.list.map((l) => l.net)) : null;
  return [...new Set(end.list.map((l) => l.net))].sort((a, b) => b - a).map((net) => {
    const win = net === top; // แย่งกันชนะ: คนมืดก็มีสิทธิ์ · แย่งช่องเสีย: คนมืดเสียมากอยู่แล้ว ไม่ต้องเลือก
    return { win, net, ids: end.list.filter((l) => l.net === net && (win || !l.forcedBig)).map((l) => l.id) };
  }).filter((g) => g.ids.length > 1);
}

function closeRound(s, end, rng) {
  const groups = tiedGroups(end, s.config);
  if (!groups.length) { settleRound(s, end, rng); return; }
  s.status = 'LOTS';
  s.lots = { end, groups: groups.map((g) => ({
    ...g,
    cards: shuffle(LOT_RANKS, rng).slice(0, LOT_CARDS).map((rank) => { const suit = 'SHDC'[Math.floor(rng() * 4)]; return { id: suit + rank, suit, rank }; }),
    picks: {}, // { [id]: ลำดับการ์ดที่เลือก }
    auto: [],  // คนที่ระบบเลือกให้ (หมดเวลา/หลุด)
  })) };
}

export const lotsPending = (s) => (s.status === 'LOTS' ? s.lots.groups.flatMap((g) => g.ids.filter((id) => !(id in g.picks))) : []);
export const freeLots = (g) => g.cards.map((_, i) => i).filter((i) => !Object.values(g.picks).includes(i));

// เลือกการ์ดใบที่ index (0-4) · ครบทุกคนแล้วเปิดพร้อมกันและคิดแต้ม
export function pickLot(s, pid, index, { auto = false, rng = Math.random } = {}) {
  if (s.status !== 'LOTS') throw new Error('ตอนนี้ไม่มีการ์ดให้เลือก');
  const g = s.lots.groups.find((x) => x.ids.includes(pid));
  if (!g) throw new Error('รอบนี้คุณไม่ต้องเลือกการ์ด');
  if (pid in g.picks) throw new Error('เลือกการ์ดไปแล้ว');
  if (!Number.isInteger(index) || index < 0 || index >= g.cards.length) throw new Error('ไม่มีการ์ดใบนี้');
  if (Object.values(g.picks).includes(index)) throw new Error('มีคนเลือกใบนี้ไปแล้ว');
  g.picks[pid] = index;
  if (auto) g.auto.push(pid);
  if (lotsPending(s).length) return s;
  const cardOf = Object.fromEntries(s.lots.groups.flatMap((x) => x.ids.map((id) => [id, x.cards[x.picks[id]]])));
  const { end } = s.lots;
  settleRound(s, { ...end, list: end.list.map((l) => (cardOf[l.id] ? { ...l, lot: -RANK_ORDER[cardOf[l.id].rank] } : l)) }, rng);
  return s;
}

// รู้อันดับครบแล้ว → คิดแต้มจบรอบ
function settleRound(s, end, rng) {
  const { type, knockType, closeCard, ngoh } = end;
  const won = type === 'STOCK_OUT' ? score.sortByNet(end.list, rng)[0].id : end.by;
  const losers = end.list.filter((l) => l.id !== won);
  s.winnerId = won;
  if (ngoh && s.config.ngohRule === 'all') {
    const isDark = knockType === 'dark' || knockType === 'darkColor';
    // โง่มืดจนชนมืด = น็อคมืดตั้งแต่ต้นรอบ (รอบแรกของตา) → ×4
    const chonMued = isDark && s.turnNo <= s.playerIds.length;
    const mult = chonMued ? 4 : null; // null = ใช้ตัวคูณตาม knockType
    const label = chonMued ? 'โง่มืดจนชนมืด' : isDark ? 'โง่มืด' : 'โง่';
    const n = score.placementNgoh(won, ngoh.fool, losers, knockType, s.config, mult, rng);
    addEvent(s, objToDeltas(n.deltas), 'KNOCK_NGOH', won, `${label} (${knockType})`, {
      shares: n.shares, mult: n.mult, recap: recapOf(end),
    });
  } else {
    const deltas = score.placementNormal(won, losers, knockType, s.config, rng);
    addEvent(s, objToDeltas(deltas), type, won, type === 'KNOCK' ? `น็อค (${knockType})` : 'กองจั่วหมด แต้มสูงสุดชนะ', score.lossTiersOf(deltas, knockType, s.config));
    if (ngoh) {
      addEvent(s, score.payToOthers(ngoh.fool, s.playerIds, s.config.ngohEach), 'NGOH_EACH', ngoh.fool, `โง่ จ่ายคนละ ${s.config.ngohEach}`, { recap: recapOf(end) });
    }
  }
  if (ngoh) s.direction *= -1; // วนทิศเมื่อโง่ ทุกแบบการจ่าย

  if (type === 'KNOCK') {
    // โบนัสใบปิด: ฝากได้ หรือ เป็นสเปโต
    const layable = s.melds.some((m) => canLayOff(closeCard, m.cards.map((mc) => mc.card)));
    if (layable || isSpeto(closeCard)) {
      addEvent(s, score.collectFromOthers(won, s.playerIds, s.config.bonus.closeCard),
        'CLOSE_CARD', won, `ใบปิดพิเศษ ${closeCard.id}`);
    }
    applyAmSpeto(s, won); // ผู้แพ้ถือสเปโตไม่ลง
  } else {
    s.starterId = s.lastDrawerId;
    applyAmSpeto(s, null); // กองหมด: ไม่ยกเว้นใคร — ผู้ชนะถือสเปโตไม่เกิดก็เสียอม
  }
  s.status = 'ENDED';
}
const recapOf = ({ by, closeCard, ngoh }) => ({ from: ngoh.fool, picker: by, card: ngoh.card, meld: ngoh.meld, closeCard });

// อมสเปโต — ทุกคน(ยกเว้น exemptId ถ้ามี)ที่ถือสเปโตในมือ → ผู้อมจ่ายคนอื่นคนละ 1 ต่อ 1 ใบ
// น็อค: exempt ผู้น็อค (ใบปิดสเปโตคิด CLOSE_CARD แล้ว) · กองหมด: exempt=null (ไม่ยกเว้น)
function applyAmSpeto(s, exemptId) {
  for (const id of s.playerIds) {
    if (id === exemptId) continue;
    for (const c of s.hands[id]) {
      if (isSpeto(c)) {
        addEvent(s, score.payToOthers(id, s.playerIds, s.config.amSpeto),
          'AM_SPETO', id, `อมสเปโต ${c.id}`);
      }
    }
  }
}

// ---------- allowedActions ----------
export function allowedActions(s, pid) {
  if (s.status !== 'PLAYING') return [];
  const acts = [];
  // โชว์สเปโต: ผู้เล่นใดก็ได้ ก่อนเล่นตาแรกของตัวเอง ถ้ามีสเปโตครบ 2 ใบ และยังไม่โชว์
  const ps = s.playerStates[pid];
  if (!ps.hasPlayed && !ps.shownSpeto
      && SPETO_IDS.every((id) => s.hands[pid].some((c) => c.id === id))) {
    acts.push('SHOW_SPETO');
  }
  if (currentPlayer(s) !== pid) return acts;
  if (s.phase === 'DRAW') {
    // ตาสุดท้าย (กองหมด): จั่วไม่ได้ — เก็บกองแล้วน็อค หรือผ่าน
    if (s.lastTurn) return [...acts, 'PICK_DISCARD', 'PASS'];
    return [...acts, 'DRAW_STOCK', 'PICK_DISCARD'];
  }
  acts.push('MELD');                                  // เกิด (เปิดครั้งแรกจากมือได้เฉพาะถ้าจะน็อคมืด)
  if (ps.hasMelded) acts.push('LAYOFF');              // ฝากได้ต่อเมื่อเปิดแล้ว
  if (!ps.openedFromHand) acts.push('DISCARD');       // เปิดจากมือแล้วต้องน็อค ห้ามทิ้ง
  if (s.hands[pid].length === 1) acts.push('KNOCK');
  return acts;
}

// คนเริ่มรอบถัดไป = คนน็อค · กองหมดไม่มีคนน็อค = คนจั่วใบสุดท้าย
export function nextDealerSeat(s) {
  return s.playerIds.indexOf(s.starterId ?? s.winnerId);
}
