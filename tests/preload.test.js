import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { ART, preloadArt } from '../client/js/preload.js';

const file = (p) => new URL(`../client/${p}`, import.meta.url);

test('ภาพตัวละครทุกใบที่ game.css ใช้ ถูกโหลดไว้ล่วงหน้าและมีไฟล์จริง', () => {
  const used = [...readFileSync(file('game.css'), 'utf8').matchAll(/url\((img\/(?:cat|ava)-[\w-]+\.webp)\)/g)].map((m) => m[1]);
  assert.deepEqual([...new Set(used)].sort(), [...ART].sort());
  for (const src of ART) assert.ok(existsSync(file(src)), src);
});

test('โหลดล่วงหน้าครั้งเดียว เรียกซ้ำไม่โหลดใหม่ และไม่พังเมื่อไม่มี Image', () => {
  assert.deepEqual(preloadArt(undefined), []);
  let made = 0;
  class Fake { constructor() { made += 1; } }
  assert.deepEqual(preloadArt(Fake).map((i) => i.src), ART);
  preloadArt(Fake);
  assert.equal(made, ART.length);
});

test('หน้าเว็บโหลดตัวโหลดภาพล่วงหน้า', () => {
  assert.match(readFileSync(file('index.html'), 'utf8'), /src="js\/preload\.js"/);
});
