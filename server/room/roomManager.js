// roomManager — จัดการห้อง/ผู้เล่น/รอบ (logic ล้วน ไม่พึ่ง socket — เทสได้)
// อ้างอิง: docs/02-ออกแบบ-data-model.md §10, §14.1-14.5 · docs/03-โครงสร้างโปรเจกต์.md
//
// แยกชัด: ที่นี่คือ "สถานะห้อง + dispatch action + สรุปคะแนน" — ส่วน socket/timer อยู่ที่ socket/handlers.js

import {
  startRound, nextDealerSeat,
  drawStock, pickDiscard, meld, layoff, discard, knock, showSpeto, passTurn,
  totals, pickLot, lotsPending, freeLots,
} from '../game/round.js';
import { DEFAULT_CONFIG, cleanNgohRule, toMoney, deadwoodPoints, meldedPoints } from '../game/scoring.js';
import { getPlayerView } from '../game/playerView.js';
import { timeoutMove } from '../game/timeout.js';
import { BOT_LEVELS, botMove } from '../game/bot.js';

export const MAX_PLAYERS = 4;
export const MAX_NAME_LENGTH = 12; // ตรงกับ maxlength ของช่องกรอกชื่อ
export const MAX_MONEY_RATE = 9999; // ช่องกรอกเรทรับได้ 4 หลัก
export const READY_WAIT_MS = 30_000; // หลังจบรอบรอคนกด "พร้อม" นานสุดเท่านี้ แล้วเจ้าของห้องแจกได้เลย

// ตัดช่องว่างหัวท้าย + จำกัดความยาว (ไม่ตัดกลางอีโมจิ)
export function cleanName(name) {
  if (typeof name !== 'string') return '';
  return name.trim().slice(0, MAX_NAME_LENGTH).replace(/[\uD800-\uDBFF]$/, '').trim();
}

// ตั้งค่าห้อง (นอกเหนือคะแนน) — เวลา/เวลา grace หลุด
export const DEFAULT_SETTINGS = Object.freeze({
  graceSeconds: 60,   // เวลารอคนหลุดกลับมา ก่อนเด้ง popup ให้ host เลือก
  hostTransferSeconds: 120, // host หลุดกลางแมตช์นานเท่านี้ → โอนสิทธิ์ให้คนถัดไป
  emptyRoomSeconds: 1800,   // ทุกคนหลุดนานเท่านี้ → ลบห้องทิ้ง
  turnSeconds: 0,     // 0 = ไม่จับเวลาต่อตา
});

// ---------- เวลาต่อตา ----------
export const TURN_CHOICES = Object.freeze([0, 30, 45, 60, 90]); // ตัวเลือกตอนสร้างห้อง (วินาที)
export const IDLE_AFTER = 2;     // หมดเวลาติดกันกี่ตา ถึงจะถือว่าไม่อยู่หน้าจอ
export const IDLE_SECONDS = 10;  // เวลาต่อตาของคนที่ไม่อยู่หน้าจอ/หลุดอยู่ (วงจะได้ไม่ต้องรอ)
export const cleanTurnSeconds = (n) => (TURN_CHOICES.includes(n) ? n : 0);

const turnRunning = (room) => room.status === 'PLAYING' && !room.awaitingNextRound && room.round?.status === 'PLAYING';

// เวลาของตาปัจจุบัน (วินาที) · 0 = ไม่จับ
export function turnBudget(room) {
  const full = room.settings.turnSeconds;
  if (!full || !turnRunning(room)) return 0;
  const pid = room.round.playerIds[room.round.currentSeat];
  const away = !playerById(room, pid).connected || (room.idle?.[pid] ?? 0) >= IDLE_AFTER;
  return away ? Math.min(IDLE_SECONDS, full) : full;
}

// ตั้งนาฬิกาเมื่อขึ้นตาใหม่ (เรียกก่อนส่ง view ทุกครั้ง) → อีกกี่ ms ต้องเล่นแทน หรือ null = ไม่จับ
export const DEAL_MS = 1200;   // รอบใหม่: เผื่อเวลาแจกไพ่
export const LATE_MS = 900;    // จอขึ้น 0 แล้วรออีกนิด เผื่อคำสั่งสุดท้ายยังเดินทางมาไม่ถึง
export function syncClock(room, now = Date.now()) {
  const { round } = room;
  if (!room.settings.turnSeconds || !turnRunning(room)) { room.clock = null; return null; }
  if (room.clock?.round !== round || room.clock.turnNo !== round.turnNo) {
    const seconds = turnBudget(room);
    room.clock = { round, turnNo: round.turnNo, seconds, endsAt: now + seconds * 1000 + (round.turnNo === 1 ? DEAL_MS : 0) };
  }
  return Math.max(0, room.clock.endsAt + LATE_MS - now);
}

