// «Собутыльник» — главный модуль: экраны, голос, вечер, режимы.
import { CHARACTERS, line, stageLine, fill } from './characters.js';
import { DRINKS, STAGES, stageFor, voiceParams, distort, fallAsleepMidSentence } from './stages.js';
import { avatarSVG } from './avatar.js';
import * as speech from './speech.js';
import * as sound from './sound.js';
import * as mem from './memory.js';
import { CRISIS_NUMBERS, TAXI_LINKS } from './safety.js';
import { loadBases, newEvening, handle, doChok, finalize, charStage, DB, recapText } from './brain/engine.js';
import { cloudReply, memoriesFor, pingProxy } from './brain/cloud.js';

const VERSION = '1.0.0-lite';
const $ = (s) => document.querySelector(s);
const $$ = (s) => Array.from(document.querySelectorAll(s));

// ---------- настройки ----------
const DEF = { age: false, consent: null, character: null, mode: 'auto', proxyUrl: '', voice: '', lang: 'ru-RU', tts: true, mat: false, units: {} };
function lsGet(k, d) { try { const v = localStorage.getItem(k); return v ? JSON.parse(v) : d; } catch { return d; } }
function lsSet(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* приватный режим */ } }
const S = { ...DEF, ...lsGet('sob_settings', {}) };
const saveS = () => lsSet('sob_settings', S);
function applyUnits() { for (const [k, v] of Object.entries(S.units || {})) if (DRINKS[k] && !isNaN(v)) DRINKS[k].unit = +v; }
applyUnits();

let ev = null;
let busy = false;
let byButton = false;
let pendingWho = null;
let lastNudge = 0;

// ---------- вечер: сохранение ----------
function saveEv() {
  if (!ev) return;
  const copy = { ...ev, character: ev.character.id };
  lsSet('sob_evening', copy);
}
function loadEv() {
  const e = lsGet('sob_evening', null);
  if (!e || !CHARACTERS[e.character]) return null;
  e.character = CHARACTERS[e.character];
  return e;
}

// ---------- UI-хелперы ----------
function toast(t, ms = 2600) { const el = $('#toast'); el.textContent = t; el.classList.remove('hidden'); clearTimeout(toast.t); toast.t = setTimeout(() => el.classList.add('hidden'), ms); }
function addMsg(kind, text, who, extraClass = '') {
  const d = document.createElement('div');
  d.className = `msg ${kind} ${extraClass}`;
  if (who) { const w = document.createElement('span'); w.className = 'who'; w.textContent = who.name; w.style.color = who.color || ''; d.appendChild(w); }
  d.appendChild(document.createTextNode(text));
  const log = $('#log');
  log.appendChild(d);
  while (log.children.length > 60) log.removeChild(log.firstChild);
  log.scrollTop = log.scrollHeight;
}
function open(id) { $$('.sheet').forEach((s) => s.classList.add('hidden')); $('#' + id).classList.remove('hidden'); }
function closeSheets() { $$('.sheet').forEach((s) => s.classList.add('hidden')); }

function renderStage() {
  const st = stageFor(ev.units);
  $('#stage-segs').innerHTML = STAGES.map((s) => `<i class="${s.id <= st.id ? 'on' : ''}"></i>`).join('');
  $('#stage-name').textContent = `${ev.character.name}: ${st.id}. ${st.name}`;
  $('#avatar').innerHTML = avatarSVG(ev.character.id, st.id, ev.asleep);
  const w = $('#avatar-wrap');
  w.classList.toggle('sway', st.id >= 3 && st.id < 6 && !ev.asleep);
  w.classList.toggle('sway2', st.id >= 6 && !ev.asleep);
  w.classList.toggle('asleep', !!ev.asleep);
  $('#zzz').classList.toggle('hidden', !ev.asleep);
  $('#units').textContent = Math.round(ev.units * 10) / 10;
  $('#choks').textContent = ev.choks;
  const icon = DRINKS[ev.drink || 'vodka'].icon;
  $('#glasses').innerHTML = Array.from({ length: Math.min(ev.choks, 16) }, () => `<span>${icon}</span>`).join('') + (ev.choks > 16 ? `<span>+${ev.choks - 16}</span>` : '');
}

