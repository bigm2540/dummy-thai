// อิโมจิและคำพูดด่วน: รายการเดียวใช้ทั้งเซิร์ฟเวอร์และหน้าเว็บ ส่งกันเป็นรหัสเท่านั้น จึงพิมพ์ข้อความเองไม่ได้
export const EMOTE_GAP_MS = 2500; // คนเดียวกันส่งถี่สุดได้ทุกกี่มิลลิวินาที

export const EMOJIS = [['lol', '😂'], ['cry', '😭'], ['mad', '😡'], ['cool', '😎'], ['clap', '👏'], ['pray', '🙏'], ['fire', '🔥'], ['hmm', '🤔']];
export const PHRASES = [['hurry', 'เร็วหน่อย'], ['wait', 'รอแป๊บ'], ['calm', 'ใจเย็นๆ'], ['nice', 'สวยมาก'],
  ['lucky', 'ดวงดีจัง'], ['thanks', 'ขอบใจที่ทิ้งมา'], ['fool', 'โง่ซะแล้ว'], ['watch', 'เดี๋ยวเจอกัน']];

const ALL = new Map([...EMOJIS, ...PHRASES]);
export const emoteText = (id) => ALL.get(id) ?? null;
