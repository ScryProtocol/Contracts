"use client";

import { useCallback, useEffect, useId, useMemo, useRef, useState, type CSSProperties } from "react";
import type { Color, DinnerRecipe, MascotId, RecipeMark, SavedRecipe, SavedRecipeSummary } from "../lib/types";
import { getSavedRecipe, listSavedRecipes, loadWholeBook, removeSavedRecipe, saveRecipeToLibrary, updateSavedRecipe, watchSavedRecipes } from "../lib/client";
import { MASCOTS, mascotId } from "../lib/mascots";
import { BOOK_SORTS, QUICK_MINUTES, WHOLE_BOOK, bookPages, bookSections, bookTitle, chaptersOf, frontOfBook, totalMinutes, type BookSort, type BookView } from "../lib/recipe-book";
import { SAVED_RECIPE_LIMIT, canonicalRecipe } from "../lib/saved-recipes";
import { withBase } from "../lib/base-path";
import { Icon } from "./icons";
import { RecipeEditor } from "./recipe-editor";
import { RecipePage, type PagePlace } from "./recipe-page";
import { RecipePlanner } from "./recipe-planner";
import { PrintSheet, type PrintJob } from "./recipe-print";
import { Simmer } from "./ui";
import { failure, plural } from "./kit";

/** How a new recipe is made in the recipe book: written by hand, or planned with AI from a short brief. */
export type RecipeMake = "write" | "plan";
/** Whose book it is: their household's names for its title, and their colour and character for its cover. */
export type BookOwner = { names: string; color?: Color; mascot?: MascotId };

type Props = {
  /** Given from a dinner's form: puts the recipe on the dinner. Left out from the profile, where recipes are read, cooked, made, changed or removed. */
  onUse?: (recipe: DinnerRecipe) => void;
  /** Given when shown inside a dinner's form, which stays open underneath with its draft. */
  onClose?: () => void;
  /** A recipe to open on, as picked in People. Back to the contents is then the whole book. */
  start?: string;
  /** Opens on making a new recipe, as picked in People. Back to the contents is then the whole book. */
  make?: RecipeMake;
  /** Whose book it is, for the cover it prints with. */
  owner?: BookOwner;
  /** In a dinner's form: the plates to cook for, which a recipe's page offers to scale to. */
  portions?: number;
};

const shortDay = (at: number) => new Date(at).toLocaleDateString("en-GB", { day: "numeric", month: "short" });

const TINTS: Color[] = ["yolk", "salmon", "matcha", "sakura", "soda", "ube"];
// A recipe keeps its colour however the book around it changes: in People, in the contents, and on its own page.
function tintOf(id: string): CSSProperties {
  const c = TINTS[[...id].reduce((n, ch) => n + ch.charCodeAt(0), 0) % TINTS.length];
  return { "--t": `var(--${c})`, "--ts": `var(--${c}-soft)`, "--te": `var(--${c}-edge)` } as CSSProperties;
}

// The ribbon that marks a book's place: a candy colour that is never the cover's own.
const RIBBON: Record<Color, Color> = { yolk: "salmon", salmon: "soda", matcha: "sakura", sakura: "matcha", ube: "yolk", soda: "salmon" };

/**
 * The book itself, closed: a cover in its household's colour with their character in its window and their names on
 * its label, a stitched edge, pages showing at the side and a ribbon keeping the place. Decorative: whatever opens the
 * book says what it is in words.
 */
export function BookCover({ owner }: { owner?: BookOwner }) {
  const color = owner?.color ?? "yolk";
  const vars = { "--bk": `var(--${color})`, "--bk-edge": `var(--${color}-edge)`, "--rb": `var(--${RIBBON[color]}-edge)` } as CSSProperties;
  return (
    <span className="book" aria-hidden="true" style={vars}>
      <span className="book-pages" />
      <span className="book-face">
        <span className="book-window"><img src={withBase(MASCOTS[mascotId(owner?.mascot)].src)} alt="" draggable={false} decoding="async" /></span>
        <span className="book-title">{bookTitle(owner?.names ?? "")}</span>
      </span>
      <span className="book-ribbon" />
    </span>
  );
}

/**
 * One recipe in the contents, on its candy tile, with its star where it has one. The icons space its facts out on
 * screen; the hidden commas do for screen readers. `brief`, on the book's card in People, leaves out when it was saved.
 */
