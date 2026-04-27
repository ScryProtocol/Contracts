// Bottom tab bar. Maps five primary destinations; the Ideas tab is a "super
// tab" that stays active across any of the idea-browsing screens.

import { useTheme } from '../theme.js';
import { pronouns } from '../lib/pronouns.js';

export function TabBar({ active, go, profile }) {
  const theme = useTheme();
  const p = pronouns(profile);

  const tabs = [
    { id: 'home',        icon: '🏠', label: 'Home' },
    { id: 'ideas_small', icon: '✨', label: 'Ideas' },
    { id: 'streaks',     icon: '🔥', label: 'Streaks' },
    { id: 'profile',     icon: '💘', label: p.objCap },
    { id: 'journal',     icon: '📓', label: 'Journal' },
  ];

  const lookup = { home: 'home', streaks: 'streaks', profile: 'profile', journal: 'journal' };
  const mapped = lookup[active] || (active.startsWith('ideas') ? 'ideas_small' : null);

  return (
    <div style={{
      position: 'absolute', bottom: 0, left: 0, right: 0, zIndex: 30,
      // Sit above the iOS home indicator when the PhoneFrame isn't already
      // absorbing the safe area (desktop / Capacitor-managed).
      padding: '8px 10px calc(12px + var(--bf-safe-bottom, 0px))',
      background: `linear-gradient(to top, ${theme.cream} 65%, ${theme.cream}00)`,
      pointerEvents: 'none',
    }}>
      <div style={{
        background: theme.card, borderRadius: 26, padding: '6px 4px',
        display: 'flex', justifyContent: 'space-around',
        boxShadow: '0 8px 24px rgba(0,0,0,0.08), 0 0 0 1px rgba(0,0,0,0.03)',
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
                flex: 1, padding: '8px 2px', borderRadius: 18,
                minHeight: 48, minWidth: 44,
                display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 2,
                background: isActive ? theme.peach : 'transparent',
                cursor: 'pointer', transition: 'background 0.2s, transform 0.08s',
                userSelect: 'none',
              }}
              onTouchStart={(e) => { e.currentTarget.style.transform = 'scale(0.94)'; }}
              onTouchEnd={(e) => { e.currentTarget.style.transform = ''; }}
              onTouchCancel={(e) => { e.currentTarget.style.transform = ''; }}
            >
              <div style={{ fontSize: 20, filter: isActive ? 'none' : 'grayscale(0.3)', lineHeight: 1 }}>{t.icon}</div>
              <div style={{
                fontFamily: 'Nunito', fontSize: 10.5, fontWeight: 800,
                color: isActive ? theme.coral : theme.plumLight,
                letterSpacing: 0.1,
              }}>{t.label}</div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
