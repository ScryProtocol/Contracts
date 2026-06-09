// Shared UI building blocks — the candy visual vocabulary of the app:
// decorative shapes, ledge buttons that squish on press, puffy chips, the round
// back button, form fields, avatars, and tiny stat cards.
//
// All of them read the active palette via `useTheme()` from theme.js, so
// changing the theme instantly recolours every screen.

import { useTheme } from '../theme.js';

// ─── Decorative shapes ──────────────────────────────────────

export function Blob({ color, size = 120, style = {} }) {
  return (
    <svg viewBox="0 0 100 100" width={size} height={size} style={style}>
      <path d="M50 3 C68 3 88 15 92 35 C97 55 85 75 70 85 C55 95 35 95 20 82 C5 70 3 50 8 32 C13 15 32 3 50 3 Z" fill={color}/>
    </svg>
  );
}

export function Sparkle({ size = 16, color, style = {}, className }) {
  return (
    <svg className={className} viewBox="0 0 24 24" width={size} height={size} style={style}>
      <path d="M12 2 L13.5 9.5 L21 11 L13.5 12.5 L12 20 L10.5 12.5 L3 11 L10.5 9.5 Z" fill={color}/>
    </svg>
  );
}

export function Heart({ size = 14, color, filled = true, style = {} }) {
  return (
    <svg viewBox="0 0 24 24" width={size} height={size} style={style}>
      <path d="M12 21s-7-4.5-9-9.5C1.5 8 4 4 8 4c2 0 3 1 4 2.5C13 5 14 4 16 4c4 0 6.5 4 5 7.5C19 16.5 12 21 12 21z"
        fill={filled ? color : 'none'} stroke={color} strokeWidth="1.5"/>
    </svg>
  );
}

// Blushing heart mascot — the betterrr face, matches the landing favicon.
export function Mascot({ size = 40, style = {} }) {
  const theme = useTheme();
  return (
    <svg viewBox="0 0 100 92" width={size} height={size * 0.92} style={style}>
      <path d="M50 30C50 20 36 6 22 6 8 6 2 19 2 30c0 16 26 38 48 56 22-18 48-40 48-56 0-11-6-24-20-24-14 0-28 14-28 24Z" fill={theme.primary || theme.coral}/>
      <circle cx="34" cy="40" r="5" fill="#4A2F40"/>
      <circle cx="66" cy="40" r="5" fill="#4A2F40"/>
      <ellipse cx="24" cy="50" rx="7" ry="5" fill={theme.primaryDeep || theme.coralDeep} opacity=".35"/>
      <ellipse cx="76" cy="50" rx="7" ry="5" fill={theme.primaryDeep || theme.coralDeep} opacity=".35"/>
      <path d="M42 50c3 4 13 4 16 0" stroke="#4A2F40" strokeWidth="3.5" fill="none" strokeLinecap="round"/>
    </svg>
  );
}

// ─── Buttons & chips ────────────────────────────────────────

export function Btn({ children, onClick, variant = 'primary', size = 'md', style = {}, disabled }) {
  const theme = useTheme();
  const s = theme.shadow || '238,61,127';
  const sizes = {
    sm: { padding: '10px 18px', fontSize: 14, ledge: 4 },
    md: { padding: '14px 24px', fontSize: 16, ledge: 6 },
    lg: { padding: '17px 28px', fontSize: 18, ledge: 6 },
  };
  const sz = sizes[size];
  const variants = {
    primary:   { background: `linear-gradient(135deg, ${theme.warm}, ${theme.primary || theme.coral})`, color: '#fff',
                 boxShadow: `0 ${sz.ledge}px 0 ${theme.primaryDeep || theme.coralDeep}, 0 ${sz.ledge + 8}px 22px -8px rgba(${s},.55)` },
    secondary: { background: '#fff', color: theme.plum, border: `2px solid ${theme.sand}`,
                 boxShadow: `0 ${sz.ledge}px 0 ${theme.sand}` },
    ghost:     { background: 'transparent', color: theme.plum },
    cream:     { background: theme.peach, color: theme.plum, boxShadow: `0 ${sz.ledge}px 0 ${theme.sand}` },
    dark:      { background: theme.plum, color: '#fff', boxShadow: `0 ${sz.ledge}px 0 ${theme.ink}` },
  };
  const press = (e, down) => {
    if (disabled) return;
    e.currentTarget.style.transform = down ? `translateY(${sz.ledge - 2}px)` : '';
    const base = variants[variant].boxShadow;
    if (base) {
      e.currentTarget.style.boxShadow = down
        ? base.replace(/0 \d+px 0/, '0 2px 0')
        : base;
    }
  };
  return (
    <button
      onClick={onClick} disabled={disabled}
      style={{
        display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: 8,
        borderRadius: 999, border: 'none', cursor: disabled ? 'default' : 'pointer',
        fontFamily: "'Fredoka', system-ui, sans-serif", fontWeight: 600, letterSpacing: 0.2,
        transition: 'transform 0.14s cubic-bezier(.34,1.7,.5,1), box-shadow 0.14s ease',
        opacity: disabled ? 0.5 : 1,
        ...sz, ...variants[variant], ...style,
      }}
      onPointerDown={(e) => press(e, true)}
      onPointerUp={(e) => press(e, false)}
      onPointerLeave={(e) => press(e, false)}
    >
      {children}
    </button>
  );
}

