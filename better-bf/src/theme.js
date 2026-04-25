// Color palettes + theme ref shared across the app.
// `_current` is mutated by App on every render so components can grab the
// active theme via `useTheme()` without having to thread it through props.
//
// Themes can override any BASE key (plum/plumLight/ink/card/sage/…) to support
// dark mode. Anything left unset falls back to the BASE defaults.

export const THEMES = {
  coral:  { primary: '#FF7A5C', primaryDeep: '#E85A3D', rose: '#F8A5B8', peach: '#FFE4CC', cream: '#FFF6EC', butter: '#FFD88A', sand: '#F4E8D8' },
  berry:  { primary: '#D94A79', primaryDeep: '#B8335F', rose: '#F5B3CE', peach: '#FBD9E5', cream: '#FFF4F6', butter: '#FFD0AA', sand: '#F6E3E8' },
  sage:   { primary: '#5FA779', primaryDeep: '#478560', rose: '#E8D5A8', peach: '#F2E4C9', cream: '#F9F6EC', butter: '#F5CF7D', sand: '#EDE6D2' },
  ocean:  { primary: '#4A8FB8', primaryDeep: '#336F95', rose: '#BEDDEA', peach: '#E1EEF3', cream: '#F1F7FA', butter: 'rgb(142, 255, 167)', sand: '#DDE8ED', blush: '#a8dcff', sage: '#b8d2d4', mint: '#c9e4e3', lavender: '#D4C1E8' },
  plum:   { primary: '#8B5AA8', primaryDeep: '#6E4088', rose: '#E6CFE9', peach: '#EFE0F0', cream: '#F8F3F8', butter: '#FFCF91', sand: '#E8DDEC' },
  sunset: { primary: '#FF6B6B', primaryDeep: '#E04B4B', rose: '#FFC08A', peach: '#FFDDB0', cream: '#FFF5E8', butter: '#FFD66A', sand: '#F8E4D0' },
  dark: {
    primary: '#5e9cc5', primaryDeep: '#4f8aa5',
    rose: '#2A2327', peach: '#272a2b', cream: '#0A0A0C', butter: '#74a0c9', sand: '#26232A',
    // BASE overrides for dark mode
    plum: '#F0ECE8', plumLight: '#8A8580', ink: '#000000',
    card: '#1a1a20', cardElevated: '#1C1B22',
    blush: '#5e81a8', sage: '#5e707a', mint: '#4A6B52', lavender: '#6D5A7A',
    // Surface used for "dark hero" cards (Streaks hero, primary quick action).
    // plum is the text color in dark mode, so can't double as a dark bg.
    plumBg: '#1C1B22', inkBg: '#000000',
  },
blue:   { primary: '#4A90E2', primaryDeep: '#357ABD', rose: '#A3C0F7', peach: '#D0E4FA', cream: '#EBF5FD', butter: '#B8D4F0', sand: '#E1EBF6',
  plum: '#2b4a48', plumLight: '#4f596b', ink: '#2A1F2A', plumBg: '#A3C0F7', inkBg: '#2A1F2A',
  card: '#ffffff', cardElevated: '#ffffff', blush: '#a8dcff', sage: '#b8d1d4', mint: '#c9e4e3', lavender: '#D4C1E8', inkBg: '#2A1F2A' },
};

export const BASE = {
  plum: '#3D2B3D', plumLight: '#6B4F6B', ink: '#2A1F2A',
  plumBg: '#3D2B3D', inkBg: '#2A1F2A',
  card: '#ffffff', cardElevated: '#ffffff',
  blush: '#FFB8A8', sage: '#B8D4B8', mint: '#C9E4D3', lavender: '#D4C1E8',
};

// Layered shadow tokens — softer + more depth than the flat "0 3px 0" used
// before. Each level pairs an ambient soft drop with a tight contact shadow.
export const SHADOWS = {
  sm: '0 1px 1px rgba(38,22,38,0.04), 0 2px 6px rgba(38,22,38,0.05)',
  md: '0 1px 2px rgba(38,22,38,0.05), 0 6px 16px rgba(38,22,38,0.07)',
  lg: '0 2px 4px rgba(38,22,38,0.05), 0 12px 28px rgba(38,22,38,0.10)',
  hero: '0 4px 8px rgba(38,22,38,0.06), 0 20px 40px rgba(38,22,38,0.14)',
};

export const RADII = { sm: 12, md: 16, lg: 20, xl: 26, pill: 999 };

export const C = (theme) => {
  const themeObj = THEMES[theme] || THEMES.coral;
  return {
    ...BASE, ...themeObj,
    coral: themeObj.primary,
    coralDeep: themeObj.primaryDeep,
    shadow: SHADOWS,
    radii: RADII,
  };
};

let _current = C('coral');

export function setThemeValue(name) { _current = C(name); }
export function useTheme() { return _current; }

export function isDarkTheme(name) { return name === 'dark'; }
