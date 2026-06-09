// Color palettes + theme ref shared across the app.
// `_current` is mutated by App on every render so components can grab the
// active theme via `useTheme()` without having to thread it through props.
//
// ─── Candy "Sweet on her" system ────────────────────────────────────────────
// Every palette is built by candy() so the whole app shares one structure:
// a milk background, plum ink, white clay cards, and a cast of candy accents
// (butter / mint / sky / lavender / grape). A theme only varies its primary
// hue + the soft background tint. `shadow` is the "r,g,b" used for the puffy
// clay drop shadow so cards glow in their own colour, not a generic grey.

// Shared candy accents — the supporting cast every theme draws from.
const ACCENTS = {
  butter: '#FFD45E', butterSoft: '#FFE9A6',
  mint:   '#5FD9B4', mintSoft:   '#A7ECD6',
  sky:    '#76B6FF', skySoft:    '#BFDDFF',
  lavender:'#ffaf9b', grape:     '#ffaf9b',
  rose:   '#FFB3CF',
  // Semantic danger — stable across the light palettes so "delete / reset /
  // over-limit / error" surfaces read as caution, not as another candy accent.
  danger: '#E5484D', dangerSoft: '#FCE3E4',
};

// Build a full light candy palette from a primary/warm pair.
// `plum`/`plumLight`/`ink` default to the warm candy inks; cool "for guys"
// palettes pass slate-navy inks instead. `accents` shallow-overrides the
// shared candy accents so a theme can recast the supporting cast (e.g. swap
// the pink rose + lavender for cool steel-blue + indigo) without buzzing.
function candy({ primary, primaryDeep, warm, warmDeep, milk, cream, sand, shadow, sage,
                 plum = '#4A2F40', plumLight = '#8A6779', ink = '#3A2230', accents }) {
  return {
    primary, primaryDeep,
    warm, warmDeep,
    // app background + soft surfaces
    cream: milk,                 // page background (a milk tint)
    peach: cream,                // soft surface (chips, gentle fills)
    sand,                        // ledge / hairline border colour
    // ink
    plum, plumLight, ink,
    plumBg: plum, inkBg: ink,
    // cards
    card: '#ffffff', cardElevated: '#ffffff',
    // accents
    ...ACCENTS,
    ...(accents || {}),
    sage: sage || '#46CBA3',     // "done" green (solid + gradient start)
    blush: (accents && accents.skySoft) || ACCENTS.skySoft,
    shadow,                      // r,g,b for the clay drop shadow
  };
}

