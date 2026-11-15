// Sample artwork for the demo sandbox.
//
// The demo has no chain to read NFTs from, so each sample piece is drawn here,
// in the browser, from its contract address and token ID. Six collections each
// have their own way of drawing. The same token always gets the same picture.
// None of this is a real NFT, and none of it copies one.

import { hash, random, colour } from './stone.js';

const SIZE = 400;
const fix = value => Math.round(value * 10) / 10;
const pick = (rand, list) => list[Math.floor(rand() * list.length)];
const range = (rand, low, high) => low + rand() * (high - low);
const whole = (rand, low, high) => Math.floor(range(rand, low, high + 1));
const turn = (angle, x, y) => ` transform="rotate(${fix(angle)} ${fix(x)} ${fix(y)})"`;

// ---------------------------------------------------------- Chromatic Forms
// Flat paper shapes laid over one another.

const PAPERS = [
  { name: 'Persimmon', ground: '#f3e9dc', dark: false, inks: ['#e4572e', '#f2a541', '#2d4f6c', '#17313b'] },
  { name: 'Lagoon', ground: '#10222e', dark: true, inks: ['#3ec1b0', '#f25f5c', '#ffe066', '#f4f1de'] },
  { name: 'Orchid', ground: '#efe4f2', dark: false, inks: ['#7b2d8e', '#f06ba8', '#2b3a8c', '#f9b233'] },
  { name: 'Moss', ground: '#e9ead8', dark: false, inks: ['#4a6b3a', '#d9822b', '#1f2d24', '#c94f4f'] },
  { name: 'Ember', ground: '#161320', dark: true, inks: ['#ff7a59', '#7c6cf2', '#f5d76e', '#e9e4f5'] },
];

function paperShape(kind, x, y, r, rand) {
  const quarter = whole(rand, 0, 3) * 90;
  if (kind === 'disc') return `<circle cx="${fix(x)}" cy="${fix(y)}" r="${fix(r)}"/>`;
  if (kind === 'ring') return `<circle cx="${fix(x)}" cy="${fix(y)}" r="${fix(r * 0.78)}" fill="none" stroke="currentColor" stroke-width="${fix(r * 0.36)}"/>`;
  if (kind === 'half') return `<path d="M${fix(x - r)} ${fix(y)}A${fix(r)} ${fix(r)} 0 0 1 ${fix(x + r)} ${fix(y)}Z"${turn(quarter, x, y)}/>`;
  if (kind === 'quarter') return `<path d="M${fix(x - r / 2)} ${fix(y - r / 2)}h${fix(r * 1.3)}a${fix(r * 1.3)} ${fix(r * 1.3)} 0 0 1 ${fix(-r * 1.3)} ${fix(r * 1.3)}Z"${turn(quarter, x, y)}/>`;
  if (kind === 'arch') {
    const w = r * 1.15;
    const h = r * 1.9;
    return `<path d="M${fix(x - w / 2)} ${fix(y + h / 2)}V${fix(y - h / 2 + w / 2)}a${fix(w / 2)} ${fix(w / 2)} 0 0 1 ${fix(w)} 0V${fix(y + h / 2)}Z"${turn(quarter, x, y)}/>`;
  }
  // A pill, lying at an angle.
  return `<rect x="${fix(x - r * 1.2)}" y="${fix(y - r * 0.42)}" width="${fix(r * 2.4)}" height="${fix(r * 0.84)}" rx="${fix(r * 0.42)}"${turn(pick(rand, [-45, 0, 45, 90]), x, y)}/>`;
}

