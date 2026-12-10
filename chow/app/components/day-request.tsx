"use client";

import { useId, useState } from "react";
import type { GroupState, Member, RSVP } from "../lib/types";
import type { Act } from "../lib/use-chow";
import { ChowError, changeGroup } from "../lib/domain";
import { monday, pickedTurns, weekCooks } from "../lib/calculations";
import { needsCover } from "../lib/joining";
import { Icon } from "./icons";
import { Seg, Simmer, useToast } from "./ui";
import { cap, covered as coverOf, dayName, dinnerOn, failure, firstName, householdOf, todayIn, memberOf, owedFor, requestOf, seatsFor } from "./kit";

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

/**
 * Pick a dinner night and owe a night for it, to the cook you choose: anyone cooking that week. Nobody cooking that day
 * yet: anyone in the group can claim it, and you're booked in just as you asked, owing the cook you chose, or whoever
 * claims it. Someone cooking already: you book them, owing them or another of that week's cooks.
 * How you eat, who comes and who you owe are always your explicit choice. Already covered that week, you ask on that
 * cover with nothing new to owe; what you'd owe, and to whom, is said once it's chosen.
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
  const diners = me.diners;
  const two = diners.length === 2;
  const booked = meal?.rsvps[userId];
  const stop = date < todayIn(group) ? "That day has passed."
    : meal?.cookId === userId ? `You’re cooking ${day}.`
    : booked && booked.mode !== "skip" ? `You’re already booked for ${day}.`
    : meal?.replacing ? `${day}’s cook gave it up, and nobody’s cooking it yet.`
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

  const free = meal ? seatsFor(group, meal, userId) : Infinity;
  const modes: { value: Mode; label: string; disabled?: boolean }[] = [];
  if (!meal || meal.allowTable) modes.push({ value: "table", label: free <= 0 ? "Table full" : "Eat together", disabled: free <= 0 });
  if (!meal || meal.allowPickup) modes.push({ value: "pickup", label: "Pick up" });

  // What saving costs, once it's known: the nights owed, and to whom.
  const plan = owing > 0 && !choosing ? `You’ll owe ${toName} ${owing === 2 ? "two nights" : "a night"}.` : "";
  const intro = meal ? `${cap(cook)} ${cook.includes(" and ") ? "are" : "is"} cooking ${meal.menu || "dinner"}.` : `Nobody’s cooking ${day} yet.`;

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
        </div>
      )}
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
