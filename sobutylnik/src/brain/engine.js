// Сценарный движок: ведёт вечер, считает выпитое, достаёт ответы из локальных баз.
// Работает полностью без интернета. Облачный ИИ (если подключён) только «переодевает»
// ответы движка в живую речь и ведёт свободный разговор.

import { DRINKS, detectDrink, stageFor, distort, fallAsleepMidSentence } from '../stages.js';
import { line, stageLine, fill, INSULT_RE, KZ_BITS, MAT_BITS, SOFT_BITS } from '../characters.js';
import { extractName, normalize, suggestNick, isYes, isNo } from '../names.js';
import { isCrisis, CRISIS_TEXT, mentionsDriving } from '../safety.js';
import { extractFacts, recallLine, findPerson } from '../memory.js';

const rnd = (a) => a[Math.floor(Math.random() * a.length)];
const COLORS = ['#e4572e', '#29a3a3', '#f3a712', '#7a5cc4', '#4caf50'];

export let DB = { toasts: [], jokes: [], snacks: [], cocktails: [], games: {}, songs: {}, law: {} };
export async function loadBases(base = './data/lite/') {
  const names = ['toasts', 'jokes', 'snacks', 'cocktails', 'games', 'songs', 'law'];
  const res = await Promise.all(names.map((n) => fetch(base + n + '.json').then((r) => r.json()).catch(() => ({}))));
  DB = {
    toasts: res[0].toasts || [], jokes: res[1].jokes || [], snacks: res[2].snacks || [],
    cocktails: res[3].cocktails || [], games: res[4] || {}, songs: res[5] || {}, law: res[6] || {},
  };
}

export function newEvening(character, opts = {}) {
  return {
    character, units: 0, choks: 0, lastChokAt: Date.now(), chokTimes: [],
    participants: [], activeId: null, phase: 'intro', pending: null,
    occasion: 'any', quick: false, drink: null,
    told: [], funny: [], promises: [], topics: [], history: [],
    game: null, cooking: null, asleep: false, alarm: null,
    mat: !!opts.mat, startedAt: Date.now(), sinceWater: 0, usedToasts: [],
  };
}

export const charStage = (ev) => stageFor(ev.units).id;
const names = (ev) => ev.participants.map((p) => p.nick || p.name);
const speaker = (ev) => ev.participants.find((p) => p.id === ev.activeId) || null;
const addrName = (ev) => { const p = speaker(ev); return p ? (p.nick || p.name) : rnd(ev.character.addr); };

function wrongName(ev) {
  const pool = ['Вася', 'Петрович', 'Зина', 'Колян', 'Люся', 'Толик', 'Марат'];
  const n = names(ev);
  return n.length > 1 && Math.random() < 0.5 ? rnd(n) : rnd(pool);
}

function spice(ev, text) {
  const st = charStage(ev);
  if (st >= 1 && st < 7 && Math.random() < 0.12) text += ' ' + rnd(KZ_BITS);
  if (st >= 2 && st < 7 && Math.random() < 0.15) text = rnd(ev.mat ? MAT_BITS : SOFT_BITS).replace(/^./, (c) => c.toUpperCase()) + ', ' + text.charAt(0).toLowerCase() + text.slice(1);
  return text;
}

function addParticipant(ev, nm, extra = {}) {
  if (ev.participants.length >= 5) return null;
  const p = {
    id: 'p' + Date.now() + Math.floor(Math.random() * 1000),
    name: nm.short, full: nm.full, nick: '', drink: ev.drink, units: 0,
    color: COLORS[ev.participants.length % COLORS.length], facts: {}, stories: [], ...extra,
  };
  ev.participants.push(p);
  ev.activeId = p.id;
  return p;
}

// --- Повод ---
function detectOccasion(t) {
  if (/день рожд|днюх|днюшк|юбиле|туған күн/.test(t)) return 'birthday';
  if (/помин|похорон|память|не стало|умер/.test(t)) return 'memorial';
  if (/встреч|давно не виделись|приехал|вернулся/.test(t)) return 'meeting';
  if (/пятниц|работ|премия|зарплат|корпоратив|уволил|отпуск/.test(t)) return 'work';
  if (/новый год|праздник|наурыз|8 марта|23 февраля|пасха|курбан|свадьб/.test(t)) return 'holiday';
  if (/пацан|по-быстрому|по быстрому|быстро|чисто так/.test(t)) return 'quick';
  if (/любов|девушк|жена|свидан/.test(t)) return 'love';
  if (/семь|родител|дети|сын|дочь/.test(t)) return 'family';
  return 'any';
}

