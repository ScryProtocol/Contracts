// Accent registry. The whole app paints from three CSS custom properties
// (--acc-a, --acc-b, --acc-glow) that App writes onto the phone element, so
// switching accents re-tints every gradient, glow, and chip at once.

export const ACCENTS = [
  { id: 'raspberry', label: 'Raspberry', a: '#FF4D8D', b: '#FF9D6B', glow: '255, 77, 141' },
  { id: 'mint',      label: 'Matcha',    a: '#5BE7C0', b: '#6FC8FF', glow: '91, 231, 192' },
  { id: 'lilac',     label: 'Taro',      a: '#B79CFF', b: '#FF8AC2', glow: '183, 156, 255' },
  { id: 'sky',       label: 'Soda',      a: '#6FC8FF', b: '#9FF0D8', glow: '111, 200, 255' },
  { id: 'butter',    label: 'Honey',     a: '#FFD66B', b: '#FF9D6B', glow: '255, 214, 107' },
];

export function getAccent(id) {
  return ACCENTS.find(a => a.id === id) || ACCENTS[0];
}

// Mood registry. App toggles body.light; styles.css holds the palettes.
export const THEMES = [
  { id: 'dark',  label: 'Glowberry', emoji: '🌙' },
  { id: 'light', label: 'Sorbet',    emoji: '🍧' },
];

// Fixed kind colors used by the calendar + lists, independent of accent.
export const KIND_COLOR = {
  big:      '#FF4D8D',
  biweekly: '#B79CFF',
  small:    '#5BE7C0',
  planned:  '#6FC8FF',
  special:  '#FFD66B',
};