export function Chip({ children, onClick, active, color, textColor, style = {} }) {
  const theme = useTheme();
  return (
    <div onClick={onClick} style={{
      display: 'inline-flex', alignItems: 'center', gap: 5, padding: '8px 14px', borderRadius: 999,
      background: active ? `linear-gradient(135deg, ${theme.warm}, ${theme.primary || theme.coral})` : (color || '#fff'),
      color: active ? '#fff' : (textColor || theme.plum),
      fontFamily: "'Quicksand', system-ui, sans-serif", fontWeight: 700, fontSize: 13,
      cursor: onClick ? 'pointer' : 'default',
      border: active ? '2px solid transparent' : `2px solid ${theme.sand}`,
      boxShadow: active ? `0 6px 14px -6px rgba(${theme.shadow || '238,61,127'},.5)` : 'none',
      whiteSpace: 'nowrap', transition: 'transform 0.12s cubic-bezier(.34,1.7,.5,1)',
      ...style,
    }}>
      {children}
    </div>
  );
}

export function MiniBtn({ children, onClick, active, color }) {
  return (
    <div onClick={onClick} style={{
      width: 26, height: 26, borderRadius: 13,
      background: active ? color : `${color}22`,
      display: 'flex', alignItems: 'center', justifyContent: 'center',
      cursor: 'pointer', marginLeft: 2,
      boxShadow: active ? `0 3px 8px -3px ${color}` : 'none',
      transition: 'transform 0.12s cubic-bezier(.34,1.7,.5,1)',
    }}>
      {children}
    </div>
  );
}

export function BackBtn({ onClick }) {
  const theme = useTheme();
  return (
    <div onClick={onClick} className="bf-press" style={{
      width: 42, height: 42, borderRadius: 21, background: '#fff',
      display: 'flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer',
      boxShadow: `0 8px 16px -8px rgba(${theme.shadow || '238,61,127'},.5), inset 0 2px 0 rgba(255,255,255,.9)`,
      border: '2px solid #fff',
    }}>
      <svg width="10" height="16" viewBox="0 0 10 16">
        <path d="M8 2 L2 8 L8 14" stroke={theme.primaryDeep || theme.coralDeep} strokeWidth="3" fill="none" strokeLinecap="round" strokeLinejoin="round"/>
      </svg>
    </div>
  );
}

// ─── Avatars & rings ────────────────────────────────────────