const OCC_REPLY = {
  birthday: 'О, день рождения! Это святое. Значит, первый тост — за именинника!',
  memorial: 'Понимаю... Светлая память. Посидим тихо, по-человечески.',
  meeting: 'За встречу — это правильный повод! Сто лет не виделись, небось?',
  work: 'Ну, работа — это повод! Святое дело — выдохнуть после трудов.',
  holiday: 'Праздник! Ну, тогда гуляем как следует!',
  quick: 'Чисто по-пацански, понял{а}! Без церемоний.',
  love: 'О, за любовь! Это всегда хороший повод.',
  family: 'Семья — это главное. Хороший повод собраться.',
  any: 'Без повода — тоже повод! Главное, что собрались.',
};

const DRINK_REPLY = {
  vodka: 'Водочка — классика! Под неё нужна закуска: огурчик, селёдочка, сало. Холодненькая, надеюсь?',
  beer: 'Пивко — дело хорошее! Рыбка, гренки, крылышки — красота.',
  wine: 'Вино — благородно! Сырок, фрукты — и разговор пойдёт душевный.',
  cocktail: 'Коктейли! Ну, ты эстет. Могу подсказать рецепт, если что — я ещё и бармен!',
  cognac: 'Коньячок — солидно! Лимончик, сыр, шоколадка.',
  none: 'Не пьёшь? Уважаю! Будешь у нас за трезвого водителя — и за совесть компании.',
};

// --- Поиск закуски по продуктам ---
export function findSnacks(drink, text) {
  const t = (text || '').toLowerCase();
  const scored = DB.snacks.map((s) => {
    let score = 0;
    for (const i of s.ing) if (t.includes(i)) score += 2;
    if (drink && s.d.includes(drink)) score += 1;
    return { s, score };
  }).filter((x) => x.score > 0).sort((a, b) => b.score - a.score || a.s.time - b.s.time);
  return scored.map((x) => x.s);
}

function pickToast(ev) {
  let occ = ev.occasion;
  if (ev.choks === 2 && occ !== 'memorial') occ = 'sea'; // третий тост — за тех, кто в море
  if (ev.choks === 1 && occ === 'any') occ = 'meeting';
  let pool = DB.toasts.filter((t) => t.o === occ && !ev.usedToasts.includes(t.t));
  if (!pool.length || (occ !== 'memorial' && Math.random() < 0.25)) pool = DB.toasts.filter((t) => (t.o === 'any' || t.o === 'kz' || t.o === 'friends') && !ev.usedToasts.includes(t.t));
  if (!pool.length) pool = DB.toasts;
  const t = rnd(pool);
  if (t) ev.usedToasts.push(t.t);
  return t ? t.t : 'Будем!';
}

export function pickJoke(ev, text = '') {
  const t = text.toLowerCase();
  const topics = { work: /работ|начальн|офис/, family: /жен|тёщ|тещ|муж|семь|дет/, doctor: /врач|доктор|больниц/, fishing: /рыбал/, army: /арми|служб/, kz: /казах|аул|бешбармак|казахск/, tech: /компьют|телефон|интернет|програм/, money: /деньг|зарплат/, neighbors: /сосед/, school: /школ|учител/, morning: /утр|похмел/, drink: /пить|водк|пив|выпив/ };
  let topic = null;
  for (const [k, re] of Object.entries(topics)) if (re.test(t)) { topic = k; break; }
  let pool = DB.jokes.filter((j) => !ev.told.includes(j.t) && (!topic || j.tg === topic));
  if (!pool.length) pool = DB.jokes.filter((j) => !ev.told.includes(j.t));
  if (!pool.length) { ev.told = []; pool = DB.jokes; }
  const j = rnd(pool);
  ev.told.push(j.t);
  return j.t;
}

