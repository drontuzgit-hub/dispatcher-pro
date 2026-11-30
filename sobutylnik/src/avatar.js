// SVG-аватар: лицо краснеет, глаза съезжают и закрываются по стадиям.

const SKIN = { mihalych: [236, 196, 160], sanek: [232, 190, 150], galya: [244, 208, 182] };
const mix = (a, b, k) => a.map((x, i) => Math.round(x + (b[i] - x) * k));
const rgb = (c) => `rgb(${c[0]},${c[1]},${c[2]})`;

export function avatarSVG(id, stage = 0, asleep = false) {
  const k = Math.min(stage / 7, 1);
  const skin = rgb(mix(SKIN[id] || SKIN.mihalych, [226, 120, 110], k * 0.75));
  const blush = 0.1 + k * 0.6;
  const nose = rgb(mix([225, 160, 140], [215, 70, 70], k));
  // глаза: разъезжаются и косят
  const dx = stage >= 5 ? 3 : stage >= 3 ? 1.5 : 0;
  const dy = stage >= 6 ? 2 : 0;
  const lid = asleep ? 13 : Math.max(0, (stage - 1) * 1.6); // опускание век
  const eyeL = `<circle cx="${78 - 0}" cy="96" r="11" fill="#fff"/><circle cx="${78 + dx}" cy="${97 + dy}" r="5.5" fill="#2b1a10"/>`;
  const eyeR = `<circle cx="122" cy="96" r="11" fill="#fff"/><circle cx="${122 - dx * (stage >= 5 ? -1 : 1)}" cy="${97 - dy}" r="5.5" fill="#2b1a10"/>`;
  const lids = `<rect x="64" y="84" width="28" height="${lid}" fill="${skin}"/><rect x="108" y="84" width="28" height="${lid}" fill="${skin}"/>`;
  let mouth;
  if (asleep) mouth = `<ellipse class="mouth-talk" cx="100" cy="146" rx="9" ry="7" fill="#5a1f1f"/>`;
  else if (stage === 6) mouth = `<path d="M80 152 Q100 138 120 152" stroke="#5a1f1f" stroke-width="5" fill="none" stroke-linecap="round"/><ellipse class="mouth-talk" cx="100" cy="148" rx="8" ry="2" fill="#5a1f1f" opacity=".6"/>`;
  else if (stage === 3) mouth = `<path d="M82 148 Q100 142 118 150" stroke="#5a1f1f" stroke-width="5" fill="none" stroke-linecap="round"/><ellipse class="mouth-talk" cx="100" cy="148" rx="8" ry="2" fill="#5a1f1f" opacity=".6"/>`;
  else { const c = stage === 0 ? 150 : 158; mouth = `<path d="M80 142 Q100 ${c} 120 142" stroke="#5a1f1f" stroke-width="5" fill="none" stroke-linecap="round"/><ellipse class="mouth-talk" cx="100" cy="147" rx="10" ry="3" fill="#5a1f1f" opacity=".7"/>`; }

  let hair = '', extra = '', brows = '';
  const browTilt = stage === 6 ? 6 : stage === 3 ? 3 : stage >= 4 ? -3 : 0;
  brows = `<path d="M66 ${78 + browTilt} L90 ${78 - browTilt}" stroke="#3b2a1e" stroke-width="4" stroke-linecap="round"/><path d="M110 ${78 - browTilt} L134 ${78 + browTilt}" stroke="#3b2a1e" stroke-width="4" stroke-linecap="round"/>`;
  if (id === 'mihalych') {
    hair = `<path d="M40 88 Q42 40 100 36 Q158 40 160 88 Q150 60 100 58 Q50 60 40 88Z" fill="#b9b4ae"/>`;
    extra = `<path d="M76 134 Q100 124 124 134 Q118 142 100 138 Q82 142 76 134Z" fill="#a9a39c"/>`;
    brows = brows.replace(/#3b2a1e/g, '#9c968f');
  } else if (id === 'sanek') {
    hair = `<path d="M42 84 Q40 32 100 30 Q162 32 158 84 Q148 50 100 50 Q60 50 42 84Z" fill="#3a2618"/>`;
    extra = `<path d="M54 120 Q60 176 100 180 Q140 176 146 120 Q140 160 100 164 Q60 160 54 120Z" fill="#4a3020" opacity=".85"/>`;
  } else {
    hair = `<path d="M30 160 Q22 40 100 32 Q178 40 170 160 Q160 120 156 84 Q140 52 100 52 Q60 52 44 84 Q40 120 30 160Z" fill="#c4542c"/>`;
    extra = `<circle cx="44" cy="118" r="5" fill="#f3a712"/><circle cx="156" cy="118" r="5" fill="#f3a712"/>`;
    mouth = mouth.replace(/#5a1f1f/g, '#b0303a');
  }
  return `<svg viewBox="0 0 200 200" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="аватар">
    <ellipse cx="100" cy="196" rx="70" ry="10" fill="#000" opacity=".25"/>
    ${id === 'galya' ? hair : ''}
    <ellipse cx="100" cy="108" rx="60" ry="70" fill="${skin}"/>
    <ellipse cx="40" cy="108" rx="9" ry="14" fill="${skin}"/><ellipse cx="160" cy="108" rx="9" ry="14" fill="${skin}"/>
    ${id !== 'galya' ? hair : ''}
    <ellipse cx="66" cy="124" rx="14" ry="9" fill="#e8504a" opacity="${blush}"/>
    <ellipse cx="134" cy="124" rx="14" ry="9" fill="#e8504a" opacity="${blush}"/>
    ${eyeL}${eyeR}${lids}${brows}
    <ellipse cx="100" cy="118" rx="9" ry="12" fill="${nose}"/>
    ${extra}${mouth}
  </svg>`;
}
