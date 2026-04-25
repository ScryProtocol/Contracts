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

export function PhoneFrame({ children }) {
  const fillsViewport = useFillsViewport();
  const androidShell = isAndroidShell();
  const theme = useTheme();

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
          {children}
        </div>
      </div>
    );
  }

  return (
    <div style={{
      width: 390, maxWidth: 'calc(100vw - 24px)', height: 'min(844px, calc(100vh - 48px))',
      background: 'linear-gradient(160deg, #1a1a20 0%, #000 60%, #0a0a0c 100%)',
      borderRadius: 52, padding: 11,
      boxShadow: `
        0 1px 2px rgba(255,255,255,0.05) inset,
        0 -1px 2px rgba(0,0,0,0.5) inset,
        0 0 0 1.5px #2a2a32,
        0 30px 70px rgba(0,0,0,0.35),
        0 12px 32px rgba(0,0,0,0.22)
      `,
      position: 'relative',
      '--bf-safe-top': '0px',
      '--bf-safe-bottom': '0px',
      '--bf-safe-left': '0px',
      '--bf-safe-right': '0px',
    }}>
      <div style={{
        width: '100%', height: '100%', borderRadius: 42, overflow: 'hidden',
        background: theme.cream, position: 'relative',
        boxShadow: '0 0 0 2px #050507 inset, 0 0 0 3px #1a1a20 inset',
      }}>
        {/* dynamic island */}
        <div style={{
          position: 'absolute', top: 10, left: '50%', transform: 'translateX(-50%)',
          width: 120, height: 30, background: '#000', borderRadius: 15, zIndex: 50,
          boxShadow: '0 1px 2px rgba(255,255,255,0.06) inset, 0 0 0 0.5px #1a1a20',
        }}/>
        {children}
      </div>
    </div>
  );
}
