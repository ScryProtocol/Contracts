// Shared UI building blocks. These are the visual vocabulary of the app:
// decorative blobs/sparkles, buttons, chips, rings, avatars, the back button,
// form fields, and a couple of tiny stat cards used in multiple screens.
//
// All of them read the active color palette via `useTheme()` from theme.js,
// so changing the theme instantly recolors every screen.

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
    <svg viewBox="0 0 24 24" width={size} height={size} style={style} className={className}>
      <path d="M12 2 L13.5 9.5 L21 11 L13.5 12.5 L12 20 L10.5 12.5 L3 11 L10.5 9.5 Z" fill={color}/>
    </svg>
  );
}

export function Heart({ size = 14, color, filled = true, style = {}, className }) {
  return (
    <svg viewBox="0 0 24 24" width={size} height={size} style={style} className={className}>
      <path d="M12 21s-7-4.5-9-9.5C1.5 8 4 4 8 4c2 0 3 1 4 2.5C13 5 14 4 16 4c4 0 6.5 4 5 7.5C19 16.5 12 21 12 21z"
        fill={filled ? color : 'none'} stroke={color} strokeWidth="1.5"/>
    </svg>
  );
}

// ─── Buttons & chips ────────────────────────────────────────

export function Btn({ children, onClick, variant = 'primary', size = 'md', style = {}, disabled }) {
  const theme = useTheme();
  const sizes = {
    sm: { padding: '10px 18px', fontSize: 13.5, letterSpacing: 0.2 },
    md: { padding: '14px 22px', fontSize: 15.5, letterSpacing: 0.1 },
    lg: { padding: '17px 26px', fontSize: 16.5, letterSpacing: 0.1 },
  };
  // Each variant pairs a fill with a layered shadow stack — the deep block
  // shadow that gives the app its character, plus a soft drop shadow and an
  // inset highlight for a sense of physical weight.
  const variants = {
    primary: {
      background: `linear-gradient(160deg, ${theme.coral} 0%, ${theme.coralDeep} 100%)`,
      color: '#fff',
      boxShadow:
        `0 4px 0 ${theme.coralDeep}, ` +
        `0 10px 22px -8px ${theme.coral}99, ` +
        `inset 0 1px 0 rgba(255,255,255,0.32)`,
    },
    secondary: {
      background: theme.card, color: theme.plum,
      boxShadow:
        `0 3px 0 ${theme.sand}, ` +
        `0 6px 14px -6px rgba(20,14,22,0.12), ` +
        `inset 0 0 0 1.5px ${theme.sand}`,
    },
    ghost: { background: 'transparent', color: theme.plum },
    cream: {
      background: `linear-gradient(160deg, ${theme.peach} 0%, ${theme.rose}aa 100%)`,
      color: theme.plum,
      boxShadow:
        `0 3px 0 ${theme.sand}, ` +
        `inset 0 1px 0 rgba(255,255,255,0.5)`,
    },
    dark: {
      background: `linear-gradient(160deg, ${theme.plum} 0%, ${theme.ink} 100%)`,
      color: '#fff',
      boxShadow:
        `0 4px 0 ${theme.ink}, ` +
        `0 10px 24px -8px rgba(20,14,22,0.5), ` +
        `inset 0 1px 0 rgba(255,255,255,0.12)`,
    },
  };
  return (
    <button
      onClick={onClick} disabled={disabled}
      style={{
        display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: 8,
        borderRadius: 999, border: 'none', cursor: disabled ? 'default' : 'pointer',
        fontFamily: 'Nunito, system-ui', fontWeight: 800,
        transition: 'transform 0.12s var(--bf-ease-spring), box-shadow 0.15s ease, filter 0.15s ease',
        opacity: disabled ? 0.5 : 1,
        WebkitTapHighlightColor: 'transparent',
        ...sizes[size], ...variants[variant], ...style,
      }}
      onMouseDown={(e) => { if (disabled) return; e.currentTarget.style.transform = 'translateY(2px) scale(0.985)'; }}
      onMouseUp={(e)   => { e.currentTarget.style.transform = ''; }}
      onMouseLeave={(e) => { e.currentTarget.style.transform = ''; }}
      onTouchStart={(e) => { if (disabled) return; e.currentTarget.style.transform = 'translateY(2px) scale(0.985)'; }}
      onTouchEnd={(e) => { e.currentTarget.style.transform = ''; }}
    >
      {children}
    </button>
  );
}

