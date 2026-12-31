// เทียบโต๊ะก่อนกับหลัง → ควรได้ยินเสียงอะไรบ้าง (ตรรกะล้วน เทสได้) คืน [[ชื่อเสียง, หน่วงกี่วินาที], ...]
const deltaOf = (e, id) => (Array.isArray(e.deltas) ? e.deltas.filter((d) => d.id === id).reduce((s, d) => s + d.amount, 0) : e.deltas[id] ?? 0);
const laid = (r) => r.melds.reduce((s, m) => s + m.cards.length, 0);
export const isTurn = (v) => !!v?.round && v.round.status === 'PLAYING' && v.round.playerIds[v.round.currentSeat] === v.you;

// เหตุการณ์ที่เพิ่งโผล่ · เทียบทีละอัน ไม่นับจำนวน เพราะการย้อนทำให้รายการสั้นลงได้ และโชว์สเปโตแทรกกลางรายการได้
export function newEvents(before, now) {
  const had = new Set(before.map((e) => JSON.stringify(e)));
  return now.filter((e) => !had.has(JSON.stringify(e)));
}
// ไพ่ที่คนอื่นเพิ่งลงบนโต๊ะ: { by, ids, sets: ชุดใหม่ของเขา, lay: จำนวนใบที่ฝาก, done: จบตาแล้ว } หรือ null
export function justLaid(o, r, you) {
  if (!o || o.headId !== r.headId) return null;
  const by = o.playerIds[o.currentSeat]; if (by === you) return null;
  const had = new Set(o.melds.flatMap((m) => m.cards).map((x) => x.card.id)); const old = new Set(o.melds.map((m) => m.id));
  const all = r.melds.flatMap((m) => m.cards.filter((x) => x.placedBy === by && !had.has(x.card.id)).map((x) => ({ m, id: x.card.id })));
  if (!all.length) return null;
  return { by, ids: all.map((x) => x.id), sets: r.melds.filter((m) => !old.has(m.id) && m.ownerId === by), lay: all.filter((x) => old.has(x.m.id)).length, done: r.turnNo !== o.turnNo };
}

// แยกโบนัสที่เจ้าตัวได้จากการลงไพ่ในตานั้น ออกจากเรื่องที่ต้องบอกแยก (ปี้ ทิ้งเต็ม น็อค ฯลฯ) · mine = ผลต่อเรา
const BONUS = new Set(['HEAD_MELD', 'SPETO_MELD', 'SPETO_LAYOFF_SELF', 'SPETO_LAYOFF_OTHER']);
export function foldOwn(news, by, you) {
  const own = news.filter((e) => e.by === by && BONUS.has(e.type)); const sum = (id) => own.reduce((s, e) => s + deltaOf(e, id), 0);
  return { own, rest: news.filter((e) => !own.includes(e)), total: sum(by), mine: sum(you) };
}

export function cues(prev, v) {
  if (!prev || prev.code !== v.code) return [];
  if (v.status === 'WAITING') return prev.status === 'WAITING' && v.players.some((p) => !prev.players.some((q) => q.id === p.id)) ? [['join', 0]] : [];
  const r = v.round; const o = prev.round; if (!r) return [];
  if (!o || (prev.awaitingNextRound && !v.awaitingNextRound)) return isTurn(v) ? [['deal', 0], ['turn', 0.75]] : [['deal', 0]];
  const out = []; let t = 0; const add = (n, d) => { out.push([n, t]); t += d; };
  const fresh = newEvents(o.events, r.events); const end = r.status === 'ENDED' && o.status !== 'ENDED';
  // แต้มเท่ากัน: น็อคเกิดก่อน แต้มมาทีหลังตอนจับไพ่ครบ เสียงน็อคจึงดังตั้งแต่ตอนน็อค ไม่ดังซ้ำ
  const lots = r.status === 'LOTS'; const drew = o.status === 'LOTS'; const picks = (q) => q.lots?.groups.reduce((n, g) => n + Object.keys(g.picks).length, 0) ?? 0;
  const knocked = !drew && (fresh.some((e) => /^KNOCK/.test(e.type)) || (lots && r.lots.end.type === 'KNOCK'));
  if (r.stockCount < o.stockCount) add('draw', 0.18);
  const back = laid(r) < laid(o); if (back) add('draw', 0.18); // ย้อน: ไพ่กลับเข้ามือ
  if (r.melds.length > o.melds.length) add('meld', 0.4); else if (laid(r) > laid(o)) add('lay', 0.25);
  const top = r.discard[r.discard.length - 1]?.id;
  if (!back && top && top !== o.discard[o.discard.length - 1]?.id && r.discard.length > o.discard.length) add('discard', 0.22);
  if (drew && picks(r) > picks(o)) add('draw', 0.3);
  if (drew && end) add('meld', 0.9); // เปิดไพ่พร้อมกัน
  if (knocked) add('knock', 0.85);
  if (end) { add(r.winnerId === v.you ? 'win' : fresh.some((e) => /NGOH/.test(e.type)) ? 'fool' : 'over', 0.6); return out; }
  const me = fresh.reduce((s, e) => s + deltaOf(e, v.you), 0);
  if (me) add(me > 0 ? 'gain' : 'lose', 0.4);
  if (isTurn(v) && !isTurn(prev)) out.push(['turn', Math.max(t, 0.3)]);
  return out;
}
