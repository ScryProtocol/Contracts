// Draws a pool's funding gauge as a cut stone seen from above.
//
// Every facet stands for a slice of the pool. Facets light up clockwise from
// twelve o'clock as the pool funds, and the visitor's own slice is the palest.
// The cut, colour and proportions come from the pool's address, so a pool
// always grows the same stone. The NFTs themselves are shown by nft.js; the
// stone sits beside them and says how far the pool has funded.

const TAU = Math.PI * 2;
const LIGHT = [-0.53, -0.85]; // the light sits up and to the left

/** Colour and cut for each look. Sample pools use the first six in order. */
const LOOKS = [
  { name: 'amethyst', hue: 302, chroma: 0.17, cut: 'round' },
  { name: 'sapphire', hue: 258, chroma: 0.17, cut: 'oval' },
  { name: 'emerald', hue: 162, chroma: 0.15, cut: 'radiant' },
  { name: 'ruby', hue: 12, chroma: 0.19, cut: 'cushion' },
  { name: 'aquamarine', hue: 212, chroma: 0.12, cut: 'hexagon' },
  { name: 'citrine', hue: 78, chroma: 0.15, cut: 'pear' },
  { name: 'spinel', hue: 345, chroma: 0.17, cut: 'marquise' },
  { name: 'peridot', hue: 128, chroma: 0.16, cut: 'trillion' },
  { name: 'tanzanite', hue: 280, chroma: 0.16, cut: 'octagon' },
  { name: 'topaz', hue: 48, chroma: 0.16, cut: 'round' },
  { name: 'tourmaline', hue: 186, chroma: 0.12, cut: 'cushion' },
  { name: 'morganite', hue: 28, chroma: 0.11, cut: 'oval' },
];

export const LOOK_COUNT = LOOKS.length;

// ------------------------------------------------------------------ numbers

