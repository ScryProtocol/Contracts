// Shared primitives for the Gumdrop design system. Everything paints from
// the --w-* (world) and --ink CSS variables that Shell writes, so no
// component needs theme props.

import { useEffect, useId, useRef, useState } from 'react';
import { Icon } from './icons.jsx';

/* ── shell ─────────────────────────────────────────────── */

export function Shell({ world, ink, app, children }) {
  /* the room the phone sits in follows the candy set too */
  useEffect(() => {
    if (app?.bg) document.body.style.background = app.bg;
  }, [app?.bg]);
  return (
    <div
      className="stage"
      style={app ? { background: app.stage } : undefined}
    >
      <div
        className="phone"
        style={{
          '--app': app.bg,
          '--line': app.line,
          '--w-bg': app.bg,
          '--w-deep': world.deep,
          '--w-soft': world.soft,
          '--w-edge': world.edge,
          '--ink': ink.ink,
          '--ink-edge': ink.edge,
        }}
      >
        <span className="blob" style={{ width: 240, height: 220, top: -90, right: -80 }} />
        <span className="blob" style={{ width: 200, height: 190, bottom: 120, left: -110, animationDelay: '-5s', opacity: .1 }} />
        <span className="blob" style={{ width: 130, height: 120, top: '38%', right: -60, animationDelay: '-9s', opacity: .08 }} />
        <div className="sprinkles" />
        <div className="grain" />
        {children}
      </div>
    </div>
  );
}

/* ── tab bar ───────────────────────────────────────────── */

const TABS = [
  { id: 'home',     ico: 'home',     label: 'Home' },
  { id: 'calendar', ico: 'calendar', label: 'Calendar' },
  { id: 'ideas',    ico: 'bulb',     label: 'Ideas' },
  { id: 'streaks',  ico: 'flame',    label: 'Streak' },
  { id: 'you',      ico: 'heart',    label: 'Profile' },
];

export function TabBar({ screen, go }) {
  const idx = Math.max(0, TABS.findIndex(t => t.id === screen));
  return (
    <>
      <div className="dockfade" aria-hidden />
      <nav className="dock" style={{ '--di': idx }}>
        <span className="dock-thumb" aria-hidden />
        {TABS.map(t => (
          <button key={t.id} className={screen === t.id ? 'on' : ''}
            aria-label={t.label} aria-current={screen === t.id ? 'page' : undefined}
            onClick={() => go(t.id, {}, { replace: true })}>
            <Icon name={t.ico} size={21} className="ico" />
            {t.label}
          </button>
        ))}
      </nav>
    </>
  );
}

/* ── header with back ──────────────────────────────────── */

export function Header({ title, kicker, onBack, right }) {
  return (
    <div className="spread" style={{ marginBottom: 18 }}>
      <div className="row" style={{ gap: 12, minWidth: 0 }}>
        {onBack && <button className="iconbtn" onClick={onBack} aria-label="Back"><Icon name="chevronL" size={18} stroke={2.4} /></button>}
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

export function Tile({ children, size = 52, pop = false, radius, tilt = 0 }) {
  return (
    <div
      className={`tile${pop ? ' pop' : ''}`}
      style={{ width: size, height: size, fontSize: size * 0.5, borderRadius: radius, rotate: tilt ? `${tilt}deg` : undefined }}
    >
      {children}
    </div>
  );
}

/* tiny hearts drifting up a hero slab */
export function Floaties({ glyphs = ['🤍', '✨', '🩷'] }) {
  return (
    <span className="floaties" aria-hidden>
      {glyphs.map((g, i) => (
        <i key={i} style={{
          left: `${14 + i * 31}%`,
          animationDuration: `${5.2 + i * 1.3}s`,
          animationDelay: `${i * 1.7}s`,
          fontSize: 11 + (i % 2) * 4,
        }}>{g}</i>
      ))}
    </span>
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
  const gid = useId();
  /* the empty track is a ring of candy beads, so 0% still looks dressed */
  const beads = Math.max(18, Math.round(c / 14));
  const beadGap = (c / beads - 0.1).toFixed(2);
  return (
    <div style={{ position: 'relative', width: size, height: size }}>
      <svg width={size} height={size} style={{ transform: 'rotate(-90deg)' }}>
        <defs>
          <linearGradient id={gid} x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stopColor="var(--w-deep)" />
            <stop offset="100%" stopColor="var(--ink)" />
          </linearGradient>
        </defs>
        <circle cx={size / 2} cy={size / 2} r={r} fill="none"
          style={{ stroke: 'color-mix(in srgb, var(--text) 16%, var(--line))' }}
          strokeWidth={stroke * 0.42} strokeLinecap="round"
          strokeDasharray={`0.1 ${beadGap}`} />
        <circle
          cx={size / 2} cy={size / 2} r={r} fill="none"
          stroke={`url(#${gid})`} strokeWidth={stroke} strokeLinecap="round"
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
      <span className="box"><Icon name="check" size={14} stroke={3} /></span>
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
  const idx = Math.max(0, options.findIndex(o => o.value === value));
  return (
    <div className="seg" style={{ '--n': options.length, '--i': idx }}>
      <span className="seg-thumb" aria-hidden />
      {options.map(o => (
        <button key={o.value} className={value === o.value ? 'on' : ''} onClick={() => onChange(o.value)}>
          {o.label}
        </button>
      ))}
    </div>
  );
}

/* ── toast: a quick candy pebble with optional undo ─────── */

export function Toast({ item, onClose }) {
  useEffect(() => {
    if (!item) return;
    const t = setTimeout(onClose, 3600);
    return () => clearTimeout(t);
  }, [item, onClose]);
  if (!item) return null;
  return (
    <div className="toast" key={item.id} role="status">
      <span className="msg">{item.msg}</span>
      {item.undo && (
        <button onClick={() => { item.undo(); onClose(); }}>
          <Icon name="undo" size={13} stroke={2.6} /> Undo
        </button>
      )}
    </div>
  );
}

/* ── misc ──────────────────────────────────────────────── */

export function fmtNice(d) {
  const days = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  return `${days[d.getDay()]} · ${months[d.getMonth()]} ${d.getDate()}`;
}