function chromatic(rand) {
  const paper = pick(rand, PAPERS);
  const inks = [...paper.inks].sort(() => rand() - 0.5);
  const kinds = ['disc', 'half', 'arch', 'quarter', 'pill', 'ring'];
  const forms = whole(rand, 4, 5);
  const blend = paper.dark ? 'screen' : 'multiply';
  const parts = [`<rect width="${SIZE}" height="${SIZE}" fill="${paper.ground}"/>`];
  const lead = pick(rand, ['disc', 'half', 'arch']);
  for (let i = 0; i < forms; i++) {
    const first = i === 0;
    const kind = first ? lead : pick(rand, kinds);
    const r = first ? range(rand, 105, 135) : i === forms - 1 ? range(rand, 26, 40) : range(rand, 55, 92);
    const x = first ? range(rand, 150, 250) : range(rand, 70, 330);
    const y = first ? range(rand, 160, 240) : range(rand, 70, 330);
    parts.push(`<g fill="${inks[i % inks.length]}" color="${inks[i % inks.length]}" style="mix-blend-mode:${blend}" opacity=".94">${paperShape(kind, x, y, r, rand)}</g>`);
  }
  return { body: parts.join(''), traits: [['Paper', paper.name], ['Forms', String(forms)], ['Lead form', lead]] };
}

// ---------------------------------------------------------- Orbital Studies
// A star, its orbits seen at a tilt, and whatever is going round.

function orbital(rand) {
  const hue = range(rand, 200, 300);
  const tilt = range(rand, -38, 38);
  const squash = range(rand, 0.28, 0.5);
  const cx = range(rand, 170, 230);
  const cy = range(rand, 180, 220);
  const orbits = whole(rand, 3, 5);
  const warm = range(rand, 25, 80);
  const parts = [
    `<defs><radialGradient id="sky" cx="${fix(cx / 4)}%" cy="${fix(cy / 4)}%" r="75%"><stop offset="0" stop-color="${colour(0.3, 0.09, hue)}"/><stop offset="1" stop-color="${colour(0.12, 0.04, hue)}"/></radialGradient>` +
      `<radialGradient id="star"><stop offset="0" stop-color="#fff"/><stop offset=".3" stop-color="${colour(0.9, 0.12, warm)}"/><stop offset="1" stop-color="${colour(0.7, 0.16, warm)}" stop-opacity="0"/></radialGradient></defs>`,
    `<rect width="${SIZE}" height="${SIZE}" fill="url(#sky)"/>`,
  ];
  let specks = '';
  for (let i = 0; i < 46; i++) specks += `<circle cx="${fix(rand() * SIZE)}" cy="${fix(rand() * SIZE)}" r="${fix(range(rand, 0.5, 1.5))}" opacity="${fix(range(rand, 0.25, 0.9))}"/>`;
  parts.push(`<g fill="#fff">${specks}</g>`);
  parts.push(`<circle cx="${fix(cx)}" cy="${fix(cy)}" r="62" fill="url(#star)"/>`);

  let bodies = 0;
  let lines = '';
  let planets = '';
  const lean = (tilt * Math.PI) / 180;
  for (let i = 0; i < orbits; i++) {
    const rx = 58 + i * range(rand, 30, 38) + range(rand, 0, 10);
    const ry = rx * squash;
    lines += `<ellipse cx="${fix(cx)}" cy="${fix(cy)}" rx="${fix(rx)}" ry="${fix(ry)}"${turn(tilt, cx, cy)}/>`;
    const count = rand() < 0.3 ? 2 : 1;
    for (let j = 0; j < count; j++) {
      const angle = rand() * Math.PI * 2;
      const ox = rx * Math.cos(angle);
      const oy = ry * Math.sin(angle);
      const px = cx + ox * Math.cos(lean) - oy * Math.sin(lean);
      const py = cy + ox * Math.sin(lean) + oy * Math.cos(lean);
      const size = range(rand, 5, 9 + i * 3.5);
      const tone = hue + range(rand, -150, 150);
      planets += `<circle cx="${fix(px)}" cy="${fix(py)}" r="${fix(size)}" fill="${colour(0.74, 0.14, tone)}"/>`;
      planets += `<path d="M${fix(px)} ${fix(py - size)}a${fix(size)} ${fix(size)} 0 0 1 0 ${fix(size * 2)}a${fix(size * 0.55)} ${fix(size)} 0 0 0 0 ${fix(-size * 2)}Z" fill="${colour(0.42, 0.12, tone)}"${turn((Math.atan2(py - cy, px - cx) * 180) / Math.PI, px, py)}/>`;
      if (size > 13 && rand() < 0.6) planets += `<ellipse cx="${fix(px)}" cy="${fix(py)}" rx="${fix(size * 1.9)}" ry="${fix(size * 0.5)}" fill="none" stroke="${colour(0.86, 0.08, tone)}" stroke-width="2"${turn(tilt - 12, px, py)}/>`;
      bodies++;
    }
  }
  parts.push(`<g fill="none" stroke="#fff" stroke-opacity=".34" stroke-width="1.1">${lines}</g>`, planets);
  return { body: parts.join(''), traits: [['Orbits', String(orbits)], ['Bodies', String(bodies)], ['Tilt', `${Math.round(tilt)}°`]] };
}

