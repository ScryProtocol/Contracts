import type { ReactNode } from "react";

// chow's own candy icon set from v8: 24px grid, round caps, ~2.1 stroke. Decorative only (aria-hidden);
// every icon button carries its own accessible label.
const PATHS = {
  bowl: <><path d="M3.8 11.2h16.4a8.2 8.2 0 0 1-16.4 0Z" /><path d="M8.7 7.8c0-1.1.9-1.5.9-2.6M12 7.8c0-1.1.9-1.5.9-2.6M15.3 7.8c0-1.1.9-1.5.9-2.6" /></>,
  coin: <><circle cx="12" cy="12" r="8" /><path d="M14.4 9.6c-.5-.8-1.4-1.2-2.4-1.2-1.4 0-2.4.7-2.4 1.8 0 2.5 4.9 1.2 4.9 3.9 0 1.1-1.1 1.9-2.5 1.9-1.1 0-2.1-.5-2.6-1.3M12 6.6v1.8M12 15.6v1.8" /></>,
  people: <><circle cx="9" cy="8.6" r="3" /><path d="M3.8 18.6c.6-3 2.7-4.7 5.2-4.7s4.6 1.7 5.2 4.7" /><circle cx="16.8" cy="9.6" r="2.3" /><path d="M15.6 14.1c2.2.1 3.9 1.6 4.5 4.5" /></>,
  user: <><circle cx="12" cy="8.6" r="3.4" /><path d="M5.4 19.4c.8-3.6 3.4-5.6 6.6-5.6s5.8 2 6.6 5.6" /></>,
  userPlus: <><circle cx="10" cy="8.6" r="3.4" /><path d="M3.4 19.4c.8-3.6 3.4-5.6 6.6-5.6 1.5 0 2.9.4 4 1.3" /><path d="M18.2 13.4v6M15.2 16.4h6" /></>,
  plate: <><circle cx="12" cy="12" r="8" /><circle cx="12" cy="12" r="4.2" /></>,
  box: <><path d="M5 9.6h14l-1.3 8.6a2 2 0 0 1-2 1.7H8.3a2 2 0 0 1-2-1.7Z" /><path d="M8.8 9.6V8a3.2 3.2 0 0 1 6.4 0v1.6" /></>,
  swap: <><path d="M5.2 8.2h11.2" /><path d="M13.6 5.4l2.9 2.8-2.9 2.8" /><path d="M18.8 15.8H7.6" /><path d="M10.4 13l-2.9 2.8 2.9 2.8" /></>,
  chevronL: <path d="M14.6 5.6 8.2 12l6.4 6.4" />,
  chevronR: <path d="M9.4 5.6 15.8 12l-6.4 6.4" />,
  chevronU: <path d="M5.6 14.6 12 8.2l6.4 6.4" />,
  chevronD: <path d="M5.6 9.4 12 15.8l6.4-6.4" />,
  plus: <path d="M12 5.4v13.2M5.4 12h13.2" />,
  minus: <path d="M5.4 12h13.2" />,
  check: <path d="M4.8 12.6l4.7 4.7L19.2 6.9" />,
  x: <path d="M6.4 6.4l11.2 11.2M17.6 6.4 6.4 17.6" />,
  arrow: <path d="M5 12h13.2M13.4 7l5 5-5 5" />,
  globe: <><circle cx="12" cy="12" r="8" /><path d="M4 12h16M12 4c2.2 2.3 3.2 5 3.2 8s-1 5.7-3.2 8c-2.2-2.3-3.2-5-3.2-8s1-5.7 3.2-8Z" /></>,
  chat: <path d="M5.3 5.4h13.4a2.5 2.5 0 0 1 2.5 2.5v7.1a2.5 2.5 0 0 1-2.5 2.5h-6.4l-4.4 3.2v-3.2H5.3A2.5 2.5 0 0 1 2.8 15V7.9a2.5 2.5 0 0 1 2.5-2.5Z" />,
  send: <><path d="M4.6 11.8 19.4 4.9l-5.5 14.5-2.7-6-6.6-1.6Z" /><path d="m11.2 13.4 3.6-3.6" /></>,
  menu: <><rect x="5" y="3.8" width="14" height="16.4" rx="3" /><path d="M8.6 8.4h6.8M8.6 12h6.8M8.6 15.6h4.2" /></>,
  ticket: <><path d="M4 7.6a2.2 2.2 0 0 1 2.2-2.2h11.6A2.2 2.2 0 0 1 20 7.6v2a2.4 2.4 0 0 0 0 4.8v2a2.2 2.2 0 0 1-2.2 2.2H6.2A2.2 2.2 0 0 1 4 16.4v-2a2.4 2.4 0 0 0 0-4.8Z" /><path d="M14.6 6.6v1.6M14.6 11.2v1.6M14.6 15.8v1.6" /></>,
  mail: <><rect x="3.8" y="5.6" width="16.4" height="12.8" rx="3" /><path d="m4.6 7.4 7.4 5.4 7.4-5.4" /></>,
  heart: <path d="M12 20.2 4.9 13a4.5 4.5 0 1 1 6.4-6.4l.7.7.7-.7A4.5 4.5 0 1 1 19.1 13L12 20.2Z" />,
  star: <path d="m12 4.4 2.3 4.8 5.2.7-3.8 3.7.9 5.2-4.6-2.5-4.6 2.5.9-5.2-3.8-3.7 5.2-.7Z" />,
  calAdd: <><rect x="3.8" y="5.2" width="16.4" height="14.6" rx="4.2" /><path d="M8.3 3.2v3.4M15.7 3.2v3.4M3.8 10.3h16.4" /><path d="M12 12.7v4.4M9.8 14.9h4.4" /></>,
  copy: <><rect x="8.6" y="8.6" width="11" height="11" rx="3.2" /><path d="M15.4 8.6V7a2.4 2.4 0 0 0-2.4-2.4H7A2.4 2.4 0 0 0 4.6 7v6A2.4 2.4 0 0 0 7 15.4h1.6" /></>,
  map: <><path d="M9 5.2 4.6 7v11.8L9 17l6 2 4.4-1.8V5.4L15 7.2 9 5.2Z" /><path d="M9 5.2V17M15 7.2V19" /></>,
  search: <><circle cx="11" cy="11" r="6.2" /><path d="m15.6 15.6 4 4" /></>,
  locate: <><circle cx="12" cy="12" r="6.4" /><circle cx="12" cy="12" r="2" /><path d="M12 2.8v2.6M12 18.6v2.6M2.8 12h2.6M18.6 12h2.6" /></>,
  frame: <path d="M4.6 9.2V7a2.4 2.4 0 0 1 2.4-2.4h2.2M14.8 4.6H17A2.4 2.4 0 0 1 19.4 7v2.2M19.4 14.8V17a2.4 2.4 0 0 1-2.4 2.4h-2.2M9.2 19.4H7A2.4 2.4 0 0 1 4.6 17v-2.2" />,
  home: <><path d="M4.6 10.4 12 4.4l7.4 6v8.2a1.8 1.8 0 0 1-1.8 1.8H6.4a1.8 1.8 0 0 1-1.8-1.8Z" /><path d="M9.8 20.4v-5.2h4.4v5.2" /></>,
  lock: <><rect x="5.4" y="10.4" width="13.2" height="9.6" rx="3" /><path d="M8.6 10.4V8a3.4 3.4 0 0 1 6.8 0v2.4" /></>,
  logout: <><path d="M14 4.8H7.4a2 2 0 0 0-2 2v10.4a2 2 0 0 0 2 2H14" /><path d="M10.6 12h9M16.6 8.6 20 12l-3.4 3.4" /></>,
  share: <><path d="M12 4.4v10.4M8.4 8 12 4.4 15.6 8" /><path d="M6.6 11.6v6a2 2 0 0 0 2 2h6.8a2 2 0 0 0 2-2v-6" /></>,
  clock: <><circle cx="12" cy="12" r="8" /><path d="M12 7.6V12l3 2" /></>,
  refresh: <><path d="M19.2 8.6A7.6 7.6 0 0 0 5.4 9.4M4.8 15.4a7.6 7.6 0 0 0 13.8.8" /><path d="M19.6 4.6v4.2h-4.2M4.4 19.4v-4.2h4.2" /></>,
  edit: <><path d="M5 19h3.6L18.4 9.2a2.5 2.5 0 0 0-3.6-3.6L5 15.4Z" /><path d="m13.4 7 3.6 3.6" /></>,
  crown: <path d="M4.6 8.4 8.6 12 12 6.4 15.4 12l4-3.6-1.6 9.4H6.2Z" />,
  info: <><circle cx="12" cy="12" r="8" /><path d="M12 11v5M12 8h.01" /></>,
  bell: <><path d="M6.4 16.6V11a5.6 5.6 0 0 1 11.2 0v5.6l1.6 1.6H4.8Z" /><path d="M10 20.4a2.2 2.2 0 0 0 4 0" /></>,
  flag: <><path d="M6.4 20.4V4.8" /><path d="M6.4 5.6c3.8-2.2 6.8 2 11.4-.2v8c-4.6 2.2-7.6-2-11.4.2" /></>,
  book: <><path d="M12 6.8C10.4 5.6 8.4 5 5.8 5a1 1 0 0 0-1 1v10.8a1 1 0 0 0 1 1c2.6 0 4.6.6 6.2 1.8 1.6-1.2 3.6-1.8 6.2-1.8a1 1 0 0 0 1-1V6a1 1 0 0 0-1-1c-2.6 0-4.6.6-6.2 1.8Z" /><path d="M12 6.8v12.8" /></>,
  print: <><path d="M7.4 9V4.8h9.2V9" /><rect x="4" y="9" width="16" height="8.2" rx="2.6" /><path d="M7.4 14.2h9.2v5.2H7.4Z" /></>,
} satisfies Record<string, ReactNode>;

export type IconName = keyof typeof PATHS;

export function Icon({ name, size = 20, stroke = 2.1 }: { name: IconName; size?: number; stroke?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={stroke}
      strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
      {PATHS[name]}
    </svg>
  );
}

export default Icon;
