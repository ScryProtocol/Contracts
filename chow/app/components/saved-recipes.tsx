"use client";

import { useCallback, useEffect, useId, useMemo, useRef, useState, type CSSProperties, type ReactNode } from "react";
import type { Color, DinnerRecipe, MascotId, RecipeMark, SavedRecipe, SavedRecipeSummary } from "../lib/types";
import { getSavedRecipe, listSavedRecipes, loadWholeBook, removeSavedRecipe, saveRecipeToLibrary, updateSavedRecipe, watchSavedRecipes } from "../lib/client";
import { cookbookPage, cookbookSummary, isCookbookId, loadCookbook, type CookbookRecipe } from "../lib/cookbook";
import { deviceStorage } from "../lib/discover";
import { MASCOTS, mascotId } from "../lib/mascots";
import {
  BOOK_SORTS, BOOK_STYLES, QUICK_MINUTES, WHOLE_BOOK, anyPage, bookAsk, bookPages, bookSections, bookTitle, chapterKey, chaptersOf, frontOfBook, orList, readAvoid,
  saveAvoid, totalMinutes, type BookSort, type BookView,
} from "../lib/recipe-book";
import { DISH_KIND_LABEL, dishKind, kindsIn } from "../lib/recipe-kind";
import { AVOID_LIMITS, avoidList, holdsAvoided, readRecipe, readSearch, searchedAllergens } from "../lib/recipe-read";
import { SAVED_RECIPE_LIMIT, canonicalRecipe } from "../lib/saved-recipes";
import { withBase } from "../lib/base-path";
import { Icon } from "./icons";
import { RecipeEditor } from "./recipe-editor";
import { RecipePage, type PagePlace } from "./recipe-page";
import { RecipePlanner } from "./recipe-planner";
import { PrintSheet, type PrintJob } from "./recipe-print";
import { KIND_ICON, STYLE_ICON, StyleTag, dishIcon } from "./recipe-tags";
import { Simmer } from "./ui";
import { ALLERGENS, FOOD_STYLE_LABEL, failure, plural } from "./kit";

/** How a new recipe comes into the recipe book: written by hand, planned with AI from a short brief, or picked from the chow cookbook. */
export type RecipeMake = "write" | "plan" | "pick";
/** Which book's contents are showing: the account's own, or the cookbook that comes with chow (see ../lib/cookbook). */
type Shelf = "mine" | "chow";
/** Whose book it is: their household's names for its title, and their colour and character for its cover. */
export type BookOwner = { names: string; color?: Color; mascot?: MascotId };

type Props = {
  /** Given from a dinner's form: puts the recipe on the dinner. Left out from the profile, where recipes are read, cooked, made, changed or removed. */
  onUse?: (recipe: DinnerRecipe) => void;
  /** Given when shown inside a dinner's form, which stays open underneath with its draft. */
  onClose?: () => void;
  /** A recipe to open on, as picked in People. Back to the contents is then the whole book. */
  start?: string;
  /** Opens on making a new recipe, as picked in People, or on the chow cookbook to pick one from. Back to the contents is then the whole book. */
  make?: RecipeMake;
  /** Whose book it is, for the cover it prints with. */
  owner?: BookOwner;
  /** In a dinner's form: the plates to cook for, which a recipe's page offers to scale to. */
  portions?: number;
};

const shortDay = (at: number) => new Date(at).toLocaleDateString("en-GB", { day: "numeric", month: "short" });

const TINTS: Color[] = ["yolk", "salmon", "matcha", "sakura", "soda", "ube"];
// A recipe keeps its colour however the book around it changes: in People, in the contents, and on its own page.
export const tintVars = (c: Color) => ({ "--t": `var(--${c})`, "--ts": `var(--${c}-soft)`, "--te": `var(--${c}-edge)` }) as CSSProperties;
const tintOf = (id: string) => tintVars(TINTS[[...id].reduce((n, ch) => n + ch.charCodeAt(0), 0) % TINTS.length]!);

// The ribbon that marks a book's place: a candy colour that is never the cover's own.
const RIBBON: Record<Color, Color> = { yolk: "salmon", salmon: "soda", matcha: "sakura", sakura: "matcha", ube: "yolk", soda: "salmon" };
/** The chow cookbook's own cover: salmon, as chow's own cards are, unless that's the household's, and then soda. */
const cookbookColor = (own: Color): Color => (own === "salmon" ? "soda" : "salmon");
/** A book's colours, for all that's drawn as part of it: its cover and the cover's edge, the pale tint of its pages' world, and its ribbon. */
export function bookVars(color: Color): CSSProperties {
  return { "--bk": `var(--${color})`, "--bk-edge": `var(--${color}-edge)`, "--bk-soft": `var(--${color}-soft)`, "--rb": `var(--${RIBBON[color]}-edge)` } as CSSProperties;
}

/**
 * The book itself, closed: a cover in its household's colour with their character in a window cut into it and their
 * names on its label, a stitched edge, pages showing at the side, a ribbon keeping the place and a lunchbox band
 * holding it shut. Decorative: whatever opens the book says what it is in words.
 */
