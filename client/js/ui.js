// หน้าจอทั้งหมด: รับ view จาก Net แล้ววาด ไม่ตัดสินกติกาเอง
import { pickOptions, bestGroups, checkMeld, layoffTargets, discardRisk, timeoutMove, meldCards, isSpeto, isValidSet, settle, canLayOff, RANK_ORDER } from './rules.js';
import { createNet } from './socket.js';
import { esc } from './esc.js';
import { goneState, hostNotice } from './peers.js';
import { createSound } from './sound.js';
import { cues, isTurn, newEvents, justLaid, foldOwn } from './cues.js';
import { createTapGuard, createStepGuard } from './taps.js';
import { knockName, sign, flat, isFool, tierOf, isShut, heroText, whyRank, recapItems } from './summary.js';
import { createBubbles, emoteButtons, preloadStickers, EMOTE_GAP_MS } from './chatter.js';
import { createInstaller, INSTALL_HELP } from './install.js';
import { momentOf, lotsMoment, createMoment, preloadMoments, artOf } from './moment.js';
import { rulebook } from './rulebook.js';
import { lotWait, mustPick, tieHead, tieRule, lotTag, lotOrder, bestOf } from './lots.js';

let store = null; try { store = window.localStorage; } catch { /* ปิดคุกกี้: เล่นได้ แค่ไม่จำค่า */ }
const Net = createNet(window.io(), store);
const DEFAULT_PREFS = { assist: true, four: false, sound: true, emotes: true }; // ค่าเริ่มต้นตัวช่วยเล่น เปลี่ยนที่นี่ที่เดียว
const $ = (s, r = document) => r.querySelector(s); const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const app = $('#app'); const sheet = $('#sheet');
const baht = (n) => `${sign(n)}฿`;
const tone = (n) => (n > 0 ? 'pos' : n < 0 ? 'neg' : '');
const ico = (id, c = '') => `<svg class="ico ${c}" aria-hidden="true"><use href="#${id}"/></svg>`;
const SUIT = { S: 'โพดำ', H: 'โพแดง', D: 'ข้าวหลามตัด', C: 'ดอกจิก' }; const GLYPH = { S: '♠', H: '♥', D: '♦', C: '♣' };
const calm = matchMedia('(prefers-reduced-motion: reduce)');

let view = null; let sel = new Set(); let order = []; let sort = 'set'; let busy = false; let screen = '';
// จบรอบแล้วเดินทีละจังหวะเมื่อผู้เล่นกด: moment (จังหวะน็อคค้างไว้) / look (ดูโต๊ะ) → lots (จับไพ่ ถ้าแต้มเท่ากัน) → done (สรุป)
let stage = null; let lotEnd = 0; const prefs = { ...DEFAULT_PREFS };
let offline = false; let entering = false; // เน็ตเราหลุด / กำลังเข้าห้อง
let asked = new Set(); let goneTitle = ''; // เพื่อนหลุดเกินเวลาที่ขึ้นแผ่นไปแล้ว
try { Object.assign(prefs, JSON.parse(localStorage.getItem('dummy-prefs') || '{}')); } catch { /* เก็บค่าไม่ได้ก็ใช้ค่าเริ่มต้น */ }
document.body.classList.toggle('four', prefs.four);
let form = { tab: 'new', name: '', rate: 5, turn: 60, code: '', bots: ['easy', 'mid', 'hard'], botTurn: 0, ngoh: 'all' };
const NGOH = { all: ['จ่ายแทนทั้งวง', 'คนโง่จ่ายแทนคนแพ้ทุกคน 6 ถึง 9 แต้ม'], each: ['จ่ายคนละแต้ม', 'เสียน้อย กลาง มาก ตามปกติ คนโง่จ่ายเพิ่มคนละ 1'] };
const TURNS = [[0, 'ไม่จับ'], [30, '30 วิ'], [45, '45 วิ'], [60, '60 วิ'], [90, '90 วิ']];
const sfx = createSound(() => prefs.sound);

// ---------- ไพ่ ----------
function card(c, { tag = 'span', cls = '', attr = '', by = '', head = view?.round?.headId === c.id } = {}) {
  const sp = isSpeto(c);
  const label = `${c.rank} ${SUIT[c.suit]}${sp ? ' สเปโต' : ''}${head ? ' ไพ่หัว' : ''}`;
  return `<${tag} class="card ${c.suit}${sp ? ' speto' : ''}${head ? ' head' : ''} ${cls}" data-id="${c.id}" ${tag === 'button' ? 'type="button"' : 'role="img"'} aria-label="${label}" ${attr}>`
    + `<span class="ix"><b${c.rank === '10' ? ' class="ten"' : ''}>${c.rank}</b>${ico(c.suit)}${head ? ico('crown', 'mk') : sp ? ico('star', 'mk') : ''}</span>${ico(c.suit, 'pip')}${by ? `<i class="by ${by}"></i>` : ''}</${tag}>`;
}
const mini = (cards, hot) => `<span class="minis">${cards.map((c) => card(c, { cls: c.id === hot ? 'hot' : '' })).join('')}</span>`;
const byRank = (a, b) => RANK_ORDER[a.rank] - RANK_ORDER[b.rank];
const tidy = (cards) => (isValidSet(cards) ? cards : cards.slice().sort(byRank));

// ---------- ผู้เล่น ----------
// คนที่ออกห้องไปหลังจบแมตช์ยังอยู่ในสรุปยอด
const P = (id) => view.players.find((p) => p.id === id) ?? view.finalSummary?.filter((x) => x.playerId === id).map((x) => ({ ...x, id }))[0];
const nameOf = (id) => (id === view.you ? 'คุณ' : esc(P(id)?.name ?? 'ผู้เล่น'));
// สีประจำที่นั่ง: เรา=0, คนถัดไปตามเลขที่นั่ง=1..3
const tint = (id) => { const ids = (view.finalSummary?.map((x) => x.playerId) ?? view.players.map((p) => p.id)); return `p${(ids.indexOf(id) - ids.indexOf(view.you) + 4) % 4}`; };
// รูปตัวละครผูกกับสีที่นั่ง (style: .ava.p0-3) เราเป็นแมวส้มเสมอ เพื่อนเป็นหมูป่า กบ นกกระเต็น
const ava = (id) => `<span class="ava ${tint(id)}${P(id)?.bot ? ' bot' : ''}"></span>`;
// ---------- บอท ----------
const LV = { easy: ['มือใหม่', 1], mid: ['พอตัว', 2], hard: ['เซียน', 3] };
const LV_NOTE = '<p class="note lvn"><b>มือใหม่</b> ลืมฝาก ทิ้งพลาดบ่อย <b>พอตัว</b> เล่นเป็น มีหลุดบ้าง <b>เซียน</b> นับไพ่ ระวังทุกใบที่ทิ้ง</p>';
const pips = (lv) => `<span class="pips" role="img" aria-label="บอทระดับ${LV[lv][0]}">${[1, 2, 3].map((k) => `<i${k <= LV[lv][1] ? ' class="f"' : ''}></i>`).join('')}</span>`;
// ปุ่มเลือกระดับของบอท 1 ตัว · who = id บอทในห้อง หรือลำดับในหน้าแรก
const nameNw = (id) => `<wbr><span class="nw">${nameOf(id)}</span>`; // ในประโยค: ชื่อไม่โดนตัดกลางคำ
const lvPick = (who, name, now, act = 'lvl') => `<span class="seg" role="group" aria-label="ระดับของ${esc(name)}">${Object.entries(LV).map(([k, [t]]) => `<button type="button" data-do="${act}" data-who="${who}" data-lv="${k}" data-k="lv${who}${k}" aria-pressed="${k === now}">${t}</button>`).join('')}</span>`;
const money = () => !view.pointsOnly; // วงที่มีบอทนับแต้มอย่างเดียว
const NO_MONEY = 'มีบอทในวง นับแต้มอย่างเดียว ไม่คิดเงิน';
const liveTotal = (id) => {
  const base = P(id).totalScore; const r = view.round;
  return view.status === 'PLAYING' && r && !view.awaitingNextRound ? base + (r.scores[id] || 0) : base;
};

// ---------- เหตุการณ์ที่ได้/เสียแต้ม ----------
const EV = { HEAD_MELD: 'เกิดหัว', SPETO_MELD: 'เกิดสเปโต', SPETO_LAYOFF_SELF: 'ฝากสเปโตชุดตัวเอง', SPETO_LAYOFF_OTHER: 'ฝากสเปโตชุดเพื่อน', TING_DUMMY: 'ทิ้งดัมมี่', TING_FULL: 'ทิ้งเต็ม', PEE: 'โดนปี้', CLOSE_CARD: 'ใบปิดพิเศษ', AM_SPETO: 'อมสเปโต', SHOW_SPETO: 'โชว์สเปโต', STOCK_OUT: 'กองหมด แต้มสูงสุดชนะ', NGOH_EACH: 'โง่ จ่ายคนละแต้ม' };
function evName(e) {
  const kn = knockName(e.note);
  if (e.type === 'KNOCK') return kn;
  if (e.type === 'KNOCK_NGOH') return `${kn} (มีคนโง่)`;
  const m = /\b([SHDC])(10|[2-9JQKA])\b/.exec(e.note || '');
  const pee = e.type === 'PEE' ? /ปี้ (\S+)/.exec(e.note || '')?.[1] ?? '' : ''; // หัว / สเปโต / หัว+สเปโต
  return `${EV[e.type] || 'แต้มพิเศษ'}${pee}${m ? ` ${m[2]}${GLYPH[m[1]]}` : ''}`;
}
const LOSS = ['เสียน้อย', 'เสียกลาง', 'เสียมาก'];
// เรื่องเดียวกันมองจากฝั่ง id: คนแพ้เห็นว่าเสียช่องไหน คนอื่นเห็นว่าใครเป็นคนทำ (คืน HTML ที่กันอักขระแล้ว)
const lossOf = (e, id) => (e.tiers?.[id] != null ? `${LOSS[e.tiers[id]]} ` : '');
function evFor(e, id, amount) {
  const tier = e.tier ?? e.tiers?.[id];
  if (tier != null) return `${LOSS[tier]}${e.mult > 1 ? ` (${esc(evName(e))} คูณ ${e.mult})` : ''}`;
  if (e.type === 'KNOCK_NGOH' && amount < 0) return 'โง่ จ่ายแทนทั้งวง';
  return `${e.by === id ? '' : `${nameOf(e.by)} `}${esc(evName(e))}`;
}
const deltas = (e) => (Array.isArray(e.deltas) ? e.deltas : Object.entries(e.deltas).map(([id, amount]) => ({ id, amount })));

// ---------- ส่งคำสั่ง ----------
async function act(type, payload = {}) {
  if (offline) { toast('เน็ตหลุด กำลังต่อใหม่'); return; }
  if (busy) return; busy = true; const keep = sel; sel = new Set(); closeSheet();
  const res = await Net.emit('game:action', { type, payload }); busy = false;
  if (!res.ok) { sel = keep; sfx('no'); toast(res.error); draw(); }
}
async function send(ev, p) { const r = await Net.emit(ev, p); if (!r.ok) toast(r.error); return r.ok; }
// เปิด/เข้าห้อง แล้วจำ session ไว้กลับเข้าเอง
async function enter(ev, p) {
  if (entering) return; entering = true; const r = await Net.emit(ev, p); entering = false;
  if (r.ok) Net.session.save(r.code, r.token); else toast(r.error);
}
function toast(t) { const el = $('#toast'); el.textContent = t; el.className = 'on';
  // แผ่นที่เปิดอยู่อยู่ชั้นบนสุดของจอ ต้องยกข้อความขึ้นไปเหนือแผ่น ไม่งั้นถูกบัง
  el.removeAttribute('popover'); if (sheet.open && el.showPopover) { el.popover = 'manual'; el.showPopover(); }
  clearTimeout(toast.t); toast.t = setTimeout(() => { el.className = ''; }, 2800); }

// ปุ่มลำโพง: อยู่มุมขวาบนทุกหน้า กดครั้งเดียวเปิด/ปิด
const sndBtn = () => `<button type="button" class="ib snd" data-do="sound" data-k="snd" role="switch" aria-checked="${prefs.sound}" aria-label="เสียงประกอบ">${ico(prefs.sound ? 'snd' : 'mute')}</button>`;
// ---------- แซวกันในวง ----------
const bubbles = createBubbles(); let quietUntil = 0;
const emoBtn = (cls) => `<button type="button" class="${cls}" data-do="emotes" data-k="emo" aria-label="ส่งสติกเกอร์ให้วง"><i aria-hidden="true"><img src="img/chat-open.svg" alt="" width="40" height="40" draggable="false"></i></button>`;
// หน้าสรุปเลื่อนได้: แถวที่หลุดจอหรืออยู่ใต้แถบปุ่ม ไม่ใช้เป็นที่เกาะ
function inSight(el) {
  const r = el?.getBoundingClientRect(); if (!r) return null;
  const foot = $('.rs-foot')?.getBoundingClientRect(); const under = foot && r.left < foot.right && r.right > foot.left && r.bottom > foot.top;
  return r.top < 0 || r.bottom > innerHeight || under ? null : r;
}
function onEmote({ from, id }) {
  if (!view || document.hidden || (from !== view.you && !prefs.emotes)) return;
  const p = P(from); if (!p) return;
  const at = `.table .seat[data-pid="${from}"] .nm, .rs details[data-p="${from}"] .who .nm, .lots [data-pid="${from}"] .nm`;
  bubbles.show(from, id, { name: from === view.you ? 'คุณ' : p.name, color: tint(from), anchor: () => inSight($(at)) });
  sfx('chat');
}
// ---------- ปักไว้หน้าจอมือถือ ----------
const installer = createInstaller(window, () => syncInstall());
function syncInstall() { const b = $('[data-do=install]'); if (b) b.hidden = ['done', 'none'].includes(installer.way()); }