// ---- ЧОК ----
export function doChok(ev, speakerOnly = false) {
  const st0 = charStage(ev);
  const toast = pickToast(ev);
  ev.choks++;
  ev.lastChokAt = Date.now();
  ev.chokTimes.push(Date.now());
  ev.sinceWater++;
  const d = DRINKS[ev.drink || 'vodka'];
  ev.units += d.unit || 1;
  const drinkers = speakerOnly && speaker(ev) ? [speaker(ev)] : ev.participants;
  for (const p of drinkers) p.units += DRINKS[p.drink || ev.drink || 'vodka'].unit;
  const st1 = charStage(ev);
  const ch = ev.character;
  let after = fill(ch, rnd(['Ух, хорошо пошла!', 'Эх, хорошо!', 'Будем!', 'Ох... пошла, родимая.', 'Хорошо сидим!']));
  if (st1 > st0) after += ' ' + stageLine(ch, st1, { name: addrName(ev), wrong: wrongName(ev) });
  // забота
  const heavy = ev.participants.filter((p) => p.units >= 10 && p.drink !== 'none');
  let care = '';
  if (heavy.length && Math.random() < 0.5) care = line(ch, 'personTooMuch', { name: rnd(heavy).name });
  else if (ev.sinceWater >= 3) { care = line(ch, 'water'); ev.sinceWater = 0; }
  const memorial = ev.occasion === 'memorial' && ev.choks === 1;
  let sleep = false;
  if (ev.units >= 17 && !ev.asleep) sleep = true;
  return {
    toast, after, care, sound: memorial ? null : d.sound, memorial, sleep,
    count: ev.participants.length + 1,
  };
}

// ---- Будильник ----
export function parseTime(t) {
  t = t.toLowerCase();
  const W = { 'пять': 5, 'шесть': 6, 'семь': 7, 'восемь': 8, 'девять': 9, 'десять': 10, 'одиннадцать': 11, 'двенадцать': 12, 'час': 13 };
  let m = t.match(/(\d{1,2})[:. ](\d{2})/);
  if (m) return [ +m[1], +m[2] ];
  m = t.match(/пол\s*-?\s*(\w+)/);
  if (m) { const ord = { 'шестого': 6, 'седьмого': 7, 'восьмого': 8, 'девятого': 9, 'десятого': 10, 'одиннадцатого': 11, 'двенадцатого': 12 }; if (ord[m[1]]) return [ord[m[1]] - 1, 30]; }
  m = t.match(/(\d{1,2})/);
  if (m) return [ +m[1], 0 ];
  for (const [w, h] of Object.entries(W).sort((a, b) => b[0].length - a[0].length)) if (new RegExp('(^|\\s)' + w).test(t)) return [h, /полови|тридцать/.test(t) ? 30 : 0];
  return null;
}

// ---- Игры ----
const CITIES = ['Алматы', 'Астана', 'Актобе', 'Атырау', 'Актау', 'Караганда', 'Костанай', 'Кокшетау', 'Шымкент', 'Тараз', 'Талдыкорган', 'Павлодар', 'Петропавловск', 'Семей', 'Уральск', 'Усть-Каменогорск', 'Экибастуз', 'Жезказган', 'Туркестан', 'Кызылорда', 'Москва', 'Минск', 'Новосибирск', 'Омск', 'Екатеринбург', 'Казань', 'Ташкент', 'Бишкек', 'Рига', 'Ереван', 'Норильск', 'Иркутск', 'Красноярск', 'Владивосток', 'Самара', 'Тбилиси', 'Баку', 'Орёл', 'Липецк', 'Курск', 'Калуга', 'Тверь', 'Рим', 'Лондон', 'Нью-Йорк', 'Дубай', 'Анкара', 'Стамбул', 'Париж', 'Иваново', 'Ярославль', 'Ульяновск', 'Мурманск', 'Новгород', 'Душанбе', 'Ростов', 'Сочи', 'Хабаровск', 'Челябинск', 'Пермь', 'Уфа', 'Грозный', 'Барнаул', 'Лиссабон', 'Вена', 'Хельсинки', 'Ереван', 'Магадан', 'Чита', 'Эссен', 'Юрмала', 'Якутск', 'Белгород', 'Омаха', 'Жанаозен', 'Зыряновск', 'Риддер', 'Ухта', 'Одесса', 'Ашхабад'];
function lastLetter(c) { const s = c.toLowerCase().replace(/[ьъый]+$/, ''); return s[s.length - 1]; }

function gameStart(ev, kind) {
  const g = DB.games;
  if (kind === 'never') { ev.game = { kind, i: 0 }; return 'Играем в «Я никогда не...»! Кто делал — тот отпивает глоточек. Ну, или признаётся. ' + rnd(g.never); }
  if (kind === 'truth') { ev.game = { kind }; return '«Правда или действие»! Выбирай: правда или действие?'; }
  if (kind === 'cities') { ev.game = { kind, used: ['алматы'], last: 'т' }; return 'В города! Я начинаю: Алматы. На «Ы» городов нет, так что тебе на «Т»!'; }
  if (kind === 'quiz') { const q = rnd(g.quiz); ev.game = { kind, q, score: 0, n: 1 }; return 'Викторина! Вопрос первый: ' + q.q; }
  if (kind === 'croc') { const w = rnd(g.crocodile); ev.game = { kind, w }; return `«Крокодил»! Я загадываю, а ты объясняешь остальным без слов. Посмотри на экран — там слово. Покажи жестами! Когда угадают, скажи «угадали».`; }
  if (kind === 'melody') { ev.game = { kind }; return g.melody_hint + ' Ну-ка, мычи мелодию, а я попробую угадать... Или скажи «ты пой».'; }
  return null;
}