// หมดเวลา → เล่นแทนจนจบตา แล้วจดไว้ใน room.lastAuto ให้ทุกคนเห็นว่าระบบทำอะไรไป
export function playTimeout(room) {
  const { turnNo } = room.round;
  const pid = room.round.playerIds[room.round.currentSeat];
  const count = (room.idle?.[pid] ?? 0) + 1;
  let last = null;
  for (let i = 0; i < 40 && room.round.status === 'PLAYING' && room.round.turnNo === turnNo; i++) {
    last = timeoutMove(getPlayerView(room.round, pid));
    applyAction(room, pid, ...last);
  }
  room.idle = { ...room.idle, [pid]: count };
  room.lastAuto = { seq: (room.lastAuto?.seq ?? 0) + 1, by: pid, action: last[0], cardId: last[1].cardId ?? null, count };
  return room.lastAuto;
}

// ---------- แต้มเท่ากัน: เวลาเลือกการ์ด ----------
export const LOT_MS = 30_000;     // เลือกไม่ทัน ระบบเลือกให้ (รวมเวลาที่ดูจังหวะน็อคค้างไว้)
export const LOT_AWAY_MS = 5_000; // คนที่หลุดอยู่ รอเผื่อกลับมาทันแค่นี้
export const LOT_BOT_MS = 1_300;  // บอทเว้นจังหวะก่อนเลือก
const lotsRunning = (room) => room.status === 'PLAYING' && room.round?.status === 'LOTS';

// คนถัดไปที่ระบบต้องเลือกให้ { pid, ms } · null = ไม่มีการ์ดให้เลือก · บอทรอให้คนในกลุ่มเดียวกันเลือกก่อนเสมอ
export function nextLot(room, now = Date.now()) {
  if (!lotsRunning(room)) { room.lotClock = null; return null; }
  const { round } = room;
  if (room.lotClock?.round !== round) room.lotClock = { round, since: now, lastAt: now };
  const { since, lastAt } = room.lotClock;
  const pending = lotsPending(round);
  const due = [];
  for (const pid of pending) {
    const p = playerById(room, pid);
    if (p.bot) {
      const { ids } = round.lots.groups.find((g) => g.ids.includes(pid));
      if (!ids.some((id) => pending.includes(id) && !playerById(room, id).bot)) due.push({ pid, at: lastAt + LOT_BOT_MS });
    } else {
      due.push({ pid, at: p.connected ? since + LOT_MS + LATE_MS : Math.min(since + LOT_MS, Math.max(since, p.disconnectedAt ?? 0) + LOT_AWAY_MS) });
    }
  }
  const first = due.reduce((a, b) => (b.at < a.at ? b : a));
  return { pid: first.pid, ms: Math.max(0, first.at - now) };
}

// ระบบ/บอทเลือกการ์ดให้ 1 คน (สุ่มจากใบที่ยังว่าง)
export function autoLot(room, pid, rng = Math.random) {
  const free = freeLots(room.round.lots.groups.find((g) => g.ids.includes(pid)));
  takeLot(room, pid, free[Math.floor(rng() * free.length)], !playerById(room, pid).bot);
}

function takeLot(room, pid, index, auto = false) {
  const next = structuredClone(room.round);
  pickLot(next, pid, index, { auto });
  overwrite(room.round, next);
  if (room.lotClock) room.lotClock.lastAt = Date.now();
  if (room.round.status === 'ENDED') finalizeRound(room);
}

// ---------- ตัวสร้างรหัส/โทเคน (inject ได้เพื่อเทส) ----------
const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // เลี่ยง 0/O/1/I
function randomCode(len = 4) {
  let out = '';
  for (let i = 0; i < len; i++) out += CODE_CHARS[Math.floor(Math.random() * CODE_CHARS.length)];
  return out;
}
function randomToken() {
  let out = '';
  for (let i = 0; i < 24; i++) out += Math.floor(Math.random() * 16).toString(16);
  return out;
}

