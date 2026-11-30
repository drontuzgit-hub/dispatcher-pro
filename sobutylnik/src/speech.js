// Голос: распознавание (Web Speech API) и озвучка (speechSynthesis).
// Офлайн-пакет позже подменит их на Vosk и Piper через тот же интерфейс.
import { hiccup } from './sound.js';

const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
export const sttSupported = !!SR;
export const ttsSupported = 'speechSynthesis' in window;

let rec = null;
let listening = false;

export function listen({ lang = 'ru-RU', onInterim, onFinal, onEnd, onError }) {
  if (!SR) { onError && onError('Браузер не умеет распознавать речь. Откройте в Chrome.'); return; }
  stopSpeaking();
  if (listening) { stopListening(); return; }
  rec = new SR();
  rec.lang = lang;
  rec.interimResults = true;
  rec.continuous = false;
  rec.maxAlternatives = 1;
  let finalText = '';
  rec.onresult = (e) => {
    let interim = '';
    for (let i = e.resultIndex; i < e.results.length; i++) {
      const r = e.results[i];
      if (r.isFinal) finalText += r[0].transcript; else interim += r[0].transcript;
    }
    onInterim && onInterim(finalText + interim);
  };
  rec.onerror = (e) => {
    listening = false;
    const msg = {
      'not-allowed': 'Нет доступа к микрофону. Разрешите его в настройках браузера.',
      'no-speech': 'Ничего не услышал. Нажмите и говорите.',
      'network': 'Распознаванию речи нужен интернет (в Лайт-версии).',
      'audio-capture': 'Микрофон не найден.',
    }[e.error] || ('Ошибка распознавания: ' + e.error);
    if (e.error !== 'aborted') onError && onError(msg);
  };
  rec.onend = () => {
    listening = false;
    onEnd && onEnd();
    if (finalText.trim()) onFinal && onFinal(finalText.trim());
  };
  listening = true;
  rec.start();
}

export function stopListening() { if (rec) try { rec.stop(); } catch (e) {} listening = false; }
export function isListening() { return listening; }

// ---- Озвучка ----
let voices = [];
function loadVoices() { voices = ttsSupported ? speechSynthesis.getVoices() : []; }
if (ttsSupported) { loadVoices(); speechSynthesis.onvoiceschanged = loadVoices; }

const MALE_HINT = /(pavel|dmitr|дмитр|павел|male|муж|yuri|maxim|denis|ruslan)/i;
const FEMALE_HINT = /(irina|svetlana|ekaterina|milena|female|ирин|светл|жен|dariya|anna|google)/i;

export function ruVoices() {
  return voices.filter((v) => /^(ru|kk)/i.test(v.lang));
}

export function pickVoice(female, preferredName) {
  const list = ruVoices();
  if (preferredName) { const v = list.find((x) => x.name === preferredName); if (v) return v; }
  const byHint = list.find((v) => (female ? FEMALE_HINT : MALE_HINT).test(v.name));
  return byHint || list.find((v) => /^ru/i.test(v.lang)) || null;
}

let speakGen = 0;
export function speak(text, { female = false, pitch = 1, rate = 1, voiceName, onEnd } = {}) {
  if (!ttsSupported) { onEnd && onEnd(); return; }
  speechSynthesis.cancel();
  const gen = ++speakGen;
  const v = pickVoice(female, voiceName);
  // если мужчине достался «женский» голос — опускаем тон сильнее
  let p = pitch;
  if (v && !female && !MALE_HINT.test(v.name)) p = Math.max(0.1, pitch * 0.7);
  const chunks = text.split(/—\s*ик!\s*—/);
  let i = 0;
  const next = () => {
    if (gen !== speakGen) return;
    if (i >= chunks.length) { onEnd && onEnd(); return; }
    const part = chunks[i].replace(/хррр\.{0,3}/gi, '').trim();
    if (i > 0) hiccup();
    i++;
    if (!part) { setTimeout(next, 250); return; }
    const u = new SpeechSynthesisUtterance(part);
    u.lang = 'ru-RU';
    if (v) u.voice = v;
    u.pitch = p; u.rate = rate;
    let done = false;
    const go = () => { if (done) return; done = true; clearTimeout(guard); setTimeout(next, 180); };
    // страховка: некоторые браузеры не присылают onend
    const guard = setTimeout(go, 2500 + part.length * 110 / rate);
    u.onend = go;
    u.onerror = go;
    speechSynthesis.speak(u);
  };
  next();
}

export function stopSpeaking() { speakGen++; if (ttsSupported) speechSynthesis.cancel(); }
