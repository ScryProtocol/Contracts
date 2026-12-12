"use client";

import { useEffect, useId, useMemo, useRef, useState, type CSSProperties, type KeyboardEvent, type ReactNode, type RefObject } from "react";
import type { DinnerRecipe, RecipeMark, SavedRecipe } from "../lib/types";
import { markSavedRecipe } from "../lib/client";
import { PLAN_LIMITS } from "../lib/recipe";
import { BOOK_LIMITS, chapterKey, chapterName, recipeText } from "../lib/recipe-book";
import { avoidedIn, readRecipe } from "../lib/recipe-read";
import { canServe, scaleRecipe } from "../lib/recipe-scale";
import { CookMode, TimerTray, useCookTimers } from "./cook-mode";
import { Icon } from "./icons";
import { copyText, failure, plural } from "./kit";
import { RecipeCard } from "./recipe-planner";
import { PrintSheet, type PrintJob } from "./recipe-print";
import { AvoidWarning, StyleTag, dishIcon } from "./recipe-tags";
import { useToast } from "./ui";

/** Where a page sits among the pages showing: its number, how many there are, and the recipes either side of it. */
export type PagePlace = { at: number; of: number; prev?: string; next?: string };
/**
 * A page that isn't one of the cook's own book: a recipe of the chow cookbook, or the one on a dinner (see
 * DinnerRecipe). `from` says which, where a kept recipe says when it was saved. Then whether a recipe of this name is
 * in their book already, whether their book has room, and adding it there (`adding` while it saves, `error` when it
 * couldn't). The cookbook is for choosing what to keep, so adding leads its page (`lead`); a dinner's recipe is for
 * cooking, and keeping it comes after. `add` is the button's words, "Add to your book" unless given.
 */
export type OutsidePage = { from: string; inBook: boolean; full: boolean; adding: boolean; error: string; onAdd: () => void; lead?: boolean; add?: string };

type Props = {
  saved: SavedRecipe;
  /** The recipe's own colour, as its tile has in the contents. */
  tint: CSSProperties;
  /** Every chapter in the book, to file this recipe under. */
  chapters?: string[];
  /** Left out when the page was opened with nothing around it to turn to. */
  place?: PagePlace;
  /** The page being turned to, while it loads: its arrow says so, and neither turns again. */
  turning?: string;
  /** Which way the page arrived, so it eases in from that side. */
  from?: "next" | "prev";
  onTurn?: (id: string, way: "next" | "prev") => void;
  /** Said once under the heading: what just happened to this recipe ("Saved your changes to…"). */
  status?: string;
  /** Given from a dinner's form: puts the recipe on the dinner, for as many as it's showing. */
  onUse?: (recipe: DinnerRecipe) => void;
  /** In a dinner's form or on a dinner, the plates to cook for: offered as what to scale to. */
  portions?: number;
  /** Opened directly from the cook’s Week card, scaled to the dinner. */
  startCooking?: boolean;
  /** Back to the contents. Left out where the page has no book around it (a dinner's recipe), and then it has no bar. */
  onBack?: () => void;
  onClose?: () => void;
  onEdit?: () => void;
  /** Removes the recipe from the book. A failure is thrown, and said here. */
  onRemove?: () => Promise<void>;
  /** The recipe's star, chapter or note changed, and was saved. */
  onMarked?: (mark: RecipeMark) => void;
  /** The recipe's name, which takes focus when the page opens. */
  titleRef?: RefObject<HTMLSpanElement | null>;
  /** What this device's books leave out (see BookView.avoid): said at the top of a page whose recipe holds any of it. */
  avoid?: readonly string[];
  /** Given for a page of the chow cookbook, or a dinner's recipe: nothing there to star, file, change or remove, and a way to add it to the cook's own book. */
  outside?: OutsidePage;
  /** Said at the top of Cook it: on a dinner, the plates to cook and the food notes of whoever's eating (see CookMode). */
  stoveNote?: ReactNode;
  /** Told as Cook it opens (true) and as it closes, for whatever the page sits in to make room and to come back. */
  onStove?: (cooking: boolean) => void;
};

