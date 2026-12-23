// socket.js — ต่อ Socket.IO จริง: emit() -> Promise<{ok,error,...}> + on() + จำ session ไว้กลับเข้าห้อง
export const SESSION_KEY = 'dummy.session'; // { code, token }
export const OFFLINE_ERROR = 'เน็ตหลุด กำลังต่อใหม่';
const ACK_TIMEOUT = 8000;

export function createNet(socket, storage) {
  let mine = null; // ของแท็บนี้: แท็บอื่นเขียนทับ storage หรือ storage ใช้ไม่ได้ ก็ยังกลับห้องเดิมถูก
  const session = {
    load() {
      if (mine) return mine;
      try {
        const s = JSON.parse(storage.getItem(SESSION_KEY));
        return s?.code && s?.token ? s : null;
      } catch { return null; }
    },
    save(code, token) {
      mine = { code, token };
      try { storage.setItem(SESSION_KEY, JSON.stringify({ code, token })); } catch { /* โหมดส่วนตัว: เล่นได้ แค่กลับเข้าห้องเองไม่ได้ */ }
    },
    clear() {
      mine = null;
      try { storage.removeItem(SESSION_KEY); } catch { /* ไม่เป็นไร */ }
    },
  };

  // ไม่ฝากคำสั่งค้างคิวตอนเน็ตหลุด (ไม่งั้นจะไปเล่นเองตอนต่อติดด้วยข้อมูลเก่า)
  function emit(event, payload = {}) {
    if (!socket.connected) return Promise.resolve({ ok: false, error: OFFLINE_ERROR, offline: true });
    return new Promise((resolve) => {
      socket.timeout(ACK_TIMEOUT).emit(event, payload, (err, res) => {
        resolve(err || !res ? { ok: false, error: 'เซิร์ฟเวอร์ไม่ตอบ ลองใหม่อีกที', offline: true } : res);
      });
    });
  }

  return { emit, session, on: (event, fn) => socket.on(event, fn) };
}
