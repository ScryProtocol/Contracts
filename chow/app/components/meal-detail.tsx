"use client";

import { useRef, useState } from "react";
import type { Action, Dinner, GroupState } from "../lib/types";
import type { Act } from "../lib/use-chow";
import { calledMeals, needsCook, owedTurns, paidMeals, returnMeals } from "../lib/calculations";
import { isDemoGroup } from "../lib/demo-groups";
import { aiPlanned } from "../lib/recipe";
import { canonicalRecipe } from "../lib/saved-recipes";
import { MealCallIn, placeNote } from "./call-in";
import { Icon } from "./icons";
import { MealNightPay } from "./night-pay";
import { Avatar, DateTile, useToast } from "./ui";
import { RsvpControl, pickText } from "./rsvp";
import { RatingSection } from "./rating";
import { AllergenTags } from "./week-view";
import { DinnerRecipe } from "./dinner-recipe";
import { AutoNote, KeepCover, giveUpPlan, giveUpWith, tryChange, type Keep } from "./usual-week";
import {
  addDinnerToCalendar, cap, colorOf, dayLabel, dayName, dayOfMonth, dayShort, dayVars, dinerLookup, failure, firstName, fmtTime,
  householdNames, householdOf, isHostIn, joinAnd, todayIn, longDate, mapsUrl, mascotOf, memberOf, nameOf, plural, replacementWords, tally, weekPhrase, worldOf,
} from "./kit";

type Confirm = "" | "remove" | "take";
type Props = {
  group: GroupState; meal: Dinner; userId: string;
  act: Act;
  onEdit: () => void; onClose: () => void;
  focus?: "take" | "cook";
  onSpots?: () => void;
  /** Owe this dinner's cook a night and book it. */
  onOwe?: () => void;
  /** Can't make a night you cook? Swap with someone, or release the night (see CantMakeIt). */
  onCant?: () => void;
};

