// ปักเกมไว้หน้าจอมือถือ: เครื่องไหนกดติดตั้งได้เลย เครื่องไหนต้องบอกวิธี
const IN_APP = /\bLine\/|FBAN|FBAV|Instagram|Messenger/i; // เบราว์เซอร์ในแอปแชทปักไอคอนไม่ได้

// → 'done' เปิดจากไอคอนอยู่แล้ว · 'inapp' · 'prompt' กดติดตั้งได้เลย · 'ios' · 'menu' (แอนดรอยด์ผ่านเมนู) · 'none' คอมที่ติดตั้งไม่ได้
export function installWay({ ua = '', standalone = false, prompt = false, touches = 0 }) {
  if (standalone) return 'done';
  if (IN_APP.test(ua)) return 'inapp';
  if (prompt) return 'prompt';
  if (/iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && touches > 1)) return 'ios'; // iPad รุ่นใหม่บอกว่าตัวเองเป็น Mac
  return /Android/.test(ua) ? 'menu' : 'none';
}

const steps = (list) => `<ol class="steps">${list.map((s) => `<li>${s}</li>`).join('')}</ol>`;
export const INSTALL_HELP = {
  ios: `${steps(['กดปุ่มแชร์ของเบราว์เซอร์ (สี่เหลี่ยมมีลูกศรชี้ขึ้น) ถ้าไม่เห็นให้กด ⋯ ก่อน', 'เลื่อนลงแล้วเลือก <b>เพิ่มไปยังหน้าจอโฮม</b>', 'กด <b>เพิ่ม</b> จะได้ไอคอนแมวดัมมี่บนหน้าจอ'])}
    <p class="note">เปิดจากไอคอนแล้วจะเต็มจอ ลิงก์ชวนของเพื่อนยังเปิดในเบราว์เซอร์ ถ้าจะเข้าจากไอคอนให้พิมพ์รหัสห้อง</p>`,
  menu: steps(['กดเมนู <b>⋮</b> ของเบราว์เซอร์', 'เลือก <b>ติดตั้งแอป</b> หรือ <b>เพิ่มลงในหน้าจอหลัก</b>', 'กดยืนยัน จะได้ไอคอนแมวดัมมี่บนหน้าจอ']),
  inapp: `${steps(['กดเมนู <b>⋯</b> ของหน้านี้', 'เลือก <b>เปิดในเบราว์เซอร์</b> (Safari หรือ Chrome)', 'แล้วกดปุ่มปักไว้หน้าจออีกครั้ง'])}<p class="note">ตอนนี้เปิดอยู่ในแอปแชท ซึ่งปักไอคอนไม่ได้</p>`,
};

export function createInstaller(win, onChange = () => {}) {
  let ask = null; let installed = false;
  win.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); ask = e; onChange(); });
  win.addEventListener('appinstalled', () => { ask = null; installed = true; onChange(); });
  const way = () => installWay({
    ua: win.navigator.userAgent, touches: win.navigator.maxTouchPoints, prompt: !!ask,
    standalone: installed || win.navigator.standalone === true || win.matchMedia('(display-mode: standalone), (display-mode: fullscreen)').matches,
  });
  return {
    way,
    async prompt() { const e = ask; if (!e) return; ask = null; await e.prompt(); onChange(); }, // เบราว์เซอร์ให้ใช้คำขอได้ครั้งเดียว
  };
}
