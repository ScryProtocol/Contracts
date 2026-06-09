// Bottom tab bar — Aurora Glass variant. Maps five primary destinations; the
// Ideas tab is a "super tab" that stays active across any of the
// idea-browsing screens.

import { useTheme } from '../theme.js';
import { pronouns } from '../lib/pronouns.js';
import { getGlass } from '../lib/aurora.jsx';

export function TabBar({ active, go, profile }) {
  const theme = useTheme();
  const glass = getGlass(theme);
  const dark = /^#0|^#1/.test((theme.cream || '').toLowerCase());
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
      <div className="bf-glass" style={{
        ...glass,
        // Translucent face so the drifting candy blobs frost through the blur —
        // a floating glass bar, not an opaque pill (matches the landing nav).
        background: dark ? 'rgba(34,28,43,0.72)' : 'rgba(255,255,255,0.72)',
        borderRadius: 30,
        padding: '7px 7px',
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
                flex: 1, padding: '8px 2px', borderRadius: 22,
                minHeight: 48, minWidth: 44,
                display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 3,
                background: isActive
                  ? `linear-gradient(135deg, ${theme.warm}, ${theme.coral})`
                  : 'transparent',
                boxShadow: isActive ? `0 8px 18px -8px rgba(${theme.shadow || '238,61,127'},0.7), inset 0 2px 0 rgba(255,255,255,0.45)` : 'none',
                cursor: 'pointer',
                transition: 'background 0.2s, transform 0.08s',
                userSelect: 'none',
              }}
            >
              <div style={{
                fontSize: 19,
                filter: isActive ? 'drop-shadow(0 2px 3px rgba(0,0,0,0.2))' : 'grayscale(0.35) opacity(0.7)',
                transform: isActive ? 'scale(1.06)' : 'none',
                transition: 'transform 0.18s var(--bf-boing)',
                lineHeight: 1,
              }}>{t.icon}</div>
              <div style={{
                fontFamily: "'Fredoka', system-ui, sans-serif",
                fontSize: 10,
                fontWeight: 600,
                color: isActive ? '#fff' : theme.plumLight,
                letterSpacing: 0.2,
              }}>{t.label}</div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
