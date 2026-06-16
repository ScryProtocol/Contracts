// "Strawberry milk" theme registry. v4 of the gumdrop skin: the whole app
// sits on ONE milky background color (app.bg) — no more per-tab repaints.
// Tabs keep a personality through their world SLOT, but a world is now just
// a pastel accent set (tile beds, dots, blob tints), not a background.
//
// The CANDY SET (settings.palette) still re-flavors everything: it picks the
// single app color, the hairline/line tint, and pours new pastels into the
// six world slots. settings.accent picks the ACCENT — the one bright candy
// color that paints everything bold (hero, primary buttons, active tab).
// Body text is a fixed warm berry-cocoa and never changes.

export const WORLD_SLOTS = ['peach', 'mint', 'butter', 'rose', 'lilac', 'sky'];

export const PALETTES = [
  {
    id: 'gumdrop', label: 'Gumdrop', emoji: '🍬',
    blurb: 'strawberry milk + the candy rainbow',
    app: { bg: '#FFF3F6', line: '#F9DEE7', stage: '#FCE3EA' },
    shell: { stage1: '#FCE3EA', stage2: '#FCE3EA', body: '#FFF3F6' },
    worlds: {
      peach:  { bg: '#FFB48A', deep: '#FFB48A', soft: '#FFEADF', edge: '#F09B6C' },
      mint:   { bg: '#8FD9AE', deep: '#8FD9AE', soft: '#E0F5E9', edge: '#79C89B' },
      butter: { bg: '#FFD978', deep: '#FFD978', soft: '#FFF3D2', edge: '#EDC75B' },
      rose:   { bg: '#FF9FBE', deep: '#FF9FBE', soft: '#FFE4ED', edge: '#F289AC' },
      lilac:  { bg: '#C5A8F0', deep: '#C5A8F0', soft: '#F0E8FC', edge: '#B294E4' },
      sky:    { bg: '#93C8F0', deep: '#93C8F0', soft: '#E2F1FD', edge: '#7FB8E5' },
    },
  },
  {
    id: 'cottoncandy', label: 'Cotton Candy', emoji: '🍭',
    blurb: 'soft, sweet, and a little nostalgic',
    app: { bg: '#FFF1F8', line: '#F8DCEC', stage: '#FBE1EF' },
    shell: { stage1: '#FBE1EF', stage2: '#FBE1EF', body: '#FFF1F8' },
    worlds: {
      peach:  { bg: '#FF9FC4', deep: '#FF9FC4', soft: '#FFE4EF', edge: '#F189B3' },
      mint:   { bg: '#E5A4D8', deep: '#E5A4D8', soft: '#F9E4F4', edge: '#D690C7' },
      butter: { bg: '#FFB39B', deep: '#FFB39B', soft: '#FFE8E1', edge: '#F09D85' },
      rose:   { bg: '#FF8FB4', deep: '#FF8FB4', soft: '#FFE0EA', edge: '#F078A2' },
      lilac:  { bg: '#D8A3E8', deep: '#D8A3E8', soft: '#F5E5F9', edge: '#C78FD9' },
      sky:    { bg: '#BFA6EE', deep: '#BFA6EE', soft: '#EDE6FB', edge: '#AD92E1' },
    },
  },
  {
    id: 'sunset', label: 'Sunset', emoji: '🌅',
    blurb: 'golden hour, every hour',
    app: { bg: '#FFF4EA', line: '#FAE2CA', stage: '#FBE5CF' },
    shell: { stage1: '#FBE5CF', stage2: '#FBE5CF', body: '#FFF4EA' },
    worlds: {
      peach:  { bg: '#FF9F7E', deep: '#FF9F7E', soft: '#FFE4D9', edge: '#F08862' },
      mint:   { bg: '#FFCB72', deep: '#FFCB72', soft: '#FFEFD2', edge: '#EFB755' },
      butter: { bg: '#FFB066', deep: '#FFB066', soft: '#FFE7D0', edge: '#F09B4D' },
      rose:   { bg: '#FF8C9E', deep: '#FF8C9E', soft: '#FFDFE4', edge: '#F0758A' },
      lilac:  { bg: '#E89DB7', deep: '#E89DB7', soft: '#F9E3EB', edge: '#D987A4' },
      sky:    { bg: '#DCA1A8', deep: '#DCA1A8', soft: '#F6E4E6', edge: '#CB8B93' },
    },
  },
  {
    id: 'lagoon', label: 'Lagoon', emoji: '🐬',
    blurb: 'cool water, soft light',
    app: { bg: '#EFF8F5', line: '#D9ECE5', stage: '#DFEFE9' },
    shell: { stage1: '#DFEFE9', stage2: '#DFEFE9', body: '#EFF8F5' },
    worlds: {
      peach:  { bg: '#82D6BB', deep: '#82D6BB', soft: '#DDF3EB', edge: '#6CC5A9' },
      mint:   { bg: '#82C4EC', deep: '#82C4EC', soft: '#DEEFFA', edge: '#6DB3DD' },
      butter: { bg: '#E0CC86', deep: '#E0CC86', soft: '#F6EFD8', edge: '#CFBA70' },
      rose:   { bg: '#ACAAE8', deep: '#ACAAE8', soft: '#E9E8F9', edge: '#9896DA' },
      lilac:  { bg: '#96ABEE', deep: '#96ABEE', soft: '#E2E8FB', edge: '#8398E0' },
      sky:    { bg: '#74C9D3', deep: '#74C9D3', soft: '#DBF1F4', edge: '#60B8C3' },
    },
  },
  {
    id: 'matcha', label: 'Matcha', emoji: '🍵',
    blurb: 'earthy, calm, oat-milky',
    app: { bg: '#F6F4EA', line: '#E7E2CE', stage: '#EBE7D6' },
    shell: { stage1: '#EBE7D6', stage2: '#EBE7D6', body: '#F6F4EA' },
    worlds: {
      peach:  { bg: '#D8BC8E', deep: '#D8BC8E', soft: '#F3EADA', edge: '#C7AB7E' },
      mint:   { bg: '#A8BF80', deep: '#A8BF80', soft: '#E7EEDA', edge: '#97AE70' },
      butter: { bg: '#CDB970', deep: '#CDB970', soft: '#F0EAD2', edge: '#BCA860' },
      rose:   { bg: '#D49D8C', deep: '#D49D8C', soft: '#F4E5DF', edge: '#C38B7A' },
      lilac:  { bg: '#BC9DB1', deep: '#BC9DB1', soft: '#EEE3EA', edge: '#AB8CA0' },
      sky:    { bg: '#97B4BC', deep: '#97B4BC', soft: '#E2ECEE', edge: '#86A3AC' },
    },
  },
  {
    id: 'taffy', label: 'Taffy', emoji: '🫧',
    blurb: 'loud, electric, sugar-rush',
    app: { bg: '#FFFAEF', line: '#F8EACB', stage: '#FBEFD4' },
    shell: { stage1: '#FBEFD4', stage2: '#FBEFD4', body: '#FFFAEF' },
    worlds: {
      peach:  { bg: '#FF8160', deep: '#FF8160', soft: '#FFE1D7', edge: '#EF6A47' },
      mint:   { bg: '#94DC52', deep: '#94DC52', soft: '#E3F6CF', edge: '#80CB3E' },
      butter: { bg: '#FFD83F', deep: '#FFD83F', soft: '#FFF2C2', edge: '#EFC421' },
      rose:   { bg: '#FF77B2', deep: '#FF77B2', soft: '#FFDCEB', edge: '#F060A1' },
      lilac:  { bg: '#B286F0', deep: '#B286F0', soft: '#EBDFFB', edge: '#A070E4' },
      sky:    { bg: '#5FCEEC', deep: '#5FCEEC', soft: '#D8F2FA', edge: '#46BDDD' },
    },
  },
  {
    id: 'moonmilk', label: 'Moonmilk', emoji: '🌙',
    blurb: 'barely-there, milky quiet',
    app: { bg: '#FBF7F2', line: '#EFE5DB', stage: '#F2EAE1' },
    shell: { stage1: '#F2EAE1', stage2: '#F2EAE1', body: '#FBF7F2' },
    worlds: {
      peach:  { bg: '#EDC8AC', deep: '#EDC8AC', soft: '#FAEFE5', edge: '#DDB698' },
      mint:   { bg: '#BCDCC5', deep: '#BCDCC5', soft: '#EBF6EE', edge: '#A9CCB4' },
      butter: { bg: '#EDD9A8', deep: '#EDD9A8', soft: '#FAF3DF', edge: '#DCC791' },
      rose:   { bg: '#F0C0D0', deep: '#F0C0D0', soft: '#FBEDF2', edge: '#E0ACBF' },
      lilac:  { bg: '#D3C3EC', deep: '#D3C3EC', soft: '#F2EDFA', edge: '#C1AFDE' },
      sky:    { bg: '#BCD5F0', deep: '#BCD5F0', soft: '#EBF2FB', edge: '#A8C4E2' },
    },
  },
];

