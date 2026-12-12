"use client";

import { useEffect, useRef, type CSSProperties } from "react";
import { createPortal } from "react-dom";
import type { DinnerRecipe, SavedRecipe } from "../lib/types";
import { MASCOTS, mascotId } from "../lib/mascots";
import { bookSections, WHOLE_BOOK } from "../lib/recipe-book";
import { withBase } from "../lib/base-path";
import type { BookOwner } from "./saved-recipes";

/** What to put on paper: one recipe as it's showing (scaled, if it was), or the whole book with its cover and contents. */
export type PrintJob =
  | { kind: "recipe"; recipe: DinnerRecipe; chapter?: string; note?: string }
  | { kind: "book"; title: string; owner?: BookOwner; recipes: SavedRecipe[] };

const NUTRITION: [keyof NonNullable<DinnerRecipe["nutrition"]>, string, string][] = [
  ["kcal", "Energy", "kcal"], ["proteinG", "Protein", "g"], ["carbsG", "Carbs", "g"], ["fatG", "Fat", "g"], ["fiberG", "Fibre", "g"], ["sodiumMg", "Sodium", "mg"],
];

/** One recipe set for paper: its name, what it takes, ingredients beside the method, then allergens, the cook's note and the estimate. */
function PrintRecipe({ recipe: r, chapter, note }: { recipe: DinnerRecipe; chapter?: string; note?: string }) {
  return (
    <article className="pb-recipe">
      {chapter && <p className="pb-chapter">{chapter}</p>}
      <h2>{r.name}</h2>
      <p className="pb-facts">Serves {r.servings}. Prep {r.prepMinutes} min, cook {r.cookMinutes} min.</p>
      <div className="pb-cols">
        <section>
          <h3>Ingredients</h3>
          <ul>{r.ingredients.map((i, k) => <li key={k}>{i.quantity && <><b>{i.quantity}</b> </>}{i.item}</li>)}</ul>
        </section>
        <section>
          <h3>Method</h3>
          <ol>{r.steps.map((s, k) => <li key={k}>{s}</li>)}</ol>
        </section>
      </div>
      <p className="pb-small">{r.allergens.length ? <><b>Allergens named:</b> {r.allergens.join(", ")}.</> : "No allergens named. Check the ingredients yourself."}</p>
      {note && <p className="pb-note"><b>My note:</b> {note}</p>}
      {r.nutrition && (
        <p className="pb-small">
          <b>Estimated per serving:</b> {NUTRITION.map(([key, label, unit]) => `${label} ${r.nutrition![key]} ${unit}`).join(", ")}. Estimated by Claude, not a verified nutrition lookup.
        </p>
      )}
    </article>
  );
}

/** The whole book set for paper: a cover, the contents chapter by chapter, then every recipe on a page of its own. */
function PrintBook({ title, owner, recipes }: Extract<PrintJob, { kind: "book" }>) {
  // The book reads as its contents do: chapter by chapter, A to Z within each, recipes in no chapter last.
  const sections = bookSections(recipes.map((s) => ({
    id: s.id, name: s.recipe.name, servings: s.recipe.servings, prepMinutes: s.recipe.prepMinutes, cookMinutes: s.recipe.cookMinutes,
    savedAt: s.savedAt, starred: s.starred, chapter: s.chapter, items: [], allergens: [],
  })), { ...WHOLE_BOOK, sort: "name" });
  const full = new Map(recipes.map((s) => [s.id, s]));
  const chaptered = sections.some((s) => s.chapter);
  const day = new Date().toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" });
  return (
    <>
      <section className="pb-cover" style={{ "--bk": `var(--${owner?.color ?? "yolk"})` } as CSSProperties}>
        <img src={withBase(MASCOTS[mascotId(owner?.mascot)].src)} alt="" />
        <h1>{title}</h1>
        <p>{recipes.length === 1 ? "1 recipe" : `${recipes.length} recipes`}, printed {day}</p>
        <p className="pb-small">Kept on chow, where neighbours take turns cooking.</p>
      </section>
      <section className="pb-contents">
        <h2>Contents</h2>
        {sections.map((s) => (
          <div key={s.chapter || "none"}>
            {chaptered && <h3>{s.chapter || "More recipes"}</h3>}
            <ul>{s.recipes.map((r) => <li key={r.id}><span>{r.name}</span><span>{r.prepMinutes + r.cookMinutes} min</span></li>)}</ul>
          </div>
        ))}
      </section>
      {sections.flatMap((s) => s.recipes.map((r) => {
        const saved = full.get(r.id)!;
        return <PrintRecipe key={r.id} recipe={saved.recipe} chapter={s.chapter} note={saved.note} />;
      }))}
    </>
  );
}

/**
 * A recipe, or the whole book, on paper. It's drawn into the page's own body, outside the app, and shows only when
 * printing (see `.print-root` in chow-additions.css): the app is hidden for the printer, and this is hidden on screen.
 * The browser's print dialog opens once it's drawn, which is also how the book is saved as a PDF; `onDone` is told when
 * the dialog closes.
 */
export function PrintSheet({ job, onDone }: { job: PrintJob; onDone: () => void }) {
  const done = useRef(onDone);
  useEffect(() => { done.current = onDone; });
  // Once per job: a parent drawing again must never open the dialog a second time.
  useEffect(() => {
    let over = false;
    const finish = () => { if (!over) { over = true; done.current(); } };
    window.addEventListener("afterprint", finish);
    // After the browser has painted what was just drawn, and the cover's character has had a moment to load.
    const soon = window.setTimeout(() => { try { window.print(); } catch { finish(); } }, 120);
    return () => { over = true; window.clearTimeout(soon); window.removeEventListener("afterprint", finish); };
  }, [job]);

  if (typeof document === "undefined") return null;
  return createPortal(
    <div className="print-root">
      {job.kind === "recipe" ? <PrintRecipe recipe={job.recipe} chapter={job.chapter} note={job.note} /> : <PrintBook {...job} />}
    </div>,
    document.body,
  );
}

export default PrintSheet;
