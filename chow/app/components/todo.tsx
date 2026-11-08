"use client";

import { useState } from "react";
import type { Dinner, GroupState } from "../lib/types";
import type { Act } from "../lib/use-chow";
import { roleAs } from "../lib/joining";
import { addDays } from "../lib/calculations";
import { shownTodos, todoKey, type Todo } from "../lib/todo";
import { Icon, type IconName } from "./icons";
import { Simmer, money, useToast } from "./ui";
import { cap, copyText, dayLabel, dayName, failure, firstName, householdNames, householdOf, inviteUrl, londonToday, nameOf, useOrigin, weekPhrase } from "./kit";

// One "To do" list at the top of the Week tab: requests to approve, nights to cover or cook for someone, owed nights
// to mark made up, money to confirm or pay, menus to add, dinners to answer, a new group's first steps, and your usual
// week to set up. Each row goes straight to where it's done (see lib/todo.ts for what's listed, and in what order), or
// is put away with its ✕: hidden for this household in this group, on every device, with one tap to undo a slip. What
// it asks for is still done where it always was.

type Props = {
  group: GroupState; userId: string; act: Act;
  onMeal: (meal: Dinner) => void; onCook: (date: string) => void;
  onPeople?: () => void; onMoney?: () => void; onProfile?: () => void;
  /** Set up your usual week (see PlanSheet). */
  onPlan?: () => void;
};
/** How many rows show before the rest fold away. */
const SHOWN = 5;
const NOT_SAVED = "That didn’t save. Please try again.";

