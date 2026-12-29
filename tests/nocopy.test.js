// กดค้างบนหน้าเกมต้องไม่ขึ้นเมนูคัดลอก แต่ช่องพิมพ์ต้องยังใช้ได้
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (p) => readFileSync(new URL(`../client/${p}`, import.meta.url), 'utf8');

test('ทั้งหน้าเลือกข้อความและกดค้างไม่ได้ ยกเว้นช่องพิมพ์', () => {
  const css = read('style.css');
  assert.match(css, /\nbody\{-webkit-user-select:none;user-select:none;-webkit-touch-callout:none\}/);
  assert.match(css, /\ninput,textarea\{-webkit-user-select:text;user-select:text;/);
});

test('เมนูกดค้าง/คลิกขวาถูกกัน ยกเว้นในช่องพิมพ์', () => {
  assert.match(read('js/ui.js'), /addEventListener\('contextmenu'.*closest\('input,textarea'\).*preventDefault/);
});