function gameTurn(ev, t, raw) {
  const g = ev.game; const G = DB.games;
  if (/хватит|стоп игр|надоело|другую игру|закончим/.test(t)) { ev.game = null; return 'Ладно, хватит игр! Чем займёмся?'; }
  if (g.kind === 'never') return rnd(['Ага, попался! ', 'Ну, верю! ', 'Ох, ну ты даёшь! ', '']) + 'Следующее: ' + rnd(G.never);
  if (g.kind === 'truth') {
    if (/правд/.test(t)) return 'Правда! Отвечай честно: ' + rnd(G.truth);
    if (/действ/.test(t)) return 'Действие! Задание: ' + rnd(G.dare);
    return 'Ну ты выкрутился! Следующий: правда или действие?';
  }
  if (g.kind === 'cities') {
        const c = raw.trim().replace(/[.!?,]/g, '').split(/\s+/).pop();
    if (!c || c.length < 2) return 'Город назови!';
    const lc = c.toLowerCase();
    if (g.used.includes(lc)) return `${c} уже был! Давай другой.`;
    if (g.last && lc[0] !== g.last) return `Э, нам на «${g.last.toUpperCase()}» надо! Не жульничай.`;
    g.used.push(lc);
    const need = lastLetter(c);
    const mine = CITIES.find((x) => x.toLowerCase()[0] === need && !g.used.includes(x.toLowerCase()));
    if (!mine) { ev.game = null; return `На «${need.toUpperCase()}»? Эх... сдаюсь! Твоя победа! За это надо выпить!`; }
    g.used.push(mine.toLowerCase());
    g.last = lastLetter(mine);
    return `${mine}! Тебе на «${g.last.toUpperCase()}».`;
  }
  if (g.kind === 'quiz') {
    const ok = g.q.a.some((a) => t.includes(a));
    if (ok) g.score++;
    const res = ok ? rnd(['Правильно! Голова!', 'Верно! Жарайсың!', 'Точно! Профессор!']) : `Не-а! Правильно — ${g.q.say}`;
    if (g.n >= 5) { const s = g.score; ev.game = null; return `${res} Итого ${s} из 5. ${s >= 4 ? 'Да ты гений!' : s >= 2 ? 'Неплохо!' : 'Ну, бывает, зато весело!'}`; }
    g.n++; g.q = rnd(G.quiz);
    return `${res} Вопрос ${g.n}: ${g.q.q}`;
  }
  if (g.kind === 'croc') {
    if (/угадал|отгадал|следующ|ещё|еще/.test(t)) { g.w = rnd(G.crocodile); return 'Молодцы! Следующее слово — на экране.'; }
    return 'Показывай-показывай! Когда угадают — скажи «угадали».';
  }
  if (g.kind === 'melody') {
    if (/ты пой|твоя очередь|загадай/.test(t)) return 'Ла-ла-лааа, ла-ла, ля-ля-ляяя... Ну, угадал? Это моя собственная, ха-ха! Твоя очередь.';
    return rnd(['Хм... что-то знакомое! Это из кино?', 'Погоди-погоди... это что-то из девяностых?', 'Не, не угадаю. Сдаюсь! Что это было?']);
  }
  return null;
}

function lawAnswer(t) {
  const topics = (DB.law && DB.law.topics) || [];
  const hit = topics.find((x) => x.k.some((k) => t.includes(k)));
  return hit ? hit.t + ' ' + DB.law.disclaimer : null;
}

const HANGOVER = 'Значит так: вода — много, рассольчик — глоточками, бульон горячий, шипучку от головы, если есть. И никакого «поправиться», понял{а}?';

