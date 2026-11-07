"use client";

import { useId, useState } from "react";
import type { Action, CallIn, Dinner, GroupState, OwedTurn } from "../lib/types";
import type { Act } from "../lib/use-chow";
import { callIns, callProblem, calledMeals, ledger, monday, needsCook, openCall, owedTurns, paidMeals, turnFixed, weekPays } from "../lib/calculations";
import { getCookLocation } from "../lib/cook-location";
import { Icon } from "./icons";
import LocationFields, { type LocationDraft } from "./location-fields";
import { Simmer, useToast } from "./ui";
import { tryChange } from "./usual-week";
import { cap, dayLabel, failure, fmtTime, householdOf, joinAnd, londonToday, memberOf, owesWord, plural, tally, weekPhrase } from "./kit";

// Asking for an owed night back: the cook it's owed to asks whoever owes it to cover one of their own coming cooking
// nights, and they accept or decline. Covering means taking over cooking that dinner, at a place the new cook chooses.
// These screens explain it and preview every step; the server decides.

const byDate = (a: { date: string }, b: { date: string }) => a.date.localeCompare(b.date);
/** "you", or a household's names. */
const nameIn = (group: GroupState, uid: string, userId: string) => (uid === userId ? "you" : householdOf(group, uid));
/** "your", or "Sam’s". */
const whose = (name: string) => (name === "you" ? "your" : `${name}’s`);
const many = (name: string) => name === "you" || name.includes(" and ");
/**
 * What `turn` is owed for: "from next week", or, owed for a night cooked in its debtor's place, "for cooking your Thu
 * 10 Jan night", `their` as its cook says it (see OwedTurn.night).
 */
function owedWhy(group: GroupState, turn: OwedTurn, their: boolean): string {
  if (!turn.night) return `from ${weekPhrase(turn.week)}`;
  const d = group.dinners.find((x) => x.id === turn.night);
  return `for cooking ${their ? "their" : "your"} ${d ? `${dayLabel(d.date)} ` : ""}night`;
}
/** A location typed in full, with its area picked: ready to send as a new place for this dinner. */
const complete = (d: LocationDraft | null): d is LocationDraft =>
  !!d && !!d.name.trim() && !!d.address.trim() && !!d.area.trim() && Number.isFinite(d.lat) && Number.isFinite(d.lng);

/** Nights owed to `userId` they could ask for now: still owed, their cook fixed, not repaid or asked for yet. */
export function callableTurns(group: GroupState, userId: string, today = londonToday()): OwedTurn[] {
  return owedTurns(group).filter((t) => t.status === "pending" && t.toUserId === userId && !t.returnMealId && !openCall(group, t.id)
    && !!memberOf(group, t.userId) && turnFixed(group, t, today)).sort((a, b) => a.week.localeCompare(b.week) || a.createdAt - b.createdAt);
}
/** Coming cooking nights the cook `turn` is owed to could ask its debtor to cover, soonest first. */
export const callChoices = (group: GroupState, turn: OwedTurn, today = londonToday()): Dinner[] =>
  group.dinners.filter((d) => !callProblem(group, turn, d, today)).sort(byDate);
/** The newest request on owed night `turnId`, whatever its answer. */
export const callFor = (group: GroupState, turnId: string): CallIn | undefined =>
  callIns(group).filter((c) => c.turnId === turnId).sort((a, b) => b.at - a.at)[0];
/**
 * " · covering your night", " · covering Sam’s night", or nothing: a cooking night covered for a night that was owed, or
 * for pay.
 */
export function placeNote(group: GroupState, meal: Dinner, userId: string): string {
  const c = calledMeals(group).get(meal.id) ?? paidMeals(group).get(meal.id);
  return c ? ` · covering ${whose(nameIn(group, c.byUserId, userId))} night` : "";
}