// ---------- ล็อบบี้ ----------
function lobby() {
  screen = 'lobby'; const f = form;
  app.innerHTML = `<main class="lobby mat">${sndBtn()}<header class="hero"><h1 class="logo" data-t="ดัมมี่ไทย">ดัมมี่ไทย</h1><p class="tagline">เปิดวง 4 คน ส่งลิงก์ให้เพื่อน แล้วระบบจดแต้มให้เอง</p>
    <div class="cast" aria-hidden="true"></div></header>
  <form class="paper" id="lobby-form" novalidate>
    <div class="tabs" role="tablist"><button type="button" role="tab" data-tab="new" aria-selected="${f.tab === 'new'}">เปิดห้อง</button><button type="button" role="tab" data-tab="join" aria-selected="${f.tab === 'join'}">เข้าห้อง</button><button type="button" role="tab" data-tab="bot" aria-selected="${f.tab === 'bot'}">เล่นกับบอท</button></div>
    <label class="fld"><span>ชื่อของคุณ</span><input id="name" maxlength="12" autocomplete="nickname" value="${esc(f.name)}" placeholder="${f.tab === 'bot' ? 'ชื่อที่ใช้ในวง' : 'เพื่อนจะเห็นชื่อนี้'}"></label>
    ${f.tab === 'bot' ? botForm() : f.tab === 'new' ? `<fieldset class="fld"><legend>เรทต่อ 1 คะแนน</legend><div class="rates">${[1, 5, 10, 20].map((n) => `<label><input type="radio" name="rate" value="${n}" ${f.rate === n ? 'checked' : ''}><span>${n}฿</span></label>`).join('')}<input class="own-r" id="own-rate" inputmode="numeric" maxlength="4" aria-label="เรทอื่น" placeholder="เรทอื่น" value="${[1, 5, 10, 20].includes(f.rate) ? '' : f.rate}"></div>
      <p class="note" id="rate-note"></p></fieldset>
      <fieldset class="fld"><legend>เวลาต่อตา</legend><div class="rates turns">${TURNS.map(([n, t]) => `<label><input type="radio" name="turn" value="${n}" ${f.turn === n ? 'checked' : ''}><span>${t}</span></label>`).join('')}</div>
      <p class="note" id="turn-note"></p></fieldset>${ngohForm()}<p class="note tipbot">${ico('bot')}<span>เพื่อนไม่ครบก็เติมบอทได้ในห้องรอ</span></p><button class="btn go" type="submit">เปิดห้อง</button>`
    : `<label class="fld"><span>รหัสห้อง 4 ตัว</span><input id="code" class="code-in" maxlength="4" autocapitalize="characters" autocomplete="off" spellcheck="false" value="${esc(f.code)}" placeholder="K7QF"></label><button class="btn go" type="submit">เข้าห้อง</button>`}
    <button type="button" class="link" data-do="rules">อ่านกติกาก่อนเล่น</button>
    <button type="button" class="link pin" data-do="install" hidden>📲 ปักไว้หน้าจอมือถือเหมือนแอป</button>
  </form></main>`;
  rateNote(); turnNote(); ngohNote(); syncInstall();
}
const ngohForm = () => `<fieldset class="fld"><legend>ถ้ามีคนโง่</legend><div class="rates duo">${Object.entries(NGOH).map(([k, [t]]) => `<label><input type="radio" name="ngoh" value="${k}" ${form.ngoh === k ? 'checked' : ''}><span>${t}</span></label>`).join('')}</div><p class="note" id="ngoh-note"></p></fieldset>`;
function ngohNote() { const n = $('#ngoh-note'); if (n) [, n.textContent] = NGOH[form.ngoh]; }
const BOT_TRIO = ['ป้าแต๋ว', 'ลุงชัย', 'เจ๊เกียว'];
function botForm() {
  return `<fieldset class="fld bots"><legend>เพื่อนร่วมวง 3 ตัว เลือกระดับแยกกันได้</legend><ul>${BOT_TRIO.map((n, i) => `<li><span class="ava bot p${i + 1}"></span><span class="nm">${n}</span>${lvPick(i, n, form.bots[i], 'flvl')}</li>`).join('')}</ul>${LV_NOTE}</fieldset>
    <fieldset class="fld"><legend>เวลาต่อตาของคุณ</legend><div class="rates turns">${TURNS.map(([n, t]) => `<label><input type="radio" name="turn" value="${n}" ${form.botTurn === n ? 'checked' : ''}><span>${t}</span></label>`).join('')}</div></fieldset>${ngohForm()}
    <button class="btn go" type="submit">แจกไพ่เลย</button>`;
}
function turnNote() { const n = $('#turn-note'); if (n) n.textContent = form.turn ? 'หมดเวลาแล้วระบบจั่วและทิ้งให้ 1 ใบ' : 'เล่นสบายๆ รอกันได้ไม่จำกัด'; }
function rateNote() { const n = $('#rate-note'); if (n) n.innerHTML = `น็อคปกติ ชนะได้ <b>+${6 * form.rate}฿</b> เสียมากสุด <b>−${3 * form.rate}฿</b>`; }
app.addEventListener('input', (e) => {
  if (e.target.id === 'name') form.name = e.target.value;
  if (e.target.id === 'code') { form.code = e.target.value = e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ''); }
  if (e.target.name === 'rate') { form.rate = +e.target.value; $('#own-rate').value = ''; rateNote(); }
  if (e.target.name === 'turn') { form[form.tab === 'bot' ? 'botTurn' : 'turn'] = +e.target.value; turnNote(); }
  if (e.target.name === 'ngoh') { form.ngoh = e.target.value; ngohNote(); }
  if (e.target.id === 'own-rate') { e.target.value = e.target.value.replace(/\D/g, ''); form.rate = +e.target.value || 5; $$('[name=rate]').forEach((q) => { q.checked = +q.value === form.rate; }); rateNote(); }
});
app.addEventListener('submit', (e) => {
  e.preventDefault(); const name = form.name.trim();
  if (!name) { toast(form.tab === 'bot' ? 'ใส่ชื่อก่อนนะ' : 'ใส่ชื่อก่อนนะ เพื่อนจะได้รู้ว่าใคร'); $('#name').focus(); return; }
  if (form.tab === 'join' && form.code.length !== 4) { toast('รหัสห้องต้องครบ 4 ตัว'); $('#code').focus(); return; }
  reset(); if (form.tab === 'bot') { enter('room:create', { name, turnSeconds: form.botTurn, bots: form.bots, ngohRule: form.ngoh }); return; }
  form.tab === 'new' ? enter('room:create', { name, moneyRate: form.rate, turnSeconds: form.turn, ngohRule: form.ngoh }) : enter('room:join', { name, code: form.code });
});

// ---------- ห้องรอ ----------
const ngohName = () => NGOH[view.ngohRule]?.[0] ?? NGOH.all[0];
function waiting() {
  screen = 'waiting'; const n = view.players.length; const host = view.you === view.hostId;
  const seats = [0, 1, 2, 3].map((i) => { const p = view.players[i];
    if (p?.bot) return `<li class="isbot">${ava(p.id)}<span class="nm">${esc(p.name)} <small>บอท</small></span>${host ? `${lvPick(p.id, p.name, p.bot)}<button type="button" class="ib del" data-do="delbot" data-who="${p.id}" aria-label="เอา${esc(p.name)}ออก">✕</button>` : `<span class="st">${LV[p.bot][0]} ${pips(p.bot)}</span>`}</li>`;
    return p ? `<li>${ava(p.id)}<span class="nm">${esc(p.name)}${p.id === view.you ? ' <small>คุณ</small>' : ''}</span><span class="st">${!p.connected ? 'หลุดอยู่' : p.id === view.hostId ? 'เจ้าของห้อง' : 'พร้อม'}</span></li>`
      : '<li class="empty"><span class="ava"></span><span class="nm">ที่ว่าง</span>' + (host ? `<button type="button" class="addb" data-do="addbot" data-k="add${i}">${ico('bot')}เติมบอท</button></li>` : '<span class="st">รอเพื่อน</span></li>'); }).join('');
  const away = view.players.filter((p) => !p.connected).map((p) => esc(p.name)).join(', ');
  const wait = away ? `รอ ${away} กลับเข้าห้อง` : n < 4 ? `รออีก ${4 - n} คน` : '';
  app.innerHTML = `<main class="lobby wait mat">${sndBtn()}<section class="hero"><p class="lbl">รหัสห้อง</p><p class="bigcode" aria-label="รหัสห้อง ${view.code.split('').join(' ')}">${view.code}</p>
    <div class="row"><button class="btn go" data-do="share">ส่งลิงก์ให้เพื่อน</button><button class="btn" data-do="copy">คัดลอกลิงก์</button></div></section>
  <section class="paper"><h2>ในวง ${n} จาก 4 ที่นั่ง</h2><ul class="seats">${seats}</ul><p class="note">${money() ? `เรท 1 คะแนน = <b>${view.moneyRate}฿</b>` : NO_MONEY}${host && !money() ? '<br>เพื่อนมาทีหลังก็ได้ บอทตัวท้ายจะลุกให้นั่ง' : ''}<br>เวลาต่อตา <b>${view.settings.turnSeconds ? `${view.settings.turnSeconds} วินาที` : 'ไม่จับเวลา'}</b><br>คนโง่ <b>${ngohName()}</b></p>
    ${host ? '<div class="startbar">' : ''}${host && n < 3 ? `<button class="btn" data-do="fillbots">เติมบอทให้ครบ ${4 - n} ที่</button>` : ''}${host ? `<button class="btn go" data-do="start" ${wait ? 'disabled' : ''}>${wait || 'เริ่มแจกไพ่'}</button></div>` : `<p class="waitline">${wait || 'ครบแล้ว รอเจ้าของห้องเริ่ม'}</p>`}
    <button class="link" data-do="leave">ออกจากห้อง</button></section></main>`;
}

// ---------- โต๊ะ ----------
const mode = () => { const w = innerWidth; const h = innerHeight; return w >= 720 && h >= 600 ? 'wide' : w > h && h < 600 ? 'land' : 'port'; };
const sortNow = () => (!prefs.assist && sort === 'set' ? 'suit' : sort); // ปิดตัวช่วย = ไม่จัดชุดให้
function hand() {
  const r = view.round; const ids = r.yourHand.map((c) => c.id); const map = Object.fromEntries(r.yourHand.map((c) => [c.id, c]));
  if (sortNow() !== 'own') {
    const bySuit = (a, b) => 'SHDC'.indexOf(a.suit) - 'SHDC'.indexOf(b.suit) || byRank(a, b);
    if (sortNow() === 'rank') order = r.yourHand.slice().sort((a, b) => byRank(a, b) || bySuit(a, b)).map((c) => c.id);
    else if (sortNow() === 'suit') order = r.yourHand.slice().sort(bySuit).map((c) => c.id);
    else { const g = bestGroups(r.yourHand).flatMap(tidy); const u = new Set(g.map((c) => c.id)); order = [...g, ...r.yourHand.filter((c) => !u.has(c.id)).sort(bySuit)].map((c) => c.id); }
  } else { order = order.filter((id) => map[id]); ids.forEach((id) => { if (!order.includes(id)) order.push(id); }); }
  return order.map((id) => map[id]);
}
const selected = () => view.round.yourHand.filter((c) => sel.has(c.id));
const dug = () => view.round.discard.filter((c) => sel.has(c.id)); // ใบในกองที่แตะเลือกเอง (โหมดปิดตัวช่วย)

function seat(id) {
  const r = view.round; const p = P(id); const on = r.playerIds[r.currentSeat] === id && r.status === 'PLAYING';
  const n = id === view.you ? r.yourHand.length : r.handCounts[id];
  const sum = liveTotal(id); // แต้มสะสมสด ตัวเดียวกับคานบนและกระดาษจดแต้ม
  return `<div class="seat ${tint(id)}${on ? ' on' : ''}${p.connected ? '' : ' off'}" data-pid="${id}">${ava(id)}${on && clock ? '<span class="tl" aria-hidden="true"><b data-clk></b></span>' : ''}${p.connected ? '' : '<span class="gone-tag">หลุด</span>'}
    <span class="nm">${p.bot ? ico('bot', 'bi') : ''}<span>${id === view.you ? 'คุณ' : nameOf(id)}</span></span><span class="sc"><span class="pt">${sign(sum)}</span>${money() ? `<span class="bt">${baht(sum * view.moneyRate)}</span>` : ''}${p.bot ? pips(p.bot) : ''}</span><span class="cnt" aria-label="เหลือ ${n} ใบ"><i class="back"></i>${n}</span>${on && clock ? '<i class="drain"></i>' : ''}${id === view.you ? emoBtn('emo-b') : ''}</div>`;
}
function meld(m, can) { // can = แตะเพื่อฝากได้ (เปิดตัวช่วย: เฉพาะชุดที่ฝากได้จริง, ปิด: ทุกชุด)
  const cards = isValidSet(meldCards(m)) ? m.cards : m.cards.slice().sort((a, b) => byRank(a.card, b.card));
  const inner = cards.map((mc) => card(mc.card, { cls: view.round.draft?.cards.includes(mc.card.id) ? 'pre' : fresh.has(mc.card.id) ? 'new' : '', by: mc.placedBy !== m.ownerId ? tint(mc.placedBy) : '' })).join('');
  return can ? `<button type="button" class="meld ${prefs.assist ? 'can' : 'tap'}" style="--n:${cards.length}" data-mid="${m.id}" aria-label="ฝากเข้าชุดของ${nameOf(m.ownerId)}">${inner}</button>` : `<div class="meld" style="--n:${cards.length}" data-mid="${m.id}">${inner}</div>`;
}
function owned(id, cans) {
  const ms = view.round.melds.filter((m) => m.ownerId === id);
  return `<div class="own">${ms.map((m) => meld(m, cans.includes(m))).join('') || '<span class="none">ยังไม่เกิด</span>'}</div>`;
}