// ====================== ГЛАВНАЯ ФУНКЦИЯ ======================
// Возвращает { text, kind, action, base, heavy }
//  kind: 'final' — сказать как есть; 'base' — можно передать облаку для стилизации; 'free' — свободный разговор
export async function handle(ev, raw) {
  const ch = ev.character;
  const t = raw.toLowerCase().trim();
  const sp = speaker(ev);
  const R = (text, kind = 'final', extra = {}) => ({ text, kind, ...extra });

  // 1. Кризис — всегда первым, выход из роли
  if (isCrisis(t)) return R(CRISIS_TEXT, 'final', { action: 'crisis', sober: true });

  // Утро
  if (ev.phase === 'morning') return morning(ev, t);

  // Сон
  if (ev.asleep) {
    if (/спокойной ночи|споки|пока|до завтра|ладно,? спи|спи|отбой|расходимся|баиньки/.test(t)) {
      ev.phase = 'alarm';
      return R(line(ch, 'goodbye'), 'final', { action: 'askAlarm' });
    }
    if (ev.phase === 'alarm') {
      const tm = parseTime(t);
      if (tm) return R(fill(ch, 'Ага, в {time}. Поставил{а}... хррр...', { time: `${tm[0]}:${String(tm[1]).padStart(2, '0')}` }), 'final', { action: 'setAlarm', time: tm });
      return R('Во сколько... будить-то? Скажи время... хррр...', 'final');
    }
    return R(line(ch, 'wake', { wrong: wrongName(ev) }), 'final', { action: 'snore' });
  }

  // Самоназвание говорящего: «Это Серёга...»
  const selfName = t.match(/^(?:это|тут|говорит)\s+([а-яё]+)/i);
  if (selfName && ev.participants.length) {
    const nm = normalize(selfName[1]);
    const p = ev.participants.find((x) => [x.name, x.full, x.nick].some((n) => n && n.toLowerCase() === nm.short.toLowerCase() || n && n.toLowerCase() === nm.full.toLowerCase()));
    if (p) ev.activeId = p.id;
  }

  // Факты о человеке
  if (sp) {
    const { facts, stories } = extractFacts(t);
    Object.assign(sp.facts, facts);
    for (const s of stories) if (!sp.stories.includes(s)) sp.stories.push(s);
  }
  // Обещания и приколы для утреннего разбора
  if (/обещаю|клянусь|зуб даю|в следующий раз|завтра я|давай летом|на выходных|поедем|бросаю|брошу/.test(t)) ev.promises.push(`${sp ? sp.name : 'кто-то'}: «${raw.slice(0, 90)}»`);
  if (/ха-?ха|ахах|ржу|смешно|угар|ору/.test(t) && ev.told.length) { const j = ev.told[ev.told.length - 1]; if (!ev.funny.includes(j)) ev.funny.push(j); }

  // 2. Оскорбления
  if (INSULT_RE.test(t) && (/ты|тебя|бот/.test(t) || t.includes(ch.name.toLowerCase()))) return R(line(ch, 'insult'), 'base');

  // 3. Машина
  if (mentionsDriving(t)) return R(line(ch, 'car'), 'final', { action: 'taxi' });

  // 4. Знакомство
  if (ev.phase === 'intro' || ev.phase === 'introConfirm' || ev.phase === 'introNick') {
    const r = await intro(ev, raw, t);
    if (r) return r;
  }
  if (ev.phase === 'occasion') {
    ev.occasion = detectOccasion(t);
    ev.quick = ev.occasion === 'quick';
    ev.phase = 'drink';
    const d = detectDrink(t);
    if (d) return setDrink(ev, d, t);
    return R(fill(ch, OCC_REPLY[ev.occasion]) + ' ' + line(ch, 'askDrink'));
  }
  if (ev.phase === 'drink') {
    const d = detectDrink(t);
    if (d) return setDrink(ev, d, t);
    if (/все|разное|кто что|каждый/.test(t)) return setDrink(ev, 'vodka', t, 'Каждый своё? Ладно, тогда скажи по ходу, кто что пьёт. А я пока водочки. ');
    return R('Так что пьём-то? Водка, пиво, вино, коктейли? Или сок?');
  }
  if (ev.phase === 'snacks') {
    ev.phase = 'free';
    if (/ничего|нету|нет ничего|пусто|без закус|не надо/.test(t)) return R(fill(ch, 'Без закуски — нельзя! Ну хоть хлеб есть? Хоть сухарики? Ладно, разберёмся. ') + line(ch, 'whatNext'));
    const found = findSnacks(ev.drink, t);
    if (found.length) {
      const s = found[0];
      ev.cooking = { s, step: -1 };
      const also = found[1] ? ` Ещё можно: ${found[1].n.toLowerCase()}.` : '';
      return R(`Из этого под ${DRINKS[ev.drink || 'vodka'].gen} лучше всего — ${s.n.toLowerCase()}!${also} Рассказать, как готовить? Скажи «рассказывай».`, 'base', { base: s.n });
    }
    return R('Хм, из этого что-нибудь придумаем! Нарежь всё красиво — уже закуска. ' + line(ch, 'whatNext'));
  }

  // ---- Свободная фаза ----
  // Игры в процессе
  if (ev.game) { const gt = gameTurn(ev, t, raw); if (gt) return R(gt, 'base'); }

  // Готовка по шагам
  if (ev.cooking && /^(ну\s+)?(рассказывай|расскажи|как готовить|дальше|следующий|следующий шаг|готово|сделал|сделала|давай рассказывай)[.!]?$/.test(t)) {
    const c = ev.cooking; c.step++;
    if (c.step < c.s.steps.length) return R(`Шаг ${c.step + 1}: ${c.s.steps[c.step]}${c.step + 1 < c.s.steps.length ? ' Скажи «дальше».' : ' Всё, готово! Приятного!'}`, 'final');
    ev.cooking = null;
    return R('Всё, закуска готова! Ну, теперь за это надо выпить!');
  }

  // Прощание (ещё не спит)
  if (/спокойной ночи|я спать|пойду спать|расходимся|до завтра|отбой/.test(t)) {
    ev.asleep = true; ev.phase = 'alarm';
    return R(fill(ch, 'Ох, уже? Ну... ладно... спокойной ночи, {addr}. Во сколько будить утром? Скажи время.'), 'final', { action: 'askAlarm' });
  }

  // Чок
  if (/(^|\s)(чок|будем|вздрогнули|вздрогнем|поехали|за нас|ну,? за|давай выпьем|выпьем|наливай|по одной|ещё по одной|еще по одной|по маленькой|тост|алга|ура)(\s|$|[.,!])/.test(t) || /^давай[!.]?$/.test(t)) {
    if (/тост/.test(t) && !/давай|скажи|произнеси/.test(t)) {/* ниже */}
    return R('', 'final', { action: 'chok' });
  }
  // Выпил без чоканья
  if (/(я |уже )?(выпил|махнул|опрокинул|накатил|бахнул)/.test(t)) return R(line(ch, 'noChok'), 'final', { action: 'offended' });

  // Уважаешь
  if (/уважаешь|уважаю/.test(t)) return R(fill(ch, 'Уважаешь? Вот! Я тоже тебя уважаю, {addr}! Это надо закрепить — давай чокнемся!'), 'base');

  // Анекдоты
  if (/анекдот|пошути|шутк|смешное|байк|рассмеши/.test(t)) return R(pickJoke(ev, t), 'base', { base: 'анекдот' });
  // Тост отдельно
  if (/тост/.test(t)) return R('Слушайте тост! ' + pickToast(ev) + ' Чокаемся?', 'base');
  // Коктейли / бармен
  if (/коктейл|намешай|бармен|посоветуй (что )?выпить|что выпить|сомелье/.test(t)) {
    const words = t.split(/\s+/);
    const c = DB.cocktails.find((x) => words.some((w) => w.length > 3 && x.n.toLowerCase().includes(w))) || DB.cocktails.find((x) => t.includes(x.base)) || rnd(DB.cocktails);
    return R(`Как бармен советую: «${c.n}». Нужно: ${c.ing.join(', ')}. ${c.how}`, 'base', { base: c.n });
  }
  // Закуски
  if (/закус|рецепт|приготов|что поесть|голод|холодильник|покушать|пожрать|есть хочу/.test(t)) {
    const found = findSnacks(ev.drink, t);
    const s = found[0] || rnd(DB.snacks.filter((x) => x.d.includes(ev.drink || 'vodka')) || DB.snacks);
    ev.cooking = { s, step: -1 };
    return R(`Предлагаю: ${s.n.toLowerCase()}, минут ${s.time || 'пять'}. Рассказать по шагам? Скажи «рассказывай».`, 'base', { base: s.n });
  }
  // Песни
  if (/спой|песн|споём|споем|запева|караоке/.test(t)) {
    const st = charStage(ev);
    const own = DB.songs.own.filter((s) => s.stage <= Math.max(1, st));
    if (/сво[юё]|сочини|сам/.test(t) || st >= 4 || Math.random() < 0.5) return R('Слушай мою, сам{а} сочинил{а}: ' + rnd(own.length ? own : DB.songs.own).t, 'final', { action: 'song' });
    return R(rnd(DB.songs.suggest), 'base');
  }
  // Игры
  if (/правда или действ/.test(t)) return R(gameStart(ev, 'truth'));
  if (/никогда не/.test(t)) return R(gameStart(ev, 'never'));
  if (/город/.test(t) && /игр|сыгр|давай/.test(t)) return R(gameStart(ev, 'cities'));
  if (/викторин|вопрос/.test(t) && /игр|сыгр|давай|задай/.test(t)) return R(gameStart(ev, 'quiz'));
  if (/крокодил/.test(t)) return R(gameStart(ev, 'croc'), 'final', { action: 'croc' });
  if (/мелоди/.test(t)) return R(gameStart(ev, 'melody'));
  if (/игр|сыграем|поиграем|скучно/.test(t)) return R('Во что сыграем? Есть: «Правда или действие», «Я никогда не...», города, викторина, «Крокодил», «Угадай мелодию». Выбирай!');
  // Юрист
  if (/закон|юрист|кодекс|штраф|суд|прав[ао] |полици|уволи|потребит|верну|шум|тишин|лишат/.test(t)) {
    const a = lawAnswer(t);
    return R((a ? 'Так, тут я трезвею и говорю серьёзно. ' + a : 'Серьёзный вопрос. Без интернета скажу только общее: собери документы, напиши письменную претензию, сроки не пропускай. Точнее — проверь на adilet.zan.kz, когда будет связь.'), 'base', { heavy: true, sober: true, base: 'юрист' });
  }
  // Такси
  if (/такси|домой ехать|как доехать|довези|довезти/.test(t)) return R('Такси — правильное решение! Открываю кнопки такси на экране. Напиши, как доедешь!', 'final', { action: 'taxi' });
  if (/вод[ыу]|водичк|попить/.test(t)) { ev.sinceWater = 0; return R('Водичка — это мудро! Уважаю. Пей-пей, а я подожду.'); }
  if (/похмел/.test(t)) return R(fill(ch, HANGOVER));

  // Свободный разговор — облако, а без него стадийная реплика
  const st = charStage(ev);
  let fallback;
  if (Math.random() < 0.45) fallback = stageLine(ch, st, { name: addrName(ev), wrong: wrongName(ev) });
  else if (st >= 1 && Math.random() < 0.3) fallback = 'Кстати, анекдот вспомнил{а}: ' + pickJoke(ev, t);
  else fallback = line(ch, 'unknown');
  const long = raw.length > 120;
  return R(fill(ch, fallback, { name: addrName(ev) }), 'free', { heavy: st === 2 || long });
}