/** Where a new cook would cook a dinner they take over in someone's place: a saved location's id, or "new", and what's typed for a new one. */
export type PlaceDraft = { where: string; draft: LocationDraft | null };
export const NO_PLACE: PlaceDraft = { where: "", draft: null };
/** The place chosen, as accepting sends it, with its name: one of the group's locations, or a new one typed in full. Null until then. */
export function placeChoice(group: GroupState, p: PlaceDraft) {
  const saved = group.venues.find((v) => v.id === p.where), d = p.draft;
  if (saved) return { fields: { venueId: saved.id }, name: saved.name };
  if (p.where !== "new" || !complete(d)) return null;
  return { fields: { venue: { name: d.name.trim(), address: d.address.trim(), area: d.area, lat: d.lat, lng: d.lng } }, name: d.name.trim() };
}
/**
 * Choosing where you'd cook a dinner you take over in someone's place: where it is now, another of the group's
 * locations, or a new one for this dinner only. Nothing is chosen for you.
 */
export function PlacePicker({ group, meal, userId, value, onChange, disabled }: {
  group: GroupState; meal: Dinner; userId: string; value: PlaceDraft; onChange: (p: PlaceDraft) => void; disabled?: boolean;
}) {
  const id = useId();
  const home = getCookLocation(group, userId);
  const adding = value.where === "new";
  return (
    <>
      <div className="field" style={{ gridColumn: "1 / -1" }}>
        <label className="kicker" htmlFor={`${id}-where`}>where you’ll cook it</label>
        <select id={`${id}-where`} className="input" value={value.where} disabled={disabled} aria-describedby={`${id}-where-hint`}
          onChange={(e) => onChange({ ...value, where: e.target.value })}>
          <option value="" disabled>Choose a place…</option>
          {group.venues.map((v) => (
            <option key={v.id} value={v.id}>{[v.name, v.address || `around ${v.area}`, v.id === meal.venueId ? "where it is now" : "", v.id === home?.id ? "your cook location" : ""].filter(Boolean).join(" · ")}</option>
          ))}
          {group.venues.length < 30 && <option value="new">A new location for this dinner…</option>}
        </select>
        <span id={`${id}-where-hint`} className="tiny">{adding
          ? `Just for this dinner: it’s added to the group’s locations, and ${home ? `your cook location stays ${home.name}` : "it doesn’t become your cook location"}.`
          : "Keep it where it is now, pick another of the group’s locations, or add a new one. It’s for this dinner only: your cook location stays as it is."}</span>
      </div>
      {adding && (
        <div className="well" style={{ gridColumn: "1 / -1" }}>
          <LocationFields value={value.draft} onChange={(v) => onChange({ ...value, draft: v })} disabled={disabled} />
          {!complete(value.draft) && <span className="tiny">Add its name and full address, then search for the neighbourhood and pick a match, to see what accepting does.</span>}
        </div>
      )}
    </>
  );
}

/**
 * What taking over `mealId`, `byUserId`'s cooking night, does, as the server would save it (`next`): where, who for,
 * what stays, what goes, and that it stays their cooking. `then`: what it leads to, said last.
 */