// ---------- สร้าง/เข้า/ออกห้อง ----------
export function createRoom({
  hostName, config = DEFAULT_CONFIG, moneyRate, ngohRule, settings = DEFAULT_SETTINGS,
  genCode = randomCode, genToken = randomToken,
} = {}) {
  // เรทเงิน (บาท/คะแนน) ที่ host เลือก → override moneyRate ใน config · ไม่ส่งมา = ค่าเริ่มต้น
  if (moneyRate !== undefined && !(Number.isInteger(moneyRate) && moneyRate >= 1 && moneyRate <= MAX_MONEY_RATE)) {
    throw new Error(`เรทเงินต้องเป็นจำนวนเต็ม 1 ถึง ${MAX_MONEY_RATE} บาท`);
  }
  const rate = moneyRate ?? config.moneyRate;
  const room = {
    code: genCode(),
    hostId: null,
    players: [],          // เรียงตาม seat
    config: { ...config, moneyRate: rate, ngohRule: cleanNgohRule(ngohRule ?? config.ngohRule) }, // กติกาคงเดิมทั้งแมตช์
    settings,
    status: 'WAITING',    // WAITING / PLAYING / FINISHED
    round: null,
    draft: null,          // ไพ่ที่เจ้าของตากำลังจัด เพื่อนยังไม่เห็น (ดู "จัดไพ่ก่อนโชว์")
    awaitingNextRound: false,
    lastSummary: null,
    ready: [],            // id คนที่กดพร้อมหลังจบรอบ
    readyUntil: null,     // หมดเวลารอพร้อม (ms)
    dealerSeat: 0,        // ที่นั่งคนเริ่มรอบถัดไป
    direction: 1,         // ทิศปัจจุบัน (โง่ทำให้วนกลับ — ส่งต่อข้ามรอบ)
    seq: 0,               // ตัวนับสร้าง id (id เสถียร ไม่จัดใหม่ตอนมีคนออก)
    genToken,
  };
  const host = joinRoom(room, { name: hostName });
  room.hostId = host.id;
  return room;
}

// เข้าห้อง (เฉพาะตอน WAITING, ไม่เกิน 4 คน) → คืน player (มี token)
export function joinRoom(room, { name } = {}) {
  if (room.status !== 'WAITING') throw new Error('เกมเริ่มแล้ว เข้าห้องไม่ได้');
  // เต็มเพราะมีบอท → บอทตัวล่าสุดลุกให้เพื่อนนั่งแทน
  const bot = room.players.length >= MAX_PLAYERS ? room.players.findLast((p) => p.bot) : null;
  if (bot) return sit(room, bot.seat, name);
  return sit(room, room.players.length, name);
}

function sit(room, seat, name, bot = null) {
  if (seat >= MAX_PLAYERS) throw new Error('ห้องเต็มแล้ว (4 คน)');
  room.seq += 1;
  const player = {
    id: `p${room.seq}`,   // id เสถียร (ไม่เปลี่ยนแม้มีคนออก) → seat ใช้จัดลำดับแสดงผลแทน
    name: cleanName(name) || `ผู้เล่น ${seat + 1}`,
    seat,
    token: room.genToken(),
    connected: true,
    disconnectedAt: null,
    totalScore: 0,        // คะแนนสะสมข้ามรอบ
    bot,                  // null = คน · 'easy' / 'mid' / 'hard' = ระดับบอท
  };
  room.players[seat] = player;
  return player;
}

// ---------- บอท ----------
export const BOT_NAMES = Object.freeze(['ป้าแต๋ว', 'ลุงชัย', 'เจ๊เกียว', 'น้าเปี๊ยก', 'ตาชื่น', 'ยายมะลิ', 'พี่หนุ่ย']);
const needLevel = (level) => { if (!BOT_LEVELS.includes(level)) throw new Error('ไม่มีระดับบอทนี้'); };
const needBot = (room, id) => { const p = playerById(room, id); if (!p?.bot) throw new Error('ไม่พบบอทตัวนี้'); return p; };

export function addBot(room, level = 'mid') {
  if (room.status !== 'WAITING') throw new Error('เติมบอทได้เฉพาะตอนรอเริ่ม');
  needLevel(level);
  const name = BOT_NAMES.find((n) => !room.players.some((p) => p.name === n)); // มี 7 ชื่อ ที่นั่ง 4 จึงเหลือเสมอ
  return sit(room, room.players.length, name, level);
}
export function removeBot(room, botId) {
  if (room.status !== 'WAITING') throw new Error('เอาบอทออกได้เฉพาะตอนรอเริ่ม');
  needBot(room, botId);
  return leaveRoom(room, botId);
}
// เปลี่ยนได้ทุกเมื่อ รวมถึงกลางเกม มีผลตั้งแต่ก้าวถัดไปของบอท
export function setBotLevel(room, botId, level) {
  needLevel(level);
  const p = needBot(room, botId);
  p.bot = level;
  return p;
}
// วงที่มีบอท นับแต้มอย่างเดียว ไม่คิดเงิน
export const isPointsOnly = (room) => room.players.some((p) => p.bot);