export function BookCover({ owner }: { owner?: BookOwner }) {
  return (
    <span className="book" aria-hidden="true" style={bookVars(owner?.color ?? "yolk")}>
      <span className="book-pages" />
      <span className="book-face">
        <span className="book-window"><img src={withBase(MASCOTS[mascotId(owner?.mascot)].src)} alt="" draggable={false} decoding="async" /></span>
        <span className="book-title">{bookTitle(owner?.names ?? "")}</span>
      </span>
      <span className="book-band" />
      <span className="book-ribbon" />
    </span>
  );
}

/**
 * One recipe in the contents, as a contents page sets a line: its candy tile, its name with its star where it has one,
 * and a dotted leader running to how long it takes. The tile shows what kind of dish it is (see ../lib/recipe-kind), a
 * tag says the food style it suits where it has no meat, and a last line names the allergens it holds, named or
 * pointed to by its ingredients (see ../lib/recipe-read). The icons space its facts out on screen; the hidden commas
 * do for screen readers. `brief`, on the book's card in People, leaves out when it was saved,
 * as a cookbook's recipe does, which was never saved; `kept` marks one of those already in the cook's own book; and
 * `plain`, on that card, leaves the allergens to the contents.
 */
function ShelfRow({ recipe: r, busy = false, brief = false, kept = false, plain = false, onOpen }: { recipe: SavedRecipeSummary; busy?: boolean; brief?: boolean; kept?: boolean; plain?: boolean; onOpen: () => void }) {
  const { style, holds } = readRecipe(r);
  const comma = <span className="sr">,</span>;
  return (
    <button type="button" className="shelf-row" data-recipe={r.id} aria-busy={busy} onClick={onOpen}>
      <span className="tile shelf-tile" aria-hidden="true" style={tintOf(r.id)}><Icon name={dishIcon(r)} size={20} /></span>
      <span className="shelf-main">
        <span className="shelf-line">
          {/* The marks ride inside the name, so they follow its last word however it wraps; neither has any text of its own. */}
          <b>
            {r.name}
            {r.starred && <span className="shelf-star" aria-hidden="true"><Icon name="star" size={13} stroke={2.4} /></span>}
            {kept && <span className="shelf-kept" aria-hidden="true" title="In your book"><Icon name="check" size={11} stroke={3.2} /></span>}
          </b>
          <span className="shelf-dots" aria-hidden="true" />
          <span className="shelf-time tnum">{busy ? <span className="dots" aria-hidden="true" /> : `${totalMinutes(r)} min`}</span>
        </span>
        <span className="shelf-meta tiny tnum">
          <span>{comma}<Icon name="people" size={13} stroke={2.4} />Serves {r.servings}</span>
          {style !== "meat" && <>{comma}<StyleTag style={style} /></>}
          {!brief && <span>{comma}saved {shortDay(r.savedAt)}</span>}
          {r.starred && <span className="sr">, starred</span>}
          {kept && <span className="sr">, in your book</span>}
        </span>
        {!plain && holds.length > 0 && <span className="shelf-has">{comma} Has {holds.map((a) => a.toLowerCase()).join(", ")}</span>}
      </span>
    </button>
  );
}

/** Rows the shape of the contents while they load, so nothing jumps when the recipes arrive. */
function ShelfLoading({ label = "Loading your recipes…" }: { label?: string }) {
  return (
    <>
      <p className="sr" role="status">{label}</p>
      <ul className="shelf" aria-hidden="true">
        {[0, 1, 2].map((k) => (
          <li key={k} className="shelf-skel">
            <span className="tile shelf-tile" />
            <span className="col" style={{ gap: 9 }}><span className="skel-bar" /><span className="skel-bar" /></span>
          </li>
        ))}
      </ul>
    </>
  );
}

/**
 * One line of things to narrow the contents by, running off the side where there are more than fit: swiped across on
 * a phone, and with an arrow at whichever end has more where there's a mouse. The arrows are for the pointer alone:
 * the keyboard and a screen reader go from chip to chip, and each comes into view as it's reached.
 */
function Rail({ name, label, children }: { name: string; label: ReactNode; children: ReactNode }) {
  const rail = useRef<HTMLDivElement>(null);
  const inner = useRef<HTMLSpanElement>(null);
  const [more, setMore] = useState({ back: false, on: false });
  const measure = useCallback(() => {
    const el = rail.current;
    if (!el) return;
    const back = el.scrollLeft > 4, on = el.scrollLeft + el.clientWidth < el.scrollWidth - 4;
    setMore((m) => (m.back === back && m.on === on ? m : { back, on }));
  }, []);
  // Measured when the line or what's on it changes size: the observer says so once to begin with, too.
  useEffect(() => {
    if (typeof ResizeObserver === "undefined" || !rail.current || !inner.current) return;
    const sizes = new ResizeObserver(measure);
    sizes.observe(rail.current);
    sizes.observe(inner.current);
    return () => sizes.disconnect();
  }, [measure]);
  const go = (way: 1 | -1) => rail.current?.scrollBy({ left: way * rail.current.clientWidth * 0.7, behavior: "smooth" });
  return (
    <div className={"railbox" + (more.back ? " back" : "") + (more.on ? " on" : "")}>
      <span className="rail-label" aria-hidden="true">{label}</span>
      <div className="rail-row">
        <div ref={rail} className="rail" role="group" aria-label={name} onScroll={measure}>
          <span ref={inner} className="rail-in">
            {children}
          </span>
        </div>
        {more.back && <button type="button" className="rail-go back" tabIndex={-1} aria-hidden="true" onClick={() => go(-1)}><Icon name="chevronL" size={14} stroke={2.8} /></button>}
        {more.on && <button type="button" className="rail-go on" tabIndex={-1} aria-hidden="true" onClick={() => go(1)}><Icon name="chevronR" size={14} stroke={2.8} /></button>}
      </div>
    </div>
  );
}

