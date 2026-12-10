"use client";

import { useId, useState } from "react";
import type { Action, Dinner, GroupState, JoinMode, JoinPlan, Member } from "../lib/types";
import type { Act } from "../lib/use-chow";
import { ChowError, canAddSpots, changeGroup, giveUpGap, needsCover } from "../lib/domain";
import { PLAN_WEEKS, addDays, autoPlate, inPlanReach, joinMode, ledger, monday, planDates, planWeeks, regularNight, sharedNights, spotWeek, weekCooks, weekdayOf, type NightStatus, type PlateStatus } from "../lib/calculations";
import { getCookLocation } from "../lib/cook-location";
import { Icon, type IconName } from "./icons";
import { PlusButton, PlusMark, spotLock } from "./plus";
import { Seg, money, useToast } from "./ui";
import { DAY_LONG, DAY_SHORT, cap, dayLabel, dayOfMonth, dayShort, dayVars, dinnerOn, failure, firstName, fmtDay, householdOf, joinAnd, todayIn, memberOf, requestOf, weekPhrase } from "./kit";

// A usual week: the night a household cooks every week, and how it joins everyone else's dinners.
// The server claims and books it (see planAhead); these screens set it up, explain it and preview every change.

type Mode = "table" | "pickup";

/** What a change would do, run through the server's own rules on a copy. The server checks again when it's sent. */
export function tryChange(group: GroupState, me: Member, action: Action, fields: Record<string, unknown>) {
  try {
    return { next: changeGroup(group, me.userId, me, action, { groupId: group.id, ...fields }), problem: "" };
  } catch (e) {
    return { next: null, problem: e instanceof ChowError ? e.message : "" };
  }
}
/** Coming dinners where `uid`'s automatic plate would go with a change: it relied on cover that's going. */
export function platesLost(group: GroupState, uid: string, next: GroupState | null): string[] {
  if (!next) return [];
  const today = todayIn(group);
  return group.dinners.filter((d) => {
    const r = d.rsvps[uid];
    const after = next.dinners.find((x) => x.id === d.id)?.rsvps[uid];
    return d.date >= today && r?.auto === true && r.mode !== "skip" && (!after || after.mode === "skip");
  }).map((d) => d.date).sort();
}
/** Each night's share of `uid`'s paid spots in `week`, to whoever cooks it, as Money splits it. */
export function shareWords(g: GroupState, uid: string, week: string): string {
  const lines = ledger(g, week).filter((l) => l.from === uid && !l.mealId && !l.kind);
  if (!lines.length) return "Nothing’s owed until someone cooks.";
  const nights = sharedNights(g, week, uid);
  return "So far: " + lines.map((l) => {
    const days = nights.filter((d) => d.cookId === l.to).map((d) => d.date).sort().map(dayShort);
    return `${householdOf(g, l.to)} ${money(l.cents, g.currency)} (${days.join(", ")})`;
  }).join(", ") + ".";
}

/* ---------- giving up a night that covers your own plates ---------- */

/**
 * How a cook keeps their own plates as they give up a night that covered them. "go": let automatic ones go. `owe:` and
 * the cook they chose to owe, or nobody chosen yet: never a cook picked for them. "spot": spots for that week.
 */
export type Keep = "" | "go" | "spot" | `owe:${string}`;
type Trial = { fields: Record<string, unknown>; next: GroupState | null; problem: string };
/** The cook a choice names: who they'd owe. */
const cookIn = (keep: Keep) => (keep.startsWith("owe:") ? keep.slice(4) : "");
const NOT_COOKING = "They’re not cooking that week any more. Choose another cook.";

/**
 * Giving up a night you cook, or skipping your usual one, run through the server's own rules on copies: as it stands,
 * and, when it covered your own plates that week (see giveUpGap), owing a night or taking spots to keep them. Owing is
 * to one of that week's cooks (`cooks`), the one `keep` names. Spots, paid or free as the group's are, are never for a
 * household taking part as a cook, whose plates need no cover anyway (see needsCover). Paying or owing someone to cook
 * the night isn't a way to keep plates: it keeps the night itself yours (see NightPay).
 */
export function giveUpPlan(group: GroupState, me: Member, meal: Dinner, action: "meal.remove" | "plan.skipWeek", fields: Record<string, unknown>, keep: Keep = "") {
  const plain: Trial = { fields, ...tryChange(group, me, action, fields) };
  const gap = giveUpGap(group, me.userId, meal.id);
  const kept = (replace: Record<string, unknown>): Trial => {
    const all = { ...fields, replace };
    return { fields: all, ...tryChange(group, me, action, all) };
  };
  const to = cookIn(keep);
  const cooks = gap ? weekCooks(group, me.userId, gap.week) : [];
  const owe: Trial | null = !gap ? null : typeof gap.owed === "string" ? { fields, next: null, problem: gap.owed }
    : !cooks.length ? { fields, next: null, problem: `Nobody else is cooking ${weekPhrase(gap.week)}, so there’s nobody to owe.` }
    : !to || !cooks.includes(to) ? { fields, next: null, problem: to ? NOT_COOKING : "" }
    : kept({ week: gap.week, spots: 0, owed: gap.owed, owedTo: to });
  const spot: Trial | null = !gap || !canAddSpots(me) ? null : kept({ week: gap.week, spots: gap.spots, owed: 0,
    ...(group.termsRevision === undefined ? {} : { termsRevision: group.termsRevision }) });
  // With nothing else chosen, an ongoing paid spot takes over that week, as it does any week nothing covers: said first.
  const week = monday(meal.date), today = todayIn(group);
  const spotted = !!plain.next && spotWeek(plain.next, me.userId, week, today) === "spot" && spotWeek(group, me.userId, week, today) !== "spot";
  return { gap, plain, owe, spot, to, cooks, lost: platesLost(group, me.userId, plain.next), spotted };
}
/** "Your ongoing paid spot covers next week instead.", when giving up a night lets it, else "". */
export function spotNote(group: GroupState, plan: GiveUpPlan, meal: Dinner): string {
  return plan.spotted ? ` Your ongoing ${group.weeklyPrice ? "paid" : "free"} spot covers ${weekPhrase(monday(meal.date))} instead.` : "";
}
export type GiveUpPlan = ReturnType<typeof giveUpPlan>;

