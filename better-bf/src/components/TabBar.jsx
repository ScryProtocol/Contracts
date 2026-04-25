// Bottom tab bar. Maps five primary destinations; the Ideas tab is a "super
// tab" that stays active across any of the idea-browsing screens.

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
      padding: '14px 12px calc(14px + var(--bf-safe-bottom, 0px))',
      background: `linear-gradient(to top, ${theme.cream} 55%, ${theme.cream}cc 80%, ${theme.cream}00)`,
      pointerEvents: 'none',
    }}>
      <div style={{
        background: theme.card, borderRadius: 28, padding: '7px 6px',
        display: 'flex', justifyContent: 'space-around',
        boxShadow: `0 1px 0 rgba(255,255,255,0.7) inset, 0 12px 32px rgba(38,22,38,0.10), 0 2px 6px rgba(38,22,38,0.06), 0 0 0 1px ${theme.sand}66`,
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
                flex: 1, padding: '7px 2px 6px', borderRadius: 20,
                minHeight: 50, minWidth: 44,
                display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 1,
                background: isActive
                  ? `linear-gradient(180deg, ${theme.coral}1a, ${theme.coral}0d)`
                  : 'transparent',
                cursor: 'pointer', transition: 'background 0.25s, transform 0.08s',
                userSelect: 'none', position: 'relative',
              }}
              onTouchStart={(e) => { e.currentTarget.style.transform = 'scale(0.94)'; }}
              onTouchEnd={(e) => { e.currentTarget.style.transform = ''; }}
              onTouchCancel={(e) => { e.currentTarget.style.transform = ''; }}
            >
              <div style={{
                fontSize: 21, lineHeight: 1,
                filter: isActive ? 'none' : 'grayscale(0.4) opacity(0.7)',
                transition: 'filter 0.25s, transform 0.25s',
                transform: isActive ? 'translateY(-1px) scale(1.05)' : 'none',
              }}>{t.icon}</div>
              <div style={{
                fontFamily: 'Nunito', fontSize: 10, fontWeight: 800,
                color: isActive ? theme.coral : theme.plumLight,
                letterSpacing: 0.2, marginTop: 2,
              }}>{t.label}</div>
              {isActive && (
                <div style={{
                  position: 'absolute', bottom: 3, width: 14, height: 3, borderRadius: 2,
                  background: `linear-gradient(90deg, ${theme.coral}, ${theme.coralDeep})`,
                }}/>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
