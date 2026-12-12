"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import type { Dinner, GroupState } from "../lib/types";
import type { Act } from "../lib/use-chow";
import { datePlus } from "../lib/client";
import { calledMeals, ledger, monday, needsCook, owedTurns, paidMeals, paysIn, pickedTurns, settlingMeals, sharedNights, spotWeek, waitingOn, weekCredit } from "../lib/calculations";
import { canAddSpots, needsCover } from "../lib/joining";
import { openNight } from "../lib/open-night";
import { MealCallIn, placeNote } from "./call-in";
import { Icon } from "./icons";
import { MealNightPay, NightOffer, offersFor } from "./night-pay";
import { Avatar, DateTile, Simmer, money } from "./ui";
import { RsvpControl } from "./rsvp";
import { RatingNote, RatingTags } from "./rating";
import { ToDo } from "./todo";
import { AutoNote } from "./usual-week";
import {
  addDinnerToCalendar, allergenList, cap, colorOf, coverRoom, covered, dayLabel, dayName, dayOfMonth, dayShort, dayVars,
  dinnerOn, firstName, fmtTime, householdNames, householdOf, joinAnd, todayIn, mapsUrl, mascotOf, memberOf, nameOf,
  namesFor, nextOpenNight, nightDates, owedFor, plural, relWeek, replacementWords, shortDate, tally, thisMonday,
  waitingWords, weekPhrase, weekday, worldOf, type Tally,
} from "./kit";

type Props = {
  group: GroupState;
  userId: string;
  week: string;
  onWeek: (week: string) => void;
  onMeal: (meal: Dinner, focus?: "take" | "cook") => void;
  onCook: (date: string) => void;
  /** Can't make a night you cook? Swap with someone, or release the night (see CantMakeIt). */
  onCant: (meal: Dinner) => void;
  act: Act;
  onSpots?: (week: string) => void;
  /** Pick a dinner night and owe a night for it: wait for a cook, or book the one already cooking. */
  onAsk?: (date: string) => void;
  onMenu?: (week: string) => void;
  onPeople?: () => void;
  onProfile?: () => void;
  onMoney?: () => void;
  /** Set up your usual week (see PlanSheet). */
  onPlan?: () => void;
  pushOffer?: ReactNode;
};

/* ---------- small shared pieces ---------- */

export function WeekNav({ week, onWeek, children }: { week: string; onWeek: (w: string) => void; children?: ReactNode }) {
  return (
    <section className="week-panel" aria-label="Week">
      <div className="wk-head">
        <button type="button" className="iconbtn sm" aria-label="Previous week" onClick={() => onWeek(datePlus(week, -7))}>
          <Icon name="chevronL" size={18} stroke={2.4} />
        </button>
        <div className="col" aria-live="polite">
          <span className="kicker">{relWeek(week)}</span>
          <span className="wk-title">Week of {shortDate(week)}</span>
        </div>
        <button type="button" className="iconbtn sm" aria-label="Next week" onClick={() => onWeek(datePlus(week, 7))}>
          <Icon name="chevronR" size={18} stroke={2.4} />
        </button>
      </div>
      {children}
    </section>
  );
}

export function AllergenTags({ text }: { text: string }) {
  const list = allergenList(text);
  if (!list.length) return null;
  return (
    <div className="tags">
      <span className="chip static sm allergen">Contains {joinAnd(list.map((a) => a.toLowerCase()))}</span>
    </div>
  );
}

/** When, how many seats, and where: the place once, with its map link. */
export function Facts({ group, meal }: { group: GroupState; meal: Dinner }) {
  const venue = group.venues.find((v) => v.id === meal.venueId);
  const left = meal.seats - tally(group, meal).atTable;
  const map = mapsUrl(group, venue);
  return (
    <ul className="facts">
      {meal.allowTable && (
        <li><Icon name="plate" size={15} stroke={2.3} /><span>Table at {fmtTime(meal.time)} · {left > 0 ? `${plural(left, "seat")} left` : "table full"}</span></li>
      )}
      {meal.allowPickup && (
        <li><Icon name="box" size={15} stroke={2.3} /><span>Pickup from {fmtTime(meal.pickupTime)}</span></li>
      )}
      {venue && (
        <li><Icon name="home" size={15} stroke={2.3} /><span>{map ? <a href={map} target="_blank" rel="noreferrer">{venue.name}<span className="sr"> in Google Maps</span></a> : venue.name}{venue.area ? ` · around ${venue.area}` : ""}</span></li>
      )}
    </ul>
  );
}
/** One line of the essentials, for a folded card: "Table 7 pm · Pickup 6:30 pm · Ada's". */
function briefLine(group: GroupState, meal: Dinner): string {
  const venue = group.venues.find((v) => v.id === meal.venueId);
  return [meal.allowTable ? `Table ${fmtTime(meal.time)}` : "", meal.allowPickup ? `Pickup ${fmtTime(meal.pickupTime)}` : "", venue?.name ?? ""].filter(Boolean).join(" · ");
}

