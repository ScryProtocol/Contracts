"use client";

import { useCallback, useEffect, useId, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import type { DinnerRecipe } from "../lib/types";
import { clockText, stepTimers, type StepTimer } from "../lib/recipe-book";
import { Icon } from "./icons";
import { plural } from "./kit";

/* ---------- timers: started from a step's own words, counting down wherever the cook has got to ---------- */

/** A timer the cook started: which step asked for it, how long it runs and when it ends. `done` once it has rung. */
export type CookTimer = { id: number; step: number; seconds: number; label: string; endsAt: number; done: boolean };

type AudioWindow = Window & { webkitAudioContext?: typeof AudioContext };

/**
 * The kitchen timers of one recipe being cooked. They count down against the clock, not in ticks, so one that ran
 * while the phone slept is right when it wakes. A timer that ends rings (three soft notes, and a buzz where the device
 * has one) and says so in `rang`, for a live region to announce. Sound is set up on the tap that starts the first
 * timer, which is the only moment a browser lets a page make any.
 */
export function useCookTimers() {
  const [timers, setTimers] = useState<CookTimer[]>([]);
  const [now, setNow] = useState(0);
  const [rang, setRang] = useState("");
  const live = useRef<CookTimer[]>([]);
  const lastId = useRef(0);
  const audio = useRef<AudioContext | null>(null);

  useEffect(() => { live.current = timers; }, [timers]);

  const ring = useCallback(() => {
    try { navigator.vibrate?.([220, 120, 220, 120, 420]); } catch { /* no buzzer here */ }
    const ctx = audio.current;
    if (!ctx) return;
    try {
      [0, 0.28, 0.56].forEach((at, k) => {
        const tone = ctx.createOscillator(), level = ctx.createGain();
        tone.type = "sine";
        tone.frequency.value = k === 2 ? 880 : 660;
        level.gain.setValueAtTime(0.0001, ctx.currentTime + at);
        level.gain.exponentialRampToValueAtTime(0.25, ctx.currentTime + at + 0.02);
        level.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + at + 0.24);
        tone.connect(level).connect(ctx.destination);
        tone.start(ctx.currentTime + at);
        tone.stop(ctx.currentTime + at + 0.26);
      });
    } catch { /* sound is a nicety: the timer still says it's done */ }
  }, []);

  const running = timers.some((t) => !t.done);
  useEffect(() => {
    if (!running) return;
    const tick = () => {
      const at = Date.now();
      setNow(at);
      const ended = live.current.filter((t) => !t.done && t.endsAt <= at);
      if (!ended.length) return;
      ring();
      setRang(ended.map((t) => `The ${t.label} timer for step ${t.step + 1} is done.`).join(" "));
      setTimers((all) => all.map((t) => (ended.some((e) => e.id === t.id) ? { ...t, done: true } : t)));
    };
    const every = window.setInterval(tick, 250);
    // Back from the background, where intervals are held: catch up at once.
    document.addEventListener("visibilitychange", tick);
    return () => { window.clearInterval(every); document.removeEventListener("visibilitychange", tick); };
  }, [running, ring]);

  const start = useCallback((step: number, timer: StepTimer) => {
    if (!audio.current) {
      try {
        const Ctx = window.AudioContext ?? (window as AudioWindow).webkitAudioContext;
        audio.current = Ctx ? new Ctx() : null;
      } catch { audio.current = null; }
    }
    void audio.current?.resume().catch(() => {});
    const at = Date.now();
    setNow(at);
    setRang("");
    setTimers((all) => [...all, { id: ++lastId.current, step, seconds: timer.seconds, label: timer.label, endsAt: at + timer.seconds * 1000, done: false }]);
  }, []);
  const clear = useCallback((id: number) => setTimers((all) => all.filter((t) => t.id !== id)), []);

  // Leaving the recipe lets the sound go too.
  useEffect(() => () => { void audio.current?.close().catch(() => {}); }, []);

  return { timers, now, rang, start, clear };
}
export type CookTimers = ReturnType<typeof useCookTimers>;

/**
 * Keeps the screen on while `active`, where the browser can (the Screen Wake Lock API). The lock is the browser's to
 * take away whenever the page is hidden, so it's asked for again each time the page comes back. True while it's held.
 */
export function useWakeLock(active: boolean): boolean {
  const [held, setHeld] = useState(false);
  useEffect(() => {
    if (!active || typeof navigator === "undefined" || !("wakeLock" in navigator)) return;
    let lock: WakeLockSentinel | null = null;
    let over = false;
    const lost = () => { lock = null; if (!over) setHeld(false); };
    const take = () => {
      if (lock || document.visibilityState !== "visible") return;
      navigator.wakeLock.request("screen").then((got) => {
        if (over) { void got.release().catch(() => {}); return; }
        lock = got;
        got.addEventListener("release", lost);
        setHeld(true);
      }, () => { /* refused (low battery, say): the screen dims as it always would */ });
    };
    take();
    document.addEventListener("visibilitychange", take);
    return () => {
      over = true;
      document.removeEventListener("visibilitychange", take);
      void lock?.release().catch(() => {});
      setHeld(false);
    };
  }, [active]);
  return held;
}

