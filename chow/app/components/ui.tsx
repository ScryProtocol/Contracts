"use client";

import { createContext, useContext, useEffect, useId, useRef, useState, type CSSProperties, type ReactNode } from "react";
import type { Color, MascotId } from "../lib/types";
import { MASCOTS, mascotId } from "../lib/mascots";
import { withBase } from "../lib/base-path";
import { Icon } from "./icons";

/** Simmer, the stockpot: chow's own character, drawn from the original artwork. Decorative.
 *  On his own the whole pot shows; given a disc colour he sits on it, cropped like an avatar so his
 *  face still reads at 20px (week beads, cover dots, households). */
export function Simmer({ size = 64, disc, className, style }: {
  size?: number; disc?: string; className?: string; style?: CSSProperties;
}) {
  const cls = "simmer" + (disc ? " disc" : "") + (className ? " " + className : "");
  return (
    <span className={cls} aria-hidden="true" style={{ "--s": `${size}px`, ...(disc ? { "--sim": disc } : null), ...style } as CSSProperties}>
      <img src={withBase(MASCOTS.simmer.src)} alt="" draggable={false} decoding="async" />
    </span>
  );
}

/** Simmer, large, for the welcome and loading screens. He brings his own shadow. */
export function Mascot({ size = 104 }: { size?: number }) {
  return (
    <div className="mascot" aria-hidden="true">
      <Simmer size={size} />
    </div>
  );
}

/** One Simmer for a solo diner, a leaning pair for a couple, three for "everyone", on the group's colour. Decorative. */
export function Household({ people, color = "yolk", size = 44 }: {
  people: 1 | 2 | 3; color?: Color | string; size?: number;
}) {
  const fill = `var(--${color})`;
  const box: CSSProperties = { width: size, height: size };
  if (people === 1) {
    return <span className="hh" aria-hidden="true" style={box}><Simmer size={size} disc={fill} /></span>;
  }
  if (people === 2) {
    // Small enough to overlap only at the handles, so both faces show.
    const s = Math.round(size * 0.6);
    return (
      <span className="hh" aria-hidden="true" style={box}>
        <Simmer size={s} disc={fill} style={{ left: 0, transform: "rotate(-7deg)" }} />
        <Simmer size={s} disc="var(--hollow)" style={{ left: size - s, transform: "rotate(7deg)" }} />
      </span>
    );
  }
  // A little pyramid: one behind, two in front, every face clear of the others.
  const s = Math.round(size * 0.56);
  return (
    <span className="hh" aria-hidden="true" style={box}>
      <Simmer size={s} disc="var(--hollow)" style={{ left: (size - s) / 2, bottom: size - s }} />
      <Simmer size={s} disc={fill} style={{ left: 0 }} />
      <Simmer size={s} disc={`var(--${color}-soft)`} style={{ left: size - s }} />
    </span>
  );
}

/** Simmer's stockpot as a date tile, lid on and face off: weekday and day of month on the pot, in the day's colour. */
export function DateTile({ dow, dom, color, hollow = false }: { dow: string; dom: number; color: Color; hollow?: boolean }) {
  return (
    <div className={hollow ? "datetile hollow" : "datetile"} aria-hidden="true"
      style={{ "--d": `var(--${color})`, "--de": `var(--${color}-edge)` } as CSSProperties}>
      <svg className="pot" viewBox="30 44 180 180" focusable="false">
        <ellipse className="p-dark" cx="94" cy="202" rx="13" ry="8" />
        <ellipse className="p-dark" cx="146" cy="202" rx="13" ry="8" />
        <rect className="p-dark" x="34" y="116" width="30" height="18" rx="9" />
        <rect className="p-dark" x="176" y="116" width="30" height="18" rx="9" />
        <path className="p-body" d="M56 104 L184 104 L180 174 Q178 202 150 202 L90 202 Q62 202 60 174 Z" />
        <rect className="p-body" x="46" y="92" width="148" height="18" rx="9" />
        <path className="p-shine" d="M66 101 L96 101" />
        <ellipse className="p-dark" cx="120" cy="67" rx="11" ry="8" />
        <path className="p-body" d="M58 96 Q120 46 182 96 Z" />
        <path className="p-shine" d="M80 88 Q90 80 102 78" />
      </svg>
      <span className="dow">{dow}</span>
      <b className="dom">{dom}</b>
    </div>
  );
}