// ตานี้เป็นของบอทตัวไหน (null = ไม่ใช่ตาบอท)
export function botToPlay(room) {
  if (room.status !== 'PLAYING' || room.awaitingNextRound || room.round?.status !== 'PLAYING') return null;
  const p = playerById(room, room.round.playerIds[room.round.currentSeat]);
  return p?.bot ? p : null;
}
// บอทเดิน 1 ก้าว (จั่ว/เกิด/ลง/ฝาก/ทิ้ง) โดยเห็นเท่าที่คนนั่งที่นั้นเห็น · คิดพลาดเมื่อไร ใช้ตัวเล่นแทนตอนหมดเวลา
export function playBot(room, rng = Math.random) {
  const p = botToPlay(room);
  if (!p) return null;
  const seen = () => getPlayerView(room.round, p.id);
  try { applyAction(room, p.id, ...botMove(seen(), p.bot, rng)); } catch (e) {
    console.error(`บอทเดินไม่ได้ (ห้อง ${room.code}):`, e.message);
    applyAction(room, p.id, ...timeoutMove(seen()));
  }
  return p;
}

// ออกจากห้อง (เฉพาะ WAITING/FINISHED — กลางเกมห้าม) → ลบ + เรียง seat ใหม่ (id คงเดิม) · host ออก → ย้าย host
export function leaveRoom(room, playerId) {
  if (room.status === 'PLAYING') throw new Error('ระหว่างเล่นออกไม่ได้ (ใช้หลุด/จบแมตช์แทน)');
  const idx = room.players.findIndex((p) => p.id === playerId);
  if (idx < 0) throw new Error('ไม่พบผู้เล่นในห้อง');
  room.players.splice(idx, 1);
  room.players.forEach((p, i) => { p.seat = i; }); // เรียง seat ใหม่ (id เสถียร ไม่แตะ)
  if (!room.players.some((p) => !p.bot)) room.players = []; // เหลือแต่บอท = ไม่มีใครเล่นแล้ว
  if (room.players.length === 0) { room.status = 'FINISHED'; return room; }
  if (!room.players.some((p) => p.id === room.hostId)) {
    // หน้าคิดเงินไม่มีใครถูกเอาออก → ต้องให้คนที่ออนไลน์ ไม่งั้นเริ่มแมตช์ใหม่ไม่ได้
    const online = room.status === 'FINISHED' ? room.players.find((p) => p.connected && !p.bot) : null;
    room.hostId = (online ?? room.players.find((p) => !p.bot)).id;
    room.hostVacant = room.status === 'FINISHED' && !online;
  }
  return room;
}

// ---------- หลุด & กลับเข้าเกม (reconnect) ----------
export function markDisconnected(room, playerId, now = Date.now()) {
  const p = playerById(room, playerId);
  if (!p) return null;
  p.connected = false;
  p.disconnectedAt = now;
  p.overdue = false;
  return p;
}

// กลับเข้าเกมด้วย token → ผูกที่นั่งเดิม (id เดิม)
export function rejoinByToken(room, token) {
  const p = room.players.find((x) => !x.bot && x.token === token);
  if (!p) throw new Error('โทเคนไม่ถูกต้อง — กลับเข้าห้องไม่ได้');
  p.connected = true;
  p.disconnectedAt = null;
  p.overdue = false;
  // host หลุดครบเวลาตอนที่ไม่มีใครออนไลน์ → คนแรกที่กลับมารับสิทธิ์
  if (room.hostVacant) {
    room.hostVacant = false;
    if (room.status !== 'WAITING') room.hostId = p.id;
  }
  return p;
}

// หลุดเกิน grace แล้ว (ตัวจับเวลาเป็นคนเรียก) → ทุกคนเห็นจาก room view
export function markOverdue(room, playerId) {
  const p = playerById(room, playerId);
  if (p && !p.connected) p.overdue = true;
  return p;
}

