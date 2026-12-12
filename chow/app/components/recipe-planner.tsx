"use client";

import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import type { DinnerRecipe } from "../lib/types";
import { planRecipe, saveRecipeToLibrary } from "../lib/client";
import { PLAN_LIMITS, RECENT_PLANS_LIMIT } from "../lib/recipe";
import type { RecipeRead } from "../lib/recipe-read";
import { Icon } from "./icons";
import { failure, plural } from "./kit";
import { PlusGate, usePlanLock } from "./plus";
import { SpottedAllergens } from "./recipe-tags";

const MINUTES = [20, 30, 45, 60, 90];

/**
 * Keeps a recipe in the recipe book, with no dinner involved. Saving one that's already there says so and adds nothing,
 * and a press while one is in flight does nothing. The button stays in place once saved, so focus isn't lost.
 */
export function SaveRecipeButton({ recipe }: { recipe: DinnerRecipe }) {
  const [phase, setPhase] = useState<"idle" | "busy" | "saved" | "error">("idle");
  const [error, setError] = useState("");
  const inFlight = useRef(false);
  const saved = phase === "saved";

  async function save() {
    if (inFlight.current || saved) return;
    inFlight.current = true;
    setPhase("busy");
    setError("");
    try {
      await saveRecipeToLibrary(recipe);
      setPhase("saved");
    } catch (e) {
      setPhase("error");
      setError(failure(e, "This recipe couldn’t be saved. Please try again."));
    } finally {
      inFlight.current = false;
    }
  }

  return (
    <div className="col" style={{ gap: 6 }}>
      <button type="button" className={saved ? "btn ghost mini" : "btn soft mini"} aria-disabled={saved || phase === "busy"} aria-busy={phase === "busy"}
        onClick={() => void save()}>
        {phase === "busy" ? "Saving…" : saved ? "Saved to your recipe book" : "Save to recipe book"}
      </button>
      <span className="tiny" role="status">{saved ? "Saved." : ""}</span>
      {phase === "error" && <p className="err" role="alert">{error}</p>}
    </div>
  );
}

type CardProps = {
  recipe: DinnerRecipe;
  /**
   * Given in the recipe book, where each ingredient is ticked off as it's gathered: the ones ticked (by index) and what
   * a tap does. Left out, the ingredients are a plain list.
   */
  ticked?: ReadonlySet<number>;
  onTick?: (index: number) => void;
  /** Ingredients (by index) whose amount stayed as written when the rest were scaled (see lib/recipe-scale): said beside each. */
  asWritten?: readonly number[];
  /** Given in the recipe book: allergens the ingredients point to that the recipe doesn't name (see lib/recipe-read), said under the ones it does. */
  spotted?: RecipeRead["spotted"];
  /**
   * Given in the recipe book: how many to cook it for, set beside the ingredients it scales, in place of how many
   * there are; and what's to be said of the scaling, between that and the list.
   */
  scale?: ReactNode;
  scaleNote?: ReactNode;
};

/**
 * A recipe as the group reads it: what it takes at a glance, scaled ingredients, the method step by step, and, when
 * Claude planned it, clearly estimated nutrition per serving. Drawn in the recipe's own colour where it has one (the
 * recipe book), else the accent.
 */