export function MealDetail({ group, meal, userId, act, onEdit, onClose, focus, onSpots, onOwe, onCant }: Props) {
  const notify = useToast();
  const me = memberOf(group, userId);
  const cook = memberOf(group, meal.cookId);
  const venue = group.venues.find((v) => v.id === meal.venueId);
  const map = mapsUrl(group, venue);
  const place = venue && <><b>{venue.name}</b>{venue.address ? `, ${venue.address}` : ""}</>;
  const isCook = meal.cookId === userId;
  const host = isHostIn(group, userId);
  const canTake = meal.swapRequested && !isCook && !!me;
  const past = meal.date < todayIn(group);
  const day = dayName(meal.date);
  const [confirm, setConfirm] = useState<Confirm>(focus === "take" && canTake ? "take" : "");
  const [keep, setKeep] = useState<Keep>("");
  const [busy, setBusy] = useState("");
  const [err, setErr] = useState("");
  const inFlight = useRef(false);

  const t = tally(group, meal);
  const lookup = dinerLookup(group);
  const showDiet = isCook || host; // food notes are for the people cooking
  const people = (ids: string[]) => joinAnd(ids.map((id) => {
    const d = lookup.get(id);
    if (!d) return "a former diner";
    const diet = (d.diet || "").trim();
    return showDiet && diet ? `${firstName(d.name)} (${diet})` : firstName(d.name);
  }));
  // For the top of Cook it: the food notes of everyone booked, each by name ("Bo: No nuts").
  const foodNotes = [...t.table, ...t.pickup].flatMap(([, ids]) => ids).map((id) => {
    const d = lookup.get(id);
    const diet = (d?.diet || "").trim();
    return d && diet ? `${firstName(d.name)}: ${diet}` : "";
  }).filter(Boolean);
  const tableDiners = t.table.reduce((n, [, ids]) => n + ids.length, 0);
  // A nudge to everyone still deciding: an email asking whether they're coming, once a day a dinner (see "meal.remind").
  async function remind() {
    if (inFlight.current) return;
    inFlight.current = true;
    setBusy("remind");
    setErr("");
    try {
      const r = await act("meal.remind", { groupId: group.id, mealId: meal.id });
      notify(`Nudged ${plural(r.nudged ?? t.deciding.length, "household")}.`);
    } catch (e) {
      setErr(failure(e, "That nudge didn’t go. Please try again."));
    } finally {
      inFlight.current = false;
      setBusy("");
    }
  }
  const pickupDiners = t.pickup.reduce((n, [, ids]) => n + ids.length, 0);
  const booked = [
    ...t.table.map(([uid, ids]) => ({ mode: "table" as const, uid, ids })),
    ...t.pickup.map(([uid, ids]) => ({ mode: "pickup" as const, uid, ids })),
  ];
  const left = meal.seats - t.atTable;
  // Its cook can't make it from its own sheet (see CantMakeIt); here a host removes someone else's night, or anyone
  // takes one over the old way, each seeing what stops it before trying.
  const panel: Confirm = confirm === "remove" && host && !isCook ? "remove" : confirm === "take" && canTake ? "take" : "";
  const plan = panel === "remove" && me ? giveUpPlan(group, me, meal, "meal.remove", { mealId: meal.id }, keep) : null;
  const choice = plan ? giveUpWith(group, plan, keep, "give it up") : null;
  const taking = panel === "take" && me ? tryChange(group, me, "meal.take", { mealId: meal.id }) : null;
  const close = () => { setConfirm(""); setKeep(""); };
  const role = isCook ? "cook" : (() => { const r = (meal.rsvps || {})[userId]; return r && r.mode !== "skip" ? r.mode : null; })();
  // A past dinner can make up one owed night; it then counts for that earlier week.
  const madeUp = owedTurns(group).find((t) => t.status === "fulfilled" && t.mealId === meal.id);
  // An earlier free booking: the cook owed this guest a night, and it was booked free before covering a cooking night was the only way to repay one.
  const back = returnMeals(group).get(meal.id);
  const guest = back?.toUserId ? (back.toUserId === userId ? "you" : householdOf(group, back.toUserId)) : "";
  // A cooking night someone covers, for a night they owe or for pay: it stays its new cook's until it has happened.
  const covering = calledMeals(group).get(meal.id);
  const paidBy = paidMeals(group).get(meal.id);
  const held = !past && (!!covering || !!paidBy);
  // Given up and waiting for a replacement cook: nobody cooks it, anyone can take it over, and its bookings wait.
  const waits = needsCook(meal);
  const gave = meal.replacing?.from === userId;
  const planned = aiPlanned(meal.recipe);

  async function run(key: string, action: Action, fields: Record<string, unknown>, done: () => void) {
    if (inFlight.current || past) return;
    inFlight.current = true;
    setBusy(key);
    setErr("");
    try {
      await act(action, { groupId: group.id, mealId: meal.id, ...fields });
      done();
    } catch (e) {
      setErr(failure(e, "That change couldn’t be saved. Please try again."));
    } finally {
      inFlight.current = false;
      setBusy("");
    }
  }
  /** A swap asked the old way, still open for anyone to take the night over: withdrawn here. */
  const withdrawSwap = () => void run("swap", "meal.swap", { requested: false }, () => notify(`Swap request withdrawn. You still cook ${day}.`));
  const finish = () => {
    if (!panel) return;
    if (panel === "remove") {
      const fields = choice ? choice.fields : {};
      if (fields) void run("remove", "meal.remove", fields, () => { notify(`${day} is open again.${choice?.kept ?? ""}`); onClose(); });
    } else void run("take", "meal.take", {}, () => { notify(`You’re cooking ${day} now. Check the menu and times.`); onEdit(); });
  };

  return (
    <div className="form detail">
      <div className="row detail-head" style={dayVars(meal.date)}>
        <DateTile dow={dayShort(meal.date)} dom={dayOfMonth(meal.date)} color={worldOf(meal.date)} />
        <div className="col grow" style={{ gap: 2 }}>
          <span className="kicker">{longDate(meal.date)}{meal.planned ? " · usual night" : ""}{waits ? " · given up" : ""}{past ? " · past" : ""}</span>
          <span className="hero-title">{waits ? "Replacement cook needed" : meal.menu || "Menu coming soon"}</span>
          {waits ? <span className="sub">{replacementWords(group, meal, userId)}</span> : (
            <span className="sub cooks">
              <Avatar small mascot={mascotOf(group, meal.cookId)} color={colorOf(group, meal.cookId)} />
              {isCook ? "You’re cooking" : `${householdNames(cook?.diners ?? [{ name: nameOf(group, meal.cookId) }])} cooking`}{placeNote(group, meal, userId)}
            </span>
          )}
        </div>
      </div>

      {meal.swapRequested && !past && (
        <div className="swapbox">
          <span className="sub">{isCook ? "You asked for a swap: anyone can take this night over." : `${cap(householdNames(cook?.diners ?? []) || "The cook")} would love someone to take this night.`}</span>
          {canTake && !panel && <button type="button" className="btn primary mini" onClick={() => setConfirm("take")}>Take over {dayShort(meal.date)}</button>}
          {isCook && <button type="button" className="btn soft mini" disabled={!!busy} onClick={withdrawSwap}>{busy === "swap" ? "Withdrawing…" : "Withdraw swap request"}</button>}
        </div>
      )}

      {/* Once it has happened: what everyone made of it, and this household's own score to give (see RatingSection). */}
      <RatingSection group={group} meal={meal} userId={userId} act={act} />

      <section className="well" aria-label="Where and when">
        <span className="kicker">where and when</span>
        <ul className="facts">
          {meal.allowTable && <li><Icon name="plate" size={15} stroke={2.3} /><span>Eat together at {fmtTime(meal.time)} · {left > 0 ? `${plural(left, "seat")} left of ${meal.seats}` : "table full"}</span></li>}
          {meal.allowPickup && <li><Icon name="box" size={15} stroke={2.3} /><span>Pickup from {fmtTime(meal.pickupTime)}</span></li>}
          <li><Icon name="home" size={15} stroke={2.3} /><span>
            {venue ? <>{map ? <a href={map} target="_blank" rel="noreferrer">{place}<span className="sr"> in Google Maps</span></a> : place}{venue.area ? ` · around ${venue.area}` : ""}</> : waits ? "Whoever takes it over chooses where" : "Place to be confirmed"}
          </span></li>
        </ul>
      </section>

      <section className="well" aria-label="What’s in it">
        <span className="kicker">what’s in it</span>
        <p className="sub ingr">{meal.ingredients || "The cook hasn’t listed ingredients yet."}</p>
        {meal.allergens.trim() ? <AllergenTags text={meal.allergens} /> : <span className="tiny">{planned ? "No allergens listed." : "No allergens listed. If you have an allergy, check with the cook."}</span>}
        {/* A recipe Claude planned named its own allergens, which filled these in: said right by them, for whoever is deciding whether to eat it. */}
        {planned && <p className="tiny warn"><Icon name="info" size={13} stroke={2.4} /> Recipe planned with AI. If you have an allergy, check with the cook.</p>}
        {meal.note && <p className="note">{meal.note}</p>}
      </section>

      {!isCook && me && (
        <section className="well" aria-label="Your plan">
          <span className="kicker">your plan</span>
          {past ? <span className="chip static sm">{pickText((meal.rsvps || {})[userId], true, me.diners.length)}</span>
            : <RsvpControl group={group} meal={meal} userId={userId} act={act} onSpots={onSpots} onOwe={onOwe} />}
          {!past && <AutoNote group={group} userId={userId} day={meal.date} act={act} />}
        </section>
      )}

      {/* The dinner's recipe is a page of the recipe book, and while it's being cooked from, it's all the sheet shows (see DinnerRecipe). */}
      {meal.recipe && !waits && (
        <DinnerRecipe key={canonicalRecipe(meal.recipe)} group={group} meal={meal} userId={userId} recipe={meal.recipe} plates={t.portions}
          notes={showDiet ? foodNotes : undefined} startCooking={isCook && !past && focus === "cook"} />
      )}

      <section className="well" aria-label="Who’s coming">
        <div className="spread">
          <span className="kicker">who’s coming</span>
          <span className="chip static sm">{plural(t.portions, "plate")}</span>
        </div>
        <ul className="plain who-list">
          {!waits && (
            <li className="prow">
              <Avatar mascot={mascotOf(group, meal.cookId)} color={colorOf(group, meal.cookId)} />
              <span className="nm"><b>{cook?.name ?? "Former member"}{isCook ? " (you)" : ""}</b><span className="tiny">Cooking · {people(cook?.diners.map((d) => d.id) ?? []) || "household"}</span></span>
              <span className="tiny tnum">{t.cookDiners}</span>
            </li>
          )}
          {booked.map(({ mode, uid, ids }) => (
            <li key={uid} className="prow">
              <Avatar mascot={mascotOf(group, uid)} color={colorOf(group, uid)} />
              <span className="nm"><b>{nameOf(group, uid)}{uid === userId ? " (you)" : ""}</b><span className="tiny">{mode === "table" ? "At the table" : "Picking up"} · {people(ids) || "someone"}</span></span>
              <span className="tiny tnum">{ids.length}</span>
            </li>
          ))}
        </ul>
        <span className="tiny">
          {[meal.allowTable ? `${t.atTable} at the table` : "", meal.allowPickup ? `${pickupDiners} to go` : "",
            t.skip.length ? `${plural(t.skip.length, "household")} skipping` : "", !past && !waits && t.deciding.length ? `${t.deciding.length} still deciding` : ""]
            .filter(Boolean).join(" · ") || (tableDiners + pickupDiners ? "" : "No bookings yet.")}
        </span>
        {isCook && !past && !waits && t.deciding.length > 0 && !isDemoGroup(group.id) && (
          <div className="wrap">
            <button type="button" className="btn ghost mini" disabled={busy === "remind"} onClick={() => void remind()}>{busy === "remind" ? "Nudging…" : `Nudge ${plural(t.deciding.length, "household")}`}</button>
          </div>
        )}
      </section>

      <MealCallIn group={group} meal={meal} userId={userId} act={act} />
      <MealNightPay group={group} meal={meal} userId={userId} act={act} />

      {madeUp && (
        <p className="tiny well">
          {covering
            ? `${isCook ? "You" : cap(householdNames(cook?.diners ?? [{ name: nameOf(group, meal.cookId) }]))} covered ${covering.byUserId === userId ? "your" : `${householdOf(group, covering.byUserId)}’s`} cooking night here, making up a night owed from ${weekPhrase(madeUp.week)}.`
            : `${isCook ? "You" : cap(householdNames(cook?.diners ?? [{ name: nameOf(group, meal.cookId) }]))} made up an owed night from ${weekPhrase(madeUp.week)} with this dinner.`}
        </p>
      )}
      {guest && (
        <p className="tiny well">
          {`Booked earlier as a free dinner for ${guest}, for a night ${isCook ? "you" : householdOf(group, meal.cookId)} owed ${guest === "you" ? "you" : "them"}.`}
        </p>
      )}
      {past && <p className="sub">This dinner has passed.</p>}

      {!past && !panel && waits && me && (
        // Anyone in the group takes it over explicitly, choosing the menu and place in the cooking form. A host can
        // still remove it, though never the household that just gave it up.
        <div className="wrap">
          <button type="button" className="btn primary mini" disabled={!!busy} onClick={onEdit}><Icon name="swap" size={15} stroke={2.3} /> {gave ? "Cook it after all" : `Take over ${dayShort(meal.date)}`}</button>
          {host && !gave && <button type="button" className="btn soft mini" disabled={!!busy} onClick={() => setConfirm("remove")}>Remove dinner</button>}
        </div>
      )}
      {!past && !panel && !waits && (isCook || host) && (
        <div className="wrap">
          <button type="button" className="btn primary mini" disabled={!!busy} onClick={onEdit}><Icon name="edit" size={15} stroke={2.3} /> Edit dinner</button>
          {isCook && !held && onCant && <button type="button" className="btn soft mini" disabled={!!busy} onClick={onCant}>Can’t make it?</button>}
          {!isCook && !held && <button type="button" className="btn soft mini" disabled={!!busy} onClick={() => setConfirm("remove")}>Remove dinner</button>}
        </div>
      )}
      {held && !isCook && host && <p className="tiny">It can’t be removed: its cook is covering this night for someone.</p>}
      {role && !past && (
        <button type="button" className="btn ghost mini cal" onClick={() => addDinnerToCalendar(group, meal, role)}>
          <Icon name="calAdd" size={15} stroke={2.2} /> Add to calendar
        </button>
      )}

      {panel && (
        <div className="banner wait" role="group" aria-label={panel === "remove" ? "Confirm removing this dinner" : "Confirm taking over this dinner"}>
          <Icon name={panel === "remove" ? "x" : "swap"} size={22} />
          <span>
            <b>{panel === "remove" ? "Remove this dinner?" : `Take over ${day}?`}</b>{" "}
            {panel === "remove"
              ? `Everyone booked will need to choose again.${choice?.lost.length ? ` You’re also taken off ${joinAnd(choice.lost.map(dayLabel))}, since cooking was your cover that week.` : ""}`
              : "Current bookings are cleared so everyone books again."}
          </span>
          {plan && me && <KeepCover group={group} me={me} plan={plan} value={choice?.key ?? ""} disabled={!!busy} onChange={(k) => { setKeep(k); setErr(""); }} />}
          {taking?.problem && <p className="err" role="alert" style={{ gridColumn: "1 / -1" }}>{taking.problem}</p>}
          <div className="acts">
            <button type="button" className="btn primary mini" disabled={!!busy || (!!choice && !choice.fields) || !!taking?.problem} onClick={finish}>
              {busy ? "Working…" : panel === "remove" ? "Remove dinner" : "Take over"}
            </button>
            <button type="button" className="btn soft mini" disabled={!!busy} onClick={close}>Not now</button>
          </div>
        </div>
      )}

      {err && <p className="err" role="alert">{err}</p>}
    </div>
  );
}

export default MealDetail;
