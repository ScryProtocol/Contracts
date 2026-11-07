"use client";

import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import type { Dinner, DinnerRecipe, GroupState, Venue } from "../lib/types";
import type { Act } from "../lib/use-chow";
import { getCookLocation } from "../lib/cook-location";
import { isDemoGroup } from "../lib/demo-groups";
import { editedAllergens, ingredientsText, plannedPortions } from "../lib/recipe";
import { pickedTurns, waitingOn } from "../lib/calculations";
import { Icon } from "./icons";
import LocationFields, { type LocationDraft } from "./location-fields";
import { RecipeEditor } from "./recipe-editor";
import { RecipePlanner, SaveRecipeButton } from "./recipe-planner";
import { RecipeLibrary } from "./saved-recipes";
import {
  ALLERGENS, allergenList, cap, dayName, failure, firstName, householdOf, joinAnd, londonToday, memberOf, plural, requestOf, tally, waitingWords,
} from "./kit";

type Props = {
  group: GroupState;
  date: string;
  meal?: Dinner;
  save: (fields: Record<string, unknown>) => Promise<void>;
  onCancel: () => void;
  /** With these, a cook can add a new place without leaving the form. */
  userId?: string;
  act?: Act;
};
type Draft = {
  menu: string; ingredients: string; allergens: string; note: string; venueId: string;
  time: string; pickupTime: string; allowTable: boolean; allowPickup: boolean; seats: string;
  /**
   * Applied from Plan with AI or Saved recipes, or the dinner's saved one. Changed only in its editor, which keeps the
   * menu and ingredients matching it.
   */
  recipe: DinnerRecipe | null;
};

const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;

function initial(group: GroupState, meal?: Dinner, userId?: string): Draft {
  const known = group.venues.some((v) => v.id === meal?.venueId);
  // An existing dinner keeps the place it was booked at, whoever edits it. A new one starts at the
  // cook's saved location, or nothing if they have none: never quietly somebody else's place. One given up has no
  // place, so whoever takes it over chooses one.
  const home = getCookLocation(group, userId);
  return {
    menu: meal?.menu ?? "", ingredients: meal?.ingredients ?? "", allergens: meal?.allergens ?? "", note: meal?.note ?? "",
    venueId: meal ? (known ? meal.venueId : "") : (home?.id ?? ""),
    time: meal?.time || "19:00", pickupTime: meal?.pickupTime || "18:00",
    allowTable: meal?.allowTable ?? true, allowPickup: meal?.allowPickup ?? true,
    seats: String(meal?.seats ?? Math.min(100, Math.max(2, group.maxDiners))),
    recipe: meal?.recipe ?? null,
  };
}

function problem(d: Draft, venues: Venue[], minSeats: number) {
  const seats = Number(d.seats);
  if (!d.menu.trim()) return "Add what you’re making. A rough idea is fine, you can change it later.";
  if (!venues.some((v) => v.id === d.venueId)) return "Choose where dinner is.";
  if (!d.allowTable && !d.allowPickup) return "Turn on eating together, pickup, or both.";
  if (!TIME.test(d.time)) return "Set a dinner time.";
  if (!TIME.test(d.pickupTime)) return "Set a pickup time.";
  if (!d.seats.trim() || !Number.isInteger(seats) || seats < 1 || seats > 100) return "Seats must be a whole number from 1 to 100.";
  if (seats < minSeats) return `Keep at least ${plural(minSeats, "seat")}: your household plus everyone booked or waiting at the table.`;
  return "";
}

