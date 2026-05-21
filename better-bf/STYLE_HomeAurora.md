# HomeAurora — Style Spec

**Aurora Glass.** A premium, ethereal home surface where vibrant color fields bloom behind translucent frosted cards. The aesthetic is *modern app design*: editorial typography, soft luminous color, generous radii, and depth built from blur — not from heavy shadow or hard borders.

---

## 1. Design Intent

| | |
|---|---|
| **Mood** | Ethereal · luxurious · soft-modern · romantic-but-disciplined |
| **One-liner** | "Frosted glass floating over an aurora sky." |
| **What you should feel** | Calm, cared-for, pulled forward into the day |
| **What we never feel like** | Hard SaaS · neon-tech · brutalist · flat material · iOS-default |

The screen is a vertical scroll of glass cards layered over four large, blurred color blobs that drift behind the entire surface. Movement is *implied*, not animated heavily — the depth does the work.

---

## 2. Color System

### Palette (active = `coral` theme)
```
coral        #FF7A5C   primary, action, today, big-date hero
coralDeep    #E85A3D   gradient pair / accent text on light
rose         #F8A5B8   biweekly tier, soft accents
peach        #FFE4CC   memory thumbnails, soft fields
butter       #FFD88A   small-gesture tier, special-event chip
cream        #FFF6EC   page base
sand         #F4E8D8   neutral surfaces
sage         #B8D4B8   completion / done state
mint         #C9E4D3   aurora blob (cool corner)
lavender     #D4C1E8   aurora blob (purple corner)
plum         #3D2B3D   primary text
plumLight    #6B4F6B   secondary / meta text
```

### Aurora Background — the signature layer
Four blurred circles, each `filter: blur(70–80px)` and `opacity 0.45–0.60`, positioned to bleed off-screen at corners:

| Blob | Position | Size | Color | Opacity |
|---|---|---|---|---|
| 1 | top -80, left -60 | 360 | `coral` | 0.55 |
| 2 | top 200, right -90 | 320 | `butter` | 0.60 |
| 3 | top 540, left -40 | 300 | `lavender` (fallback `rose`) | 0.55 |
| 4 | top 900, right -50 | 320 | `mint` | 0.45 |

The blobs are absolutely positioned inside a `pointer-events: none` container at `zIndex: 0`. Every interactive element sits at `zIndex: 2`.

### Theme adaptation
Dark mode swaps `cream → #0d0d10`, `plum → #F0ECE8`, blob colors to muted teals. The glass formula stays — only the alpha base shifts (see §3).

---

## 3. The Glass Token

The core surface primitive. Every card on the screen extends this object.

```js
const glass = {
  background: 'rgba(255,255,255,0.55)',
  backdropFilter: 'blur(18px) saturate(140%)',
  WebkitBackdropFilter: 'blur(18px) saturate(140%)',
  border: '1px solid rgba(255,255,255,0.6)',
  borderRadius: 24,
  boxShadow: '0 8px 32px -10px rgba(60,30,80,0.18), inset 0 1px 0 rgba(255,255,255,0.7)',
};
```

Notes:
- The *inset* highlight (`inset 0 1px 0 rgba(255,255,255,0.7)`) is what makes glass read as glass. Never drop it.
- Saturate 140% is non-negotiable — it's what lets the aurora colors push through with luminance instead of going muddy.
- For dark mode: `background: rgba(20,20,28,0.55)`, border `rgba(255,255,255,0.08)`, drop the inset highlight to `rgba(255,255,255,0.05)`.

### Glass variants
| Variant | When | Override |
|---|---|---|
| **Default glass** | List rows, week strip, special chip, memories | base token |
| **Hero glass** | Today card | add `linear-gradient(150deg, rgba(255,255,255,0.7), rgba(255,255,255,0.4))` over background, with internal radial bloom |
| **Pill glass** | Streak chip | `borderRadius: 999`, padding 10×14 |
| **Solid hero** | Big-date card | NOT glass — solid coral gradient with internal soft white bloom |

---

## 4. Typography

Two voices, used with discipline.

### Display — `"DM Serif Display", serif`
- Italic-capable serif with high contrast and warmth
- Used for: greeting names, card titles, day numbers, hero copy, section headings
- Sizes: 16 (week dot day) · 17 (list title) · 18 (special title, empty title) · 22 (section H3) · 26 (greeting) · 28 (big-date) · 30 (today hero)
- Line-height: **1.05–1.15** — tight. Display copy hugs itself.
- Italic + gradient text-clip on the partner name is a signature move:
  ```js
  fontStyle: 'italic',
  backgroundImage: `linear-gradient(110deg, ${coral}, ${coralDeep})`,
  WebkitBackgroundClip: 'text',
  color: 'transparent'
  ```

