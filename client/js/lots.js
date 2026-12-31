// แต้มเท่ากัน: ข้อความและสถานะของหน้าจับไพ่ (ตรรกะล้วน ไม่แตะ DOM · ui.js เป็นคนวาด)
// lots = view.round.lots จากเซิร์ฟเวอร์ · หน้าไพ่และผลมาถึงเมื่อทุกคนเลือกครบแล้วเท่านั้น
import { flat } from './summary.js';

const LOSS = ['เสียน้อย', 'เสียกลาง', 'เสียมาก'];
const and = (names) => names.join('กับ');
const who = (g, nameOf) => (g.ids.length > 3 ? 'ทั้ง 4 คน' : and(g.ids.map(nameOf)));
// ใครยังไม่เลือก
export const lotWait = (lots) => (lots && !lots.done ? lots.groups.flatMap((g) => g.ids.filter((id) => !(id in g.picks))) : []);
// เราต้องเลือกอยู่ไหม
export const mustPick = (lots, you) => lotWait(lots).includes(you);
export const tieWho = (lots, nameOf) => lots.groups.map((g) => who(g, nameOf)).join(' และ ');
export const tieHead = (g, nameOf) => `${who(g, nameOf)} แต้มเท่ากันที่ ${flat(g.net)}`;
export const tieRule = (g) => (g.win ? 'ใบใหญ่สุดชนะรอบนี้' : g.ids.length > 2 ? 'ใบใหญ่เสียน้อย ใบเล็กเสียมาก' : 'ใบใหญ่กว่าเสียน้อยกว่า');
export const lotTag = (res) => (res.tier == null ? 'ชนะ' : LOSS[res.tier]);
// กลุ่มของเราขึ้นก่อน จะได้ไม่ต้องเลื่อนหา
export const lotOrder = (lots, you) => lots.groups.slice().sort((a, b) => b.ids.includes(you) - a.ids.includes(you));
export const bestOf = (g) => g.ids.reduce((a, id) => { const v = (q) => g.results[q].amount; return v(id) > v(a) ? id : a; });