/** "you", "you two", or the cook's first name(s). */
function cookWho(group: GroupState, meal: Dinner, userId: string): string {
  if (meal.cookId === userId) return memberOf(group, userId)?.diners.length === 2 ? "you two" : "you";
  return householdNames(memberOf(group, meal.cookId)?.diners ?? [{ name: nameOf(group, meal.cookId) }]);
}
function cookLine(group: GroupState, meal: Dinner, userId: string): string {
  if (meal.cookId === userId) return "You’re cooking";
  const who = cookWho(group, meal, userId);
  return `${who} ${who.includes(" and ") ? "are" : "is"} cooking`;
}
function headline(t: Tally, mine: string, past: boolean): string {
  const others = t.portions - t.cookDiners;
  if (!others) return past ? "Nobody signed up." : "Nobody’s signed up yet.";
  const parts = [mine];
  const table = t.table.reduce((n, [, ids]) => n + ids.length, 0);
  const togo = t.pickup.reduce((n, [, ids]) => n + ids.length, 0);
  if (table) parts.push(`${table} at the table`);
  if (togo) parts.push(`${togo} to go`);
  return `${past ? "You cooked for" : "Cook for"} ${t.portions}: ${joinAnd(parts)}.`;
}
function roleOf(meal: Dinner, userId: string): "cook" | "table" | "pickup" | null {
  if (meal.cookId === userId) return "cook";
  const r = (meal.rsvps || {})[userId];
  return r && r.mode !== "skip" ? r.mode : null;
}
function CalendarButton({ group, meal, userId }: { group: GroupState; meal: Dinner; userId: string }) {
  const role = roleOf(meal, userId);
  if (!role || meal.date < todayIn(group)) return null;
  return (
    <button type="button" className="btn ghost mini cal" onClick={() => addDinnerToCalendar(group, meal, role)}>
      <Icon name="calAdd" size={15} stroke={2.2} /> Add to calendar
    </button>
  );
}
/** Where you stand on a dinner, as a chip on its folded card. */
function MyStatus({ group, meal, userId }: { group: GroupState; meal: Dinner; userId: string }) {
  const past = meal.date < todayIn(group);
  if (needsCook(meal)) return <span className="chip static sm love">Cook needed</span>;
  if (meal.cookId === userId) return <span className="chip static sm like">{past ? "You cooked" : "You’re cooking"}</span>;
  const r = (meal.rsvps || {})[userId];
  const both = (memberOf(group, userId)?.diners.length ?? 1) === 2 && r && r.mode !== "skip" ? (r.dinerIds.length === 2 ? ", both of you" : ", one of you") : "";
  if (!r) return <span className={past ? "chip static sm" : "chip static sm love"}>{past ? "No answer" : "No answer yet"}</span>;
  if (r.mode === "skip") return <span className="chip static sm">{past ? "You skipped" : "You’re skipping"}</span>;
  if (r.mode === "table") return <span className="chip static sm like">{(past ? "Ate together" : "At the table") + both}</span>;
  return <span className="chip static sm like">{(past ? "Picked up" : "Picking up") + both}</span>;
}

/* ---------- the cook's corner ---------- */

export function CookPanel({ group, meal, userId, act, onEdit, onCant }: { group: GroupState; meal: Dinner; userId: string; act: Act; onEdit: () => void; onCant: () => void }) {
  const t = tally(group, meal);
  const past = meal.date < todayIn(group);
  const tableIds = t.table.flatMap(([, ids]) => ids);
  const pickupIds = t.pickup.flatMap(([, ids]) => ids);
  const going = [...tableIds, ...pickupIds];
  const notes = going.map((id) => {
    const d = group.members.flatMap((m) => m.diners).find((x) => x.id === id);
    return d && d.diet.trim() ? `${firstName(d.name)}: ${d.diet.trim()}` : "";
  }).filter(Boolean);
  // Someone's cooking night you're covering, for a night you owe or for pay: it stays yours until it has happened.
  const held = !past && (calledMeals(group).has(meal.id) || paidMeals(group).has(meal.id));

  return (
    <div className="well cook">
      <span className="kicker">your night</span>
      <b>{headline(t, cookWho(group, meal, userId), past)}</b>
      {(going.length > 0 || t.skip.length > 0 || t.deciding.length > 0) && (
        <dl>
          {tableIds.length > 0 && <><dt>Table</dt><dd>{cap(namesFor(group, tableIds))}</dd></>}
          {pickupIds.length > 0 && <><dt>To go</dt><dd>{cap(namesFor(group, pickupIds))}</dd></>}
          {!past && t.deciding.length > 0 && <><dt>No answer</dt><dd>{joinAnd(t.deciding.map((m) => householdNames(m.diners)))}</dd></>}
          {t.skip.length > 0 && <><dt>Skipping</dt><dd>{joinAnd(t.skip.map((uid) => householdNames(memberOf(group, uid)?.diners ?? [{ name: nameOf(group, uid) }])))}</dd></>}
          {notes.length > 0 && <><dt>Food notes</dt><dd>{notes.join(". ")}</dd></>}
        </dl>
      )}
      {meal.swapRequested && !past && <p className="sub">You asked for a swap: anyone can take this night over.</p>}
      <MealCallIn group={group} meal={meal} userId={userId} act={act} />
      <MealNightPay group={group} meal={meal} userId={userId} act={act} />
      {!past && (
        <div className="wrap">
          <button type="button" className="btn primary mini" onClick={onEdit}>{meal.menu ? "Edit night" : "Add the menu"}</button>
          {!held && <button type="button" className="btn soft mini" onClick={onCant}>Can’t make it?</button>}
        </div>
      )}
    </div>
  );
}

/* ---------- sections ---------- */

function CookCount({ group, counts }: { group: GroupState; counts: Tally }) {
  const pickup = counts.pickup.flatMap(([, ids]) => ids);
  const table = counts.table.flatMap(([, ids]) => ids);
  const guests = new Set([...table, ...pickup]);
  const notes = group.members.flatMap((m) => m.diners).filter((d) => guests.has(d.id) && d.diet.trim());
  return (
    <div className="cook-summary">
      <b role="status">Cook for {counts.portions} · {counts.atTable} at the table · {pickup.length} to pack</b>
      {guests.size > 0 && (
        <details>
          <summary>Who’s coming{notes.length > 0 ? ` · ${plural(notes.length, "food note")}` : ""}</summary>
          {table.length > 0 && <p>At the table with you · {namesFor(group, table)}</p>}
          {pickup.length > 0 && <p>Picking up · {namesFor(group, pickup)}</p>}
          {notes.map((d) => <p key={d.id}><b>{firstName(d.name)}</b> · {d.diet}</p>)}
        </details>
      )}
    </div>
  );
}