// เตือนก่อนทิ้งเฉพาะทิ้งดัมมี่ · ทิ้งเต็มกับปี้ไม่เตือนไม่ใบ้ พลาดคือพลาด (รวมถึงตอนใกล้หมดเวลา)
const warnDummy = (c, r) => discardRisk(c, r).names.includes('ทิ้งดัมมี่');
// จบรอบแล้วกำลังดูโต๊ะ: ปุ่มเดียวคือไปต่อ
const contText = () => { const l = view.round?.lots; return !l ? 'ไปต่อ' : l.done ? 'ดูผลจับไพ่' : mustPick(l, view.you) ? `ไปจับไพ่ <b class="lot-t" data-lotclk>${lotSec()}</b>` : 'ไปดูเพื่อนจับไพ่'; };
function planOver(r) {
  const hint = r.status === 'LOTS' ? 'แต้มเท่ากัน ต้องจับไพ่ตัดสิน' : `${nameOf(r.winnerId)}ชนะรอบนี้`;
  return { r, mine: false, picks: [], cans: [], hint, btns: [['cont', contText(), 'go']] };
}
// จัดไพ่ก่อนโชว์: ก้าวที่ลงในตานี้เห็นคนเดียว ย้อนได้จนกว่าจะทิ้งหรือน็อค
const undoBtn = (r) => ['undo', `${ico('back')}<span>ย้อน</span>${r.draft.steps > 1 ? `<i aria-label="ย้อนได้ ${r.draft.steps} ครั้ง">${r.draft.steps}</i>` : ''}`, 'undo'];
const SECRET = 'เพื่อนยังไม่เห็น จัดใหม่ได้จนกว่าจะทิ้ง'; const MUST = 'เกิดจากมือแล้ว ต้องลงต่อให้น็อค หรือกดย้อน';
function plan() { // สรุปว่าตอนนี้ทำอะไรได้ → ใช้ทั้งปุ่มและข้อความนำทาง
  const r = view.round; if (r.status !== 'PLAYING') return planOver(r);
  const a = r.allowedActions; const mine = r.playerIds[r.currentSeat] === view.you;
  const s = selected(); const one = s.length === 1 ? s[0] : null;
  const picks = mine && r.phase === 'DRAW' ? pickOptions(r) : [];
  const cans = mine && one && a.includes('LAYOFF') ? layoffTargets(one, r) : [];
  const chk = checkMeld(s, r); const risk = !!one && prefs.assist && warnDummy(one, r);
  if (mine && !prefs.assist && (r.phase === 'DRAW' || r.yourHand.length > 1)) return planSolo(r, a, s, one);
  let hint = ''; const btns = [];
  const who = r.playerIds[r.currentSeat];
  if (!mine) hint = P(who)?.connected === false ? `รอ ${nameOf(who)} กลับเข้าเกม` : `ตาของ ${nameOf(who)} ${r.phase === 'DRAW' ? 'กำลังเลือกจั่วหรือเกิด' : 'กำลังจัดไพ่'}`;
  else if (r.phase === 'DRAW') {
    hint = r.lastTurn ? 'กองหมดแล้ว ตานี้เกิดแล้วน็อค หรือผ่านเพื่อจบรอบ' : prefs.assist && picks.length ? `จั่ว 1 ใบ หรือเกิดจากกองได้ ${picks.length} แบบ` : prefs.assist ? 'จั่ว 1 ใบ ใบในกองยังเข้าชุดไม่ได้' : 'จั่ว 1 ใบ หรือเกิดจากกองทิ้ง';
    btns.push(a.includes('PASS') ? ['pass', 'ผ่าน จบรอบ', ''] : ['draw', 'จั่ว', 'go']);
    btns.push(['pick', prefs.assist && !picks.length ? 'ยังเกิดไม่ได้' : 'เกิด', picks.some((o) => o.bonus) && prefs.assist ? 'hot' : '', prefs.assist && !picks.length]);
  } else if (r.yourHand.length === 1) {
    hint = r.draft ? 'เหลือใบปิดแล้ว น็อคได้เลย หรือย้อนไปจัดใหม่' : 'เหลือใบปิดใบเดียวแล้ว'; if (r.draft) btns.push(undoBtn(r)); btns.push(['knock', 'น็อค!', 'knock']);
  } else {
    if (chk.why) hint = chk.why;
    else if (chk.ok) hint = `ลง${chk.name} ${s.length} ใบได้`;
    else if (risk && !r.openedFromHand) hint = `ทิ้งใบนี้โดนทิ้งดัมมี่ −3${cans.length ? ' ฝากดีกว่า' : ''}`;
    else if (cans.length) hint = 'ใบนี้ฝากได้ แตะชุดที่มีกรอบบนโต๊ะ';
    else if (r.openedFromHand) hint = MUST;
    else if (r.draft && !one) hint = SECRET;
    else hint = one ? 'ทิ้งใบนี้ หรือเลือกเพิ่มให้ครบชุด' : 'เลือกไพ่เพื่อลงชุด ฝาก หรือทิ้ง 1 ใบ';
    if (r.draft) btns.push(undoBtn(r));
    btns.push(['meld', chk.ok ? `เกิด${chk.name}` : 'เกิด', chk.ok ? 'go' : '', !chk.ok]);
    btns.push(['layoff', 'ฝาก', cans.length ? 'go' : '', !cans.length]);
    btns.push(['discard', risk ? 'ทิ้ง −3' : 'ทิ้ง', one ? (risk ? 'risk' : cans.length ? '' : 'go') : '', !one || r.openedFromHand]);
  }
  return { r, mine, picks, cans, hint, btns, speto: a.includes('SHOW_SPETO') };
}

// ปิดตัวช่วย: ไม่บอกว่าอะไรลงได้ ให้เลือกเองแล้วค่อยตรวจตอนกด
function planSolo(r, a, s, one) {
  const base = { r, mine: true, picks: [], cans: [], speto: a.includes('SHOW_SPETO') };
  if (r.phase === 'DRAW') {
    const d = dug(); const n = d.length + s.length; const above = d.length ? r.discard.length - 1 - r.discard.findIndex((c) => c.id === d[0].id) : 0;
    const hint = !d.length ? (r.lastTurn ? 'กองหมดแล้ว ตานี้เกิดแล้วน็อค หรือผ่านเพื่อจบรอบ' : 'จั่ว หรือแตะใบในกองกับไพ่ในมือที่จะลงเป็นชุด')
      : `เกิดด้วย ${d[0].rank}${GLYPH[d[0].suit]}\uFE0E ${above ? `ได้อีก ${above} ใบที่ทับอยู่` : ''} เลือกแล้ว ${n} ใบ`;
    return { ...base, hint, btns: [a.includes('PASS') ? ['pass', 'ผ่าน จบรอบ', ''] : ['draw', 'จั่ว', d.length ? '' : 'go'], ['pick', 'เกิด', 'go', !d.length || n < 3]] };
  }
  const lay = one && a.includes('LAYOFF');
  const hint = r.openedFromHand ? MUST : r.draft && !s.length ? SECRET : lay ? 'ทิ้งใบนี้ หรือแตะชุดบนโต๊ะเพื่อฝาก' : s.length ? `เลือกแล้ว ${s.length} ใบ` : 'เลือกไพ่เพื่อลงชุด ฝาก หรือทิ้ง 1 ใบ';
  return { ...base, hint, cans: lay ? r.melds : [], btns: [...(r.draft ? [undoBtn(r)] : []), ['meld', 'เกิด', s.length >= 3 ? 'go' : '', s.length < 3], ['layoff', 'ฝาก', '', !lay], ['discard', 'ทิ้ง', one ? 'go' : '', !one || r.openedFromHand]] };
}
function layTo(card, m) {
  if (layoffTargets(card, view.round).some((q) => q.id === m)) act('LAYOFF', { cardId: card.id, meldId: m });
  else toast(view.round.openedFromHand ? 'ฝากตรงนี้ไม่ได้ หรือฝากแล้วจะน็อคไม่ได้' : 'ใบนี้ฝากเข้าชุดนั้นไม่ได้');
}
function pickSolo() {
  const r = view.round; const ids = [...dug(), ...selected()].map((c) => c.id); const first = dug()[0].id;
  const o = pickOptions(r).find((q) => q.target.id === first && q.cards.length === ids.length && q.cards.every((c) => ids.includes(c.id)));
  if (o) act('PICK_DISCARD', { targetIndex: o.i, plan: o.plan }); else toast(selected().length ? 'ไพ่ที่เลือกยังลงเป็นตองหรือเรียงไม่ได้' : 'ต้องเลือกไพ่ในมือร่วมเกิดอย่างน้อย 1 ใบ');
}

// ปุ่มเพิ่งสลับที่: หรี่ปุ่มที่ย้อนไม่ได้ไว้ครู่หนึ่ง แตะเบิ้ลจะได้ไม่เผลอจั่ว จบรอบ หรือน็อค
const guard = createTapGuard(); let holdTimer = 0;
function unhold() { clearTimeout(holdTimer); if (guard.left() > 0) holdTimer = setTimeout(unhold, guard.left() + 5); else $$('.acts .wait').forEach((b) => b.classList.remove('wait')); }
// จอที่ยังไม่ได้วาดใหม่ (นิ้วกดค้างอยู่) อาจโชว์ปุ่มที่ใช้ไม่ได้แล้ว จึงเช็กกับสถานะล่าสุดก่อนเสมอ
function live(name) { const b = view?.round && plan().btns.find(([d]) => d === name); return !!b && !b[3] && guard.tap(name); }

function table() {
  const first = screen !== 'table'; const before = first ? null : snap(); const m = mode();
  const x = plan(); const { r, mine, picks, cans } = x;
  guard.seen(x.btns.map(([d]) => d));
  const ids = r.playerIds; const at = ids.indexOf(view.you); const pid = (k) => ids[(at + k + 4) % 4];
  const hot = new Set(prefs.assist ? picks.map((o) => o.i) : []); const low = r.stockCount <= 4;
  const chipsAt = $('.chips')?.scrollTop || 0; const focusKey = document.activeElement?.dataset?.k;
  const SORT = { set: 'จัดชุด', suit: 'ดอก', rank: 'เลข', own: 'จัดเอง' };
  const lead = `<div class="lead${mine ? ' my' : ''}">${mine ? '<i class="pal" aria-hidden="true"></i>' : ''}${mine && clock ? RING : ''}<p class="hint">${mine ? '<b>ตาคุณ</b> ' : ''}${hurry(x.hint)}</p><button type="button" class="sortb" data-do="sort" data-k="sort">เรียง: ${SORT[sortNow()]}</button></div>`; // จอนอน: อยู่บนคานไม้ด้านบน โต๊ะได้ที่เพิ่ม
  const bar = `<header class="bar"><button class="ib" data-do="menu" aria-label="เมนู">${ico('menu')}</button><span class="room">ห้อง ${view.code}</span>
    <span class="dir">${ico('cw', r.direction === 1 ? 'flip' : '')}<span>${r.direction === 1 ? 'วนทวนเข็ม' : 'วนตามเข็ม'}</span></span>${r.lastTurn ? '<span class="last">ตาสุดท้าย</span>' : ''}
    <button type="button" class="asw" data-do="assist" data-k="assist" role="switch" aria-checked="${prefs.assist}">ตัวช่วย<i></i></button>
    ${sndBtn()}${m === 'land' ? lead : ''}
    <button class="score-b${money() && baht(liveTotal(view.you) * view.moneyRate).length > 7 ? ' long' : ''}" data-do="score">แต้ม <b class="${tone(liveTotal(view.you))}">${sign(liveTotal(view.you))}</b>${money() ? `<small>${baht(liveTotal(view.you) * view.moneyRate)}</small>` : ''}</button></header>`;
  const pile = `<section class="pile" aria-label="กองไพ่"><button type="button" class="stock${mine && r.phase === 'DRAW' && !r.lastTurn ? ' can' : ''}${low ? ' low' : ''}" data-do="draw" data-k="stock" aria-label="กองจั่ว เหลือ ${r.stockCount} ใบ" ${mine && r.phase === 'DRAW' && !r.lastTurn ? '' : 'disabled'}><i class="back"></i><b>${r.stockCount}</b></button>
    <div class="disc" data-fit="disc">${r.discard.map((c, i) => card(c, { tag: 'button', cls: hot.has(i) ? 'hot' : sel.has(c.id) ? 'dug' : '', attr: `data-dig="${i}" data-k="d${c.id}" ${mine && r.phase === 'DRAW' ? '' : 'tabindex="-1"'}` })).join('')}</div></section>`;
  const auto = mine && level() ? autoCard() : null;
  const groups = prefs.assist ? bestGroups(r.yourHand) : [];
  const chips = [...groups.map((g) => `<button type="button" class="chip" data-grp="${g.map((c) => c.id)}">${isValidSet(g) ? 'ตอง' : 'เรียง'} ${tidy(g).map((c) => `<span class="${c.suit}">${c.rank}${GLYPH[c.suit]}\uFE0E</span>`).join(' ')}</button>`),
    ...(x.speto ? ['<button type="button" class="chip sp" data-do="speto">โชว์สเปโตครบ 2 ใบ +6</button>'] : [])].join('');
  const dock = `<section class="dock${mine ? ' mine' : ''}" aria-label="ไพ่ในมือ">${mine && clock ? '<i class="drain"></i>' : ''}${m === 'land' ? '' : lead}
    ${chips ? `<div class="chips">${chips}</div>` : ''}<div class="hand" data-fit="hand">${hand().map((c) => card(c, { tag: 'button', cls: `${sel.has(c.id) ? 'sel' : ''}${auto === c.id ? ' auto' : ''}`, attr: `data-hand="${c.id}" data-k="h${c.id}" aria-pressed="${sel.has(c.id)}"` })).join('')}</div></section>
    <section class="acts" aria-label="คำสั่ง">${x.btns.map(([d, t, c, off]) => `<button type="button" class="btn ${c}${!off && guard.holds(d) ? ' wait' : ''}" data-do="${d}" data-k="a${d}" ${off ? 'disabled' : ''}>${t}</button>`).join('') || `<p class="waitline">รอตาคุณ</p>`}</section>`;
  // โต๊ะ 4 ส่วน: เราอยู่ขวาล่างเสมอ คนถัดไปไล่ทวนเข็ม · จอตั้งป้ายชื่ออยู่ในช่อง จอนอนกับจอใหญ่ป้ายอยู่ข้างช่องของตัวเอง
  const q = (k, c) => `<section class="q ${c} ${tint(pid(k))}${ids[r.currentSeat] === pid(k) && r.status === 'PLAYING' ? ' on' : ''}" aria-label="ชุดของ${k ? nameOf(pid(k)) : 'คุณ'}">${m === 'port' ? seat(pid(k)) : ''}${owned(pid(k), cans)}</section>`;
  const side = (c, a, b) => (m === 'port' ? '' : `<section class="side ${c}">${seat(pid(a))}${seat(pid(b))}</section>`);
  const mid = `${side('sl', 2, 3)}<section class="board">${q(2, 'tl')}${q(1, 'tr')}${pile}${q(3, 'bl')}${q(0, 'br')}</section>${side('sr', 1, 0)}`;
  const top = offline ? `<div class="top">${bar}<p class="net" role="status">เน็ตหลุด กำลังต่อใหม่</p></div>` : bar;
  app.innerHTML = `<main class="table mat ${m}${first ? ' enter' : ''}${offline ? ' cut' : ''}">${top}${mid}<div class="base">${dock}</div>${m === 'wide' && innerWidth >= 1240 ? `<aside class="log paper">${scoreHtml()}</aside>` : ''}</main>`;
  unhold(); screen = 'table'; fit(); const ch = $('.chips'); if (ch) ch.scrollTop = chipsAt;
  if (focusKey) $(`[data-k="${focusKey}"]`)?.focus({ preventScroll: true });
  if (before) fly(before);
}

