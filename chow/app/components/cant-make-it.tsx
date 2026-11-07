"use client";

import { useId, useState } from "react";
import type { Dinner, GroupState } from "../lib/types";
import type { Act } from "../lib/use-chow";
import { calledMeals, nightPays, paidMeals, payProblem } from "../lib/calculations";
import { Icon, type IconName } from "./icons";
import { MealNightPay, NightPayAsk } from "./night-pay";
import { Seg, Simmer, money, useToast } from "./ui";
import { KeepCover, giveUpPlan, giveUpWith, spotNote, type Keep } from "./usual-week";
import { dayLabel, dayName, failure, householdOf, joinAnd, londonToday, memberOf } from "./kit";

// Can't make a night you cook? One sheet, two ways. Swap with someone: they cook it in your place, and it stays your
// night: you owe them a night, or pay them the group's price (see NightPay). Or release the night: you're off it at
// once, and it waits for a replacement cook who takes it over as their own (see "meal.remove"). Each way is explained
// and previewed before anything is sent; the server decides.

type Way = "" | "swap" | "release";

export function CantMakeIt({ group, meal, userId, act, onClose }: { group: GroupState; meal: Dinner; userId: string; act: Act; onClose: () => void }) {
  const notify = useToast();
  const id = useId();
  const [way, setWay] = useState<Way>("");
  // What you give in return for a swap: a night you'll owe, or the group's price. Only owing where spots are free.
  const [owe, setOwe] = useState<boolean | null>(group.weeklyPrice ? null : true);
  const [keep, setKeep] = useState<Keep>("");
  const [busy, setBusy] = useState("");
  const [err, setErr] = useState("");
  const me = memberOf(group, userId);
  if (!me) return null;
  const today = londonToday();
  const day = dayName(meal.date);
  const price = money(group.weeklyPrice, group.currency);
  // Someone's night you're covering, for pay or a night owed: it stays yours until it has happened.
  const held = calledMeals(group).get(meal.id) ?? paidMeals(group).get(meal.id);
  // Your offer for someone to cook it, still waiting: there's never a second beside it, and releasing takes it with it.
  const offered = nightPays(group).some((p) => p.mealId === meal.id && p.status === "pending");
  // Why nobody can cook it in your place now, such as a swap asked the old way, said under that choice.
  const stop = offered ? "" : payProblem(group, userId, meal, null, today);
  // Releasing it, tried as it would be saved, with your choice to keep your own plates that week (see KeepCover).
  const plan = way === "release" ? giveUpPlan(group, me, meal, "meal.remove", { mealId: meal.id }, keep) : null;
  const choice = plan ? giveUpWith(group, plan, keep, "release it") : null;
  const notes = [
    choice?.lost.length ? `You’re also taken off ${joinAnd(choice.lost.map(dayLabel))}, since cooking was your cover that week.` : "",
    plan && choice?.key === "go" && !plan.gap ? spotNote(group, plan, meal).trim() : "",
    offered ? "Your offer for someone to cook it goes too." : "",
  ].filter(Boolean).join(" ");

  if (meal.cookId !== userId || meal.date < today || held) {
    // Why it stays yours: a night you owe them, a night they'll owe you, or pay.
    const why = !held ? "" : "turnId" in held ? "for the night you owe them" : held.owe ? "for a night they’ll owe you" : "for pay";
    return (
      <div className="form">
        <div className="row" style={{ alignItems: "flex-start" }}>
          <Simmer size={48} />
          <p className="sub">{meal.date < today ? "That night has passed." : meal.cookId !== userId ? `You’re not cooking ${day} any more.`
            : `You agreed to cook this in ${householdOf(group, held?.byUserId ?? "")}’s place, ${why}, so it stays yours until it has happened. You can still edit it.`}</p>
        </div>
        <button type="button" className="btn ghost wide" onClick={onClose}>Close</button>
      </div>
    );
  }

  const ways: { way: Exclude<Way, "">; icon: IconName; label: string; detail: string; off: boolean }[] = [
    ...(offered ? [] : [{
      way: "swap" as const, icon: "swap" as const, off: !!stop, label: "Swap with someone",
      detail: stop || `Someone cooks it in your place${group.weeklyPrice ? `: you owe them a night, or pay them ${price}` : ", and you owe them a night"}. It stays your night, and everyone booked keeps their place.`,
    }]),
    {
      way: "release", icon: "x", off: false, label: "Release the night",
      detail: `You’re off it straight away${meal.planned ? ", and your usual night is skipped this week only" : ""}. It waits for a replacement cook: anyone in the group can take it over as their own, and everyone booked keeps their place.`,
    },
  ];
  const pick = (w: Way) => { setWay(w); setKeep(""); setErr(""); };

  async function release() {
    if (busy || (choice && !choice.fields)) return;
    setBusy("release");
    setErr("");
    try {
      await act("meal.remove", { groupId: group.id, mealId: meal.id, ...(choice?.fields ?? {}) });
      notify(`You’ve released ${day}. It needs a replacement cook now, and anyone in the group can take it over.${choice?.kept ?? ""}`);
      onClose();
    } catch (e) {
      setErr(failure(e, "That didn’t save. Please try again."));
    } finally {
      setBusy("");
    }
  }
  /** A swap asked the old way, still open for anyone to take the night over as their own: withdrawn here. */
  async function withdrawSwap() {
    if (busy) return;
    setBusy("swap");
    setErr("");
    try {
      await act("meal.swap", { groupId: group.id, mealId: meal.id, requested: false });
      notify(`Swap request withdrawn. You still cook ${day}.`);
    } catch (e) {
      setErr(failure(e, "That didn’t save. Please try again."));
    } finally {
      setBusy("");
    }
  }

  return (
    <div className="form" aria-busy={!!busy}>
      <MealNightPay group={group} meal={meal} userId={userId} act={act} />
      {meal.swapRequested && (
        <div className="banner info" role="note">
          <Icon name="swap" size={20} />
          <span>You asked for a swap the old way: anyone can take this night over as their own until you withdraw it.</span>
          <div className="acts">
            <button type="button" className="btn soft mini" disabled={!!busy} onClick={() => void withdrawSwap()}>{busy === "swap" ? "Withdrawing…" : "Withdraw swap request"}</button>
          </div>
        </div>
      )}
      <fieldset className="field">
        <legend className="kicker" id={`${id}-how`}>what happens to {day}</legend>
        <div className="opts">
          {ways.map((o) => (
            <label key={o.way} className={"opt wide" + (way === o.way ? " on" : "") + (o.off ? " off" : "")}>
              <input type="radio" name={`cant-${id}`} checked={way === o.way} disabled={!!busy || o.off} onChange={() => pick(o.way)} />
              <span className="tile" aria-hidden="true" style={{ width: 38, height: 38 }}><Icon name={o.icon} size={18} /></span>
              <span className="col" style={{ minWidth: 0 }}>
                <b>{o.label}</b>
                <span className="tiny">{o.detail}</span>
              </span>
            </label>
          ))}
        </div>
      </fieldset>
      {way === "swap" && (
        <>
          {group.weeklyPrice > 0 && (
            <div className="field">
              <span className="kicker">what you give in return</span>
              <Seg label="What you give in return" value={owe === null ? null : owe ? "owe" : "pay"} disabled={!!busy}
                options={[{ value: "owe", label: "Owe them a night" }, { value: "pay", label: `Pay them ${price}` }]}
                onChange={(v) => { setOwe(v === "owe"); setErr(""); }} />
              <span className="tiny">{owe === null ? "No money, or the group’s price: your choice."
                : owe ? "No money now. Later, they can ask you to cover one of their cooking nights; you can accept or decline."
                : `You pay them ${price} yourself, however your group likes, and mark it in Money.`}</span>
            </div>
          )}
          {owe !== null && <NightPayAsk key={String(owe)} group={group} userId={userId} act={act} meal={meal} owe={owe} onClose={onClose} />}
        </>
      )}
      {way === "release" && (
        <>
          {notes && <p className="tiny">{notes}</p>}
          {plan && <KeepCover group={group} me={me} plan={plan} value={choice?.key ?? ""} disabled={!!busy} onChange={(k) => { setKeep(k); setErr(""); }} />}
          <div className="col" style={{ gap: 10 }}>
            <button type="button" className="btn primary wide" disabled={!!busy || (!!choice && !choice.fields)} onClick={() => void release()}>
              {busy === "release" ? "Releasing…" : choice?.label ?? "Release it"}
            </button>
            <button type="button" className="btn ghost wide" disabled={!!busy} onClick={onClose}>Keep cooking it</button>
          </div>
        </>
      )}
      {!way && <button type="button" className="btn ghost wide" onClick={onClose}>Keep cooking it</button>}
      {err && <p className="err" role="alert">{err}</p>}
    </div>
  );
}

export default CantMakeIt;
