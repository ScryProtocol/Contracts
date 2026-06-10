// Shared Mochi primitives. Screens compose these; styles live in styles.css.
import React, { createContext, useContext, useEffect, useRef, useState } from 'react';

export const AppCtx = createContext(null);
export const useApp = () => useContext(AppCtx);

/* ── Shell: sky + frame + dock ─────────────────────────────── */
const TABS = [
  { id: 'home',     ico: '🍡', label: 'home' },
  { id: 'calendar', ico: '🗓️', label: 'month' },
  { id: 'ideas',    ico: '💡', label: 'ideas' },
  { id: 'memories', ico: '📸', label: 'mems' },
  { id: 'you',      ico: '🫶', label: 'you' },
];

export function Shell({ tab, onTab, dock = true, children }) {
  return (
    <div className="frame-wrap">
      <div className="frame">
        <div className="sky"><i /><i /><i /><i /></div>
        {children}
        {dock && (
          <nav className="dock">
            {TABS.map(t => (
              <button key={t.id} className={tab === t.id ? 'on' : ''} onClick={() => onTab(t.id)}>
                <span className="ico">{t.ico}</span>
                {t.label}
              </button>
            ))}
          </nav>
        )}
      </div>
    </div>
  );
}

/* ── Screen header with optional back puff ─────────────────── */
export function Header({ title, onBack, right }) {
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginBottom: 18 }}>
      {onBack && <button className="backPuff" onClick={onBack}>←</button>}
      <h1 className="screenTitle" style={{ flex: 1 }}>{title}</h1>
      {right}
    </div>
  );
}

/* ── Sheet ──────────────────────────────────────────────────── */
export function Sheet({ open, onClose, children }) {
  if (!open) return null;
  return (
    <>
      <div className="scrim" onClick={onClose} />
      <div className="sheet">
        <div className="grab" />
        {children}
      </div>
    </>
  );
}

