// Shared primitives for the Gumdrop design system. Everything paints from
// the --w-* (world) and --ink CSS variables that Shell writes, so no
// component needs theme props.

import { useEffect, useRef, useState } from 'react';

/* ── shell ─────────────────────────────────────────────── */

export function Shell({ world, ink, children }) {
  return (
    <div className="stage">
      <div
        className="phone"
        style={{
          '--w-bg': world.bg,
          '--w-deep': world.deep,
          '--w-soft': world.soft,
          '--w-edge': world.edge,
          '--ink': ink.ink,
          '--ink-edge': ink.edge,
        }}
      >
        <span className="blob" style={{ width: 240, height: 220, top: -90, right: -80 }} />
        <span className="blob" style={{ width: 200, height: 190, bottom: 120, left: -110, animationDelay: '-5s', opacity: .3 }} />
        <span className="blob" style={{ width: 130, height: 120, top: '38%', right: -60, animationDelay: '-9s', opacity: .25 }} />
        <div className="sprinkles" />
        {children}
      </div>
    </div>
  );
}

/* ── tab bar ───────────────────────────────────────────── */

const TABS = [
  { id: 'home',     ico: '🍑', label: 'Home' },
  { id: 'calendar', ico: '🍀', label: 'Plans' },
  { id: 'ideas',    ico: '🍋', label: 'Ideas' },
  { id: 'streaks',  ico: '🍓', label: 'Streak' },
  { id: 'you',      ico: '🍇', label: 'You' },
];

export function TabBar({ screen, go }) {
  return (
    <nav className="dock">
      {TABS.map(t => (
        <button key={t.id} className={screen === t.id ? 'on' : ''} onClick={() => go(t.id, {}, { replace: true })}>
          <span className="ico">{t.ico}</span>
          {t.label}
        </button>
      ))}
    </nav>
  );
}

/* ── header with back ──────────────────────────────────── */

export function Header({ title, kicker, onBack, right }) {
  return (
    <div className="spread" style={{ marginBottom: 18 }}>
      <div className="row" style={{ gap: 12, minWidth: 0 }}>
        {onBack && <button className="iconbtn" onClick={onBack} aria-label="Back">‹</button>}
        <div className="col" style={{ minWidth: 0 }}>
          {kicker && <span className="kicker">{kicker}</span>}
          <h1 className="h1" style={{ fontSize: 24, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{title}</h1>
        </div>
      </div>
      {right}
    </div>
  );
}

/* ── sticker tiles ─────────────────────────────────────── */

export function Tile({ children, size = 52, pop = false, radius }) {
  return (
    <div
      className={`tile${pop ? ' pop' : ''}`}
      style={{ width: size, height: size, fontSize: size * 0.5, borderRadius: radius }}
    >
      {children}
    </div>
  );
}

/* ── buddy: the resident blob mascot ───────────────────── */

export function Buddy({ size = 110, mood = '' }) {
  return (
    <div className="buddy" style={{ width: size, height: size * 0.92 }}>
      <div className="face">
        <span className="eye l" />
        <span className="eye r" />
        <span className="smile" />
        <span className="blush l" />
        <span className="blush r" />
      </div>
      {mood && (
        <span style={{ position: 'absolute', top: -8, right: -10, fontSize: size * 0.3, animation: 'wiggle 1.6s ease-in-out infinite' }}>
          {mood}
        </span>
      )}
    </div>
  );
}

/* ── progress ring ─────────────────────────────────────── */

export function Ring({ pct = 0, size = 120, stroke = 11, children }) {
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  return (
    <div style={{ position: 'relative', width: size, height: size }}>
      <svg width={size} height={size} style={{ transform: 'rotate(-90deg)' }}>
        <circle cx={size / 2} cy={size / 2} r={r} fill="none"
          style={{ stroke: 'color-mix(in srgb, var(--w-soft) 60%, #fff)' }} strokeWidth={stroke} />
        <circle
          cx={size / 2} cy={size / 2} r={r} fill="none"
          stroke="var(--ink)" strokeWidth={stroke} strokeLinecap="round"
          strokeDasharray={c}
          strokeDashoffset={c * (1 - Math.min(1, Math.max(0, pct)))}
          style={{ transition: 'stroke-dashoffset .8s cubic-bezier(.22,1,.36,1)' }}
        />
      </svg>
      <div style={{ position: 'absolute', inset: 0, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center' }}>
        {children}
      </div>
    </div>
  );
}

/* ── checklist row ─────────────────────────────────────── */

export function CheckRow({ label, done, onToggle }) {
  return (
    <div className={`checkrow${done ? ' done' : ''}`} onClick={onToggle}>
      <span className="box">✓</span>
      <span className="lbl">{label}</span>
    </div>
  );
}

/* ── candy-burst confetti ──────────────────────────────── */

const BURST_GLYPHS = ['💖', '✨', '🍬', '⭐', '💞', '🍭', '🩷', '💫'];

export function Burst({ seed }) {
  if (!seed) return null;
  return (
    <div className="burst" key={seed}>
      {BURST_GLYPHS.map((g, i) => {
        const ang = (i / BURST_GLYPHS.length) * Math.PI * 2 + (seed % 7) * 0.3;
        const dist = 56 + ((seed + i * 37) % 36);
        return (
          <i
            key={i}
            style={{
              '--dx': `${Math.cos(ang) * dist}px`,
              '--dy': `${Math.sin(ang) * dist - 22}px`,
              '--s': `${0.8 + ((seed + i) % 5) / 6}`,
              '--rot': `${((seed + i * 53) % 60) - 30}deg`,
              animationDelay: `${i * 0.02}s`,
            }}
          >
            {g}
          </i>
        );
      })}
    </div>
  );
}

// Hook: call fire() to replay the burst on a wrapping position:relative node.
export function useBurst() {
  const [seed, setSeed] = useState(0);
  const fire = () => setSeed(Date.now());
  useEffect(() => {
    if (!seed) return;
    const t = setTimeout(() => setSeed(0), 1000);
    return () => clearTimeout(t);
  }, [seed]);
  return [seed, fire];
}

/* ── bottom sheet ──────────────────────────────────────── */

export function Sheet({ open, onClose, children }) {
  if (!open) return null;
  return (
    <div className="sheetWrap">
      <div className="scrim" onClick={onClose} />
      <div className="sheet">
        <div className="grab" />
        {children}
      </div>
    </div>
  );
}

/* ── segmented ─────────────────────────────────────────── */

export function Seg({ options, value, onChange }) {
  return (
    <div className="seg">
      {options.map(o => (
        <button key={o.value} className={value === o.value ? 'on' : ''} onClick={() => onChange(o.value)}>
          {o.label}
        </button>
      ))}
    </div>
  );
}

/* ── misc ──────────────────────────────────────────────── */

export function fmtNice(d) {
  const days = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  return `${days[d.getDay()]} · ${months[d.getMonth()]} ${d.getDate()}`;
}