/** The timers running or rung, each with the step that asked for it: tap one that's done to put it away. */
export function TimerTray({ timers, now, clear }: Pick<CookTimers, "timers" | "now" | "clear">) {
  if (!timers.length) return null;
  return (
    <ul className="timers" aria-label="Timers">
      {timers.map((t) => (
        <li key={t.id} className={t.done ? "timer done" : "timer"}>
          <Icon name="clock" size={16} stroke={2.4} />
          <span className="col" style={{ minWidth: 0 }}>
            <b className="tnum">{t.done ? `${t.label} is up` : clockText((t.endsAt - now) / 1000)}</b>
            <span className="tiny">Step {t.step + 1}{t.done ? "" : `, ${t.label}`}</span>
          </span>
          <button type="button" className="iconbtn sm" aria-label={t.done ? `Put away the ${t.label} timer for step ${t.step + 1}` : `Stop the ${t.label} timer for step ${t.step + 1}`}
            onClick={() => clear(t.id)}><Icon name={t.done ? "check" : "x"} size={16} stroke={2.4} /></button>
        </li>
      ))}
    </ul>
  );
}

type Props = {
  /** The recipe as it's being cooked: scaled already, where the cook asked for other plates. */
  recipe: DinnerRecipe;
  /** The step showing, kept by whoever opened this, so leaving and coming back picks up where the cook was. */
  step: number;
  onStep: (step: number) => void;
  /** Ingredients gathered (by index), shared with the recipe's own page. */
  ticked: ReadonlySet<number>;
  onTick: (index: number) => void;
  timers: CookTimers;
  /** Said under the recipe's name, whatever the step: on a dinner, the plates booked and the food notes of whoever's eating. */
  note?: ReactNode;
  /** Back to the recipe's page. */
  onDone: () => void;
};

/**
 * A recipe at the stove: one step at a time in large type, a thread of beads for where the cook has got to, a timer
 * for every time a step names, the ingredients a tap away to tick off, and the screen kept on. Left and right arrows
 * turn the steps, as Back and Next do. Nothing here is saved: it reads the recipe and keeps the cook's place. Cooked
 * from a dinner, it says who it's for at the top (`note`).
 */
export function CookMode({ recipe, step, onStep, ticked, onTick, timers, note, onDone }: Props) {
  const uid = useId();
  const count = recipe.steps.length;
  const at = Math.min(Math.max(step, 0), count - 1);
  const last = at === count - 1;
  const headingRef = useRef<HTMLSpanElement>(null);
  const awake = useWakeLock(true);
  const offered = stepTimers(recipe.steps[at] ?? "").filter((t) => !timers.timers.some((x) => x.step === at && x.seconds === t.seconds));
  const gathered = recipe.ingredients.filter((_, k) => ticked.has(k)).length;

  // Each step takes focus at its heading as it opens, so a screen reader reads the step it has just turned to.
  useEffect(() => { headingRef.current?.focus({ preventScroll: true }); }, [at]);

  const go = (to: number) => { if (to >= 0 && to < count) onStep(to); };
  // Arrow keys turn the steps, unless they're being used inside a control (a checkbox, the ingredients' own toggle).
  const onKey = (e: KeyboardEvent<HTMLElement>) => {
    if (e.target instanceof HTMLInputElement || e.altKey || e.ctrlKey || e.metaKey) return;
    if (e.key === "ArrowRight") { e.preventDefault(); go(at + 1); }
    else if (e.key === "ArrowLeft") { e.preventDefault(); go(at - 1); }
  };

  return (
    <section className="stove" aria-label={`Cooking ${recipe.name}`} onKeyDown={onKey}>
      <div className="spread">
        <span className="col" style={{ gap: 1, minWidth: 0 }}>
          <span className="kicker">cooking for {recipe.servings}</span>
          <b className="cook-name">{recipe.name}</b>
        </span>
        <button type="button" className="btn ghost mini" onClick={onDone}>Back to recipe</button>
      </div>
      {note}

      <ol className="cook-beads" aria-hidden="true">
        {recipe.steps.map((_, k) => <li key={k} className={k < at ? "done" : k === at ? "now" : undefined} />)}
      </ol>

      <div key={at} className="cook-step">
        <span className="cook-count tnum" ref={headingRef} tabIndex={-1}>Step {at + 1} of {count}</span>
        <p className="cook-text">{recipe.steps[at]}</p>
        {offered.length > 0 && (
          <div className="wrap">
            {offered.map((t) => (
              <button key={t.seconds} type="button" className="btn soft mini" onClick={() => timers.start(at, t)}>
                <Icon name="clock" size={15} stroke={2.4} /> Start {t.label} timer
              </button>
            ))}
          </div>
        )}
      </div>

      <TimerTray timers={timers.timers} now={timers.now} clear={timers.clear} />
      <p className="sr" role="status" aria-live="assertive">{timers.rang}</p>

      <details className="cook-ingr">
        <summary>
          <span>Ingredients</span>
          <span className="chip static sm tnum">{gathered} of {plural(recipe.ingredients.length, "item")} ticked</span>
        </summary>
        <ul className="recipe-ingr ticks">
          {recipe.ingredients.map((i, k) => (
            <li key={k} className={ticked.has(k) ? "got" : undefined}>
              <input id={`${uid}-i-${k}`} type="checkbox" checked={ticked.has(k)} onChange={() => onTick(k)} />
              <label htmlFor={`${uid}-i-${k}`}>{i.quantity && <><b className="tnum">{i.quantity}</b> </>}{i.item}</label>
            </li>
          ))}
        </ul>
      </details>

      <div className="cook-nav">
        <button type="button" className="btn soft" disabled={at === 0} onClick={() => go(at - 1)}>
          <Icon name="chevronL" size={17} stroke={2.4} /> Back
        </button>
        {last
          ? <button type="button" className="btn primary" onClick={onDone}><Icon name="check" size={17} stroke={2.4} /> Finished</button>
          : <button type="button" className="btn primary" onClick={() => go(at + 1)}>Next step <Icon name="chevronR" size={17} stroke={2.4} /></button>}
      </div>
      <p className="tiny center" role="note">{awake ? "The screen stays on while you cook." : "Keep this open while you cook. Timers ring here."}</p>
    </section>
  );
}

export default CookMode;
