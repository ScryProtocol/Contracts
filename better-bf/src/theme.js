// Color palettes + theme ref shared across the app.
// `_current` is mutated by App on every render so components can grab the
// active theme via `useTheme()` without having to thread it through props.
//
// Each theme is built around four semantic tokens:
//   bg     — page background (legacy alias: cream)
//   card   — primary card surface
//   txt    — body text color (legacy alias: plum)
//   h1     — display / heading color, usually accentDeep
//   accent / accentDeep — brand color ramp (legacy aliases: primary/coral)
// Supporting tokens (rose, peach, butter, sand, blush, sage, mint, lavender)
// are tuned per-theme so gradients/tiles feel like one palette, not warm
// pastel sameness across themes.

export const THEMES = {
  // Warm peach — original BF identity
  coral: {
    bg: '#FFF6EC', card: '#FFFFFF', cardElevated: '#FFFFFF',
    txt: '#3D2B3D', txtMute: '#6B4F6B', h1: '#E85A3D',
    accent: '#FF7A5C', accentDeep: '#E85A3D',
    rose: '#F8A5B8', peach: '#FFE4CC', butter: '#FFD88A', sand: '#F4E8D8',
    blush: '#FFB8A8', sage: '#B8D4B8', mint: '#C9E4D3', lavender: '#D4C1E8',
  },

  // Deep raspberry — wine + warm pinks, much richer text than coral
  berry: {
    bg: '#FBEFF3', card: '#FFFFFF', cardElevated: '#FFFFFF',
    txt: '#3A1428', txtMute: '#6E3450', h1: '#9C1F4E',
    accent: '#D94A79', accentDeep: '#9C1F4E',
    rose: '#F08AAE', peach: '#FBCFDD', butter: '#FFB8A0', sand: '#EFD6DE',
    blush: '#FF8FA8', sage: '#C8A0B5', mint: '#E2BFCC', lavender: '#C9A0CC',
  },

  // Bone + moss — natural, grounded, olive-leaning
  sage: {
    bg: '#F0EEE0', card: '#FBFAEE', cardElevated: '#FFFFFF',
    txt: '#1F2A1A', txtMute: '#4A5A3F', h1: '#2E5A3A',
    accent: '#5FA779', accentDeep: '#2E5A3A',
    rose: '#D9C28E', peach: '#E6DCAA', butter: '#F0CE6A', sand: '#DAD3B8',
    blush: '#C8C083', sage: '#A6C49A', mint: '#C6DCB6', lavender: '#C2BD8A',
  },

  // Coastal — icy blue page, deep navy text, no warmth in palette
  ocean: {
    bg: '#E5F0F7', card: '#FFFFFF', cardElevated: '#FFFFFF',
    txt: '#0F2A45', txtMute: '#3F627F', h1: '#1B527A',
    accent: '#4A8FB8', accentDeep: '#1B527A',
    rose: '#9CC8DC', peach: '#C7DFEC', butter: '#7ED0C6', sand: '#CFE0EA',
    blush: '#A8DCFF', sage: '#9EC6CC', mint: '#B8DDDC', lavender: '#B5C8DE',
  },

  // Royal plum — saturated lilac + violet, deep aubergine text
  plum: {
    bg: '#F2EAF5', card: '#FFFFFF', cardElevated: '#FFFFFF',
    txt: '#27123A', txtMute: '#553A6E', h1: '#5A2A82',
    accent: '#8B5AA8', accentDeep: '#5A2A82',
    rose: '#CFA8DC', peach: '#E2CCEC', butter: '#EFA8D2', sand: '#DCCBE6',
    blush: '#C098D6', sage: '#B0A8C8', mint: '#CABBDC', lavender: '#D4C1E8',
  },

  // Hot sunset — coral fading to deep rust, almost no cream
  sunset: {
    bg: '#FFEAD8', card: '#FFFFFF', cardElevated: '#FFFFFF',
    txt: '#3A1414', txtMute: '#6B3030', h1: '#B82E2E',
    accent: '#FF6B6B', accentDeep: '#B82E2E',
    rose: '#FFAA82', peach: '#FFCCA0', butter: '#FFD66A', sand: '#F5D2B8',
    blush: '#FF9876', sage: '#E0B89A', mint: '#F5D2A8', lavender: '#E0A8B5',
  },

  // Paper + ink — editorial monochrome, near-black headings
  mono: {
    bg: '#F6F4EE', card: '#FFFFFF', cardElevated: '#FFFFFF',
    txt: '#171717', txtMute: '#4A4A4A', h1: '#000000',
    accent: '#171717', accentDeep: '#000000',
    rose: '#D6D3CC', peach: '#E5E2D9', butter: '#C6C2B8', sand: '#D9D6CD',
    blush: '#C8C5BC', sage: '#B6B3AB', mint: '#CDCAC2', lavender: '#BEBAB1',
  },

  // Forest — pine green, mossy supporting palette
  forest: {
    bg: '#EBF1E5', card: '#FFFFFF', cardElevated: '#FFFFFF',
    txt: '#152A18', txtMute: '#345A35', h1: '#1F4528',
    accent: '#3A8A4A', accentDeep: '#1F4528',
    rose: '#B5D0A0', peach: '#D2E2C0', butter: '#E2D080', sand: '#D4DCC4',
    blush: '#B8D4A0', sage: '#A0C290', mint: '#BFDDB0', lavender: '#B6C8B0',
  },

  // Butter — soft golden cream + brown text, no rose anywhere
  butter: {
    bg: '#FFF4D6', card: '#FFFCEC', cardElevated: '#FFFFFF',
    txt: '#3A2A12', txtMute: '#6B5430', h1: '#A66E1A',
    accent: '#E8A630', accentDeep: '#A66E1A',
    rose: '#F0CF8A', peach: '#FBE2A8', butter: '#FFD66A', sand: '#EDDDB8',
    blush: '#F2C788', sage: '#C8B888', mint: '#E2D6A8', lavender: '#D8C898',
  },

  // True dark — kept from prior design; preserves dark-only surfaces.
  dark: {
    bg: '#0D0D10', card: '#1A1A20', cardElevated: '#1C1B22',
    txt: '#F0ECE8', txtMute: '#8A8580', h1: '#7BB5DC',
    accent: '#5E9CC5', accentDeep: '#4F8AA5',
    rose: '#00767A', peach: '#272A2B', butter: '#74A0C9', sand: '#26232A',
    blush: '#5E81A8', sage: '#00AFA7', mint: '#4A6B52', lavender: '#00AFA7',
    ink: '#000000', plumBg: '#1C1B22', inkBg: '#000000',
  },

  // Classic blue + clean white
  blue: {
    bg: '#EBF5FD', card: '#FFFFFF', cardElevated: '#FFFFFF',
    txt: '#1A2E45', txtMute: '#4F596B', h1: '#1F4D8C',
    accent: '#4A90E2', accentDeep: '#1F4D8C',
    rose: '#A3C0F7', peach: '#D0E4FA', butter: '#B8D4F0', sand: '#E1EBF6',
    plumBg: '#A3C0F7', inkBg: '#2A1F2A',
    blush: '#A8DCFF', sage: '#B8D1D4', mint: '#C9E4E3', lavender: '#D4C1E8',
  },

  // Aqua light — chilled cyan
  light: {
    bg: '#EFFAFF', card: '#F0FBFE', cardElevated: '#FFFFFF',
    txt: '#15363D', txtMute: '#4A6B70', h1: '#1C6878',
    accent: '#5CE7FF', accentDeep: '#1C6878',
    rose: '#A5EEF8', peach: '#D0F7FA', butter: '#B8D4F0', sand: '#E1EBF6',
    plumBg: '#A3C0F7', inkBg: '#2A1F2A',
    blush: '#A8DCFF', sage: '#B8D1D4', mint: '#C9E4E3', lavender: '#D4C1E8',
  },
};

