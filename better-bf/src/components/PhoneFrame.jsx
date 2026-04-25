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

function AmbientLayers({ theme, dark }) {
  // Painted gradient mesh that drifts slowly behind everything. Replaces the
  // flat decorative blobs each screen used to spawn — more cohesive, more
  // atmospheric, and reacts to the live theme palette.
  return (
    <>
      <div className="bf-bloom-a" style={{
        position: 'absolute',
        top: '-22%', right: '-28%',
        width: '85%', height: '60%',
        background: `radial-gradient(closest-side, ${theme.rose}${dark ? '55' : '88'} 0%, transparent 72%)`,
        pointerEvents: 'none',
        filter: 'blur(12px)',
        zIndex: 0,
      }}/>
      <div className="bf-bloom-b" style={{
        position: 'absolute',
        top: '38%', left: '-32%',
        width: '90%', height: '55%',
        background: `radial-gradient(closest-side, ${theme.butter}${dark ? '40' : '70'} 0%, transparent 70%)`,
        pointerEvents: 'none',
        filter: 'blur(14px)',
        zIndex: 0,
      }}/>
      <div className="bf-bloom-a" style={{
        position: 'absolute',
        bottom: '-24%', right: '-16%',
        width: '70%', height: '50%',
        background: `radial-gradient(closest-side, ${theme.coral}${dark ? '32' : '4d'} 0%, transparent 70%)`,
        pointerEvents: 'none',
        filter: 'blur(18px)',
        zIndex: 0,
        animationDelay: '4s',
      }}/>
      <div className={dark ? 'bf-grain bf-grain-dark' : 'bf-grain'}/>
    </>
  );
}

export function PhoneFrame({ children }) {
  const fillsViewport = useFillsViewport();
  const androidShell = isAndroidShell();
  const theme = useTheme();
  // Dark themes ship a near-black cream — sniff that without threading the
  // theme name through. Works for all current palettes.
  const dark = /^#0/.test((theme.cream || '').toLowerCase());

  if (fillsViewport) {
    return (
      <div style={{
        width: '100%',
        maxWidth: '100vw',
        height: '100dvh',
        minHeight: '100dvh',
        background: theme.cream,
        boxSizing: 'border-box',
        overflow: 'hidden',
        position: 'relative',
        // Android native mode hides the system bars, so don't reserve empty
        // status/navigation strips. Mobile web still respects browser insets.
        '--bf-safe-top': androidShell ? '0px' : 'env(safe-area-inset-top, 0px)',
        '--bf-safe-bottom': androidShell ? '0px' : 'env(safe-area-inset-bottom, 0px)',
        '--bf-safe-left': androidShell ? '0px' : 'env(safe-area-inset-left, 0px)',
        '--bf-safe-right': androidShell ? '0px' : 'env(safe-area-inset-right, 0px)',
        paddingTop: 'var(--bf-safe-top)',
        paddingRight: 'var(--bf-safe-right)',
        paddingBottom: 'var(--bf-safe-bottom)',
        paddingLeft: 'var(--bf-safe-left)',
      }}>
        <div style={{
          width: '100%',
          height: '100%',
          overflow: 'hidden',
          background: theme.cream,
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
    <div style={{
      width: 390, maxWidth: 'calc(100vw - 24px)', height: 'min(844px, calc(100vh - 48px))',
      background: 'linear-gradient(150deg, #1a1a1f 0%, #000 60%, #0a0a0d 100%)',
      borderRadius: 50, padding: 10,
      boxShadow:
        '0 40px 80px -20px rgba(0,0,0,0.45), ' +
        '0 0 0 2px #1a1a1f inset, ' +
        '0 1px 0 rgba(255,255,255,0.12) inset',
      position: 'relative',
      // No safe-area on desktop — zero the variables so shared children don't misbehave.
      '--bf-safe-top': '0px',
      '--bf-safe-bottom': '0px',
      '--bf-safe-left': '0px',
      '--bf-safe-right': '0px',
    }}>
      <div style={{
        width: '100%', height: '100%', borderRadius: 42, overflow: 'hidden',
        background: theme.cream, position: 'relative',
        boxShadow: 'inset 0 0 0 0.5px rgba(255,255,255,0.12)',
      }}>
        {/* dynamic island */}
        <div style={{
          position: 'absolute', top: 10, left: '50%', transform: 'translateX(-50%)',
          width: 120, height: 28, background: '#000', borderRadius: 14, zIndex: 50,
          boxShadow: 'inset 0 1px 1px rgba(255,255,255,0.06), 0 1px 3px rgba(0,0,0,0.4)',
        }}/>
        <AmbientLayers theme={theme} dark={dark}/>
        <div style={{ position: 'relative', zIndex: 2, height: '100%' }}>
          {children}
        </div>
      </div>
    </div>
  );
}