function UpNext({ group, userId, act, onMeal, onCook, onSpots, onAsk, onPeople, next, open }: Pick<Props, "group" | "userId" | "act" | "onMeal" | "onCook" | "onSpots" | "onAsk" | "onPeople"> & { next?: Dinner; open: string | null }) {
  const today = todayIn(group);
  if (open) {
    const waiting = waitingOn(group, open);
    const firstNight = group.ownerId === userId && group.members.length === 1 && !group.dinners.length && !!onPeople;
    // Both ways in, side by side: I'll cook, with Ask for dinner, or Change once you've asked (see openNight).
    const ask = onAsk ? openNight(group, userId, open, today).ask : null;
    return (
      <section className="card hero" id="up-next" tabIndex={-1} aria-label="Up next">
        <div className="hero-eyebrow"><span className="kicker">{open === today ? "tonight" : `up next · ${dayLabel(open)}`}</span></div>
        <div className="hero-main">
          <Simmer size={58} />
          <div className="col grow" style={{ gap: 4 }}>
            <span className="hero-title">{firstNight ? "Choose your first night" : waiting.length ? "Waiting for a cook" : open === today ? "Nobody’s cooking tonight" : "Nobody’s cooking yet"}</span>
            {waiting.length > 0 && <span className="sub">{cap(waitingWords(group, waiting, userId))}.</span>}
          </div>
        </div>
        <div className={ask || firstNight ? "btn-row" : "btn-row one"}>
          <button type="button" className="btn soft wide" onClick={() => onCook(open)}>I’ll cook {dayName(open)}</button>
          {firstNight ? <button type="button" className="btn soft wide" onClick={onPeople}>Invite people</button>
            : ask && <button type="button" className="btn soft wide" onClick={() => onAsk?.(open)}>{ask === "change" ? "Change" : "Ask for dinner"}</button>}
        </div>
        {next && (
          <button type="button" className="btn ghost mini next-meal" onClick={() => onMeal(next)}>
            {next.cookId === userId ? "Your night" : "Next"} · {dayLabel(next.date)} · {needsCook(next) ? "Replacement cook needed" : next.menu || "Menu coming soon"}
            <Icon name="chevronR" size={16} />
          </button>
        )}
      </section>
    );
  }
  if (!next) return null;
  const t = tally(group, next);
  const mine = next.cookId === userId;
  if (needsCook(next)) {
    // Given up and waiting for a replacement cook: nobody's cooking it, and anyone can take it over.
    const gave = next.replacing?.from === userId;
    return (
      <section className="card hero" id="up-next" tabIndex={-1} aria-label="Up next">
        <div className="hero-eyebrow">
          <span className="kicker">{next.date === today ? "tonight" : `up next · ${dayLabel(next.date)}`}</span>
          <span className="hero-pill tnum">{plural(t.portions, "plate")}</span>
        </div>
        <div className="hero-main">
          <Simmer size={58} />
          <div className="col grow" style={{ gap: 4 }}>
            <span className="hero-title">Replacement cook needed</span>
            <span className="sub">{replacementWords(group, next, userId)}</span>
          </div>
        </div>
        <Facts group={group} meal={next} />
        <RsvpControl key={next.id} inline group={group} meal={next} userId={userId} act={act} />
        <button type="button" className="btn soft wide" onClick={() => onCook(next.date)}>{gave ? `Cook ${dayName(next.date)} after all` : `I’ll cook ${dayName(next.date)}`}</button>
        <div className="wrap">
          <button type="button" className="btn soft mini" onClick={() => onMeal(next)}>Details</button>
        </div>
      </section>
    );
  }
  return (
    <section className="card hero" id="up-next" tabIndex={-1} aria-label="Up next">
      <div className="hero-eyebrow">
        <span className="kicker">{next.date === today ? "tonight" : `up next · ${dayLabel(next.date)}`}</span>
        <span className="hero-pill tnum">{plural(t.portions, "plate")}</span>
      </div>
      <div className="hero-main">
        <Simmer size={58} />
        <div className="col grow" style={{ gap: 4 }}>
          <span className="hero-title">{next.menu || "Menu coming soon"}</span>
          <span className="sub cooks">{cap(cookLine(group, next, userId))}</span>
        </div>
      </div>
      <Facts group={group} meal={next} />
      <AllergenTags text={next.allergens} />
      {mine ? (
        <CookCount group={group} counts={t} />
      ) : (
        <RsvpControl key={next.id} inline group={group} meal={next} userId={userId} act={act} onSpots={onSpots ? () => onSpots(monday(next.date)) : undefined}
          onOwe={onAsk ? () => onAsk(next.date) : undefined} />
      )}
      {next.swapRequested && !mine && (
        <div className="swapbox">
          <span className="sub">{cap(cookWho(group, next, userId))} {cookWho(group, next, userId).includes(" and ") ? "are" : "is"} looking for someone to take this night.</span>
          <button type="button" className="btn soft mini" onClick={() => onMeal(next, "take")}>Take over {dayShort(next.date)}</button>
        </div>
      )}
      {!mine && <NightOffer group={group} meal={next} userId={userId} onMeal={onMeal} />}
      <div className="wrap dinner-actions">
        {mine && next.recipe && <button type="button" className="btn primary mini" onClick={() => onMeal(next, "cook")}><Icon name="bowl" size={16} /> Cook it</button>}
        {mine && <button type="button" className="btn soft mini" onClick={() => onCook(next.date)}>{next.menu ? "Edit night" : "Add menu"}</button>}
        <button type="button" className="btn soft mini" onClick={() => onMeal(next)}>{mine ? "Your night" : "Details"}</button>
        <CalendarButton group={group} meal={next} userId={userId} />
      </div>
    </section>
  );
}

