// Облачный мозг: запросы к своему прокси на Cloudflare. Ключа ИИ в приложении нет.
import { systemPrompt } from '../characters.js';
import { personBrief } from '../memory.js';
import { STAGES } from '../stages.js';
import { DRINKS } from '../stages.js';

export async function cloudReply(ev, userText, { proxyUrl, hint, heavy, sober, memories = [] }) {
  const ch = ev.character;
  const st = STAGES.find((s) => ev.units >= s.min && (!STAGES[s.id + 1] || ev.units < STAGES[s.id + 1].min)) || STAGES[0];
  // Переменная часть идёт в последнем сообщении — системный промт не меняется и кэшируется
  const people = ev.participants.map((p) => `${p.name}${p.nick ? ' «' + p.nick + '»' : ''}: пьёт ${DRINKS[p.drink || 'vodka'].name}, выпил ${p.units} у.е.`).join('; ') || 'пока не познакомились';
  const ctx = [
    `[СОСТОЯНИЕ] Твоя стадия: ${sober ? 'СЕРЬЁЗНЫЙ ВОПРОС — отвечай трезво и точно' : st.id + ' (' + st.name + ')'}. Ты выпил${ch.female ? 'а' : ''} ${ev.units} у.е., чокались ${ev.choks} раз. Повод: ${ev.occasion}. Сейчас говорит: ${speakerName(ev)}.`,
    `[КОМПАНИЯ] ${people}.`,
    memories.length ? `[ПАМЯТЬ О ЛЮДЯХ] ${memories.join(' | ')}` : '',
    hint ? `[ИЗ БАЗЫ] ${hint}` : '',
    `[РЕПЛИКА] ${userText}`,
  ].filter(Boolean).join('\n');

  const history = ev.history.slice(-14).map((h) => ({ role: h.role, content: h.text }));
  history.push({ role: 'user', content: ctx });
  // API требует, чтобы первым было сообщение пользователя
  while (history.length && history[0].role !== 'user') history.shift();

  const ctrl = new AbortController();
  const to = setTimeout(() => ctrl.abort(), 15000);
  try {
    const r = await fetch(proxyUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ tier: heavy ? 'smart' : 'fast', system: systemPrompt(ch, { mat: ev.mat }), messages: history }),
      signal: ctrl.signal,
    });
    if (!r.ok) throw new Error('proxy ' + r.status);
    const d = await r.json();
    if (!d.text) throw new Error('empty');
    return d.text;
  } finally {
    clearTimeout(to);
  }
}

function speakerName(ev) {
  const p = ev.participants.find((x) => x.id === ev.activeId);
  return p ? p.name : 'неизвестно (если важно — переспроси, кто говорит)';
}

export function memoriesFor(ev) {
  return ev.participants.filter((p) => p.facts && (Object.keys(p.facts).length || p.stories.length)).map(personBrief);
}

export async function pingProxy(url) {
  try { const r = await fetch(url, { method: 'GET' }); return r.ok; } catch { return false; }
}
