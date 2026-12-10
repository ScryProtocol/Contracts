"use client";

import { moneyTotals, openLines, perPerson, type PersonDue } from "../lib/money";
import { useEffect, useId, useLayoutEffect, useRef, useState, type CSSProperties, type FormEvent, type ReactNode } from "react";
import { olderMessages } from "../lib/client";
import { SETTLE_MAX } from "../lib/domain";
import type { Dinner, GroupState, Message, OwedTurn, Payment } from "../lib/types";
import type { Act } from "../lib/use-chow";
import { archivedPays, ledger, monday, owedTurns, repayMeal, sameNights, settleProblem, settlingMeals, sharedNights, spotParts, spotWeek, turnFixed, weekPayOf } from "../lib/calculations";
import { canAddSpots } from "../lib/joining";
import { isDemoGroup } from "../lib/demo-groups";
import { CallInAsk, CallInCard, callFor } from "./call-in";
import { payLinks, type PayLink } from "../lib/pay-link";
import { Icon } from "./icons";
import { REPORT_THANKS, ReportFlag, ReportForm, Reported } from "./report";
import { Avatar, Simmer, money, useToast } from "./ui";
import { WeekNav } from "./week-view";
import {
  cap, clockOf, colorOf, copyText, coverRoom, dayLabel, dayName, dayShort, failure, firstName, householdNames, householdOf, joinAnd, todayIn, mascotOf, memberOf, nameOf,
  nightNames, owedFor, owedToName, pendingOwed, perNight, plural, settleChoices, shortDate, thisMonday, weekPhrase,
} from "./kit";

/* ---------- chat ---------- */

function dayKey(at: number) {
  const d = new Date(at);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}
function chatDay(at: number): string {
  const k = dayKey(at);
  const now = new Date();
  const today = dayKey(now.getTime());
  const yesterday = dayKey(now.getTime() - 864e5);
  if (k === today) return "Today";
  if (k === yesterday) return "Yesterday";
  return new Date(at).toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short" });
}