function Beads({ group, userId, week, onJump }: { group: GroupState; userId: string; week: string; onJump: (day: string) => void }) {
  const today = todayIn(group);
  const dates = nightDates(group, week);
  // Dinners someone would pay you, or anyone, to cook in their place.
  const offered = new Set(offersFor(group, userId, today).map((p) => p.mealId));
  if (!dates.length) return null;
  return (
    <div className="weekrow">
      {dates.map((day) => {
        const d = dinnerOn(group, day);
        const past = day < today;
        const mine = d?.cookId === userId;
        // Given up and waiting for a replacement cook: open to take over, never anyone's night.
        const needs = !!d && needsCook(d);
        const grabs = !!d && !past && (d.swapRequested || offered.has(d.id));
        const waiting = d || past ? 0 : waitingOn(group, day).length;
        const cls = "pip" + (d && past ? " done" : d && !needs ? " full" : past ? " gone" : " open") + (mine ? " mine" : "") + (day === today ? " today" : "") + ((grabs || needs) && !past ? " grab" : "") + (waiting ? " wait" : "");
        const label = `${dayName(day)}, ${needs ? "replacement cook needed" : d ? (mine ? "you’re cooking" : cookLine(group, d, userId)) + (grabs ? ", up for grabs" : "") : past ? "nobody cooked" : waiting ? `open, ${plural(waiting, "household")} waiting for a cook` : "open"}`;
        return (
          <button key={day} type="button" className={cls} style={dayVars(day)} aria-label={label} onClick={() => onJump(day)}>
            <span className="dot">
              <Simmer size={38} disc={d && !needs ? "var(--d)" : "var(--hollow)"} />
              {d && past ? <i className="ok"><Icon name="check" size={11} stroke={3.4} /></i> : null}
            </span>
            {dayShort(day)}
          </button>
        );
      })}
    </div>
  );
}

