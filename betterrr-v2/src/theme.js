// Mochi flavors — each one retints the whole app through four CSS variables
// written onto :root by Shell (ui.jsx). Everything else derives from these.

export const FLAVORS = [
  { id: 'guava',  label: 'Guava',  emoji: '🍡', a: '#FF5C8A', b: '#FF9A62', glow: 'rgba(255, 92, 138, .38)', soft: '#FFE4EE' },
  { id: 'yuzu',   label: 'Yuzu',   emoji: '🍋', a: '#FFB13D', b: '#FF7E5C', glow: 'rgba(255, 150, 61, .38)', soft: '#FFEFD6' },
  { id: 'matcha', label: 'Matcha', emoji: '🍵', a: '#3FC98F', b: '#7FD65C', glow: 'rgba(63, 201, 143, .38)', soft: '#DDF6E8' },
  { id: 'soda',   label: 'Soda',   emoji: '🫧', a: '#4FB7FF', b: '#7C8CFF', glow: 'rgba(79, 183, 255, .38)', soft: '#DEF0FF' },
  { id: 'ube',    label: 'Ube',    emoji: '🍠', a: '#A06BFF', b: '#FF6BD6', glow: 'rgba(160, 107, 255, .38)', soft: '#EEE3FF' },
];

export function getFlavor(id) {
  return FLAVORS.find(f => f.id === id) || FLAVORS[0];
}

export function applyFlavor(id) {
  const f = getFlavor(id);
  const r = document.documentElement.style;
  r.setProperty('--acc-a', f.a);
  r.setProperty('--acc-b', f.b);
  r.setProperty('--acc-glow', f.glow);
  r.setProperty('--acc-soft', f.soft);
}

// Fixed helper hues (independent of flavor) used for kind-coding.
export const KIND = {
  big:      { hue: '#FF5C8A', soft: '#FFE4EE', emoji: '🌟', label: 'big date' },
  biweekly: { hue: '#A06BFF', soft: '#EEE3FF', emoji: '💜', label: 'date night' },
  small:    { hue: '#3FC98F', soft: '#DDF6E8', emoji: '🍬', label: 'sweet little thing' },
  special:  { hue: '#FFB13D', soft: '#FFEFD6', emoji: '🎂', label: 'special day' },
  planned:  { hue: '#4FB7FF', soft: '#DEF0FF', emoji: '📌', label: 'planned' },
};