// BASE provides defaults for tokens a theme may omit. The new semantic tokens
// (bg/card/txt/h1) are always present on each theme, so BASE only fills in
// historical aliases used by older components.
export const BASE = {
  plum: '#3D2B3D', plumLight: '#6B4F6B', ink: '#2A1F2A',
  plumBg: '#3D2B3D', inkBg: '#2A1F2A',
  card: '#FFFFFF', cardElevated: '#FFFFFF',
  blush: '#FFB8A8', sage: '#B8D4B8', mint: '#C9E4D3', lavender: '#D4C1E8',
};

export const C = (theme) => {
  const t = THEMES[theme] || THEMES.coral;
  const merged = { ...BASE, ...t };
  // Legacy aliases — older components read theme.cream / theme.plum / theme.coral.
  // Map them onto the new semantic tokens so we don't have to touch 18 files.
  return {
    ...merged,
    cream: t.bg ?? merged.cream ?? '#FFF6EC',
    plum: t.txt ?? merged.plum,
    plumLight: t.txtMute ?? merged.plumLight,
    primary: t.accent ?? merged.primary,
    primaryDeep: t.accentDeep ?? merged.primaryDeep,
    coral: t.accent ?? merged.primary,
    coralDeep: t.accentDeep ?? merged.primaryDeep,
  };
};

let _current = C('coral');

export function setThemeValue(name) { _current = C(name); }
export function useTheme() { return _current; }

export function isDarkTheme(name) { return name === 'dark'; }