/** How many messages a group keeps (see CHAT_KEEP in app/api/chow): past that, the oldest have gone. */
const CHAT_KEPT = 2000;
export function ChatView({ group, userId, onMeal }: { group: GroupState; userId: string; onMeal?: (meal: Dinner, focus?: "take") => void }) {
  const notify = useToast();
  const logRef = useRef<HTMLDivElement>(null);
  // Someone else's message can be reported to whoever runs chow (see ReportForm): the one whose form is open, and the
  // ones this screen has sent a report of, by id. A practice group's chat never leaves this device, so has no flags.
  const [reporting, setReporting] = useState<string | null>(null);
  const [reported, setReported] = useState<ReadonlySet<string>>(() => new Set());
  const flags = !isDemoGroup(group.id);
  // Earlier messages paged in (see olderMessages), kept while this group's tab is open; the group carries its last 50.
  const [older, setOlder] = useState<{ groupId: string; messages: Message[]; more: boolean | null }>({ groupId: group.id, messages: [], more: null });
  const [loading, setLoading] = useState(false);
  const [loadErr, setLoadErr] = useState("");
  const page = older.groupId === group.id ? older : { groupId: group.id, messages: [], more: null };
  const seen = new Set<string>();
  const messages = [...page.messages, ...group.chat].filter((m) => !seen.has(m.id) && seen.add(m.id)).sort((a, b) => a.at - b.at || a.id.localeCompare(b.id));
  const count = messages.length;
  const last = messages[count - 1]?.id ?? "";
  const lastMine = messages[count - 1]?.userId === userId;
  // Whether there's anything before what's shown: the server's count says so until a page has been asked for.
  const more = page.more ?? ((group.chatTotal ?? group.chat.length) > group.chat.length);
  const today = todayIn(group);
  // Nights someone would like taken, and nights given up waiting for a replacement cook.
  const swaps = group.dinners.filter((d) => (d.swapRequested || d.replacing) && d.date >= today).sort((a, b) => a.date.localeCompare(b.date));

  // The reader's place: at the bottom, a new message scrolls into view; reading back, it doesn't pull them away.
  const atBottom = useRef(true);
  const keep = useRef<{ height: number; top: number } | null>(null);
  useEffect(() => {
    const scr = logRef.current?.closest(".scr");
    if (!scr) return;
    const watch = () => { atBottom.current = scr.scrollHeight - scr.scrollTop - scr.clientHeight < 120; };
    scr.addEventListener("scroll", watch, { passive: true });
    return () => scr.removeEventListener("scroll", watch);
  }, [group.id]);
  // Keep the newest message in view (the whole screen scrolls, not the log) when the reader was there, or just spoke.
  useEffect(() => {
    const scr = logRef.current?.closest(".scr");
    if (scr && (atBottom.current || lastMine)) scr.scrollTop = scr.scrollHeight;
  }, [last, lastMine, group.id]);
  // Earlier messages arriving above: the reader stays on the message they were looking at.
  useLayoutEffect(() => {
    const scr = logRef.current?.closest(".scr");
    const k = keep.current;
    if (scr && k) { scr.scrollTop = k.top + (scr.scrollHeight - k.height); keep.current = null; }
  }, [page.messages.length]);

  async function loadOlder() {
    const first = messages[0];
    if (!first || loading) return;
    setLoading(true);
    setLoadErr("");
    try {
      const got = await olderMessages(group.id, { at: first.at, id: first.id });
      const scr = logRef.current?.closest(".scr");
      if (scr) keep.current = { height: scr.scrollHeight, top: scr.scrollTop };
      setOlder((o) => (o.groupId === group.id ? { groupId: group.id, messages: [...got.messages, ...o.messages], more: got.more } : { groupId: group.id, messages: got.messages, more: got.more }));
    } catch (e) {
      setLoadErr(failure(e, "Earlier messages couldn’t be loaded. Please try again."));
    } finally {
      setLoading(false);
    }
  }

  const rows: ReactNode[] = [];
  let prevDay = "";
  let prevUid = "";
  let prevAt = 0;
  for (const m of messages) {
    const k = dayKey(m.at);
    if (k !== prevDay) {
      rows.push(<span key={"d" + k} className="chat-day">{chatDay(m.at)}</span>);
      prevUid = "";
    }
    const mine = m.userId === userId;
    const cont = m.userId === prevUid && m.at - prevAt < 5 * 60_000;
    const author = memberOf(group, m.userId);
    const name = author?.name || m.name || "A former member";
    const color = colorOf(group, m.userId);
    rows.push(
      <div key={m.id} className={"msg" + (mine ? " mine" : "") + (cont ? " cont" : "")}>
        {mine ? null : cont ? <span className="av-space" /> : <Avatar small mascot={author?.mascot} color={color} />}
        <div className="bubble" style={mine ? undefined : ({ "--bub": `var(--${color}-soft)` } as CSSProperties)}>
          {!mine && !cont && <span className="who">{name}</span>}
          {mine && <span className="sr">You said</span>}
          <p>{m.text}</p>
          {mine || !flags ? <span className="time">{clockOf(m.at)}</span> : (
            <span className="bubble-foot">
              {reported.has(m.id) ? <Reported />
                : <ReportFlag label={`Report this message from ${name}`} open={reporting === m.id} onClick={() => setReporting(reporting === m.id ? null : m.id)} />}
              <span className="time">{clockOf(m.at)}</span>
            </span>
          )}
        </div>
      </div>,
    );
    if (flags && reporting === m.id) {
      rows.push(
        <ReportForm key={"report" + m.id} what={{ kind: "message", groupId: group.id, targetId: m.id }} about="this message" onClose={() => setReporting(null)}
          onSent={() => { setReported((had) => new Set(had).add(m.id)); setReporting(null); notify(REPORT_THANKS); }} />,
      );
    }
    prevDay = k;
    prevUid = m.userId;
    prevAt = m.at;
  }

  return (
    <>
      {swaps.map((d) => {
        if (d.replacing) {
          const gave = d.replacing.from === userId;
          return (
            <div key={d.id} className="chat-ev" role="note">
              <span><Icon name="swap" size={14} stroke={2.3} />
                {`${gave ? "You" : cap(householdOf(group, d.replacing.from))} gave up ${dayLabel(d.date)}: a replacement cook is needed.`}
              </span>
              {onMeal && <button type="button" className="btn soft mini" onClick={() => onMeal(d)}>{gave ? `Cook ${dayName(d.date)} after all` : `Take over ${dayName(d.date)}`}</button>}
            </div>
          );
        }
        const cook = memberOf(group, d.cookId);
        const who = d.cookId === userId ? "You" : householdNames(cook?.diners ?? [{ name: nameOf(group, d.cookId) }]);
        return (
          <div key={d.id} className="chat-ev" role="note">
            <span><Icon name="swap" size={14} stroke={2.3} />
              {d.cookId === userId
                ? `You asked for someone to take ${dayLabel(d.date)}.`
                : `${who} ${who.includes(" and ") ? "are" : "is"} looking for someone to take ${dayLabel(d.date)}${d.menu ? ` (${d.menu})` : ""}.`}
            </span>
            {d.cookId !== userId && onMeal && <button type="button" className="btn soft mini" onClick={() => onMeal(d, "take")}>Take over {dayName(d.date)}</button>}
          </div>
        );
      })}
      {count === 0 ? (
        <section className="card empty">
          <Simmer size={64} />
          <span className="h2">No messages yet</span>
          <span className="sub">Say hi.</span>
        </section>
      ) : (
        <div ref={logRef} className="chat" role="log" aria-label={`${group.name} chat`}>
          {more ? (
            <button type="button" className="btn soft mini" style={{ justifySelf: "center" }} disabled={loading} onClick={() => void loadOlder()}>{loading ? "Loading…" : "Earlier messages"}</button>
          ) : (group.chatTotal ?? 0) >= CHAT_KEPT ? (
            <span className="tiny" style={{ justifySelf: "center" }}>Only the last {CHAT_KEPT.toLocaleString("en-GB")} messages are kept.</span>
          ) : null}
          {loadErr && <p className="err" role="alert" style={{ justifySelf: "center" }}>{loadErr}</p>}
          {rows}
        </div>
      )}
    </>
  );
}

export function ChatComposer({ group, act }: { group: GroupState; act: Act }) {
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const inputRef = useRef<HTMLInputElement>(null);

  async function send(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const v = text.trim();
    if (!v || busy) return;
    setBusy(true);
    setErr("");
    try {
      await act("chat.send", { groupId: group.id, text: v });
      setText("");
    } catch (x) {
      setErr(failure(x, "Your message wasn’t sent. Please try again."));
    } finally {
      setBusy(false);
      inputRef.current?.focus();
    }
  }

  return (
    <form className="composer" onSubmit={(e) => void send(e)}>
      <label className="sr" htmlFor="chat-input">Message the group</label>
      <input ref={inputRef} id="chat-input" className="input" type="text" maxLength={1000} autoComplete="off" enterKeyHint="send"
        placeholder="Message the group" value={text} readOnly={busy} onChange={(e) => { setText(e.target.value); setErr(""); }} />
      <button type="submit" className="btn primary" aria-label={busy ? "Sending" : "Send"} disabled={busy || !text.trim()}>
        <Icon name="send" size={18} stroke={2.3} />
      </button>
      {err && <p className="composer-err err" role="alert">{err}</p>}
    </form>
  );
}

