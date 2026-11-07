"use client";

import { useCallback, useEffect, useId, useRef, useState, type CSSProperties } from "react";
import type { Color, DinnerRecipe, SavedRecipe, SavedRecipeSummary } from "../lib/types";
import { getSavedRecipe, listSavedRecipes, removeSavedRecipe, saveRecipeToLibrary, updateSavedRecipe, watchSavedRecipes } from "../lib/client";
import { SAVED_RECIPE_LIMIT, canonicalRecipe } from "../lib/saved-recipes";
import { Icon } from "./icons";
import { RecipeEditor } from "./recipe-editor";
import { RecipeCard, RecipePlanner } from "./recipe-planner";
import { Simmer } from "./ui";
import { failure, plural } from "./kit";

/** How a new recipe is made in My recipes: written by hand, or planned with AI from a short brief. */
export type RecipeMake = "write" | "plan";

type Props = {
  /** Given from a dinner's form: applies the recipe exactly as saved. Left out from the profile, where recipes are read, made, changed or removed. */
  onUse?: (recipe: DinnerRecipe) => void;
  /** Given when shown inside a dinner's form, which stays open underneath with its draft. */
  onClose?: () => void;
  /** A recipe to open on, as picked in People. Back to My recipes is then the whole list. */
  start?: string;
  /** Opens on making a new recipe, as picked in People. Back to My recipes is then the whole list. */
  make?: RecipeMake;
};

const shortDay = (at: number) => new Date(at).toLocaleDateString("en-GB", { day: "numeric", month: "short" });

const TINTS: Color[] = ["yolk", "salmon", "matcha", "sakura", "soda", "ube"];
// A recipe keeps its colour however the list around it changes: in People, in the list, and once it's open.
function tintOf(id: string): CSSProperties {
  const c = TINTS[[...id].reduce((n, ch) => n + ch.charCodeAt(0), 0) % TINTS.length];
  return { "--t": `var(--${c})`, "--ts": `var(--${c}-soft)`, "--te": `var(--${c}-edge)` } as CSSProperties;
}

/** One saved recipe on its candy tile. The icons space its facts out on screen; the hidden commas do for screen readers. */
function ShelfRow({ recipe: r, busy = false, onOpen }: { recipe: SavedRecipeSummary; busy?: boolean; onOpen: () => void }) {
  return (
    <button type="button" className="shelf-row" aria-busy={busy} onClick={onOpen}>
      <span className="tile shelf-tile" aria-hidden="true" style={tintOf(r.id)}><Icon name="bowl" size={20} /></span>
      <span className="col" style={{ gap: 3, minWidth: 0 }}>
        <b>{r.name}</b>
        <span className="shelf-meta tiny tnum">
          <span><Icon name="people" size={13} stroke={2.4} />Serves {r.servings}<span className="sr">,</span></span>
          <span><Icon name="clock" size={13} stroke={2.4} />{r.prepMinutes + r.cookMinutes} min<span className="sr">,</span></span>
          <span>saved {shortDay(r.savedAt)}</span>
        </span>
      </span>
      {busy ? <span className="dots" aria-hidden="true" /> : <Icon name="chevronR" size={18} stroke={2.4} />}
    </button>
  );
}

/** Rows the shape of the shelf while it loads, so nothing jumps when the recipes arrive. */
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

/** Making a new recipe, by hand or with AI. A full collection says so instead, since a new one couldn't be saved. */
function MakeRow({ full, onMake }: { full: boolean; onMake: (how: RecipeMake) => void }) {
  if (full) return <p className="tiny">Your saved recipes are full. Remove one to make another.</p>;
  return (
    <div className="wrap">
      <button type="button" className="btn soft mini" onClick={() => onMake("write")}><Icon name="edit" size={15} stroke={2.3} /> Write a recipe</button>
      <button type="button" className="btn soft mini" onClick={() => onMake("plan")}><Icon name="plus" size={15} stroke={2.4} /> Plan with AI</button>
    </div>
  );
}

/**
 * "My recipes": the account's saved recipes. Find one by name, read it, change it, use it in a dinner, or remove it,
 * and outside a dinner's form, make a new one: written by hand, or planned with AI. Changing or removing one never
 * changes a dinner that already uses it. Only Plan with AI calls the planner, so browsing costs nothing.
 */