function YourWeek({ group, userId, week, onMeal, onCook, onSpots }: {
  group: GroupState; userId: string; week: string; onMeal: Props["onMeal"]; onCook: (d: string) => void; onSpots?: Props["onSpots"];
}) {
  const me = memberOf(group, userId);
  const dates = nightDates(group, week);
  if (!me || !dates.length) return null;
  const today = todayIn(group);
  const n = me.diners.length;
  const two = n === 2;
  const household = group.contributionRule === "household";
  // A dinner that makes up an owed night (marked made up, or booked free earlier by the cook it's owed to)
  // counts for that earlier week, not this one.
  const used = settlingMeals(group), called = calledMeals(group), paid = paidMeals(group);
  const cooking = group.dinners.filter((d) => monday(d.date) === week && d.cookId === userId);
  // A night you cook in someone else's place, for pay or a night owed, is theirs: never your own cooking this week.
  const own = cooking.filter((d) => !used.has(d.id) && !paid.has(d.id));
  const cookDays = own.map((d) => d.date).sort();
  const paidFor = cooking.filter((d) => paid.has(d.id)).sort((a, b) => a.date.localeCompare(b.date));
  const paidText = paidFor.length ? `${cap(joinAnd(paidFor.map((d) => {
    const p = paid.get(d.id);
    return `your ${dayName(d.date)} dinner ${d.date < today ? "covered" : "covers"} ${householdOf(group, p?.byUserId ?? "")}’s cooking night, ${p?.owe ? "for a night they owe you" : `for ${money(p?.cents ?? 0, group.currency)}`}`;
  })))}.` : "";
  const makeUps = cooking.filter((d) => used.has(d.id)).sort((a, b) => a.date.localeCompare(b.date)).flatMap((d) => {
    const turnId = called.get(d.id)?.turnId;
    const t = owedTurns(group).find((x) => x.mealId === d.id || x.returnMealId === d.id || x.id === turnId);
    return t ? [{ date: d.date, week: t.week, by: called.get(d.id)?.byUserId ?? "" }] : [];
  });
  // The one make-up that's a cooking night you covered for someone, said that way.
  const coverUp = makeUps.length === 1 && makeUps[0]?.by ? makeUps[0] : undefined;
  // Your cooking nights someone else covers, for a night they owe you, for pay or for a night you'll owe them: still
  // your cooking this week.
  const handed = group.dinners.filter((d) => monday(d.date) === week && (called.get(d.id) ?? paid.get(d.id))?.byUserId === userId).sort((a, b) => a.date.localeCompare(b.date));
  const handedText = handed.length ? `${cap(joinAnd(handed.map((d) => {
    const p = paid.get(d.id);
    return `${householdOf(group, d.cookId)} ${d.date < today ? "covered" : "covers"} your ${dayName(d.date)} cooking night, ${p ? (p.owe ? "for a night you owe them" : `for ${money(p.cents, group.currency)}`) : "for a night owed to you"}`;
  })))}.` : "";
  const cover = covered(group, userId, week);
  const spots = group.paidSpots[week]?.[userId] || 0;
  const owedHere = owedFor(group, userId, week);
  const owed = owedHere.length;
  const owedDone = owedHere.filter((t) => t.status === "fulfilled").length;
  const room = coverRoom(group, userId, week);
  const over = dates.every((d) => d < today);
  // A night nobody cooks yet: open, or given up and waiting for a replacement cook.
  const open = dates.find((d) => { const x = dinnerOn(group, d); return d >= today && (!x || needsCook(x)); });
  const phrase = weekPhrase(week);
  const lines = sharedNights(group, week, userId).length;
  const mine = ledger(group, week).filter((l) => l.from === userId);
  const owe = mine.filter((l) => !l.mealId && !l.kind).reduce((s, l) => s + l.cents, 0);
  // A payment of a kind chow no longer makes, still covering this week: it's in Money, and that's all that's said of it.
  const earlier = weekCredit(group, userId, week) > 0 || paysIn(group, userId, week).length > 0;
  // Who the night is owed to: named once you've booked a dinner this week. Older nights, and ones owed
  // to a cook who has left, are made up with any extra later night.
  const next = owedHere.find((t) => t.status === "pending");
  const owedTo = next?.toUserId && memberOf(group, next.toUserId) ? householdOf(group, next.toUserId) : "";
  const unnamed = next?.toUserId === null && !over;
  // A night owed for a picked day goes to whoever cooks that day for you.
  const pickedDay = unnamed && next?.date ? dayName(next.date) : "";
  // Beside cooking and owing a night: a paid spot, never for a household taking part as a cook (see canAddSpots).
  const spotsOk = canAddSpots(me);
  // A cook is in for every dinner, whether or not they cook this week, and never pays or owes to be (see needsCover).
  const asCook = !needsCover(me);
  // In on that alone, with no cooking night of their own that week: shown in orange, a reminder to pick one that never
  // stops them joining.
  const remind = asCook && !cookDays.length && !handed.length && !spots && !owed && !earlier;
  // Dinners eaten that week, which a cook can have without cooking.
  const ate = group.dinners.some((d) => monday(d.date) === week && d.cookId !== userId && !!roleOf(d, userId));

  // The title says where you stand; the line under it only adds what the title and the cover meter can't.
  let title: string;
  let text = "";
  if (cookDays.length || handed.length) {
    title = cookDays.length ? `You’re cooking ${joinAnd(cookDays.map(dayName))}` : `${cap(householdOf(group, handed[0]?.cookId ?? ""))} cooks ${dayName(handed[0]?.date ?? "")} for you`;
    text = handedText;
  } else if (spots && owed) {
    title = "A paid spot and an owed night";
    if (owedTo) text = `The night is owed to ${owedTo}.`;
  } else if (spots) {
    title = spots === 2 ? "You’ve got two paid spots" : "You’ve got a paid spot";
    if (group.weeklyPrice && lines) text = `${money(owe, group.currency)} to the cooks so far.`;
  } else if (owed) {
    const one = household || owed === 1;
    const left = owed - owedDone;
    const confirmedBy = owedHere.find((t) => t.confirmedBy)?.confirmedBy;
    title = !left ? `You made up your owed ${one ? "night" : "nights"}` : owedDone ? "One owed night made up, one to go"
      : `You owe ${owedTo ? owedTo + " " : ""}${one ? "a night" : "two nights"}`;
    text = !left ? (confirmedBy ? `${cap(householdOf(group, confirmedBy))} marked it made up.` : "")
      : owedTo ? ""
      : unnamed ? `Owed to ${pickedDay ? `whoever cooks ${pickedDay} for you` : `the cook of your first dinner ${phrase}`}.`
      : `Nobody to cover for: cook ${left === 1 ? "an extra night" : "two extra nights"} in a later week.`;
  } else if (earlier) {
    title = cover >= n ? `You’re covered ${phrase}` : "One of you is covered";
    text = "From an earlier payment, in Money.";
  } else if (over && !(asCook && ate)) {
    title = "You sat this one out";
  } else if (asCook) {
    title = over ? "You were in as a cook" : "You’re in as a cook";
  } else {
    // Swapping a night with someone is from that night, as you can't make it (see CantMakeIt): never a way into a week.
    title = "You’re not in yet";
  }
  // Spots your ongoing paid spot put here, rather than ones taken for this week alone, while it's going. Paused, as
  // switching to cooking does, the week just keeps them.
  if (spotWeek(group, userId, week, today) === "spot" && me.spot && !me.spot.paused) text = `${text} From your ongoing ${group.weeklyPrice ? "paid" : "free"} spot.`.trim();
  const pastWeek = week < thisMonday(group);
  const showSpots = !!onSpots && !pastWeek && !over && (room > 0 || spots > 0 || owed > 0);
  // Your nights this week, a button each: the ones you cook, and the ones someone covers for you. The first open night
  // is offered here only while nothing's arranged: cooking, a paid spot, an owed night or an earlier payment. With one
  // of those, it's still there to claim on the night itself.
  const yours = [...own, ...handed].sort((a, b) => a.date.localeCompare(b.date));
  const arranged = yours.length > 0 || spots > 0 || owed > 0 || earlier;
  const showYours = yours.length > 0 && !pastWeek;
  const cookDay = !pastWeek && !arranged ? open : undefined;
  // The spot button, by what it's for: a spot you've got, cover to change, the other one of you, or a week not in yet.
  const spotLabel = spots && !owed ? (spots === 2 ? "Your spots" : "Your spot") : spots || owed ? "Change cover"
    : yours.length ? (spotsOk ? "Pay or owe for the other" : "Owe a night for the other")
    : spotsOk ? "Can’t cook? Pay or owe" : "Can’t cook? Owe a night";
  const buttons = (showYours ? yours.length : 0) + Number(!!cookDay) + Number(showSpots);
  // The week this is about, by name: "this week", "next week", or "the week of 10 Nov".
  const coverLabel = remind ? `No cooking night${over ? "" : " yet"}`
    : cover >= n ? (two ? `Both of you covered ${phrase}` : `Covered ${phrase}`) : two ? `${cover} of 2 covered ${phrase}` : `Not covered ${phrase}${over ? "" : " yet"}`;
  return (
    <section className="card stitch" aria-label="Your week">
      <div className="row" style={{ alignItems: "flex-start" }}>
        <Simmer size={52} />
        <div className="col grow" style={{ gap: 2 }}>
          <span className="kicker">your week</span>
          <span className="h2">{title}</span>
          {text && <span className="sub">{text}</span>}
        </div>
      </div>
      <div className="cover" role="img" aria-label={remind ? `In as a cook ${phrase}, with no cooking night${over ? "" : " yet"}`
        : two ? `${cover} of 2 of you covered ${phrase}` : cover ? `You’re covered ${phrase}` : `Not covered ${phrase}`}>
        {me.diners.map((d, i) => (
          <span key={d.id} className={i < cover ? "cover-one on" : "cover-one"}>
            <Simmer size={26} disc={remind ? "var(--remind)" : i < cover ? "var(--matcha)" : "var(--hollow)"} />
          </span>
        ))}
        <span className={remind ? "tiny remind" : "tiny"}>{coverLabel}</span>
      </div>
      {makeUps.length > 0 && (
        <p className="tiny">
          {coverUp
            ? `Your ${dayName(coverUp.date)} dinner ${coverUp.date < today ? "covered" : "covers"} ${householdOf(group, coverUp.by)}’s cooking night, for the night you owe from ${weekPhrase(coverUp.week)}.`
            : makeUps.length === 1
            ? `Your ${dayName(makeUps[0]?.date ?? "")} dinner ${(makeUps[0]?.date ?? "") < today ? "made" : "makes"} up an owed night from ${weekPhrase(makeUps[0]?.week ?? "")}.`
            : `Your ${joinAnd(makeUps.map((t) => dayName(t.date)))} dinners make up owed nights from earlier weeks.`}
        </p>
      )}
      {paidText && <p className="tiny">{paidText}</p>}
      {buttons > 0 && (
        <div className={buttons === 1 ? "btn-row one" : "btn-row"}>
          {showYours && yours.map((d) => (
            <button key={d.id} type="button" className="btn soft" onClick={() => onMeal(d)}>{yours.length === 1 ? "Your night" : `Your ${dayShort(d.date)} night`}</button>
          ))}
          {cookDay && <button type="button" className={cover >= n && !remind ? "btn soft" : "btn primary"} onClick={() => onCook(cookDay)}>Cook {dayShort(cookDay)}</button>}
          {showSpots && (
            <button type="button" className={cookDay || cover >= n ? "btn soft" : "btn primary"} onClick={() => onSpots?.(week)}>{spotLabel}</button>
          )}
        </div>
      )}
    </section>
  );
}

