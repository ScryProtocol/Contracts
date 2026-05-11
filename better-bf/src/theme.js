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
    // Fucky neon: hot magenta + electric cyan + acid lime over inky violet.
    primary: '#FF2E97', primaryDeep: '#C71585',
    rose: '#00F5FF', peach: '#1A0B2E', cream: '#08070F', butter: '#D4FF00', sand: '#2B0F3D',
    // BASE overrides for dark mode
    plum: '#F8E8FF', plumLight: '#9D7BB8', ink: '#FFFFFF',
    card: '#160B22', cardElevated: '#1F0F33',
    blush: '#FF2E97', sage: '#00F5FF', mint: '#7CFC00', lavender: '#B026FF',
    // Surface used for "dark hero" cards (Streaks hero, primary quick action).
    // plum is the text color in dark mode, so can't double as a dark bg.
    plumBg: '#1F0F33', inkBg: '#08070F',
  },
blue:   { primary: '#4A90E2', primaryDeep: '#357ABD', rose: '#A3C0F7', peach: '#D0E4FA', cream: '#EBF5FD', butter: '#B8D4F0', sand: '#E1EBF6',
  plum: '#2b2b2b', plumLight: '#4f596b', ink: '#2A1F2A', plumBg: '#A3C0F7', inkBg: '#2A1F2A',
  card: '#ffffff', cardElevated: '#ffffff', blush: '#a8dcff', sage: '#b8d1d4', mint: '#c9e4e3', lavender: '#D4C1E8', inkBg: '#2A1F2A' },

light:   { cream: '#ffffff', card: '#effaff', cardElevated: '#ffffff',
  primary: '#5ce7ff', primaryDeep: '#3ac0d9', rose: '#a5eef8', peach: '#d0f7fa', butter: '#b8d4f0', sand: '#e1ebf6',
  plum: '#2b2b2b', plumLight: '#4f686b', ink: '#2A1F2A', plumBg: '#A3C0F7', inkBg: '#2A1F2A',
  blush: '#a8dcff', sage: '#b8d1d4', mint: '#c9e4e3', lavender: '#D4C1E8' },
};

export const BASE = {
  plum: '#3D2B3D', plumLight: '#6B4F6B', ink: '#2A1F2A',
  plumBg: '#3D2B3D', inkBg: '#2A1F2A',
  card: '#ffffff', cardElevated: '#ffffff',
  blush: '#FFB8A8', sage: '#B8D4B8', mint: '#C9E4D3', lavender: '#D4C1E8',
};

export const C = (theme) => {
  const themeObj = THEMES[theme] || THEMES.coral;
  return {
    ...BASE, ...themeObj,
    coral: themeObj.primary,
    coralDeep: themeObj.primaryDeep,
  };
};

let _current = C('coral');

export function setThemeValue(name) { _current = C(name); }
export function useTheme() { return _current; }

export function isDarkTheme(name) { return name === 'dark'; }
