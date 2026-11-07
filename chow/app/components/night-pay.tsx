"use client";

import { useId, useState } from "react";
import type { Action, Dinner, GroupState, NightPay } from "../lib/types";
import type { Act } from "../lib/use-chow";
import { monday, nightPays } from "../lib/calculations";
import { needsCover } from "../lib/joining";
import { NO_PLACE, PlacePicker, TakeOverPreview, placeChoice, type PlaceDraft } from "./call-in";
import { Icon } from "./icons";
import { Simmer, money, useToast } from "./ui";
import { tryChange } from "./usual-week";
import { cap, dayLabel, dayName, failure, householdOf, londonToday, memberOf, owesWord, plural, tally, weekPhrase } from "./kit";

// Someone cooking one of your own cooking nights in your place, for the group's price or for a night you'll owe them:
// offered to anyone in the group, or asked of someone you choose, as you give the night up (see GiveUpNight). Whoever
// takes it cooks that dinner at a place they choose, and it stays your cooking for its week. These screens explain it
// and preview every step; the server decides.

const byDate = (a: { date: string }, b: { date: string }) => a.date.localeCompare(b.date);
/** "you", or a household's names. */
const nameIn = (group: GroupState, uid: string, userId: string) => (uid === userId ? "you" : householdOf(group, uid));
/** "your", or "Sam’s". */
const whose = (name: string) => (name === "you" ? "your" : `${name}’s`);
/** Whether a name takes the plural verb: "you", or a couple. */
const many = (name: string) => name === "you" || name.includes(" and ");

/** The newest offer to cook dinner `mealId` that `userId` can see, whatever its answer: an ask only its two people see until it's taken. */
export const payFor = (group: GroupState, mealId: string, userId: string): NightPay | undefined =>
  nightPays(group).filter((p) => p.mealId === mealId && (p.status === "accepted" || p.toUserId === null || p.byUserId === userId || p.toUserId === userId))
    .sort((a, b) => b.at - a.at)[0];
/** Offers `userId` could take: asked of them first, then offered to anyone, on dinners still to come, soonest first. */
export function offersFor(group: GroupState, userId: string, today = londonToday()): NightPay[] {
  return nightPays(group).filter((p) => p.status === "pending" && p.byUserId !== userId && (p.toUserId === null || p.toUserId === userId) && p.date >= today)
    .sort((a, b) => Number(b.toUserId === userId) - Number(a.toUserId === userId) || byDate(a, b));
}

/**
 * Offering one of your own cooking nights for someone to cook in your place: for the group's price, or, `owe`, for a
 * night you'll owe whoever takes it, to anyone in the group or to someone you choose to ask. Nothing is chosen for you.
 * What it means is shown first, run through the server's own rules on a copy, and nothing changes until someone accepts.
 * `onSent`: once it's offered, else `onClose`, which also keeps the night as it is.
 */