/**
 * What confirming does with a choice: yours while it's still on offer, else letting automatic plates go when nothing you
 * booked yourself needs the night. Never owing or taking spots unless you pick it, and never owing a cook you didn't
 * choose. `fields` is null while it can't go ahead, for a reason shown with it.
 */
export function giveUpWith(group: GroupState, plan: GiveUpPlan, keep: Keep, verb: string) {
  const gap = plan.gap;
  const key: Keep = !gap ? "go" : keep && (keep !== "go" || plan.plain.next) ? keep : plan.plain.next ? "go" : "";
  const spotting = key === "spot", owing = key.startsWith("owe:");
  const t = key === "go" ? plan.plain : owing ? plan.owe : spotting ? plan.spot : null;
  const nights = gap?.owed === 2 ? "two nights" : "a night";
  const word = group.weeklyPrice ? "paid spot" : "free spot";
  const spots = `${gap?.spots === 2 ? "two" : "a"} ${word}${gap?.spots === 2 ? "s" : ""}`;
  const cook = plan.to ? householdOf(group, plan.to) : "";
  // Owing waits for a cook to be chosen.
  const waiting = !plan.to && owing;
  return {
    key,
    // Only the server's own reason stops it here; anything else it says once sent.
    fields: t && (t.next || (!t.problem && !waiting)) ? t.fields : null,
    lost: key === "go" ? plan.lost : [],
    label: owing ? (cook ? `Owe ${cook} ${nights} and ${verb}` : "Choose who you’ll owe") : spotting ? `Take ${spots} and ${verb}` : cap(verb),
    kept: owing ? ` Your plates stay: you owe ${cook} ${nights} for that week.`
      : spotting ? ` Your plates stay, on ${spots} for that week.${group.weeklyPrice ? " What’s owed shows in Money as each night is cooked." : ""}`
      : plan.spotted ? ` Your ongoing ${group.weeklyPrice ? "paid" : "free"} spot covers that week.`
      : "",
  };
}

/**
 * Giving up a night that covers your own plates that week: owe a night to one of that week's cooks, or, where your way
 * of taking part allows it, take spots, to keep them, each shown as it would be saved, or let automatic ones go. Nothing
 * is picked for you: owing waits for the cook you choose. Without plates at stake, whatever stops it. Where paid spots
 * are off until the group's owner is on chow host, taking spots is off and says why, with the way to chow host beneath for
 * the owner alone; the rest is theirs as ever.
 */
export function KeepCover({ group, me, plan, value, onChange, disabled }: {
  group: GroupState; me: Member; plan: GiveUpPlan; value: Keep; onChange: (keep: Keep) => void; disabled?: boolean;
}) {
  const id = useId();
  const lock = spotLock(group, me.userId);
  const gap = plan.gap;
  if (!gap) return plan.plain.problem ? <p className="err" role="alert" style={{ gridColumn: "1 / -1" }}>{plan.plain.problem}</p> : null;
  const two = me.diners.length === 2, one = gap.dates.length === 1;
  const it = one ? "it" : "them";
  const price = group.weeklyPrice;
  const word = price ? "paid spot" : "free spot";
  const options: { key: Keep; icon: IconName; label: string; detail: string; off: boolean }[] = [];
  if (plan.plain.next) {
    // The plates that go with it; with none to name, the line under the heading says which rely on the night.
    const detail = plan.lost.length ? `You’re taken off ${joinAnd(plan.lost.map(dayLabel))}.` : "";
    options.push(plan.spotted
      ? { key: "go", icon: "ticket", label: `Keep ${it} on your ongoing ${word}`, off: false, detail }
      : { key: "go", icon: "x", label: `Let ${it} go`, off: false, detail });
  }
  const { owe, spot } = plan;
  const owing = value.startsWith("owe:");
  if (owe) {
    const k = typeof gap.owed === "number" ? gap.owed : 1;
    // Nobody to owe, or a night that can't fit, rules owing out; a cook who stopped cooking is said under the choice.
    const off = typeof gap.owed === "string" || !plan.cooks.length;
    options.push({
      key: `owe:${owing ? plan.to : ""}`, icon: "clock", off,
      label: k === 2 ? "Owe the cook two nights, one for each of you"
        : two ? (group.contributionRule === "household" ? "Owe the cook one night for both of you" : "Owe the cook a night for one of you") : "Owe a night to the cook",
      detail: off ? owe.problem : "",
    });
  }
  // Taking spots waits on the owner's chow host, only where it could otherwise be chosen: what stops it is still said.
  const gated = !!lock && !!spot && !(!spot.next && !!spot.problem);
  if (spot) {
    const k = gap.spots, who = k === 2 ? "both of you" : "one of you";
    options.push({
      key: "spot", icon: "ticket", off: gated || (!spot.next && !!spot.problem),
      label: two ? `${k === 2 ? `${cap(word)}s` : `A ${word}`} for ${who}` : `Take a ${word}`,
      detail: gated ? (lock === "owner" ? "Needs chow host." : "Off until the group’s owner is on chow host.") : spot.problem || (price ? `${money(price, group.currency)} a week per person.` : ""),
    });
  }
  // Who you'd owe: anyone cooking that week.
  const choosing = owing && plan.cooks.length > 0;
  return (
    <div className="col" role="radiogroup" aria-labelledby={`${id}-h`} style={{ gap: 8, gridColumn: "1 / -1" }}>
      <span className="kicker" id={`${id}-h`}>{one ? "keep your plate" : "keep your plates"}</span>
      {!plan.lost.length && <span className="tiny">{`Your ${one ? "plate" : "plates"} on ${joinAnd(gap.dates.map(dayLabel))} ${one ? "relies" : "rely"} on this night.`}</span>}
      <div className="opts">
        {options.map((o) => {
          const kind = o.key.startsWith("owe:") ? "owe" : o.key;
          const on = kind === "owe" ? value.startsWith("owe:") : value === o.key;
          const waits = kind === "spot" && gated;
          const opt = (
            <label key={kind} className={"opt wide" + (on ? " on" : "") + (o.off ? " off" : "")}>
              <input type="radio" name={`keep-${id}`} checked={on} disabled={disabled || o.off} onChange={() => onChange(o.key)} />
              <span className="tile" aria-hidden="true" style={{ width: 38, height: 38 }}><Icon name={o.icon} size={18} /></span>
              <span className="col" style={{ minWidth: 0 }}>
                <b>{o.label}</b>
                {o.detail && <span className="tiny">{waits && <PlusMark tier="plusplus" />}{o.detail}</span>}
              </span>
            </label>
          );
          // Waiting on chow host, the choice is stitched and open rather than ruled out, and for the group's owner keeps the way to it.
          return waits ? <div key={kind} className="opt-gate">{opt}{lock === "owner" && <PlusButton action="checkout" tier="plusplus" />}</div> : opt;
        })}
      </div>
      {choosing && (
        <div className="field">
          <label className="kicker" htmlFor={`${id}-cook`}>who you’ll owe</label>
          <select id={`${id}-cook`} className="input" value={plan.to} disabled={disabled} onChange={(e) => onChange(`owe:${e.target.value}`)}>
            <option value="" disabled>Choose a cook…</option>
            {plan.cooks.map((c) => <option key={c} value={c}>{householdOf(group, c)}</option>)}
          </select>
          {plan.to && owe?.problem && <p className="err" role="alert">{owe.problem}</p>}
        </div>
      )}
    </div>
  );
}