// host หลุดครบ hostTransferSeconds → โอนให้ที่นั่งถัดไปที่ยังออนไลน์ (คืน host คนใหม่ หรือ null)
export function transferHost(room, fromId) {
  if (room.status === 'WAITING' || room.hostId !== fromId) return null;
  const host = playerById(room, fromId);
  if (!host || host.connected) return null;
  const count = room.players.length; // players เรียงตาม seat อยู่แล้ว
  for (let step = 1; step < count; step++) {
    const next = room.players[(host.seat + step) % count];
    if (next.connected && !next.bot) { room.hostId = next.id; return next; }
  }
  room.hostVacant = true;
  return null;
}

// เกิน grace แล้วยังไม่กลับ? (ให้ socket layer ตัดสินใจเด้ง popup host)
export function isGraceExpired(room, playerId, now = Date.now()) {
  const p = playerById(room, playerId);
  if (!p || p.connected || p.disconnectedAt == null) return false;
  return now - p.disconnectedAt >= room.settings.graceSeconds * 1000;
}

// ---------- เริ่มเกม / รอบ ----------
export function startGame(room, { deck, rng = Math.random } = {}) {
  if (room.status !== 'WAITING') throw new Error('เริ่มเกมได้เฉพาะตอนรอผู้เล่น');
  if (room.players.length !== MAX_PLAYERS) throw new Error('ต้องมีผู้เล่นครบ 4 คนก่อนเริ่ม');
  if (room.players.some((p) => !p.connected)) throw new Error('มีผู้เล่นหลุดอยู่ — รอให้กลับมาก่อนเริ่ม');
  room.status = 'PLAYING';
  room.dealerSeat = Math.floor(rng() * MAX_PLAYERS); // รอบแรกของแมตช์ สุ่มคนเริ่ม
  room.direction = 1;
  startNewRound(room, { deck });
  return room;
}

// host เริ่มรอบใหม่หลังจบรอบ — คนเริ่มตาม nextDealerSeat + ส่งทิศต่อ
export function startNextRound(room, { deck } = {}) {
  if (room.status !== 'PLAYING' || !room.awaitingNextRound) {
    throw new Error('ยังไม่ถึงเวลาเริ่มรอบใหม่');
  }
  startNewRound(room, { deck });
  return room;
}

function startNewRound(room, { deck } = {}) {
  room.round = startRound({
    playerIds: room.players.map((p) => p.id),
    dealerSeat: room.dealerSeat,
    direction: room.direction,
    config: room.config,
    deck,
  });
  room.draft = null;
  room.awaitingNextRound = false;
  room.ready = [];
  room.readyUntil = null;
  return room;
}

// ---------- ปุ่ม "พร้อม" ก่อนแจกรอบใหม่ ----------
// รอเฉพาะคนจริงที่ออนไลน์ · เจ้าของห้องไม่ต้องกด (การกดแจกคือพร้อมอยู่แล้ว) · บอทกับคนหลุดไม่นับ
export function waitingReady(room) {
  if (room.status !== 'PLAYING' || !room.awaitingNextRound) return [];
  return room.players
    .filter((p) => !p.bot && p.connected && p.id !== room.hostId && !room.ready.includes(p.id))
    .map((p) => p.id);
}
export function markReady(room, playerId) {
  if (room.status !== 'PLAYING' || !room.awaitingNextRound) throw new Error('ยังไม่จบรอบ');
  if (!playerById(room, playerId)) throw new Error('ไม่พบผู้เล่นในห้อง');
  if (!room.ready.includes(playerId)) room.ready.push(playerId);
  return room;
}
// ตรวจก่อนแจก: ยังมีคนไม่พร้อมและยังไม่หมดเวลารอ → ปฏิเสธ (กันคนหายไปทั้งที่ยังต่ออยู่ ทำให้วงค้าง)
export function requireReady(room, now = Date.now()) {
  const wait = waitingReady(room);
  if (wait.length && now < room.readyUntil) {
    throw new Error(`รอ ${wait.map((id) => playerById(room, id).name).join(', ')} กดพร้อมก่อน`);
  }
}

// ---------- ดำเนิน action ----------
// ตรวจชนิดข้อมูลจาก client ก่อนถึง engine
const need = (ok) => { if (!ok) throw new Error('ข้อมูลคำสั่งไม่ถูกต้อง'); };
const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const isId = (v) => typeof v === 'string';
const isIds = (v) => Array.isArray(v) && v.every(isId) && new Set(v).size === v.length; // ห้ามส่งใบซ้ำ (กันปั๊มไพ่)

