// แซวกันในวง: แผ่นเลือกอิโมจิ/คำพูดด่วน และลูกโป่งคำพูดที่ลอยเหนือป้ายชื่อคนส่ง
import { EMOJIS, PHRASES, EMOTE_GAP_MS, emoteText } from '../../server/game/emotes.js';

export { EMOTE_GAP_MS, emoteText };
export const BUBBLE_MS = 2800;
const isEmoji = (id) => EMOJIS.some(([k]) => k === id);

const btn = ([id, t], cls) => `<button type="button" class="${cls}" data-do="emote" data-emo="${id}">${t}</button>`;
export const emoteButtons = () => `<div class="emo-grid">${EMOJIS.map((e) => btn(e, 'emo-i')).join('')}</div><div class="emo-says">${PHRASES.map((p) => btn(p, 'emo-t')).join('')}</div>`;

// วางทับป้ายชื่อ (ไม่ใช่กลางโต๊ะ) และไม่ให้ล้นขอบจอ · ไม่มีป้ายให้เกาะ = กลางจอด้านบน
export function bubbleSpot(anchor, size, screen, stack = 0) {
  const fit = (v, max) => Math.max(6, Math.min(v, max - 6));
  if (!anchor) return { left: fit((screen.w - size.w) / 2, screen.w - size.w), top: 64 + stack * (size.h + 14) }; // หลายคนพร้อมกันเรียงลงมา ไม่ทับกัน
  return { left: fit(anchor.left - 4, screen.w - size.w), top: fit(anchor.top + anchor.height / 2 - size.h / 2, screen.h - size.h) };
}

// คนละ 1 ลูก ส่งใหม่ทับของเดิม · อยู่นอก #app จึงไม่หายตอนโต๊ะวาดใหม่
export function createBubbles(host = document.body) {
  const live = new Map(); // ผู้ส่ง -> { el, anchor, name, timer }
  function place() {
    let loose = 0; // ลูกที่ไม่มีป้ายให้เกาะ
    live.forEach((b) => { const at = b.anchor(); spot(b, at, at ? 0 : loose++); });
  }
  function spot(b, at, stack) {
    b.el.querySelector('small').hidden = !!at; // ไม่มีป้ายให้เกาะ ต้องบอกชื่อว่าใครพูด
    const { left, top } = bubbleSpot(at, { w: b.el.offsetWidth, h: b.el.offsetHeight }, { w: innerWidth, h: innerHeight }, stack);
    Object.assign(b.el.style, { left: `${left}px`, top: `${top}px` });
  }
  function drop(from) {
    const b = live.get(from); if (!b) return;
    clearTimeout(b.timer); b.el.remove(); live.delete(from);
  }
  return {
    show(from, id, { name, color, anchor }) {
      const text = emoteText(id); if (!text) return;
      drop(from);
      const el = document.createElement('div');
      el.className = `emo-pop ${color}${isEmoji(id) ? ' big' : ''}`;
      el.setAttribute('role', 'status');
      el.innerHTML = '<small></small><b></b>';
      el.firstChild.textContent = name; el.lastChild.textContent = text;
      host.append(el);
      const b = { el, anchor, timer: setTimeout(() => drop(from), BUBBLE_MS) };
      live.set(from, b); place();
    },
    place,
    clear: () => [...live.keys()].forEach(drop),
  };
}