export function TakeOverPreview({ group, next, mealId, byUserId, userId, then }: {
  group: GroupState; next: GroupState; mealId: string; byUserId: string; userId: string; then: string;
}) {
  const before = group.dinners.find((d) => d.id === mealId);
  const after = next.dinners.find((d) => d.id === mealId);
  if (!before || !after) return null;
  const by = householdOf(group, byUserId);
  const venue = next.venues.find((v) => v.id === after.venueId);
  const place = venue ? [venue.name, venue.address].filter(Boolean).join(", ") : "the place you chose";
  const fresh = !!venue && !group.venues.some((v) => v.id === venue.id);
  const home = getCookLocation(group, userId);
  const isHome = !!venue && venue.id === home?.id;
  const t = tally(next, after);
  const count = (list: [string, string[]][]) => list.reduce((n, [, ids]) => n + ids.length, 0);
  const guests = [...t.table, ...t.pickup].map(([uid]) => householdOf(group, uid));
  const where = [count(t.table) ? `${count(t.table)} at the table` : "", count(t.pickup) ? `${count(t.pickup)} to go` : ""].filter(Boolean).join(", ");
  const mine = before.rsvps[userId];
  const week = monday(after.date);
  const paidMe = ledger(next, week).some((l) => l.to === userId && !l.kind && !ledger(group, week).some((x) => x.key === l.key && x.cents === l.cents));
  const keptPay = weekPays(group).some((p) => p.week === week && p.toUserId === byUserId);
  const times = [after.allowTable ? `eat together at ${fmtTime(after.time)} with ${plural(after.seats, "seat")}` : "", after.allowPickup ? `pickup from ${fmtTime(after.pickupTime)}` : ""].filter(Boolean);
  const lines = [
    fresh
      ? `It moves to ${place}, a new location for this dinner only. Everyone booked sees the new address; outside the group, the map only shows the rough area.`
      : before.venueId === after.venueId
        ? `At ${place}, where it is now${isHome ? ", your cook location" : ""}. Everyone booked keeps the same address.`
        : `It moves to ${place}${isHome ? ", your cook location" : ""}, for this dinner only, and everyone booked sees the new address.`,
    ...(home && !isHome ? [`Your cook location stays ${home.name}.`] : fresh && !home ? ["It doesn’t become your cook location."] : []),
    guests.length ? `Everyone booked stays booked: ${joinAnd(guests)} (${where}).` : "Nobody else is booked yet.",
    ...(mine && mine.mode !== "skip" ? ["Your own plate there goes: your household eats as the cook’s."] : []),
    `Same times: ${joinAnd(times)}.`,
    before.menu ? `${cap(by)}’s menu (${before.menu}) doesn’t carry over: add yours once you accept.` : "Add your menu once you accept.",
    ...(paidMe ? ["Paid-spot shares for that dinner go to you, as its cook."] : []),
    ...(keptPay ? [`An earlier payment to ${by} for the week still goes to ${by}, as agreed.`] : []),
    `It isn’t your own cooking ${weekPhrase(week)}: ${by} stays covered that week as its cook. ${then}`,
  ];
  return (
    <ul className="facts" style={{ gridColumn: "1 / -1" }}>
      {lines.map((l) => <li key={l}><Icon name="check" size={14} stroke={2.6} /><span>{l}</span></li>)}
    </ul>
  );
}

/**
 * A request as its two people see it, and an accepted one as everyone does. Whoever asked sees it waiting, declined or
 * accepted, and can cancel while it waits. Whoever owes the night chooses where they'd cook it (one of the group's
 * locations, or a new one for this dinner), sees what accepting does there and answers.
 */
