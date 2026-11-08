"use client";

import { Fragment, useId, useState, type FormEvent } from "react";
import type { Bootstrap, GroupState } from "../lib/types";
import type { Act } from "../lib/use-chow";
import { ledger, monday, owedCook, spotParts, spotWeek, waitingOn, weekPayOf } from "../lib/calculations";
import {
  NO_DRAFT, coverChoice, coverFacts, coverFields, coverFloor, coverOptions, coverRest, coverSame, coverWeekPay, hasCover, pickWay,
  type CoverDraft, type CoverOption, type CoverWay,
} from "../lib/cover-choice";
import { takesRole } from "../lib/joining";
import { withBase } from "../lib/base-path";
import { Icon, type IconName } from "./icons";
import { Household, Seg, Simmer, money, useToast } from "./ui";
import { StatusChip, allListings, isSample } from "./discovery";
import { platesLost, shareWords, tryChange } from "./usual-week";
import {
  allergenList, cap, copyText, dayLabel, dayName, dayOfMonth, dayShort, dayVars, failure, fmtTime, householdNames, householdOf, joinAnd, todayIn,
  memberOf, nameOf, nightDates, nightNames, nightPayHelp, owedFor, owedRuleText, peopleFor, shortDate, thisMonday, weekPhrase,
  dinnerOn,
} from "./kit";

/* ---------- light or dark, per device ---------- */

const MODE_KEY = "chow.mode";
type Mode = "auto" | "light" | "dark";
/** The app's background in each mode, as globals.css has it: what the phone paints behind the status bar. */
const THEME_COLOR = { light: "#EEF2F5", dark: "#171C26" };
export function applyMode(m: string | null) {
  const el = document.documentElement;
  if (m === "light" || m === "dark") el.setAttribute("data-mode", m);
  else el.removeAttribute("data-mode");
  // The theme-color tags in the layout follow the system's choice; a choice made here overrides both of them.
  for (const meta of document.querySelectorAll<HTMLMetaElement>('meta[name="theme-color"]')) {
    const system = meta.media.includes("dark") ? "dark" : "light";
    meta.content = THEME_COLOR[m === "light" || m === "dark" ? m : system];
  }
}
export function loadMode() {
  try { applyMode(localStorage.getItem(MODE_KEY)); } catch { /* storage off */ }
}
/** The device's choice, read as the picker opens. It only ever opens on a page already up, so there's no server render to match. */
function savedMode(): Mode {
  try {
    const m = localStorage.getItem(MODE_KEY);
    return m === "light" || m === "dark" ? m : "auto";
  } catch { return "auto"; }
}
export function ModePicker() {
  const [mode, setMode] = useState<Mode>(savedMode);
  const choose = (m: Mode) => {
    setMode(m);
    try { localStorage.setItem(MODE_KEY, m); } catch { /* storage off */ }
    applyMode(m);
  };
  return (
    <div className="field">
      <span className="kicker">light or dark</span>
      <Seg label="Light or dark" value={mode} onChange={choose}
        options={[{ value: "auto", label: "Auto" }, { value: "light", label: "Light" }, { value: "dark", label: "Dark" }]} />
      <span className="tiny">Only changes this device.</span>
    </div>
  );
}

/* ---------- your groups ---------- */

