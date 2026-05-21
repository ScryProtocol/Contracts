// Bottom tab bar — Aurora Glass variant. Maps five primary destinations; the
// Ideas tab is a "super tab" that stays active across any of the
// idea-browsing screens.

import { useTheme } from '../theme.js';
import { pronouns } from '../lib/pronouns.js';
import { getGlass } from '../lib/aurora.jsx';

export function TabBar({ active, go, profile }) {
  const theme = useTheme();
  const glass = getGlass(theme);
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
      padding: '8px 12px calc(12px + var(--bf-safe-bottom, 0px))',
      marginBottom: 25,
      pointerEvents: 'none',
    }}>
      <div style={{
        ...glass,
        borderRadius: 28,
        padding: '6px 6px',
        display: 'flex', justifyContent: 'space-around',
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
              className="bf-press"
              style={{
                flex: 1, padding: '8px 2px', borderRadius: 20,
                minHeight: 48, minWidth: 44,
                display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 2,
                background: isActive
                  ? `linear-gradient(160deg, ${theme.coral}, ${theme.coralDeep})`
                  : 'transparent',
                boxShadow: isActive ? `0 6px 18px -8px ${theme.coral}aa, inset 0 1px 0 rgba(255,255,255,0.4)` : 'none',
                cursor: 'pointer',
                transition: 'background 0.2s, transform 0.08s',
                userSelect: 'none',
              }}
            >
              <div style={{
                fontSize: 19,
                filter: isActive ? 'drop-shadow(0 1px 2px rgba(0,0,0,0.18))' : 'grayscale(0.25)',
                lineHeight: 1,
              }}>{t.icon}</div>
              <div style={{
                fontFamily: 'Nunito',
                fontSize: 10,
                fontWeight: 800,
                color: isActive ? '#fff' : theme.plumLight,
                letterSpacing: 0.3,
              }}>{t.label}</div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