export function Chip({ children, onClick, active, color, textColor, style = {} }) {
  const theme = useTheme();
  return (
    <div onClick={onClick} style={{
      display: 'inline-flex', alignItems: 'center', gap: 4, padding: '7px 14px', borderRadius: 999,
      background: active
        ? `linear-gradient(160deg, ${theme.coral}, ${theme.coralDeep})`
        : (color || theme.peach),
      color: active ? '#fff' : (textColor || theme.plum),
      fontFamily: 'Nunito, system-ui', fontWeight: 700, fontSize: 12.5, letterSpacing: 0.15,
      cursor: onClick ? 'pointer' : 'default',
      boxShadow: active
        ? `0 4px 12px -4px ${theme.coral}99, inset 0 1px 0 rgba(255,255,255,0.32)`
        : `inset 0 0 0 1px rgba(0,0,0,0.05), inset 0 1px 0 rgba(255,255,255,0.45)`,
      whiteSpace: 'nowrap',
      transition: 'transform 0.12s var(--bf-ease-spring), background 0.2s ease',
      ...style,
    }}>
      {children}
    </div>
  );
}

export function MiniBtn({ children, onClick, active, color }) {
  return (
    <div onClick={onClick} style={{
      width: 24, height: 24, borderRadius: 12,
      background: active ? color : `${color}20`,
      display: 'flex', alignItems: 'center', justifyContent: 'center',
      cursor: 'pointer', marginLeft: 2,
    }}>
      {children}
    </div>
  );
}

export function BackBtn({ onClick }) {
  const theme = useTheme();
  return (
    <div
      onClick={onClick}
      className="bf-press"
      style={{
        width: 40, height: 40, borderRadius: 20,
        background: `${theme.card}d8`,
        backdropFilter: 'blur(14px) saturate(1.2)',
        WebkitBackdropFilter: 'blur(14px) saturate(1.2)',
        display: 'flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer',
        boxShadow:
          '0 4px 12px -4px rgba(20,14,22,0.18), ' +
          `inset 0 0 0 1px ${theme.sand}aa, ` +
          'inset 0 1px 0 rgba(255,255,255,0.45)',
      }}>
      <svg width="10" height="16" viewBox="0 0 10 16">
        <path d="M8 2 L2 8 L8 14" stroke={theme.plum} strokeWidth="2.5" fill="none" strokeLinecap="round"/>
      </svg>
    </div>
  );
}

// ─── Avatars & rings ────────────────────────────────────────

export function ProgressRing({ value = 0, total = 1, size = 60, stroke = 7, color, bg, children }) {
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  const pct = total > 0 ? value / total : 0;
  const gradId = `bf-ring-${size}-${stroke}`;
  return (
    <div style={{ position: 'relative', width: size, height: size }}>
      <svg width={size} height={size}>
        <defs>
          <linearGradient id={gradId} x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stopColor={color}/>
            <stop offset="100%" stopColor={color} stopOpacity="0.65"/>
          </linearGradient>
        </defs>
        <circle cx={size/2} cy={size/2} r={r} fill="none" stroke={bg} strokeWidth={stroke}/>
        <circle cx={size/2} cy={size/2} r={r} fill="none" stroke={`url(#${gradId})`} strokeWidth={stroke}
          strokeDasharray={c} strokeDashoffset={c * (1 - pct)}
          strokeLinecap="round" transform={`rotate(-90 ${size/2} ${size/2})`}
          style={{ transition: 'stroke-dashoffset 0.6s var(--bf-ease-soft)' }}/>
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
      background: `radial-gradient(circle at 30% 25%, ${theme.butter} 0%, ${theme.rose} 38%, ${theme.coral} 80%, ${theme.coralDeep} 100%)`,
      display: 'flex', alignItems: 'center', justifyContent: 'center',
      position: 'relative', overflow: 'hidden',
      boxShadow:
        `0 3px 0 ${theme.coralDeep}, ` +
        `0 12px 28px -10px ${theme.coral}cc, ` +
        `inset 0 2px 4px rgba(255,255,255,0.45), ` +
        `inset 0 -3px 8px rgba(0,0,0,0.08)`,
      ...style,
    }}>
      <span style={{
        fontFamily: '"DM Serif Display", serif',
        fontSize: size * 0.5, color: '#fff', lineHeight: 1,
        textShadow: '0 1px 2px rgba(0,0,0,0.18)',
      }}>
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
      background: `radial-gradient(circle at 32% 28%, ${theme.mint} 0%, ${theme.sage} 70%, ${theme.lavender} 100%)`,
      display: 'flex', alignItems: 'center', justifyContent: 'center',
      boxShadow:
        `0 6px 14px -6px rgba(20,14,22,0.22), ` +
        `inset 0 1.5px 0 rgba(255,255,255,0.4), ` +
        `inset 0 -2px 4px rgba(0,0,0,0.06)`,
      ...style,
    }}>
      <span style={{
        fontFamily: '"DM Serif Display", serif',
        fontSize: size * 0.5, color: theme.plum,
        textShadow: '0 0.5px 0 rgba(255,255,255,0.4)',
      }}>
        {initial}
      </span>
    </div>
  );
}