export function CallInCard({ group, call, userId, act }: { group: GroupState; call: CallIn; userId: string; act: Act }) {
  const notify = useToast();
  const [busy, setBusy] = useState("");
  const [err, setErr] = useState("");
  // Where they'd cook it: nothing until they choose, and the preview and Accept use the same place.
  const [place, setPlace] = useState<PlaceDraft>(NO_PLACE);
  const today = londonToday();
  const me = memberOf(group, userId);
  const meal = group.dinners.find((d) => d.id === call.mealId);
  const turn = owedTurns(group).find((t) => t.id === call.turnId);
  const isBy = call.byUserId === userId, isTo = call.toUserId === userId;
  if (!meal || !turn || (!isBy && !isTo && call.status !== "accepted")) return null;
  const by = nameIn(group, call.byUserId, userId), to = nameIn(group, call.toUserId, userId);
  const day = dayLabel(call.date);
  const answering = call.status === "pending" && isTo;
  const chosen = placeChoice(group, place);
  const choice = chosen?.fields ?? null;
  const placeName = chosen?.name ?? "";
  const tried = answering && me && choice ? tryChange(group, me, "call.accept", { callId: call.id, ...choice }) : null;

  async function send(key: string, action: Action, done: string, fields: Record<string, unknown> = {}) {
    if (busy) return;
    setBusy(key);
    setErr("");
    try {
      await act(action, { groupId: group.id, callId: call.id, ...fields });
      notify(done);
    } catch (e) {
      setErr(failure(e, "That didn’t save. Please try again."));
    } finally {
      setBusy("");
    }
  }
  const error = err ? <p className="err" role="alert" style={{ gridColumn: "1 / -1" }}>{err}</p> : null;

  if (call.status === "declined") {
    return <p className="tiny" style={{ gridColumn: "1 / -1", width: "100%" }}>{isBy
      ? `${cap(to)} declined covering your ${day} cooking night. You still cook it, and they still owe you the night.`
      : `You declined covering ${whose(by)} ${day} cooking night. You still owe them the night.`}</p>;
  }
  if (call.status === "pending") {
    return isBy ? (
      <div className="banner wait" role="group" aria-label={`Request to cover ${day}`} style={{ gridColumn: "1 / -1", width: "100%" }}>
        <Icon name="clock" size={20} />
        <span><b>{`You asked ${to} to cover your ${day} cooking night.`}</b>{" Waiting for them to accept or decline. Until then nothing changes: you still cook it."}</span>
        {error}
        <div className="acts">
          <button type="button" className="btn soft mini" disabled={!!busy} onClick={() => void send("cancel", "call.cancel", `Request cancelled. You still cook ${day}, and ${to} still ${owesWord(to)} you the night.`)}>
            {busy ? "Cancelling…" : "Cancel request"}
          </button>
        </div>
      </div>
    ) : (
      <div className="banner wait" role="group" aria-label={`${cap(by)} asked you to cover a cooking night`} style={{ gridColumn: "1 / -1", width: "100%" }}>
        <Icon name="swap" size={20} />
        <span><b>{`${cap(by)} asked you to cover their ${day} cooking night.`}</b>{` It’s for the night you owe them ${owedWhy(group, turn, false)}: you’d take over cooking that dinner, at a place you choose. Nothing changes unless you accept.`}</span>
        <PlacePicker group={group} meal={meal} userId={userId} value={place} disabled={!!busy} onChange={(p) => { setPlace(p); setErr(""); }} />
        {tried?.next && <TakeOverPreview group={group} next={tried.next} mealId={call.mealId} byUserId={call.byUserId} userId={userId}
          then="Once it’s happened, it makes up the night you owe." />}
        {tried?.problem && <p className="err" role="alert" style={{ gridColumn: "1 / -1" }}>{tried.problem}</p>}
        {error}
        <div className="acts">
          <button type="button" className="btn primary mini" disabled={!!busy || !choice || !tried?.next}
            onClick={() => { if (choice) void send("accept", "call.accept", `You’re covering ${whose(by)} ${day} cooking night, at ${placeName}. Add your menu from the dinner.`, choice); }}>
            {busy === "accept" ? "Accepting…" : "Accept and cook"}
          </button>
          <button type="button" className="btn soft mini" disabled={!!busy}
            onClick={() => void send("decline", "call.decline", `Declined. ${cap(by)} still cooks ${day}, and you still owe them the night.`)}>
            {busy === "decline" ? "Declining…" : "Decline"}
          </button>
        </div>
      </div>
    );
  }
  // Accepted: coming, happened and waiting to be marked, or made up.
  const happened = call.date < today;
  const text = turn.status === "fulfilled"
    ? `${cap(to)} covered ${whose(by)} ${day} cooking night, for the night ${to === "you" ? "you" : "they"} owed.`
    : !happened
      ? isTo ? `You’re covering ${whose(by)} ${day} cooking night, for the night you owe. It stays yours to cook. Once it’s happened, mark it made up in Money.`
        : isBy ? `${cap(to)} ${many(to) ? "are" : "is"} covering your ${day} cooking night, for the night they owe you. You stay covered that week. Once it’s happened, either of you marks it made up.`
        : `${cap(to)} ${many(to) ? "are" : "is"} covering ${whose(by)} cooking night here, for a night they owe.`
      : isTo ? `You covered ${whose(by)} ${day} cooking night. Mark the night made up.`
        : isBy ? `${cap(to)} covered your ${day} cooking night. Either of you can mark it made up.`
        : `${cap(to)} covered ${whose(by)} cooking night here, for a night they owed.`;
  return (
    <div className="banner info" role="note" style={{ gridColumn: "1 / -1", width: "100%" }}>
      <Icon name="swap" size={20} />
      <span>{text}</span>
    </div>
  );
}

/**
 * Asking for a night you're owed back. From an owed night, pick which of your coming cooking nights; from a dinner,
 * whose night. What it means is shown first, run through the server's own rules on a copy, and nothing changes until
 * they accept.
 */