// ให้ไพ่ทุกใบเห็นเลขเสมอ: ซ้อนชิดขึ้นเมื่อไพ่เยอะ ถ้าชิดเกินไปแบ่งเป็น 2 แถว
const fit = () => { $$('[data-fit]').forEach(pack); share(); };
function pack(el) {
  const cards = [...el.querySelectorAll('.card')]; const n = cards.length; if (!n) return;
  const isHand = el.dataset.fit === 'hand'; const cs = getComputedStyle(el); const W = el.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight); const cw = cards[0].offsetWidth;
  // จอเตี้ยแนวนอน: ซ้อนชิดขึ้นแทนขึ้นแถวสอง ปุ่มคำสั่งจะได้ไม่ล้น
  const land = el.closest('.land'); const min = cw * (land ? 0.42 : isHand ? 0.5 : el.classList.contains('dense') ? 0.42 : 0.56); const max = cw + (isHand ? 6 : 4);
  let rows = 1; while (rows < 3 && Math.ceil(n / rows) > 1 && (W - cw) / (Math.ceil(n / rows) - 1) < min) rows++;
  const per = Math.ceil(n / rows); const step = per > 1 ? Math.min(max, (W - cw) / (per - 1)) : max;
  el.style.setProperty('--pull', `${step - cw}px`); el.classList.toggle('multi', rows > 1); el.classList.toggle('tight', step < cw * 0.95);
  el.replaceChildren(...Array.from({ length: rows }, (_, k) => { const d = document.createElement('div'); d.className = 'rw'; d.append(...cards.slice(k * per, (k + 1) * per)); return d; }));
}
// โต๊ะ 4 ส่วน: ทุกชุดต้องเห็นครบโดยไม่ต้องเลื่อน
// ไล่จากไพ่ใหญ่ไปเล็ก ถ้ายังไม่พอใช้ไพ่ครึ่งใบ (เห็นเลขกับดอกตัวใหญ่) แล้วค่อยแบ่งที่ให้ช่องที่ไพ่เยอะ
const GAPX = 9; const GAPY = 8; const TALL = 1.42; const PEEK = 1.2;
const LOOKS = [...Array.from({ length: 14 }, (_, i) => [60 - i * 2, false]), ...Array.from({ length: 11 }, (_, i) => [34 - i * 2, true])];
function place(ns, w, h, from) { // ns = จำนวนไพ่ของแต่ละชุด → แบบที่ใหญ่สุดที่ลงพอดี (Infinity = ไม่พอ)
  for (let i = from; i < LOOKS.length; i++) {
    const [cw, peek] = LOOKS[i]; const wide = cw * (peek ? 0.62 : 0.6); const least = cw * (peek ? 0.5 : 0.47);
    let x = 0; let rows = 1; let ok = true;
    for (const n of ns) {
      const step = Math.min(wide, (w - cw) / (n - 1)); if (step < least) { ok = false; break; }
      const mw = cw + step * (n - 1); if (x && x + GAPX + mw > w) { rows += 1; x = mw; } else x += (x ? GAPX : 0) + mw;
    }
    if (ok && rows * cw * (peek ? PEEK : TALL) + (rows - 1) * GAPY <= h) return i;
  }
  return Infinity;
}
// ที่ว่างเปลี่ยนทีหลัง (ฟอนต์เพิ่งมา แถบเบราว์เซอร์หุบ) ให้จัดใหม่ทันที
const watch = new ResizeObserver(() => { const b = $('.board'); if (b && b.dataset.box !== `${b.clientWidth}x${b.clientHeight}`) share(); });
function share() {
  const board = $('.board'); if (!board) return; board.dataset.box = `${board.clientWidth}x${board.clientHeight}`; watch.disconnect(); watch.observe(board); const pile = $('.pile', board); const disc = $('.disc', pile); const m = mode();
  const own = ['tl', 'tr', 'bl', 'br'].map((c) => $(`.${c} .own`, board)); const ns = own.map((o) => $$('.meld', o).map((x) => x.children.length));
  const top = LOOKS.findIndex(([cw]) => cw <= (m === 'wide' ? Math.min(60, innerHeight * 0.068) : m === 'land' ? 40 : 44)); const good = LOOKS.findIndex(([cw, peek]) => peek && cw <= 30);
  const CUT = [0.5, 0.45, 0.55, 0.4, 0.6, 0.35, 0.65, 0.28, 0.72]; let best;
  const size = () => { // ลองแบ่งช่องหลายแบบ เท่ากันก่อนเสมอ ขยับเมื่อช่องไหนเล็กจนอ่านยาก
    const box = own.map((o) => [o.clientWidth - 13, o.clientHeight - 13]); const W = box[0][0] + box[1][0]; const H = box[0][1] + box[2][1]; const inX = own[0].closest('.q').offsetWidth - box[0][0]; const inY = own[0].closest('.q').offsetHeight - box[0][1];
    const AW = W + inX * 2; const AH = H + inY * 2; best = null;
    for (const cy of CUT) for (const cx of m === 'port' ? CUT.slice(0, 3) : CUT) {
      const at = own.map((_, k) => place(ns[k], AW * (k % 2 ? 1 - cx : cx) - inX, AH * (k > 1 ? 1 - cy : cy) - inY, top)); const worst = Math.max(...at);
      if (!best || worst < best.worst) best = { worst, at, cx, cy }; if (worst <= good) return;
    }
  };
  const cut = (x, y) => { board.style.gridTemplateColumns = `minmax(0,${x * 100}fr) minmax(0,${100 - x * 100}fr)`; board.style.gridTemplateRows = `minmax(0,${y * 100}fr) auto minmax(0,${100 - y * 100}fr)`; };
  cut(0.5, 0.5); size();
  let cw = disc?.querySelector('.card')?.offsetWidth || 0; const least = m === 'wide' ? 38 : 28;
  if (best.worst > good) { disc.classList.add('dense'); pack(disc); size(); }
  while (best.worst > good && cw > least) { cw = Math.max(least, cw - 4); pile.style.setProperty('--cw', `${cw}px`); pack(disc); size(); }
  cut(best.cx, best.cy);
  own.forEach((o, k) => { const [w, peek] = LOOKS[Math.min(best.at[k], LOOKS.length - 1)]; o.style.setProperty('--cw', `${w}px`); o.classList.toggle('peek', peek); o.style.setProperty('--in', `${o.clientWidth - 13}px`); });
}

// ---------- ไพ่บินจากที่เดิมไปที่ใหม่ ----------
function snap() {
  const at = {}; $$('.table [data-id]').forEach((e) => { at[e.dataset.id] = e.getBoundingClientRect(); });
  const seats = {}; $$('.seat').forEach((e) => { seats[e.dataset.pid] = e.getBoundingClientRect(); });
  return { at, seats, stock: $('.stock .back')?.getBoundingClientRect(), counts: snap.counts, turn: snap.turn };
}
function fly(b) {
  const r = view.round; const prevCounts = snap.counts; const who = snap.turn; const drew = snap.left > r.stockCount; snap.left = r.stockCount; snap.counts = r.handCounts; snap.turn = r.playerIds[r.currentSeat];
  if (calm.matches || document.hidden) return;
  $$('.table [data-id]').forEach((e) => {
    const from = b.at[e.dataset.id] || (e.dataset.hand ? b.stock : b.seats[who]); if (!from) return;
    const to = e.getBoundingClientRect(); const dx = from.left + from.width / 2 - to.left - to.width / 2; const dy = from.top + from.height / 2 - to.top - to.height / 2;
    if (Math.abs(dx) + Math.abs(dy) < 3) return;
    const far = !b.at[e.dataset.id] || Math.abs(dy) > 40;
    e.animate([{ transform: `translate(${dx}px,${dy}px) scale(${far ? from.width / to.width > 1.6 ? 1 : from.width / to.width : 1})`, zIndex: 9 }, { transform: 'none', zIndex: 9 }], { duration: far ? 340 : 180, easing: 'cubic-bezier(.2,.8,.25,1)' });
  });
  if (prevCounts && drew && who && who !== view.you && r.handCounts[who] === prevCounts[who] + 1 && b.stock) {
    const to = $(`.seat[data-pid="${who}"] .cnt`)?.getBoundingClientRect(); if (!to) return;
    const g = document.createElement('i'); g.className = 'back ghost'; Object.assign(g.style, { left: `${b.stock.left}px`, top: `${b.stock.top}px`, width: `${b.stock.width}px`, height: `${b.stock.height}px` });
    document.body.append(g); g.animate([{ transform: 'none' }, { transform: `translate(${to.left - b.stock.left}px,${to.top - b.stock.top}px) scale(.3)`, opacity: 0.6 }], { duration: 420, easing: 'cubic-bezier(.3,.7,.3,1)' }).onfinish = () => g.remove();
  }
}

// ---------- ป้ายแต้ม ----------
const flashQ = []; let flashing = false; let flashNow = null;
function flash(e) { flashQ.push(e); if (!flashing) nextFlash(); }
// เพื่อนจัดไพ่เงียบๆ แล้วเปิดทีเดียวตอนจบตา จึงสรุปให้ว่าลงอะไรไป และไฮไลต์ใบใหม่บนโต๊ะสักพัก
const kindOf = (m) => (isValidSet(meldCards(m)) ? 'ตอง' : 'เรียง');
const playText = (sets, lay) => [sets.length === 1 ? `เกิด${kindOf(sets[0])}` : sets.length ? `เกิด ${sets.length} ชุด` : '', lay ? `ฝาก ${lay} ใบ` : ''].filter(Boolean).join(' ');
const fresh = new Set(); let shineTimer = 0;
function shine(ids) { fresh.clear(); ids.forEach((id) => fresh.add(id)); clearTimeout(shineTimer); shineTimer = setTimeout(() => { fresh.clear(); if (screen === 'table') refresh(); }, 6000); }
// ย้อนแล้วแต้มกลับ ป้ายของก้าวนั้นต้องหายตาม
function dropFlash(events) {
  const has = new Set(events.map((e) => JSON.stringify(e))); const dead = (e) => !e.play && !has.has(JSON.stringify(e));
  flashQ.splice(0, flashQ.length, ...flashQ.filter((e) => !dead(e))); if (flashNow && dead(flashNow)) $('#flash').classList.remove('on');
}
function nextFlash() {
  const e = flashQ.shift(); flashNow = e ?? null; const el = $('#flash'); if (!e || !view?.round) { flashing = false; el.classList.remove('on'); return; }
  flashing = true; const gone = () => { el.classList.remove('on'); setTimeout(nextFlash, 160); };
  if (e.play) { const { by, sets, lay, own, total, mine } = e.play; el.innerHTML = `<b>${nameOf(by)} ${playText(sets, lay)}</b>${total ? `<span class="${tone(total)}">${sign(total)}</span>` : ''}${mine ? `<em>คุณ ${sign(mine)}</em>` : ''}${own.length ? `<small>${own.map((q) => esc(evName(q))).join(' · ')}</small>` : ''}`; el.className = `on play ${tint(by)}`; setTimeout(gone, own.length ? 2400 : flashQ.length ? 1400 : 1900); return; }
  const d = deltas(e); const main = d.find((q) => q.id === e.by) || d[0]; const me = d.find((q) => q.id === view.you && q.id !== main.id);
  el.innerHTML = `<b>${nameOf(e.by)} ${esc(evName(e))}</b><span class="${tone(main.amount)}">${sign(main.amount)}</span>${me?.amount ? `<em>คุณ ${lossOf(e, me.id)}${sign(me.amount)}</em>` : ''}`;
  el.className = `on ${tint(e.by)}`; setTimeout(gone, flashQ.length > 1 ? 1100 : 1900);
}