const PAYLOAD_CHECKS = {
  PICK_DISCARD: (p) => {
    need(Number.isInteger(p.targetIndex) && isObject(p.plan));
    const { meldCardIds, layoffMeldId } = p.plan;
    need((meldCardIds === undefined || isIds(meldCardIds)) && (layoffMeldId === undefined || isId(layoffMeldId)));
  },
  MELD: (p) => need(isIds(p.cardIds)),
  LAYOFF: (p) => need(isId(p.cardId) && isId(p.meldId)),
  DISCARD: (p) => need(isId(p.cardId)),
  KNOCK: (p) => need(isId(p.faceDownCardId)),
  PICK_LOT: (p) => need(Number.isInteger(p.index)),
};

const DISPATCH = {
  SHOW_SPETO: (s, pid) => showSpeto(s, pid),
  DRAW_STOCK: (s, pid) => drawStock(s, pid),
  PICK_DISCARD: (s, pid, p) => pickDiscard(s, pid, p.targetIndex, p.plan),
  MELD: (s, pid, p) => meld(s, pid, p.cardIds),
  LAYOFF: (s, pid, p) => layoff(s, pid, p.cardId, p.meldId),
  DISCARD: (s, pid, p) => discard(s, pid, p.cardId),
  KNOCK: (s, pid, p) => knock(s, pid, p.faceDownCardId),
  PASS: (s, pid) => passTurn(s, pid),
};

// ---------- จัดไพ่ก่อนโชว์ (พรี) ----------
// เกิด/ฝาก/เกิดจากกองของคน เป็นร่างที่เจ้าของเห็นคนเดียว ย้อนได้ทีละก้าว · ทิ้ง/น็อค/ผ่าน/หมดเวลา = เปิดให้ทั้งวงเห็นพร้อมกัน
// การจั่วไม่ใช่ร่าง (เห็นใบใหม่แล้วย้อนไม่ได้) · บอทไม่มีร่าง เพื่อนยังเห็นบอทเดินทีละก้าว
// room.draft = { base: รอบก่อนก้าวแรก (สิ่งที่เพื่อนเห็น), moves: [[action, payload], ...] } · room.round = base + moves เสมอ
const DRAFT_MOVES = new Set(['PICK_DISCARD', 'MELD', 'LAYOFF']);
export const isPrivateStep = (action) => action === 'UNDO' || DRAFT_MOVES.has(action); // เพื่อนไม่ควรรู้แม้แต่ว่ามีการขยับ

// เขียนทับลง object เดิม (นาฬิกาต่อตาจำรอบจากตัว object) และลบช่องที่ก้าวที่ย้อนไปเคยเพิ่มไว้
function overwrite(round, next) {
  for (const k of Object.keys(round)) if (!Object.hasOwn(next, k)) delete round[k];
  Object.assign(round, next);
}
function replay(base, moves, pid) {
  const s = structuredClone(base);
  for (const [action, payload] of moves) DISPATCH[action](s, pid, payload);
  return s;
}
const turnOwner = (round) => round.playerIds[round.currentSeat];

function undo(room, playerId) {
  if (room.round.status !== 'PLAYING') throw new Error('รอบจบแล้ว');
  if (turnOwner(room.round) !== playerId) throw new Error('ยังไม่ถึงตาคุณ');
  if (!room.draft) throw new Error('ไม่มีอะไรให้ย้อน');
  const moves = room.draft.moves.slice(0, -1);
  overwrite(room.round, replay(room.draft.base, moves, playerId));
  room.draft = moves.length ? { base: room.draft.base, moves } : null;
}