export function ToDo({ group, userId, act, onMeal, onCook, onPeople, onMoney, onProfile, onPlan }: Props) {
  const notify = useToast();
  const origin = useOrigin();
  const [all, setAll] = useState(false);
  // The row being put away or brought back, by key, while that saves.
  const [busy, setBusy] = useState("");
  // The last row put away, until it's brought back or another goes: one tap undoes a slip. Only in the group it was in.
  const [gone, setGone] = useState<{ groupId: string; key: string; title: string } | null>(null);
  const today = londonToday();
  const link = inviteUrl(origin, group.inviteCode);
  const meal = (id: string) => group.dinners.find((d) => d.id === id);
  const who = (uid: string) => householdOf(group, uid);
  // "tonight", "Thursday" within the week, "Thu 19 Nov" beyond it.
  const when = (date: string) => (date === today ? "tonight" : date < addDays(today, 7) ? dayName(date) : dayLabel(date));
  const rows = shownTodos(group, userId, today).flatMap((t) => {
    const row = wordsFor(t);
    return row ? [{ ...row, key: todoKey(t) }] : [];
  });
  const undo = gone && gone.groupId === group.id ? gone : null;
  if (!rows.length && !undo) return null;
  const shown = all ? rows : rows.slice(0, SHOWN);
  const n = rows.length;
  const count = n === 0 ? "Nothing" : n === 1 ? "One thing" : n === 2 ? "Two things" : n === 3 ? "Three things" : `${n} things`;

  async function hide(key: string, title: string) {
    if (busy) return;
    setBusy(key);
    try {
      await act("todo.hide", { groupId: group.id, key });
      setGone({ groupId: group.id, key, title });
    } catch (e) {
      notify(failure(e, NOT_SAVED));
    } finally {
      setBusy("");
    }
  }
  async function unhide(key: string) {
    if (busy) return;
    setBusy(key);
    try {
      await act("todo.show", { groupId: group.id, key });
      setGone(null);
    } catch (e) {
      notify(failure(e, NOT_SAVED));
    } finally {
      setBusy("");
    }
  }

  function wordsFor(t: Todo): { icon: IconName; hot?: boolean; title: string; hint: string; go: (() => void) | null } | null {
    switch (t.kind) {
      case "approve":
        // A request left waiting is a person left waiting: from two days on, the row says how long.
        return { icon: "userPlus", hot: true, title: `Approve ${firstName(t.name)}`, go: onPeople ?? null,
          hint: `${householdNames(t.diners)} asked to join${t.role ? ` ${roleAs(group, t.role)}` : ""}${t.waited >= 2 ? `, ${t.waited} days ago` : ""}. Say yes or no in People.` };
      case "requests":
        return { icon: "people", title: `${t.count} more asked to join`, hint: "Have a look in People.", go: onPeople ?? null };
      case "cover": {
        const d = meal(t.mealId);
        return d ? { icon: "swap", hot: true, title: `Cover ${who(t.byUserId)}’s ${dayLabel(t.date)} cooking night?`, go: () => onMeal(d),
          hint: "For the night you owe them. See what it means, then accept or decline." } : null;
      }
      case "offer": {
        const d = meal(t.mealId);
        if (!d) return null;
        const by = who(t.byUserId), price = money(t.cents, group.currency);
        return { icon: t.owe ? "clock" : "coin", hot: t.asked, go: () => onMeal(d),
          title: t.asked ? `Cook ${by}’s ${dayLabel(t.date)} night?` : `Cook ${by}’s ${dayLabel(t.date)} night${t.owe ? "" : ` for ${price}`}?`,
          hint: t.owe
            ? (t.asked ? "They asked you. They’d owe you a night: see what it means, then accept or decline." : "Offered to anyone. They’d owe you a night: see what it means and take it if you can.")
            : (t.asked ? `They asked you, for ${price}. See what it means, then accept or decline.` : `Offered to anyone, for ${price}. See what it means and take it if you can.`) };
      }
      case "madeUp":
        return t.mine
          ? { icon: "check", title: "Mark your owed night made up", go: onMoney ?? null,
            hint: `${t.toUserId && t.date ? `You covered ${who(t.toUserId)}’s ${dayLabel(t.date)} cooking night` : "It’s been repaid"}. Mark it made up in Money.` }
          : { icon: "check", title: `Mark ${who(t.userId)}’s owed night made up`, go: onMoney ?? null,
            hint: `They covered your ${t.date ? `${dayLabel(t.date)} ` : ""}cooking night for it. Mark it made up in Money.` };
      case "confirm": {
        const from = firstName(nameOf(group, t.line.from));
        return { icon: "coin", hot: true, title: `Mark ${from}’s ${money(t.line.cents, group.currency)} as paid`, go: onMoney ?? null,
          hint: `${cap(who(t.line.from))} ${who(t.line.from).includes(" and ") ? "say they’ve" : "says they’ve"} sent it, for ${weekPhrase(t.line.week)}. Confirm it in Money.` };
      }
      case "pay":
        return { icon: "coin", title: `Pay ${firstName(nameOf(group, t.line.to))} ${money(t.line.cents, group.currency)}`, go: onMoney ?? null,
          hint: `For ${weekPhrase(t.line.week)}. Pay them however your group likes, then mark it sent in Money.` };
      case "menu":
        return { icon: "menu", title: `Add ${when(t.date)}’s menu`, go: () => onCook(t.date),
          hint: `${t.planned ? "Your usual night, claimed for you. " : ""}Tell everyone what’s cooking.` };
      case "answer": {
        const d = meal(t.mealId);
        return d ? { icon: "bowl", title: `Answer for ${when(t.date)}`, go: () => onMeal(d),
          hint: `${t.menu || "Menu coming soon"} · ${cap(who(t.cookId))} cooking. Table, pickup or skip?` } : null;
      }
      case "invite":
        return { icon: "mail", title: "Invite people", hint: "Copy your link and send it. You approve everyone who asks.",
          go: link ? () => void copyText(link).then((ok) => notify(ok ? "Invite link copied. Paste it to your friends." : "Couldn’t copy here. The link is in People.")) : onPeople ?? null };
      case "claim":
        return { icon: "bowl", title: "Claim the first night", hint: `Pick ${dayName(t.date)} and post what you’re making.`, go: () => onCook(t.date) };
      case "notes":
        return { icon: "edit", title: "Add your food notes", hint: "Allergies or anything you don’t eat, for whoever cooks.", go: onProfile ?? null };
      case "usual":
        return { icon: "refresh", title: "Set up your usual week", go: onPlan ?? onPeople ?? null,
          hint: "The night you cook every week, claimed for you, and how you join everyone else’s dinners. Set it once." };
    }
  }

  return (
    <section className="card todo" aria-labelledby="todo-h">
      <div className="row">
        <Simmer size={44} />
        <div className="col grow" style={{ gap: 2 }}>
          <span className="kicker" id="todo-h">to do</span>
          <span className="h2">{count} to do</span>
        </div>
      </div>
      {n > 0 && (
        <ul className="todo-list">
          {shown.map((r) => (
            <li key={r.key}>
              <button type="button" className="todo-row" disabled={!r.go} onClick={() => r.go?.()}>
                <span className={r.hot ? "todo-ic hot" : "todo-ic"} aria-hidden="true"><Icon name={r.icon} size={18} stroke={2.3} /></span>
                <span className="col"><b>{r.title}</b><span className="tiny">{r.hint}</span></span>
                <Icon name="chevronR" size={18} stroke={2.4} />
              </button>
              <button type="button" className="todo-x" aria-label={`Hide “${r.title}”`} title="Hide" disabled={busy === r.key} onClick={() => void hide(r.key, r.title)}>
                <Icon name="x" size={16} stroke={2.4} />
              </button>
            </li>
          ))}
        </ul>
      )}
      {n > SHOWN && (
        <button type="button" className="btn ghost mini todo-more" onClick={() => setAll((v) => !v)}>{all ? "Show fewer" : `Show ${n - SHOWN} more`}</button>
      )}
      {undo && (
        <p className="tiny todo-undo">
          “{undo.title}” hidden.{" "}
          <button type="button" className="linkbtn" disabled={busy === undo.key} onClick={() => void unhide(undo.key)}>Undo</button>
        </p>
      )}
    </section>
  );
}

export default ToDo;