// ---------- โมเมนต์ใหญ่ (จบรอบ / โชว์สเปโต 2 ใบ) ----------
const moment = createMoment($('#moment'));
function bigMoment(m, then) {
  flashQ.length = 0; $('#flash').classList.remove('on'); // ไม่ให้แถบแต้มซ้อนกับภาพใหญ่
  const t = tint(m.id); const long = m.title.length > 7;
  moment.show(`<i class="mo-r" aria-hidden="true"></i><div class="mo-in"><h2 class="mo-t${long ? ' long' : ''}">${m.title}</h2><div class="mo-g"><img src="${artOf(m.kind, t)}" alt="">${m.cards.length ? `<div class="mo-c">${m.cards.map((c) => `<figure>${card(c.card)}${c.tag ? `<figcaption>${c.tag}</figcaption>` : ''}</figure>`).join('')}</div>` : ''}</div>
    <div class="mo-x"><p>${m.sub.replace(' · ', '<br>').replace(/ต้องจับไพ่(ตัดสิน)?/, '<span class="nw">$&</span>')}</p>${m.chips.length ? `<ul>${m.chips.map((c) => `<li class="${tint(c.id)}">${ava(c.id)}<span>${nameOf(c.id)}${c.text ? ` ${c.text}` : ''}</span><b class="${tone(c.amount)}">${sign(c.amount)}</b></li>`).join('')}</ul>` : ''}</div></div>${m.ms ? '' : `<div class="mo-b"><button type="button" class="btn go" data-mo="next">${contText()}</button><button type="button" class="btn" data-mo="look">ดูโต๊ะ</button></div>`}`, `${m.kind} ${t}${m.live ? ' live' : ''}${m.ms ? '' : ' held'}`, m.ms, then);
}
// ---------- จังหวะจบรอบ: ทุกก้าวรอให้กดเอง ----------
const steps = createStepGuard();
function step(to) { stage = to; steps.step(); draw(); if (to !== 'look') scrollTo(0, 0); }
const onward = (how) => step(how === 'look' ? 'look' : view.round?.lots ? 'lots' : 'done');
// เพื่อนจับไพ่เสร็จระหว่างที่เราค้างจังหวะน็อคอยู่
function syncMoment() { if (!moment.held) return; const b = $('#moment [data-mo=next]'); if (b && b.innerHTML !== contText()) b.innerHTML = contText(); }

// ---------- จับไพ่ตัดสินแต้มเท่ากัน ----------
const lotSec = () => Math.ceil(Math.max(0, lotEnd - performance.now()) / 1000);
let lotsHtml = '';
function lotGroup(g, l) {
  const pick = !(view.you in g.picks) && g.ids.includes(view.you) && !l.done; const at = Object.fromEntries(Object.entries(g.picks).map(([id, i]) => [i, id])); const top = l.done && bestOf(g);
  const who = g.ids.map((id) => { const did = id in g.picks; const res = l.done && g.results[id];
    return `<li class="${tint(id)}${did ? ' did' : ''}${id === top ? ' top' : ''}" data-pid="${id}"><img src="${artOf(id === top ? 'cheer' : 'hope', tint(id))}" alt=""><span class="nm"><span>${nameOf(id)}</span></span>${res ? `<b class="ls r${res.tier ?? 'w'}"><span class="nw">${lotTag(res)}</span> ${sign(res.amount)}</b>` : `<span class="ls">${did ? (g.auto.includes(id) ? 'ระบบเลือกให้' : 'เลือกแล้ว') : 'กำลังเลือก'}</span>`}</li>`; }).join('');
  const cards = Array.from({ length: g.n }, (_, i) => { const id = at[i]; const cls = `lot${id ? ` got ${tint(id)}` : ''}`; const tag = id ? `<span class="lot-n">${ava(id)}</span>` : '';
    const face = `<span class="flip"><i class="back"></i>${l.done ? card(g.cards[i], { head: false }) : ''}</span>${tag}`;
    return pick && !id ? `<button type="button" class="${cls} can" data-do="lot" data-i="${i}" data-k="lot${i}" aria-label="ไพ่คว่ำใบที่ ${i + 1}">${face}</button>` : `<span class="${cls}"${id ? ` role="group" aria-label="${nameOf(id)}เลือกใบที่ ${i + 1}"` : ''}>${face}</span>`; }).join('');
  return `<section class="lg"><p class="lg-h"><b>${tieHead(g, nameNw).replace(/แต้มเท่ากัน.*$/, '<span class="nw">$&</span>')}</b><span>${tieRule(g)}</span></p><ul class="lg-w n${g.ids.length}">${who}</ul><div class="lg-c">${cards}</div></section>`;
}
function lots() {
  const l = view.round.lots; const again = screen === 'lots'; const mine = mustPick(l, view.you); const wait = lotWait(l); const clk = `<b class="lot-t" data-lotclk>${lotSec()}</b>`;
  const foot = l.done ? '<button class="btn go" data-do="cont" data-k="cont">ไปต่อ</button>' : `<p class="waitline"${mine ? ' role="status"' : ''}>${mine ? 'แตะไพ่คว่ำ 1 ใบ' : `รอ${wait.map(nameOf).join('กับ')}เลือก`} ${clk}</p>`;
  const html = `${sndBtn()}<h1>${l.done ? 'ผลจับไพ่' : 'จับไพ่ตัดสิน'}</h1><div class="lg-all k${l.groups.length}">${lotOrder(l, view.you).map((g) => lotGroup(g, l)).join('')}</div><footer class="rs-foot">${foot}${emoBtn('btn emo-f')}</footer>`;
  screen = 'lots'; const key = html.replace(clk, ''); if (again && key === lotsHtml && $('.lots')) return; // ไม่วาดซ้ำ ท่าเปิดไพ่จะได้ไม่เริ่มใหม่
  const focusKey = document.activeElement?.dataset?.k; const flip = l.done && !(again && $('.lots.done')); lotsHtml = key;
  app.innerHTML = `<main class="lots mat${l.done ? ' done' : mine ? ' mine' : ''}${flip ? ' flip-in' : ''}${again ? '' : ' new'}">${html}</main>`;
  if (focusKey) $(`[data-k="${focusKey}"]`)?.focus({ preventScroll: true });
}

// ---------- กระดาษจดแต้ม ----------
function scoreHtml() {
  const evs = (view.round?.events || []).slice().reverse();
  return `<h2>กระดาษจดแต้ม</h2>${money() ? `<p class="note rate-n">1 แต้ม = ${view.moneyRate}฿</p>` : `<p class="note rate-n">${NO_MONEY}</p>`}<table class="tally"><thead><tr><th>ในวง</th><th>แต้ม</th>${money() ? '<th>เงิน</th>' : ''}</tr></thead><tbody>${view.players.map((p) => { const t = liveTotal(p.id); return `<tr><th>${ava(p.id)}${nameOf(p.id)}</th><td class="${tone(t)}">${sign(t)}</td>${money() ? `<td class="${tone(t)}">${baht(t * view.moneyRate)}</td>` : ''}</tr>`; }).join('')}</tbody></table>
    <h3>ที่มาในรอบนี้</h3>${evs.length ? `<ol class="evs">${evs.map((e) => `<li><span><b>${nameOf(e.by)}</b> ${esc(evName(e))}</span><span class="dl">${deltas(e).filter((d) => d.amount).map((d) => `<span class="${tone(d.amount)}">${nameOf(d.id)} ${lossOf(e, d.id)}${sign(d.amount)}</span>`).join('')}</span></li>`).join('')}</ol>` : '<p class="note">ยังไม่มีใครได้หรือเสียแต้ม</p>'}`;
}

