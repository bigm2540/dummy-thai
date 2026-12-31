// โมเมนต์ใหญ่: ตัวละครกับไพ่เด้งเต็มจอตอนจบรอบ และตอนโชว์สเปโต 2 ใบ
// momentOf = ตรรกะล้วน (เทสได้) · createMoment = คนวาดและจับเวลา
import { KNOCK, knockName, sign } from './summary.js';
import { tieWho } from './lots.js';

const WHO = ['cat', 'boar', 'frog', 'bird']; // ตามสีที่นั่ง p0-p3
export const MOMENT_ART = ['fool', 'slam', 'cheer', 'hope'].flatMap((k) => WHO.map((w) => `img/${k}-${w}.webp`));
export const artOf = (kind, tint) => `img/${kind}-${WHO[+tint.slice(1)]}.webp`;
export const isEnd = (e) => /^(KNOCK|KNOCK_NGOH|STOCK_OUT)$/.test(e.type);
const SPETO = [{ id: 'C2', suit: 'C', rank: '2' }, { id: 'SQ', suit: 'S', rank: 'Q' }];
const EXTRA = { AM_SPETO: 'อมสเปโต', TING_DUMMY: 'ทิ้งดัมมี่', TING_FULL: 'ทิ้งเต็ม' };
const got = (e, id) => (Array.isArray(e.deltas) ? e.deltas.filter((d) => d.id === id).reduce((n, d) => n + d.amount, 0) : e.deltas?.[id] ?? 0);

// จบรอบแล้วแต่แต้มเท่ากัน ยังไม่คิดแต้มจนกว่าจะจับไพ่เสร็จ: โชว์จังหวะน็อคก่อน แล้วบอกว่าใครต้องจับไพ่
export function lotsMoment(r, nameOf) {
  const { end } = r.lots; const tie = `${tieWho(r.lots, nameOf)}แต้มเท่ากัน`; const base = { chips: [], ms: 0 };
  if (end.type === 'STOCK_OUT') return end.by ? { ...base, kind: 'cheer', id: end.by, title: 'กองหมด!', sub: `${nameOf(end.by)}แต้มมากสุด ชนะรอบนี้ · ${tie} ต้องจับไพ่`, cards: [] }
    : { ...base, kind: 'hope', id: r.lots.groups[0].ids[0], title: 'กองหมด!', sub: `${tie} ต้องจับไพ่ตัดสิน`, cards: [] }; // ยังไม่รู้ว่าใครชนะ จึงใช้ท่าลุ้น
  const shut = { card: end.closeCard, tag: 'ใบปิด' }; const how = KNOCK[end.knockType] ?? KNOCK.normal;
  if (end.fool) return { ...base, kind: 'fool', id: end.fool, title: 'โง่!', sub: `${nameOf(end.fool)}ทิ้งให้${nameOf(end.by)}${how} · ${tie} ต้องจับไพ่`, cards: [{ card: end.foolCard, tag: 'ใบที่ทิ้ง' }, shut] };
  return { ...base, kind: 'slam', id: end.by, title: `${how}!`, sub: `${nameOf(end.by)}ชนะ · ${tie} ต้องจับไพ่`, cards: [shut] };
}