/* ---------- one night: its lid, which opens on a tap ---------- */

type NightProps = {
  onFeatured?: () => void;
  group: GroupState; userId: string; day: string; open: boolean; onToggle: () => void; act: Act;
  onMeal: Props["onMeal"]; onCook: (d: string) => void; onCant: Props["onCant"]; onSpots?: Props["onSpots"]; onAsk?: Props["onAsk"];
};
function NightCard({ onFeatured, group, userId, day, open, onToggle, act, onMeal, onCook, onCant, onSpots, onAsk }: NightProps) {
  const d = dinnerOn(group, day);
  const today = todayIn(group);
  const past = day < today;
  const tile = <DateTile dow={dayShort(day)} dom={dayOfMonth(day)} color={worldOf(day)} />;
  const base = "card night" + (past ? " past" : "") + (day === today ? " tonight" : "") + (open ? " is-open" : " is-shut");
  const label = `${dayName(day)}, ${shortDate(day)}`;
  const bodyId = "night-body-" + day;
  /** The lid: date, who's cooking and what; tap it to open the rest. `more`: there's a rest to open; without one it's plain. */
  const head = (info: ReactNode, more: boolean, side?: ReactNode) => (more ? (
    <button type="button" className="night-head" aria-expanded={open} aria-controls={bodyId} onClick={onToggle}>
      {tile}
      <span className="info">{info}</span>
      <span className="night-side">
        {side}
        <span className="night-chev" aria-hidden="true"><Icon name="chevronD" size={18} stroke={2.4} /></span>
      </span>
    </button>
  ) : (
    <div className="night-head">
      {tile}
      <span className="info">{info}</span>
      {side && <span className="night-side">{side}</span>}
    </div>
  ));
  if (!d) {
    // Anyone can ask for an open night and owe a night for it; anyone can claim it with the usual cooking form. Both
    // ways in sit side by side on the lid, as requested by the owner: I'll cook, with Ask for dinner, or Change once
    // you've asked (see openNight). A night the group stopped having shows only while someone already waits on it, and
    // takes no new requests. Beneath the lid is only what else there is to say; with nothing, the lid is the card.
    const waiting = past ? [] : waitingOn(group, day);
    const asked = waiting.find((r) => r.userId === userId);
    const owed = asked ? pickedTurns(group, userId, day)[0] : undefined;
    const ways = openNight(group, userId, day, today);
    const ask = onAsk ? ways.ask : null;
    const more = ways.more;
    return (
      <article id={"night-" + day} tabIndex={-1} className={base + " open"} style={dayVars(day)} aria-label={label}>
        <div className="night-top">
          {head(<>
            <span className="tiny">{day === today ? "tonight" : dayName(day)}</span>
            <span className="ttl">{past ? "Nobody cooked" : waiting.length ? "Waiting for a cook" : "Open night"}</span>
            {waiting.length > 0 && <span className="sub">{cap(waitingWords(group, waiting, userId))}.</span>}
          </>, more)}
          {ways.cook && (
            <span className="night-ways">
              <button type="button" className="btn primary mini" onClick={() => onCook(day)}>I’ll cook</button>
              {ask && <button type="button" className="btn soft mini" onClick={() => onAsk?.(day)}>{ask === "change" ? "Change" : "Ask for dinner"}</button>}
            </span>
          )}
        </div>
        {open && more && (
          <div id={bodyId} className="night-body">
            {asked && (
              <p className="sub">{owed?.chosen && owed.toUserId ? `You asked for dinner here, owing ${householdOf(group, owed.toUserId)} a night.`
                : owed ? "You asked for dinner here, owing whoever cooks it a night." : "You asked for dinner here."}</p>
            )}
            {!group.nights.includes(weekday(day)) && (
              <p className="tiny">{`${dayName(day)} isn’t one of the group’s dinner nights any more.`}</p>
            )}
            <AutoNote group={group} userId={userId} day={day} act={act} />
          </div>
        )}
      </article>
    );
  }
  const t = tally(group, d);
  const quick = !past && !onFeatured && d.cookId !== userId && !needsCook(d)
    && (covered(group, userId, monday(day)) > 0 || !!d.rsvps?.[userId]);
  const answer = onFeatured ? (
    <button className="btn soft mini" type="button" onClick={onFeatured}>Go to your plan</button>
  ) : (
    <RsvpControl key={d.id} inline group={group} meal={d} userId={userId} act={act}
      onSpots={onSpots ? () => onSpots(monday(day)) : undefined} onOwe={onAsk ? () => onAsk(day) : undefined} />
  );
  const goingIds = [...t.table, ...t.pickup].map(([uid]) => uid);
  const brief = (
    <span className="night-brief">
      <span className="tiny">{briefLine(group, d)}</span>
      {!quick && <MyStatus group={group} meal={d} userId={userId} />}
      <RatingTags group={group} meal={d} userId={userId} />
    </span>
  );
  if (needsCook(d)) {
    // A dinner given up, waiting for a replacement cook: not an empty night, as its bookings wait for whoever takes it.
    // Nobody cooks it meanwhile. Anyone can take it over; whoever's booked can change or skip their plate as ever.
    const gave = d.replacing?.from === userId;
    return (
      <article id={"night-" + day} tabIndex={-1} className={base + " open"} style={dayVars(day)} aria-label={label}>
        <div className="night-top">
          {head(<>
            <span className="tiny">{day === today ? "tonight" : dayName(day)}{gave ? " · you released it" : " · released"}</span>
            <span className="ttl">Replacement cook needed</span>
            {!open && brief}
          </>, true)}
          <button type="button" className="btn primary mini" onClick={() => onCook(day)}>{gave ? "Cook it after all" : "I’ll cook it"}</button>
        </div>
        {open && (
          <div id={bodyId} className="night-body">
            <p className="sub">{replacementWords(group, d, userId)}</p>
            <Facts group={group} meal={d} />
            {answer}
            <AutoNote group={group} userId={userId} day={day} act={act} />
            <div className="night-foot">
              {goingIds.length > 0 && (
                <div className="wholine">
                  <span className="stackav" aria-hidden="true">
                    {goingIds.slice(0, 6).map((uid) => <Avatar key={uid} small mascot={mascotOf(group, uid)} color={colorOf(group, uid)} />)}
                  </span>
                  <span className="tiny">{[d.allowTable ? `${t.atTable} at the table` : "", d.allowPickup ? `${t.pickup.reduce((n, [, ids]) => n + ids.length, 0)} to go` : ""].filter(Boolean).join(" · ")}</span>
                </div>
              )}
              <div className="wrap">
                <button type="button" className="btn ghost mini" onClick={() => onMeal(d)}>Details</button>
              </div>
            </div>
          </div>
        )}
      </article>
    );
  }
  const mine = d.cookId === userId;
  const bits: string[] = [];
  if (d.allowTable) bits.push(`${t.atTable} at the table`);
  if (d.allowPickup) bits.push(`${t.pickup.reduce((n, [, ids]) => n + ids.length, 0)} to go`);
  if (!past && t.deciding.length) bits.push(`${t.deciding.length} deciding`);
  // Someone would have you cook it in their place; or, the old way, its cook asked for anyone to take it over.
  const offer = !mine && !past && offersFor(group, userId, today).some((p) => p.mealId === d.id);
  const plates = (
    <span className="plates" role="img" aria-label={plural(t.portions, "plate")}>
      <Icon name="bowl" size={16} stroke={2.3} /><span className="tnum">{t.portions}</span>
    </span>
  );
  return (
    <article id={"night-" + day} tabIndex={-1} className={base} style={dayVars(day)} aria-label={label}>
      <div className="night-top">
        {head(<>
          <span className="tiny cooks">
            <Avatar small mascot={mascotOf(group, d.cookId)} color={colorOf(group, d.cookId)} />
            {day === today ? "tonight · " : ""}{mine ? "you’re cooking" : cookLine(group, d, userId)}{placeNote(group, d, userId)}{d.planned ? " · usual night" : ""}{d.swapRequested && !past ? " · up for grabs" : offer ? " · could be yours to cook" : ""}
          </span>
          <span className={d.menu ? "ttl" : "ttl tbd"}>{d.menu || "Menu coming soon"}</span>
          {!open && brief}
        </>, true, plates)}
      </div>
      {(open || quick) && (
        <div id={bodyId} className="night-body">
          {open && <Facts group={group} meal={d} />}
          <AllergenTags text={d.allergens} />
          {!mine && answer}
          {open && <>
            {d.note && <p className="well note">{d.note}</p>}
            {d.swapRequested && !mine && !past && (
              <div className="swapbox">
                <span className="sub"><b>{cap(cookWho(group, d, userId))}</b> {cookWho(group, d, userId).includes(" and ") ? "are" : "is"} looking for someone to take this night.</span>
                <button type="button" className="btn primary mini" onClick={() => onMeal(d, "take")}>Take over {dayShort(day)}</button>
              </div>
            )}
            {!mine && !past && <NightOffer group={group} meal={d} userId={userId} onMeal={onMeal} />}
            {mine && (
              <CookPanel group={group} meal={d} userId={userId} act={act} onEdit={() => onCook(day)} onCant={() => onCant(d)} />
            )}
            {!mine && !past && <AutoNote group={group} userId={userId} day={day} act={act} />}
            {/* Once it has happened: its scores, and the meter to give one on where this household can (see RatingNote). */}
            <RatingNote group={group} meal={d} userId={userId} act={act} />
            <div className="night-foot">
              {!mine && (
                <div className="wholine">
                  {goingIds.length > 0 && (
                    <span className="stackav" aria-hidden="true">
                      {goingIds.slice(0, 6).map((uid) => <Avatar key={uid} small mascot={mascotOf(group, uid)} color={colorOf(group, uid)} />)}
                    </span>
                  )}
                  <span className="tiny">{bits.join(" · ")}</span>
                </div>
              )}
              <div className="wrap">
                <button type="button" className="btn ghost mini" onClick={() => onMeal(d)}>Details</button>
                <CalendarButton group={group} meal={d} userId={userId} />
              </div>
            </div>
          </>}
        </div>
      )}
    </article>
  );
}