/** A household's character, drawn on their colour. Decorative. Unknown or missing characters show Simmer. */
export function Avatar({ mascot, color = "yolk", large = false, small = false }: { mascot?: MascotId; color?: Color; large?: boolean; small?: boolean }) {
  const cls = large ? "av lg" : small ? "av sm" : "av";
  return (
    <span className={cls} aria-hidden="true" style={{ "--c": `var(--${color})` } as CSSProperties}>
      <img className="av-art" src={withBase(MASCOTS[mascotId(mascot)].src)} alt="" draggable={false} decoding="async" />
    </span>
  );
}

/** Accent (buttons, chips) and world (cards, wells) tinted with one colour. */
export function palette(color: Color): CSSProperties {
  return {
    "--accent": `var(--${color})`,
    "--accent-soft": `var(--${color}-soft)`,
    "--accent-edge": `var(--${color}-edge)`,
    "--w-soft": `var(--${color}-soft)`,
    "--w-deep": `var(--${color})`,
  } as CSSProperties;
}
export function accentVars(color: Color): CSSProperties {
  return { "--accent": `var(--${color})`, "--accent-soft": `var(--${color}-soft)`, "--accent-edge": `var(--${color}-edge)` } as CSSProperties;
}
export function worldVars(color: Color): CSSProperties {
  return { "--w-deep": `var(--${color})`, "--w-soft": `var(--${color}-soft)`, "--w-edge": `var(--${color}-edge)` } as CSSProperties;
}

export function money(cents: number, currency: string): string {
  const whole = Math.round(cents) % 100 === 0;
  try {
    return new Intl.NumberFormat("en-GB", { style: "currency", currency, minimumFractionDigits: whole ? 0 : 2, maximumFractionDigits: 2 }).format(cents / 100);
  } catch {
    return `${(cents / 100).toFixed(2)} ${currency}`; // unknown currency code: never break a render
  }
}

export function ErrorText({ error }: { error: string }) {
  return error ? (
    <p className="err" role="alert">
      {error}
    </p>
  ) : null;
}

/** v8 segmented control: one soft accent thumb, aria-pressed buttons. */
export function Seg<T extends string>({ label, value, options, onChange, disabled = false }: {
  label: string;
  value: T | null;
  options: { value: T; label: ReactNode; disabled?: boolean; title?: string }[];
  onChange: (value: T) => void;
  disabled?: boolean;
}) {
  return (
    <div className="seg" role="group" aria-label={label}>
      {options.map((o) => (
        <button key={o.value} type="button" className={value === o.value ? "on" : undefined} aria-pressed={value === o.value}
          disabled={disabled || !!o.disabled} title={o.title} onClick={() => { if (value !== o.value) onChange(o.value); }}>
          {o.label}
        </button>
      ))}
    </div>
  );
}

// Toasts: one short line above the dock, announced through a polite live region owned by the app shell.
const ToastContext = createContext<(message: string) => void>(() => {});
export const ToastProvider = ToastContext.Provider;
export function useToast() {
  return useContext(ToastContext);
}

const FOCUSABLE =
  'a[href],area[href],button,input,select,textarea,summary,iframe,[contenteditable]:not([contenteditable="false"]),[tabindex]';

// Keyboard-reachable controls inside root, in DOM order.
function tabbables(root: HTMLElement): HTMLElement[] {
  const found = Array.from(root.querySelectorAll<HTMLElement>(FOCUSABLE)).filter(
    (el) =>
      !el.matches(":disabled") &&
      !(el instanceof HTMLInputElement && el.type === "hidden") &&
      Number(el.getAttribute("tabindex") ?? 0) >= 0 &&
      !el.closest("[hidden],[inert]"),
  );
  const shown = found.filter((el) => el.getClientRects().length > 0);
  return shown.length ? shown : found; // no layout engine (jsdom): trust the markup
}