function renderPeople() {
  const box = $('#people');
  box.innerHTML = '';
  for (const p of ev.participants) {
    const b = document.createElement('button');
    b.className = 'person' + (p.id === ev.activeId ? ' active' : '');
    b.style.background = p.color;
    b.innerHTML = `${esc(p.nick || p.name)}<small>${DRINKS[p.drink || 'vodka'].icon}${Math.round(p.units)}</small>`;
    b.onclick = () => { ev.activeId = p.id; byButton = true; renderPeople(); startListen(); };
    box.appendChild(b);
  }
  if (ev.participants.length < 5) {
    const a = document.createElement('button');
    a.className = 'person add';
    a.textContent = '+ гость';
    a.onclick = () => { ev.phase = 'intro'; ev.activeId = null; say(line(ev.character, 'askNextName')); };
    box.appendChild(a);
  }
}
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

function cloudOn() { return !!(S.consent && S.proxyUrl && navigator.onLine && S.mode !== 'offline'); }
function renderMode() {
  const c = $('#mode-chip');
  c.classList.remove('cloud', 'off');
  if (cloudOn()) { c.textContent = '☁️ мозг в облаке'; c.classList.add('cloud'); }
  else if (!navigator.onLine || S.mode === 'offline') { c.textContent = '📴 офлайн-режим'; c.classList.add('off'); }
  else c.textContent = '📜 без ИИ (сценарий)';
}

// ---------- речь ----------
function say(text, { sober = false, song = false, raw = false, then } = {}) {
  const ch = ev.character;
  const shown = raw ? text : finalize(ev, text, { sober });
  addMsg('bot', shown, { name: ch.name, color: ch.color }, song ? 'song' : '');
  ev.history.push({ role: 'assistant', text });
  if (ev.history.length > 40) ev.history.splice(0, ev.history.length - 40);
  saveEv();
  const st = sober ? 0 : charStage(ev);
  const vp = voiceParams(st, ch.pitch, ch.rate);
  const w = $('#avatar-wrap');
  if (!S.tts) { then && setTimeout(then, 400); return; }
  w.classList.add('speaking');
  speech.speak(shown, {
    female: ch.female, pitch: vp.pitch, rate: vp.rate, voiceName: S.voice,
    onEnd: () => { w.classList.remove('speaking'); then && then(); },
  });
}

function startListen() {
  if (!speech.sttSupported) { toast('Голос не поддерживается этим браузером — пишите текстом ⌨️'); showText(); return; }
  if (!navigator.onLine) toast('Без интернета распознавание в Лайт-версии может не работать — используйте ⌨️');
  sound.unlock();
  const mic = $('#mic-btn');
  speech.listen({
    lang: S.lang,
    onInterim: (t) => { const i = $('#interim'); i.textContent = t; i.classList.remove('hidden'); },
    onFinal: (t) => userSay(t),
    onEnd: () => { mic.classList.remove('listening'); $('#interim').classList.add('hidden'); },
    onError: (m) => { mic.classList.remove('listening'); toast(m); },
  });
  mic.classList.add('listening');
}
function showText() { $('#textin').classList.toggle('hidden'); if (!$('#textin').classList.contains('hidden')) $('#text-input').focus(); }

// ---------- главный цикл ----------
async function userSay(text) {
  if (!text || !text.trim()) return;
  sound.unlock();
  const viaButton = byButton; byButton = false;
  // кто говорит? (вариант B)
  if (pendingWho) {
    const p = ev.participants.find((x) => [x.name, x.full, x.nick].some((n) => n && text.toLowerCase().includes(n.toLowerCase())));
    if (p) { ev.activeId = p.id; const saved = pendingWho; pendingWho = null; renderPeople(); return userSay(saved); }
    pendingWho = null;
  }
  const sp = ev.participants.find((p) => p.id === ev.activeId);
  addMsg('user', text, sp ? { name: sp.nick || sp.name, color: sp.color } : null);
  ev.history.push({ role: 'user', text: (sp ? sp.name + ': ' : '') + text });

  if (ev.phase === 'free' && ev.participants.length > 1 && !viaButton && !/^(это|тут|говорит)\s/i.test(text) && /(^|\s)(я|мне|у меня|мой|моя)\s/i.test(text) && Math.random() < 0.35) {
    pendingWho = text;
    return say(line(ev.character, 'whoSpeaks'));
  }

  if (busy) return;
  busy = true;
  try {
    const r = await handle(ev, text);
    await act(r, text);
  } catch (e) {
    console.error(e);
    say(line(ev.character, 'unknown'));
  } finally {
    busy = false;
    renderStage(); renderPeople(); saveEv();
  }
}

