// Shown when a detail screen is opened but the underlying item no longer
// exists (e.g. after a plan regeneration). Offers a route back home.

import { useTheme } from '../theme.js';
import { getGlass, serifTitle, scribble } from '../lib/aurora.jsx';
import { BackBtn, Btn, Sparkle } from './primitives.jsx';

export function EmptyScreen({ go, msg }) {
  const theme = useTheme();
  const glass = getGlass(theme);
  return (
    <div style={{ padding: '60px 24px 120px', height: '100%', display: 'flex', flexDirection: 'column' }}>
      <BackBtn onClick={() => go('home')}/>
      <div className="bf-rise" style={{ marginTop: 48 }}>
        <div style={{ ...glass, padding: '36px 24px', textAlign: 'center', position: 'relative', overflow: 'hidden' }}>
          <Sparkle className="bf-shimmer" size={18} color={theme.butter}
            style={{ position: 'absolute', top: 18, right: 22 }}/>
          <Sparkle className="bf-shimmer" size={11} color={theme.rose}
            style={{ position: 'absolute', top: 44, left: 26, animationDelay: '0.6s' }}/>
          <div className="bf-bob" style={{ fontSize: 54, marginBottom: 14, display: 'inline-block' }}>🌼</div>
          <div style={serifTitle(theme, 23)}>{msg}</div>
          <div style={{ ...scribble(theme, 15), marginTop: 7 }}>let's find your way back</div>
          <div style={{ marginTop: 22 }}>
            <Btn onClick={() => go('settings')}>Regenerate plan</Btn>
          </div>
        </div>
      </div>
    </div>
  );
}
