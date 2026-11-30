// Память: люди и вечера хранятся ТОЛЬКО на устройстве (IndexedDB через Dexie).
/* global Dexie */

export const db = new Dexie('sobutylnik');
db.version(1).stores({
  people: '++id, &key, lastSeen',
  evenings: '++id, date',
});

const key = (name) => name.toLowerCase().replace(/ё/g, 'е');

export async function findPerson(name) {
  return db.people.get({ key: key(name) });
}

export async function savePerson(p) {
  p.key = key(p.full || p.name);
  p.lastSeen = Date.now();
  const ex = await db.people.get({ key: p.key });
  if (ex) { p.id = ex.id; p.facts = { ...ex.facts, ...p.facts }; p.stories = mergeStories(ex.stories, p.stories); }
  return db.people.put(p);
}

function mergeStories(a = [], b = []) {
  const all = [...a];
  for (const s of b) if (!all.includes(s)) all.push(s);
  return all.slice(-12);
}

export async function allPeople() { return db.people.orderBy('lastSeen').reverse().toArray(); }
export async function deletePerson(id) { return db.people.delete(id); }
export async function deleteHistory() { await db.evenings.clear(); }
export async function deleteAll() { await db.people.clear(); await db.evenings.clear(); }

export async function saveEvening(ev) { return db.evenings.put(ev); }
export async function lastEvening() { return db.evenings.orderBy('date').last(); }
export async function allEvenings() { return db.evenings.orderBy('date').reverse().toArray(); }

// Извлечение фактов о человеке из фразы (простые правила)
export function extractFacts(text) {
  const t = text.toLowerCase();
  const f = {};
  const stories = [];
  let m;
  if ((m = t.match(/мне (\d{2}) (лет|год)/))) f.age = m[1];
  if (/я женат|я замужем|у меня жена|у меня муж/.test(t)) f.family = 'в браке';
  else if (/холост|не женат|не замужем|свободен|свободна/.test(t)) f.family = 'свободен(на)';
  else if (/развёлся|развелся|развелась|в разводе|разведен/.test(t)) f.family = 'в разводе';
  if ((m = t.match(/(?:я работаю|работаю|по профессии|я по работе)\s+([а-яё\s-]{3,40})/))) f.job = m[1].trim().split(/\s+/).slice(0, 4).join(' ');
  if ((m = t.match(/(?:увлекаюсь|моё хобби|мое хобби|я люблю|обожаю)\s+([а-яё\s-]{3,40})/))) f.hobby = m[1].trim().split(/\s+/).slice(0, 4).join(' ');
  if ((m = t.match(/у меня (ремонт|дача|собака|кошка|кот|сын|дочь|дети|внук|внучка|машина|ипотека|свадьба|отпуск|новая работа|переезд)/))) stories.push(m[1]);
  if ((m = t.match(/(?:строю|делаю|затеял|начал)\s+([а-яё]{4,20})/))) stories.push(m[1]);
  return { facts: f, stories };
}

// Фраза-вспоминалка при встрече
export function recallLine(p) {
  if (!p) return null;
  const n = p.nick || p.name;
  const s = p.stories && p.stories.length ? p.stories[p.stories.length - 1] : null;
  const tpl = {
    'ремонт': `О, ${n}! Как там твой ремонт? Закончил уже или как всегда?`,
    'дача': `О, ${n}! Как дача, урожай собрал?`,
    'собака': `${n}, здорово! Как там твоя собака?`,
    'кошка': `${n}, привет! Как кошка поживает?`,
    'кот': `${n}, привет! Как кот, всё так же наглый?`,
    'сын': `${n}! Как сын, растёт?`, 'дочь': `${n}! Как дочка?`, 'дети': `${n}! Как дети, не болеют?`,
    'машина': `${n}! Как машина, бегает? Только сегодня без неё, договорились?`,
    'ипотека': `${n}! Как ипотека, ещё не закрыл? Держись, брат.`,
    'свадьба': `${n}! Ну как свадьба прошла?`, 'отпуск': `${n}! Как отпуск? Загорел?`,
    'новая работа': `${n}! Как новая работа, освоился?`, 'переезд': `${n}! Ну что, переехал?`,
  };
  if (s && tpl[s]) return tpl[s];
  if (s) return `О, ${n}! Как там твоё «${s}»?`;
  if (p.facts && p.facts.job) return `О, ${n}! Как там работа — всё ${p.facts.job}?`;
  return `О, ${n}! Сколько лет, сколько зим! Как жизнь?`;
}

// Короткая сводка о человеке для облачного ИИ (только с согласия)
export function personBrief(p) {
  const f = p.facts || {};
  const parts = [`${p.name}${p.full && p.full !== p.name ? ' (' + p.full + ')' : ''}`];
  if (p.nick) parts.push(`прозвище «${p.nick}»`);
  if (f.age) parts.push(`${f.age} лет`);
  if (f.family) parts.push(f.family);
  if (f.job) parts.push(`работа: ${f.job}`);
  if (f.hobby) parts.push(`хобби: ${f.hobby}`);
  if (p.stories && p.stories.length) parts.push(`рассказывал про: ${p.stories.slice(-4).join(', ')}`);
  return parts.join('; ');
}