/* ---------- money ---------- */

/** The nights a line pays for: what `to` cooked that week on nights the spots were taken for, less any return dinner they owed `from`. */
function nightsFor(group: GroupState, l: Payment): string[] {
  return sharedNights(group, l.week, l.from).filter((d) => d.cookId === l.to).map((d) => d.date).sort().map(dayShort);
}

/**
 * `running`: the line's week isn't over, so marking it paid is asked about first: the amount can still change until then.
 * `under`: in one person's block in Settle up, whose head has said who owes whom and how much. The line leads with its
 * week, says who owes whom only where lines there run both ways (`mixed`), and its amount unless it's the only one (`alone`).
 */
function LedgerRow({ group, l, userId, act, showWeek, running, under }: {
  group: GroupState; l: Payment; userId: string; act: Act; showWeek?: boolean; running?: boolean; under?: { mixed: boolean; alone: boolean };
}) {
  const notify = useToast();
  const [busy, setBusy] = useState(false);
  const [early, setEarly] = useState(false);
  const [err, setErr] = useState("");
  const fromMe = l.from === userId;
  const toMe = l.to === userId;
  const from = firstName(nameOf(group, l.from));
  const to = firstName(nameOf(group, l.to));
  const label = fromMe ? `You owe ${to}` : toMe ? `${cap(from)} owes you` : `${cap(from)} owes ${to}`;
  const nights = nightsFor(group, l);
  // Someone paid to cook one of its payer's nights in their place; a payment of a kind no longer made (one cook paid
  // for the whole week, or one dinner's cook paid directly), live or put away as history; anything else is a share of
  // weekly paid spots.
  const night = l.kind === "night" ? group.dinners.find((d) => d.id === l.night) : undefined;
  const dinnerDate = l.mealId ? group.dinners.find((d) => d.id === l.mealId)?.date ?? archivedPays(group).find((a) => a.key === l.key)?.date : undefined;
  const earlier = l.archived || l.kind === "week" || !!l.mealId;
  const what = night
    ? `${dayLabel(night.date)} · cooking ${fromMe ? "your" : `${from}’s`} night in ${fromMe ? "your" : "their"} place`
    : earlier
    ? `${l.kind === "week" ? "whole week" : `${dinnerDate ? dayLabel(dinnerDate) : "one"} dinner`} · earlier payment${l.archived ? ", kept as history" : ""}`
    : `${nights.length ? `${plural(nights.length, "night")}: ${nights.join(", ")}` : "cooked nights"} · paid spot share`;
  const which = l.mealId ? { mealId: l.mealId } : l.kind === "week" ? { weekPay: true } : l.kind === "night" ? { night: l.night } : {};
  // Marked paid by a host as one side left the group (see "member.remove"): settled as far as Chow is concerned, and final.
  const writtenOff = l.writtenOff ? `written off by ${firstName(nameOf(group, l.writtenOff.by))}` : "";
  const week = `Week of ${shortDate(l.week)}`;
  const lead = under && !under.mixed ? week : label;

  async function toggle() {
    if (busy) return;
    setBusy(true);
    setErr("");
    try {
      if (fromMe) {
        await act("payment.sent", { groupId: group.id, week: l.week, toUserId: l.to, cents: l.cents, value: !l.sent, ...which });
        if (!l.sent) notify(`Marked as sent. ${cap(to)} can confirm it.`);
      } else {
        await act("payment.received", { groupId: group.id, week: l.week, fromUserId: l.from, cents: l.cents, value: !l.received, ...which });
        if (!l.received) notify(`Marked as paid. All square with ${cap(from)}.`);
      }
    } catch (e) {
      setErr(failure(e, "That change couldn’t be saved. Please try again."));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="lrow">
      {!under && (
        <span className="pair" aria-hidden="true">
          <Avatar small mascot={mascotOf(group, l.from)} color={colorOf(group, l.from)} />
          <Icon name="arrow" size={13} stroke={2.6} />
          <Avatar small mascot={mascotOf(group, l.to)} color={colorOf(group, l.to)} />
        </span>
      )}
      <div className="col" style={{ minWidth: 0 }}>
        <b>{lead}</b>
        <span className="tiny">{showWeek && lead !== week ? `${week} · ` : ""}{what}{writtenOff ? ` · ${writtenOff}` : ""}</span>
      </div>
      {!under?.alone && <span className="amt tnum">{money(l.cents, group.currency)}</span>}
      <div className="acts split">
        {writtenOff ? <span className="chip static sm sent">Written off</span> : l.received ? <span className="chip static sm like">Paid</span> : l.sent ? <span className="chip static sm sent">Sent</span> : <span className="chip static sm love">Owed</span>}
        {fromMe && !l.received && (
          <button type="button" className="btn soft mini" disabled={busy} onClick={() => (running && !l.sent ? setEarly(true) : void toggle())}>{busy ? "Saving…" : l.sent ? "Not sent yet" : `I paid ${to}`}</button>
        )}
        {toMe && !writtenOff && (
          <button type="button" className={l.received ? "btn soft mini" : "btn primary mini"} disabled={busy} onClick={() => void toggle()}>
            {busy ? "Saving…" : l.received ? "Undo paid" : `${cap(from)} paid me`}
          </button>
        )}
      </div>
      {early && (
        <div className="banner wait" role="group" aria-label="This week isn’t over" style={{ gridColumn: "1 / -1" }}>
          <Icon name="info" size={20} />
          <span>This week isn’t over, so this amount could still change. Mark it paid now and it’s fixed.</span>
          <div className="acts">
            <button type="button" className="btn primary mini" disabled={busy} onClick={() => { setEarly(false); void toggle(); }}>Mark it paid</button>
            <button type="button" className="btn soft mini" disabled={busy} onClick={() => setEarly(false)}>Wait</button>
          </div>
        </div>
      )}
      {err && <p className="err" role="alert" style={{ gridColumn: "1 / -1" }}>{err}</p>}
    </div>
  );
}

/* ---------- owed cooking nights ---------- */

/** "Mo and Eli", "Ada", or "You". */
function whoOwes(group: GroupState, uid: string, userId: string): string {
  if (uid === userId) return "You";
  return householdNames(memberOf(group, uid)?.diners ?? [{ name: nameOf(group, uid) }]);
}

function OwedRow({ group, turn, userId, act }: { group: GroupState; turn: OwedTurn; userId: string; act: Act }) {
  const notify = useToast();
  const [picked, setPicked] = useState("");
  const [confirm, setConfirm] = useState(false);
  const [calling, setCalling] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const mine = turn.userId === userId;
  const toMe = !!turn.toUserId && turn.toUserId === userId;
  const pending = turn.status === "pending";
  const today = todayIn(group);
  const choices = mine && pending ? settleChoices(group, turn, today) : [];
  // Owed to a cook still in the group: only covering one of their cooking nights makes it up. Otherwise there's nobody
  // to cover for, and an extra later night of the debtor's own cooking does.
  const cookId = turn.toUserId && memberOf(group, turn.toUserId) ? turn.toUserId : "";
  const to = cookId ? owedToName(group, turn, userId) : "";
  const toWhose = to === "you" ? "your" : `${to || "the cook"}’s`;
  const fixed = turnFixed(group, turn, today);
  const from = turn.fromMealId ? group.dinners.find((d) => d.id === turn.fromMealId) : undefined;
  // Booked earlier as a free dinner for this night, before covering a cooking night was the only way to repay one.
  const reserved = turn.returnMealId ? group.dinners.find((d) => d.id === turn.returnMealId) : undefined;
  // Asked for: the newest request on this night, and the one waiting or accepted. An accepted one that has happened
  // is marked made up here, and until then nothing else makes it up.
  const call = callFor(group, turn.id);
  const open = call && call.status !== "declined" ? call : undefined;
  const cooked = open?.status === "accepted" && open.date < today;
  const showCall = !!call && !cooked && (call.status !== "declined" || call.date >= today);
  // The dinner that repays it, and whether it has happened: only then can it be marked made up.
  const repay = pending ? repayMeal(group, turn) : undefined;
  const repaid = !!repay && repay.date < today;
  // With nobody to cover for, show the shared reason a later night of theirs can't make it up.
  const used = settlingMeals(group);
  const blocked = mine && pending && !choices.length && !cookId && !repay
    ? group.dinners.filter((d) => d.cookId === userId && monday(d.date) > turn.week && d.date < today && !used.has(d.id))
      .sort((a, b) => b.date.localeCompare(a.date))[0]
    : undefined;
  const meal = choices.find((d) => d.id === picked) ?? choices[0];
  const who = whoOwes(group, turn.userId, userId);
  const many = who === "You" || who.includes(" and ");
  const party = memberOf(group, turn.userId)?.diners.length ?? 1;
  const them = mine ? "you" : "them";
  // Owed for a night its cook cooked in their place: that's what it's for, and it covers nothing (see OwedTurn.night).
  const cookedFor = turn.night ? group.dinners.find((d) => d.id === turn.night) : undefined;
  const forWhat = turn.night
    ? `For cooking ${mine ? "your" : "their"} ${cookedFor ? `${dayLabel(cookedFor.date)} ` : ""}night in ${mine ? "your" : "their"} place`
    : `For ${weekPhrase(turn.week)}`;
  const covers = party === 2 && !turn.night ? (group.contributionRule === "household" ? `covers both of ${them}` : `covers one of ${them}`) : "";
  const madeMeal = turn.mealId ? group.dinners.find((d) => d.id === turn.mealId) : undefined;
  const covered = call?.status === "accepted" && call.mealId === turn.mealId;
  const madeWith = turn.mealDate ? `${madeMeal?.menu ? `${madeMeal.menu} on ` : ""}${dayLabel(turn.mealDate)}` : "a later dinner";
  // Who it's owed to, in words. Nights saved before cooks were named are owed to the group.
  const toWhom = turn.toUserId === undefined ? "owed to the group"
    : turn.toUserId === null ? (fixed ? "no dinner booked that week"
      : turn.date ? `owed to whoever cooks ${dayLabel(turn.date)} for ${mine ? "you" : "them"}`
      : `owed to the cook of ${mine ? "your" : "their"} first dinner that week`)
    : !cookId ? "the cook has left"
    : "";
  const status = pending
    ? (reserved ? `booked earlier: ${toWhose} free ${dayLabel(reserved.date)} dinner repays it`
      : open?.status === "pending" ? `asked to cover ${dayLabel(open.date)}`
      : open ? `${cooked ? "covered" : "covering"} ${toWhose} ${dayLabel(open.date)} cooking night`
      : "")
    : turn.confirmedBy ? `${turn.confirmedBy === userId ? "you" : householdOf(group, turn.confirmedBy)} marked it made up${turn.mealDate ? ` after ${dayLabel(turn.mealDate)}` : ""}`
    : covered ? `covered ${toWhose} cooking night: ${madeWith}`
    : `cooked ${madeWith}`;

  async function settle() {
    if (busy || !meal) return;
    setBusy(true);
    setErr("");
    try {
      await act("turn.settle", { groupId: group.id, turnId: turn.id, mealId: meal.id });
      setConfirm(false);
      notify(`Owed night made up with ${dayName(meal.date)}’s dinner. Thanks for cooking!`);
    } catch (e) {
      setErr(failure(e, "That couldn’t be saved. Please try again."));
    } finally {
      setBusy(false);
    }
  }
  async function callEven() {
    if (busy) return;
    setBusy(true);
    setErr("");
    try {
      await act("turn.confirm", { groupId: group.id, turnId: turn.id });
      setConfirm(false);
      notify(`Marked made up. ${cap(who)} ${many ? "don’t" : "doesn’t"} owe you that night any more.`);
    } catch (e) {
      setErr(failure(e, "That couldn’t be saved. Please try again."));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="lrow">
      <Avatar small mascot={mascotOf(group, turn.userId)} color={colorOf(group, turn.userId)} />
      <div className="col" style={{ minWidth: 0 }}>
        <b>{pending ? `${who} ${many ? "owe" : "owes"}${to ? ` ${to}` : ""} a night` : `${who} made up a night${to ? ` for ${to}` : ""}`}</b>
        <span className="tiny">
          {forWhat}{covers ? ` · ${covers}` : ""}{toWhom ? ` · ${toWhom}` : ""}{status ? ` · ${status}` : ""}
        </span>
      </div>
      {pending ? <span className="chip static sm love">Owed</span> : <span className="chip static sm like">Made up</span>}
      {toMe && pending && (
        <div className="acts">
          {showCall && call && <CallInCard group={group} call={call} userId={userId} act={act} />}
          {!fixed ? (
            <span className="tiny">{from ? `You can ask for it once ${dayLabel(from.date)} has happened.`
              : turn.chosen ? "You can ask for it once their first dinner that week has happened." : "You can ask for it once their dinner with you has happened."}</span>
          ) : confirm && repaid && repay ? (
            <div className="banner wait" role="group" aria-label="Confirm this owed night is made up" style={{ width: "100%" }}>
              <Icon name="info" size={20} />
              <span>Mark {who}’s owed night as made up? {cooked
                ? `They covered your ${dayLabel(repay.date)} cooking night.`
                : `Your ${dayLabel(repay.date)} dinner with them, booked earlier as a free dinner, has happened.`}</span>
              <div className="acts">
                <button type="button" className="btn primary mini" disabled={busy} onClick={() => void callEven()}>{busy ? "Saving…" : "Mark made up"}</button>
                <button type="button" className="btn soft mini" disabled={busy} onClick={() => setConfirm(false)}>Not now</button>
              </div>
            </div>
          ) : calling ? (
            <CallInAsk group={group} userId={userId} act={act} turn={turn} onClose={() => setCalling(false)} />
          ) : open && !cooked ? null : (
            <>
              {reserved && !repaid && <span className="tiny">Once it’s happened, either of you marks it made up.</span>}
              {!reserved && !open && <button type="button" className="btn primary mini" disabled={busy} onClick={() => { setCalling(true); setErr(""); }}>Ask them to cover a night</button>}
              {repaid && <button type="button" className="btn soft mini" disabled={busy} onClick={() => setConfirm(true)}>Mark made up</button>}
            </>
          )}
        </div>
      )}
      {mine && pending && (
        <div className="acts">
          {showCall && call && <CallInCard group={group} call={call} userId={userId} act={act} />}
          {open && !cooked ? null : !choices.length ? (
            <span className="tiny">
              {reserved ? "Once it’s happened, mark it made up here."
                : to ? `${cap(to)} can ask you to cover one of their cooking nights.`
                : `${blocked ? `${dayLabel(blocked.date)}: ${settleProblem(group, turn, blocked, today)} ` : ""}Cook an extra night after ${weekPhrase(turn.week)} to make it up.`}
            </span>
          ) : confirm && meal ? (
            <div className="banner wait" role="group" aria-label="Confirm making up this owed night" style={{ width: "100%" }}>
              <Icon name="info" size={20} />
              <span>{cooked && open?.mealId === meal.id
                ? `Did you cover ${to ? `${to}’s` : "their"} ${dayLabel(meal.date)} cooking night${meal.menu ? ` (${meal.menu})` : ""}? Marking it makes up the night you owed ${weekPhrase(turn.week)}. Made-up nights stay on record.`
                : reserved?.id === meal.id
                  ? `Did ${to || "they"} eat your ${dayLabel(meal.date)} dinner, as booked earlier? Marking it makes up the night you owed ${weekPhrase(turn.week)}. Made-up nights stay on record.`
                  : `Use ${dayLabel(meal.date)}${meal.menu ? ` (${meal.menu})` : ""} to make up ${weekPhrase(turn.week)}? That dinner then counts for the week you owed instead of its own week. Made-up nights stay on record.`}</span>
              <div className="acts">
                <button type="button" className="btn primary mini" disabled={busy} onClick={() => void settle()}>{busy ? "Saving…" : "Mark made up"}</button>
                <button type="button" className="btn soft mini" disabled={busy} onClick={() => setConfirm(false)}>Not now</button>
              </div>
            </div>
          ) : (
            <>
              <label className="sr" htmlFor={"settle-" + turn.id}>Dinner you cooked</label>
              <select id={"settle-" + turn.id} className="input" value={meal?.id ?? ""} disabled={busy} style={{ flex: "1 1 160px" }}
                onChange={(e) => { setPicked(e.target.value); setErr(""); }}>
                {choices.map((d) => <option key={d.id} value={d.id}>{`${dayLabel(d.date)} · ${d.menu || "dinner"}`}</option>)}
              </select>
              <button type="button" className="btn primary mini" disabled={busy} onClick={() => setConfirm(true)}>I made it up</button>
            </>
          )}
        </div>
      )}
      {err && <p className="err" role="alert" style={{ gridColumn: "1 / -1" }}>{err}</p>}
    </div>
  );
}

function OwedNights({ group, userId, act }: { group: GroupState; userId: string; act: Act }) {
  const all = owedTurns(group);
  const mineFirst = (t: OwedTurn) => (t.userId === userId ? 0 : t.toUserId === userId ? 1 : 2);
  const pending = all.filter((t) => t.status === "pending").sort((a, b) => mineFirst(a) - mineFirst(b) || a.week.localeCompare(b.week));
  const done = all.filter((t) => t.status === "fulfilled").sort((a, b) => (b.fulfilledAt ?? 0) - (a.fulfilledAt ?? 0)).slice(0, 8);
  return (
    <section className="card" aria-labelledby="owed-h">
      <div className="row" style={{ alignItems: "flex-start" }}>
        <span className="tile pop" aria-hidden="true" style={{ width: 46, height: 46 }}><Icon name="clock" size={22} /></span>
        <div className="col grow" style={{ gap: 2 }}>
          <span className="kicker" id="owed-h">owed nights</span>
          <span className="h2">{pending.length ? `${plural(pending.length, "cooking night")} to make up` : "No cooking nights owed"}</span>
        </div>
      </div>
      {pending.length + done.length > 0 && (
        <div className="list">
          {[...pending, ...done].map((t) => <OwedRow key={t.id} group={group} turn={t} userId={userId} act={act} />)}
        </div>
      )}
    </section>
  );
}

/**
 * How to pay `to` what you owe them, from their own note (Profile.payNote). A pay link in it is one button, with the
 * amount filled in where their page takes one (see lib/pay-link); several are a button each, side by side, in the
 * order they gave them. Details to paste somewhere (an account number, a
 * phone number, an email address) copy themselves at a tap, and the slip they're on ticks to say so. Anything else is
 * said as they said it. chow only opens the page: the paying, and marking it paid, stay with you.
 */
function PayWay({ note, to, cents, currency, memo }: { note: string; to: string; cents: number; currency: string; memo: string }) {
  const notify = useToast();
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (!copied) return;
    const back = window.setTimeout(() => setCopied(false), 1600);
    return () => window.clearTimeout(back);
  }, [copied]);
  const links = payLinks(note, { cents, currency, memo });
  const link = links[0];
  if (link) {
    const pay = (l: PayLink) => (l.prefilled ? `Pay ${money(cents, currency)} with` : "Pay with");
    return (
      <div className="payway">
        {links.length === 1 ? (
          <a className="btn primary wide" href={link.url} target="_blank" rel="noopener noreferrer">
            {`${pay(link)} ${link.provider}`}
            <Icon name="arrow" size={14} stroke={2.4} />
          </a>
        ) : (
          // More than one way: said once what they're for, then a button each, side by side, named for its page.
          <>
            <span className="payway-lead" aria-hidden="true">{links.every((l) => l.prefilled) ? pay(link) : "Pay with"}</span>
            <div className="payway-ways">
              {links.map((l) => (
                <a key={l.provider} className="btn primary" href={l.url} target="_blank" rel="noopener noreferrer">
                  <span><span className="sr">{pay(l)}</span> {l.provider}</span>
                  <Icon name="arrow" size={14} stroke={2.4} />
                </a>
              ))}
            </div>
          </>
        )}
        {!link.onlyLink && <span className="tiny">{note}</span>}
      </div>
    );
  }
  if (/[\d@]/.test(note)) {
    const copy = () => void copyText(note).then((ok) => { setCopied(ok); notify(ok ? `Copied ${to}’s payment details.` : "Couldn’t copy here."); });
    return (
      <button type="button" className={copied ? "paycopy done" : "paycopy"} onClick={copy}>
        <span><span className="sr">Copy</span> {note}</span>
        <span className="paycopy-ic" aria-hidden="true"><Icon name={copied ? "check" : "copy"} size={14} stroke={copied ? 3 : 2.4} /></span>
      </button>
    );
  }
  return <span className="tiny">{`Pay ${to}: ${note}`}</span>;
}