### Body / UI — `Nunito`
- Rounded humanist sans, paired against the serif for a warm modern feel
- Used for: meta labels, button labels, body copy, counts, blurbs
- Weight stack: `600` body · `700` counters · `800` labels & buttons · `900` icon-button glyphs
- Sizes: 9 (week dot label) · 9.5–10 (kicker labels) · 11 (greeting kicker) · 12–12.5 (counts, secondary) · 13–13.5 (body, buttons)
- **Letter-spacing 1.0–1.6 + uppercase + weight 800** is the kicker formula. Use it everywhere a small label sits above a serif title.

### Pairing rules
1. Never stack two serif lines back-to-back. Always: `Nunito kicker → Serif title → Nunito body`.
2. Serif gets color `plum`. Kicker gets `coralDeep` or `plumLight`. Body gets `plumLight`.
3. Strikethrough on serif when `done` — also drop opacity to 0.6.

---

## 5. Spacing & Rhythm

| Token | px | Usage |
|---|---|---|
| `--gap-xs` | 4–6 | inline icon gaps, dot indicators |
| `--gap-sm` | 8–10 | button group, list-row internal gaps, card stack |
| `--gap-md` | 12–14 | card padding (compact), avatar↔text |
| `--gap-lg` | 20–22 | screen padding, hero card padding |
| `--gap-xl` | 24+ | section breaks |

### Vertical rhythm
- Top breathing space: a `30px` spacer above the header (no status bar collision)
- Between major blocks: `padding-top: 14–24px`
- The screen ends with `calc(120px + var(--bf-safe-bottom))` to clear the tab bar