function ShelfRow({ recipe: r, busy = false, brief = false, onOpen }: { recipe: SavedRecipeSummary; busy?: boolean; brief?: boolean; onOpen: () => void }) {
  return (
    <button type="button" className="shelf-row" aria-busy={busy} onClick={onOpen}>
      <span className="tile shelf-tile" aria-hidden="true" style={tintOf(r.id)}><Icon name="bowl" size={20} /></span>
      <span className="col" style={{ gap: 3, minWidth: 0 }}>
        <b>{r.name}</b>
        <span className="shelf-meta tiny tnum">
          <span><Icon name="people" size={13} stroke={2.4} />Serves {r.servings}<span className="sr">,</span></span>
          <span><Icon name="clock" size={13} stroke={2.4} />{totalMinutes(r)} min{(!brief || r.starred) && <span className="sr">,</span>}</span>
          {!brief && <span>saved {shortDay(r.savedAt)}{r.starred && <span className="sr">,</span>}</span>}
          {r.starred && <span className="sr">starred</span>}
        </span>
      </span>
      <span className="shelf-end" aria-hidden="true">
        {r.starred && <span className="shelf-star"><Icon name="star" size={15} stroke={2.4} /></span>}
        {busy ? <span className="dots" /> : <Icon name="chevronR" size={18} stroke={2.4} />}
      </span>
    </button>
  );
}

/** Rows the shape of the contents while they load, so nothing jumps when the recipes arrive. */
function ShelfLoading() {
  return (
    <>
      <p className="sr" role="status">Loading your recipes…</p>
      <ul className="shelf" aria-hidden="true">
        {[0, 1, 2].map((k) => (
          <li key={k} className="shelf-skel">
            <span className="tile shelf-tile" />
            <span className="col" style={{ gap: 8 }}><span className="skel-bar" /><span className="skel-bar" /></span>
          </li>
        ))}
      </ul>
    </>
  );
}

/** Making a new recipe, by hand or with AI. A full book says so instead, since a new one couldn't be saved. */
function MakeRow({ full, onMake }: { full: boolean; onMake: (how: RecipeMake) => void }) {
  if (full) return <p className="tiny">Your recipe book is full. Remove a recipe to make another.</p>;
  return (
    <div className="wrap">
      <button type="button" className="btn soft mini" onClick={() => onMake("write")}><Icon name="edit" size={15} stroke={2.3} /> Write a recipe</button>
      <button type="button" className="btn soft mini" onClick={() => onMake("plan")}><Icon name="plus" size={15} stroke={2.4} /> Plan with AI</button>
    </div>
  );
}

const summaryOf = (id: string, savedAt: number, r: DinnerRecipe, mark: Pick<RecipeMark, "starred" | "chapter">): SavedRecipeSummary => ({
  id, name: r.name, servings: r.servings, prepMinutes: r.prepMinutes, cookMinutes: r.cookMinutes, savedAt,
  starred: mark.starred, chapter: mark.chapter, items: r.ingredients.map((i) => i.item),
});

/**
 * The recipe book: the account's saved recipes, read as a book. Its contents list every recipe chapter by chapter;
 * a search reads names and ingredients, and Starred and "30 min or less" narrow it. A recipe opens on a page of its
 * own (see RecipePage), and the pages turn in the order the contents show. Outside a dinner's form a new recipe is
 * made here too, written by hand or planned with AI, and the whole book prints. Changing or removing a recipe never
 * changes a dinner that already uses it. Only Plan with AI calls the planner, so browsing costs nothing.
 */