/**
 * Making a new recipe, by hand or with AI, and, on the book's card in People (`pick`), choosing one from the chow
 * cookbook. A full book says so instead, since a new one couldn't be saved.
 */
function MakeRow({ full, pick = false, onMake }: { full: boolean; pick?: boolean; onMake: (how: RecipeMake) => void }) {
  if (full) return <p className="tiny">Your recipe book is full. Remove a recipe to make another.</p>;
  return (
    <div className="make-row">
      <button type="button" className="make" onClick={() => onMake("write")}><span className="make-ic"><Icon name="edit" size={16} stroke={2.3} /></span>Write a recipe</button>
      <button type="button" className="make" onClick={() => onMake("plan")}><span className="make-ic"><Icon name="plus" size={16} stroke={2.5} /></span>Plan with AI</button>
      {pick && <button type="button" className="make" onClick={() => onMake("pick")}><span className="make-ic"><Icon name="book" size={16} stroke={2.3} /></span>Browse the cookbook</button>}
    </div>
  );
}

const summaryOf = (id: string, savedAt: number, r: DinnerRecipe, mark: Pick<RecipeMark, "starred" | "chapter">): SavedRecipeSummary => ({
  id, name: r.name, servings: r.servings, prepMinutes: r.prepMinutes, cookMinutes: r.cookMinutes, savedAt,
  starred: mark.starred, chapter: mark.chapter, items: r.ingredients.map((i) => i.item), allergens: r.allergens,
});
/** A recipe's name as two books are compared by it: the cookbook's "Tarka dal" is in a book that has a "tarka dal". */
const nameKey = (name: string) => chapterKey(name);

/**
 * The recipe book: the account's saved recipes, read as a book, and beside it the chow cookbook, the recipes that
 * come with chow. Either book's contents list every recipe chapter by chapter (the cookbook's chapters are its
 * cuisines); a search reads names and ingredients, and the contents narrow to what's free from the allergens, or
 * anything else, someone can't eat, to a kind of dish, to one chapter, to the starred, to what's on the table in half
 * an hour and to what suits a way of eating. What to leave out is one press, always in view, and can be typed into
 * the search as it would be said ("no nuts", "dairy-free", "coeliac"); it's kept on the device, since an allergy
 * doesn't change between visits, and it goes by what each recipe names and what its ingredients' names point to (see
 * ../lib/recipe-read): a help in choosing, never a promise. Each recipe's row names the allergens it holds.
 * A recipe opens on a page of its own (see RecipePage), and the pages turn in the order the contents show. A cookbook
 * recipe is cooked from, put on a dinner or added to the cook's own book, where it's theirs to change. Outside a
 * dinner's form a new recipe is made here too, written by hand or planned with AI, and the whole book prints. Changing
 * or removing a recipe never changes a dinner that already uses it. Only Plan with AI calls the planner, so browsing
 * costs nothing.
 */
