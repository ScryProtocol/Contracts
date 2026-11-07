"use client";

import { useRef, useState } from "react";
import type { Dinner, GroupState, RSVP } from "../lib/types";
import type { Act } from "../lib/use-chow";
import { coverage, monday, needsCook, paidPlates, payBasis, pickedTurns } from "../lib/calculations";
import { canAddSpots, needsCover } from "../lib/joining";
import { Seg, useToast } from "./ui";
import { cap, dayName, failure, firstName, householdOf, londonToday, memberOf, owesWord, plural, savedReturn, seatsFor, type CoverPrefer } from "./kit";

type Mode = RSVP["mode"];

export function pickText(r: RSVP | undefined, past: boolean, diners: number): string {
  const who = diners === 2 && r && r.mode !== "skip" ? (r.dinerIds.length === 2 ? " (both of you)" : " (one of you)") : "";
  if (past) return !r ? "No answer" : r.mode === "table" ? "You ate together" + who : r.mode === "pickup" ? "You picked up" + who : "You skipped";
  return !r ? "No answer yet" : r.mode === "table" ? "You’re eating together" + who : r.mode === "pickup" ? "You’re picking up" + who : "You’re skipping";
}

/**
 * How this household answers one dinner. Couples can book both diners or just one. Saves straight away.
 * A dinner booked free earlier, for a night its cook owed you, stays free while it's booked.
 * `onOwe` books it by owing a night for this day, to this cook or another cook that week you choose.
 * Paying is never a way into a dinner: it's for a night you cook, someone else cooking it in your place (see NightPay).
 * A household taking part as a cook books any dinner as it is, with nothing to pay or owe (see needsCover), and is never
 * offered shared spots (see canAddSpots). A dinner waiting for a replacement cook has nobody to owe: a plate booked there
 * can change or be skipped as ever, and nobody new books until someone takes it over.
 */
