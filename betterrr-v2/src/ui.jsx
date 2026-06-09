// Shared primitives for the Glowberry design system. Everything paints from
// the --acc-* CSS variables, so no component needs theme props.

import { useEffect, useRef, useState } from 'react';

/* ── shell ─────────────────────────────────────────────── */

export function Shell({ accent, children }) {
  return (
    <div className="stage">
      <div
        className="phone"
        style={{
          '--acc-a': accent.a,
          '--acc-b': accent.b,
          '--acc-glow': accent.glow,
        }}
      >
        <span className="orb" style={{ width: 220, height: 220, top: -70, right: -60, background: `rgba(${accent.glow}, .22)` }} />
        <span className="orb" style={{ width: 190, height: 190, bottom: 60, left: -80, background: 'rgba(183,156,255,.16)', animationDelay: '-6s' }} />
        <span className="orb" style={{ width: 150, height: 150, top: '42%', right: -50, background: 'rgba(111,200,255,.13)', animationDelay: '-11s' }} />
        <div className="grain" />
        {children}
      </div>
    </div>
  );
}

/* ── tab bar ───────────────────────────────────────────── */

const TABS = [
  { id: 'home',     ico: '🏠', label: 'Home' },
  { id: 'calendar', ico: '🗓️', label: 'Plans' },
  { id: 'ideas',    ico: '💡', label: 'Ideas' },
  { id: 'streaks',  ico: '🔥', label: 'Streak' },
  { id: 'you',      ico: '💜', label: 'You' },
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
          {kicker && <span className="kicker accent">{kicker}</span>}
          <h1 className="h1" style={{ fontSize: 23, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{title}</h1>
        </div>
      </div>
      {right}
    </div>
  );
}

/* ── tiles & chips ─────────────────────────────────────── */

export function Tile({ children, size = 52, jelly = false, radius }) {
  return (
    <div
      className={`tile${jelly ? ' jelly' : ''}`}
      style={{ width: size, height: size, fontSize: size * 0.5, borderRadius: radius }}
    >
      {children}
    </div>
  );
}

/* ── progress ring ─────────────────────────────────────── */

export function Ring({ pct = 0, size = 120, stroke = 10, children }) {
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  const id = useRef(`rg${Math.floor(Math.random() * 1e6)}`).current;
  return (
    <div style={{ position: 'relative', width: size, height: size }}>
      <svg width={size} height={size} style={{ transform: 'rotate(-90deg)' }}>
        <defs>
          <linearGradient id={id} x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stopColor="var(--acc-a)" />
            <stop offset="100%" stopColor="var(--acc-b)" />
          </linearGradient>
        </defs>
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" style={{ stroke: 'var(--track)' }} strokeWidth={stroke} />
        <circle
          cx={size / 2} cy={size / 2} r={r} fill="none"
          stroke={`url(#${id})`} strokeWidth={stroke} strokeLinecap="round"
          strokeDasharray={c}
          strokeDashoffset={c * (1 - Math.min(1, Math.max(0, pct)))}
          style={{ transition: 'stroke-dashoffset .8s cubic-bezier(.22,1,.36,1)', filter: 'drop-shadow(0 0 8px rgba(var(--acc-glow),.6))' }}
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

/* ── heart-burst confetti ──────────────────────────────── */

const BURST_GLYPHS = ['💖', '✨', '💗', '⭐', '💞', '✨', '🩷', '💫'];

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

export function Spark({ children }) {
  return <span className="kicker accent">{children}</span>;
}

export function fmtNice(d) {
  const days = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  return `${days[d.getDay()]} · ${months[d.getMonth()]} ${d.getDate()}`;
}
