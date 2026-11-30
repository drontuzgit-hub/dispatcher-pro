// Звуки синтезируются прямо в браузере (Web Audio) — 0 КБ файлов, без проблем с лицензиями.
// В офлайн-пакете можно будет заменить на записи CC0 с Freesound.

let ctx = null;
function ac() {
  if (!ctx) ctx = new (window.AudioContext || window.webkitAudioContext)();
  if (ctx.state === 'suspended') ctx.resume();
  return ctx;
}

function ping(t0, freq, dur, vol, type = 'sine') {
  const c = ac();
  const o = c.createOscillator();
  const g = c.createGain();
  o.type = type;
  o.frequency.setValueAtTime(freq, t0);
  g.gain.setValueAtTime(0.0001, t0);
  g.gain.exponentialRampToValueAtTime(vol, t0 + 0.005);
  g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
  o.connect(g).connect(c.destination);
  o.start(t0);
  o.stop(t0 + dur + 0.05);
}

function noiseBurst(t0, dur, vol, freq = 2000, q = 1) {
  const c = ac();
  const len = Math.floor(c.sampleRate * dur);
  const buf = c.createBuffer(1, len, c.sampleRate);
  const d = buf.getChannelData(0);
  for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / len);
  const src = c.createBufferSource();
  src.buffer = buf;
  const f = c.createBiquadFilter();
  f.type = 'bandpass'; f.frequency.value = freq; f.Q.value = q;
  const g = c.createGain(); g.gain.value = vol;
  src.connect(f).connect(g).connect(c.destination);
  src.start(t0);
}

// Чоканье: разные сосуды и случайные вариации
export function clink(kind = 'shot', count = 2) {
  const c = ac();
  const t = c.currentTime + 0.02;
  const v = 0.85 + Math.random() * 0.3;
  for (let i = 0; i < Math.min(count, 5); i++) {
    const ti = t + i * (0.04 + Math.random() * 0.05);
    if (kind === 'shot') {
      ping(ti, 2400 * v, 0.35, 0.25);
      ping(ti, 3900 * v, 0.2, 0.12);
      noiseBurst(ti, 0.03, 0.4, 5000, 2);
    } else if (kind === 'mug') {
      ping(ti, 620 * v, 0.25, 0.3, 'triangle');
      ping(ti, 1500 * v, 0.15, 0.1);
      noiseBurst(ti, 0.06, 0.6, 900, 1);
    } else {
      ping(ti, 3100 * v, 1.4, 0.18);
      ping(ti, 4650 * v, 0.9, 0.08);
      ping(ti, 6200 * v, 0.5, 0.04);
      noiseBurst(ti, 0.02, 0.3, 7000, 3);
    }
  }
}

export function pour() {
  const c = ac();
  const t = c.currentTime;
  for (let i = 0; i < 12; i++) noiseBurst(t + i * 0.05, 0.08, 0.15, 800 + Math.random() * 1400, 4);
}

export function hiccup() {
  const c = ac();
  const t = c.currentTime + 0.01;
  const o = c.createOscillator(); const g = c.createGain();
  o.type = 'sawtooth';
  o.frequency.setValueAtTime(300, t);
  o.frequency.exponentialRampToValueAtTime(700, t + 0.08);
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(0.25, t + 0.01);
  g.gain.exponentialRampToValueAtTime(0.0001, t + 0.12);
  const f = c.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 1500;
  o.connect(f).connect(g).connect(c.destination);
  o.start(t); o.stop(t + 0.15);
}

let snoreTimer = null;
function snoreOnce() {
  const c = ac();
  const t = c.currentTime;
  // вдох — хрип
  const o = c.createOscillator(); const g = c.createGain();
  o.type = 'sawtooth'; o.frequency.value = 55 + Math.random() * 15;
  const f = c.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 400;
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(0.18, t + 0.6);
  g.gain.exponentialRampToValueAtTime(0.0001, t + 1.4);
  o.connect(f).connect(g).connect(c.destination);
  o.start(t); o.stop(t + 1.5);
  // выдох — свист
  noiseBurst(t + 1.8, 1.0, 0.12, 600, 0.7);
}
export function snoreStart() { if (snoreTimer) return; snoreOnce(); snoreTimer = setInterval(snoreOnce, 3600); }
export function snoreStop() { clearInterval(snoreTimer); snoreTimer = null; }

let alarmTimer = null;
export function alarmStart() {
  if (alarmTimer) return;
  const beep = () => { const c = ac(); const t = c.currentTime; for (let i = 0; i < 4; i++) ping(t + i * 0.18, 1000, 0.12, 0.3, 'square'); };
  beep(); alarmTimer = setInterval(beep, 1500);
}
export function alarmStop() { clearInterval(alarmTimer); alarmTimer = null; }

export function unlock() { try { ac(); } catch (e) { /* нет звука */ } }
