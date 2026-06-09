// Shared candy "clay" design primitives. Every card in the app extends `glass`
// (kept that name for back-compat) — but it's no longer frosted glass. It's a
// puffy, opaque clay card: white face, soft white rim, a colour-tinted drop
// shadow that makes it glow, and a colour-tinted inner bottom shadow that gives
// it a squishy, moulded "ledge". See docs/index.html for the reference look.

// Build the clay drop shadow from a theme's "r,g,b" tint string.
export function clayShadow(rgb = '238,61,127') {
  return (
    `0 14px 30px -14px rgba(${rgb},.30), ` +
    `0 3px 0 rgba(${rgb},.07), ` +
    `inset 0 3px 0 rgba(255,255,255,.95), ` +
    `inset 0 -10px 18px -12px rgba(${rgb},.16)`
  );
}

export const glass = {
  background: '#ffffff',
  border: '2px solid #ffffff',
  borderRadius: 24,
  boxShadow: clayShadow('238,61,127'),
};

export const glassDark = {
  background: '#221C2B',
  border: '1.5px solid rgba(255,255,255,0.08)',
  borderRadius: 24,
  boxShadow:
    '0 16px 36px -16px rgba(0,0,0,0.6), ' +
    'inset 0 2px 0 rgba(255,255,255,0.06), ' +
    'inset 0 -10px 18px -12px rgba(0,0,0,0.4)',
};

export function getGlass(theme) {
  const dark = /^#0|^#1/.test((theme.cream || '').toLowerCase());
  if (dark) return glassDark;
  return {
    background: '#ffffff',
    border: '2px solid #ffffff',
    borderRadius: 24,
    boxShadow: clayShadow(theme.shadow || '238,61,127'),
  };
}

export const pillGlass = (theme) => ({
  ...getGlass(theme),
  borderRadius: 999,
  padding: '10px 14px',
});

// Small uppercase label above a title.
export const kicker = (theme, color) => ({
  fontFamily: "'Quicksand', system-ui, sans-serif",
  fontSize: 11,
  fontWeight: 700,
  textTransform: 'uppercase',
  letterSpacing: 1.4,
  color: color || theme.plumLight,
});

// Chunky display title — Fredoka, the candy headline font.
export const serifTitle = (theme, size = 22) => ({
  fontFamily: "'Fredoka', system-ui, sans-serif",
  fontWeight: 700,
  fontSize: size,
  color: theme.plum,
  lineHeight: 1.04,
  letterSpacing: 0,
  margin: 0,
});

// Handwritten accent — Shantell Sans, used for little notes, greetings and the
// italicised "highlight" word inside titles.
export const scribble = (theme, size = 18, color) => ({
  fontFamily: "'Shantell Sans', cursive",
  fontStyle: 'italic',
  fontWeight: 600,
  fontSize: size,
  color: color || theme.primaryDeep || theme.coralDeep,
  letterSpacing: 0,
});

// Tile gradients used by list rows / icon chips.
export function tileGradient(theme, kind) {
  switch (kind) {
    case 'done':     return `linear-gradient(160deg, ${theme.sage}, ${theme.mint})`;
    case 'big':      return `linear-gradient(135deg, ${theme.warm}, ${theme.primary || theme.coral})`;
    case 'biweekly': return `linear-gradient(135deg, ${theme.lavender}, ${theme.grape})`;
    case 'small':    return `linear-gradient(135deg, ${theme.butterSoft}, ${theme.butter})`;
    case 'planned':  return `linear-gradient(135deg, ${theme.skySoft}, ${theme.sky})`;
    case 'special':  return `linear-gradient(135deg, ${theme.butter}, ${theme.primary || theme.coral})`;
    case 'memory':   return `linear-gradient(135deg, ${theme.skySoft}, ${theme.lavender})`;
    default:         return `linear-gradient(135deg, ${theme.peach}, ${theme.butterSoft})`;
  }
}
