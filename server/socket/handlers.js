// socket/handlers.js — เชื่อม Socket.IO เข้ากับ roomManager (รับ event → เรียก logic → ส่ง view กลับ)
// แยกชัด: logic ห้อง/เกมอยู่ใน roomManager (เทสได้) — ที่นี่แค่ wiring + ตัวจับเวลา (grace/host/ตา/ลบห้อง) + broadcast
// ออกแบบให้ inject io ได้ → เทสด้วย fake io โดยไม่ต้องเปิดเน็ตจริง

import * as rm from '../room/roomManager.js';
import { BOT_LEVELS } from '../game/bot.js';
import { emoteText, EMOTE_GAP_MS } from '../game/emotes.js';

export const BOT_MIN_MS = 900;   // บอทคิดก้าวละ 0.9-1.8 วิ ให้คนดูทันว่าทำอะไร
export const BOT_MAX_MS = 1800;

const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const humanOnline = (room) => room.players.some((p) => !p.bot && p.connected); // บอท connected ตลอด ไม่นับ
const validBots = (v) => Array.isArray(v) && v.length < rm.MAX_PLAYERS && [...v].every((l) => BOT_LEVELS.includes(l));

export function createGameServer(io, { now = Date.now, rng } = {}) {
  const lastEmote = new WeakMap(); // ผู้เล่น -> เวลาที่ส่งอิโมจิล่าสุด (ผูกกับตัวคน ต่อใหม่ก็ยังนับต่อ)
  const rooms = new Map();        // code -> room
  const conns = new Map();        // code -> Map(playerId -> socketId)
  const graceTimers = new Map();  // `${code}:${pid}` -> Timeout
  const hostTimers = new Map();   // `${code}:${pid}` -> Timeout (รอโอนสิทธิ์ host)
  const turnTimers = new Map();   // code -> Timeout (หมดเวลาต่อตา ห้องละ 1 ตัว)
  const emptyTimers = new Map();  // code -> Timeout (ทุกคนหลุด รอลบห้อง)
  const lotTimers = new Map();    // code -> Timeout (แต้มเท่ากัน: ระบบเลือกการ์ดให้คนถัดไป ห้องละ 1 ตัว)
  const botTimers = new Map();    // code -> Timeout (ก้าวถัดไปของบอท ห้องละ 1 ตัว)

  const keyOf = (code, pid) => `${code}:${pid}`;

  function bindSocket(socket, code, playerId) {
    const old = socket.data;
    // socket เดียวย้ายห้อง/ที่นั่ง → ที่นั่งเดิมถือว่าหลุด (ไม่งั้นค้างเป็นออนไลน์ตลอดไป ห้องไม่ถูกลบ)
    if (old.code && (old.code !== code || old.playerId !== playerId)) drop(socket.id, old.code, old.playerId);
    socket.data.code = code;
    socket.data.playerId = playerId;
    if (!conns.has(code)) conns.set(code, new Map());
    conns.get(code).set(playerId, socket.id);
  }

  // ส่ง view เฉพาะตัวให้แต่ละผู้เล่นในห้อง (กันโกง — ไพ่ลับไม่ปนกัน)
  function send(room, only = null) {
    for (const [pid, sid] of conns.get(room.code) ?? []) {
      if (!only || pid === only) io.to(sid).emit('room:update', rm.getRoomView(room, pid));
    }
  }

  // ทุกการเปลี่ยนแปลงของห้องผ่านตรงนี้: เก็บห้องร้าง + ตั้งนาฬิกา แล้วค่อยส่ง view
  function broadcast(code) {
    const room = rooms.get(code);
    if (!room) return;
    if (!room.players.length) { destroyRoom(code); return; }
    watchEmpty(room);
    armTurn(room);
    armBot(room);
    armLots(room);
    send(room);
  }

  function clearTimer(timers, key) {
    clearTimeout(timers.get(key));
    timers.delete(key);
  }

  function destroyRoom(code) {
    clearTimer(turnTimers, code);
    clearTimer(emptyTimers, code);
    clearTimer(botTimers, code);
    clearTimer(lotTimers, code);
    for (const timers of [graceTimers, hostTimers]) {
      for (const k of timers.keys()) if (k.startsWith(`${code}:`)) clearTimer(timers, k);
    }
    rooms.delete(code);
    conns.delete(code);
  }

  // ทุกคนหลุด → เริ่มนับลบห้อง (ไม่เริ่มนับใหม่ระหว่างทาง) · มีคนกลับมา → ยกเลิก
  function watchEmpty(room) {
    const { code } = room;
    if (humanOnline(room)) { clearTimer(emptyTimers, code); return; }
    if (emptyTimers.has(code)) return;
    const t = setTimeout(() => destroyRoom(code), room.settings.emptyRoomSeconds * 1000);
    t.unref?.(); // งานเก็บกวาดอย่างเดียว ไม่ต้องรั้งโปรเซสไว้
    emptyTimers.set(code, t);
  }

  // นาฬิกาต่อตา: roomManager เป็นคนคิดว่าเหลือเท่าไร ที่นี่แค่ตั้งปลุก
  function armTurn(room) {
    clearTimer(turnTimers, room.code);
    const botTurn = !!rm.botToPlay(room);
    // บอทค้างตาเพราะไม่มีคนออนไลน์ → ล้างนาฬิกา คนกลับมาจะได้เริ่มนับใหม่
    if (botTurn && !humanOnline(room)) { room.clock = null; return; }
    const ms = rm.syncClock(room);
    if (ms === null || botTurn) return; // ตาบอทไม่มีการเล่นแทน (บอทเดินเอง)
    const { round } = room;
    const { turnNo } = round;
    turnTimers.set(room.code, setTimeout(() => onTurnTimeout(room, round, turnNo), ms));
  }

  function onTurnTimeout(room, round, turnNo) {
    turnTimers.delete(room.code);
    // คำสั่งของผู้เล่นที่มาถึงก่อนชนะ: ต้องยังเป็นห้องเดิม รอบเดิม ตาเดิม
    if (rooms.get(room.code) !== room || room.status !== 'PLAYING' || room.awaitingNextRound
      || room.round !== round || round.turnNo !== turnNo) return;
    try {
      rm.playTimeout(room);
      broadcast(room.code);
    } catch (e) {
      console.error(`เล่นแทนตอนหมดเวลาไม่สำเร็จ (ห้อง ${room.code}):`, e);
      send(room); // ส่งสถานะล่าสุดโดยไม่ตั้งปลุกใหม่ กันวนรัว
    }
  }

  // ตาบอท → ตั้งให้เดิน 1 ก้าว · มีตัวรออยู่แล้วไม่ตั้งซ้อน/ไม่เริ่มนับใหม่ · ไม่มีคนดู → หยุด
  function armBot(room) {
    const { code } = room;
    if (!rm.botToPlay(room) || !humanOnline(room)) { clearTimer(botTimers, code); return; }
    if (botTimers.has(code)) return;
    const dealing = room.round.turnNo === 1 && room.round.phase === 'DRAW' ? rm.DEAL_MS : 0;
    const wait = BOT_MIN_MS + Math.random() * (BOT_MAX_MS - BOT_MIN_MS) + dealing;
    botTimers.set(code, setTimeout(() => onBotStep(room), wait));
  }

  function onBotStep(room) {
    botTimers.delete(room.code);
    if (rooms.get(room.code) !== room || !humanOnline(room)) return;
    try {
      if (rm.playBot(room)) broadcast(room.code);
    } catch (e) {
      console.error(`บอทเดินไม่สำเร็จ (ห้อง ${room.code}):`, e);
      send(room); // ไม่ตั้งใหม่ กันวนรัว (host ยังกดจบแมตช์ได้)
    }
  }

  // แต้มเท่ากัน: ปลุกเมื่อถึงคิวที่ระบบต้องเลือกการ์ดแทน (บอท/คนหลุด/หมดเวลา)
  function armLots(room) {
    clearTimer(lotTimers, room.code);
    const next = rm.nextLot(room);
    if (!next) return;
    const { round } = room;
    lotTimers.set(room.code, setTimeout(() => {
      lotTimers.delete(room.code);
      if (rooms.get(room.code) !== room || room.round !== round || round.status !== 'LOTS' || room.status !== 'PLAYING') return;
      try {
        rm.autoLot(room, next.pid);
        broadcast(room.code);
      } catch (e) {
        console.error(`เลือกการ์ดแทนไม่สำเร็จ (ห้อง ${room.code}):`, e);
        send(room); // ไม่ตั้งใหม่ กันวนรัว
      }
    }, next.ms));
  }

  function clearGrace(code, pid) {
    const k = keyOf(code, pid);
    for (const timers of [graceTimers, hostTimers]) {
      if (timers.has(k)) { clearTimeout(timers.get(k)); timers.delete(k); }
    }
  }

  // นับ grace ของคนที่หลุด: ห้องรอ → เอาออก · กลางแมตช์ → เกินเวลา · จบแมตช์ → ไม่ทำอะไร (ต้องกลับมาดูยอดได้)
  function startGrace(room, pid) {
    const { code } = room;
    const k = keyOf(code, pid);
    graceTimers.set(k, setTimeout(() => {
      graceTimers.delete(k);
      const r2 = rooms.get(code);
      if (!r2) return;
      const p = rm.playerById(r2, pid);
      if (!p || p.connected) return; // กลับมาแล้วใน grace → ไม่ต้องทำอะไร
      if (r2.status === 'WAITING') {
        // ยังไม่กลับใน grace → เอาออกจากห้องรอ (เปิดที่ว่าง)
        try { rm.leaveRoom(r2, pid); } catch { /* */ }
        broadcast(code);
      } else if (r2.status === 'PLAYING') {
        // เด้ง popup ให้ host เลือก รอต่อ/จบแมตช์ (client อ่านจาก players[].overdue)
        rm.markOverdue(r2, pid);
        broadcast(code);
        const hostSid = conns.get(code)?.get(r2.hostId);
        if (hostSid) io.to(hostSid).emit('peer:graceExpired', { playerId: pid });
      }
    }, room.settings.graceSeconds * 1000));
  }

  // host หลุดกลางแมตช์หรือหน้าคิดเงิน → นับเวลาโอนสิทธิ์ (แยกจาก grace ของ popup)
  function watchHost(room, pid) {
    if (room.status === 'WAITING' || room.hostId !== pid) return;
    const k = keyOf(room.code, pid);
    hostTimers.set(k, setTimeout(() => {
      hostTimers.delete(k);
      const r = rooms.get(room.code);
      if (r && rm.transferHost(r, pid)) broadcast(r.code);
    }, room.settings.hostTransferSeconds * 1000));
  }

  // ที่นั่งนี้ไม่มี socket แล้ว (หลุด/ปิดแท็บ)
  function drop(socketId, code, playerId) {
    const map = conns.get(code);
    // ผู้เล่นต่อใหม่ด้วย socket อื่นไปแล้ว → socket เก่าที่เพิ่งหลุดไม่เกี่ยว (ไม่งั้นโดน mark หลุดทั้งที่เล่นอยู่)
    if (map?.has(playerId) && map.get(playerId) !== socketId) return;
    map?.delete(playerId);
    const r = rooms.get(code);
    if (!r || !rm.playerById(r, playerId)) return;
    // หลุด (ทุกสถานะห้อง) → mark offline ไม่ลบทันที (กันหลุดแว้บเดียวห้องพัง) + จับเวลา grace
    rm.markDisconnected(r, playerId);
    broadcast(code);
    clearGrace(code, playerId);
    watchHost(r, playerId);
    startGrace(r, playerId);
  }

  io.on('connection', (socket) => {
    if (!socket.data) socket.data = {};
    const reply = (cb, ok, extra = {}) => { if (typeof cb === 'function') cb({ ok, ...extra }); };
    const room = () => rooms.get(socket.data.code);
    const requireHost = (r) => {
      if (!r) throw new Error('ไม่พบห้อง');
      if (r.hostId !== socket.data.playerId) throw new Error('เฉพาะ host ทำได้');
    };

    // ลงทะเบียน event จุดเดียว: ข้อมูลผิดรูปแบบต้องได้คำตอบกลับ ห้ามทำเซิร์ฟเวอร์ล่ม
    const on = (event, handler) => socket.on(event, (...args) => {
      const cb = typeof args.at(-1) === 'function' ? args.at(-1) : undefined;
      try {
        handler(isObject(args[0]) ? args[0] : {}, cb);
      } catch (e) {
        reply(cb, false, { error: e.message });
      }
    });

    on('room:create', ({ name, moneyRate, turnSeconds, ngohRule, bots }, cb) => {
      if (bots !== undefined && !validBots(bots)) throw new Error('ข้อมูลบอทไม่ถูกต้อง'); // ตรวจก่อนเก็บห้อง
      const settings = { ...rm.DEFAULT_SETTINGS, turnSeconds: rm.cleanTurnSeconds(turnSeconds) };
      const r = rm.createRoom({ hostName: name, moneyRate, ngohRule, settings });
      for (const level of bots ?? []) rm.addBot(r, level);
      if (r.players.length === rm.MAX_PLAYERS) rm.startGame(r, { rng }); // เล่นคนเดียวกับบอท 3 → แจกเลย
      rooms.set(r.code, r);
      const host = r.players[0];
      bindSocket(socket, r.code, host.id);
      reply(cb, true, { code: r.code, token: host.token, playerId: host.id });
      broadcast(r.code);
    });

    on('room:join', ({ code, name }, cb) => {
      const r = rooms.get(code);
      if (!r) throw new Error('ไม่พบห้อง');
      const p = rm.joinRoom(r, { name });
      bindSocket(socket, code, p.id);
      reply(cb, true, { code, token: p.token, playerId: p.id });
      broadcast(code);
    });

    // กลับเข้าเกมด้วย token (auto จาก client หลัง reconnect)
    on('room:rejoin', ({ code, token }, cb) => {
      const r = rooms.get(code);
      if (!r) throw new Error('ไม่พบห้อง');
      const p = rm.rejoinByToken(r, token);
      clearGrace(code, p.id);
      bindSocket(socket, code, p.id);
      reply(cb, true, { code, token: p.token, playerId: p.id });
      broadcast(code);
    });

    on('room:start', (_payload, cb) => {
      const r = room(); requireHost(r);
      rm.startGame(r, { rng });
      reply(cb, true);
      broadcast(r.code);
    });

    // บอท: เติม/เอาออกได้เฉพาะห้องรอ (roomManager ตรวจ) · ปรับระดับได้ทุกเมื่อ
    const botCommand = (event, run) => on(event, (payload, cb) => {
      const r = room(); requireHost(r);
      run(r, payload);
      reply(cb, true);
      broadcast(r.code);
    });
    botCommand('bot:add', (r, { level }) => rm.addBot(r, level));
    botCommand('bot:remove', (r, { id }) => rm.removeBot(r, id));
    botCommand('bot:level', (r, { id, level }) => rm.setBotLevel(r, id, level));

    on('game:action', ({ type, payload }, cb) => {
      const r = room();
      if (!r) throw new Error('ไม่พบห้อง');
      rm.applyAction(r, socket.data.playerId, type, payload ?? {});
      reply(cb, true);
      if (rm.isPrivateStep(type)) send(r, socket.data.playerId); // กำลังจัดไพ่: เพื่อนไม่ได้รับสัญญาณใดๆ (ตาไม่เปลี่ยน นาฬิกาเดิมยังเดินอยู่)
      else broadcast(r.code);
    });

    // อิโมจิ/คำพูดด่วน: ไม่เก็บลงห้อง ไม่แตะสถานะเกม แค่กระจายรหัสให้ทั้งวง
    on('emote:send', ({ id }, cb) => {
      const r = room();
      const p = r && rm.playerById(r, socket.data.playerId);
      if (!p) throw new Error('ไม่พบห้อง');
      if (!emoteText(id)) throw new Error('ไม่มีคำนี้');
      const t = now();
      if (t - (lastEmote.get(p) ?? -Infinity) < EMOTE_GAP_MS) throw new Error('ส่งถี่ไป รอแป๊บ');
      lastEmote.set(p, t);
      for (const sid of conns.get(r.code)?.values() ?? []) io.to(sid).emit('room:emote', { from: p.id, id });
      reply(cb, true);
    });

    on('round:ready', (_payload, cb) => {
      const r = room();
      if (!r) throw new Error('ไม่พบห้อง');
      rm.markReady(r, socket.data.playerId);
      reply(cb, true);
      broadcast(r.code);
    });

    on('round:next', (_payload, cb) => {
      const r = room(); requireHost(r);
      rm.requireReady(r);
      rm.startNextRound(r);
      reply(cb, true);
      broadcast(r.code);
    });

    on('room:close', (_payload, cb) => {
      const r = room(); requireHost(r);
      rm.closeRoom(r);
      reply(cb, true);
      broadcast(r.code);
    });

    // host เริ่มแมตช์ใหม่หลังจบแมตช์ → รีเซ็ตคะแนน กลับห้องรอ
    on('room:newMatch', (_payload, cb) => {
      const r = room(); requireHost(r);
      rm.newMatch(r);
      // คนที่หลุดค้างอยู่ (ก่อนหรือหลังจบแมตช์) → เริ่มนับ grace ของห้องรอใหม่
      for (const p of r.players) {
        if (p.connected) continue;
        clearGrace(r.code, p.id);
        startGrace(r, p.id);
      }
      reply(cb, true);
      broadcast(r.code);
    });

    // ออกจากห้องเอง (ได้เฉพาะตอนรอเริ่ม WAITING หรือจบแมตช์ FINISHED — กลางเกมห้าม)
    on('room:leave', (_payload, cb) => {
      const { code, playerId } = socket.data;
      const r = rooms.get(code);
      if (!r) throw new Error('ไม่พบห้อง');
      if (r.status === 'PLAYING') throw new Error('กลางเกมออกไม่ได้ (รอจบรอบ/จบแมตช์)');
      rm.leaveRoom(r, playerId);          // throw ถ้ากลางเกม (กันซ้ำ)
      conns.get(code)?.delete(playerId);
      clearGrace(code, playerId);
      socket.data = {};
      reply(cb, true);
      broadcast(code);                    // ห้องที่เหลือ refresh (id เสถียร — view ไม่เพี้ยน)
    });

    // host ตัดสินใจเมื่อมีคนหลุดเกิน grace: 'wait' (รอต่อ) / 'end' (จบแมตช์)
    on('peer:resolve', ({ decision }, cb) => {
      const r = room(); requireHost(r);
      if (decision !== 'wait' && decision !== 'end') throw new Error('ข้อมูลคำสั่งไม่ถูกต้อง');
      if (decision === 'end') rm.closeRoom(r);
      reply(cb, true);
      broadcast(r.code);
    });

    socket.on('disconnect', () => {
      const { code, playerId } = socket.data;
      if (code && playerId) drop(socket.id, code, playerId);
    });
  });

  return { rooms, conns, graceTimers, hostTimers, turnTimers, emptyTimers, botTimers, lotTimers, broadcast, destroyRoom };
}