async function act(r, text) {
  const ch = ev.character;
  switch (r.action) {
    case 'chok': return performChok();
    case 'crisis':
      sound.snoreStop(); ev.asleep = false; renderStage();
      open('crisis');
      return say(r.text, { sober: true, raw: true });
    case 'taxi': open('taxi'); break;
    case 'askAlarm': setTimeout(() => open('alarm'), 600); break;
    case 'setAlarm': setAlarm(r.time[0], r.time[1]); break;
    case 'snore': sound.snoreStart(); break;
    case 'croc': showCroc(); break;
    case 'participants': persistPeople(); break;
    case 'offended': break;
  }
  let out = r.text;
  if (!out) return;
  // облако: живая речь для свободного разговора и «переодевание» ответов из баз
  if ((r.kind === 'free' || r.kind === 'base') && cloudOn()) {
    try {
      out = await cloudReply(ev, text, {
        proxyUrl: S.proxyUrl, hint: r.kind === 'base' ? r.text : null,
        heavy: r.heavy, sober: r.sober, memories: memoriesFor(ev),
      });
    } catch (e) { console.warn('cloud fail', e); out = r.text; }
  } else if (r.kind === 'base' && r.sober && !navigator.onLine) {
    out += ' Проверь, когда будет интернет.';
  }
  // вырубание
  if (!ev.asleep && ev.units >= 17 && !r.sober) {
    ev.asleep = true;
    return say(fallAsleepMidSentence(out), { then: () => { sound.snoreStart(); renderStage(); } });
  }
  say(out, { sober: r.sober, song: r.action === 'song' });
}

function performChok() {
  if (busy && !ev) return;
  const ch = ev.character;
  if (ev.asleep) { sound.snoreStart(); return say(line(ch, 'wake', { wrong: 'Вася' })); }
  if (!ev.drink) ev.drink = 'vodka';
  const r = doChok(ev);
  sound.pour();
  renderStage(); renderPeople();
  addMsg('sys', r.memorial ? '— не чокаясь —' : `— Чок! ${DRINKS[ev.drink].icon} —`);
  say(r.toast, {
    then: () => {
      if (r.sound) sound.clink(r.sound, r.count);
      if (Math.random() < 0.3 && charStage(ev) >= 2) setTimeout(sound.hiccup, 900);
      persistPeople();
      setTimeout(() => {
        if (r.sleep) {
          ev.asleep = true;
          say(fallAsleepMidSentence(stageLine(ch, 7, { name: '', wrong: 'Вася' }) + ' ' + stageLine(ch, 2, { name: '' })), { then: () => { sound.snoreStart(); renderStage(); } });
        } else say([r.after, r.care].filter(Boolean).join(' '));
      }, 700);
    },
  });
}

// ---------- память ----------
async function persistPeople() {
  for (const p of ev.participants) {
    try {
      const id = await mem.savePerson({ name: p.name, full: p.full, nick: p.nick, facts: p.facts, stories: p.stories, drink: p.drink });
      p.personId = id;
    } catch (e) { console.warn(e); }
  }
}

async function finishEvening() {
  await persistPeople();
  const summary = recapText(ev);
  try {
    ev.eveningId = await mem.saveEvening({
      date: Date.now(), character: ev.character.id, occasion: ev.occasion, choks: ev.choks, units: ev.units,
      participants: ev.participants.map((p) => ({ name: p.name, nick: p.nick, units: p.units, drink: p.drink })),
      funny: ev.funny.slice(0, 5), told: ev.told.slice(0, 5), promises: ev.promises.slice(0, 8), summary,
    });
  } catch (e) { console.warn(e); }
  saveEv();
}