/* ── Progress ring ──────────────────────────────────────────── */
export function Ring({ size = 96, stroke = 11, pct = 0, children }) {
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  return (
    <div style={{ position: 'relative', width: size, height: size, flex: 'none' }}>
      <svg className="ring" width={size} height={size}>
        <defs>
          <linearGradient id="ringGrad" x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stopColor="var(--acc-a)" />
            <stop offset="100%" stopColor="var(--acc-b)" />
          </linearGradient>
        </defs>
        <circle className="track" cx={size / 2} cy={size / 2} r={r} fill="none" strokeWidth={stroke} />
        <circle
          className="arc" cx={size / 2} cy={size / 2} r={r} fill="none" strokeWidth={stroke}
          strokeDasharray={c} strokeDashoffset={c * (1 - Math.min(1, Math.max(0, pct)))}
        />
      </svg>
      <div style={{ position: 'absolute', inset: 0, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center' }}>
        {children}
      </div>
    </div>
  );
}

/* ── Segmented picker ───────────────────────────────────────── */
export function Seg({ options, value, onChange }) {
  return (
    <div className="seg">
      {options.map(o => (
        <button key={o.id} className={value === o.id ? 'on' : ''} onClick={() => onChange(o.id)}>
          {o.emoji ? `${o.emoji} ` : ''}{o.label}
        </button>
      ))}
    </div>
  );
}

/* ── Checklist row ──────────────────────────────────────────── */
export function CheckRow({ done, label, onToggle }) {
  return (
    <div className={`check ${done ? 'done' : ''}`} onClick={onToggle}>
      <div className="box">{done ? '✓' : ''}</div>
      <div className="lbl">{label}</div>
    </div>
  );
}

/* ── Emoji burst celebration ────────────────────────────────── */
export function useBurst() {
  const [bursts, setBursts] = useState([]);
  const idRef = useRef(0);
  const fire = (emojis = ['💖', '✨', '🎉', '🍡', '💛']) => {
    const id = idRef.current++;
    const parts = Array.from({ length: 14 }, (_, i) => ({
      key: `${id}_${i}`,
      emo: emojis[i % emojis.length],
      x: 18 + ((i * 37) % 64),
      y: 28 + ((i * 23) % 38),
      dx: `${(((i * 53) % 160) - 80)}px`,
      dy: `${-40 - ((i * 31) % 110)}px`,
      rot: `${(((i * 71) % 140) - 70)}deg`,
    }));
    setBursts(b => [...b, { id, parts }]);
    setTimeout(() => setBursts(b => b.filter(x => x.id !== id)), 1000);
  };
  const node = bursts.length > 0 && (
    <div className="burstWrap">
      {bursts.flatMap(b => b.parts.map(p => (
        <b key={p.key} style={{ left: `${p.x}%`, top: `${p.y}%`, '--dx': p.dx, '--dy': p.dy, '--rot': p.rot }}>{p.emo}</b>
      )))}
    </div>
  );
  return [node, fire];
}

/* ── Momo, the mochi mascot ─────────────────────────────────── */
export function Momo({ size = 92, mood = 'happy', className = '' }) {
  const excited = mood === 'excited';
  return (
    <svg className={`momo ${excited ? 'excited' : ''} ${className}`} width={size} height={size * 0.86} viewBox="0 0 100 86">
      <defs>
        <linearGradient id="momoBody" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#FFFFFF" />
          <stop offset="100%" stopColor="var(--acc-soft)" />
        </linearGradient>
      </defs>
      <ellipse cx="50" cy="80" rx="34" ry="6" fill="rgba(150,100,190,.18)" />
      <path d="M50 6 C 76 6 92 26 92 48 C 92 70 76 80 50 80 C 24 80 8 70 8 48 C 8 26 24 6 50 6 Z" fill="url(#momoBody)" stroke="rgba(180,130,215,.25)" strokeWidth="1.5" />
      <ellipse cx="38" cy="22" rx="14" ry="7" fill="rgba(255,255,255,.95)" transform="rotate(-16 38 22)" />
      <circle cx="36" cy="46" r="4.2" fill="#3B2A52" />
      <circle cx="64" cy="46" r="4.2" fill="#3B2A52" />
      <circle cx="37.5" cy="44.5" r="1.4" fill="#fff" />
      <circle cx="65.5" cy="44.5" r="1.4" fill="#fff" />
      <ellipse cx="27" cy="55" rx="6" ry="3.6" fill="var(--acc-a)" opacity=".35" />
      <ellipse cx="73" cy="55" rx="6" ry="3.6" fill="var(--acc-a)" opacity=".35" />
      {excited
        ? <path d="M42 56 Q 50 66 58 56" stroke="#3B2A52" strokeWidth="3" fill="none" strokeLinecap="round" />
        : <path d="M44 57 Q 50 62 56 57" stroke="#3B2A52" strokeWidth="3" fill="none" strokeLinecap="round" />}
      {excited && <text x="78" y="20" fontSize="16">💖</text>}
    </svg>
  );
}

/* ── misc tiny helpers ──────────────────────────────────────── */
export function Tag({ bg, ink, children }) {
  return <span className="tag" style={{ '--tag-bg': bg, '--tag-ink': ink }}>{children}</span>;
}

export function Spacer({ h = 14 }) { return <div style={{ height: h }} />; }

// Cute relative-day phrasing for list rows and countdowns.
export function niceDay(dk, today = new Date()) {
  if (!dk) return '';
  const [y, m, d] = dk.split('-').map(Number);
  const target = new Date(y, m - 1, d);
  const t0 = new Date(today); t0.setHours(0, 0, 0, 0);
  const diff = Math.round((target - t0) / 86400000);
  if (diff === 0) return 'today!';
  if (diff === 1) return 'tomorrow';
  if (diff === -1) return 'yesterday';
  const names = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  if (diff > 1 && diff < 7) return names[target.getDay()];
  return `${months[target.getMonth()]} ${target.getDate()}`;
}
