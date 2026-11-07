"use client";

import { useId, useState } from "react";
import type { GroupState, Member, RSVP } from "../lib/types";
import type { Act } from "../lib/use-chow";
import { ChowError, changeGroup } from "../lib/domain";
import { cookCredit, monday, owedIn, pickedTurns, weekCooks, weekPayOf } from "../lib/calculations";
import { needsCover } from "../lib/joining";
import { Icon } from "./icons";
import { Seg, Simmer, money, useToast } from "./ui";
import { cap, covered as coverOf, dayName, dinnerOn, failure, firstName, householdOf, joinAnd, londonToday, memberOf, owedFor, owedRuleText, requestOf, seatsFor, weekPhrase } from "./kit";

type Mode = Exclude<RSVP["mode"], "skip">;
/** In the cook picker: whoever cooks a day nobody has claimed yet, once someone does. */
const WHOEVER = "whoever";

/** What a change would do, run through the server's own rules on a copy. The server checks again when it's sent. */
function attempt(group: GroupState, me: Member, action: "day.request" | "day.withdraw", fields: Record<string, unknown>) {
  try {
    return { next: changeGroup(group, me.userId, me, action, { groupId: group.id, ...fields }), problem: "" };
  } catch (e) {
    return { next: null, problem: e instanceof ChowError ? e.message : "" };
  }
}
const pendingIn = (group: GroupState, uid: string, week: string) => owedFor(group, uid, week).filter((t) => t.status === "pending").length;
/** What covers `uid` in `week` now, in words, leaving out nights owed for `date` itself: "your cooking and your paid spot". */
function coverWords(group: GroupState, uid: string, week: string, date: string): string {
  const spots = group.paidSpots[week]?.[uid] || 0;
  const owed = owedIn(group, uid, week).filter((t) => !(t.status === "pending" && t.date === date)).length;
  const wp = weekPayOf(group, uid, week);
  return joinAnd([
    cookCredit(group, uid, week) ? "your cooking" : "",
    spots ? `your ${group.weeklyPrice ? "paid" : "free"} ${spots === 2 ? "spots" : "spot"}` : "",
    owed ? `your owed ${owed === 1 ? "night" : "nights"}` : "",
    wp ? "an earlier payment" : "",
  ].filter(Boolean));
}

/**
 * Pick a dinner night and owe a night for it, to the cook you choose: anyone cooking that week. Nobody cooking that day
 * yet: anyone in the group can claim it, and you're booked in just as you asked, owing the cook you chose, or whoever
 * claims it. Someone cooking already: you book them, owing them or another of that week's cooks.
 * How you eat, who comes and who you owe are always your explicit choice. Already covered that week, you ask on that
 * cover with nothing new to owe, as it says from the start; a couple covered for one of them is never told both are.
 * A household taking part as a cook never owes for it: it books, or asks for a cook, as it is (see needsCover).
 */
