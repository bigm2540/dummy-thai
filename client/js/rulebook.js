// กติกาแบบมีภาพ: ข้อความกับตัวอย่างไพ่ (ข้อมูลล้วน ไม่แตะ DOM) ui.js เป็นคนวาดไพ่และวางลงแผ่น
// ตัวอย่างใน FOOL_CASES / SETS / PEE ถูกเล่นผ่านกติกาจริงของเซิร์ฟเวอร์ใน tests/rulebook.test.js
const cs = (t) => t.split(' ').filter(Boolean).map((id) => ({ id, suit: id[0], rank: id.slice(1) }));

export const SETS = [
  { ok: true, cards: 'S8 H8 D8', kind: 'ตอง', text: 'เลขเดียวกัน ต่างดอก 3 ใบขึ้นไป' },
  { ok: true, cards: 'H5 H6 H7', kind: 'เรียง', text: 'ดอกเดียวกัน เลขติดกัน 3 ใบขึ้นไป' },
  { ok: true, cards: 'CQ CK CA', kind: 'เรียง', text: 'A เป็นใบสูงสุด ต่อจาก K' },
  { ok: false, cards: 'DA D2 D3', kind: 'ไม่ได้', text: 'A ต่อกับ 2 ไม่ได้' },
];
// กองทิ้งมี 5♥ อยู่ก่อน แล้ว A ทิ้ง 8♥ · B เล่นต่อ
export const FOOL_CASES = [
  { hand: 'H6 H7 SK', take: 'H8', meld: 'H6 H7 H8', shut: 'SK', fool: true, text: 'หยิบ 8♥ ใบเดียวไปเกิด แล้วน็อคตานั้น' },
  { hand: 'H6 H7 SK', take: 'H5', meld: 'H5 H6 H7 H8', shut: 'SK', fool: false, text: 'ขุดลึกถึง 5♥ ถึงจะมี 8♥ อยู่ในชุดก็ไม่โง่' },
  { hand: 'H6 H7 SK', take: 'H5', meld: 'H5 H6 H7', lay: 'H8', shut: 'SK', fool: false, text: 'ขุด 5♥ มาเกิดก่อน แล้วค่อยฝาก 8♥' },
  { hand: 'H6 H7', take: 'H5', meld: 'H5 H6 H7', shut: 'H8', fool: false, text: 'ขุด 5♥ แล้วเหลือ 8♥ เป็นใบปิด จบได้' },
  { hand: 'H6 H7', take: 'H5', meld: 'H5 H6 H7 H8', shut: null, fool: false, text: 'มือมีแค่ 6♥ 7♥ ลงหมดแล้วไม่เหลือใบปิด' },
];
// A ทิ้ง 7♥ จนกองมี 5♥ 6♥ 7♥ ครบชุด (ทิ้งเต็ม) · B เล่นต่อ
export const FULL_CASES = [
  { hand: 'SK DK', take: 'H5', meld: 'H5 H6 H7', ok: false, text: 'ยกชุดในกองมาเกิดเลย ไม่ได้' },
  { hand: 'H8 SK', take: 'H5', meld: 'H5 H6 H7 H8', ok: true, text: 'มี 8♥ ในมือมาร่วม' },
  { hand: 'S5 D5 SK', take: 'H5', meld: 'H5 S5 D5', ok: true, text: 'จัดเป็นชุดอื่นก็ได้ 6♥ 7♥ ติดมาเข้ามือ' },
];
export const PEE = { pile: 'H2 S2', thrown: 'S2', hand: 'C2', meld: 'H2 S2 C2' };