export function RecipeCard({ recipe, ticked, onTick, asWritten, spotted, scale, scaleNote }: CardProps) {
  const uid = useId();
  const n = recipe.nutrition;
  const nutrition: [string, number, string][] = n ? [
    ["Energy", n.kcal, "kcal"], ["Protein", n.proteinG, "g"], ["Carbs", n.carbsG, "g"],
    ["Fat", n.fatG, "g"], ["Fibre", n.fiberG, "g"], ["Sodium", n.sodiumMg, "mg"],
  ] : [];
  return (
    <div className="recipe">
      <dl className="recipe-stats tnum">
        <div><dt><Icon name="people" size={13} stroke={2.4} />Serves</dt><dd>{recipe.servings}</dd></div>
        <div><dt><Icon name="clock" size={13} stroke={2.4} />Prep</dt><dd>{recipe.prepMinutes}<small> min</small></dd></div>
        <div><dt><Icon name="bowl" size={13} stroke={2.4} />Cook</dt><dd>{recipe.cookMinutes}<small> min</small></dd></div>
      </dl>
      <div className="recipe-part">
        <div className="recipe-part-h">
          <span className="recipe-h">ingredients</span>
          {scale ?? <span className="recipe-count tnum">{plural(recipe.ingredients.length, "item")}</span>}
        </div>
        {scaleNote}
        <ul className={onTick ? "recipe-ingr ticks" : "recipe-ingr"}>
          {recipe.ingredients.map((i, k) => {
            const line = <>{i.quantity && <><b className="tnum">{i.quantity}</b> </>}{i.item}{asWritten?.includes(k) && <span className="tiny as-written"> amount as written</span>}</>;
            return onTick ? (
              <li key={k} className={ticked?.has(k) ? "got" : undefined}>
                <input id={`${uid}-i-${k}`} type="checkbox" checked={!!ticked?.has(k)} onChange={() => onTick(k)} />
                <label htmlFor={`${uid}-i-${k}`}>{line}</label>
              </li>
            ) : <li key={k}>{line}</li>;
          })}
        </ul>
      </div>
      <div className="recipe-part">
        <div className="recipe-part-h">
          <span className="recipe-h">method</span>
          <span className="recipe-count tnum">{plural(recipe.steps.length, "step")}</span>
        </div>
        <ol className="recipe-steps">
          {recipe.steps.map((s, k) => <li key={k}><span className="recipe-n tnum">{k + 1}</span><span>{s}</span></li>)}
        </ol>
      </div>
      {recipe.allergens.length ? (
        <div className="recipe-allergens">
          <span className="tiny">Allergens named</span>
          <ul className="tags">{recipe.allergens.map((a, k) => <li key={k} className="chip static sm allergen">{a}</li>)}</ul>
        </div>
      ) : <p className="tiny">No allergens named. Check the ingredients yourself.</p>}
      {spotted && <SpottedAllergens spotted={spotted} />}
      {n && (
        <div className="recipe-part" role="group" aria-label="Estimated nutrition per serving">
          <span className="kicker">estimated per serving</span>
          <dl className="recipe-stats nutri tnum">
            {nutrition.map(([label, value, unit]) => <div key={label}><dt>{label}</dt><dd>{value}<small> {unit}</small></dd></div>)}
          </dl>
          <span className="tiny">Estimated by Claude, not a verified nutrition lookup. Check the ingredients and allergens before you cook.</span>
        </div>
      )}
    </div>
  );
}

type Props = {
  /** The dinner's group: Claude plans around its food style and food notes. Left out in the recipe book, where none are sent. */
  groupId?: string;
  /** The plates booked for the dinner, or the group's diners for a new one: a starting point for portions. */
  portions: number;
  /** The recipe on the dinner now. Applying the one shown makes it this. */
  current?: DinnerRecipe;
  /** Given from a dinner's form: puts the recipe shown on the dinner. */
  onApply?: (recipe: DinnerRecipe) => void;
  /**
   * Given from the recipe book instead, where saving is the only way to keep a plan. The planner waits for a promise it
   * returns, and a failure stays here with the plan.
   */
  onSave?: (recipe: DinnerRecipe) => Promise<void>;
  onClose: () => void;
};

/**
 * Plan a recipe from a short brief. From a dinner's form, nothing reaches the dinner until the cook applies it, and
 * saving keeps it. From the recipe book, it's planned without any group, and kept once it's saved there. Where planning
 * needs chow+ and the account has none (see usePlanLock), the brief gives way to one line and the way to chow+ (see
 * PlusGate), and nothing is asked of the planner; the server refuses all the same (402), which says so here too.
 */
