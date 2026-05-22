// Shared Aurora-Glass design primitives. All cards in the app extend `glass`.
// See STYLE_HomeAurora.md for the full spec.

export const glass = {
  background: 'rgba(255,255,255,0.55)',
  backdropFilter: 'blur(18px) saturate(140%)',
  WebkitBackdropFilter: 'blur(18px) saturate(140%)',
  border: '1px solid rgba(255,255,255,0.6)',
  borderRadius: 24,
  boxShadow:
    '0 8px 32px -10px rgba(60,30,80,0.18), inset 0 1px 0 rgba(255,255,255,0.7)',
};

export const glassDark = {
  // Slight cool tint + higher alpha so cards lift off the near-black bg instead
  // of disappearing into it. The brighter inner highlight + visible top border
  // gives the frosted-glass look something to read against.
  background: 'rgba(38,44,68,0.58)',
  backdropFilter: 'blur(22px) saturate(150%)',
  WebkitBackdropFilter: 'blur(22px) saturate(150%)',
  border: '1px solid rgba(255,255,255,0.10)',
  borderRadius: 24,
  boxShadow:
    '0 12px 40px -12px rgba(0,0,0,0.55), inset 0 1px 0 rgba(255,255,255,0.10)',
};

export function getGlass(theme) {
  const dark = /^#0/.test((theme.cream || '').toLowerCase());
  return dark ? glassDark : glass;
}

export const pillGlass = (theme) => ({
  ...getGlass(theme),
  borderRadius: 999,
  padding: '10px 14px',
});

export const kicker = (theme, color) => ({
  fontFamily: 'Nunito',
  fontSize: 11,
  fontWeight: 800,
  textTransform: 'uppercase',
  letterSpacing: 1.6,
  color: color || theme.plumLight,
});

export const serifTitle = (theme, size = 22) => ({
  fontFamily: '"DM Serif Display", serif',
  fontSize: size,
  color: theme.plum,
  lineHeight: 1.05,
  margin: 0,
});

// Tile gradients used by list rows / icons.
export function tileGradient(theme, kind) {
  switch (kind) {
    case 'done':     return `linear-gradient(135deg, ${theme.sage}, ${theme.mint})`;
    case 'big':      return `linear-gradient(135deg, ${theme.coral}, ${theme.coralDeep})`;
    case 'biweekly': return `linear-gradient(135deg, ${theme.rose}, ${theme.coral})`;
    case 'small':    return `linear-gradient(135deg, ${theme.butter}, ${theme.peach})`;
    case 'planned':  return `linear-gradient(135deg, ${theme.coralDeep}, ${theme.rose})`;
    case 'special':  return `linear-gradient(135deg, ${theme.butter}, ${theme.rose})`;
    case 'memory':   return `linear-gradient(135deg, ${theme.peach}, ${theme.rose})`;
    default:         return `linear-gradient(135deg, ${theme.peach}, ${theme.butter})`;
  }
}