// รับ action จากผู้เล่น → เรียก engine → ถ้ารอบจบ สรุป+สะสมคะแนน
export function applyAction(room, playerId, action, payload = {}) {
  if (room.status !== 'PLAYING' || !room.round) throw new Error('ยังไม่ได้เริ่มเกม');
  if (!playerById(room, playerId)) throw new Error('ไม่พบผู้เล่นในห้อง');
  if (typeof action !== 'string' || (action !== 'UNDO' && action !== 'PICK_LOT' && !Object.hasOwn(DISPATCH, action))) throw new Error('ไม่รู้จักคำสั่งนี้');
  need(isObject(payload));
  if (action === 'UNDO') {
    undo(room, playerId);
    if (room.idle?.[playerId]) room.idle[playerId] = 0;
    return room;
  }
  PAYLOAD_CHECKS[action]?.(payload);
  if (action === 'PICK_LOT') {
    takeLot(room, playerId, payload.index);
    if (room.idle?.[playerId]) room.idle[playerId] = 0; // เลือกเองแล้ว = กลับมาแล้ว
    return room;
  }
  // ทำบนสำเนาก่อน สำเร็จแล้วค่อยเขียนกลับ: คำสั่งที่ถูกปฏิเสธกลางทางต้องไม่ทิ้งร่องรอยไว้ในรอบ
  // (เขียนกลับลง object เดิม เพราะนาฬิกาต่อตาจำรอบจากตัว object)
  const next = structuredClone(room.round);
  DISPATCH[action](next, playerId, payload);
  const open = room.draft;
  if (DRAFT_MOVES.has(action) && !playerById(room, playerId).bot) {
    room.draft = { base: open?.base ?? structuredClone(room.round), moves: [...(open?.moves ?? []), [action, structuredClone(payload)]] };
    overwrite(room.round, next);
  } else if (open && action === 'SHOW_SPETO') {
    // เพื่อนโชว์สเปโตระหว่างที่มีคนจัดไพ่อยู่ → ใส่ลงสิ่งที่ทุกคนเห็นก่อน แล้วเล่นร่างต่อบนนั้น
    const base = structuredClone(open.base);
    DISPATCH[action](base, playerId, payload);
    room.draft = { base, moves: open.moves };
    overwrite(room.round, replay(base, open.moves, turnOwner(base)));
  } else {
    room.draft = null;
    overwrite(room.round, next);
  }
  if (room.idle?.[playerId]) room.idle[playerId] = 0; // เล่นเองแล้ว = กลับมาแล้ว
  if (room.round.status === 'ENDED') finalizeRound(room);
  return room;
}

// รอบจบ → บวกคะแนนสะสม + สร้าง summary + เลือกคนเริ่ม/ทิศสำหรับรอบหน้า
function finalizeRound(room) {
  const r = room.round;
  const roundTotals = totals(r);
  for (const p of room.players) {
    p.totalScore += roundTotals[p.id] ?? 0;
  }
  room.lastSummary = buildSummary(room, roundTotals);
  room.awaitingNextRound = true;
  room.ready = [];
  room.readyUntil = Date.now() + READY_WAIT_MS;
  // เตรียมรอบหน้า: คนน็อคเริ่มก่อน + ส่งทิศต่อ (วนทิศจากโง่คงอยู่จนกว่าจะโง่อีก)
  room.dealerSeat = nextDealerSeat(r);
  room.direction = r.direction;
}

// สรุปรอบ (RoundSummary §14.3): ต่อคน roundScore/breakdown/totalScore/money
function buildSummary(room, roundTotals) {
  const rows = room.players.map((p) => ({
    playerId: p.id,
    name: p.name,
    roundScore: roundTotals[p.id] ?? 0,
    totalScore: p.totalScore,
    money: toMoney(p.totalScore, room.config.moneyRate),
    breakdown: room.round.events
      .map((e) => ({ type: e.type, note: e.note, by: e.by, amount: deltaFor(e, p.id), tier: e.tiers?.[p.id], mult: e.mult }))
      .filter((x) => x.amount !== 0),
    ...handCount(room.round, p.id),
  }));
  return {
    winnerId: room.round.winnerId,
    lots: getPlayerView(room.round, null).lots, // การ์ดที่เปิดตอนแต้มเท่ากัน
    headId: room.round.headId,
    rows,
    // เฉลย: ไพ่ใบที่ทำให้โง่/ปี้ (เปิดหลังจบรอบ) · โง่ขึ้นก่อน
    recap: room.round.events.filter((e) => e.recap).map((e) => ({ type: e.type, ...e.recap }))
      .sort((a, b) => /NGOH/.test(b.type) - /NGOH/.test(a.type)),
  };
}

// ที่มาของอันดับ: ไพ่ค้างมือ + ไพ่ที่เกิด พร้อมแต้มรายใบ (เรียกหลังรอบจบเท่านั้น จึงเปิดมือได้)
function handCount(r, pid) {
  const hand = (r.hands[pid] ?? []).map((c) => ({ ...c, pts: deadwoodPoints(c) }));
  // to = เจ้าของชุดที่ใบนี้ลงอยู่ (ไม่ใช่ pid = ฝากเข้าชุดเพื่อน)
  const laid = r.melds.flatMap((m) => m.cards.filter((mc) => mc.placedBy === pid)
    .map(({ card: c }) => ({ ...c, pts: meldedPoints(c, r.headId), to: m.ownerId })));
  const sum = (cards) => cards.reduce((a, c) => a + c.pts, 0);
  return {
    hand, laid, handPoints: sum(hand), laidPoints: sum(laid), net: sum(laid) - sum(hand),
    dark: !r.playerStates[pid]?.hasMelded, // มืด = ไม่เคยเกิดเลย → เสียมากทันที
  };
}