export function RecipeLibrary({ onUse, onClose, start, make, owner, portions }: Props) {
  const uid = useId();
  const [list, setList] = useState<SavedRecipeSummary[] | null>(null);
  const [loadError, setLoadError] = useState("");
  const [attempt, setAttempt] = useState(0);
  const [shelf, setShelf] = useState<Shelf>(make === "pick" ? "chow" : "mine");
  // The cookbook's recipes, fetched the first time its contents are asked for.
  const [cookbook, setCookbook] = useState<CookbookRecipe[] | null>(null);
  const [cookbookError, setCookbookError] = useState("");
  const [cookbookAttempt, setCookbookAttempt] = useState(0);
  // What to leave out comes from this device, where it was last set.
  const [view, setView] = useState<BookView>(() => ({ ...WHOLE_BOOK, avoid: readAvoid(deviceStorage()) }));
  // Typing in something to leave out that's none of the 14.
  const [filtersOpen, setFiltersOpen] = useState(false);
  const lastRow = useRef<{ id: string; top: number } | null>(null);
  const [otherOpen, setOtherOpen] = useState(false);
  const [avoidDraft, setAvoidDraft] = useState("");
  const [open, setOpen] = useState<SavedRecipe | null>(null);
  const [opening, setOpening] = useState(start ?? "");
  // Which way the open page was turned to, so it eases in from that side. None when it was opened from the contents.
  const [turned, setTurned] = useState<"next" | "prev" | undefined>(undefined);
  const [openError, setOpenError] = useState("");
  const [editing, setEditing] = useState(false);
  // A new recipe being written or planned, in place of the contents.
  const [making, setMaking] = useState<"write" | "plan" | null>(make && make !== "pick" ? make : null);
  const [saving, setSaving] = useState(false);
  // A cookbook recipe being added to the cook's own book, and why it couldn't be.
  const [adding, setAdding] = useState(false);
  const [addError, setAddError] = useState("");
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
  const avoidRef = useRef<HTMLInputElement>(null);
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
    if (shelf !== "chow" || cookbook) return;
    let live = true;
    loadCookbook().then(
      (all) => { if (live) { setCookbook(all); setCookbookError(""); } },
      () => { if (live) setCookbookError("The cookbook couldn’t be loaded. Please try again."); },
    );
    return () => { live = false; };
  }, [shelf, cookbook, cookbookAttempt]);

  useEffect(() => {
    if (!moveFocus.current) return;
    moveFocus.current = false;
    const heading = headingRef.current;
    if (!open && !making && lastRow.current) {
      const { id, top } = lastRow.current;
      lastRow.current = null;
      const sheet = heading?.closest(".sheet");
      const row = Array.from(sheet?.querySelectorAll<HTMLButtonElement>("[data-recipe]") ?? [])
        .find((button) => button.dataset.recipe === id);
      if (row && sheet) {
        sheet.scrollTop = top;
        row.focus({ preventScroll: true });
        return;
      }
    }
    heading?.focus();
  }, [open, editing, making]);

  const avoid = view.avoid;
  useEffect(() => { saveAvoid(deviceStorage(), avoid); }, [avoid]);

  const browsing = shelf === "chow";
  const shelved = useMemo(() => cookbook?.map(cookbookSummary) ?? [], [cookbook]);
  const showing = useMemo(() => (browsing ? shelved : list ?? []), [browsing, shelved, list]);
  // The cookbook has no stars and nothing newer than anything else: it reads A to Z unless asked for the quickest.
  const sort: BookSort = browsing && view.sort === "newest" ? "name" : view.sort;
  const chapters = useMemo(() => chaptersOf(list ?? []), [list]);
  // The chapters of the book that's showing: the cookbook's are its cuisines.
  const shelfChapters = useMemo(() => (browsing ? chaptersOf(showing) : chapters), [browsing, showing, chapters]);
  // A kind of dish or a chapter narrows a book that has any of it: asked for in one book, it's let be in the other.
  const kindOn = view.kind && showing.some((r) => dishKind(r) === view.kind) ? view.kind : "";
  const chapterOn = shelfChapters.find((c) => chapterKey(c) === chapterKey(view.chapter)) ?? "";
  const asked = useMemo((): BookView => ({ ...view, sort, starred: view.starred && !browsing, kind: kindOn, chapter: chapterOn }), [view, sort, browsing, kindOn, chapterOn]);
  const sections = useMemo(() => bookSections(showing, asked), [showing, asked]);
  const pages = useMemo(() => bookPages(sections), [sections]);
  // What there is to narrow to goes by everything else asked for: the kinds of dish among the recipes any kind would
  // show, and how many each chapter would. The one that's on stays, with none to show, so it can be let go of.
  const kinds = useMemo(() => {
    const found = kindsIn(bookPages(bookSections(showing, { ...asked, kind: "" })));
    return kindOn && !found.some((k) => k.kind === kindOn) ? [...found, { kind: kindOn, count: 0 }] : found;
  }, [showing, asked, kindOn]);
  const perChapter = useMemo(() => new Map(bookSections(showing, { ...asked, chapter: "" }).map((s) => [chapterKey(s.chapter), s.recipes.length])), [showing, asked]);
  const mine = useMemo(() => new Set((list ?? []).map((r) => nameKey(r.name))), [list]);
  const ask = useMemo(() => bookAsk(view), [view]);
  const leftOut = useMemo(() => showing.filter((r) => holdsAvoided(r, ask.avoid).length).length, [showing, ask]);
  const hints = useMemo(() => searchedAllergens(ask.words), [ask]);
  const startOpening = !!start && opening === start;
  const full = !!list && list.length >= SAVED_RECIPE_LIMIT;
  const queryAvoid = useMemo(() => readSearch(view.query).avoid, [view.query]);
  const set = (fields: Partial<BookView>) => setView((v) => ({ ...v, ...fields }));
  const typed = avoid.filter((a) => !ALLERGENS.includes(a));
  const toggleAvoid = (a: string) => set({ avoid: avoid.includes(a) ? avoid.filter((x) => x !== a) : avoidList([...avoid, a]) });
  function addAvoid() {
    if (!avoidDraft.trim()) return;
    set({ avoid: avoidList([...avoid, avoidDraft]) });
    setAvoidDraft("");
    avoidRef.current?.focus();
  }
  // A word being searched for that names an allergen, taken the other way: out of the search, and left out.
  function leaveOut(hint: { word: string; avoid: string[] }) {
    // The word is letters alone, or "tree nuts": nothing in it for a pattern to trip on.
    const word = new RegExp(`(^|\\s)${hint.word.replace(/[\s-]+/g, "[\\s-]+")}(?=\\s|$)`, "i");
    set({ avoid: avoidList([...avoid, ...hint.avoid]), query: view.query.replace(word, " ").replace(/\s+/g, " ").trim() });
    searchRef.current?.focus();
  }
  // One of the pages showing, any of them: for when choosing is the hard part.
  function surprise() {
    const pick = anyPage(pages);
    if (pick) openRecipe(pick.id);
  }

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
    if (!way) lastRow.current = { id, top: headingRef.current?.closest(".sheet")?.scrollTop ?? 0 };
    setOpenError("");
    setAddError("");
    setNote("");
    // A cookbook recipe is already here: nothing to wait for.
    if (isCookbookId(id)) {
      const found = cookbook?.find((c) => c.id === id);
      if (!found) return;
      setTurned(way);
      setEditing(false);
      setOpen(cookbookPage(found));
      moveFocus.current = true;
      return;
    }
    pending.current = true;
    setOpening(id);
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
    if (how === "pick") setShelf("chow");
    else setMaking(how);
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
      setShelf("mine");
      setNote(duplicate ? `${next.name} was already in your recipe book, so nothing was added.` : `Saved ${next.name} to your recipe book.`);
      moveFocus.current = true;
    } finally {
      setSaving(false);
    }
  }

  // Adds the open cookbook recipe to the cook's own book, as written: a copy, theirs to change. The page stays open.
  async function add(recipe: DinnerRecipe) {
    if (pending.current) return;
    pending.current = true;
    setAdding(true);
    setAddError("");
    setNote("");
    try {
      const { id, savedAt, duplicate } = await saveRecipeToLibrary(recipe);
      if (!duplicate) setList((l) => l && [summaryOf(id, savedAt, recipe, { starred: false, chapter: "" }), ...l]);
      setNote(duplicate ? `${recipe.name} was already in your recipe book.` : `Added ${recipe.name} to your recipe book.`);
    } catch (e) {
      setAddError(failure(e, "That recipe couldn’t be added to your book. Please try again."));
    } finally {
      pending.current = false;
      setAdding(false);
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

  // The book that's open, drawn as one: the cover's board in its colour, and on it a page of paper. The cook's own is
  // in their household's colour, as its cover is in People; the chow cookbook has a cover of its own.
  const own = owner?.color ?? "yolk";
  const mineVars = bookVars(own), chowVars = bookVars(cookbookColor(own));

  // Each view is keyed, so switching between the contents and a recipe eases the new one in.
  if (open && editing) {
    return (
      <div key="edit" className="col lib-view" style={{ ...tintOf(open.id), ...mineVars }}>
        <div className="bk">
          <div className="bk-band bk-bar">
            <button type="button" className="btn ghost mini back" aria-label="Back to the recipe" disabled={saving}
              onClick={() => { setEditing(false); moveFocus.current = true; }}>
              <Icon name="chevronL" size={15} stroke={2.4} /> Recipe
            </button>
            {onClose && <button type="button" className="btn ghost mini" disabled={saving} onClick={onClose}>Close</button>}
          </div>
          <div className="bk-page">
            <RecipeEditor recipe={open.recipe} saveLabel="Save changes" onSave={(next) => saveEdit(open, next)}
              onCancel={() => { setEditing(false); moveFocus.current = true; }}
              lead="Dinners that already use it keep their own copy." />
          </div>
        </div>
      </div>
    );
  }

  if (open) {
    const at = pages.findIndex((r) => r.id === open.id);
    const place: PagePlace | undefined = at < 0 ? undefined : { at: at + 1, of: pages.length, prev: pages[at - 1]?.id, next: pages[at + 1]?.id };
    return (
      <RecipePage key={open.id} saved={open} tint={{ ...tintOf(open.id), ...(isCookbookId(open.id) ? chowVars : mineVars) }} chapters={chapters} place={place} turning={opening || undefined} from={turned}
        onTurn={openRecipe} status={note} onUse={onUse} portions={portions} onClose={onClose} titleRef={headingRef} avoid={ask.avoid}
        outside={isCookbookId(open.id) ? {
          from: `chow cookbook${open.chapter ? `, ${open.chapter}` : ""}`, lead: true,
          inBook: mine.has(nameKey(open.recipe.name)), full, adding, error: addError, onAdd: () => void add(open.recipe),
        } : undefined}
        onBack={() => { setOpen(null); setNote(""); setAddError(""); moveFocus.current = true; }}
        onEdit={() => { setEditing(true); setNote(""); }}
        onRemove={() => remove(open)} onMarked={(mark) => marked(open, mark)} />
    );
  }

  if (making) {
    return (
      <div key="new" className="col lib-view" style={mineVars}>
        <div className="bk">
          <div className="bk-band bk-bar">
            <button type="button" className="btn ghost mini back" aria-label="Back to the contents" disabled={saving} onClick={stopMaking}>
              <Icon name="chevronL" size={15} stroke={2.4} /> Contents
            </button>
          </div>
          <div className="bk-page">
            {making === "write" ? (
              <RecipeEditor saveLabel="Save to recipe book" onSave={create} onCancel={stopMaking} />
            ) : (
              // No dinner to count plates from, so four portions to start.
              <RecipePlanner portions={4} onSave={create} onClose={stopMaking} />
            )}
          </div>
        </div>
      </div>
    );
  }

  const query = view.query.trim();
  const fits = [ask.style ? FOOD_STYLE_LABEL[ask.style].toLowerCase() : "", ask.avoid.length ? `free from ${orList(ask.avoid)}` : ""].filter(Boolean).join(" and ");
  const starry = view.starred && !browsing;
  const quickly = `${QUICK_MINUTES} minutes or less`;
  // "No starred curries in Weeknights are vegan and free from sesame and take 30 minutes or less."
  const noneOfThose = `No ${starry ? "starred " : ""}${kindOn ? DISH_KIND_LABEL[kindOn].toLowerCase() : "recipes"}${chapterOn ? ` in ${chapterOn}` : ""}`
    + ([fits ? ` are ${fits}` : "", view.quick ? ` take ${quickly}` : ""].filter(Boolean).join(" and") || (starry ? " yet" : "")) + ".";
  const nothing = query ? `No recipes match “${query}”${starry || view.quick || view.style || avoid.length || kindOn || chapterOn ? " here" : ""}.`
    : kindOn || chapterOn ? noneOfThose
    : fits ? `Nothing ${starry ? "starred " : ""}here is ${fits}${view.quick ? ` and takes ${quickly}` : ""}.`
    : starry && view.quick ? `Nothing starred takes ${quickly}.`
    : starry ? "Nothing starred yet. Open a recipe and tap its star."
    : `Nothing here takes ${quickly}.`;
  const chaptered = browsing || chapters.length > 0;
  const ready = browsing ? !!cookbook && !cookbookError : !startOpening && !loadError && !!list && list.length > 0;
  // Something pressed to narrow by, besides what's left out, which has its own way back.
  const activeFilters = [starry && "Starred", view.style && FOOD_STYLE_LABEL[view.style], kindOn && DISH_KIND_LABEL[kindOn], chapterOn].filter(Boolean);
  const pressed = view.quick || activeFilters.length > 0;
  const clearFilters = () => setView((v) => ({ ...WHOLE_BOOK, query: v.query, sort: v.sort, avoid: v.avoid }));
  const chapterWord = browsing ? "cuisines" : "chapters";

  // Finding and narrowing: the same for either book, but for the star, which only the cook's own has.
  const tools = (
    <>
      <div className="findbar small">
        <Icon name="search" size={16} stroke={2.3} />
        <label className="sr" htmlFor={`${uid}-find`}>Search by name or ingredient</label>
        {/* Enter here must not submit a dinner form this list may sit in. */}
        <input ref={searchRef} id={`${uid}-find`} type="search" className="input" value={view.query} maxLength={150} placeholder="Search, or say “curry no nuts”" autoComplete="off"
          onChange={(e) => set({ query: e.target.value })} onKeyDown={(e) => { if (e.key === "Enter") e.preventDefault(); }} />
        {view.query && (
          <button type="button" className="iconbtn sm" aria-label="Clear search" onClick={() => { set({ query: "" }); searchRef.current?.focus(); }}>
            <Icon name="x" size={16} stroke={2.4} />
          </button>
        )}
      </div>
      {hints.length > 0 && (
        <div className="wrap" role="group" aria-label="Or leave it out">
          {hints.map((h) => (
            <button key={h.word} type="button" disabled={avoidList([...avoid, ...h.avoid], Infinity).length > AVOID_LIMITS.count} className="chip hint" onClick={() => leaveOut(h)}>
              <Icon name="without" size={14} stroke={2.4} /> Leave out {orList(h.avoid)} instead
            </button>
          ))}
        </div>
      )}
      {(showing.length > 3 || pressed || view.sort !== "newest" || avoid.length > 0) && <>
        <div className="book-filter-bar">
          <button type="button" className="chip" aria-expanded={filtersOpen} aria-controls={`${uid}-filters`} onClick={() => setFiltersOpen(!filtersOpen)}>
            Filters <Icon name={filtersOpen ? "chevronU" : "chevronD"} size={15} stroke={2.5} />
          </button>
          <button type="button" className={view.quick ? "chip on" : "chip"} aria-pressed={view.quick} onClick={() => set({ quick: !view.quick })}>
            <Icon name="clock" size={14} stroke={2.4} /> {QUICK_MINUTES} min or less
          </button>
        </div>
        {!filtersOpen && activeFilters.length > 0 && <span className="tiny">{activeFilters.join(" · ")}</span>}
        <div id={`${uid}-filters`} hidden={!filtersOpen}>
          <div className="book-tools">
            <Rail name="Leave out recipes with" label="free from">
              {ALLERGENS.map((a) => (
                <button key={a} type="button" className={avoid.includes(a) ? "chip on" : "chip"} aria-pressed={avoid.includes(a)} disabled={!avoid.includes(a) && avoid.length >= AVOID_LIMITS.count} onClick={() => toggleAvoid(a)}>{a}</button>
              ))}
              {typed.map((a) => (
                <button key={a} type="button" className="chip on" aria-pressed="true" onClick={() => toggleAvoid(a)}>{a} <Icon name="x" size={13} stroke={2.6} /></button>
              ))}
              <button type="button" className="chip" aria-expanded={otherOpen} aria-controls={`${uid}-other`} onClick={() => setOtherOpen(!otherOpen)}>
                <Icon name="plus" size={13} stroke={2.6} /> Something else
              </button>
            </Rail>
            {otherOpen && (
              <div id={`${uid}-other`} className="findbar small">
                <label className="sr" htmlFor={`${uid}-avoid`}>Anything else to leave out</label>
                <input ref={avoidRef} id={`${uid}-avoid`} className="input" value={avoidDraft} maxLength={AVOID_LIMITS.word} placeholder="Anything else, like kiwi" autoComplete="off"
                  disabled={avoid.length >= AVOID_LIMITS.count} onChange={(e) => setAvoidDraft(e.target.value)}
                  onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); addAvoid(); } }} />
                <button type="button" className="btn primary mini" disabled={!avoidDraft.trim()} onClick={addAvoid}>Leave out</button>
              </div>
            )}
            {kinds.length > 1 || kindOn ? (
              <Rail name="Kind of dish" label="dish">
                {kinds.map(({ kind, count }) => (
                  <button key={kind} type="button" className={kindOn === kind ? "chip on" : "chip"} aria-pressed={kindOn === kind} onClick={() => set({ kind: kindOn === kind ? "" : kind })}>
                    <Icon name={KIND_ICON[kind]} size={15} stroke={2.3} /> {DISH_KIND_LABEL[kind]}<span className="chip-n tnum" aria-hidden="true">{count}</span>
                  </button>
                ))}
              </Rail>
            ) : null}
            <Rail name="Show only" label="show">
              {!browsing && (
                <button type="button" className={view.starred ? "chip on" : "chip"} aria-pressed={view.starred} onClick={() => set({ starred: !view.starred })}>
                  <Icon name="star" size={14} stroke={2.4} /> Starred
                </button>
              )}
              {BOOK_STYLES.map((style) => (
                <button key={style} type="button" className={view.style === style ? "chip on" : "chip"} aria-pressed={view.style === style}
                  onClick={() => set({ style: view.style === style ? "" : style })}>
                  <Icon name={STYLE_ICON[style]} size={14} stroke={2.4} /> {FOOD_STYLE_LABEL[style]}
                </button>
              ))}
            </Rail>
            <div className="spread picks">
              {shelfChapters.length > 1 ? (
                <>
                  <label className="sr" htmlFor={`${uid}-chapter`}>{browsing ? "Cuisine" : "Chapter"}</label>
                  <select id={`${uid}-chapter`} className={chapterOn ? "sortpick on" : "sortpick"} value={chapterOn} onChange={(e) => set({ chapter: e.target.value })}>
                    <option value="">All {chapterWord}</option>
                    {shelfChapters.map((c) => {
                      const count = perChapter.get(chapterKey(c)) ?? 0;
                      return <option key={c} value={c} disabled={!count && c !== chapterOn}>{c} ({count})</option>;
                    })}
                  </select>
                </>
              ) : <span />}
              <label className="sr" htmlFor={`${uid}-sort`}>Order</label>
              <select id={`${uid}-sort`} className="sortpick" value={sort} onChange={(e) => set({ sort: e.target.value as BookSort })}>
                {BOOK_SORTS.filter((o) => !browsing || o.value !== "newest").map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
              </select>
            </div>
          </div>
        </div>
        {pressed && <button type="button" className="linkbtn reset-filters" onClick={clearFilters}>Clear the filters</button>}
      </>}
      {ask.avoid.length > 0 && (
        <div className="left-out">
          <Icon name="without" size={15} stroke={2.4} />
          <span className="tiny">Leaving out anything with {orList(ask.avoid)}{leftOut > 0 ? `: ${plural(leftOut, "recipe")} hidden` : ""}.</span>
          {avoid.length > 0 && <button type="button" className="btn ghost mini" onClick={() => set({ avoid: [] })}>Clear saved exclusions</button>}
          <span className="left-out-note">
            {avoid.length > 0 && `Saved on this device · ${orList(avoid)}. `}
            {queryAvoid.length > 0 && `From your search · ${orList(queryAvoid)}. `}
            Based on listed ingredients and allergens, so check the labels before you cook.
          </span>
        </div>
      )}
    </>
  );
  // A chapter's name is on an index tab in a candy colour: each the next colour along from the one before, whatever
  // else is narrowed away, and never the cover's own, so no tab is lost against the board. Recipes in no chapter are
  // behind a stitched, empty one.
  const tabColors = TINTS.filter((c) => c !== (browsing ? cookbookColor(own) : own));
  const tabTint = (chapter: string) => tintVars(tabColors[Math.max(0, shelfChapters.findIndex((c) => chapterKey(c) === chapterKey(chapter))) % tabColors.length]!);
  const shelves = pages.length === 0 ? (
    <div className="col" style={{ gap: 8, alignItems: "flex-start" }}>
      <p className="sub" role="status">{nothing}</p>
      {query && <button type="button" className="btn soft mini" onClick={() => searchRef.current?.focus()}>Edit search</button>}
    </div>
  ) : sections.map((s) => (
    <section key={s.chapter || "\u0000"} className={s.chapter ? "chapter" : "chapter loose"} aria-label={s.chapter || (chaptered ? "No chapter" : "Recipes")}
      style={s.chapter ? tabTint(s.chapter) : undefined}>
      {chaptered && (
        <h3 className="chapter-h"><span>{s.chapter || "No chapter"}</span><span className="tiny tnum" aria-hidden="true">{s.recipes.length}</span></h3>
      )}
      <ul className="shelf">
        {s.recipes.map((r) => (
          <li key={r.id}><ShelfRow recipe={r} brief={browsing} kept={browsing && mine.has(nameKey(r.name))} busy={opening === r.id} onOpen={() => openRecipe(r.id)} /></li>
        ))}
      </ul>
    </section>
  ));

  // What's on the cover's board above the page: in the cook's own book, the ways to add a recipe (not in a dinner's
  // form, whose own Plan with AI plans around the group; shown while loading, so nothing jumps), and in the cookbook,
  // Simmer saying what's in it, with a recipe picked for whoever can't choose.
  const band = browsing ? cookbook && !cookbookError && (
    <div className="bk-band cookbook-lead">
      <Simmer size={42} />
      <span className="col grow" style={{ gap: 1 }}>
        <b>{plural(cookbook.length, "recipe")} to start from</b>
        {onUse && <span className="sub">Use one for this dinner.</span>}
      </span>
      <button type="button" className="iconbtn" aria-label="Surprise me" title="Surprise me" disabled={!pages.length} onClick={surprise}>
        <Icon name="dice" size={20} stroke={2.2} />
      </button>
    </div>
  ) : !onUse && !startOpening && !loadError && <div className="bk-band"><MakeRow full={full} onMake={startMaking} /></div>;
  const tabs: { value: Shelf; label: string; vars: CSSProperties }[] = [
    { value: "mine", label: "Your book", vars: mineVars }, { value: "chow", label: "Cookbook", vars: chowVars },
  ];

  return (
    <div key="list" className="col lib-view" style={browsing ? chowVars : mineVars}>
      {/* The two books are index tabs standing up from the open one's cover, each in its own book's colour. */}
      {(!startOpening || onClose) && (
        <div className="bk-top">
          {!startOpening ? (
            <div className="bk-tabs" role="group" aria-label="Which book">
              {tabs.map((t) => (
                <button key={t.value} type="button" className={shelf === t.value ? "bk-tab on" : "bk-tab"} aria-pressed={shelf === t.value} style={t.vars}
                  onClick={() => { if (shelf !== t.value) { setShelf(t.value); setOpenError(""); setNote(""); } }}>
                  {t.label}
                </button>
              ))}
            </div>
          ) : <span />}
          {onClose && <button type="button" className="btn ghost mini" onClick={onClose}>Close</button>}
        </div>
      )}
      <div className={startOpening ? "bk" : "bk tabbed"}>
        {band}
        <div className="bk-page">
          <div className={startOpening ? "sr" : "bk-head"}>
            <span className="bk-h" ref={headingRef} tabIndex={-1}>{browsing ? "the chow cookbook" : onClose ? "your recipe book" : "contents"}</span>
            {ready && (
              <span className="bk-count tnum" role="status">
                {pages.length !== showing.length ? `${pages.length} of ${showing.length} showing`
                  : browsing ? plural(showing.length, "recipe")
                  : <>{showing.length} of {SAVED_RECIPE_LIMIT}<span className="sr"> recipes</span></>}
              </span>
            )}
          </div>
          {note && <div className="banner good" role="status"><Icon name="check" size={20} /><span>{note}</span></div>}
          {openError && <p className="err" role="alert">{openError}</p>}

          {browsing ? (
            cookbookError ? (
              <div className="col" style={{ gap: 8 }}>
                <p className="err" role="alert">{cookbookError}</p>
                <div className="wrap">
                  <button type="button" className="btn soft mini" onClick={() => { setCookbookError(""); setCookbookAttempt((a) => a + 1); }}>Try again</button>
                </div>
              </div>
            ) : !cookbook ? (
              <ShelfLoading label="Opening the cookbook…" />
            ) : (
              <>
                {tools}
                {shelves}
              </>
            )
          ) : startOpening ? (
            <>
              <p className="sr" role="status">Opening your recipe…</p>
              <div className="recipe-head skel" aria-hidden="true" style={tintOf(opening)}>
                <span className="recipe-id"><span className="tile shelf-tile" /><span className="skel-bar" /></span>
                <span className="skel-bar" />
                <span className="skel-bar" />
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
              <button type="button" className="btn primary mini" style={{ marginTop: 10 }} onClick={() => setShelf("chow")}>
                <Icon name="book" size={15} stroke={2.3} /> Browse the chow cookbook
              </button>
            </div>
          ) : (
            <>
              {tools}
              {shelves}
              {!onUse && (
                <div className="bk-end">
                  <button type="button" className="btn ghost mini" disabled={printing} aria-busy={printing} onClick={() => void printBook()}>
                    <Icon name="print" size={15} stroke={2.3} /> {printing ? "Getting it ready…" : "Print the book"}
                  </button>
                  {printError && <p className="err" role="alert">{printError}</p>}
                </div>
              )}
            </>
          )}
        </div>
      </div>
      {print && <PrintSheet job={print} onDone={() => setPrint(null)} />}
    </div>
  );
}

/* ---------- the book in People: its cover, the front of it, and the ways to add to it ---------- */

const FRONT = 3;

/**
 * The recipe book, as a card in People: its cover, how much is in it, and the front of the book (starred recipes, then
 * the newest), each opening on its own page. The cover and Open the book open the contents, and new recipes are
 * written, planned or picked from the chow cookbook from here. The card only lists, so nothing here calls the planner, and it catches up whenever a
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
    <section className="card bookcard" aria-labelledby="recipes-h" style={bookVars(owner?.color ?? "yolk")}>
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
          {!!list?.length && <button type="button" className="btn primary mini" style={{ marginTop: 6 }} onClick={() => onOpen()}>Open the book</button>}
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
            <li key={r.id}><ShelfRow recipe={r} brief plain onOpen={() => onOpen(r.id)} /></li>
          ))}
        </ul>
      )}
      {(list || !error) && <MakeRow full={full} pick onMake={onNew} />}
    </section>
  );
}