// ---------- สรุปรอบ / จบแมตช์ ----------
// ดอกในข้อความใช้รูปและสีเดียวกับบนไพ่
const suited = (html) => html.replace(/(10|[2-9JQKA])([♠♥♦♣])/g, (_, n, g) => { const k = Object.keys(GLYPH).find((q) => GLYPH[q] === g); return `<span class="cd ${k}">${n}${ico(k)}</span>`; });
// ไพ่พร้อมแต้มรายใบ
const counted = (cards) => `<span class="cnt">${cards.map((c) => `<span>${card(c)}<b>${c.pts}</b></span>`).join('')}</span>`;
const points = (cards) => cards.reduce((a, c) => a + c.pts, 0);
const inHand = (x) => x.hand.slice().sort((a, b) => a.suit.localeCompare(b.suit) || byRank(a, b));
const ledger = (label, amount, cls = '', cards = null) => `<li class="${cls}"><span class="lb">${label}</span><b>${amount}</b>${cards ? counted(cards) : ''}</li>`;
// ป้ายข้างชื่อ: เสียน้อย / เสียกลาง / เสียมาก / โง่
function rankTag(x) {
  const t = tierOf(x);
  return (t != null ? `<i class="lt t${t}">${LOSS[t]}${x.dark ? ' มืด' : ''}</i>` : '') + (isFool(x) ? '<i class="lt t2">โง่</i>' : '');
}
// หัวเรื่อง: ไพ่ใบปิด (หรือรูปผู้ชนะ) ชื่อ และวิธีชนะ
function heroHtml(s, end) {
  const { winnerId, how, sub, shutCard } = heroText(s, end, nameOf);
  return `<header class="rs-hero"><span class="champ">${winnerId === view.you ? '<i class="pal win" aria-hidden="true"></i>' : ava(winnerId)}${shutCard ? card(shutCard) : ''}</span><div><h1><span>${nameOf(winnerId)}</span> <b>${how}</b></h1>${sub ? `<p>${sub}</p>` : ''}</div></header>`;
}
// เกิด − ค้าง = สุทธิ : บอกทั้งสมการ จะได้รู้ว่าไพ่ค้างเอาไปหักจากอะไร
const eqHtml = (x, shut) => (x.hand ? `<p class="eq"><span>เกิด <b>${x.laidPoints}</b></span><i>−</i><span>${shut ? 'ใบปิด' : 'ค้าง'} <b>${x.handPoints}</b></span><i>=</i><span class="eq-net">สุทธิ <b>${flat(x.net)}</b></span></p>` : '');
// เฉลย: ใครทิ้งใบไหน ใครเก็บไปเกิด ปิดด้วยใบอะไร
const recapHtml = (s) => recapItems(s, nameOf).map((r) => `<div class="recap${r.fool ? ' fool' : ''}"><h3>${r.title}</h3><ol>${r.steps.map((q) => `<li><span>${q.text}</span>${mini(tidy(q.cards), q.hot)}</li>`).join('')}</ol></div>`).join('');
// 1 คน = 1 แถว ดูผลได้โดยไม่ต้องกาง แตะแล้วเห็นที่มาทุกแต้ม
function rowHtml(x, s, end, open) {
  const rank = 1 + s.rows.filter((q) => q.roundScore > x.roundScore).length;
  const won = x.playerId === s.winnerId; const shut = isShut(s, end, x); const hand = x.hand && inHand(x);
  return `<li class="${tint(x.playerId)} ${won ? 'won' : ''}${x.playerId === view.you ? ' me' : ''}"><details data-p="${x.playerId}" ${open.has(x.playerId) ? 'open' : ''}><summary><div class="rs-row">
      <span class="fr">${ava(x.playerId)}<i class="medal m${rank}" aria-label="อันดับ ${rank}">${rank}</i></span><div class="who"><p class="nm"><span>${nameOf(x.playerId)}</span>${won ? ico('crown', 'cr') : ''}${rankTag(x)}${view.ready?.includes(x.playerId) ? '<i class="lt rd">พร้อม</i>' : ''}</p>
      ${hand?.length ? `<p class="held"><span class="minis tight" style="--n:${hand.length}">${hand.map((c) => card(c)).join('')}</span></p>` : ''}</div>${eqHtml(x, shut)}
      <p class="amt"><b class="${tone(x.roundScore)}">${sign(x.roundScore)}</b><span>สะสม ${sign(x.totalScore)}</span>${money() ? `<span class="${tone(x.money)}">${baht(x.money)}</span>` : ''}</p>${ico('chev', 'chev')}</div></summary>${moreHtml(x, shut)}</details></li>`;
}
function moreHtml(x, shut) {
  const from = `<h3>ที่มาของแต้ม</h3><ul class="led">${x.breakdown.map((q) => ledger(suited(evFor(q, x.playerId, q.amount)), sign(q.amount), tone(q.amount))).join('') || ledger('ไม่ได้ไม่เสีย', '0')}${ledger('รวมรอบนี้', sign(x.roundScore), 'ttl')}</ul>`;
  if (!x.hand) return `<div class="rs-more">${from}</div>`; // เซิร์ฟเวอร์รุ่นก่อนยังไม่ส่งไพ่มา
  const own = x.laid.filter((c) => (c.to ?? x.playerId) === x.playerId);
  // ใบที่ฝากเข้าชุดเพื่อน: แยกกลุ่มตามเจ้าของชุด ใช้สีประจำตัวของเจ้าของ + ชื่อกำกับ
  const lays = view.players.filter((p) => p.id !== x.playerId && x.laid.some((c) => c.to === p.id)).map((p) => { const cs = x.laid.filter((c) => c.to === p.id); return ledger(`ฝากเข้าชุดของ <span class="to">${nameOf(p.id)}</span>`, points(cs), `lay ${tint(p.id)}`, cs); }).join('');
  return `<div class="rs-more">${from}<h3>แต้มสุทธิจากไพ่</h3><ul class="led">${own.length ? ledger(`ไพ่ที่เกิด ${own.length} ใบ`, points(own), '', own) : ledger('ไม่มีไพ่ที่เกิด', '0')}${lays}${lays ? ledger('รวมแต้มเกิด นับใบที่ฝากด้วย', x.laidPoints) : ''}${x.hand.length ? ledger(shut ? 'หักใบปิด' : `หักไพ่ค้างมือ ${x.hand.length} ใบ`, sign(-x.handPoints), '', inHand(x)) : ''}${ledger('สุทธิ', flat(x.net), 'ttl')}</ul></div>`;
}
const allOpen = () => $$('.rs details').every((d) => d.open);
const openLabel = () => { const b = $('[data-do=openall]'); if (b) b.textContent = allOpen() ? 'หุบทั้งหมด' : 'กางทั้งหมด'; };
app.addEventListener('toggle', openLabel, true);
// ปุ่ม "พร้อม": เพื่อนกดเมื่ออ่านแต้มจบ เจ้าของห้องแจกได้เมื่อทุกคนกด หรือรอครบเวลา
let readyTimer = null;
function nextBtn() {
  const wait = view.readyWait?.length ?? 0; // เซิร์ฟเวอร์รุ่นก่อนไม่ส่งมา = แจกได้เลย
  view.readyAt ??= performance.now() + (view.readyLeftMs ?? 0);
  const left = view.readyAt - performance.now(); const locked = wait > 0 && left > 0;
  clearTimeout(readyTimer); if (locked) readyTimer = setTimeout(refresh, left + 200);
  return `<button class="btn go" data-do="next" ${locked ? 'disabled' : ''}>${locked ? `รอพร้อมอีก ${wait} คน` : wait ? 'แจกเลย ไม่รอแล้ว' : 'แจกรอบต่อไป'}</button>`;
}
const readyBtn = () => (view.ready?.includes(view.you) ? '<p class="waitline">พร้อมแล้ว รอเจ้าของห้องแจก</p>' : '<button class="btn go" data-do="ready">พร้อม</button>');
function summary() {
  const again = screen === 'summary'; const open = new Set($$('.rs details[open]').map((d) => d.dataset.p)); const at = again ? [scrollY, $('.rs-board')?.scrollTop ?? 0] : [0, 0];
  screen = 'summary'; const s = view.lastSummary; const host = view.you === view.hostId;
  const last = view.round.events.find((e) => /KNOCK|STOCK/.test(e.type)); const why = whyRank(s, last, nameOf);
  app.innerHTML = `<main class="rs mat${again ? '' : ' new'}">${sndBtn()}${heroHtml(s, last)}
    <section class="paper rs-board" aria-label="แต้มรอบนี้"><div class="rs-cap"><h2>แต้มรอบนี้</h2><button type="button" class="link" data-do="openall" data-k="openall">กางทั้งหมด</button></div>
    ${recapHtml(s)}<ol>${s.rows.slice().sort((a, b) => b.roundScore - a.roundScore).map((x) => rowHtml(x, s, last, open)).join('')}</ol>${why ? `<p class="note">${why}</p>` : ''}</section>
    <footer class="rs-foot">${host ? `${nextBtn()}<button class="btn" data-do="end">จบแมตช์${money() ? ' คิดเงิน' : ''}</button>` : readyBtn()}${emoBtn('btn emo-f')}</footer></main>`;
  openLabel(); scrollTo(0, at[0]); $('.rs-board').scrollTop = at[1];
}
function match() {
  screen = 'match'; const rows = view.finalSummary.slice().sort((a, b) => b.totalScore - a.totalScore); const pay = settle(rows); const host = view.you === view.hostId;
  app.innerHTML = `<main class="sum fin mat"><section class="paper">${sndBtn()}<h1>${money() ? 'คิดเงินจบแมตช์' : 'สรุปแต้มจบแมตช์'}</h1><ol class="rows">${rows.map((x, i) => `<li class="${tint(x.playerId)} ${i === 0 ? 'win' : ''}"><span class="fr">${ava(x.playerId)}${((n) => `<i class="medal m${n}" aria-label="อันดับ ${n}">${n}</i>`)(1 + rows.filter((q) => q.totalScore > x.totalScore).length)}</span><span class="nm">${nameOf(x.playerId)}${P(x.playerId)?.connected === false ? '<small class="off">หลุดอยู่</small>' : ''}</span><b class="big ${tone(x.totalScore)}">${money() ? baht(x.money) : sign(x.totalScore)}</b>${money() ? `<span class="tot">${sign(x.totalScore)} คะแนน</span>` : ''}</li>`).join('')}</ol></section>
    <section class="paper">${!money() ? `<h2>เล่นต่อไหม</h2><p class="note">${NO_MONEY}</p>` : `<h2>ใครจ่ายใคร</h2>${pay.length ? `<ul class="pay">${pay.map((p) => `<li>${ava(p.from)}<span>${nameOf(p.from)} จ่าย ${nameOf(p.to)}</span><b>${p.amount}฿</b></li>`).join('')}</ul>` : '<p class="note">เสมอกันหมด ไม่ต้องจ่าย</p>'}
    <p class="note">แอปแค่จดยอดให้ ไม่มีการโอนเงินในนี้</p>`}${!money() && host ? '<button class="btn go" data-do="again">เล่นใหม่ หรือปรับบอท</button>' : ''}<button class="btn${money() ? ' go' : ''}" data-do="copysum">คัดลอกสรุปไปส่งในแชท</button><div class="row">${money() && host ? '<button class="btn" data-do="again">เล่นแมตช์ใหม่</button>' : ''}<button class="btn" data-do="leave">ออกจากห้อง</button></div></section></main>`;
}
const sumText = () => { const raw = (id) => P(id)?.name ?? 'ผู้เล่น'; const rows = view.finalSummary.slice().sort((a, b) => b.money - a.money); if (!money()) return `สรุปดัมมี่ ห้อง ${view.code}\n${rows.map((x) => `${x.name}${P(x.playerId)?.bot ? ` (บอท${LV[P(x.playerId).bot][0]})` : ''} ${sign(x.totalScore)} แต้ม`).join('\n')}`; return `สรุปดัมมี่ ห้อง ${view.code}\n${rows.map((x) => `${x.name} ${baht(x.money)}`).join('\n')}\n\n${settle(rows).map((p) => `${raw(p.from)} จ่าย ${raw(p.to)} ${p.amount}฿`).join('\n')}`; };

// ---------- แผ่นเลื่อน ----------
function openSheet(title, html, cls = '') { sheet.className = cls; sheet.innerHTML = `<div class="sh"><header><h2>${title}</h2>${clock && isTurn(view) ? RING : ''}<button class="ib" data-do="close" aria-label="ปิด">✕</button></header><div class="body">${html}</div></div>`; if (!sheet.open) sheet.showModal(); }
function closeSheet() { if (sheet.open) sheet.close(); }
sheet.addEventListener('click', (e) => { if (e.target === sheet) closeSheet(); });
// บอกให้ชัดเมื่อแตะใบที่ต่อชุดบนโต๊ะได้ แต่เอาจากกองมาฝากเลยไม่ได้
const noPick = (r, i) => (r.youMelded && r.melds.some((m) => canLayOff(r.discard[i], meldCards(m)))
  ? 'ฝากจากกองเลยไม่ได้ ต้องเกิดจากกองก่อน แล้วค่อยฝาก' : 'ใบนี้ยังเข้าชุดกับไพ่ในมือไม่ได้');
function pickSheet(only) {
  const all = pickOptions(view.round); const opts = only == null ? all : all.filter((o) => o.i === only);
  if (!opts.length) { toast(only == null ? 'ตอนนี้ยังไม่มีใบในกองที่เกิดได้' : noPick(view.round, only)); return; }
  openSheet(only == null ? 'เกิดแบบไหน' : 'ใช้ใบนี้ทำอะไร', `<div class="opts">${opts.map((o) => { const k = all.indexOf(o);
    return `<button type="button" class="opt" data-opt="${k}"><span class="ot"><b>เกิด${isValidSet(o.cards) ? 'ตอง' : 'เรียง'}ด้วย ${o.target.rank}${GLYPH[o.target.suit]}\uFE0E</b>${o.head ? '<i class="tag">เกิดหัว +3</i>' : ''}${o.speto ? '<i class="tag">สเปโต +3</i>' : ''}</span>
      ${mini(tidy(o.cards), o.target.id)}<span class="gain">${o.gain.length ? `ติดมาเข้ามืออีก ${o.gain.length} ใบ ${mini(o.gain)}` : 'ไม่มีไพ่ติดมา'}</span></button>`; }).join('')}</div>`, 'pick');
}
const rulesSheet = (tab) => { openSheet('กติกา', rulebook(tab, { card: (c, o) => card(c, { head: false, ...o }), back: '<span class="back" aria-hidden="true"></span>', ngoh: view?.ngohRule }), 'rulebook'); };
const sw = (k, t, d) => `<label class="sw"><span><b>${t}</b><small>${d}</small></span><input type="checkbox" role="switch" data-pref="${k}" ${prefs[k] ? 'checked' : ''}></label>`;
function menuSheet() {
  const host = view.you === view.hostId; const bots = view.players.filter((p) => p.bot);
  const lvs = bots.length ? `<section class="botset"><h3>ระดับบอท</h3><ul>${bots.map((p) => `<li>${ava(p.id)}<span class="nm">${esc(p.name)}</span>${host ? lvPick(p.id, p.name, p.bot) : `<span class="st">${LV[p.bot][0]} ${pips(p.bot)}</span>`}</li>`).join('')}</ul><p class="note">${host ? 'เปลี่ยนกลางเกมได้ มีผลตั้งแต่ตาถัดไปของบอท' : 'เจ้าของห้องเป็นคนปรับระดับ'}</p></section>` : '';
  openSheet(`ห้อง ${view.code}`, `<p class="note">กติกาคนโง่ของวงนี้ <b>${ngohName()}</b></p>${lvs}${sw('assist', 'ตัวช่วยเล่น', 'บอกใบที่เกิดได้ ชุดในมือ และเตือนก่อนทิ้งดัมมี่')}${sw('sound', 'เสียงประกอบ', 'เสียงไพ่ เสียงเตือนตาคุณ และนับถอยหลัง')}${sw('emotes', 'สติกเกอร์จากเพื่อน', 'ปิดแล้วจะไม่เห็นที่เพื่อนแซว')}${sw('four', 'ไพ่ 4 สี', 'แยกสีทุกดอก มองง่ายขึ้นบนจอเล็ก')}<div class="stack"><button class="btn" data-do="rules">กติกาแบบมีภาพ</button>${host ? `<button class="btn risk" data-do="askend">จบแมตช์${money() ? ' คิดเงินเลย' : ''}</button>` : ''}</div>`);
}
sheet.addEventListener('change', (e) => { const k = e.target.dataset.pref; if (!k) return; setPref(k, e.target.checked); });
function setPref(k, on) {
  prefs[k] = on; try { localStorage.setItem('dummy-prefs', JSON.stringify(prefs)); } catch { /* ไม่เป็นไร */ }
  document.body.classList.toggle('four', prefs.four);
  if (k === 'assist') { sel = new Set(); toast(on ? 'เปิดตัวช่วยแล้ว' : 'ปิดตัวช่วยแล้ว เลือกไพ่เองทั้งหมด'); }
  if (k === 'sound') { toast(on ? 'เปิดเสียงแล้ว' : 'ปิดเสียงแล้ว'); if (on) setTimeout(() => sfx('turn'), 60);
    $$('[data-do=sound]').forEach((b) => { b.setAttribute('aria-checked', on); b.innerHTML = ico(on ? 'snd' : 'mute'); }); return; } // แก้เฉพาะปุ่ม ไม่วาดทั้งหน้าใหม่
  if (k === 'emotes') { bubbles.clear(); toast(on ? 'เปิดสติกเกอร์เพื่อนแล้ว' : 'ปิดสติกเกอร์เพื่อนแล้ว'); return; }
  draw();
}

// จบแมตช์ตอนนี้แล้วรอบนี้นับไหม: จบรอบแล้วนับ · กำลังจับไพ่ ระบบเลือกการ์ดที่เหลือให้แล้วนับ · ยังเล่นอยู่ไม่นับ
const endNote = () => { const what = money() ? 'คิดเงิน' : 'สรุปแต้ม'; const at = view.round?.status;
  return at === 'ENDED' ? `${what}ทั้งวงเลย นับแต้มรอบนี้ด้วย จบแล้วกลับมาเล่นต่อไม่ได้`
    : at === 'LOTS' ? `ระบบจะเลือกไพ่ให้คนที่ยังไม่ได้เลือก แล้ว${what}ทั้งวงเลย นับแต้มรอบนี้ด้วย`
      : `แต้มของรอบที่กำลังเล่นอยู่จะไม่ถูกนับ ${what}จากรอบที่จบแล้วเท่านั้น`; };