function deltaFor(event, pid) {
  const d = event.deltas;
  if (Array.isArray(d)) return d.filter((x) => x.id === pid).reduce((a, x) => a + x.amount, 0);
  return d[pid] ?? 0;
}

// ---------- ปิดห้อง (จบแมตช์) ----------
export function closeRoom(room) {
  // แต้มเท่ากันและยังจับไพ่ไม่ครบ: รอบจบไปแล้ว แต้มต้องไม่หาย ระบบเลือกการ์ดที่เหลือให้แล้วคิดแต้มก่อน
  while (lotsRunning(room)) autoLot(room, lotsPending(room.round)[0]);
  room.draft = null;
  room.status = 'FINISHED';
  room.finalSummary = room.players.map((p) => ({
    playerId: p.id,
    name: p.name,
    totalScore: p.totalScore,
    money: toMoney(p.totalScore, room.config.moneyRate),
  }));
  return room;
}

// เริ่มแมตช์ใหม่หลังจบแมตช์ (host) → รีเซ็ตคะแนนสะสม กลับห้องรอ (คงผู้เล่น+เรทเงินเดิม)
export function newMatch(room) {
  if (room.status !== 'FINISHED') throw new Error('เริ่มแมตช์ใหม่ได้เฉพาะตอนจบแมตช์แล้ว');
  room.players.forEach((p) => { p.totalScore = 0; p.overdue = false; });
  room.status = 'WAITING';
  room.round = null;
  room.draft = null;
  room.idle = {};
  room.clock = null;
  room.awaitingNextRound = false;
  room.lastSummary = null;
  room.finalSummary = null;
  room.ready = [];
  room.readyUntil = null;
  room.dealerSeat = 0;
  room.direction = 1;
  return room;
}

// ---------- views (ส่งให้ client) ----------
// view สำหรับผู้เล่นคนหนึ่ง — รวมข้อมูลห้อง + (ถ้ากำลังเล่น) มุมมองรอบของเขา
export function getRoomView(room, playerId, now = Date.now()) {
  const base = {
    code: room.code,
    status: room.status,
    hostId: room.hostId,
    you: playerId,
    players: room.players.map((p) => ({
      id: p.id, name: p.name, seat: p.seat,
      connected: p.connected, totalScore: p.totalScore,
      overdue: !p.connected && !!p.overdue,
      bot: p.bot,
    })),
    settings: room.settings,
    moneyRate: room.config.moneyRate,
    ngohRule: room.config.ngohRule,
    pointsOnly: isPointsOnly(room),
    awaitingNextRound: room.awaitingNextRound,
    lastSummary: room.lastSummary,
    ready: room.ready,
    readyWait: waitingReady(room),
    readyLeftMs: room.readyUntil ? Math.max(0, room.readyUntil - now) : 0,
    lastAuto: room.lastAuto ?? null,
    lotLeftMs: lotsRunning(room) && room.lotClock ? Math.max(0, room.lotClock.since + LOT_MS - now) : 0,
    turnClock: room.clock ? { seconds: room.clock.seconds, leftMs: Math.max(0, room.clock.endsAt - now) } : null, // ส่งเวลาที่เหลือ ไม่ส่งเวลานาฬิกา (นาฬิกาเครื่องเพื่อนไม่ตรงกัน)
  };
  if (room.status === 'PLAYING' && room.round) {
    const mine = room.draft && turnOwner(room.round) === playerId;
    base.round = getPlayerView(room.draft && !mine ? room.draft.base : room.round, playerId);
    if (mine) {
      const before = new Set(room.draft.base.melds.flatMap((m) => m.cards).map((mc) => mc.card.id));
      const cards = room.round.melds.flatMap((m) => m.cards).map((mc) => mc.card.id).filter((id) => !before.has(id));
      base.round.draft = { steps: room.draft.moves.length, cards }; // ส่งให้เจ้าของคนเดียว
    }
  }
  if (room.status === 'FINISHED') base.finalSummary = room.finalSummary;
  return base;
}

// ---------- helpers ----------
export function playerById(room, playerId) {
  return room.players.find((p) => p.id === playerId) ?? null;
}
export function playerByToken(room, token) {
  return room.players.find((p) => p.token === token) ?? null;
}
