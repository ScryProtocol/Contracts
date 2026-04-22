// Color palettes + theme ref shared across the app.
// `_current` is mutated by App on every render so components can grab the
// active theme via `useTheme()` without having to thread it through props.

export const THEMES = {
  coral:  { primary: '#FF7A5C', primaryDeep: '#E85A3D', rose: '#F8A5B8', peach: '#FFE4CC', cream: '#FFF6EC', butter: '#FFD88A', sand: '#F4E8D8' },
  berry:  { primary: '#D94A79', primaryDeep: '#B8335F', rose: '#F5B3CE', peach: '#FBD9E5', cream: '#FFF4F6', butter: '#FFD0AA', sand: '#F6E3E8' },
  sage:   { primary: '#5FA779', primaryDeep: '#478560', rose: '#E8D5A8', peach: '#F2E4C9', cream: '#F9F6EC', butter: '#F5CF7D', sand: '#EDE6D2' },
  ocean:  { primary: '#4A8FB8', primaryDeep: '#336F95', rose: '#BEDDEA', peach: '#E1EEF3', cream: '#F1F7FA', butter: 'rgb(142, 255, 167)', sand: '#DDE8ED' },
  plum:   { primary: '#8B5AA8', primaryDeep: '#6E4088', rose: '#E6CFE9', peach: '#EFE0F0', cream: '#F8F3F8', butter: '#FFCF91', sand: '#E8DDEC' },
  sunset: { primary: '#FF6B6B', primaryDeep: '#E04B4B', rose: '#FFC08A', peach: '#FFDDB0', cream: '#FFF5E8', butter: '#FFD66A', sand: '#F8E4D0' },
};

export const BASE = {
  plum: '#3D2B3D', plumLight: '#6B4F6B', ink: '#2A1F2A',
  blush: '#FFB8A8', sage: '#B8D4B8', mint: '#C9E4D3', lavender: '#D4C1E8',
};

export const C = (theme) => ({
  ...BASE, ...THEMES[theme],
  coral: THEMES[theme].primary,
  coralDeep: THEMES[theme].primaryDeep,
});

let _current = C('coral');

export function setThemeValue(name) { _current = C(name); }
export function useTheme() { return _current; }