/* ---------- the tab ---------- */

export function WeekView({ group, userId, week, onWeek, onMeal, onCook, onCant, act, onSpots, onAsk, onMenu, onPeople, onProfile, onMoney, onPlan, pushOffer }: Props) {
  const today = todayIn(group);
  const next = group.dinners.filter((d) => d.date >= today).sort((a, b) => a.date.localeCompare(b.date))[0];
  const open = nextOpenNight(group, today, next ? 1 : 14);
  const featured = open ? undefined : next;
  const dates = nightDates(group, week);
  const earlier = week === monday(today) ? dates.filter((day) => day < today) : [];
  const remaining = dates.slice(earlier.length);
  // Every night folds to its lid until it's tapped. Each day remembers its own fold, and a bead opens the night it jumps to.
  const [opened, setOpened] = useState<Record<string, boolean>>({});
  // The night a bead just jumped to: scrolled into view once it's open, after the render that opens it.
  const jumpTo = useRef<{ day: string; answer: boolean } | null>(null);
  const isOpen = (day: string) => opened[day] === true;
  const toggle = (day: string) => setOpened((o) => ({ ...o, [day]: !o[day] }));
  const jump = (day: string, answer = false) => {
    jumpTo.current = { day, answer };
    if (monday(day) !== week && day !== featured?.date) onWeek(monday(day));
    setOpened((o) => ({ ...o, [day]: true }));
  };
  useEffect(() => {
    const target = jumpTo.current;
    if (!target) return;
    const card = target.answer && target.day === featured?.date
      ? document.getElementById("up-next")
      : document.getElementById("night-" + target.day);
    if (!card) return;
    jumpTo.current = null;
    const history = card.closest("details");
    if (history) history.open = true;
    const action = target.answer && card.querySelector<HTMLElement>(".rsvp button:not(:disabled), .needcover button:not(:disabled)");
    const quiet = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    card.scrollIntoView?.({ behavior: quiet ? "auto" : "smooth", block: "center" });
    (action || card).focus({ preventScroll: true });
  }, [opened, featured, week]);
  const night = (day: string) => (
    <NightCard key={day} onFeatured={day === featured?.date ? () => jump(day, true) : undefined} group={group} userId={userId} day={day} open={isOpen(day)} onToggle={() => toggle(day)} act={act}
      onMeal={onMeal} onCook={onCook} onCant={onCant} onSpots={onSpots} onAsk={onAsk} />
  );
  return (
    <div className="week-content">
      <div className="week-now">
        <UpNext open={open} next={next} group={group} userId={userId} act={act} onMeal={onMeal} onCook={onCook} onSpots={onSpots} onAsk={onAsk} onPeople={onPeople} />
        <ToDo group={group} userId={userId} act={act} onAnswer={(day) => jump(day, true)} onMeal={onMeal} onCook={onCook} onPeople={onPeople} onMoney={onMoney} onProfile={onProfile} onPlan={onPlan} />
        {pushOffer}
      </div>
      <div className="week-days">
        <WeekNav week={week} onWeek={onWeek}>
          <Beads group={group} userId={userId} week={week} onJump={jump} />
          {dates.length > 0 && onMenu && (
            <button type="button" className="btn soft mini menu-btn" onClick={() => onMenu(week)}>
              <Icon name="menu" size={16} stroke={2.2} /> {week === thisMonday(group) ? "This week’s menu" : `Menu for ${weekPhrase(week)}`}
            </button>
          )}
        </WeekNav>
        <YourWeek group={group} userId={userId} week={week} onMeal={onMeal} onCook={onCook} onSpots={onSpots} />
        <div className="nights">
          {remaining.map(night)}
          {earlier.length > 0 && (
            <details className="earlier">
              <summary>Earlier this week · {plural(earlier.length, "night")}</summary>
              <div className="nights">{earlier.map(night)}</div>
            </details>
          )}
          {dates.length === 0 && (
            <section className="card empty">
              <Simmer size={60} />
              <span className="h2">No dinner nights yet</span>
            </section>
          )}
        </div>
      </div>
    </div>
  );
}

export default WeekView;
