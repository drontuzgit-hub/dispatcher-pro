// Стадии опьянения, единицы напитков, искажение речи и параметры голоса.

export const DRINKS = {
  vodka:    { gen: 'водку', name: 'водка',    unit: 1,   vessel: 'стопка',  sound: 'shot',  icon: '🥃' },
  beer:     { gen: 'пиво', name: 'пиво',     unit: 1.5, vessel: 'кружка',  sound: 'mug',   icon: '🍺' },
  wine:     { gen: 'вино', name: 'вино',     unit: 1.5, vessel: 'бокал',   sound: 'glass', icon: '🍷' },
  cocktail: { gen: 'коктейли', name: 'коктейль', unit: 2,   vessel: 'бокал',   sound: 'glass', icon: '🍸' },
  cognac:   { gen: 'коньяк', name: 'коньяк',   unit: 1,   vessel: 'рюмка',   sound: 'shot',  icon: '🥃' },
  none:     { gen: 'сок', name: 'сок/вода', unit: 0,   vessel: 'стакан',  sound: 'glass', icon: '🥤' },
};

// Распознаём напиток в речи
export function detectDrink(text) {
  const t = text.toLowerCase();
  if (/водк|водоч|самогон|горилк|чача/.test(t)) return 'vodka';
  if (/коньяк|коньяч|виски|бренди|ром\b|текил|джин\b/.test(t)) return 'cognac';
  if (/пив|пивас|пенн|светл[оа]е|тёмн[оа]е|лагер|эль\b/.test(t)) return 'beer';
  if (/вин[оа]|винц|шампан|игрист|просекк|кагор/.test(t)) return 'wine';
  if (/коктейл|мохит|отвертк|отвёртк|маргарит|шприц/.test(t)) return 'cocktail';
  if (/сок|вод[уы]\b|воду|чай|кол[ау]|лимонад|не пью|кумыс|айран/.test(t)) return 'none';
  return null;
}

export const STAGES = [
  { id: 0, min: 0,  name: 'Трезвый',              short: 'трезв' },
  { id: 1, min: 1,  name: 'Разогрев',             short: 'разогрев' },
  { id: 2, min: 4,  name: 'Душевная',             short: 'душевно' },
  { id: 3, min: 7,  name: '«Ты меня уважаешь?»',  short: 'уважаешь?' },
  { id: 4, min: 9,  name: '«Я вас всех люблю»',   short: 'люблю всех' },
  { id: 5, min: 12, name: 'Фантазии',             short: 'фантазии' },
  { id: 6, min: 15, name: '«Всех ненавижу»',      short: 'ворчит' },
  { id: 7, min: 17, name: 'Вырубание',            short: 'вырубается' },
];

export function stageFor(units) {
  let s = STAGES[0];
  for (const st of STAGES) if (units >= st.min) s = st;
  return s;
}

// Параметры голоса: медленнее и ниже по стадиям
export function voiceParams(stage, basePitch = 1, baseRate = 1) {
  const k = stage / 7;
  return {
    rate: Math.max(0.6, baseRate * (1.02 - 0.32 * k)),
    pitch: Math.max(0.3, basePitch * (1 - 0.35 * k)),
  };
}

const rnd = (a) => a[Math.floor(Math.random() * a.length)];

// Искажение текста перед озвучкой и показом
export function distort(text, stage, names = []) {
  if (stage < 2) return text;
  let words = text.split(/(\s+)/);
  const hicChance = [0, 0, 0.03, 0.06, 0.08, 0.1, 0.1, 0.14][stage];
  const stretchChance = [0, 0, 0, 0.04, 0.07, 0.1, 0.1, 0.16][stage];
  const repeatChance = [0, 0, 0, 0.02, 0.04, 0.05, 0.05, 0.08][stage];
  const out = [];
  for (const w of words) {
    if (/^\s+$/.test(w) || w.length < 3) { out.push(w); continue; }
    let x = w;
    if (Math.random() < stretchChance) x = x.replace(/([аеёиоуыэюя])/i, '$1$1$1');
    if (stage >= 7 && Math.random() < 0.15) x = x.replace(/с/g, 'ш').replace(/з/g, 'ж');
    out.push(x);
    if (Math.random() < repeatChance) out.push(' ', x.replace(/[,.!?]/g, ''));
    if (Math.random() < hicChance) out.push(' — ик! —');
  }
  let res = out.join('');
  // Путаница имён на поздних стадиях
  if (stage >= 6 && names.length > 1 && Math.random() < 0.4) {
    const a = rnd(names);
    let b = rnd(names);
    if (a !== b) res = res.replace(new RegExp(a, 'g'), `${b}... то есть ${a}`);
  }
  if (stage >= 5) res = res.replace(/\. /g, () => (Math.random() < 0.3 ? '... ' : '. '));
  return res;
}

// Засыпание посреди фразы
export function fallAsleepMidSentence(text) {
  const words = text.split(' ');
  const cut = Math.max(2, Math.floor(words.length * (0.3 + Math.random() * 0.3)));
  return words.slice(0, cut).join(' ') + '... хррр... хррр...';
}