// ------------------------------------------------------- Quiet Architecture
// A few plain buildings in low sun.

const PLASTERS = [
  { name: 'Sand', hue: 70 },
  { name: 'Sage', hue: 140 },
  { name: 'Blush', hue: 25 },
  { name: 'Haze', hue: 240 },
  { name: 'Clay', hue: 45 },
];

function architecture(rand) {
  const plaster = pick(rand, PLASTERS);
  const hue = plaster.hue;
  const accent = hue + pick(rand, [150, 180, 210]);
  const ground = 292;
  const sky = colour(0.9, 0.035, hue);
  const lit = colour(0.96, 0.02, hue);
  const shade = colour(0.74, 0.05, hue);
  const cast = colour(0.7, 0.05, hue);
  const opening = colour(0.45, 0.07, accent);
  const sunX = range(rand, 70, 330);
  const parts = [
    `<rect width="${SIZE}" height="${SIZE}" fill="${sky}"/>`,
    `<circle cx="${fix(sunX)}" cy="${fix(range(rand, 70, 130))}" r="${fix(range(rand, 26, 44))}" fill="${colour(0.8, 0.13, accent)}"/>`,
    `<rect y="${ground}" width="${SIZE}" height="${SIZE - ground}" fill="${colour(0.82, 0.05, hue)}"/>`,
  ];
  const count = whole(rand, 3, 4);
  const kinds = ['block', 'arch', 'stairs', 'tower', 'gate'];
  const used = [];
  let x = range(rand, 22, 44);
  let shadows = '';
  let walls = '';
  for (let i = 0; i < count; i++) {
    const kind = pick(rand, kinds);
    used.push(kind);
    const w = kind === 'tower' ? range(rand, 44, 60) : range(rand, 70, 104);
    const h = kind === 'stairs' ? range(rand, 70, 120) : kind === 'tower' ? range(rand, 170, 220) : range(rand, 90, 180);
    const top = ground - h;
    const side = w * 0.26;
    shadows += `<path d="M${fix(x)} ${ground}h${fix(w)}l${fix(h * 0.55)} ${fix(h * 0.2)}h${fix(-w)}Z"/>`;
    if (kind === 'stairs') {
      const steps = whole(rand, 4, 6);
      let d = `M${fix(x)} ${ground}`;
      for (let s = 0; s < steps; s++) d += `V${fix(ground - (h / steps) * (s + 1))}h${fix(w / steps)}`;
      walls += `<path d="${d}V${ground}Z" fill="${lit}"/>`;
      for (let s = 0; s < steps; s++) walls += `<rect x="${fix(x + (w / steps) * s)}" y="${fix(ground - (h / steps) * (s + 1))}" width="${fix(w / steps)}" height="5" fill="${shade}"/>`;
    } else {
      walls += `<rect x="${fix(x)}" y="${fix(top)}" width="${fix(w)}" height="${fix(h)}" fill="${lit}"/>`;
      walls += `<rect x="${fix(x + w - side)}" y="${fix(top)}" width="${fix(side)}" height="${fix(h)}" fill="${shade}"/>`;
      if (kind === 'tower') walls += `<path d="M${fix(x)} ${fix(top)}a${fix(w / 2)} ${fix(w / 2)} 0 0 1 ${fix(w)} 0Z" fill="${colour(0.62, 0.12, accent)}"/>`;
      if (kind === 'arch' || kind === 'tower') {
        const ow = (w - side) * 0.46;
        const oh = Math.min(h * 0.5, 80);
        const ox = x + (w - side - ow) / 2;
        walls += `<path d="M${fix(ox)} ${ground}v${fix(-oh + ow / 2)}a${fix(ow / 2)} ${fix(ow / 2)} 0 0 1 ${fix(ow)} 0V${ground}Z" fill="${opening}"/>`;
      }
      if (kind === 'gate') {
        const gap = w * 0.5;
        walls += `<rect x="${fix(x + (w - side - gap) / 2)}" y="${fix(top + h * 0.2)}" width="${fix(gap)}" height="${fix(h * 0.8)}" fill="${sky}"/>`;
        walls += `<rect x="${fix(x + (w - side - gap) / 2 + gap - 9)}" y="${fix(top + h * 0.2)}" width="9" height="${fix(h * 0.8)}" fill="${shade}"/>`;
      }
      if (kind === 'block' && rand() < 0.7) {
        const size = range(rand, 12, 18);
        const rows = whole(rand, 1, 2);
        for (let r = 0; r < rows; r++) walls += `<rect x="${fix(x + (w - side) * 0.3)}" y="${fix(top + 22 + r * (size + 16))}" width="${fix(size)}" height="${fix(size)}" fill="${opening}"/>`;
      }
    }
    x += w + range(rand, -14, 16);
    if (x > SIZE - 70) break;
  }
  parts.push(`<g fill="${cast}" opacity=".55">${shadows}</g>`, walls);
  return { body: parts.join(''), traits: [['Plaster', plaster.name], ['Structures', String(used.length)], ['Tallest', used.includes('tower') ? 'Tower' : 'Block']] };
}