export function hash(text) {
  let h = 2166136261;
  for (const ch of String(text)) {
    h ^= ch.codePointAt(0);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

export function random(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const clamp = (value, low, high) => Math.min(high, Math.max(low, value));
const fix = value => Math.round(value * 10) / 10;
const lookOf = (number, look) => LOOKS[(Number.isInteger(look) ? Math.abs(look) : number) % LOOKS.length];

/** OKLCH to a hex colour, easing chroma down until it fits sRGB. */
export function colour(lightness, chroma, hue) {
  const l = clamp(lightness, 0, 1);
  const angle = (hue * Math.PI) / 180;
  for (let c = chroma; ; c *= 0.92) {
    const a = c * Math.cos(angle);
    const b = c * Math.sin(angle);
    const lc = (l + 0.3963377774 * a + 0.2158037573 * b) ** 3;
    const mc = (l - 0.1055613458 * a - 0.0638541728 * b) ** 3;
    const sc = (l - 0.0894841775 * a - 1.291485548 * b) ** 3;
    const rgb = [
      4.0767416621 * lc - 3.3077115913 * mc + 0.2309699292 * sc,
      -1.2684380046 * lc + 2.6097574011 * mc - 0.3413193965 * sc,
      -0.0041960863 * lc - 0.7034186147 * mc + 1.707614701 * sc,
    ];
    const fits = rgb.every(channel => channel >= -0.002 && channel <= 1.002);
    if (!fits && c > 0.004) continue;
    return `#${rgb
      .map(channel => {
        const v = clamp(channel, 0, 1);
        const gamma = v <= 0.0031308 ? 12.92 * v : 1.055 * v ** (1 / 2.4) - 0.055;
        return Math.round(gamma * 255)
          .toString(16)
          .padStart(2, '0');
      })
      .join('')}`;
  }
}

// ----------------------------------------------------------------- outlines
// Each outline is a closed ring of points around the origin, at most one unit
// away from it. A `turn` runs clockwise from twelve o'clock, 0 to 1. `axes`
// are the turns where a kite facet reaches the rim.

const at = (turn, radius = 1) => [radius * Math.sin(turn * TAU), -radius * Math.cos(turn * TAU)];
const trace = (point, count = 120) => Array.from({ length: count }, (_, i) => point(i / count));
const corners = count => Array.from({ length: count }, (_, i) => i / count);
const turnOf = ([x, y]) => (Math.atan2(x, -y) / TAU + 1) % 1;

const OUTLINES = {
  round: () => ({ points: trace(t => at(t)), axes: corners(10) }),
  oval: () => ({ points: trace(t => [0.77 * Math.sin(t * TAU), -Math.cos(t * TAU)]), axes: corners(10) }),
  cushion: () => ({
    points: trace(t => {
      const s = Math.sin(t * TAU);
      const c = Math.cos(t * TAU);
      const r = (Math.abs(s) ** 3.2 + Math.abs(c) ** 3.2) ** (-1 / 3.2) / 1.14;
      return [r * s, -r * c];
    }),
    axes: corners(8),
  }),
  pear: () => ({
    // A drop: pointed at the top, round at the bottom.
    points: trace(t => {
      const u = t * TAU;
      return [0.94 * Math.sin(u) * Math.sin(u / 2) ** 1.1, -0.8 * Math.cos(u) - 0.04];
    }),
    axes: corners(8),
  }),
  marquise: () => ({
    points: trace(t => {
      const s = Math.sin(t * TAU);
      return [0.55 * Math.sign(s) * Math.abs(s) ** 1.5, -Math.cos(t * TAU)];
    }),
    axes: corners(8),
  }),
  trillion: () => ({
    points: trace(t => {
      const third = TAU / 3;
      const a = (((t * TAU + third / 2) % third) + third) % third;
      return at(t, (0.5 / Math.cos(a - third / 2)) ** 0.5);
    }, 180),
    axes: corners(6),
  }),
  hexagon: () => ({ points: corners(6).map(t => at(t)), axes: corners(6) }),
  octagon: () => ({ points: corners(8).map(t => at(t + 1 / 16)), axes: corners(8).map(t => t + 1 / 16) }),
  radiant: () => {
    // A rectangle with its corners cut away, taller than it is wide.
    const w = 0.7;
    const h = 0.95;
    const cut = 0.27;
    const points = [
      [-w + cut, -h], [w - cut, -h], [w, -h + cut], [w, h - cut],
      [w - cut, h], [-w + cut, h], [-w, h - cut], [-w, -h + cut],
    ];
    return { points, axes: points.map(turnOf).sort((a, b) => a - b) };
  },
};

/** How far the outline is from the origin in the direction of `turn`. */
function reach(points, turn) {
  const [dx, dy] = at(turn);
  let best = Infinity;
  for (let i = 0; i < points.length; i++) {
    const [px, py] = points[i];
    const [qx, qy] = points[(i + 1) % points.length];
    const ex = qx - px;
    const ey = qy - py;
    const cross = dx * ey - dy * ex;
    if (Math.abs(cross) < 1e-9) continue;
    const along = (px * ey - py * ex) / cross;
    const across = (px * dy - py * dx) / cross;
    if (along > 0 && across >= -1e-6 && across <= 1 + 1e-6 && along < best) best = along;
  }
  return Number.isFinite(best) ? best : 1;
}

/** The outline's own points lying strictly between two turns, in order. */
function rim(points, from, to) {
  const span = (to - from + 1) % 1;
  return points
    .map(point => ({ point, offset: (turnOf(point) - from + 1) % 1 }))
    .filter(({ offset }) => offset > 1e-4 && offset < span - 1e-4)
    .sort((a, b) => a.offset - b.offset)
    .map(({ point }) => point);
}

// --------------------------------------------------------------------- cuts

/**
 * A brilliant cut: a table in the middle, a ring of star facets around it,
 * kites reaching out to the edge, and girdle facets filling the rim.
 * `flip` alternates between neighbours so their shading steps apart.
 */
function cutStone(kind, rand) {
  const { points, axes } = OUTLINES[kind]();
  const count = axes.length;
  const table = 0.47 + rand() * 0.08;
  const star = 0.73 + rand() * 0.06;
  const edge = turn => at(turn, reach(points, turn));
  const scaled = (turn, ratio) => at(turn, reach(points, turn) * ratio);

  const between = axes.map((turn, i) => {
    const next = axes[(i + 1) % count] + (i + 1 === count ? 1 : 0);
    return ((turn + next) / 2) % 1;
  });
  const tablePoints = axes.map(turn => scaled(turn, table));
  const starPoints = between.map(turn => scaled(turn, star));
  const facets = [];

  for (let i = 0; i < count; i++) {
    const next = (i + 1) % count;
    const previous = (i + count - 1) % count;
    const middle = [(tablePoints[i][0] + tablePoints[next][0]) / 2, (tablePoints[i][1] + tablePoints[next][1]) / 2];
    facets.push(
      { ring: 'table', flip: 1, points: [[0, 0], tablePoints[i], middle] },
      { ring: 'table', flip: -1, points: [[0, 0], middle, tablePoints[next]] },
      { ring: 'star', flip: i % 2 ? 1 : -1, points: [tablePoints[i], starPoints[i], tablePoints[next]] },
      { ring: 'kite', flip: 0, points: [tablePoints[i], starPoints[previous], edge(axes[i]), starPoints[i]] },
      {
        ring: 'girdle',
        flip: 1,
        points: [starPoints[i], edge(axes[i]), ...rim(points, axes[i], between[i]), edge(between[i])],
      },
      {
        ring: 'girdle',
        flip: -1,
        points: [starPoints[i], edge(between[i]), ...rim(points, between[i], axes[next]), edge(axes[next])],
      },
    );
  }
  return facets;
}

// How brightly each kind of facet shows: a resting lightness, how far it
// swings toward the light, and how far neighbours step apart so the cut reads.
const SHADE = {
  table: { rest: 0.74, swing: 0.05, step: 0.022 },
  star: { rest: 0.69, swing: 0.11, step: 0.03 },
  kite: { rest: 0.61, swing: 0.21, step: 0 },
  girdle: { rest: 0.55, swing: 0.25, step: 0.06 },
};

// ------------------------------------------------------------------ drawing

const path = points => `M${points.map(([x, y]) => `${fix(x)} ${fix(y)}`).join('L')}Z`;

const SIZES = {
  // box: side of the square drawing; stone: its radius; ring: the gauge
  // radius; ticks: marks around the gauge; line: stroke width of the cut
  mini: { box: 120, stone: 40, ring: 56, ticks: 24, line: 0.6 },
  card: { box: 320, stone: 106, ring: 142, ticks: 60, line: 0.8 },
  hero: { box: 560, stone: 184, ring: 250, ticks: 100, line: 1 },
};

/** The swatch colours that explain a stone: funded, the visitor's own, and still open. */
export function stoneTint({ seed = '', look } = {}) {
  const { hue, chroma } = lookOf(hash(seed), look);
  return { lit: colour(0.66, chroma, hue), own: colour(0.9, chroma * 0.42, hue), ghost: colour(0.66, chroma * 0.55, hue) };
}

/**
 * @param {object} options
 * @param {string} options.seed     what the stone grows from (the pool address)
 * @param {number} [options.look]   index into the looks; taken from the seed if absent
 * @param {number} options.funded   share of the pool that is funded, 0 to 1
 * @param {number} [options.mine]   share of the pool the visitor holds, 0 to 1
 * @param {string} [options.state]  draft, funding, ready, auction, sold or cancelled
 * @param {string} [options.size]   mini, card or hero
 * @param {boolean} [options.sweep] light the facets one after another on arrival
 * @param {number} [options.from]   with sweep: the funded share already showing, so only the new facets arrive
 * @returns {string} SVG markup. It is decorative: say what it shows in text beside it.
 */
export function stone({ seed = '', look, funded = 0, mine = 0, state = 'funding', size = 'card', sweep = false, from = 0 }) {
  const number = hash(seed);
  const rand = random(number);
  const { hue, chroma, cut } = lookOf(number, look);
  const { box, stone: radius, ring, ticks, line } = SIZES[size] || SIZES.card;
  const centre = box / 2;
  const dark = state === 'cancelled' || state === 'draft';
  const share = dark ? 0 : clamp(Number(funded) || 0, 0, 1);
  const own = dark ? 0 : clamp(Number(mine) || 0, 0, share);

  // Shape the facets, lean the stone a little, then centre it in the drawing.
  const lean = (rand() - 0.5) * (cut === 'round' ? 0.7 : 0.42);
  const cos = Math.cos(lean);
  const sin = Math.sin(lean);
  const facets = cutStone(cut, rand).map(facet => ({
    ...facet,
    points: facet.points.map(([x, y]) => [x * cos - y * sin, x * sin + y * cos]),
  }));
  const all = facets.flatMap(facet => facet.points);
  const xs = all.map(([x]) => x);
  const ys = all.map(([, y]) => y);
  const midX = (Math.min(...xs) + Math.max(...xs)) / 2;
  const midY = (Math.min(...ys) + Math.max(...ys)) / 2;
  const scale = radius / Math.max(...all.map(([x, y]) => Math.hypot(x - midX, y - midY)));

  for (const facet of facets) {
    const raw = facet.points;
    const cx = raw.reduce((sum, [x]) => sum + x, 0) / raw.length;
    const cy = raw.reduce((sum, [, y]) => sum + y, 0) / raw.length;
    const length = Math.hypot(cx, cy) || 1;
    // Facets lean away from the middle, so the side facing the light is brighter.
    const facing = (cx / length) * LIGHT[0] + (cy / length) * LIGHT[1];
    const { rest, swing, step } = SHADE[facet.ring];
    facet.lightness = rest + facing * swing + facet.flip * step + (rand() - 0.5) * 0.05;
    facet.points = raw.map(([x, y]) => [centre + (x - midX) * scale, centre + (y - midY) * scale]);
    facet.turn = turnOf([cx - midX, cy - midY]);
  }

  // Light the facets clockwise. Any funding lights at least one facet, and a
  // pool that is not yet full always keeps at least one dark.
  const order = [...facets].sort((a, b) => a.turn - b.turn);
  const total = order.length;
  const litCount = share <= 0 ? 0 : share >= 1 ? total : clamp(Math.round(share * total), 1, total - 1);
  const ownCount = own <= 0 ? 0 : clamp(Math.round(own * total), 1, litCount);
  const before = clamp(Number(from) || 0, 0, 1);
  const shownCount = !sweep || before <= 0 ? 0 : before >= 1 ? total : clamp(Math.round(before * total), 1, total - 1);
  order.forEach((facet, index) => {
    facet.index = index;
    facet.lit = index < litCount;
    facet.own = index < ownCount;
  });

  const settled = state === 'sold';
  const fill = facet => {
    // The visitor's own facets are pearl: pale whatever side of the stone they fall on.
    const l = facet.own ? 0.87 + (facet.lightness - 0.6) * 0.3 : facet.lightness;
    const fade = clamp(1.18 - Math.abs(l - 0.6) * 1.35, 0.35, 1) * (facet.own ? 0.42 : 1) * (settled ? 0.72 : 1);
    return colour(clamp(l, 0.3, 0.97), chroma * fade, hue + (0.62 - l) * 26);
  };

  const ghost = colour(0.66, chroma * 0.55, hue);
  const edge = colour(0.97, 0.02, hue);
  const bright = colour(0.86, chroma * 0.7, hue);
  const glow = colour(0.62, chroma, hue);
  const id = `stone-${number.toString(36)}-${size}-${share ? 'lit' : 'dark'}`;
  const lit = order.filter(facet => facet.lit);
  // While the facets arrive one by one, the whole cut shows through as a plan.
  const unlit = sweep ? order : order.filter(facet => !facet.lit);
  const parts = [
    `<defs><radialGradient id="${id}"><stop offset="0" stop-color="${glow}" stop-opacity="${share ? 0.4 : 0.13}"/>` +
      `<stop offset="1" stop-color="${glow}" stop-opacity="0"/></radialGradient></defs>`,
    `<circle cx="${centre}" cy="${centre}" r="${fix(radius * 1.6)}" fill="url(#${id})"/>`,
  ];

  if (ring) {
    const short = ring - box * 0.016;
    const long = ring - box * 0.03;
    const marks = (from, to) => {
      let d = '';
      for (let i = from; i < to; i++) {
        const [x1, y1] = at(i / ticks, i % (ticks / 4) === 0 ? long : short);
        const [x2, y2] = at(i / ticks, ring);
        d += `M${fix(centre + x1)} ${fix(centre + y1)}L${fix(centre + x2)} ${fix(centre + y2)}`;
      }
      return d;
    };
    const reached = share >= 1 ? ticks : Math.min(ticks - 1, Math.round(share * ticks));
    const held = Math.min(reached, own > 0 ? Math.max(1, Math.round(own * ticks)) : 0);
    parts.push(`<g fill="none" stroke-linecap="round" stroke-width="${line + 0.2}">`);
    if (settled) {
      // A settled stone sits in its setting.
      parts.push(
        `<circle cx="${centre}" cy="${centre}" r="${fix(ring - box * 0.012)}" stroke="${edge}" stroke-opacity=".5" stroke-width="${fix(box * 0.011)}"/>`,
        `<circle cx="${centre}" cy="${centre}" r="${fix(ring - box * 0.036)}" stroke="${edge}" stroke-opacity=".16"/>`,
      );
    } else {
      if (reached < ticks) parts.push(`<path d="${marks(reached, ticks)}" stroke="${edge}" stroke-opacity="${dark ? 0.16 : 0.24}"/>`);
      if (reached > held) parts.push(`<path class="stone-reached" d="${marks(held, reached)}" stroke="${bright}"/>`);
      // The visitor's own slice leads the gauge, in the same pale tone as their facets.
      if (held > 0) parts.push(`<path class="stone-reached" d="${marks(0, held)}" stroke="${edge}" stroke-width="${line + 0.9}"/>`);
      if (state === 'auction') {
        parts.push(`<circle class="stone-pulse" cx="${centre}" cy="${centre}" r="${fix(ring + box * 0.014)}" stroke="${bright}" stroke-opacity=".6"/>`);
      }
    }
    parts.push(`</g>`);
  }

  if (unlit.length) {
    parts.push(
      `<path d="${unlit.map(facet => path(facet.points)).join('')}" fill="${colour(0.3, chroma * 0.5, hue)}" fill-opacity="${dark ? 0.2 : 0.3}" ` +
        `stroke="${ghost}" stroke-opacity="${dark ? 0.45 : 0.6}" stroke-width="${line}" stroke-linejoin="round"/>`,
    );
  }
  if (lit.length) {
    parts.push(`<g class="stone-lit" stroke="${edge}" stroke-opacity=".38" stroke-width="${fix(line * 0.8)}" stroke-linejoin="round">`);
    for (const facet of lit) {
      const fresh = sweep && facet.index >= shownCount;
      parts.push(`<path d="${path(facet.points)}" fill="${fill(facet)}"${fresh ? ` class="fresh" style="--i:${facet.index - shownCount}"` : ''}/>`);
    }
    parts.push(`</g>`);
  }

  return `<svg class="stone${sweep ? ' stone-sweep' : ''}" data-state="${state}" viewBox="0 0 ${box} ${box}" aria-hidden="true" focusable="false">${parts.join('')}</svg>`;
}
