// PlayerView — ข้อมูลที่ส่งให้ผู้เล่นแต่ละคน (ซ่อนไพ่ลับ กันโกง)
// อ้างอิง: docs/02-ออกแบบ-data-model.md §14.4

import { allowedActions, totals } from './round.js';

// แต้มเท่ากัน รอเลือกการ์ด: หน้าการ์ดและผลเป็นความลับของเซิร์ฟเวอร์จนกว่าทุกคนเลือกครบ
function lotsView(s) {
  if (!s.lots) return null;
  const { end, groups } = s.lots;
  const done = s.status === 'ENDED';
  const main = done ? s.events.find((e) => e.type === end.type) : null;
  // กองหมด: ถ้าที่หนึ่งไม่ได้เท่ากับใคร รู้ผู้ชนะแล้ว (เท่ากันเฉพาะคนแพ้)
  const by = end.by ?? (groups.some((g) => g.win) ? null : end.list.reduce((a, l) => (l.net > a.net ? l : a)).id);
  return {
    done,
    end: { type: end.type, by, knockType: end.knockType, closeCard: end.closeCard, fool: end.ngoh?.fool ?? null, foolCard: end.ngoh?.card ?? null },
    groups: groups.map((g) => ({
      win: g.win, net: g.net, ids: g.ids, n: g.cards.length, picks: g.picks, auto: g.auto,
      ...(done && {
        cards: g.cards,
        // ผลของแต่ละคน: tier 0 เสียน้อย / 1 เสียกลาง / 2 เสียมาก · ไม่มี tier = ชนะ
        results: Object.fromEntries(g.ids.map((id) => [id, { tier: main.tiers[id] ?? null, amount: main.deltas.find((d) => d.id === id).amount }])),
      }),
    })),
  };
}

// สร้าง view เฉพาะของผู้เล่น pid:
//  - เห็นไพ่ตัวเอง / มือคนอื่นเห็นแค่จำนวน / กองจั่วเห็นแค่จำนวน
//  - กองทิ้ง + ชุดที่เกิด + คะแนน = สาธารณะ
export function getPlayerView(s, pid) {
  const handCounts = {};
  for (const id of s.playerIds) handCounts[id] = s.hands[id].length;

  return {
    you: pid,
    yourHand: s.hands[pid] ?? [],          // ลับ — เฉพาะเจ้าของ
    handCounts,                            // คนอื่นเห็นแค่จำนวนใบ
    stockCount: s.stock.length,            // กองจั่วเห็นแค่จำนวน
    discard: s.discard,                    // สาธารณะ (เห็นทุกใบ)
    headId: s.headId,
    melds: s.melds,                        // สาธารณะ (ชุดที่เกิดของทุกคน)
    playerIds: s.playerIds,
    currentSeat: s.currentSeat,
    direction: s.direction,
    phase: s.phase,
    drawnId: s.playerIds[s.currentSeat] === pid ? s.drawnId ?? null : null, // ลับ — เฉพาะคนที่จั่ว
    turnNo: s.turnNo,
    lastTurn: s.lastTurn,                  // กองจั่วหมด — ตาสุดท้าย
    events: s.events,                      // ที่มาของแต้ม (มีเฉพาะข้อมูลที่เปิดเผยแล้ว)
    status: s.status,
    lots: lotsView(s),
    winnerId: s.winnerId,
    youMelded: s.playerStates[pid]?.hasMelded ?? false,        // เปิดแล้วหรือยัง (กฎเปิดต้องเก็บกอง)
    openedFromHand: s.playerStates[pid]?.openedFromHand ?? false, // เปิดจากมือ → ต้องน็อคตานี้
    scores: totals(s),                     // คะแนนสะสมรอบนี้ (live standings)
    moneyRate: s.config.moneyRate,
    allowedActions: allowedActions(s, pid),
  };
}