export function RsvpControl({ group, meal, userId, act, onSpots, onOwe }: {
  group: GroupState; meal: Dinner; userId: string; act: Act; onSpots?: (prefer: CoverPrefer) => void; onOwe?: () => void;
}) {
  const notify = useToast();
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [draftDinerIds, setDraftDinerIds] = useState<string[] | null>(null);
  const inFlight = useRef(false);
  const me = memberOf(group, userId);
  if (!me || meal.cookId === userId) return null;

  const today = londonToday();
  const past = meal.date < today;
  const mine = (meal.rsvps || {})[userId];
  const diners = me.diners;
  const ids = diners.map((d) => d.id);
  const week = monday(meal.date);
  // An earlier free booking covers the whole household for this one dinner, whatever its week's cover.
  const back = past ? undefined : savedReturn(group, userId, meal);
  // Diners an earlier direct payment for this dinner still covers (a kind of payment no longer made): they count here
  // and only here, and that's all that's said of it.
  const paidHere = back ? 0 : paidPlates(group, userId, meal);
  const once = paidHere > 0 && payBasis(group, userId, meal.id) === "household";
  // A cook is in for every dinner, whatever its week's cover.
  const cover = back || once || !needsCover(me) ? diners.length : coverage(group, userId, week) + paidHere;
  const free = seatsFor(group, meal, userId);
  const day = dayName(meal.date);
  const waits = needsCook(meal);
  const cook = waits ? "whoever takes it over" : householdOf(group, meal.cookId);
  const price = group.weeklyPrice;
  // You picked this day when owing a night: it goes with your plate here, owed to the cook you chose, or else whoever cooks it.
  const pickedTurn = past ? undefined : pickedTurns(group, userId, meal.date)[0];
  const picked = !!pickedTurn;
  const owedTo = pickedTurn?.toUserId ? householdOf(group, pickedTurn.toUserId) : cook;
  const spotsOk = canAddSpots(me);

  if (past) return <div><span className="chip static sm">{pickText(mine, true, diners.length)}</span></div>;
  if (waits && (!mine || mine.mode === "skip")) {
    return <p className="tiny">{mine ? "You’re skipping this one. " : ""}Nobody’s cooking it yet, so nobody new books here. Book once someone takes it over, or take it over yourself.</p>;
  }

  if (cover === 0 && (!mine || mine.mode === "skip")) {
    return (
      <div className="needcover">
        <p className="sub">{diners.length === 2 ? "Neither of you is in this week yet." : "You’re not in this week yet."}</p>
        {(onSpots || onOwe) && (
          <div className="wrap">
            {onSpots && spotsOk && <button type="button" className="btn soft mini" onClick={() => onSpots("pay")}>{price ? "Take a paid spot, shared by the week’s cooks" : "Take a free spot"}</button>}
            {onOwe
              ? <button type="button" className="btn soft mini" onClick={onOwe}>Owe {cook} a night</button>
              : onSpots && <button type="button" className="btn soft mini" onClick={() => onSpots("owe")}>Owe a night to the cook</button>}
          </div>
        )}
      </div>
    );
  }

  // Who comes when you first pick: everyone your week covers, at least one.
  const chosen = (): string[] => {
    const kept = mine && mine.mode !== "skip" ? mine.dinerIds.filter((id) => ids.includes(id)) : [];
    const draft = draftDinerIds?.filter((id) => ids.includes(id)) ?? [];
    return kept.length ? kept : draft.length ? draft : ids.slice(0, Math.max(1, Math.min(ids.length, cover)));
  };

  async function save(mode: Mode, list: string[]) {
    if (inFlight.current) return;
    const dinerIds = mode === "skip" ? [] : list;
    if (mode !== "skip" && cover < dinerIds.length) {
      setErr(`Your week covers ${plural(cover, "diner")}. ${spotsOk ? "Take a spot or owe a night" : "Owe a night"} to bring ${dinerIds.length === 2 ? "both of you" : "them"}.`);
      return;
    }
    if (mode === "table" && dinerIds.length > free) {
      setErr(free > 0 ? `Only ${plural(free, "seat")} left at the table.` : "The table is full. Pickup might still be open.");
      return;
    }
    inFlight.current = true;
    setBusy(true);
    setErr("");
    try {
      await act("rsvp.set", { groupId: group.id, mealId: meal.id, mode, dinerIds });
      // Skipping an earlier free booking lets it go for good: the night is owed again, to be repaid by covering a cooking night.
      const freed = back?.returnMealId === meal.id && back.status === "pending";
      // Waiting for a replacement cook: the choice is saved, but nobody's cooking it yet.
      notify(mode === "table" ? (waits ? `Saved: you’re at the table on ${day}. It still needs a replacement cook.` : `See you at the table on ${day}.`)
        : mode === "pickup" ? (waits ? `Saved: you’re picking up on ${day}. It still needs a replacement cook.` : `Plate saved for pickup on ${day}.`)
        : freed ? `Skipping ${day}. ${cap(cook)} still ${owesWord(cook)} you the night: you can ask them to cover one of your cooking nights.`
        : paidHere ? `Skipping ${day}. The earlier payment for it goes too.`
        : picked ? `Skipping ${day}. You no longer owe ${owedTo} a night for it.`
        : waits ? `Skipping ${day}. You can book again once someone takes it over.`
        : `Skipping ${day}. Thanks for telling the cook.`);
    } catch (e) {
      setErr(failure(e, "That didn’t save. Please try again."));
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  }

  const full = free <= 0 && mine?.mode !== "table";
  const modes: { value: Mode; label: string; disabled?: boolean }[] = [];
  if (meal.allowTable) modes.push({ value: "table", label: full ? "Table full" : "Eat together", disabled: full });
  if (meal.allowPickup) modes.push({ value: "pickup", label: "Pick up" });
  modes.push({ value: "skip", label: "Skip" });

  const booked = mine && mine.mode !== "skip" ? mine : null;
  const selectedDiners = chosen();
  const whoValue = selectedDiners.length >= 2 ? "both" : selectedDiners[0] ?? null;
  const bothOk = cover >= 2 && (booked?.mode !== "table" || free >= 2);

  return (
    <div className="rsvp" aria-busy={busy}>
      {back && booked && (
        <p className="tiny">{back.status === "pending"
          ? `Booked earlier as a free dinner, for the night ${cook} ${owesWord(cook)} you, so it stays free while you’re booked.`
          : `Booked earlier as a free dinner, for the night ${cook} owed you.`}</p>
      )}
      {picked && (
        <p className="tiny">{booked ? `You owe ${owedTo} a night for this one.` : `You picked ${day} and owe ${pickedTurn?.chosen ? owedTo : "whoever cooks it"} a night. Book a plate, or skip to let it go.`}</p>
      )}
      <Seg label={`Your plan for ${day}`} value={mine?.mode ?? null} options={modes} disabled={busy}
        onChange={(m) => void save(m, chosen())} />
      {diners.length === 2 && (
        <Seg label={`Who’s eating on ${day}`} value={whoValue} disabled={busy}
          options={[
            { value: "both", label: "Both of you", disabled: !bothOk },
            ...diners.map((d) => ({ value: d.id, label: firstName(d.name) })),
          ]}
          onChange={(v) => {
            const next = v === "both" ? ids : [v];
            if (booked) void save(booked.mode, next);
            else { setDraftDinerIds(next); setErr(""); }
          }} />
      )}
      {diners.length === 2 && cover === 1 && (
        <p className="tiny">
          {"Only one of you is covered this week. "}
          {onSpots ? <button type="button" className="linkbtn" onClick={() => onSpots("pay")}>{spotsOk ? "Take a paid spot or owe a night" : "Owe a night"}</button> : spotsOk ? "Take a paid spot or owe a night" : "Owe a night"}
          {" to bring both."}
        </p>
      )}
      {err && <p className="err" role="alert">{err}</p>}
    </div>
  );
}

export default RsvpControl;
