"use client";

import { useEffect, useId, useRef, useState, type KeyboardEvent } from "react";
import type { DinnerRecipe } from "../lib/types";
import { PLAN_LIMITS, RECIPE_LIMITS as L, readRecipeDraft, recipeDraft, type RecipeDraft } from "../lib/recipe";
import { readRecipe } from "../lib/recipe-read";
import { Icon } from "./icons";
import { ALLERGENS, allergenList, failure, joinAnd } from "./kit";

type Props = {
  /** The recipe to change. Left out to write a new one from scratch. */
  recipe?: DinnerRecipe;
  /** What saving won't touch, said under the heading. Left out when there's nothing to say. */
  lead?: string;
  saveLabel: string;
  /** Takes the changed recipe. The editor waits for a promise it returns, and a failure stays here, changes and all. */
  onSave: (recipe: DinnerRecipe) => void | Promise<void>;
  onCancel: () => void;
};
// Each row keeps a key of its own, so removing or moving one never mixes up what's typed in the others.
type Ingredient = { key: number; quantity: string; item: string };
type Step = { key: number; text: string };
type Draft = Omit<RecipeDraft, "ingredients" | "steps"> & { ingredients: Ingredient[]; steps: Step[] };

function draftOf(r?: DinnerRecipe): Draft {
  const d = recipeDraft(r);
  return { ...d, ingredients: d.ingredients.map((i, key) => ({ key, ...i })), steps: d.steps.map((text, key) => ({ key, text })) };
}

/**
 * Change a recipe by hand, or write a new one: its name, servings, times, ingredients, method and allergens. Nothing
 * changes anywhere until it's saved. Nutrition stays Claude's estimate per serving, and a recipe written here has none.
 * The allergens are named as a dinner's are: the 14 as chips, and anything else in words. Where the ingredients typed
 * so far point to one that isn't named ("butter", and no dairy), the editor says so and offers to name it (see
 * ../lib/recipe-read): the book's free-from search goes by these names, so a recipe that names them all is found right.
 */