const shortDay = (at: number) => new Date(at).toLocaleDateString("en-GB", { day: "numeric", month: "short" });

/**
 * One recipe's page in the book. It reads as written until the cook asks for other plates, and then every amount is
 * scaled on the page while the saved recipe stays as it is. Ingredients tick off as they're gathered; Cook it opens the
 * recipe a step at a time (see CookMode). The star, the chapter and the cook's own note are the recipe's place in the
 * book: each saves by itself, and none of them is part of the recipe a dinner gets. From a dinner's form the page is
 * for choosing: Use this recipe puts it on the dinner, for as many as the page shows. The page says what the recipe's
 * own words say of it (see ../lib/recipe-read): the food style it suits, any allergen its ingredients point to that it
 * doesn't name, and whether it holds something this device's books leave out, with the ingredients that say so. A page of the chow cookbook has none of
 * a book's own marks: it's cooked from, used, or added to the cook's book. A dinner's recipe is the same page (see
 * DinnerRecipe), with no book around it to turn through.
 */
export function RecipePage({ saved, tint, chapters = [], place, turning, from, onTurn, status, onUse, portions, startCooking, onBack, onClose, onEdit, onRemove, onMarked, titleRef, avoid, outside, stoveNote, onStove }: Props) {
  const uid = useId();
  const notify = useToast();
  const r = saved.recipe;
  const readable = useMemo(() => ({ name: r.name, items: r.ingredients.map((i) => i.item), allergens: r.allergens }), [r]);
  const read = readRecipe(readable);
  const clash = avoid?.length ? avoidedIn(readable, avoid) : [];
  // The plates to cook for, as typed: the recipe's own until the cook asks for more or fewer. Anything that isn't a
  // number of plates a recipe may serve leaves the recipe as written, and says so.
  const [plates, setPlates] = useState(() => String(startCooking && portions && canServe(portions) ? portions : r.servings));
  const asked = /^\d+$/.test(plates.trim()) ? Number(plates.trim()) : NaN;
  const serves = canServe(asked) ? asked : r.servings;
  const scaled = useMemo(() => scaleRecipe(r, serves), [r, serves]);
  const shown = scaled.recipe;
  const [ticked, setTicked] = useState<ReadonlySet<number>>(() => new Set());
  const [cooking, setCooking] = useState(!!startCooking);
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
      onMarked?.(await markSavedRecipe(saved.id, fields));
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
      await onRemove?.();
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
    if (e.key === "ArrowRight" && place.next) { e.preventDefault(); onTurn?.(place.next, "next"); }
    else if (e.key === "ArrowLeft" && place.prev) { e.preventDefault(); onTurn?.(place.prev, "prev"); }
  };

  if (cooking) {
    return (
      <div className="col lib-view" style={{ gap: 14, ...tint }}>
        <CookMode recipe={shown} step={step} onStep={setStep} ticked={ticked} onTick={tick} timers={timers} note={stoveNote}
          onDone={() => { setCooking(false); window.setTimeout(() => cookButton.current?.focus(), 0); onStove?.(false); }} />
      </div>
    );
  }

  // How many to cook it for sits beside the ingredients it scales, and what's to be said of the scaling under it.
  const scale = (
    <div className="scaler">
      <label className="tiny" htmlFor={`${uid}-serves`}><span className="sr">cook it </span>for</label>
      <div className="stepper">
        <button type="button" className="iconbtn sm" aria-label="One serving fewer" disabled={serves <= 1} onClick={() => setPlates(String(serves - 1))}><Icon name="minus" size={16} stroke={2.6} /></button>
        <input id={`${uid}-serves`} className="input tnum" type="number" inputMode="numeric" min={1} max={PLAN_LIMITS.portions} step={1} value={plates}
          aria-describedby={`${uid}-scaled`} onChange={(e) => setPlates(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") e.preventDefault(); }} />
        <button type="button" className="iconbtn sm" aria-label="One more serving" disabled={serves >= PLAN_LIMITS.portions} onClick={() => setPlates(String(serves + 1))}><Icon name="plus" size={16} stroke={2.6} /></button>
      </div>
    </div>
  );
  const dinnerPlates = portions && canServe(portions) && portions !== serves ? portions : 0;
  const scaleNote = (
    <>
      {(dinnerPlates > 0 || serves !== r.servings) && (
        <div className="wrap">
          {dinnerPlates > 0 && <button type="button" className="chip" onClick={() => setPlates(String(dinnerPlates))}>This dinner’s {plural(dinnerPlates, "plate")}</button>}
          {serves !== r.servings && <button type="button" className="chip" onClick={() => setPlates(String(r.servings))}>As written, for {r.servings}</button>}
        </div>
      )}
      <span id={`${uid}-scaled`} className="sr" role="status">{serves !== r.servings ? `Amounts scaled to serve ${serves}.` : ""}</span>
      {!canServe(asked) && plates.trim() !== "" && <p className="tiny">Servings go from 1 to {PLAN_LIMITS.portions}. Showing it as written, for {r.servings}.</p>}
      {serves !== r.servings && (
        <p className="tiny" role="note">
          Amounts scaled from {r.servings} servings. The method stays as written.
          {scaled.asWritten.length > 0 && ` Check the ${scaled.asWritten.length === 1 ? "one amount that’s" : `${scaled.asWritten.length} amounts that are`} in words.`}
        </p>
      )}
    </>
  );

  // The page lies on the open book's cover, as the contents do: the ways back and on are on the board, above the paper.
  // With nowhere to go back or on to (a dinner's recipe), the board is bare.
  const turns = !!place && place.of > 1;
  return (
    <div className={"col lib-view" + (from ? ` turn-${from}` : "")} style={tint} onKeyDown={onKey}>
      <div className="bk">
        {(onBack || turns || onClose) && (
          <div className="bk-band bk-bar">
            {onBack ? (
              <button type="button" className="btn ghost mini back" aria-label="Back to the contents" disabled={removing} onClick={onBack}>
                <Icon name="chevronL" size={15} stroke={2.4} /> Contents
              </button>
            ) : <span />}
            <span className="row" style={{ gap: 6 }}>
              {turns && (
                <span className="pager" role="group" aria-label="Turn the page">
                  <button type="button" className="iconbtn sm" aria-label="Previous recipe" disabled={!place.prev || busy} aria-busy={!!turning && turning === place.prev}
                    onClick={() => place.prev && onTurn?.(place.prev, "prev")}><Icon name="chevronL" size={16} stroke={2.4} /></button>
                  <span className="tiny tnum">{place.at} of {place.of}</span>
                  <button type="button" className="iconbtn sm" aria-label="Next recipe" disabled={!place.next || busy} aria-busy={!!turning && turning === place.next}
                    onClick={() => place.next && onTurn?.(place.next, "next")}><Icon name="chevronR" size={16} stroke={2.4} /></button>
                </span>
              )}
              {onClose && <button type="button" className="btn ghost mini" disabled={removing} onClick={onClose}>Close</button>}
            </span>
          </div>
        )}

        <div className="bk-page leaf">
          <div className="recipe-head">
            <span className="recipe-id">
              <span className="tile shelf-tile" aria-hidden="true"><Icon name={dishIcon(readable)} size={24} /></span>
              <span className="kicker">{outside ? outside.from : `saved ${shortDay(saved.savedAt)}`}</span>
            </span>
            <span className="hero-title" ref={titleRef} tabIndex={-1}>{r.name}</span>
            <span className="recipe-tags"><StyleTag style={read.style} /><span className="tiny tnum">{r.prepMinutes + r.cookMinutes} min in all</span></span>
            {/* Its star is on the ribbon that hangs from the top of the page, and the ribbon comes down when it's a favourite. */}
            {!outside && (
              <button type="button" className="iconbtn sm star" aria-pressed={starred} aria-label={`Star ${r.name}`} disabled={marking === "star"} onClick={() => void star()}>
                <Icon name="star" size={17} stroke={2.2} />
              </button>
            )}
          </div>
          {status && <div className="banner good" role="status"><Icon name="check" size={20} /><span>{status}</span></div>}
          <AvoidWarning holds={clash} />
          <TimerTray timers={timers.timers} now={timers.now} clear={timers.clear} />
          <p className="sr" role="status" aria-live="assertive">{timers.rang}</p>

          {onUse ? (
            <div className="page-acts">
              <button type="button" className="btn primary wide" disabled={busy} onClick={() => onUse(shown)}>Use this recipe</button>
              {outside && <span className="wide"><AddToBook page={outside} busy={busy} /></span>}
            </div>
          ) : (
            <div className="page-acts">
              {outside?.lead && <span className="wide"><AddToBook page={outside} busy={busy} primary /></span>}
              <button ref={cookButton} type="button" className={outside?.lead && !outside.inBook ? "btn soft" : "btn primary"} disabled={busy} onClick={() => { setCooking(true); onStove?.(true); }}>
                <Icon name="bowl" size={17} stroke={2.4} /> {step > 0 ? `Back to step ${step + 1}` : "Cook it"}
              </button>
              <button type="button" className="iconbtn" aria-label={canShare ? "Share" : "Copy"} title={canShare ? "Share" : "Copy"} disabled={busy} onClick={() => void share()}>
                <Icon name={canShare ? "share" : "copy"} size={19} stroke={2.2} />
              </button>
              <button type="button" className="iconbtn" aria-label="Print" title="Print" disabled={busy}
                onClick={() => setPrint({ kind: "recipe", recipe: shown, chapter: saved.chapter, note: saved.note })}>
                <Icon name="print" size={19} stroke={2.2} />
              </button>
              {outside && !outside.lead && <span className="wide"><AddToBook page={outside} busy={busy} /></span>}
            </div>
          )}

          {outside?.error && <p className="err" role="alert">{outside.error}</p>}

          <RecipeCard recipe={shown} ticked={ticked} onTick={tick} asWritten={scaled.asWritten} spotted={read.spotted} scale={scale} scaleNote={scaleNote} />

          {!onUse && !outside && (
            <section className="place" aria-label="Its place in your book">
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
              {/* The cook's own note is a slip of paper taped to the page. */}
              <div className="field note-slip">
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

          {!outside && <div className="recipe-foot">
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
                <button type="button" className="btn ghost mini" disabled={busy} onClick={onEdit}>
                  <Icon name="edit" size={15} stroke={2.3} /> Edit recipe
                </button>
                <button type="button" className="btn ghost mini" disabled={busy} onClick={() => setConfirming(true)}>Remove from the book</button>
              </div>
            )}
            {removeError && <p className="err" role="alert">{removeError}</p>}
          </div>}
          {/* The page's number, at its foot, as a book has it. Said already by the pager, so not said again. */}
          {place && <span className="folio tnum" aria-hidden="true">{place.at}</span>}
        </div>
      </div>
      {print && <PrintSheet job={print} onDone={() => setPrint(null)} />}
    </div>
  );
}

/**
 * Adds a cookbook recipe, or a dinner's, to the cook's own book, as written, where it's theirs to change. Once a recipe
 * of its name is there the button gives way to saying so, in the same place, so focus isn't lost.
 */
function AddToBook({ page, busy, primary = false }: { page: OutsidePage; busy: boolean; primary?: boolean }) {
  if (page.inBook) return <span className="chip static sm kept" role="status"><Icon name="check" size={14} stroke={2.6} /> In your recipe book</span>;
  if (page.full) return <span className="tiny">Your recipe book is full. Remove a recipe to add this one.</span>;
  return (
    <button type="button" className={primary ? "btn primary" : "btn soft"} disabled={busy} aria-disabled={page.adding} aria-busy={page.adding} onClick={page.onAdd}>
      <Icon name="plus" size={17} stroke={2.4} /> {page.adding ? "Adding…" : page.add ?? "Add to your book"}
    </button>
  );
}

export default RecipePage;