// -------------------------------------------------------------- After Hours
// A wet road at night: a skyline, and the lights running away down the street.

const NEONS = [
  { name: 'Arcade', lights: ['#ff4f8b', '#3fd9ff', '#ffb347', '#9b6bff'] },
  { name: 'Harbour', lights: ['#3fffd2', '#3f8cff', '#f4f1de', '#ff6b6b'] },
  { name: 'Late show', lights: ['#ffd23f', '#ff5e5b', '#c77dff', '#ff9e00'] },
  { name: 'Signal', lights: ['#7cff6b', '#ff4f8b', '#3fd9ff', '#f8f32b'] },
];

function afterHours(rand) {
  const neon = pick(rand, NEONS);
  const horizon = range(rand, 205, 250);
  const vx = range(rand, 130, 270);
  const skyHue = range(rand, 270, 320);
  const streaks = whole(rand, 7, 10);
  let defs = `<linearGradient id="night" x2="0" y2="1"><stop offset="0" stop-color="${colour(0.13, 0.05, skyHue)}"/><stop offset="1" stop-color="${colour(0.27, 0.11, skyHue)}"/></linearGradient>` +
    `<radialGradient id="haze"><stop offset="0" stop-color="${neon.lights[0]}" stop-opacity=".5"/><stop offset="1" stop-color="${neon.lights[0]}" stop-opacity="0"/></radialGradient>`;
  neon.lights.forEach((light, i) => {
    defs += `<linearGradient id="ray${i}" x1="${fix(vx)}" y1="${fix(horizon)}" x2="${fix(vx)}" y2="${SIZE}" gradientUnits="userSpaceOnUse"><stop offset="0" stop-color="${light}" stop-opacity="0"/><stop offset=".35" stop-color="${light}" stop-opacity=".75"/><stop offset="1" stop-color="${light}"/></linearGradient>`;
  });
  const parts = [
    `<defs>${defs}</defs>`,
    `<rect width="${SIZE}" height="${SIZE}" fill="url(#night)"/>`,
    `<ellipse cx="${fix(vx)}" cy="${fix(horizon)}" rx="230" ry="80" fill="url(#haze)"/>`,
  ];
  // A sign hanging in the sky.
  const signX = range(rand, 60, 340);
  const signY = range(rand, 50, 110);
  const signR = range(rand, 20, 36);
  parts.push(`<circle cx="${fix(signX)}" cy="${fix(signY)}" r="${fix(signR)}" fill="none" stroke="${neon.lights[1]}" stroke-width="5"/>`,
    `<circle cx="${fix(signX)}" cy="${fix(signY)}" r="${fix(signR)}" fill="none" stroke="${neon.lights[1]}" stroke-width="14" opacity=".18"/>`);
  // The skyline, with a few windows still lit.
  let towers = '';
  let windows = '';
  for (let x = -10; x < SIZE; ) {
    const w = range(rand, 26, 58);
    const h = range(rand, 30, 150) * (0.55 + Math.min(1, Math.abs(x + w / 2 - vx) / 170) * 0.6);
    towers += `<rect x="${fix(x)}" y="${fix(horizon - h)}" width="${fix(w + 1)}" height="${fix(h + 1)}"/>`;
    for (let wy = horizon - h + 9; wy < horizon - 10; wy += 13) {
      for (let wx = x + 6; wx < x + w - 8; wx += 11) if (rand() < 0.2) windows += `<rect x="${fix(wx)}" y="${fix(wy)}" width="5" height="6" fill="${pick(rand, neon.lights)}" opacity="${fix(range(rand, 0.5, 0.95))}"/>`;
    }
    x += w;
  }
  parts.push(`<g fill="${colour(0.1, 0.035, skyHue)}">${towers}</g>`, windows);
  parts.push(`<rect y="${fix(horizon)}" width="${SIZE}" height="${fix(SIZE - horizon)}" fill="${colour(0.1, 0.04, skyHue)}"/>`);
  let rays = '';
  for (let i = 0; i < streaks; i++) {
    const centre = range(rand, -120, SIZE + 120);
    const width = range(rand, 5, 26);
    rays += `<path d="M${fix(vx)} ${fix(horizon)}L${fix(centre - width)} ${SIZE}H${fix(centre + width)}Z" fill="url(#ray${i % neon.lights.length})" opacity="${fix(range(rand, 0.55, 0.95))}"/>`;
  }
  parts.push(`<g style="mix-blend-mode:screen">${rays}</g>`);
  return { body: parts.join(''), traits: [['District', neon.name], ['Light trails', String(streaks)], ['Horizon', horizon < 225 ? 'High' : 'Low']] };
}

