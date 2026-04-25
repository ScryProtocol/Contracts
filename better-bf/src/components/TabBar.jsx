// Bottom tab bar. Maps five primary destinations; the Ideas tab is a "super
// tab" that stays active across any of the idea-browsing screens. The bar is
// a glass capsule that floats over content with a soft cream-fade ramp.

import { useTheme } from '../theme.js';

export function TabBar({ active, go }) {
  const theme = useTheme();

  const tabs = [
    { id: 'home',        icon: '🏠', label: 'Home' },
    { id: 'ideas_small', icon: '✨', label: 'Ideas' },
    { id: 'streaks',     icon: '🔥', label: 'Streaks' },
    { id: 'profile',     icon: '💘', label: 'Her' },
    { id: 'journal',     icon: '📓', label: 'Journal' },
  ];

  const lookup = { home: 'home', streaks: 'streaks', profile: 'profile', journal: 'journal' };
  const mapped = lookup[active] || (active.startsWith('ideas') ? 'ideas_small' : null);

  return (
    <div style={{
      position: 'absolute', bottom: 0, left: 0, right: 0, zIndex: 30,
      // Sit above the iOS home indicator when the PhoneFrame isn't already
      // absorbing the safe area (desktop / Capacitor-managed).
      padding: '8px 12px calc(14px + var(--bf-safe-bottom, 0px))',
      background: `linear-gradient(to top, ${theme.cream} 50%, ${theme.cream}d8 75%, ${theme.cream}00 100%)`,
      pointerEvents: 'none',
    }}>
      <div
        className="bf-glass bf-card-glow"
        style={{
          background: `${theme.card}cf`,
          borderRadius: 28,
          padding: '6px 6px',
          display: 'flex',
          justifyContent: 'space-around',
          boxShadow:
            '0 12px 32px -8px rgba(20, 14, 22, 0.18), ' +
            '0 2px 6px rgba(20, 14, 22, 0.05), ' +
            `inset 0 0 0 1px ${theme.sand}55`,
          pointerEvents: 'auto',
        }}>
        {tabs.map(t => {
          const isActive = mapped === t.id;
          return (
            <div
              key={t.id}
              role="button"
              aria-label={t.label}
              aria-pressed={isActive}
              onClick={() => go(t.id)}
              style={{
                position: 'relative',
                flex: 1, padding: '7px 2px', borderRadius: 22,
                minHeight: 50, minWidth: 44,
                display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 3,
                background: isActive
                  ? `linear-gradient(155deg, ${theme.peach} 0%, ${theme.rose}55 100%)`
                  : 'transparent',
                cursor: 'pointer',
                transition: 'transform 0.12s var(--bf-ease-spring), background 0.25s ease',
                userSelect: 'none',
                boxShadow: isActive
                  ? `inset 0 0 0 1px ${theme.rose}88, inset 0 1px 0 rgba(255,255,255,0.6)`
                  : 'none',
              }}
              onTouchStart={(e) => { e.currentTarget.style.transform = 'scale(0.93)'; }}
              onTouchEnd={(e) => { e.currentTarget.style.transform = ''; }}
              onTouchCancel={(e) => { e.currentTarget.style.transform = ''; }}
            >
              <div style={{
                fontSize: 19,
                filter: isActive ? 'none' : 'grayscale(0.45) opacity(0.8)',
                transform: isActive ? 'scale(1.08)' : 'scale(1)',
                transition: 'transform 0.25s var(--bf-ease-spring), filter 0.2s ease',
                lineHeight: 1,
              }}>{t.icon}</div>
              <div style={{
                fontFamily: 'Nunito', fontSize: 10, fontWeight: 800,
                color: isActive ? theme.coralDeep : theme.plumLight,
                letterSpacing: 0.3,
                textTransform: 'uppercase',
              }}>{t.label}</div>
              {isActive && (
                <div style={{
                  position: 'absolute', bottom: 4, left: '50%',
                  transform: 'translateX(-50%)',
                  width: 14, height: 2.5, borderRadius: 2,
                  background: theme.coral,
                  boxShadow: `0 0 8px ${theme.coral}aa`,
                }}/>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
