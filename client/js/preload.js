// โหลดภาพตัวละครไว้ก่อน จะได้ไม่วูบตอนแมวเปลี่ยนท่า (ภาพใน CSS เริ่มโหลดก็ตอนกฎถูกใช้ครั้งแรก)
export const ART = ['cat-point', 'cat-panic', 'cat-win', 'ava-cat', 'ava-boar', 'ava-frog', 'ava-bird'].map((n) => `img/${n}.webp`);
const kept = []; // ถือไว้ให้ภาพค้างในหน่วยความจำ ไม่ต้องขอใหม่ตอนใช้

export function preloadArt(Img = globalThis.Image) {
  if (typeof Img !== 'function' || kept.length) return kept;
  for (const src of ART) { const i = new Img(); i.src = src; kept.push(i); }
  return kept;
}

// รอหน้าแรกโหลดเสร็จก่อน จะได้ไม่แย่งเน็ตกับของที่ต้องใช้ทันที
if (typeof window !== 'undefined') window.addEventListener('load', () => preloadArt(), { once: true });
