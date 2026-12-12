"use client";

import { useRef, useState } from "react";
import type { Dinner, DinnerRecipe as Recipe, GroupState } from "../lib/types";
import { saveRecipeToLibrary } from "../lib/client";
import { deviceStorage } from "../lib/discover";
import { readAvoid } from "../lib/recipe-book";
import { Icon } from "./icons";
import { colorOf, failure, householdOf, plural, todayIn, worldOf } from "./kit";
import { RecipePage } from "./recipe-page";
import { bookVars, tintVars } from "./saved-recipes";

type Props = {
  group: GroupState; meal: Dinner; userId: string;
  /** The dinner's recipe: the caller has checked there is one. */
  recipe: Recipe;
  /** The plates booked, the cook's own among them. */
  plates: number;
  /** Given to whoever cooks or hosts: the food notes of everyone booked ("Bo: No nuts"), for the top of Cook it. */
  notes?: string[];
  startCooking?: boolean;
};

/**
 * A dinner's recipe, in the dinner's own sheet, read as a page of the recipe book (see RecipePage): paper on a board
 * in its cook's colour, as their book's cover is, with the recipe's tile and marks in the colour of the day. So
 * everything a page of the book does, a dinner's recipe does: amounts scale on the page, ingredients tick off, it's
 * shared or printed as it's showing, and Cook it opens it a step at a time, with timers and the screen kept on. What
 * this device's books leave out (see readAvoid) is said at the top of a recipe that holds any of it. The recipe isn't
 * in the reader's book, so there's nothing to star, file or change: it's kept there with one press, as written.
 *
 * The dinner's cook, before it has happened, cooks it for the dinner: the page offers the plates booked to scale to,
 * and Cook it says them at its top with the food notes of whoever's eating. A host is offered the plates too.
 *
 * Key it by the recipe (canonicalRecipe), so a recipe changed on the dinner starts a page of its own.
 */
export function DinnerRecipe({ group, meal, userId, recipe, plates, notes, startCooking }: Props) {
  const isCook = meal.cookId === userId;
  // Read once: it's only what the device last kept, and the sheet is open for a moment.
  const [avoid] = useState(() => readAvoid(deviceStorage()));
  const [adding, setAdding] = useState(false);
  const [kept, setKept] = useState(false);
  const [error, setError] = useState("");
  const [status, setStatus] = useState("");
  const inFlight = useRef(false);
  const section = useRef<HTMLElement>(null);

  // Keeps the recipe in the reader's own book, as written. One already there says so and adds nothing.
  async function add() {
    if (inFlight.current || kept) return;
    inFlight.current = true;
    setAdding(true);
    setError("");
    try {
      const { duplicate } = await saveRecipeToLibrary(recipe);
      setKept(true);
      setStatus(duplicate ? `${recipe.name} was already in your recipe book.` : `Saved ${recipe.name} to your recipe book.`);
    } catch (e) {
      setError(failure(e, "This recipe couldn’t be saved. Please try again."));
    } finally {
      inFlight.current = false;
      setAdding(false);
    }
  }

  // Back from the stove the sheet is the whole dinner's again, from its top: the recipe's page comes back to where it
  // was being read, once it's drawn and its Cook it button has taken focus.
  const onStove = (on: boolean) => { if (!on) window.setTimeout(() => section.current?.scrollIntoView?.({ block: "start" }), 0); };

  // Cooked for the dinner itself: by its cook, until it has happened.
  const cooking = isCook && plates > 0 && meal.date >= todayIn(group);
  return (
    <section ref={section} className="dinner-recipe" aria-label="Recipe">
      <RecipePage
        saved={{ id: `dinner:${meal.id}`, savedAt: 0, starred: false, chapter: "", note: "", recipe }}
        tint={{ ...tintVars(worldOf(meal.date)), ...bookVars(colorOf(group, meal.cookId)) }}
        status={status} avoid={avoid} startCooking={startCooking && cooking} portions={notes ? plates : undefined} onStove={onStove}
        outside={{ from: isCook ? "your recipe" : `${householdOf(group, meal.cookId)}’s recipe`, add: "Save to recipe book", inBook: kept, full: false, adding, error, onAdd: () => void add() }}
        stoveNote={cooking && (
          <p className="stove-for" role="note">
            <Icon name="people" size={17} stroke={2.4} />
            <span>
              <b>{plural(plates, "plate")} booked</b>
              {!!notes?.length && <span className="tiny">Food notes: {notes.join(". ")}</span>}
            </span>
          </p>
        )} />
    </section>
  );
}

export default DinnerRecipe;
