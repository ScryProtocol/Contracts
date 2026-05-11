// Shared Aurora-Glass design primitives. All cards in the app extend `glass`,
// and every screen layers atop the AuroraBackdrop blobs rendered globally
// inside PhoneFrame. See STYLE_HomeAurora.md for the full spec.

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

export function AuroraBackdrop({ theme }) {
  const dark = /^#0/.test((theme.cream || '').toLowerCase());
  const c1 = theme.coral;
  const c2 = theme.butter;
  const c3 = theme.lavender || theme.rose;
  const c4 = theme.mint || theme.sage;
  const opacity = dark ? 0.42 : 1;

  return (
    <div
      aria-hidden="true"
      style={{
        position: 'absolute',
        inset: 0,
        overflow: 'hidden',
        pointerEvents: 'none',
        zIndex: 0,
        opacity,
      }}
    >
      <div
        className="bf-aurora-blob"
        style={{
          position: 'absolute', top: -80, left: -60, width: 360, height: 360,
          borderRadius: '50%', background: c1, filter: 'blur(80px)', opacity: 0.25,
        }}
      />
      <div
        className="bf-aurora-blob bf-aurora-blob-2"
        style={{
          position: 'absolute', top: 200, right: -90, width: 320, height: 320,
          borderRadius: '50%', background: c2, filter: 'blur(80px)', opacity: 0.25,
        }}
      />
      <div
        className="bf-aurora-blob bf-aurora-blob-3"
        style={{
          position: 'absolute', top: 540, left: -40, width: 300, height: 300,
          borderRadius: '50%', background: c3, filter: 'blur(70px)', opacity: 0.25,
        }}
      />
      <div
        className="bf-aurora-blob bf-aurora-blob-4"
        style={{
          position: 'absolute', top: 900, right: -50, width: 320, height: 320,
          borderRadius: '50%', background: c4, filter: 'blur(80px)', opacity: 0.25,
        }}
      />
    </div>
  );
}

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