export function DayRequest({ group, userId, date, act, onClose }: {
  group: GroupState; userId: string; date: string; act: Act; onClose: () => void;
}) {
  const notify = useToast();
  const id = useId();
  const me = memberOf(group, userId);
  const meal = dinnerOn(group, date);
  const asked = requestOf(group, userId, date);
  // The night already owed for this day, if any, and who it's owed to.
  const savedTurn = pickedTurns(group, userId, date)[0];
  const [mode, setMode] = useState<Mode | null>(asked?.mode ?? null);
  const [pick, setPick] = useState<string[] | null>(asked?.dinerIds ?? null);
  // Who you'd owe. A request opens on its own choice, a dinner on its cook (the button that led here named them), and
  // a day nobody has claimed on whoever cooks it only when there's no other cook that week to choose.
  const [owe, setOwe] = useState(() => (savedTurn?.chosen && savedTurn.toUserId ? savedTurn.toUserId
    : asked ? WHOEVER : meal ? meal.cookId : weekCooks(group, userId, monday(date)).length ? "" : WHOEVER));
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState<"" | "save" | "withdraw">("");
  const [err, setErr] = useState("");
  if (!me) return null;

  const day = dayName(date);
  const week = monday(date);
  const phrase = weekPhrase(week);
  const diners = me.diners;
  const two = diners.length === 2;
  const booked = meal?.rsvps[userId];
  const stop = date < londonToday() ? "That day has passed, so it can’t be asked for any more."
    : meal?.cookId === userId ? `You’re cooking ${day}.`
    : booked && booked.mode !== "skip" ? `You’re already booked for ${day}. Change your plan from the dinner.`
    : meal?.replacing ? `${day}’s cook gave it up, and nobody’s cooking it yet. Book once someone takes it over, or take it over yourself.`
    : "";
  if (stop) {
    return (
      <div className="form">
        <div className="row" style={{ alignItems: "flex-start" }}><Simmer size={48} /><p className="sub">{stop}</p></div>
        <button type="button" className="btn primary wide" onClick={onClose}>Close</button>
      </div>
    );
  }

  const cook = meal ? householdOf(group, meal.cookId) : "";
  // A cook asks on their role alone, with nothing to owe.
  const asCook = !needsCover(me);
  // Anyone else cooking that week can be owed. `null`: whoever cooks a day nobody has claimed. `undefined`: not chosen yet.
  const cooks = weekCooks(group, userId, week);
  const owedTo = owe === WHOEVER && !meal ? null : cooks.includes(owe) ? owe : undefined;
  const toName = owedTo ? householdOf(group, owedTo) : `whoever cooks ${day}`;
  // One diner is the only choice there is. A couple says who's coming; nothing is picked for them.
  const ids = two ? pick : diners.map((d) => d.id);
  const ready = !!mode && !!ids?.length;
  const savedTo = savedTurn ? (savedTurn.chosen ? savedTurn.toUserId : null) : undefined;
  const same = !!asked && !!ids && asked.mode === mode && asked.dinerIds.length === ids.length && asked.dinerIds.every((d) => ids.includes(d))
    && (savedTo === undefined || owedTo === savedTo);
  const tried = ready ? attempt(group, me, "day.request", { date, mode, dinerIds: ids, owedTo: owedTo ?? null }) : null;
  const owing = tried?.next ? pickedTurns(tried.next, userId, date).length : 0;
  // A night to owe, and nobody chosen to owe it to yet.
  const choosing = owing > 0 && owedTo === undefined;
  const willOwe = tried?.next ? owing > 0 : coverOf(group, userId, week) < (ids?.length ?? 1);
  const coversAll = tried?.next ? coverOf(tried.next, userId, week) >= diners.length : false;
  const they = owedTo ? toName : "they";

  const free = meal ? seatsFor(group, meal, userId) : Infinity;
  const modes: { value: Mode; label: string; disabled?: boolean }[] = [];
  if (!meal || meal.allowTable) modes.push({ value: "table", label: free <= 0 ? "Table full" : "Eat together", disabled: free <= 0 });
  if (!meal || meal.allowPickup) modes.push({ value: "pickup", label: "Pick up" });

  // Before anything is chosen, what asking for one of you or all of you would owe with the cover you have now, by the
  // server's own rules on a copy, so what's said up front is true. Pickup when it's offered, so seats don't come into
  // it. Nothing is picked or saved by it.
  const have = coverOf(group, userId, week);
  const probe = modes.find((o) => o.value === "pickup")?.value ?? modes.find((o) => !o.disabled)?.value;
  const owesFor = (k: number) => {
    const t = probe ? attempt(group, me, "day.request", { date, mode: probe, dinerIds: diners.slice(0, k).map((d) => d.id), owedTo: null }) : null;
    return t?.next ? { owing: pickedTurns(t.next, userId, date).length, problem: "" } : { owing: Math.max(0, k - have), problem: t?.problem ?? "" };
  };
  const all = owesFor(diners.length);
  // Everyone covered already, or, for a couple, only one of you: never said to cover both when it doesn't.
  const covered = all.owing === 0;
  const partly = two && !covered && owesFor(1).owing === 0;
  const by = covered || partly ? coverWords(group, userId, week, date) : "";
  const byWords = by ? ` by ${by}` : "";
  const booking = meal ? "" : " You’re booked in as soon as someone cooks.";

  const plan = asCook ? (!tried || tried.next ? `You take part as a cook, so there’s nothing to owe.${booking}` : "")
    : !tried
    ? covered ? `You’re${two ? " both" : ""} already covered ${phrase}${byWords}, so there’s nothing new to owe.${booking}`
      : partly ? `One of you is covered ${phrase}${byWords}, so asking for one of you owes nothing new. ${all.problem || "Asking for both of you means owing a night for the other."}`
      : owedRuleText(group.contributionRule, diners.length)
    : !tried.next ? ""
    : choosing ? "You’d owe a night for this, with no money now. Choose who below."
    : owing ? `You’ll owe ${toName} ${owing === 2 ? "two nights" : "a night"}, with no money now. That covers ${coversAll ? (two ? (partly ? "the other one of you, so you’re both covered" : "both of you") : "you") : "one of you"} for every dinner ${phrase}. Later, ${they} can ask you to cover ${owing === 2 ? "two" : "one"} of their cooking nights; you can accept or decline.`
    : `${two ? (coversAll ? "You’re both" : "One of you is") : "You’re"} already covered ${phrase}, so there’s nothing new to owe.${booking}`;
  const others = meal ? (cooks.length > 1 ? `, or another cook ${phrase}` : "") : cooks.length ? `, or a cook you choose from ${phrase}` : "";
  const intro = asCook
    ? meal ? `${cap(cook)} ${cook.includes(" and ") ? "are" : "is"} cooking ${meal.menu || "dinner"}. You take part as a cook, so book it as you are.`
      : `Nobody’s cooking ${day} yet. Say how you’d eat${two ? " and who’s coming" : ""}, and ask for a cook. You take part as a cook, so there’s nothing to owe.`
    : meal
    ? `${cap(cook)} ${cook.includes(" and ") ? "are" : "is"} cooking ${meal.menu || "dinner"}. ${covered ? `Book it on the cover you already have ${phrase}.`
      : partly && !all.problem ? `Your cover ${phrase} takes in one of you. To bring both, owe a night for the other: to ${cook}${others}.`
      : partly ? `Book one of you on the cover you already have ${phrase}.`
      : `Owe a night and eat with them: to ${cook}${others}.`}`
    : `Nobody’s cooking ${day} yet. ${covered ? `Say how you’d eat${two ? " and who’s coming" : ""}, and ask for a cook on the cover you already have ${phrase}.`
      : partly && !all.problem ? `Say how you’d eat and who’s coming. Your cover ${phrase} takes in one of you; for both, owe a night for the other: to whoever volunteers to cook it${others}.`
      : partly ? `Say how you’d eat, and ask for a cook for one of you on the cover you already have ${phrase}.`
      : `Say how you’d eat and owe a night: to whoever volunteers to cook it${others}.`}`;

  // Withdrawing releases the night owed for this day; say whether it goes, or stays for the week's other dinners.
  const out = confirm && asked ? attempt(group, me, "day.withdraw", { date }) : null;
  const leaving = !savedTurn || !out?.next ? ""
    : pendingIn(out.next, userId, week) < pendingIn(group, userId, week) ? " The night you’d owe for it goes too."
    : savedTurn.chosen && savedTurn.toUserId ? ` Your owed night stays with ${householdOf(group, savedTurn.toUserId)}, since your other dinners this week rely on it.`
    : " Your owed night stays, since your other dinners this week rely on it. It goes to the cook of your first dinner that week.";

  async function save() {
    if (busy || !ready || same || choosing || tried?.problem) return;
    setBusy("save");
    setErr("");
    try {
      await act("day.request", { groupId: group.id, date, mode, dinerIds: ids, owedTo: owedTo ?? null });
      notify(meal ? `You’re booked for ${day}${owing ? ` and owe ${toName} a night` : ""}.`
        : !owing ? `Asked for ${day}. You’re booked in as soon as someone cooks.`
        : owedTo ? `Asked for ${day}. You’ll owe ${toName} a night.` : `Asked for ${day}. Whoever cooks it, you’ll owe them a night.`);
      onClose();
    } catch (e) {
      setErr(failure(e, "That didn’t save. Please try again."));
    } finally {
      setBusy("");
    }
  }
  async function withdraw() {
    if (busy) return;
    setBusy("withdraw");
    setErr("");
    try {
      await act("day.withdraw", { groupId: group.id, date });
      notify(`Request for ${day} withdrawn.`);
      onClose();
    } catch (e) {
      setErr(failure(e, "That didn’t save. Please try again."));
    } finally {
      setBusy("");
    }
  }

  return (
    <div className="form" aria-busy={!!busy}>
      <p className="sub">{intro}</p>
      <div className="field">
        <span className="kicker">how you’ll eat</span>
        <Seg label={`How you’ll eat on ${day}`} value={mode} options={modes} disabled={!!busy}
          onChange={(m) => { setMode(m); setErr(""); }} />
      </div>
      {two && (
        <div className="field">
          <span className="kicker">who’s coming</span>
          <Seg label={`Who’s eating on ${day}`} value={!pick ? null : pick.length === 2 ? "both" : pick[0] ?? null} disabled={!!busy}
            options={[{ value: "both", label: "Both of you" }, ...diners.map((d) => ({ value: d.id, label: firstName(d.name) }))]}
            onChange={(v) => { setPick(v === "both" ? diners.map((d) => d.id) : [v]); setErr(""); }} />
        </div>
      )}
      {ready && !asCook && (owing > 0 || !tried?.next) && (
        <div className="field">
          <label className="kicker" htmlFor={`${id}-owe`}>who you’ll owe</label>
          <select id={`${id}-owe`} className="input" value={owedTo === undefined ? "" : owedTo ?? WHOEVER} disabled={!!busy}
            onChange={(e) => { setOwe(e.target.value); setErr(""); }}>
            <option value="" disabled>Choose who you’ll owe…</option>
            {!meal && <option value={WHOEVER}>{`Whoever cooks ${day}`}</option>}
            {cooks.map((c) => <option key={c} value={c}>{`${householdOf(group, c)}${c === meal?.cookId ? `, cooking ${day}` : ""}`}</option>)}
          </select>
          <span className="tiny">{owedTo === null ? `Named once someone claims ${day} and you’re booked in.`
            : owedTo ? `${cap(toName)} can later ask you to cover one of their cooking nights. It stays owed to them, whoever ends up cooking ${day}.`
            : `Anyone cooking ${phrase}${meal ? "" : `, or whoever cooks ${day}`}.`}</span>
        </div>
      )}
      {!ready && <span className="tiny">{two ? "Choose how you’ll eat and who’s coming." : "Choose how you’ll eat."}</span>}
      {plan && <p className="tiny well">{plan}</p>}
      {tried?.problem && <p className="err" role="alert">{tried.problem}</p>}
      {confirm && asked && (
        <div className="banner wait" role="group" aria-label={`Confirm withdrawing your request for ${day}`}>
          <Icon name="info" size={20} />
          <span>Withdraw your request for {day}?{leaving}</span>
          <div className="acts">
            <button type="button" className="btn primary mini" disabled={!!busy} onClick={() => void withdraw()}>{busy === "withdraw" ? "Withdrawing…" : "Withdraw"}</button>
            <button type="button" className="btn soft mini" disabled={!!busy} onClick={() => setConfirm(false)}>Keep it</button>
          </div>
        </div>
      )}
      {err && <p className="err" role="alert">{err}</p>}
      <div className="col" style={{ gap: 10 }}>
        <button type="button" className="btn primary wide" disabled={!!busy || !ready || same || choosing || !!tried?.problem} onClick={() => void save()}>
          {busy === "save" ? "Saving…"
            : choosing ? "Choose who you’ll owe"
            : meal ? (willOwe ? `Owe ${owedTo ? toName : "a cook"} a night and book` : "Book it")
            : asked ? "Save changes"
            : willOwe ? "Owe a night and ask for a cook" : "Ask for a cook"}
        </button>
        {asked && !confirm && <button type="button" className="btn soft wide" disabled={!!busy} onClick={() => setConfirm(true)}>Withdraw request</button>}
        <button type="button" className="btn ghost wide" onClick={onClose}>Cancel</button>
      </div>
    </div>
  );
}

export default DayRequest;
