"use client";

import { useEffect, useId, useMemo, useRef, useState, type CSSProperties, type KeyboardEvent, type RefObject } from "react";
import type { DinnerRecipe, RecipeMark, SavedRecipe } from "../lib/types";
import { markSavedRecipe } from "../lib/client";
import { PLAN_LIMITS } from "../lib/recipe";
import { BOOK_LIMITS, chapterKey, chapterName, recipeText } from "../lib/recipe-book";
import { canServe, scaleRecipe } from "../lib/recipe-scale";
import { CookMode, TimerTray, useCookTimers } from "./cook-mode";
import { Icon } from "./icons";
import { copyText, failure, plural } from "./kit";
import { RecipeCard } from "./recipe-planner";
import { PrintSheet, type PrintJob } from "./recipe-print";
import { useToast } from "./ui";

/** Where a page sits among the pages showing: its number, how many there are, and the recipes either side of it. */
export type PagePlace = { at: number; of: number; prev?: string; next?: string };

type Props = {
  saved: SavedRecipe;
  /** The recipe's own colour, as its tile has in the contents. */
  tint: CSSProperties;
  /** Every chapter in the book, to file this recipe under. */
  chapters: string[];
  /** Left out when the page was opened with nothing around it to turn to. */
  place?: PagePlace;
  /** The page being turned to, while it loads: its arrow says so, and neither turns again. */
  turning?: string;
  /** Which way the page arrived, so it eases in from that side. */
  from?: "next" | "prev";
  onTurn: (id: string, way: "next" | "prev") => void;
  /** Said once under the heading: what just happened to this recipe ("Saved your changes to…"). */
  status?: string;
  /** Given from a dinner's form: puts the recipe on the dinner, for as many as it's showing. */
  onUse?: (recipe: DinnerRecipe) => void;
  /** In a dinner's form, the plates to cook for: offered as what to scale to. */
  portions?: number;
  onBack: () => void;
  onClose?: () => void;
  onEdit: () => void;
  /** Removes the recipe from the book. A failure is thrown, and said here. */
  onRemove: () => Promise<void>;
  /** The recipe's star, chapter or note changed, and was saved. */
  onMarked: (mark: RecipeMark) => void;
  /** The recipe's name, which takes focus when the page opens. */
  titleRef: RefObject<HTMLSpanElement | null>;
};

const shortDay = (at: number) => new Date(at).toLocaleDateString("en-GB", { day: "numeric", month: "short" });

/**
 * One recipe's page in the book. It reads as written until the cook asks for other plates, and then every amount is
 * scaled on the page while the saved recipe stays as it is. Ingredients tick off as they're gathered; Cook it opens the
 * recipe a step at a time (see CookMode). The star, the chapter and the cook's own note are the recipe's place in the
 * book: each saves by itself, and none of them is part of the recipe a dinner gets. From a dinner's form the page is
 * for choosing: Use this recipe puts it on the dinner, for as many as the page shows.
 */