const how = (mode: Mode) => (mode === "table" ? "at the table" : "for pickup");
/** How a usual week eats on the night of the week `date` falls on. */
const eatOn = (j: JoinPlan, date: string) => joinMode(j, weekdayOf(date));
/**
 * How a household joins other dinners, in a line. One way every night reads as it always did ("Booked into other dinners
 * at the table, both of you."); nights that differ are each named, of the group's dinner nights it doesn't cook itself
 * ("At the table Mon and Tue, for pickup Thu, skipping Fri.").
 */
function joinLine(group: GroupState, me: Member, j: JoinPlan): string {
  const nights = [...group.nights].sort((a, b) => a - b).filter((x) => x !== me.plan?.cook?.night);
  const on = (mode: JoinMode) => nights.filter((x) => joinMode(j, x) === mode).map((x) => DAY_SHORT[x] ?? "");
  const table = on("table"), pickup = on("pickup"), skip = on("skip");
  if (!skip.length && !(table.length && pickup.length)) return `Booked into other dinners ${how(pickup.length ? "pickup" : table.length ? "table" : j.mode)}${whoOf(me, j.dinerIds)}.`;
  const words = [table.length ? `at the table ${joinAnd(table)}` : "", pickup.length ? `for pickup ${joinAnd(pickup)}` : "", skip.length ? `skipping ${joinAnd(skip)}` : ""].filter(Boolean).join(", ");
  const who = whoOf(me, j.dinerIds).slice(2);
  return `${who ? `${cap(who)}: ${words}` : cap(words)}.`;
}
const byDate = (a: Dinner, b: Dinner) => a.date.localeCompare(b.date);
/** The colours of the night you cook, as its dinner cards wear them. */
const nightVars = (night: number, today: string) => dayVars(addDays(monday(today), night));
/** ", both of you", ", Mo only", or nothing for one diner. */
function whoOf(me: Member, ids: string[]): string {
  if (me.diners.length < 2) return "";
  return ids.length === 2 ? ", both of you" : `, ${firstName(me.diners.find((d) => d.id === ids[0])?.name ?? "one of you")} only`;
}
/** Why a regular night isn't yours on a date, in a few words. */
function nightReason(group: GroupState, status: NightStatus, date: string): string {
  switch (status) {
    case "taken": return `${householdOf(group, dinnerOn(group, date)?.cookId ?? "")} cooking`;
    case "replacing": return "given up, waiting for a replacement cook";
    case "skipped": return "you skip that week";
    case "covered": return "you already pay, or owe a night, that week";
    case "place": return "no cook location";
    case "waiting": return "people waiting asked for a plate it doesn’t offer";
    case "paid": return "a payment that week is already marked";
    case "off": return "not a dinner night any more";
    default: return "";
  }
}
/** Why an automatic plate wasn't booked, in a few words. `mode`: how they eat that night of the week. */
export function plateWords(status: PlateStatus, mode: JoinMode, both: boolean): string {
  if (status === "cover") return both ? "you’re not both covered that week" : "you’re not covered that week";
  if (status === "full") return "the table’s full";
  if (status === "mode") return mode === "table" ? "it’s pickup only" : "there’s no pickup";
  return "";
}
const missed = (s: PlateStatus) => s === "cover" || s === "full" || s === "mode";

/* ---------- in the week ---------- */