export function ProgressRing({ value = 0, total = 1, size = 60, stroke = 7, color, bg, children }) {
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  const pct = total > 0 ? value / total : 0;
  return (
    <div style={{ position: 'relative', width: size, height: size }}>
      <svg width={size} height={size}>
        <circle cx={size/2} cy={size/2} r={r} fill="none" stroke={bg} strokeWidth={stroke}/>
        <circle cx={size/2} cy={size/2} r={r} fill="none" stroke={color} strokeWidth={stroke}
          strokeDasharray={c} strokeDashoffset={c * (1 - pct)}
          strokeLinecap="round" transform={`rotate(-90 ${size/2} ${size/2})`}
          style={{ transition: 'stroke-dashoffset 0.5s' }}/>
      </svg>
      <div style={{ position: 'absolute', inset: 0, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
        {children}
      </div>
    </div>
  );
}

export function PartnerAvatar({ size = 60, name = '', style = {} }) {
  const theme = useTheme();
  const initial = (name || '?').trim().charAt(0).toUpperCase();
  return (
    <div style={{
      width: size, height: size, borderRadius: '50%',
      background: `linear-gradient(135deg, ${theme.warm}, ${theme.primary || theme.coral})`,
      display: 'flex', alignItems: 'center', justifyContent: 'center',
      position: 'relative', overflow: 'hidden',
      boxShadow: `0 ${Math.round(size*0.08)}px ${Math.round(size*0.3)}px -8px rgba(${theme.shadow || '238,61,127'},.6), inset 0 2px 0 rgba(255,255,255,.4)`,
      border: '2px solid #fff', ...style,
    }}>
      <span style={{ fontFamily: "'Fredoka', system-ui, sans-serif", fontWeight: 600, fontSize: size * 0.46, color: '#fff', lineHeight: 1 }}>
        {initial}
      </span>
    </div>
  );
}

export function UserAvatar({ size = 40, name = '', style = {} }) {
  const theme = useTheme();
  const initial = (name || '?').trim().charAt(0).toUpperCase();
  return (
    <div style={{
      width: size, height: size, borderRadius: '50%',
      background: theme.lavender,
      display: 'flex', alignItems: 'center', justifyContent: 'center',
      border: '2px solid #fff',
      boxShadow: `inset 0 2px 0 rgba(255,255,255,.45)`, ...style,
    }}>
      <span style={{ fontFamily: "'Fredoka', system-ui, sans-serif", fontWeight: 600, fontSize: size * 0.46, color: '#fff' }}>
        {initial}
      </span>
    </div>
  );
}

// ─── Form primitives ────────────────────────────────────────

export function Field({ label, children, flex }) {
  const theme = useTheme();
  return (
    <label style={{ display: 'flex', flexDirection: 'column', gap: 6, flex: flex ? 1 : undefined }}>
      <span style={{
        fontFamily: "'Quicksand', system-ui, sans-serif", fontSize: 11, fontWeight: 700, color: theme.plumLight,
        textTransform: 'uppercase', letterSpacing: 0.8,
      }}>{label}</span>
      {children}
    </label>
  );
}

export const inputStyle = {
  background: 'var(--bf-input-bg, #fff)', border: 'var(--bf-input-border, 2px solid var(--bf-sand, #FFD9E6))', borderRadius: 16,
  padding: '13px 15px', fontFamily: "'Quicksand', system-ui, sans-serif", fontSize: 15, color: 'var(--bf-input-color, #4A2F40)',
  outline: 'none', fontWeight: 600, width: '100%', boxSizing: 'border-box',
};

export const pillStyle = {
  background: 'rgba(255,255,255,0.3)', borderRadius: 999, padding: '4px 11px',
  fontFamily: "'Quicksand', system-ui, sans-serif", fontSize: 11.5, fontWeight: 700,
};

// ─── Small stat cards used in Streaks / Journal ─────────────

export function MiniStat({ n, label }) {
  const theme = useTheme();
  return (
    <div style={{ flex: 1, background: 'rgba(255,255,255,0.16)', borderRadius: 16, padding: '10px 12px' }}>
      <div style={{ fontFamily: "'Fredoka', system-ui, sans-serif", fontWeight: 700, fontSize: 26, lineHeight: 1, color: '#fff' }}>{n}</div>
      <div style={{ fontFamily: "'Quicksand', system-ui, sans-serif", fontSize: 10.5, opacity: 0.85, fontWeight: 700, marginTop: 3 }}>{label}</div>
    </div>
  );
}

export function StatCard({ n, label, color }) {
  const theme = useTheme();
  return (
    <div style={{
      flex: 1, background: '#fff', borderRadius: 18, padding: '12px 14px',
      boxShadow: `0 8px 18px -12px rgba(${theme.shadow || '238,61,127'},.4), inset 0 2px 0 rgba(255,255,255,.9)`,
      border: '2px solid #fff', borderTop: `4px solid ${color}`,
    }}>
      <div style={{ fontFamily: "'Fredoka', system-ui, sans-serif", fontWeight: 700, fontSize: 26, color: theme.plum, lineHeight: 1 }}>{n}</div>
      <div style={{ fontFamily: "'Quicksand', system-ui, sans-serif", fontSize: 10.5, color: theme.plumLight, fontWeight: 700, marginTop: 4 }}>{label}</div>
    </div>
  );
}
