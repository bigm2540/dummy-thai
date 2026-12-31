// ตรรกะหน้าสรุปรอบ: อ่าน lastSummary แล้วบอกว่าต้องแสดงอะไร (ไม่แตะ DOM, ui.js เป็นคนวาด)
// s = view.lastSummary · end = เหตุการณ์จบรอบ (KNOCK / KNOCK_NGOH / STOCK_OUT) · nameOf คืนชื่อที่กันอักขระแล้ว
export const KNOCK = { normal: 'น็อค', dark: 'น็อคมืด', color: 'น็อคสี', darkColor: 'น็อคมืดสี' };
export const knockName = (note) => KNOCK[/\((\w+)\)/.exec(note || '')?.[1]] || 'น็อค';
export const sign = (n) => (n > 0 ? `+${n}` : n < 0 ? `−${-n}` : '0');
// เลขในสมการ: ไม่ใส่ + แต่ใช้เครื่องหมายลบตัวยาว
export const flat = (n) => (n < 0 ? `−${-n}` : `${n}`);
// โง่ได้ 2 แบบตามกติกาห้อง: KNOCK_NGOH = จ่ายแทนทั้งวง · NGOH_EACH = จ่ายเพิ่มให้คนอื่นคนละแต้ม
export const isFool = (x) => x.breakdown.some((q) => /NGOH/.test(q.type) && q.amount < 0);
export const tierOf = (x) => x.breakdown.find((q) => q.tier != null)?.tier;
// ไพ่ที่เหลือของคนน็อคคือ "ใบปิด" · กองหมดไม่มีใครน็อค ไพ่ที่เหลือคือไพ่ค้าง
export const isShut = (s, end, x) => end?.type !== 'STOCK_OUT' && x.playerId === s.winnerId;

// หัวเรื่อง: ใครชนะ ชนะแบบไหน คำอธิบาย และใบที่ใช้ปิด (ถ้ามี)
export function heroText(s, end, nameOf) {
  const win = s.rows.find((x) => x.playerId === s.winnerId);
  const out = end?.type === 'STOCK_OUT';
  const fool = s.rows.find(isFool);
  const how = !end ? 'ชนะ' : out ? 'แต้มสูงสุด' : knockName(end.note);
  const got = win.breakdown.find((q) => q.type === end?.type)?.amount;
  const mult = end?.mult > 1 ? `คูณ ${end.mult} ` : '';
  const even = out && win.hand ? s.rows.filter((x) => x !== win && x.net === win.net) : [];
  const won = got ? `${mult}ได้แต้มน็อค ${sign(got)}` : '';
  const each = win.breakdown.find((q) => q.type === 'NGOH_EACH')?.amount; // จ่ายคนละแต้ม: บอกแยก จะได้บวกตรงกับยอดในแถว
  const sub = even.length ? `กองหมด สุทธิเท่ากับ${even.map((x) => nameOf(x.playerId)).join('กับ')} จับไพ่ชนะ`
    : out ? 'กองหมด ไม่มีใครน็อค จึงไม่มีใบปิด'
      : fool && end?.type === 'KNOCK' ? `${won} ${nameOf(fool.playerId)}โง่${each ? `จ่ายเพิ่ม ${sign(each)}` : ''}`.trim()
        : fool ? `${nameOf(fool.playerId)}โง่ จ่ายแทนทั้งวง` : won;
  return { winnerId: win.playerId, how, sub, shutCard: !out && win.hand?.length === 1 ? win.hand[0] : null };
}

// ผลจับไพ่ตอนแต้มเท่ากัน: "โต้งได้ K ปอได้ 9"
const lotLine = (g, nameOf) => g.ids.map((id) => `${nameOf(id)}ได้ ${g.cards[g.picks[id]].rank}`).join(' ');
// บอกว่าทำไมใครเสียน้อยเสียมาก
export function whyRank(s, end, nameOf) {
  if (!end || !s.rows[0].hand) return ''; // เซิร์ฟเวอร์รุ่นก่อนยังไม่ส่งไพ่มา
  if (end.type === 'KNOCK_NGOH') {
    if (!end.shares) return 'รอบนี้ไม่ต้องเทียบแต้มสุทธิ เพราะมีคนโง่จ่ายแทนทั้งวง';
    const parts = s.rows.filter((x) => end.shares[x.playerId])
      .sort((a, b) => end.shares[a.playerId] - end.shares[b.playerId] || isFool(b) - isFool(a));
    const sum = parts.reduce((a, x) => a + end.shares[x.playerId], 0);
    const list = parts.map((x) => `${nameOf(x.playerId)} ${end.shares[x.playerId]}${isFool(x) ? ' (โง่)' : x.dark ? ' (มืด)' : ''}`);
    return `คนโง่จ่ายแทนทั้งวง: ${list.join(' + ')} = ${sum}${end.mult > 1 ? ` คูณ ${end.mult} = ${sum * end.mult}` : ''}`;
  }
  const fool = s.rows.find(isFool);
  const lose = s.rows.filter((x) => x.playerId !== s.winnerId);
  const open = lose.filter((x) => !x.dark);
  const ties = [...new Set(open.map((x) => x.net))]
    .map((n) => open.filter((x) => x.net === n))
    .filter((g) => g.length > 1)
    .map((g) => { const lot = s.lots?.groups.find((q) => q.net === g[0].net);
      return ` ${g.map((x) => nameOf(x.playerId)).join('กับ')}สุทธิเท่ากันที่ ${flat(g[0].net)} จับไพ่ตัดสิน${lot?.cards ? ` ${lotLine(lot, nameOf)}` : ''}`; })
    .join('');
  return `คนแพ้เทียบแต้มสุทธิกัน มากสุดเสียน้อย น้อยสุดเสียมาก${lose.some((x) => x.dark) ? ' ส่วนคนมืด (ไม่เคยเกิดเลย) เสียมากทันที' : ''}${ties}${fool ? ` · ${nameOf(fool.playerId)}โง่ จ่ายเพิ่มให้คนอื่นคนละ 1` : ''}`;
}

// เฉลยท้ายรอบ: เรื่องโง่/ปี้ทีละเรื่อง พร้อมไพ่ใบที่เกี่ยว · เซิร์ฟเวอร์รุ่นก่อนไม่ส่งมา = ไม่มีเฉลย
export function recapItems(s, nameOf) {
  return (s.recap ?? []).map((r) => {
    const fool = /NGOH/.test(r.type);
    const steps = [
      { text: `${nameOf(r.from)}ทิ้ง`, cards: [r.card] },
      { text: `${nameOf(r.picker)}เก็บไปเกิด`, cards: r.meld, hot: r.card.id },
    ];
    if (r.closeCard) steps.push({ text: `${nameOf(r.picker)}ปิดด้วย`, cards: [r.closeCard] });
    return { title: `${nameOf(r.from)}${fool ? 'โง่' : `โดนปี้ (${r.kinds.join(' + ')})`}`, fool, steps };
  });
}
