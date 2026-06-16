// Hand-drawn candy icon set. 24×24 grid, chunky 2.1 stroke, round caps —
// drawn to sit next to Lilita One without clashing. Chrome (dock, buttons,
// chips) uses these; emoji stays reserved for CONTENT (idea icons, specials,
// palette jars), so the UI reads designed instead of defaulted.

const ICONS = {
  home: (
    <>
      <path d="M4.5 10.6 12 4.4l7.5 6.2" />
      <path d="M6.2 9.6v7.6a2.3 2.3 0 0 0 2.3 2.3h7a2.3 2.3 0 0 0 2.3-2.3V9.6" />
      <path d="M9.9 19.5v-3a2.1 2.1 0 0 1 4.2 0v3" />
    </>
  ),
  calendar: (
    <>
      <rect x="3.8" y="5.2" width="16.4" height="14.6" rx="4.2" />
      <path d="M8.3 3.2v3.4M15.7 3.2v3.4M3.8 10.3h16.4" />
      <circle cx="8.7" cy="14.4" r="1.25" fill="currentColor" stroke="none" />
      <circle cx="12.6" cy="14.4" r="1.25" fill="currentColor" stroke="none" />
    </>
  ),
  bulb: (
    <>
      <path d="M12 3.7a5.7 5.7 0 0 0-3.1 10.5c.6.4 1 1 1.1 1.7l.1.9h3.8l.1-.9c.1-.7.5-1.3 1.1-1.7A5.7 5.7 0 0 0 12 3.7Z" />
      <path d="M10.3 19.9h3.4" />
    </>
  ),
  flame: (
    <path d="M8.6 14.4A2.4 2.4 0 0 0 11 12c0-1.3-.5-1.9-1-2.9C8.9 7 9.8 5.2 12 3.4c.5 2.4 1.9 4.6 3.8 6.1 1.9 1.5 2.9 3.3 2.9 5.2a6.7 6.7 0 1 1-13.4 0c0-1.1.4-2.2 1-2.9a2.4 2.4 0 0 0 2.3 2.6Z" />
  ),
  heart: (
    <path d="M12 20.2 4.9 13a4.5 4.5 0 1 1 6.4-6.4l.7.7.7-.7A4.5 4.5 0 1 1 19.1 13L12 20.2Z" />
  ),
  heartFill: (
    <path d="M12 20.2 4.9 13a4.5 4.5 0 1 1 6.4-6.4l.7.7.7-.7A4.5 4.5 0 1 1 19.1 13L12 20.2Z" fill="currentColor" />
  ),
  chevronL: <path d="M14.6 5.6 8.2 12l6.4 6.4" />,
  chevronR: <path d="M9.4 5.6 15.8 12l-6.4 6.4" />,
  caret: <path d="M6 9.3l6 5.7 6-5.7" />,
  plus: <path d="M12 5.4v13.2M5.4 12h13.2" />,
  check: <path d="M4.8 12.6l4.7 4.7L19.2 6.9" />,
  x: <path d="M6.4 6.4l11.2 11.2M17.6 6.4 6.4 17.6" />,
  undo: (
    <>
      <path d="M8.3 5.9 4.9 9.3l3.4 3.4" />
      <path d="M4.9 9.3h8.6a5.5 5.5 0 0 1 0 11h-3.2" />
    </>
  ),
  eye: (
    <>
      <path d="M3.7 12C5.6 8.2 8.6 6.3 12 6.3s6.4 1.9 8.3 5.7c-1.9 3.8-4.9 5.7-8.3 5.7S5.6 15.8 3.7 12Z" />
      <circle cx="12" cy="12" r="2.6" />
    </>
  ),
  clock: (
    <>
      <circle cx="12" cy="12" r="8" />
      <path d="M12 7.6V12l3.1 2.3" />
    </>
  ),
  tag: (
    <>
      <path d="M4.2 10.5V6a1.8 1.8 0 0 1 1.8-1.8h4.5L19.8 13a1.9 1.9 0 0 1 0 2.7l-4.1 4.1a1.9 1.9 0 0 1-2.7 0L4.2 10.5Z" />
      <circle cx="8.7" cy="8.7" r="1.4" fill="currentColor" stroke="none" />
    </>
  ),
  pin: (
    <>
      <path d="M19 10.2c0 4.9-7 10.4-7 10.4s-7-5.5-7-10.4a7 7 0 1 1 14 0Z" />
      <circle cx="12" cy="10.2" r="2.4" />
    </>
  ),
  pencil: (
    <path d="M5 19l.8-3.6L16.4 4.8a2.2 2.2 0 0 1 3.1 3.1L8.9 18.5 5 19Z" />
  ),
  wand: (
    <>
      <path d="M5 19 13.6 10.4" />
      <path d="M17 3.2l1 2.6 2.6 1-2.6 1-1 2.6-1-2.6-2.6-1 2.6-1 1-2.6Z" fill="currentColor" stroke="none" />
      <circle cx="19.6" cy="11.6" r="1.05" fill="currentColor" stroke="none" />
      <circle cx="12.2" cy="4.8" r="1.05" fill="currentColor" stroke="none" />
    </>
  ),
  sparkle: (
    <path d="M12 3.5c.4 4 1.7 6.1 6 6.7-4.3.9-5.6 3-6 7.3-.4-4.3-1.7-6.4-6-7.3 4.3-.6 5.6-2.7 6-6.7Z" />
  ),
  jar: (
    <>
      <path d="M8.2 3.8h7.6" />
      <path d="M7.9 6.2c-.9.9-1.5 2.1-1.5 3.5v7.2a2.6 2.6 0 0 0 2.6 2.6h6a2.6 2.6 0 0 0 2.6-2.6V9.7c0-1.4-.6-2.6-1.5-3.5" />
      <path d="M7 6.2h10" />
      <path d="M12 15.4 9.9 13.3a1.5 1.5 0 1 1 2.1-2.1 1.5 1.5 0 1 1 2.1 2.1L12 15.4Z" fill="currentColor" stroke="none" />
    </>
  ),
  dice: (
    <>
      <rect x="4" y="4" width="16" height="16" rx="4.6" />
      <circle cx="8.8" cy="8.8" r="1.3" fill="currentColor" stroke="none" />
      <circle cx="15.2" cy="8.8" r="1.3" fill="currentColor" stroke="none" />
      <circle cx="12" cy="12" r="1.3" fill="currentColor" stroke="none" />
      <circle cx="8.8" cy="15.2" r="1.3" fill="currentColor" stroke="none" />
      <circle cx="15.2" cy="15.2" r="1.3" fill="currentColor" stroke="none" />
    </>
  ),
  swap: (
    <>
      <path d="M5.2 8.2h11.2" />
      <path d="M13.6 5.4l2.9 2.8-2.9 2.8" />
      <path d="M18.8 15.8H7.6" />
      <path d="M10.4 13l-2.9 2.8 2.9 2.8" />
    </>
  ),
};

export function Icon({ name, size = 20, stroke = 2.1, style, className }) {
  const node = ICONS[name];
  if (!node) return null;
  return (
    <svg
      className={className}
      style={style}
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={stroke}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {node}
    </svg>
  );
}