export function NightPayAsk({ group, userId, act, meal, owe = false, onClose, onSent }: {
  group: GroupState; userId: string; act: Act; meal: Dinner; owe?: boolean; onClose: () => void; onSent?: () => void;
}) {
  const notify = useToast();
  const id = useId();
  // Who can take it: nothing until chosen, then "anyone", or the member asked.
  const [who, setWho] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const me = memberOf(group, userId);
  if (!me) return null;
  const price = money(group.weeklyPrice, group.currency);
  const day = dayLabel(meal.date);
  const phrase = weekPhrase(monday(meal.date));
  const to = who === "anyone" ? null : who;
  const name = to ? householdOf(group, to) : "";
  const fields = who ? { mealId: meal.id, toUserId: to, ...(owe ? { owe: true } : { cents: group.weeklyPrice }) } : null;
  const tried = fields ? tryChange(group, me, "night.ask", fields) : null;
  const t = tally(group, meal);
  const booked = t.portions - t.cookDiners;
  const others = group.members.filter((m) => m.userId !== userId);

  async function send() {
    if (busy || !fields || !tried?.next) return;
    setBusy(true);
    setErr("");
    try {
      await act("night.ask", { groupId: group.id, ...fields });
      notify(owe
        ? `Asked ${to ? name : "anyone"} to cook ${day}, for a night you’ll owe them. Nothing changes until ${to ? "they accept" : "someone accepts"}.`
        : to ? `Asked ${name} to cook ${day} for ${price}. Nothing changes until they accept.` : `Offered ${price} to anyone who’ll cook ${day}. Nothing changes until someone accepts.`);
      (onSent ?? onClose)();
    } catch (e) {
      setErr(failure(e, "That didn’t send. Please try again."));
    } finally {
      setBusy(false);
    }
  }

  const facts = [
    `Nothing changes until ${to ? `${name} ${many(name) ? "accept" : "accepts"}` : "someone accepts"}: you still cook ${dayName(meal.date)}, and you can cancel.`,
    `Whoever takes it cooks it${booked ? ` for the ${plural(booked, "plate")} already booked and anyone who books after` : ""}, at a place they choose as they accept. Times and seats stay; ${meal.menu ? `your menu (${meal.menu}) makes way for theirs` : "they add their own menu"}.`,
    `It’s still your cooking night ${phrase}${needsCover(me) ? ", so you stay covered as if you’d cooked" : ""}. You’re not booked there yourself: book a plate if you’re eating.`,
    owe
      ? "You owe them a night, with no money. Once it’s happened, they can ask you to cover one of their cooking nights: you take over cooking that dinner, at a place you choose. You can accept or decline."
      : `You owe them ${price}. Pay them yourself, however your group likes, and mark it in Money.`,
  ];
  return (
    <div className="col" style={{ gap: 10, gridColumn: "1 / -1" }}>
      <div className="field">
        <label className="kicker" htmlFor={`${id}-who`}>who can take it</label>
        <select id={`${id}-who`} className="input" value={who} disabled={busy} aria-describedby={`${id}-who-hint`}
          onChange={(e) => { setWho(e.target.value); setErr(""); }}>
          <option value="" disabled>Choose…</option>
          <option value="anyone">Anyone in the group</option>
          {others.map((m) => <option key={m.userId} value={m.userId}>{`Ask ${householdOf(group, m.userId)}`}</option>)}
        </select>
        <span id={`${id}-who-hint`} className="tiny">{!who ? "Offer it to everyone, or ask someone you choose."
          : to ? `Only ${name} can accept or decline.` : "Anyone else in the group can accept. Whoever accepts first cooks it."}</span>
      </div>
      <ul className="facts">
        {facts.map((f) => <li key={f}><Icon name="check" size={14} stroke={2.6} /><span>{f}</span></li>)}
      </ul>
      {tried?.problem && <p className="err" role="alert">{tried.problem}</p>}
      {err && <p className="err" role="alert">{err}</p>}
      <div className="wrap">
        <button type="button" className="btn primary mini" disabled={busy || !tried?.next} onClick={() => void send()}>
          {busy ? "Sending…" : !who ? "Choose who can take it"
            : owe ? (to ? `Ask ${name}, owing a night` : "Ask anyone, owing a night")
            : to ? `Ask ${name} for ${price}` : `Offer ${price} to anyone`}
        </button>
        <button type="button" className="btn soft mini" disabled={busy} onClick={onClose}>Keep it</button>
      </div>
    </div>
  );
}

/**
 * An offer to cook a night as each person who can see it finds it. Its cook sees it waiting, declined or taken, and can
 * cancel while it waits. Whoever can take it, the member asked or, for an offer to anyone, any other member, chooses
 * where they'd cook it (one of the group's locations, or a new one for this dinner), sees what taking it does there and
 * answers: only an ask can be declined. Once taken, everyone sees who cooks in whose place. An offer for a night owed
 * says so wherever it shows, and has no money in it.
 */