// ---------- คลิกทั้งหมด ----------
// Android และคอม: กันเมนูกดค้าง/คลิกขวา (iPhone กันด้วย CSS)
document.addEventListener('contextmenu', (e) => { if (!e.target.closest('input,textarea')) e.preventDefault(); });
const link = () => `${location.origin}${location.pathname}?room=${view.code}`;
async function copy(t, ok) {
  try { await navigator.clipboard.writeText(t); toast(ok); } catch { const a = document.createElement('textarea'); a.value = t; document.body.append(a); a.select(); const done = document.execCommand('copy'); a.remove(); toast(done ? ok : 'คัดลอกไม่ได้ ลองใหม่อีกครั้ง'); }
}
const DO = {
  cont: () => (stage === 'look' ? onward('next') : step('done')), lot: (t) => act('PICK_LOT', { index: +t.dataset.i }),
  undo: () => act('UNDO'),
  draw: () => { if (view.round.phase === 'DRAW') act('DRAW_STOCK'); }, pass: () => act('PASS'), pick: () => (prefs.assist ? pickSheet() : pickSolo()), assist: () => setPref('assist', !prefs.assist), sound: () => setPref('sound', !prefs.sound), speto: () => act('SHOW_SPETO'),
  meld: () => { const k = checkMeld(selected(), view.round); if (k.ok) act('MELD', { cardIds: selected().map((c) => c.id) }); else toast(k.why); },
  layoff: () => { if (!prefs.assist) { toast('แตะชุดบนโต๊ะที่จะฝากใบนี้'); return; } const c = selected()[0]; const t = layoffTargets(c, view.round); if (t.length === 1) act('LAYOFF', { cardId: c.id, meldId: t[0].id }); else openSheet('ฝากเข้าชุดไหน', `<div class="opts">${t.map((m) => `<button type="button" class="opt" data-lay="${m.id}" data-c="${c.id}"><span class="ot"><b>ชุดของ${nameOf(m.ownerId)}</b></span>${mini(tidy([...meldCards(m), c]), c.id)}</button>`).join('')}</div>`, 'pick'); },
  discard: () => act('DISCARD', { cardId: selected()[0].id }), knock: () => act('KNOCK', { faceDownCardId: view.round.yourHand[0].id }),
  sort: () => { sort = { set: 'suit', suit: 'rank', rank: prefs.assist ? 'set' : 'suit', own: prefs.assist ? 'set' : 'suit' }[sortNow()]; draw(); },
  menu: menuSheet, rules: () => rulesSheet(), rtab: (t) => { rulesSheet(t.dataset.rt); $(`[data-rt=${t.dataset.rt}]`, sheet)?.focus({ preventScroll: true }); sheet.scrollTop = 0; }, close: closeSheet, score: () => openSheet('แต้มในวง', scoreHtml(), 'tallys'),
  start: () => send('room:start'), next: (t) => { t.disabled = true; reset(); send('round:next').then((ok) => { if (!ok) t.disabled = false; }); }, ready: () => send('round:ready'), end: () => DO.askend(), again: () => { reset(); send('room:newMatch'); },
  askend: () => { steps.step(); openSheet('จบแมตช์ตอนนี้?', `<p>${endNote()}</p><div class="stack"><button class="btn risk" data-do="endnow">จบแมตช์</button><button class="btn go" data-do="close">เล่นต่อ</button></div>`); },
  endnow: () => { closeSheet(); send('room:close'); },
  addbot: () => send('bot:add', { level: 'mid' }), delbot: (t) => send('bot:remove', { id: t.dataset.who }),
  fillbots: async () => { for (let k = 4 - view.players.length; k > 0; k--) if (!await send('bot:add', { level: 'mid' })) return; },
  lvl: async (t) => { const { who, lv } = t.dataset; if (!await send('bot:level', { id: who, level: lv })) return; $$(`#sheet [data-do=lvl][data-who="${who}"]`).forEach((b) => b.setAttribute('aria-pressed', b.dataset.lv === lv)); sfx('tap'); },
  flvl: (t) => { form.bots[+t.dataset.who] = t.dataset.lv; $$(`[data-do=flvl][data-who="${t.dataset.who}"]`).forEach((b) => b.setAttribute('aria-pressed', b === t)); sfx('tap'); },
  leave: async () => { if (await send('room:leave')) toLobby(); },
  emotes: () => openSheet('ส่งให้วง', `${emoteButtons()}${prefs.emotes ? '' : '<p class="note">ตอนนี้ปิดสติกเกอร์จากเพื่อนอยู่ เปิดได้ในเมนู</p>'}`, 'emo'),
  emote: async (t) => {
    closeSheet(); const now = performance.now(); if (now < quietUntil) { toast('ส่งถี่ไป รอแป๊บ'); return; }
    quietUntil = now + EMOTE_GAP_MS; if (!await send('emote:send', { id: t.dataset.emo })) quietUntil = 0;
  },
  install: () => { const way = installer.way(); if (way === 'prompt') installer.prompt(); else openSheet('ปักไว้หน้าจอมือถือ', INSTALL_HELP[way]); },
  openall: () => { const on = !allOpen(); $$('.rs details').forEach((d) => { d.open = on; }); },
  gonewait: () => { closeSheet(); send('peer:resolve', { decision: 'wait' }); },
  goneend: () => { closeSheet(); send('peer:resolve', { decision: 'end' }); },
  copy: () => copy(link(), 'คัดลอกลิงก์แล้ว ส่งให้เพื่อนได้เลย'), copysum: () => copy(sumText(), 'คัดลอกสรุปแล้ว'),
  share: async () => { if (navigator.share) { try { await navigator.share({ title: 'ดัมมี่ไทย', text: `มาเล่นดัมมี่กัน ห้อง ${view.code}`, url: link() }); return; } catch (e) { if (e.name === 'AbortError') return; } } DO.copy(); },
};
// จดจุดที่แตะก่อนตัวอื่น (รวมปุ่มบนภาพใหญ่) เพื่อรู้ว่าแตะไหนที่พาเปลี่ยนหน้า
document.addEventListener('click', (e) => steps.tap(e.clientX, e.clientY), true);
document.addEventListener('click', (e) => {
  const t = e.target.closest('[data-do],[data-tab],[data-hand],[data-dig],button[data-mid],[data-grp],[data-opt],[data-lay]'); if (!t || t.disabled) return; const d = t.dataset;
  if (d.do) { if (steps.soon(d.do, e.clientX, e.clientY)) return; if (!t.closest('.acts') || live(d.do)) DO[d.do](t); } else if (d.tab) { form.tab = d.tab; lobby(); $(`[data-tab="${d.tab}"]`).focus(); }
  else if (d.hand) { if (drag.just) return; sel.has(d.hand) ? sel.delete(d.hand) : sel.add(d.hand); sfx('tap'); draw(); }
  else if (d.dig) { const r = view.round; if (r.playerIds[r.currentSeat] !== view.you) toast('รอถึงตาคุณก่อน'); else if (r.phase !== 'DRAW') toast('เกิดจากกองได้ก่อนจั่วเท่านั้น'); else if (prefs.assist) pickSheet(+d.dig); else { const { id } = r.discard[+d.dig]; sel.has(id) ? sel.delete(id) : sel.add(id); draw(); } }
  else if (d.opt) { const o = pickOptions(view.round)[+d.opt]; act('PICK_DISCARD', { targetIndex: o.i, plan: o.plan }); }
  else if (d.lay) act('LAYOFF', { cardId: d.c, meldId: d.lay });
  else if (d.grp) { const g = d.grp.split(','); const on = g.every((id) => sel.has(id)) && sel.size === g.length; sel = new Set(on ? [] : g); draw(); }
  else if (d.mid) layTo(selected()[0], d.mid);
});

// ---------- ลากไพ่: จัดมือ / วางที่กอง = ทิ้ง / วางที่ชุด = ฝาก ----------
const drag = { just: false };
// เก็บใบที่ลอยตามนิ้วให้หมดเสมอ ไม่ว่าการลากจะจบแบบไหน
function dropGhost() {
  drag.id = null; drag.ghost = null; $$('.card.drag').forEach((x) => x.remove());
  $$('.drop').forEach((x) => x.classList.remove('drop')); $$('.gone').forEach((x) => x.classList.remove('gone'));
}
// นิ้วแรกแตะใหม่ทั้งที่ยังมีการลากค้าง = จังหวะยกนิ้วครั้งก่อนหายไป (สลับแอป ปัดขอบจอ) ให้ล้างก่อน
addEventListener('pointerdown', (e) => { if (drag.id && e.isPrimary) dropGhost(); }, true);
// ลากได้ทีละใบ นิ้วที่สองที่แตะไพ่ระหว่างลากไม่นับ
app.addEventListener('pointerdown', (e) => { const el = e.target.closest('[data-hand]'); if (!el || e.button || drag.id) return; Object.assign(drag, { id: el.dataset.hand, el, x: e.clientX, y: e.clientY, pid: e.pointerId, ghost: null }); });
addEventListener('pointermove', (e) => {
  if (!drag.id || e.pointerId !== drag.pid) return;
  if (!drag.ghost) {
    if (Math.hypot(e.clientX - drag.x, e.clientY - drag.y) < 9) return;
    if (!drag.el.isConnected) drag.el = $(`[data-hand="${drag.id}"]`); if (!drag.el) { drag.id = null; return; }
    const b = drag.el.getBoundingClientRect(); drag.ghost = drag.el.cloneNode(true); drag.ghost.classList.add('drag'); drag.ghost.removeAttribute('data-hand'); Object.assign(drag.ghost.style, { width: `${b.width}px`, height: `${b.height}px` });
    drag.ox = b.width / 2; drag.oy = b.height * 0.7; drag.ghost.style.setProperty('--cw', `${b.width}px`); document.body.append(drag.ghost); mark();
    // โต๊ะวาดใหม่ระหว่างลาก ไพ่ใบเดิมจะถูกเปลี่ยนตัว จึงให้ app ที่อยู่ถาวรรับจังหวะยกนิ้วแทน
    try { app.setPointerCapture(e.pointerId); } catch { /* นิ้วถูกยกไปแล้ว */ }
  }
  drag.el = $(`[data-hand="${drag.id}"]`) || drag.el; drag.el.classList.add('gone');
  drag.ghost.style.transform = `translate(${e.clientX - drag.ox}px,${e.clientY - drag.oy}px)`;
});
// โต๊ะอาจวาดใหม่ระหว่างลาก (เพื่อนเล่นอยู่) จึงคำนวณจุดวางใหม่ทุกครั้งที่วาด
function mark() {
  const r = view.round; const c = r.yourHand.find((q) => q.id === drag.id); drag.can = []; if (!c || screen !== 'table') return;
  if (r.allowedActions.includes('DISCARD')) $('.pile').classList.add('drop');
  if (r.allowedActions.includes('LAYOFF')) drag.can = (prefs.assist ? layoffTargets(c, r) : r.melds).map((m) => m.id);
  drag.can.forEach((id) => $(`[data-mid="${id}"]`)?.classList.add('drop')); $(`[data-hand="${drag.id}"]`)?.classList.add('gone');
}
function endDrag(e) {
  if (!drag.id || e.pointerId !== drag.pid) return; const { id, ghost, can = [] } = drag; dropGhost(); if (!ghost) return;
  drag.just = true; setTimeout(() => { drag.just = false; }, 60); if (screen !== 'table') return;
  if (e.type !== 'pointerup') { draw(); return; }
  const under = document.elementFromPoint(e.clientX, e.clientY); const mid = under?.closest('[data-mid]')?.dataset.mid; const r = view.round;
  if (mid && can.includes(mid)) { draw(); layTo(r.yourHand.find((q) => q.id === id), mid); return; }
  if (under?.closest('.pile') && r.allowedActions.includes('DISCARD')) { act('DISCARD', { cardId: id }); return; }
  const h = under?.closest('.hand'); if (h) { const c = under.closest('[data-hand]'); hand(); order = order.filter((x) => x !== id);
    if (c && c.dataset.hand !== id) { const b = c.getBoundingClientRect(); order.splice(order.indexOf(c.dataset.hand) + (e.clientX > b.left + b.width * 0.35 ? 1 : 0), 0, id); } else if (!c) order.push(id); else order = view.round.yourHand.map((q) => q.id); sort = 'own'; }
  draw();
}
addEventListener('pointerup', endDrag); addEventListener('pointercancel', endDrag);
app.addEventListener('lostpointercapture', (e) => { if (e.target === app) endDrag(e); });
addEventListener('blur', dropGhost); document.addEventListener('visibilitychange', () => { if (document.hidden) dropGhost(); });

