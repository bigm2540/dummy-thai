// จังหวะท้ายรอบ: ปุ่มของหน้าถัดไปมาอยู่ใต้นิ้วพอดี แตะซ้ำที่เดิมต้องไม่ไปโดน · แตะรัวต่อเนื่องจะรอจนกว่าจะหยุดแตะ
export const STEP_MS = 900;
export const SPOT_MS = 2000; export const SPOT_PX = 48;
const STEPS = new Set(['cont', 'lot', 'next', 'ready', 'end', 'endnow', 'goneend']);
// ย้อนไม่ได้หรือส่งถึงเพื่อน: แตะซ้ำตรงจุดที่เพิ่งพาเปลี่ยนหน้า ไม่นับ จนกว่าจะหยุดแตะ (เว้นช้ากว่า STEP_MS ก็ยังกันได้)
const RISKY = new Set(['next', 'end', 'endnow', 'goneend', 'emotes']);
export function createStepGuard(now = () => performance.now()) {
  let until = 0; let last = null; let hot = null;
  const real = (x, y) => Boolean(x || y); // กดด้วยคีย์บอร์ดได้ 0,0 ไม่ถือว่าเป็นจุดบนจอ
  return {
    tap(x, y) { if (real(x, y)) last = { x, y, at: now() }; },
    step() { until = now() + STEP_MS; hot = last && now() - last.at < SPOT_MS ? { ...last, at: now() } : null; },
    soon(name, x, y) {
      if (hot && RISKY.has(name) && real(x, y) && now() - hot.at < SPOT_MS && Math.hypot(x - hot.x, y - hot.y) < SPOT_PX) { hot.at = now(); return true; }
      if (!STEPS.has(name) || now() >= until) return false;
      if (name !== 'lot') until = now() + STEP_MS; // การ์ดคว่ำรอแค่ช่วงแรก แตะต่อเนื่องก็ต้องติด
      return true;
    },
  };
}

// กันแตะเบิ้ล: ปุ่มที่ย้อนไม่ได้เพิ่งสลับมาอยู่ใต้นิ้ว ต้องไม่รับแตะที่ตั้งใจกดปุ่มเก่า (ตรรกะล้วน เทสได้)
export const SWAP_MS = 800;
// ทิ้ง เกิด ฝาก ไม่ต้องกัน เพราะต้องเลือกไพ่ใหม่ก่อนเสมอ คนเล่นเร็วจึงไม่สะดุด
const GUARDED = new Set(['draw', 'pass', 'knock', 'undo']);
export function createTapGuard(now = () => performance.now()) {
  let until = 0; let last = ''; let shown = '';
  const holds = (name) => GUARDED.has(name) && name !== last && now() < until;
  return {
    holds,
    left: () => Math.max(0, until - now()),
    // เรียกทุกครั้งที่วาดปุ่ม · ปุ่มโผล่จากที่ว่าง (เพิ่งถึงตาเรา) ไม่ต้องกัน
    seen(names) { const k = names.join(); if (k === shown) return; until = shown && k ? now() + SWAP_MS : 0; shown = k; },
    // true = ทำตามที่แตะ · แตะรัวต่อเนื่องจะยืดเวลากันไปเรื่อยๆ จนกว่าจะหยุดแตะ · ยกเว้น "ย้อน" ที่พลาดแล้วแก้ได้ จึงรอแค่ครั้งเดียว
    tap(name) { if (holds(name)) { if (name !== 'undo') until = now() + SWAP_MS; return false; } last = name; return true; },
  };
}