// Open sheets, newest last. Only the top one answers Escape and traps Tab.
const openSheets: HTMLElement[] = [];
// When one sheet replaces another, the new sheet's "opener" is a button inside the old one, which is
// about to disappear. Remember the last opener that lived outside any sheet and hand focus back there.
let outsideOpener: HTMLElement | null = null;

// Bottom sheet rendered in place (inside .phone), not as a native <dialog> or a portal.
export function Sheet({ title, lead, onClose, children }: { title: string; lead?: ReactNode; onClose: () => void; children: ReactNode }) {
  const titleId = useId();
  const sheetRef = useRef<HTMLDivElement>(null);
  const headRef = useRef<HTMLDivElement>(null);
  const closeRef = useRef(onClose);
  // Read during the first render, before an autoFocus field inside the sheet can take focus.
  const [opener] = useState<Element | null>(() => {
    if (typeof document === "undefined") return null;
    const active = document.activeElement;
    if (!(active instanceof HTMLElement) || active === document.body) return null;
    if (active.closest(".sheet")) return outsideOpener; // replacing another sheet: keep the original opener
    outsideOpener = active;
    return active;
  });

  useEffect(() => {
    closeRef.current = onClose;
  });

  // Focus the first control of the content (falling back to Close) on open, and again if the
  // sheet is reused for other content, unless something inside already has focus.
  useEffect(() => {
    const sheet = sheetRef.current;
    if (!sheet || sheet.contains(document.activeElement)) return;
    const all = tabbables(sheet);
    (all.find((el) => !headRef.current?.contains(el)) ?? all[0] ?? sheet).focus({ preventScroll: true });
  }, [title]);

  useEffect(() => {
    const sheet = sheetRef.current;
    if (!sheet) return;
    openSheets.push(sheet);
    const onKey = (e: KeyboardEvent) => {
      if (openSheets[openSheets.length - 1] !== sheet || e.defaultPrevented) return;
      if (e.key === "Escape") {
        if (e.isComposing || e.keyCode === 229) return; // let an IME cancel its composition first
        e.preventDefault();
        closeRef.current();
      } else if (e.key === "Tab") {
        const all = tabbables(sheet);
        const first = all[0];
        const last = all[all.length - 1];
        const active = document.activeElement;
        if (!first || !last) {
          e.preventDefault();
          sheet.focus();
        } else if (!sheet.contains(active)) {
          e.preventDefault();
          (e.shiftKey ? last : first).focus();
        } else if (e.shiftKey && (active === first || active === sheet)) {
          e.preventDefault();
          last.focus();
        } else if (!e.shiftKey && active === last) {
          e.preventDefault();
          first.focus();
        }
      }
    };
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("keydown", onKey);
      const i = openSheets.indexOf(sheet);
      if (i >= 0) openSheets.splice(i, 1);
      // Hand focus back to whatever opened the sheet, unless the app already moved it elsewhere.
      const active = document.activeElement;
      const lost = !active || active === document.body || sheet.contains(active);
      if (lost && opener instanceof HTMLElement && opener.isConnected) opener.focus({ preventScroll: true });
    };
  }, [opener]);

  return (
    <div className="sheetWrap">
      <div className="scrim" aria-hidden="true" onClick={() => onClose()} />
      <div ref={sheetRef} className="sheet" role="dialog" aria-modal="true" aria-labelledby={titleId} tabIndex={-1}>
        <div className="grab" aria-hidden="true" />
        <div className="form">
          <div ref={headRef} className="sheet-head">
            <div className="col grow">
              <h2 className="h2" id={titleId}>{title}</h2>
              {lead ? <div className="sub">{lead}</div> : null}
            </div>
            <button type="button" className="iconbtn sm" aria-label="Close" onClick={() => onClose()}>
              <Icon name="x" size={18} stroke={2.4} />
            </button>
          </div>
          {children}
        </div>
      </div>
    </div>
  );
}
