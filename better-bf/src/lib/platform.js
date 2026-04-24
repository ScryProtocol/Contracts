import { useEffect, useState } from 'react';

export function isNativeShell() {
  if (typeof window === 'undefined') return false;
  const capacitor = window.Capacitor;
  if (capacitor?.isNativePlatform?.()) return true;
  return window.location?.protocol === 'capacitor:';
}

export function nativePlatform() {
  if (typeof window === 'undefined') return 'web';

  const capacitorPlatform = window.Capacitor?.getPlatform?.();
  if (capacitorPlatform) return capacitorPlatform;

  if (window.location?.protocol === 'capacitor:' && /Android/i.test(window.navigator?.userAgent || '')) {
    return 'android';
  }

  return 'web';
}

export function isAndroidShell() {
  return isNativeShell() && nativePlatform() === 'android';
}

// Portrait phones OR landscape phones (short viewport). Tablets / desktop
// keep the phone-frame look.
const MOBILE_VIEWPORT_QUERY = '(max-width: 500px), (max-height: 500px) and (orientation: landscape)';

export function isMobileViewport() {
  if (typeof window === 'undefined' || !window.matchMedia) return false;
  return window.matchMedia(MOBILE_VIEWPORT_QUERY).matches;
}

export function useIsMobileViewport() {
  const [matches, setMatches] = useState(isMobileViewport);
  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return;
    const mql = window.matchMedia(MOBILE_VIEWPORT_QUERY);
    const onChange = (e) => setMatches(e.matches);
    if (mql.addEventListener) mql.addEventListener('change', onChange);
    else mql.addListener(onChange);
    return () => {
      if (mql.removeEventListener) mql.removeEventListener('change', onChange);
      else mql.removeListener(onChange);
    };
  }, []);
  return matches;
}

export function useFillsViewport() {
  const isMobile = useIsMobileViewport();
  return isNativeShell() || isMobile;
}