const sumOf = (lines: Payment[]) => lines.reduce((sum, l) => sum + l.cents, 0);

/**
 * One person's compartment in Settle up: their character, what stands between you as one total each way, how they've
 * said to pay, then the lines it's made of. One line is simply there, with its own button. More fold away under how
 * many weeks they run to, beside one button each way that marks the lot in a single change (see "payment.settle"):
 * what you owe them as sent, or once it all is, as not sent after all; and what they owe you as paid. It names each
 * line with the amount shown here, so all of them are marked or none is.
 */
function SettleWho({ group, p, userId, act }: { group: GroupState; p: PersonDue; userId: string; act: Act }) {
  const notify = useToast();
  const listId = useId();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState<"" | "sent" | "received">("");
  const [err, setErr] = useState("");
  const cur = group.currency;
  const name = firstName(nameOf(group, p.userId));
  const color = colorOf(group, p.userId);
  const note = memberOf(group, p.userId)?.payNote?.trim();
  // One total each way, what's yours to pay first: its amount is the one the block leads with.
  const sums: [string, number][] = [];
  if (p.owe) sums.push([`You owe ${name}`, p.owe]);
  if (p.sent) sums.push([`${cap(name)} to confirm`, p.sent]);
  if (p.owed) sums.push([`${cap(name)} owes you`, p.owed]);
  const many = p.lines.length > 1;
  const under = { mixed: p.owed > 0 && p.owe + p.sent > 0, alone: !many };
  const weeks = new Set(p.lines.map((l) => l.week)).size;
  // What one tap marks: every line you owe them that isn't sent yet, or with none left, every one that is; and every
  // line they owe you. Never more lines than one change takes: past that, each line still has its own button.
  const mine = p.lines.filter((l) => l.from === userId);
  const unsent = mine.filter((l) => !l.sent);
  const send = unsent.length ? unsent : mine;
  const theirs = p.lines.filter((l) => l.to === userId);
  const oneTap = (lines: Payment[]) => lines.length > 0 && lines.length <= SETTLE_MAX;

  async function settle(mark: "sent" | "received", lines: Payment[], value: boolean) {
    if (busy) return;
    setBusy(mark);
    setErr("");
    try {
      await act("payment.settle", { groupId: group.id, mark, userId: p.userId, lines: lines.map((l) => ({ week: l.week, key: l.key, cents: l.cents })), cents: sumOf(lines), value });
      if (mark === "sent" && value) notify(`Marked as sent. ${cap(name)} can confirm it.`);
      if (mark === "received") notify(mine.length ? "Marked as paid." : `Marked as paid. All square with ${cap(name)}.`);
    } catch (e) {
      setErr(failure(e, "That change couldn’t be saved. Please try again."));
    } finally {
      setBusy("");
    }
  }

  return (
    <li className="settle-who" style={{ "--w-soft": `var(--${color}-soft)` } as CSSProperties}>
      <div className="settle-head">
        <Avatar mascot={mascotOf(group, p.userId)} color={color} />
        <div className="settle-sums">
          {sums.map(([label, cents], i) => (
            <div key={label}>{i ? <span>{label}</span> : <b>{label}</b>}<span className="amt tnum">{money(cents, cur)}</span></div>
          ))}
        </div>
      </div>
      {p.owe > 0 && note && <PayWay note={note} to={name} cents={p.owe} currency={cur} memo={group.name} />}
      {many && (
        <div className="settle-foot">
          <button type="button" className="settle-more" aria-expanded={open} aria-controls={listId} onClick={() => setOpen(!open)}>
            <span>{weeks === p.lines.length ? plural(weeks, "week") : plural(p.lines.length, "payment")} <span className="sr">with {name}</span></span>
            <span className="settle-chev" aria-hidden="true"><Icon name="chevronD" size={14} stroke={2.6} /></span>
          </button>
          <div className="acts">
            {oneTap(send) && (
              <button type="button" className="btn soft mini" disabled={!!busy} onClick={() => void settle("sent", send, unsent.length > 0)}>
                {busy === "sent" ? "Saving…" : unsent.length ? `I paid ${name} ${money(sumOf(unsent), cur)}` : "Not sent yet"}
              </button>
            )}
            {oneTap(theirs) && (
              <button type="button" className="btn primary mini" disabled={!!busy} onClick={() => void settle("received", theirs, true)}>
                {busy === "received" ? "Saving…" : `${cap(name)} paid me ${money(sumOf(theirs), cur)}`}
              </button>
            )}
          </div>
        </div>
      )}
      {err && <p className="err" role="alert">{err}</p>}
      {(open || !many) && (
        <div className="list" id={listId}>{p.lines.map((l) => <LedgerRow key={l.key} group={group} l={l} userId={userId} act={act} showWeek under={under} />)}</div>
      )}
    </li>
  );
}