export function RecipeLibrary({ onUse, onClose, start, make }: Props) {
  const uid = useId();
  const [list, setList] = useState<SavedRecipeSummary[] | null>(null);
  const [loadError, setLoadError] = useState("");
  const [attempt, setAttempt] = useState(0);
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState<SavedRecipe | null>(null);
  const [opening, setOpening] = useState(start ?? "");
  const [openError, setOpenError] = useState("");
  const [confirming, setConfirming] = useState(false);
  const [removing, setRemoving] = useState(false);
  const [removeError, setRemoveError] = useState("");
  const [editing, setEditing] = useState(false);
  // A new recipe being written or planned, in place of the list.
  const [making, setMaking] = useState<RecipeMake | null>(make ?? null);
  const [saving, setSaving] = useState(false);
  const [note, setNote] = useState("");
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

  const q = query.trim().toLowerCase();
  const shown = list ? list.filter((r) => r.name.toLowerCase().includes(q)) : [];
  const startOpening = !!start && opening === start;
  const full = !!list && list.length >= SAVED_RECIPE_LIMIT;

  // Reads one recipe in full. State only changes in its callbacks, so opening on one from an effect is safe.
  const read = useCallback((id: string) => getSavedRecipe(id)
    .then((saved) => {
      setConfirming(false);
      setRemoveError("");
      setOpen(saved);
      moveFocus.current = true;
    }, (e: unknown) => {
      if ((e as { status?: number }).status === 404) {
        // Gone already, say from another device: it leaves the list too.
        setList((l) => l?.filter((r) => r.id !== id) ?? l);
        setOpenError("That recipe isn’t in My recipes any more.");
      } else {
        setOpenError(failure(e, "That recipe couldn’t be opened. Please try again."));
      }
    })
    .finally(() => {
      pending.current = false;
      setOpening("");
    }), []);

  function openRecipe(id: string) {
    if (pending.current) return;
    pending.current = true;
    setOpening(id);
    setOpenError("");
    setNote("");
    void read(id);
  }

  // Opened on one recipe, picked in People: read it straight away.
  useEffect(() => {
    if (!start) return;
    pending.current = true;
    void read(start);
  }, [start, read]);

  async function remove(saved: SavedRecipe) {
    if (pending.current) return;
    pending.current = true;
    setRemoving(true);
    setRemoveError("");
    try {
      await removeSavedRecipe(saved.id).catch((e: unknown) => {
        // Already gone, say from another device: the same as removing it here.
        if ((e as { status?: number }).status !== 404) throw e;
      });
      setList((l) => l?.filter((r) => r.id !== saved.id) ?? l);
      setOpen(null);
      setConfirming(false);
      setNote(`Removed ${saved.recipe.name}. Dinners that already use it keep their recipe.`);
      moveFocus.current = true;
    } catch (e) {
      setRemoveError(failure(e, "That recipe couldn’t be removed. Please try again."));
    } finally {
      pending.current = false;
      setRemoving(false);
    }
  }

  // Saves changes over the recipe, which then reads as the newest. Saved unchanged, nothing is sent.
  async function saveEdit(saved: SavedRecipe, next: DinnerRecipe) {
    if (canonicalRecipe(next) !== canonicalRecipe(saved.recipe)) {
      setSaving(true);
      try {
        const { savedAt } = await updateSavedRecipe(saved.id, next);
        const summary = { id: saved.id, name: next.name, servings: next.servings, prepMinutes: next.prepMinutes, cookMinutes: next.cookMinutes, savedAt };
        setList((l) => l && [summary, ...l.filter((r) => r.id !== saved.id)]);
        setOpen({ ...saved, savedAt, recipe: next });
        setNote(`Saved your changes to ${next.name}. Dinners that already use it keep their own copy.`);
      } catch (e) {
        // Gone already, say from another device: it leaves the list too, and the editor says so.
        if ((e as { status?: number }).status === 404) setList((l) => l?.filter((r) => r.id !== saved.id) ?? l);
        throw e;
      } finally {
        setSaving(false);
      }
    }
    setEditing(false);
    moveFocus.current = true;
  }

  // The editor or planner that opens takes focus itself, at its heading.
  function startMaking(how: RecipeMake) {
    setOpenError("");
    setNote("");
    setMaking(how);
  }
  const stopMaking = () => { setMaking(null); moveFocus.current = true; };

  // Keeps a recipe written or planned here, then opens it. One already in My recipes opens as saved, with nothing added.
  async function create(next: DinnerRecipe) {
    setSaving(true);
    try {
      const { id, savedAt, duplicate } = await saveRecipeToLibrary(next);
      const summary = { id, name: next.name, servings: next.servings, prepMinutes: next.prepMinutes, cookMinutes: next.cookMinutes, savedAt };
      if (!duplicate) setList((l) => l && [summary, ...l]);
      setConfirming(false);
      setRemoveError("");
      setOpen({ id, savedAt, recipe: next });
      setMaking(null);
      setNote(duplicate ? `${next.name} was already in My recipes, so nothing was added.` : `Saved ${next.name} to My recipes.`);
      moveFocus.current = true;
    } finally {
      setSaving(false);
    }
  }

  // Each view is keyed, so switching between the list and a recipe eases the new one in.
  if (open) {
    const r = open.recipe;
    return (
      <div key="open" className="col lib-view" style={{ gap: 14, ...tintOf(open.id) }}>
        <div className="spread">
          <button type="button" className="btn ghost mini back" aria-label="Back to My recipes" disabled={removing || saving}
            onClick={() => { setOpen(null); setEditing(false); setRemoveError(""); moveFocus.current = true; }}>
            <Icon name="chevronL" size={15} stroke={2.4} /> My recipes
          </button>
          {onClose && <button type="button" className="btn ghost mini" disabled={removing || saving} onClick={onClose}>Close</button>}
        </div>
        <div className="recipe-head">
          <span className="tile shelf-tile" aria-hidden="true"><Icon name="bowl" size={28} /></span>
          <span className="col" style={{ gap: 2, minWidth: 0 }}>
            <span className="kicker">saved {shortDay(open.savedAt)}</span>
            <span className="hero-title" ref={headingRef} tabIndex={-1}>{r.name}</span>
          </span>
        </div>
        {note && <div className="banner good" role="status"><Icon name="check" size={20} /><span>{note}</span></div>}
        {editing ? (
          <RecipeEditor recipe={r} saveLabel="Save changes" onSave={(next) => saveEdit(open, next)}
            onCancel={() => { setEditing(false); moveFocus.current = true; }}
            lead="Saving changes this recipe in My recipes. Dinners that already use it keep their own copy." />
        ) : (
          <>
            {onUse && (
              <div className="col" style={{ gap: 6 }}>
                <div className="wrap">
                  <button type="button" className="btn primary mini" disabled={removing} onClick={() => onUse(r)}>Use this recipe</button>
                </div>
                <p className="tiny">It serves {r.servings}, and it’s used as saved, not scaled. Check the portions and food needs for this dinner before you cook.</p>
              </div>
            )}
            <RecipeCard recipe={r} />
            <div className="recipe-foot">
              {confirming ? (
                <div className="banner wait" role="group" aria-label="Confirm removing this recipe">
                  <Icon name="x" size={22} />
                  <span><b>Remove {r.name}?</b> Dinners that already use it keep their recipe.</span>
                  <div className="acts">
                    <button type="button" className="btn primary mini" disabled={removing} aria-busy={removing} onClick={() => void remove(open)}>
                      {removing ? "Removing…" : "Remove"}
                    </button>
                    <button type="button" className="btn soft mini" disabled={removing} onClick={() => setConfirming(false)}>Not now</button>
                  </div>
                </div>
              ) : (
                <div className="wrap">
                  <button type="button" className="btn soft mini" disabled={removing}
                    onClick={() => { setEditing(true); setRemoveError(""); setNote(""); }}>
                    <Icon name="edit" size={15} stroke={2.3} /> Edit recipe
                  </button>
                  <button type="button" className="btn soft mini" disabled={removing} onClick={() => setConfirming(true)}>Remove from My recipes</button>
                </div>
              )}
              {removeError && <p className="err" role="alert">{removeError}</p>}
            </div>
          </>
        )}
      </div>
    );
  }

  if (making) {
    return (
      <div key="new" className="col lib-view" style={{ gap: 14 }}>
        <div className="spread">
          <button type="button" className="btn ghost mini back" aria-label="Back to My recipes" disabled={saving} onClick={stopMaking}>
            <Icon name="chevronL" size={15} stroke={2.4} /> My recipes
          </button>
        </div>
        {making === "write" ? (
          <RecipeEditor saveLabel="Save to My recipes" onSave={create} onCancel={stopMaking}
            lead="Saving keeps it in My recipes, to use in any dinner you cook." />
        ) : (
          // No dinner to count plates from, so four portions to start.
          <RecipePlanner portions={4} onSave={create} onClose={stopMaking} />
        )}
      </div>
    );
  }

  return (
    <div key="list" className="col lib-view" style={{ gap: 12 }}>
      <div className="spread">
        <span className="kicker" ref={headingRef} tabIndex={-1}>{onClose ? "saved recipes" : "recipes you’ve saved"}</span>
        <span className="row" style={{ gap: 8 }}>
          {!startOpening && !loadError && list && list.length > 0 && (
            <span className="chip static sm tnum" role="status">
              {shown.length === list.length
                ? <>{list.length} of {SAVED_RECIPE_LIMIT}<span className="sr"> saved</span></>
                : `${shown.length} of ${list.length} match`}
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
          <b>No saved recipes yet</b>
          <span className="tiny">{onUse ? "Plan a recipe in a dinner, then choose Save recipe to keep it here." : "Write one, plan one with AI, or save one from a dinner you cook."}</span>
        </div>
      ) : (
        <>
          <div className="findbar small">
            <Icon name="search" size={16} stroke={2.3} />
            <label className="sr" htmlFor={`${uid}-find`}>Search by name</label>
            {/* Enter here must not submit a dinner form this list may sit in. */}
            <input ref={searchRef} id={`${uid}-find`} type="search" className="input" value={query} maxLength={150} placeholder="Search by name" autoComplete="off"
              onChange={(e) => setQuery(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") e.preventDefault(); }} />
            {query && (
              <button type="button" className="iconbtn sm" aria-label="Clear search" onClick={() => { setQuery(""); searchRef.current?.focus(); }}>
                <Icon name="x" size={16} stroke={2.4} />
              </button>
            )}
          </div>
          {shown.length === 0 ? (
            <p className="sub">No saved recipes match “{query.trim()}”.</p>
          ) : (
            <ul className="shelf">
              {shown.map((r) => (
                <li key={r.id}><ShelfRow recipe={r} busy={opening === r.id} onOpen={() => openRecipe(r.id)} /></li>
              ))}
            </ul>
          )}
          <p className="tiny">
            <Icon name="info" size={13} stroke={2.4} />{" "}
            {onUse ? "Open a recipe to read it, use it in this dinner, change it or remove it." : "Open a recipe to read it, change it or remove it. To use one, open a dinner and choose Saved recipes."}
          </p>
        </>
      )}
    </div>
  );
}

/* ---------- My recipes in People: the newest few, the rest one tap away ---------- */

const SHELF = 3;

/**
 * My recipes, as a card in People: the newest few open in full in the My recipes sheet, which holds the rest, and new
 * ones are written or planned there. The card only lists, so nothing here calls the planner, and it catches up whenever
 * a recipe is saved or removed anywhere.
 */
export function MyRecipes({ onOpen, onNew }: { onOpen: (id?: string) => void; onNew: (how: RecipeMake) => void }) {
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

  const shown = list ? list.slice(0, SHELF) : [];
  const full = !!list && list.length >= SAVED_RECIPE_LIMIT;
  return (
    <section className="card" aria-labelledby="recipes-h">
      <div className="row" style={{ alignItems: "flex-start" }}>
        <span className="tile pop" aria-hidden="true" style={{ width: 46, height: 46 }}><Icon name="menu" size={22} /></span>
        <div className="col grow" style={{ gap: 2 }}>
          <span className="kicker" id="recipes-h">my recipes</span>
          <span className="h2">{!list ? "Your saved recipes" : list.length ? `${plural(list.length, "recipe")} saved` : "Nothing saved yet"}</span>
          <span className="sub">Recipes you’ve written, planned with AI or saved from a dinner. Use any of them in a dinner you cook.</span>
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
      ) : !list.length ? (
        <div className="shelf-empty">
          <Simmer size={44} />
          <p className="tiny">Write one, plan one with AI, or save one from a dinner you cook.</p>
        </div>
      ) : (
        <>
          <ul className="shelf">
            {shown.map((r) => (
              <li key={r.id}><ShelfRow recipe={r} onOpen={() => onOpen(r.id)} /></li>
            ))}
          </ul>
          {list.length > shown.length && (
            <button type="button" className="btn soft mini more" onClick={() => onOpen()}>See all {plural(list.length, "recipe")}</button>
          )}
        </>
      )}
      {(list || !error) && <MakeRow full={full} onMake={onNew} />}
      {!!list?.length && <p className="tiny">To use one, open a dinner you cook and choose Saved recipes.</p>}
    </section>
  );
}