export const THEMES = {
  // Default — bubblegum pink + warm coral. This is the candy identity.
  coral:  candy({ primary:'#FF5C97', primaryDeep:'#EE3D7F', warm:'#FF8A66', warmDeep:'#FF6B45',
                  milk:'#FFF4F4', cream:'#FFE7EF', sand:'#FFD9E6', shadow:'238,61,127' }),
  // Deeper magenta berry.
  berry:  candy({ primary:'#E8438F', primaryDeep:'#C72E76', warm:'#FF6FA3', warmDeep:'#F0478C',
                  milk:'#FFF2F8', cream:'#FFE2EF', sand:'#FBD0E3', shadow:'199,46,118' }),
  // Fresh mint green.
  sage:   candy({ primary:'#2FB894', primaryDeep:'#1E9A7B', warm:'#5FD9B4', warmDeep:'#39C49C',
                  milk:'#F0FBF6', cream:'#DEF5EC', sand:'#C9EEDF', shadow:'30,154,123',
                  sage:'#2FB894' }),
  // Soft sky blue.
  ocean:  candy({ primary:'#4A9EE8', primaryDeep:'#2F7FC9', warm:'#76C0FF', warmDeep:'#4FA4F2',
                  milk:'#EFF7FF', cream:'#DCEEFE', sand:'#C9E2FA', shadow:'47,127,201' }),
  // Dreamy grape purple.
  plum:   candy({ primary:'#9A6CFF', primaryDeep:'#7E4FE8', warm:'#B79BFF', warmDeep:'#9A6CFF',
                  milk:'#F6F1FF', cream:'#EBE2FF', sand:'#DDD0FB', shadow:'126,79,232' }),
  // Warm sunset coral.
  sunset: candy({ primary:'#FF7A5C', primaryDeep:'#F0512F', warm:'#FFB05E', warmDeep:'#FF9436',
                  milk:'#FFF6EE', cream:'#FFE7D6', sand:'#FBD8C2', shadow:'240,81,47' }),
  // Light/airy sky variant (kept for the "light" experiments).
  blue:   candy({ primary:'#5C9CFF', primaryDeep:'#3D7BE0', warm:'#8FE0FF', warmDeep:'#5CC8F0',
                  milk:'#F2F8FF', cream:'#E2EEFE', sand:'#CFE2FA', shadow:'61,123,224' }),
  light:  candy({ primary:'#FF5C97', primaryDeep:'#EE3D7F', warm:'#FF8A66', warmDeep:'#FF6B45',
                  milk:'#FFFFFF', cream:'#FFEDF3', sand:'#FFE0EC', shadow:'238,61,127' }),

  // ── "For guys" cool blue (light) — a deliberate masculine sibling to the
  // candy palettes: same puffy clay cards, but a confident pressed-steel
  // daylight instead of sugar. Cobalt + steel-cyan duotone, brass spark,
  // slate-navy ink, and the candy pink/lavender accents recast cool.
  cobalt: candy({
    primary:'#5e8bec', primaryDeep:'#4169cf',
    warm:'#23B4D9', warmDeep:'#0E97BC',
    milk:'#EEF3FB', cream:'#DCE7F7', sand:'#C6D6EE', shadow:'44,107,240',
    plum:'#1B2A47', plumLight:'#5E6E8C', ink:'#0E1B33',
    sage:'#2FB89A',
    accents: {
      rose:'#5E8FE0',                         // steel-blue (was candy pink)
      butter:'#EEF3FB', butterSoft:'#EEF3FB', // brass spark — small gestures
      mint:'#2FC0A6', mintSoft:'#BEEDE2',
      sky:'#4F92E8', skySoft:'#CBDDF7',
      lavender:'#6E7DEA', grape:'#4F5FD8',    // indigo — biweekly tiles
    },
  }),

  // Candy dark — deep plum-black night, bubblegum still pops as the action hue.
  dark: {
    primary:'#FF6FA8', primaryDeep:'#EE4F8C',
    warm:'#FF9D78', warmDeep:'#FF7E54',
    // surfaces — distinct tiers so cards lift off the night background.
    // (cream starts with #0 so the app-wide dark sniff /^#0/ catches it.)
    cream:'#0E0C12', ink:'#000000', inkBg:'#000000',
    card:'#221C2B', cardElevated:'#2B2436',
    plumBg:'#322A3D', sand:'#3A3144', peach:'#3A2A38',
    // text
    plum:'#F4ECF4', plumLight:'#A99CAB',
    // accents — slightly muted so they sit on dark without buzzing.
    rose:'#E48FB0', butter:'#F0C86A', butterSoft:'#5A4A30',
    mint:'#5FD0AC', mintSoft:'#2E5247', sage:'#4FC9A4',
    sky:'#7FB4F2', skySoft:'#2C4060', lavender:'#A88FE0', grape:'#9A78F0',
    blush:'#7F94B0',
    danger:'#FF7A82', dangerSoft:'rgba(255,122,130,0.18)',
    shadow:'0,0,0',
  },

  // "For guys" dark — deep navy night, electric azure pops as the action hue,
  // brass spark, steel cards. The dark counterpart to cobalt.
  // (cream starts with #0 so the app-wide dark sniff /^#0/ catches it.)
  midnight: {
    primary:'#5C9BFF', primaryDeep:'#558ae6',
    warm:'#37C6E8', warmDeep:'#1FA7CC',
    // surfaces — navy tiers so cards lift off the night sky.
    cream:'#080C16', ink:'#03060D', inkBg:'#03060D',
    card:'#121A2B', cardElevated:'#1A2438',
    plumBg:'#22304C', sand:'#2A3A59', peach:'#16203A',
    // text
    plum:'#EAF1FC', plumLight:'#8A99B8',
    // accents — cooled + dimmed so they sit on navy without buzzing.
    rose:'#6E91C8', butter:'#5ea9e6', butterSoft:'#473A22',
    mint:'#4FCBAE', mintSoft:'#1E4A41', sage:'#46C6A2',
    sky:'#6FA8F0', skySoft:'#24385A', lavender:'#8C95EC', grape:'#6E78E4',
    blush:'#5E7194',
    danger:'#FF7A82', dangerSoft:'rgba(255,122,130,0.18)',
    shadow:'0,0,0',
  },
};

export const BASE = {
  plum: '#4A2F40', plumLight: '#8A6779', ink: '#3A2230',
  plumBg: '#4A2F40', inkBg: '#3A2230',
  card: '#ffffff', cardElevated: '#ffffff',
  ...ACCENTS,
  sage: '#46CBA3',
  shadow: '238,61,127',
};

export const C = (theme) => {
  const themeObj = THEMES[theme] || THEMES.coral;
  return {
    ...BASE, ...themeObj,
    // Back-compat aliases: most screens still say `theme.coral` for the brand
    // action colour. Keep that pointing at the primary (bubblegum) so the whole
    // app recolours from one place.
    coral: themeObj.primary,
    coralDeep: themeObj.primaryDeep,
  };
};

let _current = C('coral');

export function setThemeValue(name) { _current = C(name); }
export function useTheme() { return _current; }

// A theme is "dark" when its page background (cream) is a near-black tint.
// Matches the app-wide sniff used by getGlass/PhoneFrame/TabBar so any dark
// palette (dark, midnight, …) is recognised without a name allow-list.
export function isDarkTheme(name) {
  const t = THEMES[name];
  return !!t && /^#0|^#1/.test(String(t.cream || '').toLowerCase());
}