export function MoneyView({ group, userId, week, onWeek, act, onSpots }: {
  group: GroupState; userId: string; week: string; onWeek: (w: string) => void; act: Act; onSpots?: (week: string) => void;
}) {
  // Due now (weeks that are over) and coming up (weeks still running or ahead): see openLines. Totals are of what's due.
  const open = openLines(group, userId, todayIn(group));
  const totals = moneyTotals(open, userId);
  const cur = group.currency;
  const lines = ledger(group, week);
  const holders = group.members.filter((m) => (group.paidSpots[week]?.[m.userId] || 0) > 0);
  // Spots taken before the price or dinner nights changed stay on the terms they were taken at: said, so what they owe
  // below never reads as the price now.
  const kept = holders.flatMap((m) => spotParts(group, week, m.userId)
    .filter((p) => p.cents !== group.weeklyPrice || !sameNights(p.nights, group.nights))
    .map((p) => `${m.userId === userId ? "your" : `${householdOf(group, m.userId)}’s`} ${p.spots === 2 ? "spots" : "spot"} at ${money(p.cents, group.currency)} a week per person, shared over ${joinAnd(nightNames(p.nights))}`));
  const owers = group.members.filter((m) => owedFor(group, m.userId, week).length > 0);
  const per = Math.round(perNight(group));
  const mySpots = group.paidSpots[week]?.[userId] || 0;
  const myOwed = owedFor(group, userId, week).length;
  const myWeek = weekPayOf(group, userId, week);
  const myPending = pendingOwed(group, userId).length;
  const canSpots = !!onSpots && week >= thisMonday(group) && (coverRoom(group, userId, week) > 0 || mySpots > 0 || myOwed > 0 || !!myWeek);

  return (
    <>
      <section className="card hero money" aria-label="Due now">
        <span className="kicker">due now</span>
        <div className="totals">
          <div><span className="tiny">you’re owed</span><b className="tnum">{money(totals.owedToYou, cur)}</b></div>
          <div><span className="tiny">you owe</span><b className="tnum">{money(totals.youOwe, cur)}</b></div>
        </div>
        {totals.sentByYou > 0 && <p className="sub"><b>{money(totals.sentByYou, cur)} you sent</b> is waiting to be confirmed.</p>}
        {(totals.comingFromYou > 0 || totals.comingToYou > 0) && (
          <p className="sub"><b>Coming up:</b> {[totals.comingFromYou ? `you’ll owe ${money(totals.comingFromYou, cur)}` : "", totals.comingToYou ? `you’ll be owed ${money(totals.comingToYou, cur)}` : ""].filter(Boolean).join(" and ")}.</p>
        )}
        <p className="sub">Pay each other however you like, then mark it here. chow never moves money.</p>
      </section>

      {open.due.length > 0 && (
        <section className="card" aria-labelledby="due-h">
          <span className="kicker" id="due-h">settle up</span>
          <ul className="settle">
            {perPerson(open.due, userId).map((p) => <SettleWho key={p.userId} group={group} p={p} userId={userId} act={act} />)}
          </ul>
        </section>
      )}
      {open.coming.length > 0 && (
        <section className="card" aria-labelledby="coming-h">
          <span className="kicker" id="coming-h">coming up</span>
          <p className="tiny">Due once each week is over.</p>
          <div className="list">{open.coming.map((l) => <LedgerRow key={l.key} group={group} l={l} userId={userId} act={act} showWeek running />)}</div>
        </section>
      )}
      {!open.due.length && !open.coming.length && (
        <section className="card empty">
          <Simmer size={56} />
          <span className="h2">{myPending ? "No payments due" : "All square"}</span>
        </section>
      )}

      <OwedNights group={group} userId={userId} act={act} />

      <WeekNav week={week} onWeek={onWeek} />

      <section className="card" aria-labelledby="spot-h">
        <div className="row" style={{ alignItems: "flex-start" }}>
          <span className="tile pop" aria-hidden="true" style={{ width: 46, height: 46 }}><Icon name="ticket" size={22} /></span>
          <div className="col grow" style={{ gap: 2 }}>
            <span className="kicker" id="spot-h">paid spots</span>
            <span className="h2">{group.weeklyPrice ? `${money(group.weeklyPrice, group.currency)} a week per person` : "Free spots"}</span>
            {group.weeklyPrice > 0 && <span className="sub">{`Each night’s share, ${money(per, group.currency)}, goes to whoever cooks it.`}</span>}
          </div>
        </div>
        <div className="row" style={{ gap: 8 }}>
          {holders.length ? (
            <>
              <span className="stackav" aria-hidden="true">{holders.map((m) => <Avatar key={m.userId} small mascot={m.mascot} color={m.color} />)}</span>
              <span className="tiny">
                {joinAnd(holders.map((m) => {
                  const n = group.paidSpots[week]?.[m.userId] || 0;
                  return (m.userId === userId ? "You" : m.name) + (n > 1 ? ` (${n})` : "");
                }))} {holders.length === 1 && holders[0]?.userId !== userId ? "has" : "have"} paid spots {weekPhrase(week)}.
              </span>
            </>
          ) : <span className="tiny">No paid spots {weekPhrase(week)}.</span>}
        </div>
        {kept.length > 0 && <p className="tiny">{`Kept as agreed: ${joinAnd(kept)}.`}</p>}
        {owers.length > 0 && (
          <div className="row" style={{ gap: 8 }}>
            <span className="stackav" aria-hidden="true">{owers.map((m) => <Avatar key={m.userId} small mascot={m.mascot} color={m.color} />)}</span>
            <span className="tiny">
              {joinAnd(owers.map((m) => {
                const n = owedFor(group, m.userId, week).length;
                return (m.userId === userId ? "You" : m.name) + (n > 1 ? ` (${n})` : "");
              }))} {owers.length === 1 && owers[0]?.userId !== userId ? "owes" : "owe"} a cooking night for {weekPhrase(week)} instead of paying.
            </span>
          </div>
        )}
        {mySpots > 0 && spotWeek(group, userId, week, todayIn(group)) === "spot" && !memberOf(group, userId)?.spot?.paused && (
          <p className="tiny">{`Your ${mySpots === 2 ? "spots" : "spot"} ${weekPhrase(week)} ${mySpots === 2 ? "come" : "comes"} from your ongoing paid spot.`}</p>
        )}
        {canSpots && (
          <button type="button" className={mySpots || myOwed || myWeek ? "btn soft wide" : "btn primary wide"} onClick={() => onSpots?.(week)}>
            {mySpots || myOwed || myWeek ? `Change your cover for ${weekPhrase(week)}` : `Can’t cook ${weekPhrase(week)}? ${canAddSpots(memberOf(group, userId)) ? "Pay or owe" : "Owe a night"}`}
          </button>
        )}
      </section>

      <section className="card" aria-labelledby="ledger-h">
        <span className="kicker" id="ledger-h">breakdown · week of {shortDate(week)}</span>
        {lines.length
          ? <div className="list">{lines.map((l) => <LedgerRow key={l.key} group={group} l={l} userId={userId} act={act} />)}</div>
          : <p className="sub">No payments owed {weekPhrase(week)}.</p>}
      </section>
    </>
  );
}