// ---------------------------------------------------------- Parallel Worlds
// One horizon, two worlds: the land above and its opposite below.

function ridge(rand, base, height, steps = 16) {
  let level = range(rand, 0.25, 0.7);
  let d = `M0 ${fix(base)}`;
  for (let i = 0; i <= steps; i++) {
    level = Math.min(1, Math.max(0.08, level + range(rand, -0.34, 0.34)));
    d += `L${fix((SIZE / steps) * i)} ${fix(base - level * height)}`;
  }
  return `${d}L${SIZE} ${fix(base)}Z`;
}

function parallel(rand) {
  const day = pick(rand, [35, 70, 205, 335]);
  const night = pick(rand, [245, 268, 288, 305]);
  const horizon = range(rand, 185, 215);
  const sunX = range(rand, 110, 290);
  const sunR = range(rand, 50, 78);
  const layers = whole(rand, 2, 3);
  const dayAbove = rand() < 0.5;
  const sky = (isDay, id) =>
    `<linearGradient id="${id}" x2="0" y2="1"><stop offset="0" stop-color="${isDay ? colour(0.8, 0.1, day + 150) : colour(0.15, 0.07, night)}"/>` +
    `<stop offset="1" stop-color="${isDay ? colour(0.92, 0.09, day) : colour(0.4, 0.15, night + 30)}"/></linearGradient>`;
  const land = (isDay, depth) => (isDay ? colour(0.66 - depth * 0.13, 0.1, day + 170 + depth * 14) : colour(0.36 - depth * 0.08, 0.1, night - 30 + depth * 12));
  const sun = isDay => (isDay ? colour(0.97, 0.07, day + 20) : colour(0.93, 0.05, night + 60));
  let top = '';
  let bottom = '';
  for (let i = 0; i < layers; i++) {
    const shape = ridge(rand, horizon, 92 - i * 28);
    top += `<path d="${shape}" fill="${land(dayAbove, i)}"/>`;
    bottom += `<path d="${shape}" fill="${land(!dayAbove, i)}"/>`;
  }
  const flip = `transform="translate(0 ${fix(horizon * 2)}) scale(1 -1)"`;
  const parts = [
    `<defs>${sky(dayAbove, 'over')}${sky(!dayAbove, 'under')}<clipPath id="up"><rect width="${SIZE}" height="${fix(horizon)}"/></clipPath><clipPath id="down"><rect y="${fix(horizon)}" width="${SIZE}" height="${fix(SIZE - horizon)}"/></clipPath></defs>`,
    `<rect width="${SIZE}" height="${fix(horizon)}" fill="url(#over)"/>`,
    `<rect y="${fix(horizon)}" width="${SIZE}" height="${fix(SIZE - horizon)}" fill="${dayAbove ? colour(0.15, 0.07, night) : colour(0.8, 0.1, day + 150)}"/>`,
    `<g ${flip}><rect width="${SIZE}" height="${fix(horizon)}" fill="url(#under)"/></g>`,
    `<circle cx="${fix(sunX)}" cy="${fix(horizon)}" r="${fix(sunR)}" fill="${sun(dayAbove)}" clip-path="url(#up)"/>`,
    `<circle cx="${fix(sunX)}" cy="${fix(horizon)}" r="${fix(sunR)}" fill="${sun(!dayAbove)}" clip-path="url(#down)"/>`,
    top,
    `<g ${flip}>${bottom}</g>`,
    `<rect y="${fix(horizon - 0.75)}" width="${SIZE}" height="1.5" fill="#fff" opacity=".7"/>`,
  ];
  return { body: parts.join(''), traits: [['Above', dayAbove ? 'Day' : 'Night'], ['Below', dayAbove ? 'Night' : 'Day'], ['Ridges', String(layers)]] };
}