export function RecipePage({ saved, tint, chapters, place, turning, from, onTurn, status, onUse, portions, onBack, onClose, onEdit, onRemove, onMarked, titleRef }: Props) {
  const uid = useId();
  const notify = useToast();
  const r = saved.recipe;
  // The plates to cook for, as typed: the recipe's own until the cook asks for more or fewer. Anything that isn't a
  // number of plates a recipe may serve leaves the recipe as written, and says so.
  const [plates, setPlates] = useState(() => String(r.servings));
  const asked = /^\d+$/.test(plates.trim()) ? Number(plates.trim()) : NaN;
  const serves = canServe(asked) ? asked : r.servings;
  const scaled = useMemo(() => scaleRecipe(r, serves), [r, serves]);
  const shown = scaled.recipe;
  const [ticked, setTicked] = useState<ReadonlySet<number>>(() => new Set());
  const [cooking, setCooking] = useState(false);
  const [step, setStep] = useState(0);
  const timers = useCookTimers();
  const [print, setPrint] = useState<PrintJob | null>(null);

  // The recipe's place in the book. A star shows at once and goes back if it didn't save.
  const [starred, setStarred] = useState(saved.starred);
  const [picking, setPicking] = useState(false);
  const [newChapter, setNewChapter] = useState("");
  const [noteDraft, setNoteDraft] = useState(saved.note);
  const [marking, setMarking] = useState<"" | "star" | "chapter" | "note">("");
  const [markError, setMarkError] = useState("");
  const [noteSaved, setNoteSaved] = useState(false);
  const inFlight = useRef(false);

  const [confirming, setConfirming] = useState(false);
  const [removing, setRemoving] = useState(false);
  const [removeError, setRemoveError] = useState("");
  const cookButton = useRef<HTMLButtonElement>(null);
  const chapterButton = useRef<HTMLButtonElement>(null);
  const refocusChapter = useRef(false);

  const busy = removing || !!turning;
  const noteChanged = noteDraft.trim() !== saved.note;
  const canShare = typeof navigator !== "undefined" && typeof navigator.share === "function";

  const tick = (k: number) => setTicked((had) => {
    const next = new Set(had);
    if (!next.delete(k)) next.add(k);
    return next;
  });

  /** Saves one part of the recipe's place in the book. One at a time: a second tap while one saves does nothing. */
  async function mark(what: "star" | "chapter" | "note", fields: Partial<RecipeMark>): Promise<boolean> {
    if (inFlight.current) return false;
    inFlight.current = true;
    setMarking(what);
    setMarkError("");
    setNoteSaved(false);
    try {
      onMarked(await markSavedRecipe(saved.id, fields));
      return true;
    } catch (e) {
      setMarkError(failure(e, "That didn’t save. Please try again."));
      return false;
    } finally {
      inFlight.current = false;
      setMarking("");
    }
  }
  async function star() {
    const next = !starred;
    setStarred(next);
    if (!await mark("star", { starred: next })) setStarred(!next);
  }
  async function file(chapter: string) {
    const name = chapterName(chapter);
    if (chapterKey(name) === chapterKey(saved.chapter)) { setPicking(false); return; }
    if (await mark("chapter", { chapter: name })) {
      setPicking(false);
      setNewChapter("");
      refocusChapter.current = true;
    }
  }
  // Filed: the chip that was pressed has gone with the picker, so focus goes back to the chapter's own button, once
  // it's drawn again and can take it.
  useEffect(() => {
    if (!refocusChapter.current || picking || marking) return;
    refocusChapter.current = false;
    chapterButton.current?.focus();
  }, [picking, marking]);
  async function saveNote() {
    if (await mark("note", { note: noteDraft.trim() })) {
      setNoteDraft((d) => d.trim());
      setNoteSaved(true);
    }
  }

  async function remove() {
    if (removing) return;
    setRemoving(true);
    setRemoveError("");
    try {
      await onRemove();
    } catch (e) {
      setRemoveError(failure(e, "That recipe couldn’t be removed. Please try again."));
      setRemoving(false);
    }
  }

  async function share() {
    const text = recipeText(shown);
    if (canShare) {
      try { await navigator.share({ title: shown.name, text }); return; }
      catch (e) { if ((e as { name?: string }).name === "AbortError") return; /* anything else: copy it instead */ }
    }
    notify(await copyText(text) ? "Recipe copied." : "Copying didn’t work here. Print it instead.");
  }

  // Left and right arrows turn the page, unless they're moving through something typed or chosen.
  const onKey = (e: KeyboardEvent<HTMLElement>) => {
    if (!place || busy || e.altKey || e.ctrlKey || e.metaKey) return;
    if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement || e.target instanceof HTMLSelectElement) return;
    if (e.key === "ArrowRight" && place.next) { e.preventDefault(); onTurn(place.next, "next"); }
    else if (e.key === "ArrowLeft" && place.prev) { e.preventDefault(); onTurn(place.prev, "prev"); }
  };

  if (cooking) {
    return (
      <div className="col lib-view" style={{ gap: 14, ...tint }}>
        <CookMode recipe={shown} step={step} onStep={setStep} ticked={ticked} onTick={tick} timers={timers}
          onDone={() => { setCooking(false); window.setTimeout(() => cookButton.current?.focus(), 0); }} />
      </div>
    );
  }

  return (
    <div className={"col lib-view" + (from ? ` turn-${from}` : "")} style={{ gap: 14, ...tint }} onKeyDown={onKey}>
      <div className="spread">
        <button type="button" className="btn ghost mini back" aria-label="Back to the contents" disabled={removing} onClick={onBack}>
          <Icon name="chevronL" size={15} stroke={2.4} /> Contents
        </button>
        <span className="row" style={{ gap: 6 }}>
          {place && place.of > 1 && (
            <span className="pager" role="group" aria-label="Turn the page">
              <button type="button" className="iconbtn sm" aria-label="Previous recipe" disabled={!place.prev || busy} aria-busy={!!turning && turning === place.prev}
                onClick={() => place.prev && onTurn(place.prev, "prev")}><Icon name="chevronL" size={16} stroke={2.4} /></button>
              <span className="tiny tnum">{place.at} of {place.of}</span>
              <button type="button" className="iconbtn sm" aria-label="Next recipe" disabled={!place.next || busy} aria-busy={!!turning && turning === place.next}
                onClick={() => place.next && onTurn(place.next, "next")}><Icon name="chevronR" size={16} stroke={2.4} /></button>
            </span>
          )}
          {onClose && <button type="button" className="btn ghost mini" disabled={removing} onClick={onClose}>Close</button>}
        </span>
      </div>

      <div className="recipe-head">
        <span className="tile shelf-tile" aria-hidden="true"><Icon name="bowl" size={28} /></span>
        <span className="col" style={{ gap: 2, minWidth: 0 }}>
          <span className="kicker">saved {shortDay(saved.savedAt)}</span>
          <span className="hero-title" ref={titleRef} tabIndex={-1}>{r.name}</span>
        </span>
        <button type="button" className="iconbtn sm star" aria-pressed={starred} aria-label={`Star ${r.name}`} disabled={marking === "star"} onClick={() => void star()}>
          <Icon name="star" size={18} stroke={2.2} />
        </button>
      </div>
      {status && <div className="banner good" role="status"><Icon name="check" size={20} /><span>{status}</span></div>}
      <TimerTray timers={timers.timers} now={timers.now} clear={timers.clear} />
      <p className="sr" role="status" aria-live="assertive">{timers.rang}</p>

      {onUse ? (
        <div className="wrap">
          <button type="button" className="btn primary mini" disabled={busy} onClick={() => onUse(shown)}>Use this recipe</button>
        </div>
      ) : (
        <div className="wrap">
          <button ref={cookButton} type="button" className="btn primary mini" disabled={busy} onClick={() => setCooking(true)}>
            <Icon name="bowl" size={15} stroke={2.4} /> {step > 0 ? `Back to step ${step + 1}` : "Cook it"}
          </button>
          <button type="button" className="btn soft mini" disabled={busy} onClick={() => void share()}>
            <Icon name={canShare ? "share" : "copy"} size={15} stroke={2.3} /> {canShare ? "Share" : "Copy"}
          </button>
          <button type="button" className="btn soft mini" disabled={busy}
            onClick={() => setPrint({ kind: "recipe", recipe: shown, chapter: saved.chapter, note: saved.note })}>
            <Icon name="print" size={15} stroke={2.3} /> Print
          </button>
        </div>
      )}

      <div className="scaler">
        <label className="kicker" htmlFor={`${uid}-serves`}>cook it for</label>
        <div className="stepper">
          <button type="button" className="iconbtn sm" aria-label="One serving fewer" disabled={serves <= 1} onClick={() => setPlates(String(serves - 1))}><Icon name="minus" size={16} stroke={2.6} /></button>
          <input id={`${uid}-serves`} className="input tnum" type="number" inputMode="numeric" min={1} max={PLAN_LIMITS.portions} step={1} value={plates}
            aria-describedby={`${uid}-scaled`} onChange={(e) => setPlates(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") e.preventDefault(); }} />
          <button type="button" className="iconbtn sm" aria-label="One more serving" disabled={serves >= PLAN_LIMITS.portions} onClick={() => setPlates(String(serves + 1))}><Icon name="plus" size={16} stroke={2.6} /></button>
        </div>
        {portions && canServe(portions) && portions !== serves
          ? <button type="button" className="chip" onClick={() => setPlates(String(portions))}>This dinner’s {plural(portions, "plate")}</button> : null}
        {serves !== r.servings && <button type="button" className="chip" onClick={() => setPlates(String(r.servings))}>As written, for {r.servings}</button>}
      </div>
      <span id={`${uid}-scaled`} className="sr" role="status">{serves !== r.servings ? `Amounts scaled to serve ${serves}.` : ""}</span>
      {!canServe(asked) && plates.trim() !== "" && <p className="tiny">Servings go from 1 to {PLAN_LIMITS.portions}. Showing it as written, for {r.servings}.</p>}
      {serves !== r.servings && (
        <p className="tiny" role="note">
          Amounts scaled from {r.servings} servings. The method stays as written.
          {scaled.asWritten.length > 0 && ` Check the ${scaled.asWritten.length === 1 ? "one amount that’s" : `${scaled.asWritten.length} amounts that are`} in words.`}
        </p>
      )}

      <RecipeCard recipe={shown} ticked={ticked} onTick={tick} asWritten={scaled.asWritten} />

      {!onUse && (
        <section className="well place" aria-label="Its place in your book">
          <div className="field">
            <span className="kicker" id={`${uid}-ch`}>chapter</span>
            <div className="wrap">
              <button ref={chapterButton} type="button" className="chip" aria-expanded={picking} aria-describedby={`${uid}-ch`} disabled={marking === "chapter"}
                onClick={() => { setPicking(!picking); setMarkError(""); }}>
                <Icon name="book" size={14} stroke={2.3} /> {saved.chapter || "Add to a chapter"}
              </button>
            </div>
            {picking && (
              <div className="col" style={{ gap: 8 }} role="group" aria-label="Choose a chapter">
                {(chapters.length > 0 || saved.chapter) && (
                  <div className="wrap">
                    {chapters.map((c) => (
                      <button key={c} type="button" className={chapterKey(c) === chapterKey(saved.chapter) ? "chip on" : "chip"} aria-pressed={chapterKey(c) === chapterKey(saved.chapter)}
                        disabled={marking === "chapter"} onClick={() => void file(c)}>{c}</button>
                    ))}
                    {saved.chapter && <button type="button" className="chip" disabled={marking === "chapter"} onClick={() => void file("")}>No chapter</button>}
                  </div>
                )}
                <div className="findbar small">
                  <label className="sr" htmlFor={`${uid}-newch`}>New chapter</label>
                  <input id={`${uid}-newch`} className="input" value={newChapter} maxLength={BOOK_LIMITS.chapter} placeholder="New chapter" autoComplete="off"
                    disabled={marking === "chapter"} onChange={(e) => setNewChapter(e.target.value)}
                    onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); if (newChapter.trim()) void file(newChapter); } }} />
                  <button type="button" className="btn primary mini" disabled={!newChapter.trim() || marking === "chapter"} onClick={() => void file(newChapter)}>
                    {marking === "chapter" ? "Saving…" : "Add"}
                  </button>
                </div>
              </div>
            )}
          </div>
          <div className="field">
            <label className="kicker" htmlFor={`${uid}-note`}>my note</label>
            <textarea id={`${uid}-note`} className="input" rows={2} maxLength={BOOK_LIMITS.note} value={noteDraft} placeholder="What would you change next time? Only you see this."
              disabled={marking === "note"} onChange={(e) => { setNoteDraft(e.target.value); setNoteSaved(false); setMarkError(""); }} />
            {noteChanged && (
              <div className="wrap">
                <button type="button" className="btn primary mini" disabled={marking === "note"} aria-busy={marking === "note"} onClick={() => void saveNote()}>
                  {marking === "note" ? "Saving…" : "Save note"}
                </button>
                <button type="button" className="btn ghost mini" disabled={marking === "note"} onClick={() => setNoteDraft(saved.note)}>Cancel</button>
              </div>
            )}
            <span className="tiny" role="status">{noteSaved && !noteChanged ? "Note saved." : ""}</span>
          </div>
          {markError && <p className="err" role="alert">{markError}</p>}
        </section>
      )}
      {onUse && markError && <p className="err" role="alert">{markError}</p>}

      <div className="recipe-foot">
        {confirming ? (
          <div className="banner wait" role="group" aria-label="Confirm removing this recipe">
            <Icon name="x" size={22} />
            <span><b>Remove {r.name}?</b> Dinners that already use it keep their recipe.</span>
            <div className="acts">
              <button type="button" className="btn primary mini" disabled={removing} aria-busy={removing} onClick={() => void remove()}>
                {removing ? "Removing…" : "Remove"}
              </button>
              <button type="button" className="btn soft mini" disabled={removing} onClick={() => setConfirming(false)}>Not now</button>
            </div>
          </div>
        ) : (
          <div className="wrap">
            <button type="button" className="btn soft mini" disabled={busy} onClick={onEdit}>
              <Icon name="edit" size={15} stroke={2.3} /> Edit recipe
            </button>
            <button type="button" className="btn soft mini" disabled={busy} onClick={() => setConfirming(true)}>Remove from the book</button>
          </div>
        )}
        {removeError && <p className="err" role="alert">{removeError}</p>}
      </div>
      {print && <PrintSheet job={print} onDone={() => setPrint(null)} />}
    </div>
  );
}

export default RecipePage;