export function MealForm({ group, date, meal, save, onCancel, userId, act }: Props) {
  const uid = useId();
  const venues = group.venues;
  const [draft, setDraft] = useState(() => initial(group, meal, userId));
  const [details, setDetails] = useState(() => !!(meal && (meal.ingredients || meal.allergens || meal.note)));
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const [adding, setAdding] = useState(false);
  const [place, setPlace] = useState<LocationDraft | null>(null);
  const [placeBusy, setPlaceBusy] = useState(false);
  const [placeErr, setPlaceErr] = useState("");
  const [placeHome, setPlaceHome] = useState(false);
  const [planning, setPlanning] = useState(false);
  // Saved recipes open in place of the planner, so the draft above stays mounted and as typed while browsing.
  const [browsing, setBrowsing] = useState(false);
  // The recipe being changed, as it was when its editor opened. The editor holds the changes until they're used.
  const [editing, setEditing] = useState<DinnerRecipe | null>(null);
  const savedButton = useRef<HTMLButtonElement>(null);
  const editButton = useRef<HTMLButtonElement>(null);
  const backToSaved = useRef(false);
  const backToEdit = useRef(false);
  const knownVenues = useRef<Set<string> | null>(null);
  // Practice groups live on this device only, so they have no AI planning.
  const live = !isDemoGroup(group.id);

  // Taking over a dinner given up: you'll be its cook, for everyone already booked there, once it's saved.
  const accepting = !!meal?.replacing;
  // You're the cook for new dinners, your own and one you take over; a host may be editing someone else's night.
  const own = !meal || meal.cookId === userId || accepting;
  const mine = getCookLocation(group, userId);
  const canAdd = !!act && !!userId;

  // Typing over a menu or its ingredients makes an applied recipe stale, so it goes with them.
  const set = <K extends keyof Draft>(key: K, value: Draft[K]) => {
    setDraft((d) => ({ ...d, [key]: value, ...(key === "menu" || key === "ingredients" ? { recipe: null } : {}) }));
    setError("");
  };
  // Fills the dinner in from a planned recipe. Saving keeps it; nothing is saved from here.
  const applyRecipe = (r: DinnerRecipe) => {
    setDraft((d) => ({ ...d, menu: r.name, ingredients: ingredientsText(r), allergens: r.allergens.join(", "), recipe: r }));
    setDetails(true);
    setError("");
  };
  // Closing the library, or using one of its recipes, puts focus back on the Saved recipes button it came from.
  const closeLibrary = () => { backToSaved.current = true; setBrowsing(false); };
  const useSaved = (r: DinnerRecipe) => { applyRecipe(r); closeLibrary(); };
  useEffect(() => {
    if (!browsing && backToSaved.current) { backToSaved.current = false; savedButton.current?.focus(); }
  }, [browsing]);
  // Changes from the editor fill the dinner in again, so its menu and ingredients still match the recipe. Its allergens
  // change only as the recipe's did, so any the cook listed by hand stay. Closing the editor puts focus back on Edit recipe.
  const closeEditor = () => { backToEdit.current = true; setEditing(null); };
  const applyEdited = (before: DinnerRecipe, r: DinnerRecipe) => {
    setDraft((d) => ({ ...d, menu: r.name, ingredients: ingredientsText(r), allergens: editedAllergens(d.allergens, before.allergens, r.allergens), recipe: r }));
    setDetails(true);
    setError("");
    closeEditor();
  };
  useEffect(() => {
    if (!editing && backToEdit.current) { backToEdit.current = false; (editButton.current ?? savedButton.current)?.focus(); }
  }, [editing]);

  // A place added from here gets picked as soon as it arrives in the refreshed group. Only one you
  // added counts, so another member's place arriving at the same moment is never picked by mistake.
  const venueIds = venues.map((v) => v.id).join("|");
  useEffect(() => {
    const before = knownVenues.current;
    if (!before) return;
    const fresh = venues.find((v) => !before.has(v.id) && v.by === userId);
    if (fresh) {
      knownVenues.current = null;
      setDraft((d) => ({ ...d, venueId: fresh.id }));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [venueIds]);

  const cook = memberOf(group, accepting ? userId ?? "" : meal?.cookId ?? userId ?? "");
  // Plan with AI starts from the plates really booked (the cook's household once), not from seats.
  const planPortions = plannedPortions(group, meal, accepting ? userId ?? "" : meal?.cookId ?? userId ?? "");
  const t = meal ? tally(group, meal) : null;
  // Taking one over, your own plate there goes, as your household is counted as the cook's.
  const others = (list: [string, string[]][]) => list.filter(([uid]) => !accepting || uid !== userId);
  const tableBooked = t ? others(t.table) : [];
  const pickupBooked = t ? others(t.pickup) : [];
  const plate = userId ? meal?.rsvps[userId] : undefined;
  const ownPlate = accepting && !!plate && plate.mode !== "skip";
  // Claiming a night people asked for books them in as they asked, so their places and options are kept.
  // Your own request is replaced by cooking it.
  const waiting = meal ? [] : waitingOn(group, date).filter((r) => r.userId !== userId);
  const ownAsk = !meal && !!userId && !!requestOf(group, userId, date);
  const owers = waiting.filter((r) => pickedTurns(group, r.userId, date).length > 0).map((r) => householdOf(group, r.userId));
  const waitTable = waiting.filter((r) => r.mode === "table").reduce((n, r) => n + r.dinerIds.length, 0);
  const bookedTable = tableBooked.reduce((n, [, ids]) => n + ids.length, 0);
  const minSeats = Math.max(1, (cook?.diners.length ?? 1) + (t ? bookedTable : waitTable));
  const tableUsed = t ? tableBooked.length > 0 : waiting.some((r) => r.mode === "table");
  const pickupUsed = t ? pickupBooked.length > 0 : waiting.some((r) => r.mode === "pickup");
  const booked = [...tableBooked, ...pickupBooked].map(([uid]) => householdOf(group, uid));
  const day = dayName(date);

  // Say what the preselection means: picking another place is for this night only.
  const chosen = venues.find((v) => v.id === draft.venueId);
  const whereHint = meal && !accepting
    ? `Changing the place only moves this dinner${own ? "; your cook location stays the same" : ""}.`
    : mine
      ? chosen?.id === mine.id
        ? "Your cook location is picked. Choose another place just for this night if you like."
        : chosen
          ? `Just for this night. Your cook location stays ${mine.name}.`
          : `Choose where dinner is. Your cook location is ${mine.name}.`
      : `No cook location saved yet. Choose a place for this night${canAdd ? ", or add yours below" : ""}.`;

  // "Cook something again": your earlier dishes in this group, newest first, each once.
  const again = (() => {
    if ((meal && !accepting) || !userId) return [] as Dinner[];
    const seen = new Set<string>();
    return group.dinners
      .filter((d) => d.cookId === userId && d.menu.trim())
      .sort((a, b) => b.date.localeCompare(a.date))
      .filter((d) => { const k = d.menu.trim().toLowerCase(); if (seen.has(k)) return false; seen.add(k); return true; })
      .slice(0, 6);
  })();
  const reuse = (d: Dinner) => {
    setDraft((x) => ({ ...x, menu: d.menu, ingredients: d.ingredients, allergens: d.allergens, note: x.note, recipe: null }));
    if (d.ingredients || d.allergens) setDetails(true);
    setError("");
  };

  // Everyone else's food notes, so the cook can plan around them.
  const notes = group.members
    .filter((m) => m.userId !== (cook?.userId ?? userId))
    .flatMap((m) => m.diners)
    .filter((d) => d.diet.trim())
    .map((d) => `${firstName(d.name)}: ${d.diet.trim()}`);

  const picked = allergenList(draft.allergens);
  const has = (a: string) => picked.some((p) => p.toLowerCase() === a.toLowerCase());
  const toggleAllergen = (a: string) => {
    const next = has(a) ? picked.filter((p) => p.toLowerCase() !== a.toLowerCase()) : [...picked, a.toLowerCase()];
    set("allergens", next.join(", "));
  };
  const seatsNum = Number(draft.seats) || 0;
  const bump = (n: number) => set("seats", String(Math.min(100, Math.max(minSeats, (seatsNum || minSeats) + n))));

  async function addPlace() {
    if (!act || !userId || placeBusy || pending) return;
    if (!place || !Number.isFinite(place.lat) || !Number.isFinite(place.lng) || !place.name.trim() || !place.address.trim() || !place.area.trim()) {
      setPlaceErr("Add a name and the full address, then search for the neighbourhood and pick a match.");
      return;
    }
    setPlaceBusy(true);
    setPlaceErr("");
    knownVenues.current = new Set(venues.map((v) => v.id));
    // On your own dinner, a first location is saved automatically; replacing an existing default
    // needs the checkbox. Editing someone else's night explicitly leaves your default alone.
    const makeDefault = own && (!mine || placeHome);
    try {
      await act("venue.add", { groupId: group.id, name: place.name.trim(), address: place.address.trim(), area: place.area, lat: place.lat, lng: place.lng, makeDefault });
      setAdding(false);
      setPlace(null);
      setPlaceHome(false);
    } catch (e) {
      knownVenues.current = null;
      setPlaceErr(failure(e, "That place couldn’t be saved. Please try again."));
    } finally {
      setPlaceBusy(false);
    }
  }

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (pending || placeBusy) return;
    if (date < londonToday()) { setError("This night has passed, so it can’t be changed."); return; }
    if (editing) { setError("Finish changing the recipe first: use your changes, or cancel them."); return; }
    const issue = problem(draft, venues, minSeats);
    if (issue) { setError(issue); return; }
    setPending(true);
    setError("");
    try {
      await save({
        ...(meal ? { id: meal.id } : {}), date,
        menu: draft.menu.trim(), ingredients: draft.ingredients.trim(), allergens: draft.allergens.trim(), note: draft.note.trim(),
        venueId: draft.venueId, time: draft.time, pickupTime: draft.pickupTime,
        allowTable: draft.allowTable, allowPickup: draft.allowPickup, seats: Number(draft.seats),
        // Null when there's none: the server then clears any recipe this dinner had.
        recipe: draft.recipe,
      });
    } catch (err) {
      // The draft stays exactly as typed; the parent closes the sheet only on success.
      setError(failure(err, "Couldn’t save this dinner. Try again."));
    } finally {
      setPending(false);
    }
  }

  return (
    <form className="form" onSubmit={submit} noValidate aria-busy={pending}>
      <p className="sub">{accepting ? "You take over cooking it for everyone booked, and it counts toward your week. Nothing changes until you save."
        : meal ? "Changes show up for everyone right away." : "You cook for everyone who signs up, and it counts toward your week."}</p>
      {accepting && (
        <div className="well">
          <span className="kicker">already booked</span>
          <p className="sub">
            {booked.length ? `${cap(joinAnd(booked))}. Every booking stays exactly as it is, so the seats and ways of eating they booked stay on.` : "Nobody’s booked yet."}
            {ownPlate ? " Your own plate here goes: your household eats as the cook’s." : ""}
          </p>
        </div>
      )}
      {waiting.length > 0 && (
        <div className="well">
          <span className="kicker">waiting for a cook</span>
          <p className="sub">
            {`${cap(waitingWords(group, waiting, userId ?? ""))}. They’re booked in as they asked when you claim ${day}`}
            {owers.length ? `, and ${joinAnd(owers)} will owe you a night.` : "."}
          </p>
        </div>
      )}
      {ownAsk && <p className="tiny">You asked for dinner on {day}. Cooking it yourself replaces your request, and you won’t owe anyone for it.</p>}

      <div className="field">
        <label className="kicker" htmlFor={`${uid}-menu`}>what’s for dinner</label>
        <input id={`${uid}-menu`} className="input" value={draft.menu} maxLength={150} required placeholder="Red lentil dal, rice, cucumber salad"
          onChange={(e) => set("menu", e.target.value)} />
      </div>
      {again.length > 0 && (
        <div className="field">
          <span className="kicker" id={`${uid}-again`}>or cook something again</span>
          <div className="again" role="group" aria-labelledby={`${uid}-again`}>
            {again.map((d) => (
              <button key={d.id} type="button" className={draft.menu === d.menu ? "chip on" : "chip"} aria-pressed={draft.menu === d.menu} onClick={() => reuse(d)}>
                {d.menu.length > 34 ? d.menu.slice(0, 32) + "…" : d.menu}
              </button>
            ))}
          </div>
        </div>
      )}

      {(live || !!userId) && (
        <div className="field">
          {planning ? (
            <RecipePlanner groupId={group.id} portions={planPortions} current={draft.recipe ?? undefined}
              onApply={applyRecipe} onClose={() => setPlanning(false)} />
          ) : browsing && userId ? (
            <RecipeLibrary onUse={useSaved} onClose={closeLibrary} />
          ) : editing ? (
            <RecipeEditor recipe={editing} saveLabel="Use changes" onSave={(r) => applyEdited(editing, r)} onCancel={closeEditor}
              lead="Changes go on this dinner when you save it. Its menu and ingredients follow the recipe, and allergens you add or take out here change on the dinner too." />
          ) : (
            <div className="wrap">
              {live && (
                <button type="button" className="btn ghost mini more" onClick={() => setPlanning(true)}>
                  <Icon name="plus" size={15} stroke={2.4} /> Plan with AI
                </button>
              )}
              {!!userId && (
                <button ref={savedButton} type="button" className="btn ghost mini more" onClick={() => setBrowsing(true)}>Saved recipes</button>
              )}
            </div>
          )}
          {draft.recipe && !planning && !browsing && !editing && (
            <div className="col" style={{ gap: 6 }}>
              <p className="tiny">Recipe on this dinner: <b>{draft.recipe.name}</b>, serving {draft.recipe.servings}{draft.recipe.nutrition ? ", with estimated nutrition per serving" : ""}. Check the portions and food needs for this dinner. Saving keeps it.{" "}
                <button type="button" className="btn ghost mini" onClick={() => setDraft((d) => ({ ...d, recipe: null }))}>Take it off</button></p>
              <div className="wrap">
                <button ref={editButton} type="button" className="btn soft mini" onClick={() => setEditing(draft.recipe)}>
                  <Icon name="edit" size={15} stroke={2.3} /> Edit recipe
                </button>
                <SaveRecipeButton recipe={draft.recipe} />
              </div>
            </div>
          )}
        </div>
      )}

      <div className="field">
        <span className="kicker" id={`${uid}-how`}>how people get dinner</span>
        <div className="wrap" role="group" aria-labelledby={`${uid}-how`}>
          <button type="button" className={draft.allowTable ? "chip on" : "chip"} aria-pressed={draft.allowTable}
            disabled={draft.allowTable && tableUsed} title={draft.allowTable && tableUsed ? "Someone has booked a seat" : undefined}
            onClick={() => set("allowTable", !draft.allowTable)}><Icon name="plate" size={14} stroke={2.4} /> Eat together</button>
          <button type="button" className={draft.allowPickup ? "chip on" : "chip"} aria-pressed={draft.allowPickup}
            disabled={draft.allowPickup && pickupUsed} title={draft.allowPickup && pickupUsed ? "Someone has booked a pickup" : undefined}
            onClick={() => set("allowPickup", !draft.allowPickup)}><Icon name="box" size={14} stroke={2.4} /> Pickup</button>
        </div>
        {(tableUsed || pickupUsed) && <span className="tiny">{meal ? "Options people have already booked stay on." : "Options people waiting asked for stay on."}</span>}
      </div>

      <div className="two">
        <div className="field">
          <label className="kicker" htmlFor={`${uid}-time`}>dinner at</label>
          <input id={`${uid}-time`} className="input" type="time" value={draft.time} onChange={(e) => set("time", e.target.value)} />
        </div>
        <div className="field">
          <label className="kicker" htmlFor={`${uid}-pick`}>pickup from</label>
          <input id={`${uid}-pick`} className="input" type="time" value={draft.pickupTime} onChange={(e) => set("pickupTime", e.target.value)} />
        </div>
      </div>

      <div className="field">
        <label className="kicker" htmlFor={`${uid}-seats`}>seats at the table</label>
        <div className="stepper">
          <button type="button" className="iconbtn sm" aria-label="One seat fewer" disabled={seatsNum <= minSeats} onClick={() => bump(-1)}><Icon name="minus" size={16} stroke={2.6} /></button>
          <input id={`${uid}-seats`} className="input tnum" type="number" inputMode="numeric" min={minSeats} max={100} step={1} value={draft.seats}
            aria-describedby={`${uid}-seats-hint`} onChange={(e) => set("seats", e.target.value)} />
          <button type="button" className="iconbtn sm" aria-label="One more seat" disabled={seatsNum >= 100} onClick={() => bump(1)}><Icon name="plus" size={16} stroke={2.6} /></button>
        </div>
        <span id={`${uid}-seats-hint`} className="tiny">Count your own household too{t && bookedTable ? `, plus the ${plural(bookedTable, "person", "people")} already booked` : waitTable ? `, plus the ${plural(waitTable, "person", "people")} waiting to eat together` : ""}.</span>
      </div>

      <fieldset className="field" aria-describedby={venues.length ? `${uid}-where-hint` : undefined}>
        <legend className="kicker">where</legend>
        {venues.length ? (
          <>
            <div className="opts">
              {venues.map((v) => (
                <label key={v.id} className={draft.venueId === v.id ? "opt wide on" : "opt wide"}>
                  <input type="radio" name={`${uid}-venue`} checked={draft.venueId === v.id} onChange={() => set("venueId", v.id)} />
                  <span className="tile" aria-hidden="true" style={{ width: 38, height: 38 }}><Icon name="home" size={18} /></span>
                  <span className="col" style={{ minWidth: 0 }}>
                    <b>{v.name}</b>
                    <span className="tiny">{v.address || `Around ${v.area}`}</span>
                    {own && mine?.id === v.id && <span className="tiny"><Icon name="check" size={12} stroke={2.6} /> Your cook location</span>}
                  </span>
                </label>
              ))}
            </div>
            <span id={`${uid}-where-hint`} className="tiny">{whereHint}</span>
          </>
        ) : (
          <p className="err">This group has no cook locations yet. Add one below.</p>
        )}
        {canAdd && !adding && (
          <button type="button" className="btn ghost mini more" onClick={() => { setAdding(true); setPlaceErr(""); }}>
            <Icon name="plus" size={15} stroke={2.4} /> Add a cook location
          </button>
        )}
        {canAdd && adding && (
          <div className="well">
            <LocationFields value={place} onChange={setPlace} disabled={placeBusy} />
            {own && mine ? (
              <label className={placeHome ? "opt wide on" : "opt wide"}>
                <input type="checkbox" checked={placeHome} disabled={placeBusy} onChange={(e) => setPlaceHome(e.target.checked)} />
                <span className="tile" aria-hidden="true" style={{ width: 38, height: 38 }}><Icon name={placeHome ? "check" : "home"} size={18} /></span>
                <span className="col" style={{ minWidth: 0 }}>
                  <b>Use as my cook location</b>
                  <span className="tiny">{placeHome ? "New dinners you cook will start here." : `Your cook location stays ${mine.name}.`}</span>
                </span>
              </label>
            ) : (
              <p className="tiny">{!own ? "This location is for this dinner. Your own cook location won’t change." : mine ? `Your cook location stays ${mine.name}.` : "It’ll also become your cook location, since you don’t have one yet."}</p>
            )}
            {placeErr && <p className="err" role="alert">{placeErr}</p>}
            <div className="wrap">
              <button type="button" className="btn primary mini" disabled={placeBusy || pending} onClick={() => void addPlace()}>{placeBusy ? "Saving…" : "Save location"}</button>
              <button type="button" className="btn soft mini" disabled={placeBusy} onClick={() => { setAdding(false); setPlaceErr(""); setPlaceHome(false); }}>Cancel</button>
            </div>
          </div>
        )}
      </fieldset>

      {notes.length > 0 && (
        <div className="well">
          <span className="kicker">food notes in the group</span>
          <p className="sub">{notes.join(" · ")}</p>
        </div>
      )}

      {details ? (
        <>
          <div className="field">
            <label className="kicker" htmlFor={`${uid}-ing`}>ingredients (optional)</label>
            <textarea id={`${uid}-ing`} className="input" rows={3} maxLength={2000} value={draft.ingredients}
              placeholder="Red lentils, rice, cucumber, yogurt" onChange={(e) => set("ingredients", e.target.value)} />
          </div>
          <div className="field">
            <span className="kicker" id={`${uid}-alg-lab`}>allergens</span>
            <div className="wrap" role="group" aria-labelledby={`${uid}-alg-lab`}>
              {ALLERGENS.map((a) => (
                <button key={a} type="button" className={has(a) ? "chip on" : "chip"} aria-pressed={has(a)} onClick={() => toggleAllergen(a)}>{a}</button>
              ))}
            </div>
            <label className="sr" htmlFor={`${uid}-alg`}>Allergens, as text</label>
            <input id={`${uid}-alg`} className="input" maxLength={1000} value={draft.allergens} placeholder="Anything else, like mustard or celery"
              aria-describedby={`${uid}-alg-hint`} onChange={(e) => set("allergens", e.target.value)} />
            <span id={`${uid}-alg-hint`} className="tiny">Name the ones you know are in it. Anyone with an allergy should still check with you.</span>
          </div>
          <div className="field">
            <label className="kicker" htmlFor={`${uid}-note`}>note for everyone (optional)</label>
            <textarea id={`${uid}-note`} className="input" rows={2} maxLength={2000} value={draft.note}
              placeholder="Bring a container. It’s a little spicy." onChange={(e) => set("note", e.target.value)} />
          </div>
        </>
      ) : (
        <button type="button" className="btn ghost mini more" onClick={() => setDetails(true)}>
          <Icon name="plus" size={15} stroke={2.4} /> Ingredients, allergens and a note
        </button>
      )}

      {error && <p className="err" role="alert">{error}</p>}
      <div className="col" style={{ gap: 10 }}>
        <button className="btn primary wide" type="submit" disabled={pending || placeBusy || !venues.length}>{pending ? "Saving…" : accepting ? `Take over ${day}` : meal ? "Save changes" : `Claim ${day}`}</button>
        <button className="btn ghost wide" type="button" onClick={onCancel}>Cancel</button>
      </div>
    </form>
  );
}

export default MealForm;