// ------------------------------------------------------------ Soft Geometry
// A quilt of rounded tiles.

const QUILTS = [
  { name: 'Sorbet', ground: '#fbf3ea', tones: ['#f7b7a3', '#ea5f89', '#9b3192', '#57167e', '#f9d976'] },
  { name: 'Pool', ground: '#eef6f4', tones: ['#9bdeac', '#3aa6b9', '#22577a', '#f6ae2d', '#f8e9a1'] },
  { name: 'Dusk', ground: '#1d1a2f', tones: ['#f2c6de', '#8e7dbe', '#f7d9c4', '#3f3a6b', '#c9e4de'] },
  { name: 'Clay', ground: '#f4ede4', tones: ['#e07a5f', '#3d405b', '#81b29a', '#f2cc8f', '#d9bca3'] },
];

function softGeometry(rand) {
  const quilt = pick(rand, QUILTS);
  const cells = pick(rand, [3, 4, 4, 5]);
  const margin = 26;
  const side = (SIZE - margin * 2) / cells;
  const parts = [`<rect width="${SIZE}" height="${SIZE}" fill="${quilt.ground}"/>`];
  const motifs = ['quarter', 'quarter', 'half', 'disc', 'leaf', 'dot'];
  let rounds = 0;
  for (let row = 0; row < cells; row++) {
    for (let col = 0; col < cells; col++) {
      const x = margin + col * side;
      const y = margin + row * side;
      const back = pick(rand, quilt.tones);
      let front = pick(rand, quilt.tones);
      if (front === back) front = quilt.tones[(quilt.tones.indexOf(back) + 2) % quilt.tones.length];
      const motif = pick(rand, motifs);
      const spin = turn(whole(rand, 0, 3) * 90, x + side / 2, y + side / 2);
      const s = fix(side);
      parts.push(`<rect x="${fix(x)}" y="${fix(y)}" width="${fix(side + 0.5)}" height="${fix(side + 0.5)}" fill="${back}"/>`);
      if (motif === 'quarter') parts.push(`<path d="M${fix(x)} ${fix(y)}h${s}a${s} ${s} 0 0 1 -${s} ${s}Z" fill="${front}"${spin}/>`);
      else if (motif === 'half') parts.push(`<path d="M${fix(x)} ${fix(y)}h${s}a${fix(side / 2)} ${fix(side / 2)} 0 0 1 -${s} 0Z" fill="${front}"${spin}/>`);
      else if (motif === 'leaf') parts.push(`<path d="M${fix(x)} ${fix(y)}a${s} ${s} 0 0 1 ${s} ${s}a${s} ${s} 0 0 1 -${s} -${s}Z" fill="${front}"${spin}/>`);
      else parts.push(`<circle cx="${fix(x + side / 2)}" cy="${fix(y + side / 2)}" r="${fix(motif === 'disc' ? side / 2 : side / 5)}" fill="${front}"/>`);
      if (motif === 'disc' || motif === 'dot') rounds++;
    }
  }
  return { body: parts.join(''), traits: [['Quilt', quilt.name], ['Grid', `${cells} × ${cells}`], ['Rounds', String(rounds)]] };
}