export function NightPayCard({ group, pay, userId, act }: { group: GroupState; pay: NightPay; userId: string; act: Act }) {
  const notify = useToast();
  const [busy, setBusy] = useState("");
  const [err, setErr] = useState("");
  // Where they'd cook it: nothing until they choose, and the preview and Accept use the same place.
  const [place, setPlace] = useState<PlaceDraft>(NO_PLACE);
  const today = londonToday();
  const me = memberOf(group, userId);
  const meal = group.dinners.find((d) => d.id === pay.mealId);
  const isBy = pay.byUserId === userId, isTo = pay.toUserId === userId;
  const answering = pay.status === "pending" && !isBy && (pay.toUserId === null || isTo);
  if (!meal || (!isBy && !isTo && !answering && pay.status !== "accepted")) return null;
  const by = nameIn(group, pay.byUserId, userId), to = pay.toUserId ? nameIn(group, pay.toUserId, userId) : "";
  const day = dayLabel(pay.date);
  const price = money(pay.cents, group.currency);
  const owe = !!pay.owe;
  const chosen = placeChoice(group, place);
  const tried = answering && me && chosen ? tryChange(group, me, "night.accept", { payId: pay.id, ...chosen.fields }) : null;

  async function send(key: string, action: Action, done: string, fields: Record<string, unknown> = {}) {
    if (busy) return;
    setBusy(key);
    setErr("");
    try {
      await act(action, { groupId: group.id, payId: pay.id, ...fields });
      notify(done);
    } catch (e) {
      setErr(failure(e, "That didn’t save. Please try again."));
    } finally {
      setBusy("");
    }
  }
  const error = err ? <p className="err" role="alert" style={{ gridColumn: "1 / -1" }}>{err}</p> : null;

  if (pay.status === "declined") {
    return <p className="tiny" style={{ gridColumn: "1 / -1", width: "100%" }}>{isBy
      ? `${cap(to)} declined cooking your ${day} night. You still cook it: from Can’t make it?, ask someone else, offer it to anyone, or release the night.`
      : `You declined cooking ${whose(by)} ${day} night. ${cap(by)} still ${many(by) ? "cook" : "cooks"} it.`}</p>;
  }
  if (pay.status === "pending" && isBy) {
    return (
      <div className="banner wait" role="group" aria-label={`Your offer for someone to cook ${day}`} style={{ gridColumn: "1 / -1", width: "100%" }}>
        <Icon name="clock" size={20} />
        <span>
          <b>{owe ? `You asked ${to || "anyone"} to cook your ${day} night, for a night you’d owe them.`
            : to ? `You asked ${to} to cook your ${day} night, for ${price}.` : `You offered ${price} to anyone who’ll cook your ${day} night.`}</b>
          {` Waiting for ${to ? "them to accept or decline" : "someone to accept"}. Until then nothing changes: you still cook it.`}
        </span>
        {error}
        <div className="acts">
          <button type="button" className="btn soft mini" disabled={!!busy} onClick={() => void send("cancel", "night.cancel", `Offer cancelled. You still cook ${day}.`)}>
            {busy ? "Cancelling…" : "Cancel offer"}
          </button>
        </div>
      </div>
    );
  }
  if (pay.status === "pending") {
    return (
      <div className="banner wait" role="group" aria-label={isTo ? `${cap(by)} asked you to cook their night` : `${cap(by)} would like someone to cook their night`} style={{ gridColumn: "1 / -1", width: "100%" }}>
        <Icon name={owe ? "clock" : "coin"} size={20} />
        <span>
          <b>{isTo ? `${cap(by)} asked you to cook their ${day} night, ${owe ? "for a night they’d owe you" : `for ${price}`}.`
            : owe ? `${cap(by)} would owe a night to whoever cooks their ${day} night.` : `${cap(by)} would pay ${price} for someone to cook their ${day} night.`}</b>
          {` You’d take over cooking that dinner in their place, at a place you choose, and ${owe
            ? "they’d owe you a night: once it’s happened, you can ask them to cover one of your cooking nights"
            : `they’d pay you ${price}`}. It stays their cooking night, never yours. Nothing changes unless you accept.`}
        </span>
        <PlacePicker group={group} meal={meal} userId={userId} value={place} disabled={!!busy} onChange={(p) => { setPlace(p); setErr(""); }} />
        {tried?.next && <TakeOverPreview group={group} next={tried.next} mealId={pay.mealId} byUserId={pay.byUserId} userId={userId}
          then={owe ? `${cap(by)} ${owesWord(by)} you a night for it: once it’s happened, you can ask them to cover one of your cooking nights.`
            : `${cap(by)} ${owesWord(by)} you ${price} for it: they pay you, and either of you marks it in Money.`} />}
        {tried?.problem && <p className="err" role="alert" style={{ gridColumn: "1 / -1" }}>{tried.problem}</p>}
        {error}
        <div className="acts">
          <button type="button" className="btn primary mini" disabled={!!busy || !chosen || !tried?.next}
            onClick={() => { if (chosen) void send("accept", "night.accept", `You’re cooking ${whose(by)} ${day} night, at ${chosen.name}, ${owe ? "for a night they owe you" : `for ${price}`}. Add your menu from the dinner.`, chosen.fields); }}>
            {busy === "accept" ? "Accepting…" : owe ? "Accept and cook it" : `Accept and cook for ${price}`}
          </button>
          {isTo && (
            <button type="button" className="btn soft mini" disabled={!!busy}
              onClick={() => void send("decline", "night.decline", `Declined. ${cap(by)} still ${many(by) ? "cook" : "cooks"} ${day}.`)}>
              {busy === "decline" ? "Declining…" : "Decline"}
            </button>
          )}
        </div>
      </div>
    );
  }
  // Taken: coming, or happened.
  const happened = pay.date < today;
  const text = isTo
    ? happened
      ? owe
        ? `You cooked ${whose(by)} ${day} night in their place. ${cap(by)} ${owesWord(by)} you a night: ask them to cover one of your cooking nights from Money.`
        : `You cooked ${whose(by)} ${day} night in their place. ${cap(by)} ${owesWord(by)} you ${price}: mark it in Money once they’ve paid.`
      : `You’re cooking ${whose(by)} ${day} night in their place, ${owe ? "for a night they owe you" : `for ${price}`}. It stays yours to cook, and it counts as their cooking that week, not yours.`
    : isBy
      ? happened
        ? owe
          ? `${cap(to)} cooked your ${day} night in your place. You owe them a night: they can ask you to cover one of their cooking nights.`
          : `${cap(to)} cooked your ${day} night in your place. You owe them ${price}: pay them and mark it in Money.`
        : `${cap(to)} ${many(to) ? "are" : "is"} cooking your ${day} night in your place, ${owe ? "for a night you owe them" : `for ${price}`}. It still counts as your cooking ${weekPhrase(monday(pay.date))}.${owe ? "" : " Pay them and mark it in Money."}`
      : `${cap(to)} ${happened ? "cooked" : many(to) ? "are cooking" : "is cooking"} ${whose(by)} night here, in their place.`;
  return (
    <div className="banner info" role="note" style={{ gridColumn: "1 / -1", width: "100%" }}>
      <Icon name="swap" size={20} />
      <span>{text}</span>
    </div>
  );
}