/** One coming week of your regular night: cooking (with its menu, or none yet), skipped, or why it isn't yours. */
function NightRow({ group, me, date, act, onCook }: { group: GroupState; me: Member; date: string; act: Act; onCook: (date: string) => void }) {
  const notify = useToast();
  const [confirm, setConfirm] = useState(false);
  const [keep, setKeep] = useState<Keep>("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const uid = me.userId;
  const status = regularNight(group, uid, date);
  const d = dinnerOn(group, date);
  const cooking = status === "cooking" && d ? d : undefined;
  const booked = cooking ? Object.entries(cooking.rsvps).filter(([who, r]) => who !== uid && r.mode !== "skip").map(([who]) => householdOf(group, who)) : [];
  const fields = { week: monday(date), skip: true, ...(booked.length ? { release: true } : {}) };
  // Skipping a night that was your cover lets your automatic plates that week go, unless you pay or owe to keep them.
  const plan = confirm && cooking ? giveUpPlan(group, me, cooking, "plan.skipWeek", fields, keep) : null;
  const choice = plan ? giveUpWith(group, plan, keep, "skip it") : null;
  const lost = choice?.lost ?? [];
  const close = () => { setConfirm(false); setKeep(""); };

  async function skip(value: boolean) {
    const send = !value ? { week: monday(date), skip: false } : choice ? choice.fields : fields;
    if (busy || !send) return;
    setBusy(true);
    setErr("");
    try {
      await act("plan.skipWeek", { groupId: group.id, ...send });
      close();
      notify(value ? `Skipping ${dayLabel(date)}.${booked.length ? " It needs a replacement cook now, and everyone booked keeps their place." : ""} Your usual night carries on the week after.${choice?.kept ?? ""}` : `You’re cooking ${dayLabel(date)} after all.`);
    } catch (e) {
      setErr(failure(e, "That didn’t save. Please try again."));
    } finally {
      setBusy(false);
    }
  }

  const from = d?.replacing?.from;
  const cook = status === "taken" ? householdOf(group, d?.cookId ?? "") : "";
  const unclaimed = status === "covered" || status === "place" || status === "waiting" || status === "paid";
  // Given up, or not claimed for you: said in the warning colour.
  const flag = !cooking && status !== "skipped" && status !== "taken" && status !== "open";
  // The menu, or what became of the night that week; then who's booked, or why.
  const title = cooking ? cooking.menu || "No menu yet"
    : status === "skipped" ? "Skipping this week"
    : status === "replacing" ? "Given up"
    : status === "taken" ? `${cap(cook)} ${cook.includes(" and ") ? "are" : "is"} cooking`
    : status === "open" ? "Not claimed yet"
    : "Not claimed";
  const line = cooking ? (booked.length ? `${cap(joinAnd(booked))} booked.` : "Nobody booked yet.")
    : status === "replacing" ? (from === uid ? "" : `${cap(householdOf(group, from ?? ""))} gave it up.`)
    : status === "skipped" || status === "taken" || status === "open" ? ""
    : `${cap(nightReason(group, status, date))}.`;
  return (
    <li className={cooking ? "uw-night" : "uw-night off"}>
      <span className="uw-date" aria-hidden="true"><small>{fmtDay(date, { month: "short" })}</small><span className="tnum">{dayOfMonth(date)}</span></span>
      <div className="col" style={{ minWidth: 0 }}>
        <b className={"uw-ttl" + (cooking && !cooking.menu ? " tbd" : flag ? " warn" : "")}>
          <span className="sr">{`${dayLabel(date)}${cooking ? ", you’re cooking" : ""}: `}</span>{title}
        </b>
        {line && <span className="tiny">{line}</span>}
      </div>
      {cooking && confirm ? (
        <div className="banner wait" role="group" aria-label={`Confirm skipping ${dayLabel(date)}`} style={{ gridColumn: "1 / -1" }}>
          <Icon name="info" size={20} />
          <span>
            {`Skip ${dayLabel(date)}? `}
            {booked.length ? `${cap(joinAnd(booked))} ${booked.length === 1 && !booked[0]?.includes(" and ") ? "is" : "are"} booked, so you’re off it straight away and it asks for a replacement cook: anyone in the group can take it over, and every booking stays. ` : ""}
            {cooking.menu ? "Its menu goes too. " : ""}
            {lost.length && !plan?.gap ? `You’re also taken off ${joinAnd(lost.map(dayLabel))}, since cooking was your cover that week. ` : ""}
            {plan && choice?.key === "go" && !plan.gap ? `${spotNote(group, plan, cooking).trim()} ` : ""}
            Your usual night carries on the week after.
          </span>
          {plan && <KeepCover group={group} me={me} plan={plan} value={choice?.key ?? ""} disabled={busy} onChange={(k) => { setKeep(k); setErr(""); }} />}
          <div className="acts">
            <button type="button" className="btn primary mini" disabled={busy || (!!choice && !choice.fields)} onClick={() => void skip(true)}>{busy ? "Skipping…" : choice?.label ?? "Skip it"}</button>
            <button type="button" className="btn soft mini" disabled={busy} onClick={close}>Keep it</button>
          </div>
        </div>
      ) : (cooking || status === "skipped" || status === "replacing" || unclaimed) && (
        <div className="acts">
          {cooking && (
            <>
              <button type="button" className="btn soft mini" disabled={busy} onClick={() => onCook(date)}>{cooking.menu ? "Edit" : "Add the menu"}</button>
              {cooking.planned && <button type="button" className="btn ghost mini" disabled={busy} onClick={() => setConfirm(true)}>Skip this week</button>}
            </>
          )}
          {status === "skipped" && (
            <button type="button" className="btn soft mini" disabled={busy} onClick={() => void skip(false)}>{busy ? "Saving…" : "Cook after all"}</button>
          )}
          {status === "replacing" && (
            <button type="button" className="btn soft mini" onClick={() => onCook(date)}>{from === uid ? "Cook it after all" : "Take it over"}</button>
          )}
          {unclaimed && (
            <button type="button" className="btn soft mini" onClick={() => onCook(date)}>Cook it myself</button>
          )}
        </div>
      )}
      {err && <p className="err" role="alert" style={{ gridColumn: "1 / -1" }}>{err}</p>}
    </li>
  );
}

/** Your usual week, in People: an invitation until you save one, then each coming week and anything not booked. */
export function UsualWeekCard({ group, userId, act, onPlan, onCook }: {
  group: GroupState; userId: string; act: Act; onPlan: () => void; onCook: (date: string) => void;
}) {
  const me = memberOf(group, userId);
  if (!me) return null;
  const plan = me.plan;
  const today = todayIn(group);
  if (!plan?.cook && !plan?.join) {
    return (
      <section className="card stitch" aria-labelledby="usual-h">
        <div className="row">
          <span className="tile uw-badge" aria-hidden="true"><Icon name="refresh" size={22} /></span>
          <div className="col grow" style={{ gap: 2 }}>
            <span className="kicker" id="usual-h">your usual week</span>
            <span className="h2">Same night, every week</span>
          </div>
        </div>
        <button type="button" className="btn soft wide" onClick={onPlan}>Set up your usual week</button>
      </section>
    );
  }
  const c = plan.cook, j = plan.join;
  const off = !!c && !group.nights.includes(c.night);
  // Coming dinners on it, claimed before it stopped being a dinner night: they stay, bookings and all.
  const claimed = c && off ? group.dinners.filter((d) => d.cookId === userId && d.date >= today && weekdayOf(d.date) === c.night).map((d) => d.date).sort() : [];
  const notBooked = j ? group.dinners.filter((d) => inPlanReach(d.date, today)).sort(byDate)
    .map((d) => ({ d, s: autoPlate(group, userId, d, today) })).filter(({ s }) => missed(s)) : [];
  return (
    <section className="card stitch" aria-labelledby="usual-h" style={c ? nightVars(c.night, today) : undefined}>
      <div className="row">
        <span className="tile uw-badge" aria-hidden="true"><Icon name="refresh" size={22} /></span>
        <div className="col grow" style={{ gap: 2 }}>
          <span className="kicker" id="usual-h">your usual week</span>
          <span className="h2">{c ? `You cook ${DAY_LONG[c.night]}s` : "No usual cooking night"}</span>
        </div>
        <button type="button" className="btn soft mini" onClick={onPlan}>Change</button>
      </div>
      {j && <span className="sub">{joinLine(group, me, j)}</span>}
      {c && off && (
        <p className="tiny warn">
          {`${DAY_LONG[c.night]} isn’t one of the group’s dinner nights any more.`}
          {claimed.length ? ` ${joinAnd(claimed.map(dayLabel))} ${claimed.length === 1 ? "stays yours" : "stay yours"}.` : ""}
          {" Pick another."}
        </p>
      )}
      {c && !off && (
        <ul className="uw-weeks">
          {planDates(c.night, today).map((date) => <NightRow key={date} group={group} me={me} date={date} act={act} onCook={onCook} />)}
        </ul>
      )}
      {notBooked.length > 0 && j && (
        <p className="tiny warn">
          {`Not booked automatically: ${joinAnd(notBooked.map(({ d, s }) => `${dayLabel(d.date)} (${plateWords(s, eatOn(j, d.date), j.dinerIds.length === 2)})`))}.`}
        </p>
      )}
    </section>
  );
}

/**
 * Your usual week on one dinner night. An open night says you'll be booked in when someone cooks, the way you eat that
 * night of the week, with "Not this one"; or that it's a night of the week you skip. A dinner says you were booked or
 * skipped automatically, or why you weren't. Nothing when you don't join automatically.
 */
export function AutoNote({ group, userId, day, act }: { group: GroupState; userId: string; day: string; act: Act }) {
  const notify = useToast();
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const me = memberOf(group, userId);
  const j = me?.plan?.join;
  const today = todayIn(group);
  const meal = dinnerOn(group, day);
  if (!me || !j || day < today) return null;
  const mode = eatOn(j, day);
  if (!meal) {
    if (!inPlanReach(day, today) || requestOf(group, userId, day)) return null;
    // A night of the week they skip has nothing to switch here: it's changed in their usual week.
    if (mode === "skip") return <p className="tiny">{`You skip ${DAY_LONG[weekdayOf(day)]}s in your usual week.`}</p>;
    const off = !!me.plan?.skipDates?.includes(day);
    const toggle = async () => {
      if (busy) return;
      setBusy(true);
      setErr("");
      try {
        await act("plan.skipDay", { groupId: group.id, date: day, skip: !off });
        notify(off ? "You’ll be booked in there when someone cooks." : "You won’t be booked in there automatically.");
      } catch (e) {
        setErr(failure(e, "That didn’t save. Please try again."));
      } finally {
        setBusy(false);
      }
    };
    return (
      <div className="autonote">
        {/* A cook is booked in whatever their week's cover (see needsCover); anyone else only when covered. */}
        <span className="tiny">{off ? "You won’t be booked in." : `You’ll be booked in ${how(mode)}${needsCover(me) ? ", if you’re covered" : ""}.`}</span>
        <button type="button" className="btn ghost mini" disabled={busy} onClick={() => void toggle()}>{busy ? "Saving…" : off ? "Join after all" : "Not this one"}</button>
        {err && <p className="err" role="alert">{err}</p>}
      </div>
    );
  }
  const s = autoPlate(group, userId, meal, today);
  if (s === "joined") return <p className="tiny">Booked automatically from your usual week.</p>;
  if (s === "skipped") return <p className="tiny">Skipped, as your usual week says.</p>;
  if (missed(s)) return <p className="tiny warn">{`Not booked automatically: ${plateWords(s, mode, j.dinerIds.length === 2)}.`}</p>;
  return null;
}

/* ---------- setting it up ---------- */

type Night = number | "none" | null;
/** `eats`: how you'll eat on each night of the week, by its number (0 = Monday); a night with none isn't chosen yet. */
type Draft = {
  night: Night; time: string; pickupTime: string; allowTable: boolean; allowPickup: boolean; seats: string;
  joinOn: boolean; eats: Partial<Record<number, JoinMode>>; pick: string[] | null;
};
const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;
const EATS: { value: JoinMode; label: string }[] = [{ value: "table", label: "Eat together" }, { value: "pickup", label: "Pick up" }, { value: "skip", label: "Skip" }];

/**
 * The nights of the week a draft chooses how to eat on. `rows`: each of the group's dinner nights but the one it cooks,
 * Monday first. `chosen`: the same, or with no such night (the group's only night is the one it cooks) that night
 * standing in, for any dinner that turns up on another.
 */
function eatNights(group: GroupState, night: Night): { rows: number[]; chosen: number[] } {
  const rows = [...group.nights].sort((a, b) => a - b).filter((x) => x !== night);
  return { rows, chosen: rows.length ? rows : [typeof night === "number" ? night : 0] };
}
/**
 * How a draft joins other dinners, as it's sent: `mode` is how most of its nights eat (as saved, when it's even), and
 * `byDay` each night that eats another way. Null until every night has a choice, one of them to eat, and someone comes.
 */
function joinOf(group: GroupState, d: Draft, was: JoinPlan | undefined): JoinPlan | null {
  const { rows, chosen } = eatNights(group, d.night);
  const count = (mode: JoinMode) => chosen.filter((x) => d.eats[x] === mode).length;
  const table = count("table"), pickup = count("pickup");
  if (!d.pick?.length || chosen.some((x) => !d.eats[x]) || !(table + pickup)) return null;
  const mode: Mode = table === pickup ? was?.mode ?? "table" : table > pickup ? "table" : "pickup";
  const byDay: NonNullable<JoinPlan["byDay"]> = {};
  for (const x of rows) if (d.eats[x] !== mode) byDay[x] = d.eats[x];
  return { dinerIds: d.pick, mode, ...(Object.keys(byDay).length ? { byDay } : {}) };
}
/** Whether two ways of joining come to the same on `nights`: the same people, eating the same way each night. */
function sameJoin(a: JoinPlan | null, b: JoinPlan | null, nights: number[]): boolean {
  if (!a || !b) return a === b;
  return JSON.stringify(a.dinerIds) === JSON.stringify(b.dinerIds) && nights.every((x) => joinMode(a, x) === joinMode(b, x));
}

function initial(group: GroupState, me: Member): Draft {
  const plan = me.plan, c = plan?.cook, j = plan?.join;
  // A new usual night starts from the last dinner you cooked here, or the cooking form's own defaults.
  const last = group.dinners.filter((d) => d.cookId === me.userId).sort((a, b) => b.date.localeCompare(a.date))[0];
  return {
    night: c ? (group.nights.includes(c.night) ? c.night : null) : plan ? "none" : null,
    time: c?.time ?? last?.time ?? "19:00",
    pickupTime: c?.pickupTime ?? last?.pickupTime ?? "19:15",
    allowTable: c?.allowTable ?? last?.allowTable ?? true,
    allowPickup: c?.allowPickup ?? last?.allowPickup ?? true,
    seats: String(c?.seats ?? last?.seats ?? Math.min(100, Math.max(2, group.maxDiners))),
    // Joining automatically starts switched on, but how you eat and who comes are always your own choice.
    joinOn: plan ? !!j : true,
    eats: j ? Object.fromEntries(Array.from({ length: 7 }, (_, x) => [x, joinMode(j, x)])) : {},
    pick: j?.dinerIds ?? (me.diners.length === 1 ? me.diners.map((d) => d.id) : null),
  };
}
function hintFor(group: GroupState, d: Draft, n: number): string {
  if (d.night === null) return "Pick the night you cook.";
  if (typeof d.night === "number") {
    const seats = Number(d.seats);
    if (!d.allowTable && !d.allowPickup) return "Turn on eating together, pickup, or both.";
    if (!TIME.test(d.time) || !TIME.test(d.pickupTime)) return "Set a dinner time and a pickup time.";
    if (!Number.isInteger(seats) || seats < n || seats > 100) return `Seats must be a whole number from ${n} to 100.`;
  }
  if (d.joinOn) {
    const eats = eatNights(group, d.night).chosen.map((x) => d.eats[x]);
    if (eats.some((e) => !e) || !d.pick?.length) return n === 2 ? "Choose how you’ll eat and who’s coming." : "Choose how you’ll eat.";
    // Skipping every night joins nothing: that's the switch above.
    if (eats.every((e) => e === "skip")) return "Pick a night to eat, or turn joining off.";
  }
  return "";
}

/** What saving would do over the coming weeks, worked out on a copy by the server's own rules. */
function Preview({ group, next, me }: { group: GroupState; next: GroupState; me: Member }) {
  const today = todayIn(group);
  const uid = me.userId;
  const plan = memberOf(next, uid)?.plan;
  const after = new Map(next.dinners.map((d) => [d.id, d]));
  const cooking = next.dinners.filter((d) => d.cookId === uid && d.planned && d.date > today).sort(byDate);
  const fresh = cooking.filter((d) => !group.dinners.some((x) => x.id === d.id) && !d.menu);
  const gone = group.dinners.filter((d) => d.cookId === uid && d.date > today && !after.has(d.id)).map((d) => d.date).sort();
  const kept = group.dinners.filter((d) => d.cookId === uid && d.planned && d.date > today && after.has(d.id) && !after.get(d.id)?.planned).map((d) => d.date).sort();
  const unclaimed = plan?.cook ? planDates(plan.cook.night, today).map((date) => ({ date, s: regularNight(next, uid, date) })).filter((x) => x.s !== "cooking" && x.s !== "open") : [];
  const reach = next.dinners.filter((d) => inPlanReach(d.date, today)).sort(byDate);
  // Each way of eating has its own line, where nights differ.
  const joined = (mode: Mode) => reach.filter((d) => d.rsvps[uid]?.auto && d.rsvps[uid]?.mode === mode).map((d) => d.date);
  const j = plan?.join;
  const notBooked = j ? reach.map((d) => ({ d, s: autoPlate(next, uid, d, today) })).filter(({ s }) => missed(s)) : [];
  const lost = platesLost(group, uid, next);
  const dates = (list: string[]) => (list.length > 6 ? `${list.length} dinners, ${dayLabel(list[0] ?? "")} to ${dayLabel(list[list.length - 1] ?? "")}` : joinAnd(list.map(dayLabel)));

  const lines: string[] = [];
  if (cooking.length) {
    lines.push(`You cook ${joinAnd(cooking.map((d) => dayLabel(d.date)))}, then every ${DAY_LONG[plan?.cook?.night ?? 0]} after, ${PLAN_WEEKS} weeks ahead.`
      + (fresh.length ? ` ${fresh.length === 1 ? "It starts" : "They start"} with no menu: add each one when you know it.` : ""));
  }
  if (unclaimed.length) lines.push(`Not yours: ${joinAnd(unclaimed.map((x) => `${dayLabel(x.date)} (${nightReason(next, x.s, x.date)})`))}.`);
  if (gone.length) lines.push(`${dates(gone)} ${gone.length === 1 ? "is" : "are"} taken off: nobody had booked ${gone.length === 1 ? "it" : "them"} or seen a menu.`);
  if (kept.length) lines.push(`${dates(kept)} ${kept.length === 1 ? "stays as an ordinary dinner" : "stay as ordinary dinners"} you cook, since people are booked or you gave a menu. Give one up from the night if you need to.`);
  for (const mode of ["table", "pickup"] as const) {
    if (j && joined(mode).length) lines.push(`You’re booked into ${dates(joined(mode))} ${how(mode)}${whoOf(me, j.dinerIds)}.`);
  }
  if (j && notBooked.length) lines.push(`Not booked: ${joinAnd(notBooked.map(({ d, s }) => `${dayLabel(d.date)} (${plateWords(s, eatOn(j, d.date), j.dinerIds.length === 2)})`))}.`);
  if (lost.length) lines.push(`Plates let go: ${dates(lost)}.`);
  // Weeks your ongoing paid spot takes over once nothing else covers them, as it does every such week.
  const spotted = planWeeks(today).filter((w) => spotWeek(next, uid, w, today) === "spot" && spotWeek(group, uid, w, today) !== "spot");
  if (spotted.length) lines.push(`Your ongoing ${group.weeklyPrice ? "paid" : "free"} spot covers the ${spotted.length === 1 ? "week" : "weeks"} of ${joinAnd(spotted.map((w) => dayLabel(w)))} instead.`);
  if (!lines.length) lines.push(`Nothing changes in the next ${PLAN_WEEKS} weeks.`);
  return (
    <div className="well" aria-live="polite">
      <span className="kicker">when you save</span>
      <ul className="facts">{lines.map((l) => <li key={l}><Icon name="check" size={14} stroke={2.6} /><span>{l}</span></li>)}</ul>
    </div>
  );
}

/**
 * Set up, change or stop your usual week. The night you cook is claimed every week with your settings at your cook
 * location; joining automatically books you into other dinners whenever you're covered, each of the group's dinner
 * nights the way you choose for it: together, picking up, or not that night. Every save is previewed.
 */
export function PlanSheet({ group, userId, act, onClose, onAddLocation }: {
  group: GroupState; userId: string; act: Act; onClose: () => void; onAddLocation: () => void;
}) {
  const notify = useToast();
  const id = useId();
  const me = memberOf(group, userId);
  const [draft, setDraft] = useState<Draft | null>(() => (me ? initial(group, me) : null));
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  if (!me || !draft) return null;
  const n = me.diners.length;
  const two = n === 2;
  const plan = me.plan;
  const place = getCookLocation(group, userId);
  const today = todayIn(group);
  const nights = [...group.nights].sort((a, b) => a - b);
  const taken = new Map(group.members.filter((m) => m.userId !== userId && m.plan?.cook).map((m) => [m.plan?.cook?.night ?? -1, householdOf(group, m.userId)]));
  const set = <K extends keyof Draft>(key: K, value: Draft[K]) => { setDraft({ ...draft, [key]: value }); setErr(""); };
  // The first way of eating chosen goes for every night with none yet, so one tap sets the week; each night is then its own.
  const setEat = (x: number, mode: JoinMode) => {
    const eats = { ...draft.eats, [x]: mode };
    if (mode !== "skip") for (const other of nights) eats[other] ??= mode;
    set("eats", eats);
  };

  const hint = hintFor(group, draft, n);
  const night = draft.night;
  const { rows, chosen } = eatNights(group, night);
  const fields = hint ? null : {
    cook: typeof night === "number" ? { night, time: draft.time, pickupTime: draft.pickupTime, allowTable: draft.allowTable, allowPickup: draft.allowPickup, seats: Number(draft.seats) } : null,
    join: draft.joinOn ? joinOf(group, draft, plan?.join) : null,
  };
  // Nothing to save while it comes to what's kept: the same cooking night, the same people, the same way each night.
  const same = !!fields && JSON.stringify(fields.cook) === JSON.stringify(plan?.cook ?? null) && sameJoin(fields.join, plan?.join ?? null, chosen);
  const tried = fields && !same ? tryChange(group, me, "plan.save", fields) : null;
  const stopping = !!fields && !fields.cook && !fields.join;

  async function save() {
    if (busy || !fields || same || tried?.problem) return;
    setBusy(true);
    setErr("");
    try {
      await act("plan.save", { groupId: group.id, ...fields });
      notify(stopping ? "Usual week stopped. You plan each week yourself again." : "Usual week saved. It repeats every week.");
      onClose();
    } catch (e) {
      setErr(failure(e, "That didn’t save. Please try again."));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="form" aria-busy={busy}>
      <fieldset className="field">
        <legend className="kicker">the night you cook</legend>
        <div className="wrap">
          {nights.map((x) => {
            const who = taken.get(x);
            return (
              <button key={x} type="button" className={night === x ? "chip on" : "chip"} aria-pressed={night === x} disabled={busy || !!who}
                title={who ? `${cap(who)}’s usual night` : undefined} onClick={() => set("night", x)}>{DAY_SHORT[x]}</button>
            );
          })}
          <button type="button" className={night === "none" ? "chip on" : "chip"} aria-pressed={night === "none"} disabled={busy} onClick={() => set("night", "none")}>No usual night</button>
        </div>
        {taken.size > 0 && <span className="tiny">{`${cap(joinAnd([...taken].map(([x, who]) => `${DAY_LONG[x]} is ${who}’s`)))}.`}</span>}
      </fieldset>

      {typeof night === "number" && (
        <div className="well">
          <span className="kicker">every {DAY_LONG[night]}</span>
          {place
            ? <p className="sub">At {place.name}.</p>
            : <p className="err">Add your cook location first, so everyone knows where dinner is. <button type="button" className="linkbtn" onClick={onAddLocation}>Add it</button></p>}
          <div className="wrap" role="group" aria-label="How people get dinner">
            <button type="button" className={draft.allowTable ? "chip on" : "chip"} aria-pressed={draft.allowTable} disabled={busy}
              onClick={() => set("allowTable", !draft.allowTable)}><Icon name="plate" size={14} stroke={2.4} /> Eat together</button>
            <button type="button" className={draft.allowPickup ? "chip on" : "chip"} aria-pressed={draft.allowPickup} disabled={busy}
              onClick={() => set("allowPickup", !draft.allowPickup)}><Icon name="box" size={14} stroke={2.4} /> Pickup</button>
          </div>
          <div className="two">
            <div className="field">
              <label className="kicker" htmlFor={`${id}-time`}>dinner at</label>
              <input id={`${id}-time`} className="input" type="time" value={draft.time} disabled={busy} onChange={(e) => set("time", e.target.value)} />
            </div>
            <div className="field">
              <label className="kicker" htmlFor={`${id}-pick`}>pickup from</label>
              <input id={`${id}-pick`} className="input" type="time" value={draft.pickupTime} disabled={busy} onChange={(e) => set("pickupTime", e.target.value)} />
            </div>
          </div>
          <div className="field">
            <label className="kicker" htmlFor={`${id}-seats`}>seats at the table</label>
            <input id={`${id}-seats`} className="input tnum" type="number" inputMode="numeric" min={n} max={100} step={1} value={draft.seats} disabled={busy}
              style={{ maxWidth: 120 }} onChange={(e) => set("seats", e.target.value)} />
          </div>
        </div>
      )}

      <label className="switchrow">
        <b>Join other dinners automatically</b>
        <input type="checkbox" role="switch" checked={draft.joinOn} disabled={busy} onChange={(e) => set("joinOn", e.target.checked)} />
      </label>
      {draft.joinOn && (
        <>
          <div className="field">
            <span className="kicker">how you’ll eat</span>
            {rows.length ? (
              // A compartment for each dinner night: how you'll eat there, and the night you cook as just that.
              <ul className="uw-eats">
                {nights.map((x) => {
                  const eat = draft.eats[x];
                  return x === night ? (
                    <li key={x} className="uw-eat cook" style={nightVars(x, today)}>
                      <span className="uw-day">{DAY_SHORT[x]}</span>
                      <span className="uw-cook"><Icon name="bowl" size={16} stroke={2.3} />You cook</span>
                    </li>
                  ) : (
                    <li key={x} className={"uw-eat" + (eat === "skip" ? " skip" : eat ? " on" : "")} style={nightVars(x, today)}>
                      <span className="uw-day" aria-hidden="true">{DAY_SHORT[x]}</span>
                      <Seg label={`How you’ll eat on ${DAY_LONG[x]}s`} value={eat ?? null} disabled={busy} options={EATS} onChange={(m) => setEat(x, m)} />
                    </li>
                  );
                })}
              </ul>
            ) : (
              <Seg label="How you’ll eat at other dinners" value={draft.eats[chosen[0] ?? 0] ?? null} disabled={busy}
                options={EATS.filter((o) => o.value !== "skip")} onChange={(m) => setEat(chosen[0] ?? 0, m)} />
            )}
          </div>
          {two && (
            <div className="field">
              <span className="kicker">who’s coming</span>
              <Seg label="Who’s booked in automatically" value={!draft.pick ? null : draft.pick.length === 2 ? "both" : draft.pick[0] ?? null} disabled={busy}
                options={[{ value: "both", label: "Both of you" }, ...me.diners.map((d) => ({ value: d.id, label: firstName(d.name) }))]}
                onChange={(v) => set("pick", v === "both" ? me.diners.map((d) => d.id) : [v])} />
            </div>
          )}
        </>
      )}

      {hint && <span className="tiny">{hint}</span>}
      {tried?.next && <Preview group={group} next={tried.next} me={me} />}
      {tried?.problem && <p className="err" role="alert">{tried.problem}</p>}
      {err && <p className="err" role="alert">{err}</p>}
      <div className="col" style={{ gap: 10 }}>
        <button type="button" className="btn primary wide" disabled={busy || !fields || same || !!tried?.problem} onClick={() => void save()}>
          {busy ? "Saving…" : same ? (plan ? "That’s your usual week" : "Pick your usual week") : stopping ? "Stop your usual week" : plan ? "Save changes" : "Save your usual week"}
        </button>
        <button type="button" className="btn ghost wide" onClick={onClose}>Cancel</button>
      </div>
    </div>
  );
}

export default PlanSheet;