export function RecipePlanner({ groupId, portions, current, onApply, onSave, onClose }: Props) {
  const uid = useId();
  const [brief, setBrief] = useState("");
  const [serves, setServes] = useState(String(Math.min(PLAN_LIMITS.portions, Math.max(1, portions))));
  const [minutes, setMinutes] = useState(45);
  const [busy, setBusy] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [unavailable, setUnavailable] = useState(false);
  // Planning waits on chow+: as the app last loaded it, or as the server has just said (a subscription that ended since).
  const locked = usePlanLock();
  const [refused, setRefused] = useState(false);
  const gated = locked || refused;
  const [result, setResult] = useState<DinnerRecipe | null>(null);
  const seenNames = useRef<string[]>([]);
  const savingNow = useRef(false);
  const headingRef = useRef<HTMLSpanElement>(null);

  // The button that opened the planner is gone, so focus starts at its heading.
  useEffect(() => { headingRef.current?.focus(); }, []);

  const count = Number(serves);
  const countOk = Number.isInteger(count) && count >= 1 && count <= PLAN_LIMITS.portions;

  async function plan() {
    if (busy || saving || unavailable || gated) return;
    if (brief.trim().length < 3) { setError("Say what you’d like to cook, in a few words."); return; }
    if (!countOk) { setError(`Portions must be a whole number from 1 to ${PLAN_LIMITS.portions}.`); return; }
    setBusy(true);
    setError("");
    try {
      const avoid = seenNames.current.length ? seenNames.current.slice(0, RECENT_PLANS_LIMIT) : undefined;
      const planned = await planRecipe({ groupId, brief: brief.trim(), portions: count, minutes, ...(avoid ? { avoid } : {}) });
      const key = planned.name.trim().toLowerCase();
      if (key && !seenNames.current.some(n => n.toLowerCase() === key)) {
        seenNames.current = [planned.name.trim(), ...seenNames.current].slice(0, RECENT_PLANS_LIMIT);
      }
      setResult(planned);
    } catch (e) {
      // 402 means planning needs chow+ and this account has none: the gate says so, in the server's own words.
      if ((e as { status?: number }).status === 402) { setRefused(true); return; }
      // 503 means planning isn't set up on this site: say so, and leave it to be written by hand.
      if ((e as { status?: number }).status === 503) setUnavailable(true);
      setError(failure(e, "That recipe couldn’t be planned. Please try again."));
    } finally {
      setBusy(false);
    }
  }

  // From the recipe book: keeps the plan there. A failure, such as a full book, stays here with the plan.
  async function save(recipe: DinnerRecipe) {
    if (!onSave || savingNow.current) return;
    savingNow.current = true;
    setSaving(true);
    setError("");
    try {
      await onSave(recipe);
    } catch (e) {
      setError(failure(e, "This recipe couldn’t be saved. Please try again."));
    } finally {
      savingNow.current = false;
      setSaving(false);
    }
  }

  return (
    <section className="well" aria-label="Plan with AI">
      <div className="spread">
        <span className="kicker" ref={headingRef} tabIndex={-1}>plan with ai</span>
        <button type="button" className="btn ghost mini" disabled={saving} onClick={onClose}>Close</button>
      </div>
      {gated && !result ? <PlusGate tier="plus" /> : (
        <>
          <p className="tiny">{groupId
            ? "Your brief goes to Anthropic’s Claude as you write it, with the portions, the time limit, and the group’s food style, food notes, recent menus and recent AI plans. Names, email addresses, links and phone numbers are taken out of those notes, menus and plans first. Addresses and chat are never sent."
            : "Only your brief, portions, time limit and your recent AI plan and saved recipe names go to Anthropic’s Claude to write this, never anything about your groups or household. Put any food needs in the brief."}</p>

          <div className="field">
            {/* A dinner's form plans that dinner. The recipe book plans whatever its cook wants in it, a dessert as readily. */}
            <label className="kicker" htmlFor={`${uid}-brief`}>{groupId ? "what sort of dinner?" : "what sort of dish?"}</label>
            <textarea id={`${uid}-brief`} className="input" rows={2} maxLength={500} value={brief} disabled={unavailable}
              placeholder={groupId ? "Something warm and filling for a cold night, with lentils or beans" : "Something warm and filling for a cold night, or a pudding to follow it"}
              onChange={(e) => { setBrief(e.target.value); setError(""); }} />
          </div>
          <div className="two">
            <div className="field">
              <label className="kicker" htmlFor={`${uid}-serves`}>portions</label>
              <input id={`${uid}-serves`} className="input tnum" type="number" inputMode="numeric" min={1} max={PLAN_LIMITS.portions} step={1} value={serves} disabled={unavailable}
                onChange={(e) => { setServes(e.target.value); setError(""); }} />
            </div>
            <div className="field">
              <span className="kicker" id={`${uid}-time`}>time limit</span>
              <div className="wrap" role="group" aria-labelledby={`${uid}-time`}>
                {MINUTES.map((m) => (
                  <button key={m} type="button" className={minutes === m ? "chip on" : "chip"} aria-pressed={minutes === m} disabled={unavailable}
                    onClick={() => setMinutes(m)}>{m} min</button>
                ))}
              </div>
            </div>
          </div>

          {error && <p className="err" role="alert">{error}</p>}
          {!result && (
            <button type="button" className="btn primary mini" disabled={busy || unavailable} aria-busy={busy} onClick={() => void plan()}>
              {busy ? "Planning…" : "Plan recipe"}
            </button>
          )}
        </>
      )}

      {result && (
        <div className="col" style={{ gap: 10 }}>
          <span className="sub"><b>{result.name}</b></span>
          <RecipeCard recipe={result} />
          <div className="wrap">
            {onSave ? (
              <button type="button" className="btn primary mini" disabled={busy} aria-disabled={saving} aria-busy={saving} onClick={() => void save(result)}>
                {saving ? "Saving…" : "Save to recipe book"}
              </button>
            ) : (
              <>
                {current === result
                  ? <span className="chip static sm">On this dinner</span>
                  : <button type="button" className="btn primary mini" onClick={() => onApply?.(result)}>Use this recipe</button>}
                {/* Keyed by the whole recipe, so a regenerated result starts with its own saved state. */}
                <SaveRecipeButton key={JSON.stringify(result)} recipe={result} />
              </>
            )}
            {!gated && (
              <button type="button" className="btn soft mini" disabled={busy || saving} aria-busy={busy} onClick={() => void plan()}>
                {busy ? "Planning…" : "Regenerate"}
              </button>
            )}
          </div>
        </div>
      )}
    </section>
  );
}

export default RecipePlanner;