export function RecipeEditor({ recipe, lead, saveLabel, onSave, onCancel }: Props) {
  const uid = useId();
  const [draft, setDraft] = useState(() => draftOf(recipe));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const inFlight = useRef(false);
  // Rows added here take keys after the ones the editor started with.
  const lastKey = useRef(Math.max(draft.ingredients.length, draft.steps.length));
  const headingRef = useRef<HTMLSpanElement>(null);
  // What takes focus once the rows have rendered: a new row, a moved step's arrow, or the row in a removed one's place.
  const focusNext = useRef("");

  // The button that opened the editor is gone, so focus starts at its heading.
  useEffect(() => { headingRef.current?.focus(); }, []);
  useEffect(() => {
    if (!focusNext.current) return;
    document.getElementById(focusNext.current)?.focus();
    focusNext.current = "";
  });

  const change = (fields: Partial<Draft>) => { setDraft({ ...draft, ...fields }); setError(""); };
  const setIngredient = (key: number, fields: Partial<Omit<Ingredient, "key">>) =>
    change({ ingredients: draft.ingredients.map((i) => (i.key === key ? { ...i, ...fields } : i)) });
  const addIngredient = () => {
    const key = ++lastKey.current;
    focusNext.current = `${uid}-q-${key}`;
    change({ ingredients: [...draft.ingredients, { key, quantity: "", item: "" }] });
  };
  const setStep = (key: number, text: string) => change({ steps: draft.steps.map((s) => (s.key === key ? { ...s, text } : s)) });
  const addStep = () => {
    const key = ++lastKey.current;
    focusNext.current = `${uid}-s-${key}`;
    change({ steps: [...draft.steps, { key, text: "" }] });
  };
  // Removing a row passes focus to the one taking its place, or to the one before when it was last.
  function without<T extends { key: number }>(rows: T[], key: number, field: "i" | "s"): T[] {
    const k = rows.findIndex((r) => r.key === key);
    const rest = rows.filter((r) => r.key !== key);
    const next = rest[Math.min(k, rest.length - 1)];
    if (next) focusNext.current = `${uid}-${field}-${next.key}`;
    return rest;
  }
  // A moved step keeps focus on the arrow that moved it, or on the other one once it reaches the top or bottom.
  const moveStep = (key: number, by: -1 | 1) => {
    const k = draft.steps.findIndex((s) => s.key === key), to = k + by;
    if (k < 0 || to < 0 || to >= draft.steps.length) return;
    const steps = [...draft.steps];
    [steps[k], steps[to]] = [steps[to], steps[k]];
    const arrow = by < 0 ? (to === 0 ? "down" : "up") : (to === steps.length - 1 ? "up" : "down");
    focusNext.current = `${uid}-${arrow}-${key}`;
    change({ steps });
  };

  async function save() {
    if (inFlight.current) return;
    const read = readRecipeDraft({ ...draft, steps: draft.steps.map((s) => s.text) }, recipe?.nutrition);
    if (!read.ok) { setError(read.error); return; }
    inFlight.current = true;
    setBusy(true);
    setError("");
    try {
      await onSave(read.recipe);
    } catch (e) {
      setError(failure(e, "Your changes couldn’t be saved. Please try again."));
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  }

  // The allergens named so far, and the ones the ingredients point to that aren't among them.
  const named = allergenList(draft.allergens);
  const names = (a: string) => named.some((n) => n.toLowerCase() === a.toLowerCase());
  const toggleAllergen = (a: string) =>
    change({ allergens: (names(a) ? named.filter((n) => n.toLowerCase() !== a.toLowerCase()) : [...named, a.toLowerCase()]).join(", ") });
  const missing = readRecipe({ items: draft.ingredients.map((i) => i.item), allergens: named }).spotted;
  const nameMissing = () => change({ allergens: [...named, ...missing.map((m) => m.allergen.toLowerCase())].join(", ") });

  // Enter in a field here mustn't submit a dinner form the editor sits in.
  const holdEnter = (e: KeyboardEvent<HTMLElement>) => {
    if (e.key === "Enter" && e.target instanceof HTMLInputElement) e.preventDefault();
  };

  return (
    <section className="well redit" aria-labelledby={`${uid}-h`} onKeyDown={holdEnter}>
      <span className="kicker" id={`${uid}-h`} ref={headingRef} tabIndex={-1}>{recipe ? "change recipe" : "new recipe"}</span>
      {lead && <p className="tiny">{lead}</p>}

      <div className="field">
        <label className="kicker" htmlFor={`${uid}-name`}>name</label>
        <input id={`${uid}-name`} className="input" value={draft.name} maxLength={L.name} disabled={busy} onChange={(e) => change({ name: e.target.value })} />
      </div>
      <div className="redit-nums">
        <div className="field">
          <label className="kicker" htmlFor={`${uid}-serves`}>serves</label>
          <input id={`${uid}-serves`} className="input tnum" type="number" inputMode="numeric" min={1} max={PLAN_LIMITS.portions} step={1}
            value={draft.servings} disabled={busy} onChange={(e) => change({ servings: e.target.value })} />
        </div>
        <div className="field">
          <label className="kicker" htmlFor={`${uid}-prep`}>prep (min)</label>
          <input id={`${uid}-prep`} className="input tnum" type="number" inputMode="numeric" min={0} max={L.prepMinutes} step={1}
            value={draft.prepMinutes} disabled={busy} onChange={(e) => change({ prepMinutes: e.target.value })} />
        </div>
        <div className="field">
          <label className="kicker" htmlFor={`${uid}-cook`}>cook (min)</label>
          <input id={`${uid}-cook`} className="input tnum" type="number" inputMode="numeric" min={0} max={L.cookMinutes} step={1}
            value={draft.cookMinutes} disabled={busy} onChange={(e) => change({ cookMinutes: e.target.value })} />
        </div>
      </div>

      <div className="field" role="group" aria-labelledby={`${uid}-ingr`}>
        <span className="kicker" id={`${uid}-ingr`}>ingredients</span>
        <div className="redit-ingr" aria-hidden="true"><span className="tiny">Amount</span><span className="tiny">Ingredient</span></div>
        <ul className="redit-rows">
          {draft.ingredients.map((i, k) => (
            <li key={i.key} className="redit-ingr">
              <label className="sr" htmlFor={`${uid}-q-${i.key}`}>Amount of ingredient {k + 1}</label>
              <input id={`${uid}-q-${i.key}`} className="input" value={i.quantity} maxLength={L.quantity} placeholder="200 g" disabled={busy}
                onChange={(e) => setIngredient(i.key, { quantity: e.target.value })} />
              <label className="sr" htmlFor={`${uid}-i-${i.key}`}>Ingredient {k + 1}</label>
              <input id={`${uid}-i-${i.key}`} className="input" value={i.item} maxLength={L.item} placeholder="red lentils" disabled={busy}
                onChange={(e) => setIngredient(i.key, { item: e.target.value })} />
              <button type="button" className="iconbtn sm" aria-label={`Remove ingredient ${k + 1}`} disabled={busy || draft.ingredients.length < 2}
                onClick={() => change({ ingredients: without(draft.ingredients, i.key, "i") })}><Icon name="x" size={16} stroke={2.4} /></button>
            </li>
          ))}
        </ul>
        <button type="button" className="btn ghost mini more" disabled={busy || draft.ingredients.length >= L.ingredients} onClick={addIngredient}>
          <Icon name="plus" size={15} stroke={2.4} /> Add ingredient
        </button>
      </div>

      <div className="field" role="group" aria-labelledby={`${uid}-method`}>
        <span className="kicker" id={`${uid}-method`}>method</span>
        <ol className="redit-rows steps">
          {draft.steps.map((s, k) => (
            <li key={s.key} className="redit-step">
              <span className="recipe-n tnum" aria-hidden="true">{k + 1}</span>
              <label className="sr" htmlFor={`${uid}-s-${s.key}`}>Step {k + 1}</label>
              <textarea id={`${uid}-s-${s.key}`} className="input" rows={2} maxLength={L.step} value={s.text} disabled={busy}
                onChange={(e) => setStep(s.key, e.target.value)} />
              <span className="redit-acts">
                <button type="button" id={`${uid}-up-${s.key}`} className="iconbtn sm" aria-label={`Move step ${k + 1} up`} disabled={busy || k === 0}
                  onClick={() => moveStep(s.key, -1)}><Icon name="chevronU" size={16} stroke={2.4} /></button>
                <button type="button" id={`${uid}-down-${s.key}`} className="iconbtn sm" aria-label={`Move step ${k + 1} down`} disabled={busy || k === draft.steps.length - 1}
                  onClick={() => moveStep(s.key, 1)}><Icon name="chevronD" size={16} stroke={2.4} /></button>
                <button type="button" className="iconbtn sm" aria-label={`Remove step ${k + 1}`} disabled={busy || draft.steps.length < 2}
                  onClick={() => change({ steps: without(draft.steps, s.key, "s") })}><Icon name="x" size={16} stroke={2.4} /></button>
              </span>
            </li>
          ))}
        </ol>
        <button type="button" className="btn ghost mini more" disabled={busy || draft.steps.length >= L.steps} onClick={addStep}>
          <Icon name="plus" size={15} stroke={2.4} /> Add step
        </button>
      </div>

      <div className="field">
        <label className="kicker" htmlFor={`${uid}-alg`}>allergens</label>
        <div className="wrap" role="group" aria-label="The 14 allergens">
          {ALLERGENS.map((a) => (
            <button key={a} type="button" className={names(a) ? "chip on" : "chip"} aria-pressed={names(a)} disabled={busy} onClick={() => toggleAllergen(a)}>{a}</button>
          ))}
        </div>
        <input id={`${uid}-alg`} className="input" value={draft.allergens} maxLength={450} placeholder="celery, mustard" aria-describedby={`${uid}-alg-hint`} disabled={busy}
          onChange={(e) => change({ allergens: e.target.value })} />
        <span id={`${uid}-alg-hint`} className="tiny">Tap the ones it has, or name each one, with commas between.</span>
        {missing.length > 0 && (
          <div className="spotted-ask" role="status">
            <span className="tiny">
              Your ingredients point to {joinAnd(missing.map((m) => `${m.allergen.toLowerCase()} (${m.from.join(", ")})`))}.
            </span>
            <button type="button" className="btn soft mini" disabled={busy} onClick={nameMissing}>{missing.length === 1 ? "Name it" : "Name them"}</button>
          </div>
        )}
      </div>
      {recipe && <p className="tiny">{recipe.nutrition
        ? "Changing servings doesn’t rescale the amounts. The nutrition estimate stays as planned."
        : "Changing servings doesn’t rescale the amounts."}</p>}

      {error && <p className="err" role="alert">{error}</p>}
      <div className="wrap">
        <button type="button" className="btn primary mini" disabled={busy} aria-busy={busy} onClick={() => void save()}>{busy ? "Saving…" : saveLabel}</button>
        <button type="button" className="btn soft mini" disabled={busy} onClick={onCancel}>Cancel</button>
      </div>
    </section>
  );
}

export default RecipeEditor;