// ---------------------------------------------------------------- the pieces

const COLLECTIONS = [
  { name: 'Chromatic Forms', piece: 'Chromatic Form', draw: chromatic },
  { name: 'Orbital Studies', piece: 'Orbital Study', draw: orbital },
  { name: 'Quiet Architecture', piece: 'Quiet Structure', draw: architecture },
  { name: 'After Hours', piece: 'After Hours', draw: afterHours },
  { name: 'Parallel Worlds', piece: 'Parallel World', draw: parallel },
  { name: 'Soft Geometry', piece: 'Soft Geometry', draw: softGeometry },
];

const drawn = new Map();

/** Which sample collection an address stands for. The seeded pools use six neighbouring addresses, one each. */
function collectionOf(address) {
  let number = 0;
  try {
    number = Number(BigInt(address) % 6n);
  } catch {
    number = hash(address) % 6;
  }
  return COLLECTIONS[(number + 4) % 6];
}

/** The name of the sample collection at an address. */
export const demoCollection = address => collectionOf(address).name;

/**
 * The sample piece for a token: its name, collection, picture and traits.
 * @param {{address: string, id: string}} asset
 */
export function demoPiece(asset) {
  const key = `${String(asset.address).toLowerCase()}:${asset.id}`;
  if (drawn.has(key)) return drawn.get(key);
  const collection = collectionOf(asset.address);
  const { body, traits } = collection.draw(random(hash(key)));
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${SIZE} ${SIZE}">${body}</svg>`;
  const piece = {
    name: `${collection.piece} #${asset.id}`,
    collection: collection.name,
    description: 'Sample artwork drawn in your browser for the Shard demo. It is not a real NFT.',
    images: [`data:image/svg+xml,${encodeURIComponent(svg)}`],
    traits,
  };
  if (drawn.size > 400) drawn.clear();
  drawn.set(key, piece);
  return piece;
}
