// iOS-style device frame that wraps the whole app. On desktop browsers we
// render a 390×844 iPhone simulator frame. On mobile browsers (or a native
// Capacitor shell) we fill the whole viewport so the app feels native and
// doesn't waste screen space on fake device chrome.
//
// On mobile web we also expose the safe-area insets as CSS custom properties
// so that fixed/absolute children (tab bar, back buttons) can respect notches
// and home indicators without each screen re-implementing it.

import { isAndroidShell, useFillsViewport } from '../lib/platform.js';
import { useTheme } from '../theme.js';
import { AuroraBackdrop } from '../lib/aurora.jsx';

function AmbientLayers({ theme, dark }) {
  return (
    <>
      <AuroraBackdrop theme={theme}/>
      <div className={dark ? 'bf-grain bf-grain-dark' : 'bf-grain'}/>
    </>
  );
}

function AndroidStatusBar({ dark }) {
  const color = dark ? 'rgba(245,245,245,0.9)' : 'rgba(45,38,45,0.86)';

  return (
    <div aria-hidden="true" style={{
      position: 'absolute',
      top: 0,
      left: 0,
      right: 0,
      height: 34,
      zIndex: 50,
      display: 'flex',
      alignItems: 'center',
      justifyContent: 'space-between',
      padding: '7px 20px 0',
      color,
      fontFamily: 'Nunito, system-ui, sans-serif',
      fontSize: 11,
      fontWeight: 900,
      pointerEvents: 'none',
    }}>
      <span>9:41</span>
      <div style={{ display: 'flex', alignItems: 'center', gap: 5 }}>
        <span style={{ width: 14, height: 9, border: `1.6px solid ${color}`, borderRadius: 2, position: 'relative', display: 'inline-block' }}>
          <span style={{ position: 'absolute', top: 1, left: 1, width: 9, height: 5, borderRadius: 1, background: color }}/>
          <span style={{ position: 'absolute', top: 2, right: -4, width: 2, height: 5, borderRadius: 1, background: color }}/>
        </span>
      </div>
    </div>
  );
}

function AndroidNavigationBar({ dark }) {
  const color = dark ? 'rgba(245,245,245,0.88)' : 'rgba(45,38,45,0.82)';

  return (
    <div aria-hidden="true" style={{
      position: 'absolute',
      left: 0,
      right: 0,
      bottom: 0,
      marginBottom: 20,
      height: 40,
      zIndex: 50,
      display: 'grid',
      gridTemplateColumns: 'repeat(3, 1fr)',
      alignItems: 'center',
      justifyItems: 'center',
      color,
      pointerEvents: 'none',
    }}>
      <span style={{
        width: 0,
        height: 0,
        borderTop: '6px solid transparent',
        borderBottom: '6px solid transparent',
        borderRight: `10px solid ${color}`,
      }}/>
      <span style={{
        width: 12,
        height: 12,
        border: `2px solid ${color}`,
        borderRadius: '50%',
      }}/>
      <span style={{
        width: 12,
        height: 12,
        border: `2px solid ${color}`,
        borderRadius: 3,
      }}/>
    </div>
  );
}

export function PhoneFrame({ children }) {
  const fillsViewport = useFillsViewport();
  const androidShell = isAndroidShell();
  const theme = useTheme();
  // Dark themes ship a near-black cream — sniff that without threading the
  // theme name through. Works for all current palettes.
  const dark = /^#0/.test((theme.cream || '').toLowerCase());
  const shellBackground = theme.cream;

  if (fillsViewport) {
    return (
      <div className={dark ? 'bf-dark' : ''} style={{
        width: '100%',
        maxWidth: '100vw',
        height: '100dvh',
        minHeight: '100dvh',
        background: shellBackground,
        boxSizing: 'border-box',
        overflow: 'hidden',
        position: 'relative',
        '--bf-safe-top': 'env(safe-area-inset-top, 0px)',
        '--bf-safe-bottom': androidShell ? '20px' : 'env(safe-area-inset-bottom, 0px)',
        '--bf-safe-left': 'env(safe-area-inset-left, 0px)',
        '--bf-safe-right': 'env(safe-area-inset-right, 0px)',
      }}>
        <div style={{
          width: '100%',
          height: '100%',
          overflow: 'hidden',
          background: shellBackground,
          position: 'relative',
        }}>
          <AmbientLayers theme={theme} dark={dark}/>
          <div style={{ position: 'relative', zIndex: 2, height: '100%' }}>
            {children}
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className={dark ? 'bf-dark' : ''} style={{
      width: 390, maxWidth: 'calc(100vw - 24px)', height: 'min(844px, calc(100vh - 48px))',
      background: 'linear-gradient(150deg, #1a1a1f 0%, #000 60%, #0a0a0d 100%)',
      borderRadius: 50, padding: 10,
      boxShadow:
        '0 40px 80px -20px rgba(0,0,0,0.45), ' +
        '0 0 0 2px #1a1a1f inset, ' +
        '0 1px 0 rgba(255,255,255,0.12) inset',
      position: 'relative',
      // Desktop simulator mirrors Android system chrome so shared children keep
      // clear of the transparent status and navigation bars.
      '--bf-safe-top': '34px',
      '--bf-safe-bottom': '40px',
      '--bf-safe-left': '0px',
      '--bf-safe-right': '0px',
    }}>
      <div style={{
        width: '100%', height: '100%', borderRadius: 42, overflow: 'hidden',
        background: theme.cream, position: 'relative',
        boxShadow: 'inset 0 0 0 0.5px rgba(255,255,255,0.12)',
      }}>
        <AndroidStatusBar dark={dark}/>
        <AndroidNavigationBar dark={dark}/>
        <AmbientLayers theme={theme} dark={dark}/>
        <div style={{ position: 'relative', zIndex: 2, height: '100%' }}>
          {children}
        </div>
      </div>
    </div>
  );
}