// f = { card(c, opt), ico(id) } จาก ui.js
export function rulebook(tab, { card, back, ngoh }) {
  const pic = (t, { hot = '', head = '' } = {}) => `<span class="rb-cs">${cs(t).map((c) => card(c, { cls: hot.split(' ').includes(c.id) ? 'hot' : '', head: head === c.id })).join('')}</span>`;
  const g = (label, body, cls = '') => `<span class="rb-g ${cls}"><small>${label}</small>${body}</span>`;
  const to = '<i class="rb-to" aria-hidden="true">▶</i><span class="vh">แล้ว</span>'; const plus = '<i class="rb-to" aria-hidden="true">+</i>';
  const row = (...x) => `<div class="rb-row">${x.join('')}</div>`;
  const mark = (ok, t) => `<b class="rb-m ${ok ? 'ok' : 'no'}">${ok ? '✓' : '✕'} ${t}</b>`;
  const pts = (n, t = '') => `<b class="rb-p ${n < 0 ? 'neg' : 'pos'}">${n < 0 ? `−${-n}` : `+${n}`}${t}</b>`;
  const sec = (h, ...x) => `<section class="rb-s"><h3>${h}</h3>${x.join('')}</section>`;
  const p = (t) => `<p>${t}</p>`;
  const more = (t) => `<details class="rb-d"><summary>รายละเอียด</summary><p>${t}</p></details>`;
  const PAGES = {
    start: () => sec('เป้าหมาย', row(g('ลงเป็นชุด', pic('H5 H6 H7 H8')), g('ลงเป็นชุด', pic('S9 D9 C9')), g('ใบปิด', pic('SK', { hot: 'SK' }))), p('ลงไพ่ให้หมดมือจนเหลือ 1 ใบ แล้วกดน็อค'))
      + sec('ตาหนึ่งทำอะไร', `<ol class="rb-st"><li>${back}<span>จั่ว 1 ใบ หรือเกิดจากกองทิ้ง</span></li><li>${pic('H5 H6 H7')}<span>ลงชุด หรือฝากเพิ่มได้</span></li><li>${pic('S3')}<span>ทิ้ง 1 ใบ</span></li></ol>`)
      + sec('ลงผิดย้อนได้', p('ชุดที่ลงและใบที่ฝากในตานี้เห็นคนเดียว กดย้อนแล้วจัดใหม่ได้ เพื่อนเห็นทีเดียวตอนทิ้ง น็อค หรือหมดเวลา ส่วนใบที่จั่วแล้วย้อนไม่ได้'))
      + sec('ชุดไพ่มี 2 แบบ', `<ul class="rb-l">${SETS.map((x) => `<li>${pic(x.cards)}<span>${mark(x.ok, x.kind)}${x.text}</span></li>`).join('')}</ul>`)
      + sec('ใครเริ่มก่อน', p('รอบแรกของแมตช์สุ่มคนเริ่ม รอบต่อไปคนที่น็อครอบก่อนเริ่ม ถ้ากองจั่วหมดไม่มีใครน็อค คนที่จั่วใบสุดท้ายเริ่ม'))
      + sec('หมดเวลา', p('ระบบจั่วให้แล้วทิ้ง 1 ใบ เลือกใบที่ไม่เสียแต้มและไม่แตกชุดก่อน หมดเวลา 2 ตาติดกัน ตาต่อไปเหลือ 10 วินาทีจนกว่าจะกลับมาเล่นเอง')),
    meld: () => sec('เกิด', row(g('กองทิ้ง', pic('H5 C9 S8', { hot: 'H5' })), plus, g('ในมือ', pic('H6 H7'))), row(to, g('ลงเป็นชุดทันที', pic('H5 H6 H7', { hot: 'H5' })), g('ติดมาเข้ามือ', pic('C9 S8'))), p('เอาใบจากกองทิ้งมาลงกับไพ่ในมือทันที ใบที่ทับอยู่ด้านบนติดมาเข้ามือทั้งหมด'))
      + sec('ต้องมีไพ่ในมือร่วมด้วย', row(g('A ทิ้งเต็ม กองมี', pic('H5 H6 H7', { hot: 'H7' }))), `<ul class="rb-l">${FULL_CASES.map((x) => `<li>${pic(x.meld, { hot: x.meld.split(' ').filter((id) => x.hand.split(' ').includes(id)).join(' ') })}<span>${mark(x.ok, x.ok ? 'ได้' : 'ไม่ได้')}${x.text}</span></li>`).join('')}</ul>`, p('ชุดที่เกิดจากกองต้องใช้ไพ่ในมืออย่างน้อย 1 ใบ (ใบกรอบเน้น)'))
      + sec('เกิดครั้งแรก', p('ต้องใช้ใบจากกองทิ้ง เว้นแต่ลงหมดมือได้ในตานั้น'))
      + sec('ฝาก', row(g('ในมือ', pic('H8', { hot: 'H8' })), to, g('ชุดบนโต๊ะ', pic('H5 H6 H7 H8', { hot: 'H8' }))), p('เกิดแล้วจึงฝากได้ ต่อชุดของตัวเองหรือของเพื่อนก็ได้'))
      + sec('ฝากจากกองเลยไม่ได้', row(g('กองทิ้ง', pic('S4 H8', { hot: 'H8' })), to, g('ชุดบนโต๊ะ', pic('H5 H6 H7')), mark(false, 'ไม่ได้')), p('ต้องเกิดจากกองก่อน แล้วค่อยฝากใบที่ติดมา')),
    score: () => sec('ไพ่แต่ละใบกี่แต้ม', `<ul class="rb-v"><li>${pic('D2 S9')}<b>5</b><span>2 ถึง 9</span></li><li>${pic('H10 SJ DQ CK')}<b>10</b><span>10 J Q K</span></li><li>${pic('DA')}<b>15</b><span>A</span></li><li>${pic('C2 SQ')}<b>50</b><span>สเปโต</span></li><li>${pic('D7', { head: 'D7' })}<b>50</b><span>ไพ่หัว เมื่อเกิดแล้ว</span></li></ul>`)
      + sec('ได้แต้มทันที', `<ul class="rb-l"><li>${pic('D7', { head: 'D7' })}<span>${pts(3)}เกิดหัว คือใบที่มีมงกุฎ</span></li><li>${pic('SQ')}<span>${pts(3)}เกิดสเปโต 2♣ หรือ Q♠</span></li><li>${pic('C2 SQ')}<span>${pts(6)}โชว์สเปโต มีครบ 2 ใบตั้งแต่แจก กดได้ก่อนเล่นตาแรก</span></li><li>${pic('SQ', { hot: 'SQ' })}<span>${pts(3)}ใบปิดพิเศษ ปิดด้วยสเปโต หรือใบที่ฝากได้</span></li></ul>`)
      + sec('เสียแต้มทันที', `<ul class="rb-l"><li>${pic('H8', { hot: 'H8' })}<span>${pts(-3)}<b>ทิ้งดัมมี่</b> ทิ้งใบที่ฝากได้ เช่นบนโต๊ะมี 5♥ 6♥ 7♥</span></li><li>${pic('D9 S4 H9 C9', { hot: 'C9' })}<span>${pts(-3)}<b>ทิ้งเต็ม</b> ทิ้งแล้วเข้าชุดกับไพ่ในกอง ไม่ต้องอยู่ติดกัน</span></li><li>${pic('C2')}<span>${pts(-3)}<b>อมสเปโต</b> ถือค้างจนจบรอบ</span></li></ul>`)
      + sec('คนแพ้เสียเท่าไร', '<p class="rb-eq"><span>เกิด <b>45</b></span><i>−</i><span>ค้าง <b>10</b></span><i>=</i><span>สุทธิ <b>35</b></span></p>', `<ol class="rb-t"><li><span>สุทธิมากสุด</span><b>เสียน้อย −1</b></li><li><span>ถัดไป</span><b>เสียกลาง −2</b></li><li><span>น้อยสุด</span><b>เสียมาก −3</b></li><li><span>มืด ไม่เคยเกิดเลยในรอบ</span><b>เสียมาก −3</b></li></ol>`, more('มืดหลายคนก็เสีย 3 ทุกคนโดยไม่ดูแต้ม ถ้าคนชนะน็อคมืดหรือน็อคสี ยอดนี้คูณตาม ส่วนรอบที่มีคนโง่ ดูหน้า โง่'))
      + sec('แต้มเท่ากัน จับไพ่ตัดสิน', row(back, back, g('A เลือก', pic('SK', { hot: 'SK' })), back, g('B เลือก', pic('D9'))), p('คนที่สุทธิเท่ากันแตะไพ่คว่ำคนละใบ เปิดพร้อมกัน ใบใหญ่กว่าเสียน้อยกว่า ถ้าแย่งกันชนะตอนกองหมด ใบใหญ่สุดชนะ เลขไม่ซ้ำกันและ A ใหญ่สุด'), more('มีเวลาเลือก 30 วินาที ไม่ทันระบบเลือกให้ คนมืดไม่ต้องจับเพราะเสียมากอยู่แล้ว')),
    fool: () => `<div class="rb-set">${row(g('กองทิ้งมีอยู่ก่อน', pic('H5')), g('A เพิ่งทิ้ง', pic('H8', { hot: 'H8' })))}<p>แล้ว B เล่นต่อ แบบไหน A โง่ แบบไหนไม่โง่</p></div>`
      + FOOL_CASES.map((x) => { const bad = x.shut === null; const laid = x.meld.split(' ').includes('H8') ? 'H8' : '';
        return `<section class="rb-s rb-c ${x.fool ? 'fool' : ''}"><h3>${bad ? mark(false, 'ลงไม่ได้') : x.fool ? '<b class="rb-m no">A โง่</b>' : '<b class="rb-m ok">ไม่โง่</b>'}</h3>${row(g('B ลง', pic(x.meld, { hot: laid })), x.lay ? g('แล้วฝาก', pic(x.lay, { hot: x.lay })) : '', bad ? '' : g('ใบปิด', pic(x.shut, { hot: x.shut === 'H8' ? 'H8' : '' })))}${p(x.text)}</section>`; }).join('')
      + sec('คนโง่จ่ายเท่าไร', p(`เลือกได้ 2 แบบตอนเปิดห้อง${ngoh ? ` วงนี้ใช้แบบ <b>${ngoh === 'each' ? 'จ่ายคนละแต้ม' : 'จ่ายแทนทั้งวง'}</b>` : ''} ทั้งสองแบบวนทิศกลับเหมือนกัน`))
      + sec('แบบ จ่ายแทนทั้งวง', '<ol class="rb-t"><li><span>ไม่มีคนมืดอื่น</span><b>−6</b></li><li><span>มีคนมืดอื่น 1 คน</span><b>−7</b></li><li><span>มีคนมืดอื่น 2 คน</span><b>−9</b></li></ol>', p('คนโง่จ่ายแทนคนแพ้ทั้งหมด คนอื่นไม่ต้องจ่าย'), more('คนโง่และคนมืดคิดเสียมาก 3 แล้วคูณตามแบบน็อค น็อคมืดหรือน็อคสี ×2 มืดสี ×4 ถ้าน็อคมืดตั้งแต่รอบแรกเป็นโง่มืดจนชนมืด คูณ 4'))
      + sec('แบบ จ่ายคนละแต้ม', '<ol class="rb-t"><li><span>จ่ายให้คนอื่นอีก 3 คน คนละ 1</span><b>−3</b></li><li><span>แล้วเสียตามแต้มสุทธิอีก</span><b>−1 ถึง −3</b></li></ol>', p('ทุกคนที่แพ้เสียน้อย กลาง มาก ตามปกติ คนโง่จ่ายเพิ่ม'), more('น็อคมืดหรือน็อคสีคูณเฉพาะเสียน้อย กลาง มาก ส่วนค่าโง่คนละ 1 ไม่คูณ')),
    pee: () => sec('โดนปี้', row(g('กองทิ้งมี', pic('H2')), g('คุณทิ้ง', pic('S2', { hot: 'S2' })), plus, g('ในมือเพื่อน', pic('C2'))), row(to, g('เพื่อนเกิดด้วยไพ่ในมือใบเดียว', pic(PEE.meld, { hot: PEE.thrown }))), p('ทิ้งแล้วคนอื่นใช้ไพ่ในมือแค่ใบเดียวเก็บไปเกิดได้ และชุดนั้นมีไพ่หัวหรือสเปโต'))
      + sec('คนทิ้งเสียเท่าไร', `<ul class="rb-l"><li>${pic('C2')}<span>${pts(-3)}ชุดนั้นมีสเปโต หรือมีไพ่หัว</span></li><li>${pic('C2 H2', { head: 'H2' })}<span>${pts(-6)}มีทั้งสเปโตและไพ่หัว</span></li></ul>`, p('คิดเมื่อเขาเก็บไปเกิดก่อนวนครบรอบ'), more('สเปโตจะอยู่ในกอง เป็นใบที่ทิ้ง หรืออยู่ในมือคนเก็บก็นับ')),
    knock: () => sec('น็อค', row(g('ลงครบแล้ว เหลือใบเดียว', pic('SK', { hot: 'SK' })), mark(true, 'น็อค ×1')), p('ใบสุดท้ายที่เหลือเรียกว่าใบปิด'))
      + sec('น็อคมืด', row(g('ลงหมดในตาเดียว', `${pic('S8 H8 D8 C8')}${pic('H4 H5 H6')}`), g('ใบปิด', pic('SK')), '<b class="rb-x">×2</b>'), p('น็อคโดยไม่เคยเกิดมาก่อนเลยในรอบนั้น'))
      + sec('น็อคสี', row(g('ที่ลงเป็นดอกเดียวกันหมด', `${pic('H3 H4 H5 H6')}${pic('H8 H9 H10')}`), g('ใบปิด', pic('SK')), '<b class="rb-x">×2</b>'), p('ไพ่ที่ลงทุกใบเป็นดอกเดียวกัน ใบปิดเป็นดอกอื่นได้'))
      + sec('น็อคมืดสี', row('<b class="rb-x">มืด ×2</b>', plus, '<b class="rb-x">สี ×2</b>', to, '<b class="rb-x big">×4</b>'), p('ทำได้ทั้งสองอย่างในตาเดียว')),
  };
  const now = PAGES[tab] ? tab : 'start';
  return `<div class="rb"><nav class="rb-n" aria-label="หมวดกติกา">${TABS.map(([k, t]) => `<button type="button" data-do="rtab" data-rt="${k}" aria-pressed="${k === now}">${t}</button>`).join('')}</nav>${PAGES[now]()}</div>`;
}
export const TABS = [['start', 'เริ่มเล่น'], ['meld', 'เกิด ฝาก'], ['score', 'แต้ม'], ['fool', 'โง่'], ['pee', 'ปี้'], ['knock', 'น็อค']];