/**
 * Someone cooking one dinner in its cook's place. Its cook sees any offer on it, made as they give the night up (see
 * GiveUpNight); whoever can take it answers here; once taken, everyone sees whose night it is.
 */
export function MealNightPay({ group, meal, userId, act }: { group: GroupState; meal: Dinner; userId: string; act: Act }) {
  const today = londonToday();
  const pay = payFor(group, meal.id, userId);
  // A declined ask says its cook still cooks it, so it goes once they don't, or its night has passed.
  const shown = pay && (pay.status !== "declined" || (pay.date >= today && meal.cookId === pay.byUserId)) ? pay : undefined;
  return shown ? <NightPayCard group={group} pay={shown} userId={userId} act={act} /> : null;
}

/** On a night's card or up next: someone would like this dinner cooked in their place, for pay or a night owed, and you could take it. */
export function NightOffer({ group, meal, userId, onMeal }: { group: GroupState; meal: Dinner; userId: string; onMeal: (meal: Dinner) => void }) {
  const p = offersFor(group, userId).find((x) => x.mealId === meal.id);
  if (!p) return null;
  const by = householdOf(group, p.byUserId), price = money(p.cents, group.currency);
  const asked = p.toUserId === userId;
  return (
    <div className="swapbox">
      <span className="sub"><b>{cap(by)}</b>{p.owe
        ? (asked ? " asked you to cook this night, for a night they’d owe you." : " would owe a night to whoever cooks this night.")
        : (asked ? ` asked you to cook this night, for ${price}.` : ` would pay ${price} for someone to cook this night.`)}</span>
      <button type="button" className="btn primary mini" onClick={() => onMeal(meal)}>{asked ? "See and answer" : p.owe ? "See and take it" : `Cook it for ${price}`}</button>
    </div>
  );
}

/** On the Week tab: someone asked you to cook their night, for pay or a night owed, or offers theirs to anyone. */
export function NightPayNotice({ group, userId, onMeal }: { group: GroupState; userId: string; onMeal: (meal: Dinner) => void }) {
  const offers = offersFor(group, userId);
  const first = offers[0];
  const meal = first ? group.dinners.find((d) => d.id === first.mealId) : undefined;
  if (!first || !meal) return null;
  const by = householdOf(group, first.byUserId), price = money(first.cents, group.currency);
  const asked = first.toUserId === userId;
  return (
    <button type="button" className="card notice" onClick={() => onMeal(meal)}>
      <Simmer size={40} />
      <span className="col">
        <b>{first.owe
          ? (asked ? `${cap(by)} asked you to cook their night, for a night they’d owe you.` : `${cap(by)} would owe a night to whoever cooks their night.`)
          : (asked ? `${cap(by)} asked you to cook their night, for ${price}.` : `${cap(by)} would pay ${price} for someone to cook their night.`)}</b>
        <span className="tiny">{`${dayLabel(first.date)}. It stays their cooking night. See what it means, then ${asked ? "accept or decline" : "take it if you can"}.${offers.length > 1 ? ` ${offers.length - 1} more waiting.` : ""}`}</span>
      </span>
      <Icon name="chevronR" size={18} stroke={2.4} />
    </button>
  );
}