### Border radii
| Element | Radius |
|---|---|
| Card | **24** |
| Pill / chip | **999** |
| Day-cell highlight | 14 |
| Item icon tile | 16 |
| Special-event icon tile | 14 |
| Big-date hero | 28 (one notch larger — it's the showstopper) |
| Memory thumbnail | 14 |
| Round check button | 18 (= half of 36) |

Radii get **larger** as importance grows. The 28 on the big-date card is the only place that breaks the 24 baseline — and that's intentional.

---

## 6. Components

### 6.1 Header
```
[ Avatar 48 ]  GOOD MORNING            [ 🔥 7 ]  ← pill glass, clickable → streaks
              with Partner            
              ────────                 
              (italic + coral gradient)
```
- Avatar: 48px circle, initial fallback
- Greeting kicker: Nunito 11 / 800 / uppercase / `letter-spacing: 1.6` / `plumLight`
- "with [Name]": DM Serif 26 / `plum`, partner name italic + gradient text
- Streak pill: glass token + `borderRadius: 999`, fire emoji + serif number

### 6.2 Today Hero
The first card. Largest type on the screen.
- Glass + extra `linear-gradient(150deg, rgba(255,255,255,0.7), rgba(255,255,255,0.4))` for extra luminance
- Internal radial bloom: `140×140` circle, top-right, `radial-gradient(circle, ${coral}88, transparent 65%)`, blurred 20px
- Kicker: `TODAY · TUE MAY 12` — Nunito 10.5 / 800 / `coralDeep`
- Title: serif 30, plum, line-height 1.05
- Two CTAs:
  - **Primary**: gradient pill `coral → coralDeep`, white text, shadow `0 8px 20px -6px ${coral}aa`
  - **Secondary**: glass pill, plum text

### 6.3 Special Countdown Chip
Single-row glass card, only shown if a special event is within 90 days.
- Left: 48×48 tile with `linear-gradient(135deg, butter, rose)`
- Middle: kicker (`3 DAYS OUT` / `TODAY` / `TOMORROW`) + serif title
- Right: large italic serif number + tiny "d" suffix in Nunito 800

### 6.4 Week Strip
Glass card containing 7 equal-flex day cells. Today's cell highlights with a `linear-gradient(160deg, coral, coralDeep)` fill, white text, radius 14.
- Day label: Nunito 9 / 800 / uppercase / `letter-spacing: 0.6`
- Date number: serif 16
- Status dot (6×6, radius 3): `sage` if all done · `coral` if scheduled · white if today+scheduled · transparent if empty

### 6.5 Schedule List Row
Glass row, 12×14 padding.
```
[ 50px gradient tile w/ icon ]  KICKER · DAY        [ ✓ 36 ]
                                Serif title
```
- Tile gradient by kind:
  - `done` → `sage → mint`
  - `big` → `coral → coralDeep`
  - `biweekly` → `rose → coral`
  - `small` → `butter → peach`
  - All tiles get `boxShadow: inset 0 1px 0 rgba(255,255,255,0.4)` (tiny inner highlight)
- Right check button: 36 circle, white-glass when undone, solid `sage` when done. `e.stopPropagation()` on click.
- `missed` rows: opacity 0.55. `done` rows: title strikethrough + opacity 0.6.

### 6.6 Big-Date Hero (solid, not glass)
Only card on the screen that breaks the glass language. Solid coral.
- `linear-gradient(140deg, coral, coralDeep)`, white text
- Radius **28**
- Drop shadow: `0 20px 50px -16px ${coral}cc` — large, soft, brand-tinted
- Internal bloom: 200×200 white circle, top-right, `rgba(255,255,255,0.18)`, blurred 30px
- Kicker `MONTHLY BIG DATE · IN 12 DAYS` over serif 28 title over Nunito 13.5 blurb

### 6.7 Memories Carousel
Horizontal scroll, glass cards, `min-width: 150`, `gap: 10`.
- Top: 80px tall thumbnail, radius 14, `linear-gradient(135deg, peach, rose)`, big emoji centered
- Date kicker (uppercase Nunito 9.5)
- Title (Nunito 12.5 / 800, plum, line-height 1.2)
- "See all →" link in coral, Nunito 12.5 / 800

### 6.8 Empty State Card
Glass card with a single emoji (32px), serif 18 title, Nunito 12.5 subtext. No illustrations — the aurora background carries the warmth.

---

## 7. Motion & Interaction

The Aurora aesthetic is *quietly alive*. Avoid bouncy springs and big movement.

### Reveal
- On mount: stagger cards top-to-bottom, 60ms apart, `opacity 0 → 1 + translateY(8px → 0)`, `cubic-bezier(0.22, 1, 0.36, 1)`, 420ms.
- Aurora blobs drift slowly: 30s+ ease-in-out infinite, ±20px translate. CSS-only.

### Hover / press
- Cards: `transform: translateY(-1px)` + shadow deepens slightly (`0 12px 36px -10px rgba(60,30,80,0.22)`). 180ms.
- Pills/buttons: scale to `0.97` on `:active`, 120ms.
- The check button: when toggled to done, brief scale 1 → 1.15 → 1, 220ms; sage fill cross-fades.

### What we never do
- No card flips, no 3D tilts, no sliding sheets that override the scroll
- No skeuomorphic shimmer
- No global page transitions on internal nav — the aurora persists, only inner content swaps

---

## 8. Iconography & Imagery

- Emoji are first-class. They sit inside gradient tiles and carry category meaning.
- Where a vector icon is needed, use a thin (1.5px), rounded-stroke set. Color = `plum` or `plumLight`.
- No photography on this screen. The blobs + emoji + gradient tiles are the visual content.

---

## 9. Accessibility

- Body text minimum 12.5px Nunito 600 on glass — verified contrast ≥ 4.5:1 against worst-case blob crossover (test against `coral` blob area).
- All glass cards must remain readable when the aurora is fully active. If contrast drops, raise glass `background` alpha from 0.55 → 0.7, never thin out the type.
- Today's gradient cell uses white on `coralDeep` — tested AA.
- Tap targets: minimum 36×36 (check button is exactly 36).
- Respect `prefers-reduced-motion`: freeze blob drift, skip stagger reveal, keep press feedback.
- `backdropFilter` not supported → fall back to `background: rgba(255,255,255,0.85)` (solid-ish). Detect via `@supports (backdrop-filter: blur(1px))`.

---

## 10. Implementation Notes

### Layering
```
zIndex 0  → aurora blob container (pointer-events: none)
zIndex 2  → all content
```
No `zIndex 1` — the blobs and content live on opposite sides of a deliberate gap.

### Performance
- `backdrop-filter` is the most expensive thing on screen. Limit total glass surfaces visible at once to ~8.
- The four blobs use `transform: translate3d` for compositor promotion; do NOT animate `top/left`.
- Memories carousel: `overflow-x: auto` only, never CSS scroll-snap (feels too rigid for the aesthetic).

### Don't
- Don't add hard `1px solid` borders in `plum` — kills the glass effect.
- Don't put solid backgrounds on more than one card per scroll viewport (only big-date hero is solid).
- Don't tighten `borderRadius` below 14 anywhere. Sharp corners break the language.
- Don't introduce a third typeface. DM Serif Display + Nunito only.
- Don't put text directly on the cream background without a glass card — it looks abandoned.

---

## 11. Quick Reference

```js
// Glass token
const glass = {
  background: 'rgba(255,255,255,0.55)',
  backdropFilter: 'blur(18px) saturate(140%)',
  border: '1px solid rgba(255,255,255,0.6)',
  borderRadius: 24,
  boxShadow: '0 8px 32px -10px rgba(60,30,80,0.18), inset 0 1px 0 rgba(255,255,255,0.7)',
};

// Kicker
{ fontFamily: 'Nunito', fontSize: 11, fontWeight: 800,
  textTransform: 'uppercase', letterSpacing: 1.6, color: theme.plumLight }

// Display title
{ fontFamily: '"DM Serif Display", serif', fontSize: 26,
  color: theme.plum, lineHeight: 1.05 }

// Primary CTA
{ background: `linear-gradient(135deg, ${coral}, ${coralDeep})`,
  color: '#fff', padding: '11px 18px', borderRadius: 999,
  boxShadow: `0 8px 20px -6px ${coral}aa`,
  fontFamily: 'Nunito', fontWeight: 800 }
```

---

The aurora isn't decoration — it's the room the cards live in. Everything else follows from that.