// events = เหตุการณ์ใหม่ที่เพิ่งมาถึง · s = lastSummary (มีเมื่อจบรอบ) · nameOf คืนชื่อที่กันอักขระแล้ว
// คืน { kind: ท่า, id: เจ้าของภาพ, title, sub, cards: [{ card, tag }], chips: [{ id, text, amount }], ms } หรือ null · ms 0 = ค้างไว้จนกดไปต่อ
export function momentOf(events, s, you, nameOf) {
  const e = events.find(isEnd) ?? events.find((x) => x.type === 'SHOW_SPETO');
  if (!e) return null;
  const each = events.find((x) => x.type === 'NGOH_EACH'); // กติกาจ่ายคนละแต้ม: ยอดของแต่ละคน = น็อค + ค่าโง่
  const chip = (id, text = '') => ({ id, text, amount: got(e, id) + (each ? got(each, id) : 0) });
  if (e.type === 'SHOW_SPETO') {
    return { kind: 'cheer', live: true, id: e.by, title: 'โชว์สเปโต!', sub: `${nameOf(e.by)}ได้มาครบ 2 ใบตั้งแต่แจก`, cards: SPETO.map((card) => ({ card, tag: '' })), chips: [chip(e.by), ...(e.by === you ? [] : [chip(you)])], ms: 2000 };
  }
  const win = s?.winnerId ?? e.by;
  // แต้มพิเศษที่ตัดสินพร้อมกันตอนจบ บอกไว้ในโมเมนต์เลย ไม่ต้องรอแถบขึ้นทีละอัน
  const more = events.filter((x) => EXTRA[x.type]).map((x) => ({ id: x.by, text: EXTRA[x.type], amount: got(x, x.by) }));
  const bonus = events.find((x) => x.type === 'CLOSE_CARD');
  const shutTag = bonus ? `ใบปิดพิเศษ ${sign(got(bonus, bonus.by))}` : 'ใบปิด';
  const chips = (...ids) => [...new Set(ids)].map((id) => chip(id)).filter((c) => c.amount).concat(more);
  const top = s?.rows.find((x) => x.playerId === win); const even = s?.rows.filter((x) => x !== top && top?.net != null && x.net === top.net) ?? [];
  if (e.type === 'STOCK_OUT') return { kind: 'cheer', id: win, title: 'กองหมด!', sub: even.length ? `แต้มเท่ากัน ${nameOf(win)}จับไพ่ชนะ` : `${nameOf(win)}แต้มมากสุด ชนะรอบนี้`, cards: [], chips: chips(win, you), ms: 0 };
  const r = (each || e.type === 'KNOCK_NGOH') && s?.recap?.find((x) => /NGOH/.test(x.type));
  if (r) {
    return { kind: 'fool', id: r.from, title: `${/^โง่มืด/.test(e.note) ? 'โง่มืด' : 'โง่'}!`, sub: `${nameOf(r.from)}ทิ้งให้${nameOf(r.picker)}เกิดแล้ว${knockName(e.note)}`, cards: [{ card: r.card, tag: 'ใบที่ทิ้ง' }, { card: r.closeCard, tag: shutTag }], chips: chips(r.from, r.picker), ms: 0 };
  }
  const hand = s?.rows.find((x) => x.playerId === win)?.hand;
  return { kind: 'slam', id: win, title: `${knockName(e.note)}!`, sub: `${nameOf(win)}ชนะรอบนี้${e.mult > 1 ? ` คูณ ${e.mult}` : ''}`, cards: hand?.length === 1 ? [{ card: hand[0], tag: shutTag }] : [], chips: chips(win, you), ms: 0 };
}

let kept = null; // โหลดภาพตอนเข้าโต๊ะ ไม่แย่งเน็ตกับหน้าแรก และไม่วูบตอนใช้จริง
export function preloadMoments(Img = globalThis.Image) {
  if (kept || typeof Img !== 'function') return kept ?? [];
  kept = MOMENT_ART.map((src) => { const i = new Img(); i.src = src; return i; });
  return kept;
}

const GRACE = 400; // แตะปุ่มน็อคซ้ำหรือกด Enter ค้าง ต้องไม่ปิดโมเมนต์ที่เพิ่งขึ้น
export function createMoment(el, clock = () => performance.now()) {
  let timer = 0; let done = null; let born = 0; let held = false; // held = ค้างไว้จนกดปุ่ม แตะที่อื่นไม่หาย
  const early = () => clock() - born < GRACE;
  const close = () => { clearTimeout(timer); el.className = ''; el.hidden = true; el.innerHTML = ''; };
  const finish = (how = 'next') => { const f = done; done = null; close(); f?.(how); };
  el.addEventListener('click', (e) => { const b = e?.target?.closest?.('[data-mo]'); if (early() || (held && !b)) return; finish(b?.dataset.mo); });
  // โชว์สเปโตขึ้นระหว่างเล่น: ไม่กินการแตะ แตะตรงไหนก็หายแล้วเล่นต่อได้เลย
  addEventListener('pointerdown', () => { if (!el.hidden && el.classList.contains('live') && !early()) finish(); }, true);
  addEventListener('keydown', (e) => { if (!el.hidden && ['Escape', 'Enter', ' '].includes(e.key)) { e.preventDefault(); if (early() || e.repeat) return; finish(e.key === 'Escape' && held ? 'look' : e.target?.closest?.('[data-mo]')?.dataset.mo); } }, true);
  return {
    show(html, cls, ms, then) { done = null; close(); done = then ?? null; el.innerHTML = html; el.className = `on ${cls}`; el.hidden = false; born = clock(); held = !ms; if (ms) timer = setTimeout(finish, ms); },
    hide() { done = null; close(); },
    get on() { return !el.hidden; },
    get held() { return !el.hidden && held; },
  };
}