// ─── Form primitives ────────────────────────────────────────

export function Field({ label, children, flex }) {
  const theme = useTheme();
  return (
    <label style={{ display: 'flex', flexDirection: 'column', gap: 5, flex: flex ? 1 : undefined }}>
      <span style={{
        fontFamily: 'Nunito', fontSize: 11, fontWeight: 700, color: theme.plumLight,
        textTransform: 'uppercase', letterSpacing: 0.5,
      }}>{label}</span>
      {children}
    </label>
  );
}

export const inputStyle = {
  background: 'var(--bf-input-bg, rgba(255,255,255,0.92))',
  border: 'var(--bf-input-border, 1.5px solid rgba(0,0,0,0.05))',
  borderRadius: 14,
  padding: '13px 16px',
  fontFamily: 'Nunito, system-ui', fontSize: 15,
  color: 'var(--bf-input-color, #3D2B3D)',
  outline: 'none', fontWeight: 600, width: '100%', boxSizing: 'border-box',
  boxShadow: 'inset 0 1px 2px rgba(0,0,0,0.04)',
  transition: 'box-shadow 0.18s var(--bf-ease-soft), border-color 0.18s ease',
};

export const pillStyle = {
  background: 'rgba(255,255,255,0.25)', borderRadius: 999, padding: '4px 10px',
  fontFamily: 'Nunito', fontSize: 11.5, fontWeight: 700,
};

// ─── Small stat cards used in Streaks / Journal ─────────────

export function MiniStat({ n, label }) {
  const theme = useTheme();
  return (
    <div style={{ flex: 1, background: 'rgba(255,255,255,0.12)', borderRadius: 12, padding: '8px 10px' }}>
      <div style={{ fontFamily: '"DM Serif Display", serif', fontSize: 20, lineHeight: 1, color: theme.butter }}>{n}</div>
      <div style={{ fontFamily: 'Nunito', fontSize: 10.5, opacity: 0.75, fontWeight: 700, marginTop: 2 }}>{label}</div>
    </div>
  );
}

export function StatCard({ n, label, color }) {
  const theme = useTheme();
  return (
    <div
      className="bf-card-glow"
      style={{
        flex: 1, background: theme.card, borderRadius: 16, padding: '12px 14px',
        boxShadow:
          `0 3px 0 ${theme.peach}, ` +
          `0 8px 18px -8px rgba(20,14,22,0.1)`,
        borderTop: `3px solid ${color}`,
        position: 'relative', overflow: 'hidden',
      }}>
      <div style={{
        position: 'absolute', top: -20, right: -10,
        width: 40, height: 40, borderRadius: 20,
        background: `radial-gradient(closest-side, ${color}33, transparent 70%)`,
      }}/>
      <div style={{ fontFamily: '"DM Serif Display", serif', fontSize: 22, color: theme.plum, lineHeight: 1, position: 'relative' }}>{n}</div>
      <div style={{
        fontFamily: 'Nunito', fontSize: 10, color: theme.plumLight,
        fontWeight: 800, marginTop: 4, position: 'relative',
        textTransform: 'uppercase', letterSpacing: 0.5,
      }}>{label}</div>
    </div>
  );
}
