// เสียงประกอบ: สร้างสดด้วย Web Audio ไม่มีไฟล์เสียง (ไม่ต้องโหลด ไม่ติดลิขสิทธิ์) โทนไม้กับระนาด
const N = { G3: 196, C4: 262, E4: 330, G4: 392, A4: 440, C5: 523, D5: 587, E5: 659, G5: 784, A5: 880, C6: 1047, D6: 1175, E6: 1319, G6: 1568 };

// voices(ctx, out) → { ชื่อเสียง: (เวลาเริ่ม) => เล่น } แยกไว้ให้เรนเดอร์ตรวจความดังได้โดยไม่ต้องเปิดลำโพง
export function voices(ctx, out) {
  const len = ctx.sampleRate; const buf = ctx.createBuffer(1, len, ctx.sampleRate); const ch = buf.getChannelData(0);
  for (let i = 0; i < len; i++) ch[i] = Math.random() * 2 - 1;
  const env = (t, v, a, d) => { const g = ctx.createGain(); g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(v, t + a); g.gain.exponentialRampToValueAtTime(0.002, t + a + d); g.gain.linearRampToValueAtTime(0, t + a + d + 0.015); g.connect(out); return g; };
  const tone = (t, f, v, d, { type = 'sine', to = f, a = 0.004 } = {}) => {
    const o = ctx.createOscillator(); o.type = type; o.frequency.setValueAtTime(f, t); if (to !== f) o.frequency.exponentialRampToValueAtTime(to, t + d);
    o.connect(env(t, v, a, d)); o.start(t); o.stop(t + a + d + 0.02);
  };
  const paper = (t, f, v, d, { to = f, q = 0.9, a = 0.006 } = {}) => { // เสียงกระดาษเสียดสี
    const s = ctx.createBufferSource(); s.buffer = buf; const b = ctx.createBiquadFilter(); b.type = 'bandpass'; b.Q.value = q;
    b.frequency.setValueAtTime(f, t); b.frequency.exponentialRampToValueAtTime(to, t + d); s.connect(b); b.connect(env(t, v, a, d)); s.start(t, Math.random() * 0.5, a + d + 0.02);
  };
  const ranad = (t, f, v = 0.3, d = 0.42) => { tone(t, f, v, d); tone(t, f * 3.93, v * 0.28, d * 0.22); paper(t, f * 5, v * 0.25, 0.018); };
  const wood = (t, f, v, d = 0.07) => { tone(t, f, v, d, { to: f * 0.72 }); paper(t, f * 3, v * 0.5, 0.02); };
  const slap = (t, v = 0.5) => { paper(t, 1900, v, 0.05, { to: 700 }); tone(t, 170, v * 0.8, 0.09, { to: 80 }); };
  return {
    tap: (t) => { paper(t, 3200, 0.9, 0.035); tone(t, 620, 0.12, 0.035, { to: 420 }); },
    draw: (t) => paper(t, 1300, 1.5, 0.19, { to: 4200, a: 0.035 }),
    discard: (t) => { paper(t, 3000, 0.8, 0.07, { to: 1500, a: 0.02 }); slap(t + 0.07, 0.5); },
    deal: (t) => { for (let i = 0; i < 7; i++) { paper(t + i * 0.075, 2200 + i * 160, 0.32, 0.05, { to: 1200 }); tone(t + i * 0.075, 150, 0.16, 0.04, { to: 90 }); } },
    meld: (t) => { [0, 0.075, 0.15].forEach((d) => slap(t + d, 0.36)); [N.C5, N.E5, N.G5].forEach((f, i) => ranad(t + i * 0.075, f, 0.26)); ranad(t + 0.27, N.C6, 0.32, 0.6); },
    lay: (t) => { slap(t, 0.36); ranad(t + 0.03, N.G4, 0.24); ranad(t + 0.12, N.C5, 0.26); },
    turn: (t) => { ranad(t, N.G5, 0.34, 0.5); ranad(t + 0.13, N.C6, 0.38, 0.7); },
    gain: (t) => [N.E5, N.G5, N.A5, N.C6, N.E6].forEach((f, i) => ranad(t + i * 0.06, f, 0.26, 0.4)),
    lose: (t) => { tone(t, N.E4, 0.24, 0.2, { type: 'triangle', to: N.C4 }); tone(t + 0.17, N.C4, 0.28, 0.36, { type: 'triangle', to: 150 }); },
    knock: (t) => { wood(t, 300, 0.75, 0.1); wood(t + 0.16, 300, 0.85, 0.12); [N.C5, N.G5, N.C6, N.E6].forEach((f, i) => ranad(t + 0.36 + i * 0.07, f, 0.3, 0.7)); },
    win: (t) => { [N.C5, N.D5, N.E5, N.G5, N.A5, N.C6].forEach((f, i) => ranad(t + i * 0.085, f, 0.28, 0.45)); [N.E5, N.G5, N.C6, N.E6].forEach((f) => ranad(t + 0.58, f, 0.2, 1.1)); },
    over: (t) => [N.G4, N.E4, N.C4].forEach((f, i) => ranad(t + i * 0.17, f, 0.3, 0.6)),
    fool: (t) => { [N.G4, N.E4 * 0.94, N.C4].forEach((f, i) => tone(t + i * 0.2, f, 0.3, 0.17, { type: 'triangle', to: f * 0.93, a: 0.012 })); tone(t + 0.6, N.G3 * 1.19, 0.34, 0.6, { type: 'triangle', to: N.G3 * 0.8, a: 0.012 }); },
    chat: (t) => { tone(t, N.A5, 0.22, 0.07, { to: N.C6 }); tone(t + 0.08, N.D6, 0.24, 0.1, { to: N.E6 }); },
    join: (t) => { ranad(t, N.C5, 0.26, 0.3); ranad(t + 0.09, N.E5, 0.26, 0.4); },
    no: (t) => { tone(t, 190, 0.3, 0.07, { type: 'triangle' }); tone(t + 0.1, 160, 0.3, 0.1, { type: 'triangle' }); },
    tick: (t) => wood(t, 760, 0.95, 0.1),
    tock: (t) => { wood(t, 1050, 0.85, 0.1); wood(t + 0.13, 820, 0.5, 0.08); },
    last: (t) => { [0, 0.16, 0.32].forEach((d, i) => wood(t + d, 1250 + i * 120, 0.7, 0.08)); },
    timeout: (t) => { tone(t, 330, 0.3, 0.5, { type: 'triangle', to: 130, a: 0.01 }); wood(t, 210, 0.7, 0.16); },
  };
}

export function createSound(on) {
  let ctx = null; let play = null;
  const wake = () => { // เบราว์เซอร์ให้เสียงดังได้หลังแตะจอครั้งแรกเท่านั้น
    if (!on()) return;
    try {
      if (!ctx) {
        if (navigator.audioSession) navigator.audioSession.type = 'ambient'; // เปิดเพลงฟังอยู่ก็ไม่ถูกตัด
        ctx = new (window.AudioContext || window.webkitAudioContext)();
        const master = ctx.createGain(); master.gain.value = 0.8; const lim = ctx.createDynamicsCompressor(); lim.threshold.value = -14; lim.ratio.value = 8;
        master.connect(lim); lim.connect(ctx.destination); play = voices(ctx, master);
      }
      if (ctx.state !== 'running') ctx.resume();
    } catch { /* ไม่มีเสียงก็เล่นได้ */ }
  };
  ['pointerup', 'click', 'keydown'].forEach((e) => addEventListener(e, wake, true));
  return (name, delay = 0) => { if (on() && ctx?.state === 'running' && play[name]) play[name](ctx.currentTime + 0.01 + delay); };
}