async function intro(ev, raw, t) {
  const ch = ev.character;
  const R = (text, kind = 'final', extra = {}) => ({ text, kind, ...extra });
  if (ev.phase === 'introConfirm') {
    if (isYes(t)) {
      const nm = ev.pending; ev.pending = null;
      const known = await findPerson(nm.full).catch(() => null) || await findPerson(nm.short).catch(() => null);
      const p = addParticipant(ev, nm, known ? { personId: known.id, nick: known.nick || '', facts: { ...known.facts }, stories: [...(known.stories || [])] } : {});
      if (known) {
        ev.phase = 'intro';
        const more = ev.participants.length < 5 ? ' ' + line(ch, 'askNextName') + ' Если все — скажи «всё».' : '';
        return R(recallLine(known) + more, 'final', { action: 'participants' });
      }
      ev.phase = 'introNick';
      return R(line(ch, 'nameOk', { name: p.name }), 'final', { action: 'participants' });
    }
    if (isNo(t)) { ev.phase = 'intro'; ev.pending = null; return R('Ой, прости! А как правильно?'); }
    const nm = extractName(raw); if (nm) { ev.pending = nm; return R(confirmText(ch, nm)); }
  }
  if (ev.phase === 'introNick') {
    const p = speaker(ev);
    ev.phase = 'intro';
    const more = ev.participants.length < 5 ? ' ' + line(ch, 'askNextName') + ' Если все — скажи «всё».' : '';
    if (/нет|нету|никак|не ?знаю|просто|по имени/.test(t)) return R(line(ch, 'nickSuggest', { nick: suggestNick() }) + more);
    const m = raw.replace(/[.!?,]/g, '').match(/(?:зовут|называют|кличут|прозвище)\s+(.+)$/i);
    const nick = (m ? m[1] : raw.replace(/[.!?,]/g, '')).trim().split(/\s+/).slice(-2).join(' ');
    if (p) p.nick = nick.charAt(0).toUpperCase() + nick.slice(1);
    return R(line(ch, 'nickSaved', { nick: p ? p.nick : nick }) + more, 'final', { action: 'participants' });
  }
  if (ev.phase === 'intro') {
    if (ev.participants.length && /^(всё|все|всё,? все тут|все тут|больше никого|никого|я один|одни|хватит|нет|начинаем|поехали)/.test(t)) {
      ev.phase = 'occasion';
      return R((ev.participants.length > 1 ? 'Отличная компания собралась! ' : 'Ну, вдвоём — тоже душевно! ') + line(ch, 'askOccasion'));
    }
    if (ev.participants.length >= 5) { ev.phase = 'occasion'; return R('Пятеро — полный стол! ' + line(ch, 'askOccasion')); }
    const nm = extractName(raw);
    if (nm) { ev.pending = nm; ev.phase = 'introConfirm'; return R(confirmText(ch, nm)); }
    if (!ev.participants.length) return R('Не расслышал{а}... Как тебя зовут?'.replace('{а}', ch.female ? 'а' : ''));
    // говорит что-то другое — переходим к застолью
    ev.phase = 'occasion';
    return null;
  }
  return null;
}

