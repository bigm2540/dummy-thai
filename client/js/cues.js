// เทียบโต๊ะก่อนกับหลัง → ควรได้ยินเสียงอะไรบ้าง (ตรรกะล้วน เทสได้) คืน [[ชื่อเสียง, หน่วงกี่วินาที], ...]
const deltaOf = (e, id) => (Array.isArray(e.deltas) ? e.deltas.filter((d) => d.id === id).reduce((s, d) => s + d.amount, 0) : e.deltas[id] ?? 0);
const laid = (r) => r.melds.reduce((s, m) => s + m.cards.length, 0);
export const isTurn = (v) => !!v?.round && v.round.status === 'PLAYING' && v.round.playerIds[v.round.currentSeat] === v.you;

export function cues(prev, v) {
  if (!prev || prev.code !== v.code) return [];
  if (v.status === 'WAITING') return prev.status === 'WAITING' && v.players.some((p) => !prev.players.some((q) => q.id === p.id)) ? [['join', 0]] : [];
  const r = v.round; const o = prev.round; if (!r) return [];
  if (!o || (prev.awaitingNextRound && !v.awaitingNextRound)) return isTurn(v) ? [['deal', 0], ['turn', 0.75]] : [['deal', 0]];
  const out = []; let t = 0; const add = (n, d) => { out.push([n, t]); t += d; };
  const fresh = r.events.slice(o.events.length); const end = r.status === 'ENDED' && o.status !== 'ENDED';
  const knocked = fresh.some((e) => /^KNOCK/.test(e.type));
  if (r.stockCount < o.stockCount) add('draw', 0.18);
  if (r.melds.length > o.melds.length) add('meld', 0.4); else if (laid(r) > laid(o)) add('lay', 0.25);
  const top = r.discard[r.discard.length - 1]?.id;
  if (top && top !== o.discard[o.discard.length - 1]?.id && r.discard.length > o.discard.length) add('discard', 0.22);
  if (knocked) add('knock', 0.85);
  if (end) { add(r.winnerId === v.you ? 'win' : fresh.some((e) => e.type === 'KNOCK_NGOH') ? 'fool' : 'over', 0.6); return out; }
  const me = fresh.reduce((s, e) => s + deltaOf(e, v.you), 0);
  if (me) add(me > 0 ? 'gain' : 'lose', 0.4);
  if (isTurn(v) && !isTurn(prev)) out.push(['turn', Math.max(t, 0.3)]);
  return out;
}
