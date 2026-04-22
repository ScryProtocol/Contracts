// Shown when a detail screen is opened but the underlying item no longer
// exists (e.g. after a plan regeneration). Offers a route back home.

import { useTheme } from '../theme.js';
import { BackBtn, Btn } from './primitives.jsx';

export function EmptyScreen({ go, msg }) {
  const theme = useTheme();
  return (
    <div style={{ padding: '60px 24px 120px', height: '100%', display: 'flex', flexDirection: 'column' }}>
      <BackBtn onClick={() => go('home')}/>
      <div style={{ marginTop: 60, textAlign: 'center' }}>
        <div style={{ fontSize: 50, marginBottom: 12 }}>🌼</div>
        <div style={{ fontFamily: '"DM Serif Display", serif', fontSize: 22, color: theme.plum }}>{msg}</div>
        <div style={{ marginTop: 16 }}>
          <Btn onClick={() => go('settings')}>Regenerate plan</Btn>
        </div>
      </div>
    </div>
  );
}