function confirmText(ch, nm) {
  if (nm.short !== nm.full) return line(ch, 'confirmName', { short: nm.short, full: nm.full });
  return line(ch, 'confirmSimple', { full: nm.full });
}

function setDrink(ev, d, t, prefix = '') {
  const ch = ev.character;
  ev.drink = d === 'none' ? (ev.drink || 'none') : d;
  const sp = speaker(ev);
  if (sp) sp.drink = d;
  for (const p of ev.participants) if (!p.drink) p.drink = d;
  if (d === 'none' && ev.participants.every((p) => p.drink === 'none')) ev.drink = 'none';
  const resp = prefix + fill(ch, DRINK_REPLY[d]);
  if (ev.quick) { ev.phase = 'free'; return { text: resp + ' ' + line(ch, 'quickMode') + ' Ну, первый тост — нажимай «Чок!» или скажи «Будем!»', kind: 'final', action: 'drink' }; }
  ev.phase = 'snacks';
  return { text: resp + ' ' + line(ch, 'askSnacks'), kind: 'final', action: 'drink' };
}

function morning(ev, t) {
  const ch = ev.character;
  const R = (text, kind = 'final', extra = {}) => ({ text, kind, ...extra });
  ev.mstep = (ev.mstep || 0) + 1;
  if (/пив|похмел|опохмел|поправ/.test(t)) return R('Пивка?.. Ох... Не, давай лучше рассол. Мне вчера хватило. И тебе, судя по голосу.');
  if (ev.mstep === 1) return R(fill(ch, (/плохо|болит|раскалыв|ужас|трещит|умира/.test(t) ? 'Понимаю... у меня тоже. ' : 'Ну, молодец, крепкий! ') + HANGOVER + ' Рассказать, что вчера было?'), 'base');
  if (ev.mstep === 2 || /что было|вчера|расскажи/.test(t)) return R(recapText(ev), 'base', { base: 'утренний разбор' });
  return R(rnd(['Пей водичку и отдыхай. Вечером созвонимся?', 'Ох... пойду ещё полежу. Спасибо за вечер, правда.', 'Главное — живы. А остальное наладится!']));
}