export function CallInAsk({ group, userId, act, turn, meal, onClose }: {
  group: GroupState; userId: string; act: Act; turn?: OwedTurn; meal?: Dinner; onClose: () => void;
}) {
  const notify = useToast();
  const id = useId();
  const [turnId, setTurnId] = useState("");
  const [mealId, setMealId] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const today = londonToday();
  const me = memberOf(group, userId);
  const turns = turn ? [turn] : meal ? callableTurns(group, userId, today).filter((t) => !callProblem(group, t, meal, today)) : [];
  const t = turns.find((x) => x.id === turnId) ?? turns[0];
  const meals = meal ? [meal] : t ? callChoices(group, t, today) : [];
  const d = meals.find((x) => x.id === mealId) ?? meals[0];

  if (!t || !d || !me) {
    // Nothing to ask them to cover yet: say why.
    const coming = group.dinners.filter((x) => x.cookId === userId && x.date >= today).sort(byDate);
    const debtor = t ? householdOf(group, t.userId) : "them";
    return (
      <div className="col" style={{ gap: 8, gridColumn: "1 / -1", width: "100%" }}>
        <p className="tiny">{!coming.length
          ? `You’re not cooking any coming dinners. Claim a night first, then ask ${debtor} to cover it.`
          : t && coming[0] ? `${dayLabel(coming[0].date)}: ${callProblem(group, t, coming[0], today)}` : "None of your coming cooking nights can be covered now."}</p>
        <button type="button" className="btn soft mini" style={{ justifySelf: "start" }} onClick={onClose}>Not now</button>
      </div>
    );
  }
  const debtor = householdOf(group, t.userId);
  const tried = tryChange(group, me, "call.ask", { turnId: t.id, mealId: d.id });
  const booked = tally(group, d).portions - tally(group, d).cookDiners;

  async function send() {
    if (busy || !tried.next || !t || !d) return;
    setBusy(true);
    setErr("");
    try {
      await act("call.ask", { groupId: group.id, turnId: t.id, mealId: d.id });
      notify(`Asked ${debtor} to cover your ${dayLabel(d.date)} cooking night. Nothing changes until they accept.`);
      onClose();
    } catch (e) {
      setErr(failure(e, "That didn’t send. Please try again."));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="banner wait" role="group" aria-label="Ask them to cover a cooking night" style={{ gridColumn: "1 / -1", width: "100%" }}>
      <Icon name="swap" size={20} />
      <span><b>Ask for the night back.</b>{` ${cap(debtor)} ${owesWord(debtor)} you a night ${owedWhy(group, t, true)}. Ask them to cover one of your coming cooking nights; they can accept or decline.`}</span>
      {turns.length > 1 && (
        <div className="field" style={{ gridColumn: "1 / -1" }}>
          <label className="kicker" htmlFor={`${id}-turn`}>whose night</label>
          <select id={`${id}-turn`} className="input" value={t.id} disabled={busy} onChange={(e) => { setTurnId(e.target.value); setErr(""); }}>
            {turns.map((x) => <option key={x.id} value={x.id}>{`${householdOf(group, x.userId)} · ${owedWhy(group, x, true)}`}</option>)}
          </select>
        </div>
      )}
      {meals.length > 1 && (
        <div className="field" style={{ gridColumn: "1 / -1" }}>
          <label className="kicker" htmlFor={`${id}-meal`}>which of your cooking nights</label>
          <select id={`${id}-meal`} className="input" value={d.id} disabled={busy} onChange={(e) => { setMealId(e.target.value); setErr(""); }}>
            {meals.map((x) => <option key={x.id} value={x.id}>{`${dayLabel(x.date)} · ${x.menu || "no menu yet"}`}</option>)}
          </select>
        </div>
      )}
      <ul className="facts" style={{ gridColumn: "1 / -1" }}>
        <li><Icon name="check" size={14} stroke={2.6} /><span>{`Nothing changes until ${debtor} ${many(debtor) ? "accept" : "accepts"}: you still cook ${dayLabel(d.date)}, and you can cancel.`}</span></li>
        <li><Icon name="check" size={14} stroke={2.6} /><span>{`If they do, they take over cooking it${booked ? ` for the ${plural(booked, "plate")} already booked and anyone who books after` : ""}, at a place they choose as they accept. Times and seats stay; ${d.menu ? `your menu (${d.menu}) makes way for theirs` : "they add their own menu"}.`}</span></li>
        <li><Icon name="check" size={14} stroke={2.6} /><span>{`You stay covered ${weekPhrase(monday(d.date))}, as if you’d cooked. You’re not booked there yourself: book a plate if you’re eating.`}</span></li>
        <li><Icon name="check" size={14} stroke={2.6} /><span>Once it’s happened, either of you marks the night made up.</span></li>
      </ul>
      {tried.problem && <p className="err" role="alert" style={{ gridColumn: "1 / -1" }}>{tried.problem}</p>}
      {err && <p className="err" role="alert" style={{ gridColumn: "1 / -1" }}>{err}</p>}
      <div className="acts">
        <button type="button" className="btn primary mini" disabled={busy || !tried.next} onClick={() => void send()}>
          {busy ? "Sending…" : `Ask ${debtor} to cover ${dayLabel(d.date)}`}
        </button>
        <button type="button" className="btn soft mini" disabled={busy} onClick={onClose}>Not now</button>
      </div>
    </div>
  );
}

/**
 * Asking for a night back on one dinner. Its cook sees any request on it, or asks someone who owes them a night to
 * cover it; whoever owes it answers here; once accepted, everyone sees whose night it covers.
 */
export function MealCallIn({ group, meal, userId, act }: { group: GroupState; meal: Dinner; userId: string; act: Act }) {
  const [asking, setAsking] = useState(false);
  const today = londonToday();
  const call = callIns(group).filter((c) => c.mealId === meal.id).sort((a, b) => b.at - a.at)[0];
  // A declined one says its cook still cooks it, so it goes once the night is given up for a replacement cook.
  const shown = call && (call.status !== "declined" || (call.date >= today && !needsCook(meal))) ? call : undefined;
  const callable = meal.cookId === userId && meal.date >= today
    ? callableTurns(group, userId, today).filter((t) => !callProblem(group, t, meal, today)) : [];
  const debtors = [...new Set(callable.map((t) => householdOf(group, t.userId)))];
  return (
    <>
      {shown && <CallInCard group={group} call={shown} userId={userId} act={act} />}
      {asking && callable.length > 0 ? (
        <CallInAsk group={group} userId={userId} act={act} meal={meal} onClose={() => setAsking(false)} />
      ) : callable.length > 0 && (
        <div className="wrap" style={{ alignItems: "center" }}>
          <button type="button" className="btn soft mini" onClick={() => setAsking(true)}>Ask them to cover it</button>
          <span className="tiny">{`${cap(joinAnd(debtors))} ${debtors.length === 1 ? owesWord(debtors[0] ?? "") : "owe"} you a night: ask ${debtors.length === 1 ? "them" : "one of them"} to cover this cooking night.`}</span>
        </div>
      )}
    </>
  );
}

/** On the Week tab: a request to cover a cooking night, for a night you owe, waiting for your answer. */
export function CallNotice({ group, userId, onMeal }: { group: GroupState; userId: string; onMeal: (meal: Dinner) => void }) {
  const asks = callIns(group).filter((c) => c.status === "pending" && c.toUserId === userId).sort(byDate);
  const first = asks[0];
  const meal = first ? group.dinners.find((d) => d.id === first.mealId) : undefined;
  if (!first || !meal) return null;
  return (
    <button type="button" className="card notice" onClick={() => onMeal(meal)}>
      <Simmer size={40} />
      <span className="col">
        <b>{`${cap(householdOf(group, first.byUserId))} asked you to cover a cooking night.`}</b>
        <span className="tiny">{`${dayLabel(first.date)}, for the night you owe. See what it means, then accept or decline.${asks.length > 1 ? ` ${asks.length - 1} more waiting in Money.` : ""}`}</span>
      </span>
      <Icon name="chevronR" size={18} stroke={2.4} />
    </button>
  );
}