export function GroupsSheet({ data, currentId, onSelect, onDiscover, onCreate, onInviteCode, onOpenListing, onSignOut, signingOut }: {
  data: Bootstrap; currentId: string | null; onSelect: (id: string) => void; onDiscover: () => void; onCreate: () => void;
  onInviteCode: () => void; onOpenListing: (id: string) => void; onSignOut: () => void; signingOut: boolean;
}) {
  const requests = allListings(data).filter((g) => !isSample(g.id) && (g.relationship === "pending" || g.relationship === "declined"));
  return (
    <div className="form">
      {data.groups.length > 0 ? (
        <ul className="plain">
          {data.groups.map((g) => (
            <li key={g.id}>
              <div className="prow">
                <Household people={peopleFor(g.eligibility)} color={g.color} size={42} />
                <span className="nm"><b>{g.name}</b><span className="tiny">Around {g.area} · {nightNames(g.nights).join(", ")}</span></span>
                {g.id === currentId
                  ? <span className="chip static sm like"><Icon name="check" size={13} stroke={3} /> Open</span>
                  : <button type="button" className="btn soft mini" onClick={() => onSelect(g.id)}>Switch</button>}
              </div>
            </li>
          ))}
        </ul>
      ) : (
        <p className="sub">You’re not in a group yet. Find one on the map, or start your own.</p>
      )}

      {requests.length > 0 && (
        <section className="well" aria-labelledby="req-mine-h">
          <span className="kicker" id="req-mine-h">your requests</span>
          <ul className="plain">
            {requests.map((g) => (
              <li key={g.id}>
                <button type="button" className="prow rowbtn" onClick={() => onOpenListing(g.id)}>
                  <Household people={peopleFor(g.eligibility)} color={g.color} size={34} />
                  <span className="nm"><b>{g.name}</b><span className="tiny">Around {g.area}</span></span>
                  <StatusChip g={g} data={data} />
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}

      <button type="button" className="btn primary wide" onClick={onDiscover}><Icon name="map" size={18} /> Find groups on the map</button>
      <div className="btn-row">
        <button type="button" className="btn soft" onClick={onCreate}>Start a group</button>
        <button type="button" className="btn soft" onClick={onInviteCode}>Have an invite?</button>
      </div>
      {data.user && (
        <p className="tiny center">
          {`Signed in as ${data.profile?.name || data.user.name}. `}
          <button type="button" className="linkbtn" disabled={signingOut} onClick={onSignOut}>{signingOut ? "Signing out…" : "Sign out"}</button>
        </p>
      )}
    </div>
  );
}

/* ---------- covering a week without cooking: one choice of owing a night or a shared paid spot ---------- */

const WAY_ICONS: Record<CoverWay, IconName> = { now: "check", owe: "clock", mix: "people", spots: "plate", none: "x" };

/**
 * Every way this household can cover the rest of a week, as one choice (see coverOptions): what's saved first, then a
 * night owed to a cook chosen here, for a couple one way each, a shared paid spot, or dropping what can be. Only the way
 * picked is saved, its details shown beneath it, so the week is never paid or owed for twice: picking another way drops
 * the unsaved picks of the one left, and nothing changes until Save. What can't change any more stays as it is: spots
 * and owed nights once the week has started, and an earlier payment to one cook for the week (a kind no longer made),
 * once it's marked or its week has started. Swapping a night you cook with someone, for pay or a night owed, is from
 * that night (see CantMakeIt): said here, never offered for a week. Taking part as a cook, there's nothing to owe or
 * add, as a cook is in for every dinner: what's saved can only be kept or dropped (see needsCover). Nights already
 * saved keep their cook. It opens on what's saved, with nothing new picked.
 */
export function CoverSheet({ group, userId, week, act, onClose }: {
  group: GroupState; userId: string; week: string; act: Act; onClose: () => void;
}) {
  const notify = useToast();
  const id = useId();
  const me = memberOf(group, userId);
  const today = todayIn(group);
  const facts = coverFacts(group, userId, week, today);
  const savedSpots = group.paidSpots[week]?.[userId] || 0;
  const savedTurns = owedFor(group, userId, week);
  const savedOwed = savedTurns.length;
  const credits = facts?.credits ?? 0;
  const room = Math.max(0, (me?.diners.length ?? 0) - credits);
  const household = group.contributionRule === "household";
  const wp = weekPayOf(group, userId, week);
  // Until you choose, the week as saved: nothing new is picked for you, and nothing changes until Save.
  const [draft, setDraft] = useState<CoverDraft>(NO_DRAFT);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  if (!me || !facts) return null;
  const n = me.diners.length;
  const two = n === 2;
  const phrase = weekPhrase(week);
  const started = facts.started;
  const asCook = facts.asCook;
  const past = week < thisMonday(group) || nightDates(group, week).every((d) => d < today);
  const price = group.weeklyPrice;
  const cooks = facts.cooks;
  const wpCook = wp ? householdOf(group, wp.toUserId) : "";
  const lines = ledger(group, week);
  const wpLine = lines.find((l) => l.kind === "week" && l.from === userId);
  const wpMarked = !!wpLine?.sent || !!wpLine?.received;
  const wpFixed = !!facts.pay?.fixed;
  const saved = hasCover(facts);
  // One choice: the ways on offer, the one picked, the week it would save, and what it still needs (see coverChoice).
  const options = coverOptions(facts);
  const { way, target, missing } = coverChoice(facts, draft);
  const floor = coverFloor(facts), rest = coverRest(facts);
  const same = !way || way === "now" || (!!target && coverSame(facts, target));
  // What's sent for the earlier payment to one cook: left out to keep it, or none to stop it.
  const weekPay = target ? coverWeekPay(facts, target.pay) : undefined;
  // Why that payment is held as it is, said beside it.
  const wpNote = !wp ? "" : wpMarked
    ? ` It’s marked ${wpLine?.received ? "paid" : "sent"} in Money, so it stays as agreed.${started ? "" : " To stop it, undo that mark in Money first."}`
    : started ? " The week has started, so it stays as agreed." : "";
  // A new owed night goes to the cook you choose below, one of this week's cooks. Nights already saved keep the cook
  // named on them; older unnamed ones go to the cook of your first dinner this week, or of the day you picked, and
  // nights saved before cooks were named are owed to the group.
  const oweId = cooks.includes(draft.oweTo) ? draft.oweTo : "";
  const newTo = oweId ? householdOf(group, oweId) : "the cook you choose";
  const legacy = savedOwed > 0 && savedTurns.every((t) => t.toUserId === undefined);
  const picked = savedTurns.find((t) => t.status === "pending" && t.date && !t.toUserId)?.date;
  const named = savedTurns.find((t) => t.toUserId)?.toUserId ?? (picked ? null : owedCook(group, userId, week));
  const owedTo = named ? householdOf(group, named) : picked ? `whoever cooks ${dayName(picked)} for you` : `the cook of your first dinner ${phrase}`;
  // Who the nights saved are owed to, every cook named on them.
  const owedNames = legacy ? "the group"
    : joinAnd([...new Set(savedTurns.flatMap((t) => (t.toUserId ? [t.toUserId] : [])))].map((c) => householdOf(group, c))) || owedTo;
  // Owing another night waits for who you'll owe.
  const adds = !!target && target.owed > savedOwed;
  const fields = target && !missing && !same ? coverFields(facts, target, week, oweId) : null;
  // What the change does to your usual week, by the server's own rules: a regular night claimed once nothing else
  // covers the week, or automatic plates going with the cover they relied on.
  const tried = fields ? tryChange(group, me, "week.cover", fields) : null;
  const lost = platesLost(group, userId, tried?.next ?? null);
  const usual = tried?.next?.dinners.find((d) => d.cookId === userId && d.planned && monday(d.date) === week && !group.dinners.some((x) => x.id === d.id));

  /** Each night's share of the chosen spots goes to whoever cooks it: Money's split, run on a draft of this week. */
  function shares(spots: number): string {
    const draftGroup: GroupState = { ...group, paidSpots: { ...group.paidSpots, [week]: { ...group.paidSpots[week], [userId]: spots } } };
    return shareWords(draftGroup, userId, week);
  }

  // Words for the ways. What stays whatever you pick, for the reasons beside them.
  const spotWord = price ? "paid spot" : "free spot";
  const floorParts = [
    floor.spots ? `your ${spotWord}${floor.spots === 2 ? "s" : ""}` : "",
    floor.owed ? `your owed night${floor.owed === 2 ? "s" : ""}` : "",
    wpFixed && wp ? `your payment to ${wpCook}` : "",
  ].filter(Boolean);
  const keptParts = [credits ? "your cooking" : "", ...floorParts].filter(Boolean);
  const keptBy = joinAnd(keptParts);
  const keptVerb = keptParts.length > 1 || floor.spots === 2 || floor.owed === 2 ? "cover" : "covers";
  // A way for whoever's left: you, or the other one of a couple once cooking or what stays covers one of you.
  const forRest = two && rest < n ? " for the other one of you" : "";
  const nowParts = [
    wp ? `an earlier payment to ${wpCook} for the week` : "",
    savedSpots ? (savedSpots === 2 ? `${spotWord}s for both of you` : `a ${spotWord}${two ? " for one of you" : ""}`) : "",
    savedOwed ? `owing ${owedNames} ${savedOwed === 2 ? "two nights" : "a night"}` : "",
  ].filter(Boolean);
  const nowAbout = [
    wp ? `${money(wp.cents, group.currency)} to ${wpCook} for the whole of ${phrase}, a kind of payment chow no longer makes. It stays as it is, or stops.${wpNote}` : "",
    // Spots taken before the group's price changed stay at theirs, free or not (see spotParts).
    savedSpots ? (spotParts(group, week, userId).some((p) => p.cents > 0) ? `Shared night by night among whoever cooks. ${shares(savedSpots)}` : "Spots are free in this group.") : "",
    savedOwed ? (legacy
      ? `No money changes hands. Cook ${savedOwed === 2 ? "two extra nights" : "an extra night"} in a later week to make ${savedOwed === 2 ? "them" : "it"} up.`
      : `No money now. Later, ${named ? owedNames : "they"} can ask you to cover ${savedOwed === 2 ? "two" : "one"} of their cooking nights; you can accept or decline.`) : "",
  ].filter(Boolean).join(" ");
  // A couple's one split: a spot for one of you, an owed night for the other. A cook's only ever keeps a spot saved.
  const mixText = `${asCook ? `Keep a ${spotWord}` : `A ${price ? "shared paid spot" : "free spot"}`} for one of you, owe a night for the other`;
  const noneTitle = floorParts.length ? `Keep only ${joinAnd(floorParts)}`
    : asCook ? `Drop ${joinAnd(nowParts)}`
    : wp && !savedSpots && !savedOwed ? `Stop the earlier payment to ${wpCook}`
    : two && credits ? "Only the one of you your cooking covers"
    : two ? `Neither of you ${phrase}` : `No cover ${phrase}`;
  // What saved goes once the way picked is saved instead: said before saving, never done until then.
  const drops = !target || same ? [] : [
    wp && weekPay === null ? `your earlier ${money(wp.cents, group.currency)} to ${wpCook} for the week` : "",
    target.spots < savedSpots ? (target.spots ? `one of your ${spotWord}s` : `your ${spotWord}${savedSpots === 2 ? "s" : ""}`) : "",
    target.owed < savedOwed ? (target.owed ? "one of your owed nights" : `your owed night${savedOwed === 2 ? "s" : ""} to ${owedNames}`) : "",
  ].filter(Boolean);

  /** Picks one way. Nothing is saved yet. */
  function choose(w: CoverWay) {
    setDraft((d) => pickWay(d, w));
    setErr("");
  }

  function title(o: CoverOption): string {
    if (o.way === "now") return `${cap(joinAnd(nowParts))} (now)`;
    if (o.way === "owe") return !two || forRest ? `Owe a cook a night${forRest}` : household ? "Owe a cook one night for both of you" : "Owe a cook a night for one or both of you";
    if (o.way === "mix") return "Cover each of you a different way";
    if (o.way === "spots") {
      if (asCook) return two ? `Keep only a ${spotWord} for one of you` : `Keep only your ${spotWord}`;
      const s = price ? "shared paid spot" : "free spot";
      return !two ? `Take a ${s}` : forRest ? `A ${s}${forRest}` : `${cap(s)}s for one or both of you`;
    }
    return noneTitle;
  }
  function about(o: CoverOption): string {
    if (o.way === "now") return nowAbout;
    if (o.way === "owe") {
      if (o.off === "household") return `${cap(keptBy)} already ${keptVerb} one of you, and an owed night covers your whole household.`;
      if (o.off === "cooks") return `Nobody else is cooking ${phrase} yet, so there’s nobody to owe. Once someone claims a night you can owe them, or ask for dinner on an open night and owe whoever cooks it.`;
      return `No money now. You’ll owe the cook you choose ${two && !household && !forRest ? "a night for each of you it covers" : "a night"}. Later, they can ask you to cover one of their cooking nights; you can accept or decline.`;
    }
    if (o.way === "mix") return `${mixText}. Saved together, so nobody’s covered twice.`;
    if (o.way === "spots") {
      if (asCook) return price ? `${savedSpots === 2 ? `One of the ${spotWord}s` : `The ${spotWord}`} you already have, shared night by night among whoever cooks ${phrase}.` : "Spots are free in this group.";
      return price
        ? `${money(price, group.currency)} a week per person, for every dinner ${phrase}, split night by night. Each night’s share goes to whoever cooks it.`
        : "Spots are free in this group.";
    }
    if (asCook) return `You take part as a cook, so you’re in for every dinner ${phrase} without it.`;
    return `${two && credits ? `The other one of you sits ${phrase} out.` : `Only cooking gets you dinners ${phrase}.`} Plates you’ve booked need other cover.`;
  }

  const kSeg = (labels: [string, string]) => (
    <Seg label="Who it covers" value={draft.k === 2 ? "both" : draft.k === 1 ? "one" : null} disabled={busy}
      options={[{ value: "one", label: labels[0] }, { value: "both", label: labels[1] }]}
      onChange={(v) => { setDraft((d) => ({ ...d, k: v === "both" ? 2 : 1 })); setErr(""); }} />
  );
  const oweSelect = (
    <>
      <label className="kicker" htmlFor={`${id}-owe`}>who you’ll owe</label>
      <select id={`${id}-owe`} className="input" value={oweId} disabled={busy}
        onChange={(e) => { const to = e.target.value; setDraft((d) => ({ ...d, oweTo: to })); setErr(""); }}>
        <option value="" disabled>Choose a cook…</option>
        {cooks.map((c) => <option key={c} value={c}>{householdOf(group, c)}</option>)}
      </select>
      <span className="tiny">{oweId
        ? `${cap(newTo)} can later ask you to cover one of their cooking nights. It stays owed to them, whoever you eat with ${phrase}.`
        : `Anyone cooking ${phrase}. Only the cook you choose can ask for the night back.`}</span>
    </>
  );
  const owedStays = !!target && !adds && target.owed > 0 && target.owed === savedOwed
    ? <span className="tiny">{`Your owed ${target.owed === 2 ? "nights stay" : "night stays"} with ${owedNames}.`}</span> : null;
  /** The details of the way picked, beneath it: who gets owed, and for a couple, how many of you. */
  function details(o: CoverOption) {
    if (o.way === "owe" && (o.ks.length > 1 || adds || owedStays)) {
      return (
        <div className="col" style={{ gap: 8 }}>
          {o.ks.length > 1 && kSeg(["One of you, one night", "Both of you, two nights"])}
          {adds && cooks.length > 0 && oweSelect}
          {owedStays}
        </div>
      );
    }
    if (o.way === "mix") {
      return (
        <div className="col" style={{ gap: 8 }}>
          {adds && cooks.length > 0 && oweSelect}
          {owedStays}
          {price > 0 && !!target?.spots && <span className="tiny">{`The shared paid spot: ${shares(target.spots)}`}</span>}
        </div>
      );
    }
    if (o.way === "spots" && (o.ks.length > 1 || (price > 0 && !!target))) {
      return (
        <div className="col" style={{ gap: 8 }}>
          {o.ks.length > 1 && kSeg(price ? [`One of you, ${money(price, group.currency)}`, `Both of you, ${money(price * 2, group.currency)}`] : ["One of you", "Both of you"])}
          {price > 0 && !!target && <span className="tiny">{shares(target.spots)}</span>}
        </div>
      );
    }
    return null;
  }

  async function save() {
    if (busy || !fields || !target) return;
    setBusy(true);
    setErr("");
    try {
      await act("week.cover", { groupId: group.id, ...fields });
      const stopped = weekPay === null ? `Your payment to ${wpCook} for ${phrase} is stopped.` : "";
      notify(adds
        ? `${!household && target.owed - savedOwed === 2 ? "Two owed nights" : "Owed night"} saved. You’re in ${phrase}. Later, ${newTo} can ask you to cover one of their cooking nights.${stopped ? ` ${stopped}` : ""}`
        : stopped ? `${stopped}${target.spots || target.owed ? ` Cover saved for ${phrase}.` : ""}`
        : target.spots || target.owed ? `Cover saved for ${phrase}.` : `No paid spots or owed nights for ${phrase}.`);
      onClose();
    } catch (e) {
      setErr(failure(e, "Your cover couldn’t be saved. Please try again."));
    } finally {
      setBusy(false);
    }
  }

  if (past) {
    return (
      <div className="form">
        <p className="sub">That week is over, so its cover can’t change now.</p>
        <button type="button" className="btn ghost wide" onClick={onClose}>Close</button>
      </div>
    );
  }
  // Swapping a night you cook with someone, for pay or a night owed, is from that night (see CantMakeIt): said where
  // people look for it, never offered for a week.
  const payNight = ` Cooking a night ${phrase} you can’t make? ${cap(nightPayHelp(group))}.`;
  if ((room === 0 || asCook) && !savedSpots && !savedOwed && !wp) {
    return (
      <div className="form">
        <div className="row" style={{ alignItems: "flex-start" }}>
          <Simmer size={52} />
          <p className="sub">{asCook
            ? `You take part as a cook, so you’re in for every dinner ${phrase}, whether or not you cook. There’s nothing to pay or owe.`
            : `Your cooking already covers ${two ? "both of you" : "you"} ${phrase}, so there’s nothing to owe.`}{payNight}</p>
        </div>
        <button type="button" className="btn ghost wide" onClick={onClose}>Close</button>
      </div>
    );
  }
  // Shared paid spots come after owing a night: another way to cover the week, not a second one. A cook's are only ever
  // the ones saved, so they're not offered as another way.
  const secondary = !asCook && price > 0 && options.some((o) => o.way === "owe" || o.way === "mix");
  const takesSpots = takesRole(group, "paid");
  return (
    <div className="form">
      <div className="row" style={{ alignItems: "flex-start" }}>
        <span className="tile pop" aria-hidden="true" style={{ width: 52, height: 52 }}><Icon name="ticket" size={24} /></span>
        <p className="sub">{asCook
          ? `You take part as a cook, so you’re in for every dinner ${phrase} without paying or owing. What’s saved for ${phrase} from before can stay, or go while the week hasn’t started.`
          : `Can’t cook ${phrase}? Pick one way to cover it: ${price ? "owe a cook a night, or take a shared paid spot" : "owe a cook a night, or take a free spot"}. Only the way you pick is saved.${two && credits ? " Your cooking already covers one of you." : ""}`}</p>
      </div>
      <p className="tiny well">{asCook ? payNight.trim() : `${owedRuleText(group.contributionRule, n)} Covering their night doesn’t count as your own cooking that week.${payNight}`}</p>
      <fieldset className="field">
        <legend className="kicker">how to cover {phrase}</legend>
        <div className="opts">
          {options.map((o) => {
            const on = way === o.way;
            return (
              <Fragment key={o.way}>
                {o.way === "spots" && secondary && <span className="tiny">Or share the cost among that week’s cooks instead:</span>}
                <label className={"opt wide" + (on ? " on" : "") + (o.off ? " off" : "")}>
                  <input type="radio" name={`cover-${week}`} checked={on} disabled={busy || !!o.off} onChange={() => choose(o.way)} />
                  <span className="tile" aria-hidden="true" style={{ width: 38, height: 38 }}><Icon name={WAY_ICONS[o.way]} size={18} /></span>
                  <span className="col" style={{ minWidth: 0 }}>
                    <b>{title(o)}</b>
                    <span className="tiny">{about(o)}</span>
                  </span>
                </label>
                {on && details(o)}
              </Fragment>
            );
          })}
        </div>
      </fieldset>
      {asCook && (savedSpots > 0 || takesSpots) && (
        <p className="tiny">{`${savedSpots ? `You take part as a cook, so you don’t add ${spotWord}s.` : `${cap(spotWord)}s are a different way to take part.`}${takesSpots ? ` Switch to a ${spotWord} in People to take them.` : ""}`}</p>
      )}
      {drops.length > 0 && <p className="tiny">{`Saving this ${way === "none" ? "drops" : "replaces"} ${joinAnd(drops)}.`}</p>}
      {price > 0 && !!target?.spots && (
        <p className="tiny">You pay each cook yourself, however your group likes, and mark it in Money. chow never moves money.</p>
      )}
      {usual && <p className="tiny">{`With nothing else covering ${phrase}, your usual ${dayName(usual.date)} is claimed for it: cooking covers you.`}</p>}
      {lost.length > 0 && <p className="tiny warn">{`Your automatic plates on ${joinAnd(lost.map(dayLabel))} go with this cover.`}</p>}
      {started && <p className="tiny">This week’s dinners have started, so cover can be added but not dropped or swapped.</p>}
      {/* An ongoing spot leaves a week set here alone from then on, so a choice made by hand sticks. */}
      {me.spot && !me.spot.paused && fields && spotWeek(group, userId, week, today) !== "hand" && (
        <p className="tiny">{`${spotWeek(group, userId, week, today) === "spot" ? `Your ongoing ${spotWord} covers ${phrase} now. ` : ""}Saving sets ${phrase} by hand: your ongoing ${spotWord} leaves it as you set it, and carries on the weeks after.`}</p>
      )}
      {tried?.problem && <p className="err" role="alert">{tried.problem}</p>}
      {err && <p className="err" role="alert">{err}</p>}
      <div className="col" style={{ gap: 10 }}>
        <button type="button" className="btn primary wide" disabled={busy || !fields || !!tried?.problem} onClick={() => void save()}>
          {busy ? "Saving…" : same ? (saved ? "That’s what you have" : "Pick an option")
            : missing === "k" ? "Choose who it covers" : missing === "mix" ? "Choose how to split it"
            : missing === "oweTo" ? "Choose who you’ll owe"
            : "Save cover"}
        </button>
        <button type="button" className="btn ghost wide" onClick={onClose}>Not now</button>
      </div>
    </div>
  );
}

/* ---------- the week's menu, shareable ---------- */

export function MenuSheet({ group, userId, week, onClose }: { group: GroupState; userId: string; week: string; onClose: () => void }) {
  const [copied, setCopied] = useState(false);
  const notify = useToast();
  const today = todayIn(group);
  const dates = nightDates(group, week);
  const who = (cookId: string) => (cookId === userId ? "You’re cooking" : `${householdNames(memberOf(group, cookId)?.diners ?? [{ name: nameOf(group, cookId) }])} cooking`);
  const title = week === thisMonday(group) ? "This week’s menu" : `Menu for ${weekPhrase(week)}`;

  async function copyMenu() {
    const lines = [`${title}, ${group.name}`];
    for (const day of dates) {
      const d = dinnerOn(group, day);
      const head = `${dayShort(day)} ${dayOfMonth(day)}: `;
      if (!d) { lines.push(head + "open night"); continue; }
      if (d.replacing) { lines.push(head + "replacement cook needed"); continue; }
      const bits = [d.menu || "menu coming soon", (d.cookId === userId ? "I’m" : cap(nameOf(group, d.cookId)) + " is") + " cooking"];
      if (d.allowTable) bits.push("table " + fmtTime(d.time));
      if (d.allowPickup) bits.push("pickup " + fmtTime(d.pickupTime));
      lines.push(head + bits.join(", "));
    }
    if (await copyText(lines.join("\n"))) { setCopied(true); setTimeout(() => setCopied(false), 1800); }
    else notify("Couldn’t copy here. A screenshot works too.");
  }

  return (
    <div className="form">
      <div className="menu-card">
        <div className="menu-head">
          <Simmer size={44} />
          <span className="kicker">{title}</span>
          <span className="h2">{group.name}</span>
          <span className="tiny">Week of {shortDate(week)}</span>
        </div>
        {dates.map((day) => {
          const d = dinnerOn(group, day);
          const times = d ? [d.allowTable ? `Table ${fmtTime(d.time)}` : "", d.allowPickup ? `Pickup ${fmtTime(d.pickupTime)}` : ""].filter(Boolean).join(" · ") : "";
          const al = d ? allergenList(d.allergens) : [];
          return (
            <div key={day} className={"menu-row" + (d ? "" : " open") + (day < today ? " past" : "")} style={dayVars(day)}>
              <div className="menu-day"><b>{dayShort(day)}</b><span>{dayOfMonth(day)}</span></div>
              <div className="col" style={{ gap: 3, minWidth: 0 }}>
                <span className="dish">{d?.replacing ? "Replacement cook needed" : d ? d.menu || "Menu coming soon" : "Open night"}</span>
                <span className="tiny">{d?.replacing ? "Given up, so nobody’s cooking it yet" : d ? who(d.cookId) : day >= today && waitingOn(group, day).length ? "Waiting for a cook" : "Nobody’s cooking yet"}{times ? ` · ${times}` : ""}</span>
                {al.length > 0 && <span className="tiny allergens">Contains {joinAnd(al.map((a) => a.toLowerCase()))}</span>}
              </div>
              <span />
            </div>
          );
        })}
        <p className="tiny menu-foot">{group.weeklyPrice ? `Paid spots are ${money(group.weeklyPrice, group.currency)} a week.` : "Spots are free."}</p>
      </div>
      <button type="button" className="btn soft wide" onClick={() => void copyMenu()}><Icon name="copy" size={16} stroke={2.3} /> {copied ? "Copied" : "Copy as text"}</button>
      <button type="button" className="btn ghost wide" onClick={onClose}>Close</button>
    </div>
  );
}

/* ---------- have an invite? ---------- */

export function parseInvite(raw: string): string {
  const t = raw.trim();
  if (!t) return "";
  try {
    const c = new URL(t).searchParams.get("invite");
    if (c) return c.trim();
  } catch { /* not a full link */ }
  const m = /invite=([A-Za-z0-9_-]+)/.exec(t);
  if (m?.[1]) return m[1];
  const bare = t.replace(/\s+/g, "");
  return /^[A-Za-z0-9_-]{6,128}$/.test(bare) ? bare : "";
}

export function InviteCodeSheet({ onClose }: { onClose: () => void }) {
  const [text, setText] = useState("");
  const [err, setErr] = useState("");
  const [going, setGoing] = useState(false);
  function go(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const code = parseInvite(text);
    if (!code) { setErr("That doesn’t look like an invite. Paste the whole link, or the code at the end of it."); return; }
    setGoing(true);
    window.location.assign(withBase("/") + "?invite=" + encodeURIComponent(code));
  }
  return (
    <form className="form" onSubmit={go} noValidate>
      <p className="sub">Paste the link a host sent you. We’ll open their group so you can ask to join.</p>
      <div className="field">
        <label className="kicker" htmlFor="invite-in">invite link or code</label>
        <input id="invite-in" className="input" autoComplete="off" autoCapitalize="off" spellCheck={false} value={text}
          placeholder="https://…/?invite=…" onChange={(e) => { setText(e.target.value); setErr(""); }} />
      </div>
      {err && <p className="err" role="alert">{err}</p>}
      <div className="col" style={{ gap: 10 }}>
        <button type="submit" className="btn primary wide" disabled={going || !text.trim()}>{going ? "Opening…" : "Open invite"}</button>
        <button type="button" className="btn ghost wide" onClick={onClose}>Cancel</button>
      </div>
    </form>
  );
}
