// แต้มเท่ากันตอนจบรอบ → เลือกการ์ดให้ครบทุกคน แล้วรอบจึงคิดแต้ม (ใช้ในเทสที่ไม่ได้สนใจเรื่องเลือกการ์ด)
import { lotsPending, pickLot, freeLots } from '../server/game/round.js';
import { autoLot } from '../server/room/roomManager.js';

export function drawLots(s) {
  for (const id of lotsPending(s)) pickLot(s, id, freeLots(s.lots.groups.find((g) => g.ids.includes(id)))[0]);
  return s;
}
export function drawRoomLots(room, rng = Math.random) {
  while (room.round?.status === 'LOTS') autoLot(room, lotsPending(room.round)[0], rng);
}
