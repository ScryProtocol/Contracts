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
      padding: '8px 12px 20px',
      background: `linear-gradient(to top, ${theme.cream} 60%, rgba(255,246,236,0))`,
    }}>
      <div style={{
        background: '#fff', borderRadius: 26, padding: '6px 4px',
        display: 'flex', justifyContent: 'space-around',
        boxShadow: '0 8px 24px rgba(0,0,0,0.08), 0 0 0 1px rgba(0,0,0,0.03)',
      }}>
        {tabs.map(t => {
          const isActive = mapped === t.id;
          return (
            <div key={t.id} onClick={() => go(t.id)} style={{
              flex: 1, padding: '7px 3px', borderRadius: 18,
              display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 1,
              background: isActive ? theme.peach : 'transparent',
              cursor: 'pointer', transition: 'background 0.2s',
            }}>
              <div style={{ fontSize: 18, filter: isActive ? 'none' : 'grayscale(0.3)' }}>{t.icon}</div>
              <div style={{
                fontFamily: 'Nunito', fontSize: 9.5, fontWeight: 800,
                color: isActive ? theme.coral : theme.plumLight,
              }}>{t.label}</div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