export function getPalette(id) {
  return PALETTES.find(p => p.id === id) || PALETTES[0];
}

// Which world slot each screen lives in. Sub-screens borrow a sensible parent.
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

export function getWorld(screen, paletteId) {
  const pal = getPalette(paletteId);
  return pal.worlds[WORLD_BY_SCREEN[screen] || 'peach'];
}

// Default-palette worlds, kept for anything that wants the classic flavors.
export const WORLDS = PALETTES[0].worlds;

// Accent flavors — settings.accent picks the one BRIGHT candy color that
// paints everything bold (hero card, primary buttons, active dock tab,
// selected calendar day). Bright, not dark: white text sits on top of it,
// body text never uses it. `edge` is the pressed/under shade.
export const INKS = [
  { id: 'plum',      label: 'Plum',      ink: '#B16CE8', edge: '#9A52D4' },
  { id: 'blueberry', label: 'Blueberry', ink: '#5E7BF7', edge: '#4763E3' },
  { id: 'cherry',    label: 'Cherry',    ink: '#FF5C8F', edge: '#EE4179' },
  { id: 'spruce',    label: 'Spruce',    ink: '#22BD8B', edge: '#13A878' },
  { id: 'cocoa',     label: 'Cocoa',     ink: '#CE8A4D', edge: '#B87639' },
  { id: 'licorice',  label: 'Licorice',  ink: '#6B5E80', edge: '#594D6D' },
];

export function getInk(id) {
  return INKS.find(i => i.id === id) || INKS[0];
}

// Fixed kind colors used by the calendar + lists — deep enough to sit as
// text on white surfaces, independent of world and accent.
export const KIND_COLOR = {
  big:      '#E0447E',
  biweekly: '#7C5BD1',
  small:    '#2E9E6F',
  planned:  '#3E8FD0',
  special:  '#DE8F1F',
};