// ---------- วาด ----------
function reset() { sel = new Set(); fresh.clear(); sort = 'set'; order = []; snap.counts = snap.turn = snap.left = null; stage = null; lotsHtml = ''; flashQ.length = 0; moment.hide(); closeSheet(); }
function toLobby() { Net.session.clear(); view = null; asked = new Set(); reset(); bubbles.clear(); lobby(); lockNet(); }
function draw() { render(); if (drag.ghost && screen !== 'table') dropGhost(); lockNet(); paintClock(); bubbles.place(); }
function render() {
  if (!view) return lobby();
  if (view.status === 'WAITING') return waiting();
  if (view.status === 'FINISHED') return match();
  if (stage === 'lots' && view.round?.lots) return lots();
  if (view.awaitingNextRound && stage !== 'moment' && stage !== 'look') return summary();
  table(); if (drag.ghost) mark();
}
// ถ้าวาดใหม่ตอนนิ้วกำลังกดอยู่ ปุ่มใต้นิ้วจะถูกเปลี่ยนตัวแล้วการแตะหาย จึงรอให้ยกนิ้วก่อน
let pressing = false; let dirty = false;
addEventListener('pointerdown', () => { pressing = true; }, true);
const lift = () => setTimeout(() => { pressing = false; if (dirty) { dirty = false; draw(); } }, 50);
addEventListener('pointerup', lift, true); addEventListener('pointercancel', lift, true);
const refresh = () => { if (pressing && !drag.ghost) dirty = true; else draw(); };
// ---------- นาฬิกาต่อตา ----------
// เซิร์ฟเวอร์เป็นคนตัดสินว่าหมดเวลา ที่นี่แค่นับให้เห็น · เร่ง 2 ขั้น: 10 วิ = เตือน, 5 วิ = เร่ง
let clock = null; let spoke = ''; let gaveUp = false; let lastLevel = '';
const RING = '<span class="ring" role="timer" aria-label="เวลาที่เหลือ"><b data-clk></b></span>';
const leftMs = () => (clock ? Math.max(0, clock.end - performance.now()) : 0);
const level = () => { if (!clock || screen === 'summary' || view?.awaitingNextRound) return ''; const s = Math.ceil(leftMs() / 1000); return s <= 5 ? 'rush' : s <= 10 ? 'warn' : ''; };
function setClock(v) {
  const c = v.turnClock; const key = c ? `${v.round.headId}${v.round.turnNo}` : '';
  if (!c) { clock = null; return; }
  if (clock?.key !== key) { gaveUp = false; spoke = ''; }
  clock = { key, total: c.seconds * 1000, end: performance.now() + c.leftMs };
}
// โชว์ใบที่จะหลุดมือตอนหมดเวลาเฉพาะใบที่ผู้เล่นเลือกค้างไว้เอง · ใบที่ระบบเลือกให้ไม่โชว์ ไม่งั้นเดาได้ว่าใบไหนทิ้งเต็ม
const held = () => { const s = selected(); return s.length === 1 && view.round.allowedActions.includes('DISCARD') && view.round.yourHand.length > 1 && !warnDummy(s[0], view.round) ? s[0].id : null; };
function autoCard() { const r = view.round; if (r.phase !== 'ACTION') return null; const [a, p] = timeoutMove(r); return a === 'DISCARD' ? held() : null; }
const cardName = (id) => `${id.slice(1)}${GLYPH[id[0]]}\uFE0E`;
function hurry(hint) {
  if (!level() || !isTurn(view) || sel.size > 1 || (sel.size === 1 && !held())) return hint;
  const r = view.round; const [a] = timeoutMove(r);
  if (a === 'DISCARD' && !held()) return 'หมดเวลาระบบทิ้งให้ แตะเลือกได้';
  return `หมดเวลาจะ${{ PASS: 'ผ่านให้ จบรอบ', DRAW_STOCK: 'จั่วและทิ้งให้', KNOCK: 'น็อคให้', MELD: 'ลงต่อและน็อคให้', LAYOFF: 'ลงต่อและน็อคให้', DISCARD: held() && `ทิ้ง ${cardName(held())} ให้` }[a]}`;
}
function paintClock() {
  const lv = level(); const mine = !!clock && isTurn(view) && screen === 'table' && !view.awaitingNextRound; const left = leftMs(); const s = clock ? Math.min(Math.ceil(left / 1000), clock.total / 1000) : 0;
  paintLot();
  document.body.dataset.rush = lv && screen === 'table' ? `${mine ? 'me' : 'they'} ${lv}` : '';
  if (!clock) { lastLevel = ''; return; }
  const t = Math.min(1, left / clock.total).toFixed(3);
  $$('[data-clk]').forEach((e) => { if (e.textContent !== String(s)) e.textContent = s; }); $$('.ring,.drain').forEach((e) => e.style.setProperty('--t', t));
  if (!mine) { lastLevel = ''; return; }
  if (lv !== lastLevel) { lastLevel = lv; refresh(); if (lv === 'warn') $('#say').textContent = `เหลือ ${s} วินาที`; }
  if (lv && s > 0 && spoke !== `${clock.key}:${s}`) { // วินาทีละครั้ง
    spoke = `${clock.key}:${s}`; sfx(s <= 3 ? 'last' : s <= 5 ? 'tock' : 'tick');
    if (s <= 5) { navigator.vibrate?.(s <= 3 ? [35, 60, 35] : 35); const b = $('#count'); b.textContent = s; if (!calm.matches) b.animate([{ scale: 1.5, opacity: 0 }, { scale: 1, opacity: 1, offset: 0.18 }, { scale: 0.96, opacity: 0.85 }], { duration: 900, easing: 'cubic-bezier(.2,.8,.25,1)' }); }
  }
  if (!left && !gaveUp) { gaveUp = true; const id = view.round.phase === 'ACTION' && held(); if (id) { act('DISCARD', { cardId: id }); toast(`หมดเวลา ทิ้ง ${cardName(id)} ที่เลือกไว้`); sfx('timeout'); } }
}
let lotSpoke = 0;
function paintLot() {
  if (view?.round?.status !== 'LOTS') return; const s = lotSec();
  $$('[data-lotclk]').forEach((e) => { if (e.textContent !== String(s)) e.textContent = s; e.classList.toggle('low', s <= 10); });
  if (s > 0 && s <= 5 && s !== lotSpoke && mustPick(view.round.lots, view.you)) { sfx(s <= 3 ? 'last' : 'tock'); navigator.vibrate?.(35); }
  lotSpoke = s;
}
setInterval(paintClock, 100);
function autoNews(prev, v) { // บอกทั้งวงว่าใครหมดเวลาและระบบทำอะไรให้
  const a = v.lastAuto; if (!a || !prev || prev.lastAuto?.seq === a.seq) return; const me = a.by === v.you;
  const what = a.action === 'KNOCK' ? 'น็อค' : a.action === 'PASS' ? 'ผ่าน' : a.cardId ? `ทิ้ง ${cardName(a.cardId)} ` : 'เล่น';
  toast(`${me ? '' : `${P(a.by)?.name ?? 'เพื่อน'} `}หมดเวลา ระบบ${what}ให้แล้ว${me && a.count >= 2 && v.settings.turnSeconds > 10 ? ' ตาหน้าเหลือ 10 วิ จนกว่าจะเล่นเอง' : ''}`);
  if (me) { sfx('timeout'); sel = new Set(); }
}
// ---------- เน็ตเราหลุด ----------
const NEEDS_NET = ['draw', 'undo', 'pass', 'pick', 'meld', 'layoff', 'discard', 'knock', 'speto', 'start', 'next', 'ready', 'end', 'again', 'leave', 'endnow', 'gonewait', 'goneend', 'addbot', 'delbot', 'fillbots', 'lvl', 'emotes', 'emote', 'lot'];
function lockNet() {
  $('#net').hidden = !offline || screen === 'table'; // บนโต๊ะใช้แถบใต้แถบบนแทน
  if (offline) $$(NEEDS_NET.map((d) => `[data-do="${d}"]`).join()).forEach((b) => { b.disabled = true; });
}
function setOffline(on) {
  if (offline === on) return; offline = on;
  if (!on) $$('button:disabled', sheet).forEach((b) => { b.disabled = false; }); // แผ่นที่เปิดค้างไว้ไม่ถูกวาดใหม่
  if (on && sheet.classList.contains('pick')) closeSheet();
  if (view) draw(); else lockNet(); // ล็อบบี้ไม่ต้องวาดใหม่ (กำลังพิมพ์อยู่)
}
async function onConnect() {
  const s = Net.session.load();
  if (s) {
    const r = await Net.emit('room:rejoin', s);
    if (r.offline) return; // หลุดอีก รอรอบต่อไป
    if (!r.ok) { toLobby(); toast('ห้องนี้ปิดไปแล้ว'); }
  }
  setOffline(false);
}
Net.on('connect', onConnect);
Net.on('room:emote', onEmote);
Net.on('disconnect', () => setOffline(true));
Net.on('connect_error', () => setOffline(true));

// ---------- เพื่อนหลุดเกินเวลา (เฉพาะเจ้าของห้อง) + โอนสิทธิ์ ----------
// อ่านจาก state ทุกครั้ง เจ้าของใหม่และเจ้าของที่รีเฟรชจึงเห็นแผ่นเหมือนกัน
function syncGone() {
  const { names, ids, fresh } = goneState(view, asked); asked = ids;
  const open = sheet.open && sheet.classList.contains('peergone');
  if (!names.length) { if (open) closeSheet(); return; }
  const title = `${names.map(esc).join(', ')} หลุดไปแล้ว`;
  if (!fresh && !(open && title !== goneTitle)) return;
  goneTitle = title;
  steps.step(); // แผ่นนี้เด้งขึ้นเอง นิ้วที่กำลังแตะปุ่มข้างล่างต้องไม่ไปโดน "จบแมตช์"
  openSheet(title, '<p>รอให้เพื่อนกลับมา หรือจบแมตช์แล้วสรุปยอดจากรอบที่จบแล้ว</p><div class="stack"><button class="btn risk" data-do="goneend">จบแมตช์</button><button class="btn go" data-do="gonewait">รอต่อ</button></div>', 'peergone');
  lockNet();
}
let hostMark = ''; try { hostMark = sessionStorage.getItem('dummy-host') || ''; } catch { /* ใช้ค่าในหน่วยความจำ */ }
function hostNews(v) {
  const { mark, text } = hostNotice(hostMark, v); hostMark = mark;
  try { sessionStorage.setItem('dummy-host', mark); } catch { /* ไม่เป็นไร */ }
  if (text) toast(text);
}

Net.on('room:update', (v) => {
  // รอบใหม่ / เปลี่ยนสถานะห้อง → ล้างของที่เลือกและตัวนับของรอบเก่า
  if (view && (view.status !== v.status || (view.awaitingNextRound && !v.awaitingNextRound))) reset();
  if (stage && (v.round?.status === 'PLAYING' || view?.round?.headId !== v.round?.headId)) reset();
  const wasTable = screen === 'table'; const prev = view; view = v; lotEnd = performance.now() + (v.lotLeftMs ?? 0); if (sheet.classList.contains('pick')) closeSheet();
  const r = v.round; sel = new Set([...sel].filter((id) => r && [...r.yourHand, ...(r.phase === 'DRAW' ? r.discard : [])].some((c) => c.id === id)));
  if (r) {
    const over = r.status !== 'PLAYING' && wasTable && !stage; // เพิ่งจบรอบต่อหน้าเรา
    const news = wasTable && !stage && prev?.round ? newEvents(prev.round.events, r.events) : [];
    const laid = wasTable ? justLaid(prev?.round, r, v.you) : null; if (laid) shine(laid.ids);
    const big = over && r.status === 'LOTS' ? lotsMoment(r, nameNw) : momentOf(news, v.lastSummary, v.you, nameNw);
    if (over) { stage = big && !big.live ? 'moment' : 'look'; steps.step(); if (!sheet.classList.contains('peergone')) closeSheet(); } // แผ่นที่เปิดค้างจะบังโมเมนต์
    if (big) bigMoment(big, over ? onward : null); else syncMoment();
    if (!stage && r.status === 'LOTS') stage = 'lots'; // เพิ่งกลับเข้าห้องตอนกำลังจับไพ่
    if (prev?.round?.draft && r.events.length < prev.round.events.length) dropFlash(r.events);
    // เพื่อนเปิดไพ่ทีเดียวหลายก้าว: แต้มของเจ้าตัวรวมเป็นป้ายเดียว ไม่ต่อคิวบังโต๊ะ
    const sum = foldOwn(laid?.done && !big ? news : [], laid?.by, v.you); const rest = news.filter((e) => !sum.own.includes(e));
    if (laid?.done && !big) flash({ play: { ...laid, ...sum } });
    rest.filter((e) => !big || (big.live && e.type !== 'SHOW_SPETO')).forEach(flash);
    preloadMoments(); preloadStickers();
  }
  const myTurn = r && r.playerIds[r.currentSeat] === v.you; const was = prev?.round && prev.round.playerIds[prev.round.currentSeat] === v.you;
  if (myTurn && !was && wasTable && !v.awaitingNextRound) navigator.vibrate?.(30);
  setClock(v); cues(prev, v).forEach(([n, d]) => { if (!document.hidden || n === 'turn') sfx(n, d); });
  refresh(); if (sheet.open && sheet.classList.contains('tallys')) $('.body', sheet).innerHTML = scoreHtml();
  const up = v.status === 'WAITING' && prev?.players.find((p) => p.bot && !v.players.some((q) => q.id === p.id)); const came = up && v.players.find((p) => !p.bot && !prev.players.some((q) => q.id === p.id));
  if (came) toast(`${came.name} มาแล้ว ${up.name}ลุกให้นั่ง`);
  syncGone(); hostNews(v); autoNews(prev, v); // ข้อความต้องมาหลังแผ่น จะได้อยู่เหนือแผ่น
});
let rz; let size = ''; new ResizeObserver(() => { const now = `${app.clientWidth}x${innerHeight}`; if (now === size) return; size = now; cancelAnimationFrame(rz); rz = requestAnimationFrame(() => { if (screen === 'table') draw(); }); }).observe(document.documentElement);
document.fonts?.ready.then(() => { if (screen === 'table') draw(); });
// ฟอนต์ที่เพิ่งโหลดตอนใช้ครั้งแรกทำให้ความสูงเปลี่ยน ต้องจัดขนาดไพ่ใหม่
document.fonts?.addEventListener('loadingdone', () => { if (screen === 'table') refresh(); });

// ---------- เริ่ม ----------
const invited = new URLSearchParams(location.search).get('room');
if (invited) form = { ...form, tab: 'join', code: invited.trim().toUpperCase().slice(0, 4) };
lobby();
