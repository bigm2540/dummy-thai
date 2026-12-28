// app.js — ประกอบ Express + Socket.IO (แยกจาก index.js เพื่อเทสได้โดยไม่ผูกพอร์ตจริง)
import express from 'express';
import { createServer } from 'node:http';
import { Server } from 'socket.io';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { createGameServer } from './socket/handlers.js';

const here = path.dirname(fileURLToPath(import.meta.url));

// กติกาที่หน้าเว็บใช้ร่วมกับเซิร์ฟเวอร์ — เปิดเฉพาะไฟล์ในรายการนี้ ห้ามเปิดทั้งโฟลเดอร์ server/
export const SHARED_FILES = ['meld.js', 'constants.js', 'timeout.js', 'emotes.js'];

export function createApp() {
  const app = express();
  app.use(express.static(path.join(here, '..', 'client')));
  for (const file of SHARED_FILES) {
    app.get(`/server/game/${file}`, (_req, res) => res.sendFile(path.join(here, 'game', file)));
  }
  app.get('/health', (_req, res) => res.json({ ok: true }));

  const server = createServer(app);
  const io = new Server(server);
  const game = createGameServer(io);
  return { app, server, io, game };
}