// ---------- будильник ----------
let alarmTimer = null;
function setAlarm(h, m) {
  const now = new Date();
  const at = new Date(now);
  at.setHours(h, m, 0, 0);
  if (at <= now) at.setDate(at.getDate() + 1);
  lsSet('sob_alarm', { at: at.getTime() });
  ev.alarm = at.getTime();
  $('#alarm-time').value = `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
  scheduleAlarm();
  finishEvening();
  toast(`⏰ Будильник на ${$('#alarm-time').value}. Не закрывай приложение или добавь будильник в телефон.`, 4000);
  if ('Notification' in window && Notification.permission === 'default') Notification.requestPermission();
}
function scheduleAlarm() {
  const a = lsGet('sob_alarm', null);
  clearTimeout(alarmTimer);
  if (!a) return;
  const ms = a.at - Date.now();
  if (ms <= 0) return fireAlarm();
  alarmTimer = setTimeout(fireAlarm, Math.min(ms, 2147000000));
}
async function fireAlarm() {
  lsSet('sob_alarm', null);
  sound.snoreStop();
  sound.alarmStart();
  open('wake');
  try {
    if ('Notification' in window && Notification.permission === 'granted') {
      const reg = await navigator.serviceWorker.getRegistration();
      const opts = { body: `${ev.character.name}: «Живой?.. Вставай...»`, icon: 'icons/icon-192.png', tag: 'sob-alarm', requireInteraction: true };
      if (reg) reg.showNotification('⏰ Подъём!', opts); else new Notification('⏰ Подъём!', opts);
    }
  } catch (e) { /* без уведомлений */ }
}
function wakeUp() {
  sound.alarmStop(); sound.snoreStop();
  closeSheets();
  ev.asleep = false; ev.phase = 'morning'; ev.mstep = 0;
  ev.units = Math.min(ev.units, 2); // проспался
  renderStage();
  const ch = ev.character;
  say(fill(ch, 'Кхе-кхе... Ох... Живой?.. {addr}... Как голова?'), { sober: true });
}
function icsDownload() {
  const [h, m] = $('#alarm-time').value.split(':').map(Number);
  const at = new Date(); at.setHours(h, m, 0, 0); if (at <= new Date()) at.setDate(at.getDate() + 1);
  const f = (d) => d.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
  const end = new Date(at.getTime() + 15 * 60000);
  const ics = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Sobutylnik//RU', 'BEGIN:VEVENT', `UID:${Date.now()}@sobutylnik`, `DTSTAMP:${f(new Date())}`, `DTSTART:${f(at)}`, `DTEND:${f(end)}`,
    'SUMMARY:Подъём! Собутыльник ждёт', 'DESCRIPTION:Вода\\, рассол\\, бульон. Открой Собутыльника — разберём вчерашний вечер.',
    'BEGIN:VALARM', 'ACTION:DISPLAY', 'DESCRIPTION:Подъём!', 'TRIGGER:PT0M', 'END:VALARM', 'END:VEVENT', 'END:VCALENDAR'].join('\r\n');
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([ics], { type: 'text/calendar' }));
  a.download = 'budilnik.ics';
  a.click();
  toast('Откройте скачанный файл — событие с напоминанием добавится в календарь телефона.', 4000);
}

// ---------- крокодил ----------
function showCroc() {
  const w = (ev.game && ev.game.w) || (DB.games.crocodile || ['?'])[0];
  $('#croc-word').textContent = w;
  setTimeout(() => open('croc'), 400);
}

// ---------- «Ты меня уважаешь?» — напоминание о чоканье ----------
setInterval(() => {
  if (!ev || ev.asleep || busy || ev.phase !== 'free') return;
  if (speechSynthesis && speechSynthesis.speaking) return;
  const st = charStage(ev);
  const idle = Date.now() - ev.lastChokAt;
  if (st >= 3 && st < 7 && idle > 180000 && Date.now() - lastNudge > 180000) {
    lastNudge = Date.now();
    say(fill(ev.character, 'Слушай... ты меня уважаешь? А чего тогда не чокаемся, а?'));
  }
}, 30000);

// ---------- экраны входа ----------
function charButtons(container, onPick) {
  container.innerHTML = '';
  for (const c of Object.values(CHARACTERS)) {
    const b = document.createElement('button');
    b.className = 'char-btn' + (S.character === c.id ? ' sel' : '');
    b.innerHTML = `<div class="face">${avatarSVG(c.id, 1)}</div><div><b>${c.name}, ${c.age}</b><span>${esc(c.bio.split('.').slice(0, 2).join('.'))}.</span></div>`;
    b.onclick = () => onPick(c.id);
    container.appendChild(b);
  }
}

function showGate() {
  $('#gate').classList.remove('hidden');
  $('#app').classList.add('hidden');
  ['#gate-age', '#gate-consent', '#gate-char', '#gate-under'].forEach((s) => $(s).classList.add('hidden'));
  if (!S.age) $('#gate-age').classList.remove('hidden');
  else if (S.consent === null) $('#gate-consent').classList.remove('hidden');
  else { $('#gate-char').classList.remove('hidden'); charButtons($('#char-list'), pickChar); }
}
function pickChar(id) {
  S.character = id; saveS();
  ev = newEvening(CHARACTERS[id], { mat: S.mat });
  startApp(true);
}

function startApp(fresh) {
  $('#gate').classList.add('hidden');
  $('#app').classList.remove('hidden');
  if (!ev) ev = loadEv();
  if (!ev || ev.character.id !== S.character) ev = newEvening(CHARACTERS[S.character], { mat: S.mat });
  ev.mat = S.mat;
  $('#log').innerHTML = '';
  renderStage(); renderPeople(); renderMode();
  // показать последние реплики восстановленного вечера
  if (!fresh && ev.history.length) {
    for (const h of ev.history.slice(-6)) addMsg(h.role === 'user' ? 'user' : 'bot', h.text, h.role === 'user' ? null : { name: ev.character.name, color: ev.character.color });
  }
  if (ev.asleep) sound.snoreStart();
  const a = lsGet('sob_alarm', null);
  if (a && a.at <= Date.now()) { fireAlarm(); return; }
  scheduleAlarm();
  if (!ev.history.length) {
    addMsg('sys', 'Нажмите 🎤 и говорите. Или ⌨️ — написать. «Чок!» — чокнуться.');
    setTimeout(() => say(line(ev.character, 'greet')), 400);
  }
}

// ---------- настройки ----------
async function renderSettings() {
  $$('#mode-seg button').forEach((b) => b.classList.toggle('on', b.dataset.mode === S.mode));
  $('#proxy-url').value = S.proxyUrl || '';
  $('#consent-cb').checked = !!S.consent;
  $('#tts-cb').checked = S.tts;
  $('#mat-cb').checked = S.mat;
  $('#lang-sel').value = S.lang;
  const vs = speech.ruVoices();
  $('#voice-sel').innerHTML = '<option value="">Авто (по персонажу)</option>' + vs.map((v) => `<option value="${esc(v.name)}" ${v.name === S.voice ? 'selected' : ''}>${esc(v.name)} (${v.lang})</option>`).join('');
  if (!vs.length) $('#voice-sel').innerHTML += '<option disabled>Русские голоса не найдены в системе</option>';
  $('#units-edit').innerHTML = Object.entries(DRINKS).filter(([k]) => k !== 'none').map(([k, d]) => `<label>${d.icon} ${d.vessel} (${d.name})<input type="number" step="0.5" min="0" max="5" data-unit="${k}" value="${d.unit}"></label>`).join('');
  $$('#units-edit input').forEach((i) => i.onchange = () => { S.units[i.dataset.unit] = +i.value; saveS(); applyUnits(); });
  charButtons($('#char-list-2'), (id) => {
    if (id === S.character) return;
    S.character = id; saveS();
    ev = newEvening(CHARACTERS[id], { mat: S.mat });
    closeSheets(); startApp(true);
  });
  const people = await mem.allPeople().catch(() => []);
  const pl = $('#people-list');
  pl.innerHTML = people.length ? '' : '<div class="small">Пока никого не помню.</div>';
  for (const p of people) {
    const d = document.createElement('div');
    d.className = 'pl';
    d.innerHTML = `<div><b>${esc(p.name)}</b>${p.nick ? ' «' + esc(p.nick) + '»' : ''}<br><span class="small">${esc(mem.personBrief(p))}</span></div>`;
    const del = document.createElement('button');
    del.className = 'btn small-btn danger'; del.textContent = 'Удалить';
    del.onclick = async () => { if (confirm(`Забыть ${p.name}?`)) { await mem.deletePerson(p.id); renderSettings(); } };
    d.appendChild(del);
    pl.appendChild(d);
  }
  $('#ver').textContent = VERSION;
}

function bind() {
  $('#age-yes').onclick = () => { S.age = true; saveS(); showGate(); };
  $('#age-no').onclick = () => { $('#gate-age').classList.add('hidden'); $('#gate-under').classList.remove('hidden'); };
  $('#consent-yes').onclick = () => { S.consent = true; saveS(); showGate(); };
  $('#consent-no').onclick = () => { S.consent = false; saveS(); showGate(); };

  $('#mic-btn').onclick = () => startListen();
  $('#kbd-btn').onclick = showText;
  $('#textin').onsubmit = (e) => { e.preventDefault(); const t = $('#text-input').value; $('#text-input').value = ''; userSay(t); };
  $('#chok-btn').onclick = () => { sound.unlock(); addMsg('user', 'Чок! 🥂', null); performChok(); };
  $('#menu-btn').onclick = () => open('menu');
  $('#mode-chip').onclick = () => { renderSettings(); open('settings'); };
  $$('[data-close]').forEach((b) => b.onclick = closeSheets);
  $$('.sheet').forEach((s) => s.addEventListener('click', (e) => { if (e.target === s && s.id !== 'wake') closeSheets(); }));
  $$('[data-say]').forEach((b) => b.onclick = () => { closeSheets(); userSay(b.dataset.say); });
  $$('[data-open]').forEach((b) => b.onclick = () => { if (b.dataset.open === 'settings') renderSettings(); open(b.dataset.open); });
  $('#new-evening').onclick = async () => {
    if (!confirm('Начать новый вечер? Текущий сохранится в память.')) return;
    if (ev.choks) await finishEvening();
    sound.snoreStop();
    ev = newEvening(CHARACTERS[S.character], { mat: S.mat });
    closeSheets(); startApp(true);
  };

  $$('#mode-seg button').forEach((b) => b.onclick = () => { S.mode = b.dataset.mode; saveS(); renderSettings(); renderMode(); });
  $('#proxy-url').onchange = (e) => { S.proxyUrl = e.target.value.trim(); saveS(); renderMode(); };
  $('#proxy-test').onclick = async () => {
    S.proxyUrl = $('#proxy-url').value.trim(); saveS();
    $('#proxy-status').textContent = 'проверяю...';
    $('#proxy-status').textContent = (await pingProxy(S.proxyUrl)) ? '✅ прокси отвечает' : '❌ не отвечает';
    renderMode();
  };
  $('#consent-cb').onchange = (e) => { S.consent = e.target.checked; saveS(); renderMode(); };
  $('#tts-cb').onchange = (e) => { S.tts = e.target.checked; saveS(); };
  $('#mat-cb').onchange = (e) => { S.mat = e.target.checked; ev.mat = S.mat; saveS(); };
  $('#lang-sel').onchange = (e) => { S.lang = e.target.value; saveS(); };
  $('#voice-sel').onchange = (e) => { S.voice = e.target.value; saveS(); speech.speak('Привет! Так звучит мой голос.', { voiceName: S.voice }); };
  $('#del-history').onclick = async () => { if (confirm('Удалить историю всех вечеров?')) { await mem.deleteHistory(); toast('История удалена'); } };
  $('#del-all').onclick = async () => { if (confirm('Удалить всю память о людях и вечерах?')) { await mem.deleteAll(); renderSettings(); toast('Память очищена'); } };

  $('#alarm-set').onclick = () => { const [h, m] = $('#alarm-time').value.split(':').map(Number); setAlarm(h, m); closeSheets(); };
  $('#alarm-ics').onclick = icsDownload;
  $('#wake-btn').onclick = wakeUp;
  $('#croc-next').onclick = () => { if (ev.game && ev.game.kind === 'croc') { const g = DB.games.crocodile; ev.game.w = g[Math.floor(Math.random() * g.length)]; $('#croc-word').textContent = ev.game.w; } };

  $('#taxi-links').innerHTML = TAXI_LINKS.map((t) => `<a class="tel" href="${t.url}" target="_blank" rel="noopener">${t.name}<b>→</b></a>`).join('');
  $('#crisis-links').innerHTML = CRISIS_NUMBERS.map((c) => `<a class="tel" href="tel:${c.n}"><span>${c.d}</span><b>${c.n}</b></a>`).join('');

  window.addEventListener('online', renderMode);
  window.addEventListener('offline', renderMode);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) scheduleAlarm(); });
}

// ---------- запуск ----------
(async function main() {
  bind();
  await loadBases('./data/lite/');
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
  if (!S.age || S.consent === null || !S.character) showGate();
  else startApp(false);
})();
