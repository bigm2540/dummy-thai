// index.js — จุดเริ่มเซิร์ฟเวอร์
import { createApp } from './app.js';

const { server } = createApp();

// 0.0.0.0 = รับ connection จากทุก interface (จำเป็นบน Koyeb/host ทั่วไป)
const PORT = process.env.PORT || 3000;
const HOST = process.env.HOST || '0.0.0.0';
server.listen(PORT, HOST, () => {
  console.log(`🎴 ดัมมี่ไทย พร้อมเล่น: http://localhost:${PORT}`);
});