function plural(n, a, b, c) { const m = n % 10, h = n % 100; return m === 1 && h !== 11 ? a : m >= 2 && m <= 4 && (h < 10 || h >= 20) ? b : c; }

export function recapText(ev) {
  const ppl = ev.participants.map((p) => `${p.nick || p.name} — ${Math.round(p.units)} у.е. (${DRINKS[p.drink || 'vodka'].name})`).join(', ');
  let s = `Значит, вспоминаем. Чокнулись мы ${ev.choks} ${plural(ev.choks, 'раз', 'раза', 'раз')}. `;
  if (ppl) s += `Было: ${ppl}. `;
  if (ev.funny.length) s += `Ржали над анекдотом: «${ev.funny[0].slice(0, 120)}...» `;
  else if (ev.told.length) s += `Я травил анекдоты, например: «${ev.told[0].slice(0, 100)}...» `.replace('травил', ev.character.female ? 'травила' : 'травил');
  if (ev.promises.length) s += `А ещё кто-то обещал: ${ev.promises.slice(0, 3).join('; ')}. Я всё помню! `;
  else s += 'Обещаний вроде не давали — повезло! ';
  return s;
}

// Финальная обработка текста перед озвучкой
export function finalize(ev, text, opts = {}) {
  let out = opts.sober || ev.asleep ? text : spice(ev, text);
  if (!opts.sober) out = distort(out, charStage(ev), names(ev));
  return out;
}

export function sleepText(ev, text) { return fallAsleepMidSentence(text); }

export function wrong(ev) { return wrongName(ev); }