export function RecipeLibrary({ onUse, onClose, start, make, owner, portions }: Props) {
  const uid = useId();
  const [list, setList] = useState<SavedRecipeSummary[] | null>(null);
  const [loadError, setLoadError] = useState("");
  const [attempt, setAttempt] = useState(0);
  const [view, setView] = useState<BookView>(WHOLE_BOOK);
  const [open, setOpen] = useState<SavedRecipe | null>(null);
  const [opening, setOpening] = useState(start ?? "");
  // Which way the open page was turned to, so it eases in from that side. None when it was opened from the contents.
  const [turned, setTurned] = useState<"next" | "prev" | undefined>(undefined);
  const [openError, setOpenError] = useState("");
  const [editing, setEditing] = useState(false);
  // A new recipe being written or planned, in place of the contents.
  const [making, setMaking] = useState<RecipeMake | null>(make ?? null);
  const [saving, setSaving] = useState(false);
  const [note, setNote] = useState("");
  const [print, setPrint] = useState<PrintJob | null>(null);
  const [printing, setPrinting] = useState(false);
  const [printError, setPrintError] = useState("");
  // One request at a time: a second tap while one is in flight does nothing.
  const pending = useRef(false);
  const headingRef = useRef<HTMLSpanElement>(null);
  // Moves focus to the heading of the view just opened, not to a control that's gone.
  const moveFocus = useRef(false);
  const searchRef = useRef<HTMLInputElement>(null);
  // On first load, focus moves from the heading to the search, unless the user has already moved on.
  const searchFocusPending = useRef(true);

  // Entering the panel: the heading takes focus, so keyboard users start at its top.
  useEffect(() => {
    headingRef.current?.focus();
  }, []);

  useEffect(() => {
    if (!list || !searchFocusPending.current) return;
    searchFocusPending.current = false;
    const active = document.activeElement;
    if (active === headingRef.current || active === document.body) searchRef.current?.focus();
  }, [list]);

  useEffect(() => {
    let live = true;
    listSavedRecipes()
      .then(({ recipes }) => { if (live) { setList(recipes); setLoadError(""); } })
      .catch((e) => { if (live) setLoadError(failure(e, "Your recipes couldn’t be loaded. Please try again.")); });
    return () => { live = false; };
  }, [attempt]);

  useEffect(() => {
    if (!moveFocus.current) return;
    moveFocus.current = false;
    headingRef.current?.focus();
  }, [open, editing, making]);

  const sections = useMemo(() => bookSections(list ?? [], view), [list, view]);
  const pages = useMemo(() => bookPages(sections), [sections]);
  const chapters = useMemo(() => chaptersOf(list ?? []), [list]);
  const startOpening = !!start && opening === start;
  const full = !!list && list.length >= SAVED_RECIPE_LIMIT;
  const narrowed = view.starred || view.quick || view.sort !== "newest";
  const set = (fields: Partial<BookView>) => setView((v) => ({ ...v, ...fields }));

  // Reads one recipe in full. State only changes in its callbacks, so opening on one from an effect is safe.
  const read = useCallback((id: string, way?: "next" | "prev") => getSavedRecipe(id)
    .then((saved) => {
      setTurned(way);
      setEditing(false);
      setOpen(saved);
      moveFocus.current = true;
    }, (e: unknown) => {
      if ((e as { status?: number }).status === 404) {
        // Gone already, say from another device: it leaves the contents too.
        setList((l) => l?.filter((r) => r.id !== id) ?? l);
        setOpenError("That recipe isn’t in your recipe book any more.");
      } else {
        setOpenError(failure(e, "That recipe couldn’t be opened. Please try again."));
      }
    })
    .finally(() => {
      pending.current = false;
      setOpening("");
    }), []);

  function openRecipe(id: string, way?: "next" | "prev") {
    if (pending.current) return;
    pending.current = true;
    setOpening(id);
    setOpenError("");
    setNote("");
    void read(id, way);
  }

  // Opened on one recipe, picked in People: read it straight away.
  useEffect(() => {
    if (!start) return;
    pending.current = true;
    void read(start);
  }, [start, read]);

  // Removes the open recipe. A failure is thrown for its page to say; one already gone is as good as removed.
  async function remove(saved: SavedRecipe) {
    if (pending.current) return;
    pending.current = true;
    try {
      await removeSavedRecipe(saved.id).catch((e: unknown) => {
        // Already gone, say from another device: the same as removing it here.
        if ((e as { status?: number }).status !== 404) throw e;
      });
      setList((l) => l?.filter((r) => r.id !== saved.id) ?? l);
      setOpen(null);
      setNote(`Removed ${saved.recipe.name}.`);
      moveFocus.current = true;
    } finally {
      pending.current = false;
    }
  }

  // Saves changes over the recipe, which then reads as the newest. Saved unchanged, nothing is sent.
  async function saveEdit(saved: SavedRecipe, next: DinnerRecipe) {
    if (canonicalRecipe(next) !== canonicalRecipe(saved.recipe)) {
      setSaving(true);
      try {
        const { savedAt } = await updateSavedRecipe(saved.id, next);
        setList((l) => l && [summaryOf(saved.id, savedAt, next, saved), ...l.filter((r) => r.id !== saved.id)]);
        setOpen({ ...saved, savedAt, recipe: next });
        setNote(`Saved your changes to ${next.name}.`);
      } catch (e) {
        // Gone already, say from another device: it leaves the contents too, and the editor says so.
        if ((e as { status?: number }).status === 404) setList((l) => l?.filter((r) => r.id !== saved.id) ?? l);
        throw e;
      } finally {
        setSaving(false);
      }
    }
    setEditing(false);
    moveFocus.current = true;
  }

  // The recipe's star, chapter or note was saved from its page: the page and the contents both show it.
  function marked(saved: SavedRecipe, mark: RecipeMark) {
    setOpen({ ...saved, ...mark });
    setList((l) => l?.map((r) => (r.id === saved.id ? { ...r, starred: mark.starred, chapter: mark.chapter } : r)) ?? l);
  }

  // The editor or planner that opens takes focus itself, at its heading.
  function startMaking(how: RecipeMake) {
    setOpenError("");
    setNote("");
    setMaking(how);
  }
  const stopMaking = () => { setMaking(null); moveFocus.current = true; };

  // Keeps a recipe written or planned here, then opens it. One already in the book opens as saved, with nothing added.
  async function create(next: DinnerRecipe) {
    setSaving(true);
    try {
      const { id, savedAt, duplicate } = await saveRecipeToLibrary(next);
      if (duplicate) {
        // As it's kept, with its star, chapter and note.
        setOpen(await getSavedRecipe(id));
      } else {
        const blank = { starred: false, chapter: "", note: "" };
        setList((l) => l && [summaryOf(id, savedAt, next, blank), ...l]);
        setOpen({ id, savedAt, ...blank, recipe: next });
      }
      setTurned(undefined);
      setMaking(null);
      setNote(duplicate ? `${next.name} was already in your recipe book, so nothing was added.` : `Saved ${next.name} to your recipe book.`);
      moveFocus.current = true;
    } finally {
      setSaving(false);
    }
  }

  // Every recipe in full, then the print dialog: the whole book with its cover and contents (see PrintSheet).
  async function printBook() {
    if (printing) return;
    setPrinting(true);
    setPrintError("");
    try {
      const { recipes } = await loadWholeBook();
      setPrint({ kind: "book", title: bookTitle(owner?.names ?? ""), owner, recipes });
    } catch (e) {
      setPrintError(failure(e, "The book couldn’t be got ready to print. Please try again."));
    } finally {
      setPrinting(false);
    }
  }

  // Each view is keyed, so switching between the contents and a recipe eases the new one in.
  if (open && editing) {
    return (
      <div key="edit" className="col lib-view" style={{ gap: 14, ...tintOf(open.id) }}>
        <div className="spread">
          <button type="button" className="btn ghost mini back" aria-label="Back to the recipe" disabled={saving}
            onClick={() => { setEditing(false); moveFocus.current = true; }}>
            <Icon name="chevronL" size={15} stroke={2.4} /> Recipe
          </button>
          {onClose && <button type="button" className="btn ghost mini" disabled={saving} onClick={onClose}>Close</button>}
        </div>
        <RecipeEditor recipe={open.recipe} saveLabel="Save changes" onSave={(next) => saveEdit(open, next)}
          onCancel={() => { setEditing(false); moveFocus.current = true; }}
          lead="Dinners that already use it keep their own copy." />
      </div>
    );
  }

  if (open) {
    const at = pages.findIndex((r) => r.id === open.id);
    const place: PagePlace | undefined = at < 0 ? undefined : { at: at + 1, of: pages.length, prev: pages[at - 1]?.id, next: pages[at + 1]?.id };
    return (
      <RecipePage key={open.id} saved={open} tint={tintOf(open.id)} chapters={chapters} place={place} turning={opening || undefined} from={turned}
        onTurn={openRecipe} status={note} onUse={onUse} portions={portions} onClose={onClose} titleRef={headingRef}
        onBack={() => { setOpen(null); setNote(""); moveFocus.current = true; }}
        onEdit={() => { setEditing(true); setNote(""); }}
        onRemove={() => remove(open)} onMarked={(mark) => marked(open, mark)} />
    );
  }

  if (making) {
    return (
      <div key="new" className="col lib-view" style={{ gap: 14 }}>
        <div className="spread">
          <button type="button" className="btn ghost mini back" aria-label="Back to the contents" disabled={saving} onClick={stopMaking}>
            <Icon name="chevronL" size={15} stroke={2.4} /> Contents
          </button>
        </div>
        {making === "write" ? (
          <RecipeEditor saveLabel="Save to recipe book" onSave={create} onCancel={stopMaking} />
        ) : (
          // No dinner to count plates from, so four portions to start.
          <RecipePlanner portions={4} onSave={create} onClose={stopMaking} />
        )}
      </div>
    );
  }

  const query = view.query.trim();
  const nothing = query ? `No recipes match “${query}”${view.starred || view.quick ? " here" : ""}.`
    : view.starred && view.quick ? `Nothing starred takes ${QUICK_MINUTES} minutes or less.`
    : view.starred ? "Nothing starred yet. Open a recipe and tap its star."
    : `Nothing here takes ${QUICK_MINUTES} minutes or less.`;
  return (
    <div key="list" className="col lib-view" style={{ gap: 12 }}>
      <div className="spread">
        <span className="kicker" ref={headingRef} tabIndex={-1}>{onClose ? "your recipe book" : "contents"}</span>
        <span className="row" style={{ gap: 8 }}>
          {!startOpening && !loadError && list && list.length > 0 && (
            <span className="chip static sm tnum" role="status">
              {pages.length === list.length
                ? <>{list.length} of {SAVED_RECIPE_LIMIT}<span className="sr"> recipes</span></>
                : `${pages.length} of ${list.length} showing`}
            </span>
          )}
          {onClose && <button type="button" className="btn ghost mini" onClick={onClose}>Close</button>}
        </span>
      </div>
      {note && <div className="banner good" role="status"><Icon name="check" size={20} /><span>{note}</span></div>}
      {openError && <p className="err" role="alert">{openError}</p>}
      {/* Not in a dinner's form, whose own Plan with AI plans around the group. Shown while loading, so nothing jumps. */}
      {!onUse && !startOpening && !loadError && <MakeRow full={full} onMake={startMaking} />}

      {startOpening ? (
        <>
          <p className="sr" role="status">Opening your recipe…</p>
          <div className="recipe-head skel" aria-hidden="true" style={tintOf(opening)}>
            <span className="tile shelf-tile" />
            <span className="col" style={{ gap: 8 }}><span className="skel-bar" /><span className="skel-bar" /></span>
          </div>
        </>
      ) : loadError ? (
        <div className="col" style={{ gap: 8 }}>
          <p className="err" role="alert">{loadError}</p>
          <div className="wrap">
            <button type="button" className="btn soft mini" onClick={() => { setLoadError(""); setList(null); setAttempt((a) => a + 1); }}>Try again</button>
          </div>
        </div>
      ) : !list ? (
        <ShelfLoading />
      ) : list.length === 0 ? (
        <div className="shelf-empty big" role="status">
          <Simmer size={60} />
          <b>No recipes in your book yet</b>
          <span className="sub">{onUse ? "Save one from a dinner, or write one from People." : "Write one, plan one with AI, or save one from a dinner."}</span>
        </div>
      ) : (
        <>
          <div className="findbar small">
            <Icon name="search" size={16} stroke={2.3} />
            <label className="sr" htmlFor={`${uid}-find`}>Search by name or ingredient</label>
            {/* Enter here must not submit a dinner form this list may sit in. */}
            <input ref={searchRef} id={`${uid}-find`} type="search" className="input" value={view.query} maxLength={150} placeholder="Search by name or ingredient" autoComplete="off"
              onChange={(e) => set({ query: e.target.value })} onKeyDown={(e) => { if (e.key === "Enter") e.preventDefault(); }} />
            {view.query && (
              <button type="button" className="iconbtn sm" aria-label="Clear search" onClick={() => { set({ query: "" }); searchRef.current?.focus(); }}>
                <Icon name="x" size={16} stroke={2.4} />
              </button>
            )}
          </div>
          {/* A handful of recipes needs no sorting out. Once narrowed, the ways back stay however few are left. */}
          {(list.length > 3 || narrowed) && (
            <div className="book-tools">
              <div className="wrap" role="group" aria-label="Show only">
                <button type="button" className={view.starred ? "chip on" : "chip"} aria-pressed={view.starred} onClick={() => set({ starred: !view.starred })}>
                  <Icon name="star" size={14} stroke={2.4} /> Starred
                </button>
                <button type="button" className={view.quick ? "chip on" : "chip"} aria-pressed={view.quick} onClick={() => set({ quick: !view.quick })}>
                  <Icon name="clock" size={14} stroke={2.4} /> {QUICK_MINUTES} min or less
                </button>
              </div>
              <label className="sr" htmlFor={`${uid}-sort`}>Order</label>
              <select id={`${uid}-sort`} className="sortpick" value={view.sort} onChange={(e) => set({ sort: e.target.value as BookSort })}>
                {BOOK_SORTS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
              </select>
            </div>
          )}
          {pages.length === 0 ? (
            <p className="sub" role="status">{nothing}</p>
          ) : sections.map((s) => (
            <section key={s.chapter || "\u0000"} className="chapter" aria-label={s.chapter || (chapters.length ? "No chapter" : "Recipes")}>
              {chapters.length > 0 && (
                <h3 className="chapter-h"><span>{s.chapter || "No chapter"}</span><span className="tiny tnum" aria-hidden="true">{s.recipes.length}</span></h3>
              )}
              <ul className="shelf">
                {s.recipes.map((r) => (
                  <li key={r.id}><ShelfRow recipe={r} busy={opening === r.id} onOpen={() => openRecipe(r.id)} /></li>
                ))}
              </ul>
            </section>
          ))}
          {!onUse && (
            <div className="col" style={{ gap: 6 }}>
              <div className="wrap">
                <button type="button" className="btn ghost mini" disabled={printing} aria-busy={printing} onClick={() => void printBook()}>
                  <Icon name="print" size={15} stroke={2.3} /> {printing ? "Getting it ready…" : "Print the book"}
                </button>
              </div>
              {printError && <p className="err" role="alert">{printError}</p>}
            </div>
          )}
        </>
      )}
      {print && <PrintSheet job={print} onDone={() => setPrint(null)} />}
    </div>
  );
}

/* ---------- the book in People: its cover, the front of it, and the ways to add to it ---------- */

const FRONT = 3;

/**
 * The recipe book, as a card in People: its cover, how much is in it, and the front of the book (starred recipes, then
 * the newest), each opening on its own page. The cover and Open the book open the contents, and new recipes are
 * written or planned from here. The card only lists, so nothing here calls the planner, and it catches up whenever a
 * recipe is saved, marked or removed anywhere.
 */
export function MyRecipes({ owner, onOpen, onNew }: { owner?: BookOwner; onOpen: (id?: string) => void; onNew: (how: RecipeMake) => void }) {
  const [list, setList] = useState<SavedRecipeSummary[] | null>(null);
  const [error, setError] = useState("");
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let live = true;
    // A reload that fails keeps the list already shown.
    const load = () => {
      listSavedRecipes()
        .then(({ recipes }) => { if (live) { setList(recipes); setError(""); } })
        .catch((e) => { if (live) setError(failure(e, "Your recipes couldn’t be loaded. Please try again.")); });
    };
    load();
    const stop = watchSavedRecipes(load);
    return () => { live = false; stop(); };
  }, [attempt]);

  const front = list ? frontOfBook(list, FRONT) : [];
  const full = !!list && list.length >= SAVED_RECIPE_LIMIT;
  const stars = list ? list.filter((r) => r.starred).length : 0;
  const chapters = list ? chaptersOf(list).length : 0;
  const inside = [stars ? `${stars} starred` : "", chapters ? plural(chapters, "chapter") : ""].filter(Boolean).join(", ");
  return (
    <section className="card bookcard" aria-labelledby="recipes-h">
      <div className="book-row">
        <button type="button" className="book-open" aria-label="Open your recipe book" onClick={() => onOpen()}>
          <BookCover owner={owner} />
        </button>
        <div className="col grow" style={{ gap: 4, alignItems: "flex-start" }}>
          <span className="kicker" id="recipes-h">recipe book</span>
          <span className="h2">{!list ? "Your recipes" : list.length ? plural(list.length, "recipe") : "Nothing in it yet"}</span>
          {list && (
            <span className="sub">{list.length ? inside || "Star the ones you cook most." : "Keep what you cook: write it, plan it with AI, or save it from a dinner."}</span>
          )}
          {!!list?.length && <button type="button" className="btn primary mini" style={{ marginTop: 6 }} onClick={() => onOpen()}><Icon name="book" size={15} stroke={2.3} /> Open the book</button>}
        </div>
      </div>
      {!list ? (
        error ? (
          <div className="col" style={{ gap: 8 }}>
            <p className="err" role="alert">{error}</p>
            <div className="wrap">
              <button type="button" className="btn soft mini" onClick={() => { setError(""); setAttempt((a) => a + 1); }}>Try again</button>
            </div>
          </div>
        ) : <ShelfLoading />
      ) : !!list.length && (
        <ul className="shelf">
          {front.map((r) => (
            <li key={r.id}><ShelfRow recipe={r} brief onOpen={() => onOpen(r.id)} /></li>
          ))}
        </ul>
      )}
      {(list || !error) && <MakeRow full={full} onMake={onNew} />}
    </section>
  );
}
