// "Gumdrop" theme registry. v3 paints each tab as its own full-bleed color
// world (peach home, mint calendar, butter ideas…) with one shared deep
// "ink" used for text, primary buttons, and the active tab. App writes the
// world + ink as CSS custom properties on the phone element, so navigating
// tabs re-tints the whole toybox at once.

export const WORLDS = {
  peach:  { bg: '#FFC8A3', deep: '#F0A271', soft: '#FFE3CD', edge: '#E2945F' },
  mint:   { bg: '#B5E6C9', deep: '#86CCA4', soft: '#DCF5E5', edge: '#74BC93' },
  butter: { bg: '#FFDE8C', deep: '#EDBD52', soft: '#FFEFC4', edge: '#DFAE41' },
  rose:   { bg: '#FFBDD1', deep: '#F18FAF', soft: '#FFDEE8', edge: '#E57F9F' },
  lilac:  { bg: '#D8C6F5', deep: '#B89DE8', soft: '#ECE2FB', edge: '#A98DDC' },
  sky:    { bg: '#B8DDF8', deep: '#88BEE8', soft: '#DDEFFC', edge: '#77AEDB' },
};

// Which world each screen lives in. Sub-screens borrow a sensible parent.
export const WORLD_BY_SCREEN = {
  onboarding: 'peach',
  home: 'peach',
  calendar: 'mint',
  ideas: 'butter',
  streaks: 'rose',
  you: 'lilac',
  detail: 'sky',
  swap: 'butter',
  plan: 'mint',
  planai: 'sky',
  special: 'rose',
  memories: 'lilac',
};

export function getWorld(screen) {
  return WORLDS[WORLD_BY_SCREEN[screen] || 'peach'];
}

// Ink flavors — settings.accent picks the deep color everything bold uses.
export const INKS = [
  { id: 'plum',      label: 'Plum',      ink: '#47264E', edge: '#2E1633' },
  { id: 'blueberry', label: 'Blueberry', ink: '#2C2C60', edge: '#1B1B41' },
  { id: 'spruce',    label: 'Spruce',    ink: '#1F4434', edge: '#122B20' },
  { id: 'cocoa',     label: 'Cocoa',     ink: '#452A1E', edge: '#2C1A11' },
];

export function getInk(id) {
  return INKS.find(i => i.id === id) || INKS[0];
}

// Fixed kind colors used by the calendar + lists — deep enough to sit as
// text on cream surfaces, independent of world and ink.
export const KIND_COLOR = {
  big:      '#E0447E',
  biweekly: '#7C5BD1',
  small:    '#2E9E6F',
  planned:  '#3E8FD0',
  special:  '#DE8F1F',
};
