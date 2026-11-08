"use client";

import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import type { Action, GroupState, JoinRequest, JoiningRole, Member, SpotTerms } from "../lib/types";
import type { Act } from "../lib/use-chow";
import { getCookLocation } from "../lib/cook-location";
import { isDemoGroup } from "../lib/demo-groups";
import { leaveBlockers } from "../lib/domain";
import { addDays, coverage, dinnerRequests, monday, nextWeek, planWeeks, sameTerms, spotTerms, spotTotal, spotWeek, weekStarted, type SpotStatus } from "../lib/calculations";
import { canAddSpots, joiningRoles, roleName, roleNoun, rolesNoun, takesEvery, takesRole } from "../lib/joining";
import { Icon, type IconName } from "./icons";
import { Avatar, Household, Seg, money, useToast } from "./ui";
import { SpotTermsFacts } from "./discovery";
import { MyRecipes, type RecipeMake } from "./saved-recipes";
import { FeedCard } from "./calendar-feed";
import { UsualWeekCard, platesLost, tryChange } from "./usual-week";
import {
  COOK_IN, COVER_RULE, DAY_LONG, ELIGIBILITY_LABEL, RULE_LABEL, ago, cap, copyText, dayLabel, dinerCount, eligibilityText, failure, firstName, fits, foodStyleLabel, foodStyleText, inviteUrl, isHostIn,
  joinAnd, londonToday, longDate, nightLongNames, nightPayHelp, owedRuleText, pendingOwed, plural, ruleText, shortDate, spotPrice, spotSplit, useOrigin,
} from "./kit";

type Props = {
  group: GroupState;
  userId: string;
  act: Act;
  onSettings: () => void;
  onProfile: () => void;
  /** Opens your own saved recipes, which belong to your account rather than this group: on one of them, or the whole list. */
  onRecipes: (id?: string) => void;
  /** Opens your saved recipes on making a new one, written by hand or planned with AI. */
  onNewRecipe: (how: RecipeMake) => void;
  onAddLocation: () => void;
  onLeft: () => void;
  /** Your usual week: set up, changed or stopped in its sheet. */
  onPlan?: () => void;
  /** Opens the cooking form on a date: a usual night's menu, or a night to cook yourself. */
  onCook?: (date: string) => void;
  /** Your calendar feed, as a path under the app, to subscribe to once (see Bootstrap.calendar). */
  calendar?: string;
  /** One week's own cover: paid spots or owed nights, set by hand. */
  onSpots?: (week: string) => void;
};

const ROLE = { owner: "Owner", host: "Host", member: "" } as const;
// Around the table: this many households' faces, then a count of the rest.
const FACES = 5;
// Places are drawn seat by seat up to this many; bigger groups are only counted.
const SEAT_DOTS = 24;

// A fictional household for the hosts' practice request. It only ever lives in this file.
type DemoAsk = Pick<JoinRequest, "name" | "diners" | "message">;
const DEMO_COUPLE: DemoAsk = {
  name: "Alex & Sam",
  diners: [{ id: "demo-alex", name: "Alex", diet: "Vegetarian" }, { id: "demo-sam", name: "Sam", diet: "No peanuts" }],
  message: "Hi! We’re just round the corner and would love to join your dinners. Happy to cook a big pot of dal on our night.",
};
const DEMO_SINGLE: DemoAsk = {
  name: "Alex",
  diners: [{ id: "demo-alex", name: "Alex", diet: "Vegetarian, no mushrooms" }],
  message: "Hi! I’m just round the corner and would love to join your dinners. Happy to cook a big pot of dal on my night.",
};

export function PeopleView({ group, userId, act, onSettings, onProfile, onRecipes, onNewRecipe, onAddLocation, onLeft, onPlan, onSpots, onCook, calendar }: Props) {
  const notify = useToast();
  const [busy, setBusy] = useState<{ key: string; action: Action } | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [confirm, setConfirm] = useState<string | null>(null);
  const [copyNote, setCopyNote] = useState<{ link: string; text: string } | null>(null);
  const linkRef = useRef<HTMLInputElement>(null);
  const origin = useOrigin();

  const me = group.members.find((m) => m.userId === userId);
  const isOwner = group.ownerId === userId || me?.role === "owner";
  const isHost = isHostIn(group, userId);
  const diners = dinerCount(group);
  const left = Math.max(0, group.maxDiners - diners);
  const pending = group.requests.filter((r) => r.status === "pending").sort((a, b) => a.at - b.at);
  const link = inviteUrl(origin, group.inviteCode);
  const canShare = typeof navigator !== "undefined" && typeof navigator.share === "function";
  const members = [...group.members].sort((a, b) => (a.userId === userId ? -1 : b.userId === userId ? 1 : a.joinedAt - b.joinedAt));
  // Where new dinners you cook start. Never somebody else's place unless you chose it.
  const mine = getCookLocation(group, userId);
  const owing = pendingOwed(group, userId).length;
  // A cook is in for every dinner, so never takes a shared spot (see canAddSpots), and has someone cook a night it can't,
  // for pay or a night owed.
  const spotsOk = canAddSpots(me);

  // One change at a time: every button that runs one is disabled while `busy`, and React redraws before the next tap.
  async function run(key: string, action: Action, fields: Record<string, unknown>, done?: () => void) {
    if (busy) return;
    setBusy({ key, action });
    setErrors((prev) => ({ ...prev, [key]: "" }));
    try {
      await act(action, { ...fields, groupId: group.id });
      setConfirm((prev) => (prev === key ? null : prev));
      done?.();
    } catch (e) {
      const text = failure(e, "That change didn’t save. Please try again.");
      setErrors((prev) => ({ ...prev, [key]: text }));
    } finally {
      setBusy(null);
    }
  }

  async function copy() {
    if (await copyText(link)) {
      setCopyNote({ link, text: "Link copied. Share it wherever you like." });
      notify("Invite link copied.");
    } else {
      linkRef.current?.focus();
      linkRef.current?.select();
      setCopyNote({ link, text: "Couldn’t copy automatically. The link is selected, so copy it from there." });
    }
  }
  async function share() {
    try {
      await navigator.share({ title: group.name, text: `Join ${group.name} on chow, our dinner group.`, url: link });
    } catch { /* closed or unavailable: nothing to do */ }
  }

  const doing = (key: string, action: Action) => busy?.key === key && busy.action === action;
  const err = (key: string) => (errors[key] ? <p className="err" role="alert">{errors[key]}</p> : null);
  const ask = (key: string, label: string, question: string, yes: string, go: () => void, quiet = false): ReactNode => confirm !== key ? (
    <button type="button" className={quiet ? "btn ghost mini" : "btn soft mini"} disabled={!!busy} onClick={() => setConfirm(key)}>{label}</button>
  ) : (
    <div className="banner wait" role="group" aria-label={question}>
      <Icon name="info" size={20} />
      <span>{question}</span>
      <div className="acts">
        <button type="button" className="btn primary mini" disabled={!!busy} onClick={go}>{busy?.key === key ? "Working…" : yes}</button>
        <button type="button" className="btn soft mini" disabled={busy?.key === key} onClick={() => setConfirm(null)}>Cancel</button>
      </div>
    </div>
  );

  function fitLine(r: Pick<JoinRequest, "diners">, demo = false): { ok: boolean; text: string } {
    const n = r.diners.length;
    if (!group.accepting) return { ok: false, text: "You’re not taking requests right now. Turn requests back on in settings to approve." };
    if (!fits(group.eligibility, n)) return { ok: false, text: `This household doesn’t fit the ${ELIGIBILITY_LABEL[group.eligibility].toLowerCase()} rule.` };
    if (n > left) return { ok: false, text: `Not enough room: ${plural(left, "place")} left and they’re ${n}. Make the group bigger in settings first.` };
    return { ok: true, text: `${demo ? "A real approval would bring" : "Approving brings"} you to ${diners + n} of ${group.maxDiners} places.` };
  }
  /**
   * How a request asks to take part, as the server will hold it on approval: its role, a paid spot's terms, and why it
   * can't be approved now ("" when it can): a role the group no longer takes, or a price or household changed since.
   */
  function roleAsk(r: JoinRequest): { text: string; problem: string } {
    const later = "They can withdraw and ask again, or you can decline.";
    if (!r.joiningRole) {
      return { text: "Asked before choosing Cook or Paid spot. They join without either, and choose later themselves.",
        problem: takesEvery(group) ? "" : `You take ${rolesNoun(group)} now, so this older request can’t be approved as it is. Take both in settings to approve. ${later}` };
    }
    const off = takesRole(group, r.joiningRole) ? "" : `You take ${rolesNoun(group)} now. Take ${roleNoun(group, r.joiningRole)} too in settings to approve, or decline.`;
    if (r.joiningRole === "cook") return { text: "As a cook: they pick the nights they cook.", problem: off };
    const t = r.spot, word = group.weeklyPrice ? "paid spot" : "free spot";
    const now: SpotTerms = { diners: r.diners.length, cents: group.weeklyPrice, currency: group.currency };
    const price = !t ? "" : !t.cents ? "free, " : `${money(t.cents, t.currency)} a week per person${t.diners === 2 ? `, ${money(spotTotal(t), t.currency)} for both` : ""}, split among each week’s cooks night by night, `;
    return {
      text: `With an ongoing ${word}: ${price}from the week of ${longDate(nextWeek(londonToday()))} if you approve now, then every week until they pause it.`,
      problem: off || (!t || !sameTerms(t, now) ? `They asked at a price or for a household that has changed since. ${later}` : ""),
    };
  }

  const demo = group.eligibility === "couples" ? DEMO_COUPLE : DEMO_SINGLE;
  const nights = nightLongNames(group.nights);
  // What keeps the group open for now, by the server's own rule, so the owner sees it before asking.
  const closeProblem = isOwner && me ? tryChange(group, me, "group.close", {}).problem : "";
  const faces = members.slice(0, FACES);
  // Your cook location comes first: it's where new dinners you cook start.
  const place = !group.venues.length ? { title: "No cook locations yet", text: "Add yours so new dinners you cook start there." }
    : !me ? { title: plural(group.venues.length, "cook location"), text: "" }
    : mine ? { title: `You cook at ${mine.name}`, text: "New dinners you cook start there; dinners already planned keep their place." }
    : { title: "Where do you cook?", text: "You haven’t chosen your cook location yet. Pick one below or add yours, and new dinners you cook will start there." };
  return (
    <>
      <section className="card hero people" aria-labelledby="table-h">
        <div className="hero-eyebrow">
          <span className="kicker" id="table-h">around the table</span>
          <span className="hero-pill">{!left ? "Full" : group.accepting ? "Taking requests" : "Requests off"}</span>
        </div>
        <div className="faces" aria-hidden="true">
          {faces.map((m) => <Avatar key={m.userId} large mascot={m.mascot} color={m.color} />)}
          {members.length > faces.length && <span className="av lg faces-more tnum">+{members.length - faces.length}</span>}
        </div>
        <div className="col" style={{ gap: 4 }}>
          <span className="hero-title">{plural(members.length, "household")}, {plural(diners, "diner")}</span>
          <span className="sub">{left ? `${left} of ${plural(group.maxDiners, "place")} left.` : `All ${group.maxDiners} places are taken.`}</span>
        </div>
        {group.maxDiners <= SEAT_DOTS && (
          // One seat per place: each diner's in their household's colour, open places dashed.
          <div className="seats" aria-hidden="true">
            {members.flatMap((m) => m.diners.map((d, i) => <i key={`${m.userId}:${d.id || i}`} style={{ "--c": `var(--${m.color})` } as CSSProperties} />))}
            {Array.from({ length: left }, (_, i) => <i key={`open:${i}`} className="open" />)}
          </div>
        )}
      </section>

      {isHost && (
        <section className="card" aria-labelledby="req-h">
          <div className="row" style={{ alignItems: "flex-start" }}>
            <span className="tile pop" aria-hidden="true" style={{ width: 46, height: 46 }}><Icon name="userPlus" size={22} /></span>
            <div className="col grow" style={{ gap: 2 }}>
              <span className="kicker" id="req-h">asking to join</span>
              <span className="h2">{pending.length ? `${plural(pending.length, "request")} waiting` : "No requests right now"}</span>
              <span className="sub">{pending.length
                ? "Say yes or no to each. They only see addresses, dinners and chat once you approve."
                : "When someone asks to join, they’ll wait here for you."}</span>
            </div>
          </div>
          {pending.map((r) => {
            const key = "request:" + r.userId;
            const fit = fitLine(r);
            const wants = roleAsk(r);
            const n = r.diners.length;
            return (
              <article key={r.userId} className="req" aria-label={`Request from ${r.name}`}>
                <div className="req-head">
                  <Household people={n === 2 ? 2 : 1} color="ube" size={42} />
                  <div className="col grow">
                    <b>{r.name}</b>
                    <span className="tiny">{n === 2 ? "Two diners" : "One diner"} · asked {ago(r.at)}</span>
                  </div>
                </div>
                <ul className="diners">
                  {r.diners.map((d, i) => <li key={d.id || i}><b>{d.name}</b><span className="tiny">{d.diet.trim() || "No food notes"}</span></li>)}
                </ul>
                {r.message.trim() ? <blockquote className="quote">{r.message}</blockquote> : <p className="tiny">No message.</p>}
                <p className="tiny"><b>{r.joiningRole ? roleName(group, r.joiningRole) : "No role chosen"}.</b> {wants.text}</p>
                {wants.problem && <p className="tiny warn">{wants.problem}</p>}
                <p className={fit.ok ? "tiny" : "tiny warn"}>{fit.text}</p>
                <div className="wrap">
                  {/* The request as shown here: if they've asked again since, the server says so instead of approving it. */}
                  <button type="button" className="btn primary mini" disabled={!!busy || !fit.ok || !!wants.problem}
                    onClick={() => void run(key, "request.approve", { userId: r.userId, seen: { at: r.at, joiningRole: r.joiningRole ?? null } }, () => notify(`${r.name} ${n === 2 ? "are" : "is"} in. Say hello in chat.`))}>
                    {doing(key, "request.approve") ? "Approving…" : "Approve"}
                  </button>
                  {ask(key + ":no", "Decline", `Decline ${r.name}’s request? They can ask again later.`, "Decline",
                    () => void run(key + ":no", "request.decline", { userId: r.userId }, () => notify("Request declined.")))}
                </div>
                {err(key)}{err(key + ":no")}
              </article>
            );
          })}
          {/* A practice group's empty inbox offers a pretend request to try; a real inbox holds only real requests. */}
          {isDemoGroup(group.id) && pending.length === 0 && <DemoRequest key={group.id} request={demo} fit={fitLine(demo, true)} />}
        </section>
      )}

      <section className="card" aria-labelledby="people-h">
        <span className="kicker" id="people-h">households</span>
        <ul className="hrows">
          {members.map((m) => {
            const self = m.userId === userId;
            const key = "role:" + m.userId;
            const next = m.role === "host" ? "member" : "host";
            // Hosts remove members; only the owner removes a host, and nobody removes the owner (they hand over first).
            const canRemove = !self && m.role !== "owner" && (isOwner || (isHost && m.role === "member"));
            const are = m.diners.length === 2 ? "are" : "is";
            return (
              <li key={m.userId} className={self ? "hrow me" : "hrow"}>
                <Avatar large mascot={m.mascot} color={m.color} />
                <div className="hrow-main">
                  <div className="hrow-name">
                    <b>{m.name}</b>
                    {self && <span className="hrow-tag you">You</span>}
                  </div>
                  {(ROLE[m.role] || m.joiningRole) && (
                    <div className="hrow-tags">
                      {ROLE[m.role] && <span className="hrow-tag">{m.role === "owner" && <Icon name="crown" size={12} stroke={2.4} />}{ROLE[m.role]}</span>}
                      {m.joiningRole && (
                        <span className="hrow-tag">
                          <Icon name={m.joiningRole === "cook" ? "bowl" : "ticket"} size={12} stroke={2.4} />
                          {roleName(group, m.joiningRole)}{m.joiningRole === "paid" && (!m.spot || m.spot.paused) ? ", paused" : ""}
                        </span>
                      )}
                    </div>
                  )}
                  <ul className="hrow-diners">
                    {m.diners.map((d, i) => <li key={d.id || i}><b>{d.name}</b>{d.diet.trim() && <span>{d.diet.trim()}</span>}</li>)}
                  </ul>
                  {(self || canRemove || (isOwner && m.role !== "owner")) && (
                    <div className="wrap">
                      {self && <button type="button" className="btn soft mini" onClick={onProfile}>Edit your household</button>}
                      {isOwner && !self && m.role !== "owner" && (
                        <button type="button" className="btn ghost mini" disabled={!!busy}
                          onClick={() => void run(key, "member.role", { userId: m.userId, role: next }, () => notify(next === "host" ? `${m.name} can now host.` : `${m.name} is a member again.`))}>
                          {doing(key, "member.role") ? "Saving…" : next === "host" ? "Make a host" : "Stop hosting"}
                        </button>
                      )}
                      {isOwner && m.role === "host" && ask("transfer:" + m.userId, "Hand over the group",
                        `Make ${m.name} the owner of ${group.name}? You’d become a host, and could leave like anyone.`, "Hand over",
                        () => void run("transfer:" + m.userId, "group.transfer", { userId: m.userId }, () => notify(`${m.name} ${are} the owner now.`)), true)}
                      {canRemove && (
                        <RemoveHousehold group={group} member={m} busy={!!busy} working={doing("remove:" + m.userId, "member.remove")}
                          onRemove={(writeOff) => void run("remove:" + m.userId, "member.remove", { userId: m.userId, ...(writeOff ? { writeOff: true } : {}) },
                            () => notify(`${m.name} ${are} no longer in ${group.name}.`))} />
                      )}
                    </div>
                  )}
                  {err(key)}{err("transfer:" + m.userId)}{err("remove:" + m.userId)}
                </div>
              </li>
            );
          })}
        </ul>
      </section>

      {me && <TakePart key={group.id} group={group} me={me} act={act} onPlan={onPlan} onSpots={onSpots} />}

      {/* Yours, beside how you take part: the night you cook every week, and the feed every dinner lands in. */}
      {me && onPlan && onCook && group.nights.length > 0 && <UsualWeekCard group={group} userId={userId} act={act} onPlan={onPlan} onCook={onCook} />}

      {calendar && <FeedCard path={calendar} />}

      <MyRecipes onOpen={onRecipes} onNew={onNewRecipe} />

      {isHost && (
        <section className="card stitch" aria-labelledby="invite-h">
          <div className="row" style={{ alignItems: "flex-start" }}>
            <span className="tile pop" aria-hidden="true" style={{ width: 46, height: 46 }}><Icon name="mail" size={22} /></span>
            <div className="col grow" style={{ gap: 2 }}>
              <span className="kicker" id="invite-h">invite people</span>
              <span className="h2">{group.listed ? "On the map, and by link" : "By link only"}</span>
              <span className="sub">Anyone with the link can see a preview and ask to join. You approve every request before they see addresses, dinners or chat.</span>
            </div>
          </div>
          <label className="sr" htmlFor="invite-link">Invite link</label>
          <input ref={linkRef} id="invite-link" className="input link-in" readOnly value={link} onFocus={(e) => e.currentTarget.select()} />
          <div className="wrap">
            <button type="button" className="btn primary mini" disabled={!link} onClick={() => void copy()}><Icon name="copy" size={15} stroke={2.3} /> Copy invite</button>
            {canShare && <button type="button" className="btn soft mini" disabled={!link} onClick={() => void share()}><Icon name="share" size={15} stroke={2.3} /> Share</button>}
            {ask("invite", "Make a new link", "Make a new link? The current one will stop working.", "Make a new link",
              () => void run("invite", "group.invite", {}, () => notify("New invite link ready. The old one no longer works.")), true)}
          </div>
          {copyNote?.link === link && <p className="tiny" role="status">{copyNote.text}</p>}
          {!group.accepting && <p className="tiny warn">Requests are off, so people with the link can look but not ask.</p>}
          {err("invite")}
        </section>
      )}

      <section className="card" aria-labelledby="about-h">
        <div className="row" style={{ alignItems: "flex-start" }}>
          <span className="tile pop" aria-hidden="true" style={{ width: 46, height: 46 }}><Icon name="info" size={22} /></span>
          <div className="col grow" style={{ gap: 2 }}>
            <span className="kicker" id="about-h">how this group works</span>
            <span className="h2">{group.name}</span>
            {group.description && <span className="sub">{group.description}</span>}
          </div>
        </div>
        <ul className="rules">
          <Rule icon="people"><b>{ELIGIBILITY_LABEL[group.eligibility]}.</b> {eligibilityText(group.eligibility)}</Rule>
          <Rule icon="bowl">Dinner on {joinAnd(nights) || "nights to be set"}.</Rule>
          <Rule icon="plate"><b>{foodStyleLabel(group.foodStyle)}.</b> {group.foodStyle
            ? `${foodStyleText(group.foodStyle)} Allergies stay in each diner’s food notes.`
            : isHost ? "Pick what the group cooks in settings, so neighbours know." : "The hosts haven’t picked a food style yet. Your own food notes still reach the cooks."}</Rule>
          <Rule icon="user"><b>{cap(rolesNoun(group))}{joiningRoles(group).length === 1 ? " for new households" : " welcome"}.</b> Everyone chooses as they ask to join, and can switch later. Cooks pick the nights they cook, and are in for every dinner; {group.weeklyPrice ? "a paid spot" : "a free spot"} repeats every week until it’s paused.</Rule>
          <Rule icon="swap"><b>{RULE_LABEL[group.contributionRule]}.</b> {spotsOk ? ruleText(group.contributionRule, me?.diners.length) : COOK_IN}</Rule>
          <Rule icon="ticket">{group.weeklyPrice
            ? `A paid spot is ${money(group.weeklyPrice, group.currency)} a week per person. Each night’s share goes to whoever cooks it.${spotsOk ? ` Can’t make a night you cook? ${cap(nightPayHelp(group))}.` : ""}`
            : "Spots are free."}</Rule>
          {spotsOk
            ? <Rule icon="clock"><b>Can’t cook?</b> Take a paid spot, or owe a night to a cook you choose from that week’s cooks, or, for a night nobody has claimed yet, whoever cooks it. {COVER_RULE} {owedRuleText(group.contributionRule, me?.diners.length)}</Rule>
            : <Rule icon="clock"><b>Can’t make a night you took?</b> {`From Can’t make it? on that night, have someone cook it in your place ${group.weeklyPrice ? `for ${money(group.weeklyPrice, group.currency)} or ` : ""}for a night you’ll owe them, and it still counts as yours; or give it up for a replacement cook.`} {COVER_RULE}</Rule>}
          <Rule icon="refresh"><b>Usual weeks.</b> Anyone can pick the night they cook every week, and join other dinners automatically whenever their week is covered, as a cook’s always is. It never pays or owes for anyone.</Rule>
          <Rule icon={group.listed ? "map" : "lock"}>{group.listed
            ? `Shown on the map around ${group.area}. Addresses stay with members.`
            : "Invite only. Not shown on the map."}</Rule>
          <Rule icon="mail">{group.accepting ? "Taking requests to join." : "Not taking requests right now."}</Rule>
        </ul>
        {isHost && <button type="button" className="btn soft mini more" onClick={onSettings}><Icon name="edit" size={15} stroke={2.3} /> Group settings</button>}
      </section>

      <section className="card" aria-labelledby="places-h">
        <div className="row" style={{ alignItems: "flex-start" }}>
          <span className="tile pop" aria-hidden="true" style={{ width: 46, height: 46 }}><Icon name="home" size={22} /></span>
          <div className="col grow" style={{ gap: 2 }}>
            <span className="kicker" id="places-h">cook locations</span>
            <span className="h2">{place.title}</span>
            {place.text && <span className="sub">{place.text}</span>}
          </div>
        </div>
        {group.venues.length > 0 && (
          <ul className="plain">
            {group.venues.map((v) => {
              const key = "venue:" + v.id;
              const pick = "home:" + v.id;
              const home = mine?.id === v.id;
              const canRemove = (isHost || v.by === userId) && group.venues.length > 1;
              return (
                <li key={v.id} aria-current={home ? "true" : undefined}>
                  <div className="prow">
                    <span className={home ? "tile pop" : "tile"} aria-hidden="true" style={{ width: 38, height: 38 }}><Icon name="home" size={18} /></span>
                    <div className="nm"><b>{v.name}</b><span className="tiny">{v.address}{v.area ? ` · around ${v.area}` : ""}</span></div>
                    <span />
                  </div>
                  {(me || canRemove) && (
                    <div className="wrap prow-acts">
                      {me && (home ? (
                        <span className="chip static sm on"><Icon name="check" size={12} stroke={2.6} /> Your cook location</span>
                      ) : (
                        <button type="button" className="btn soft mini" disabled={!!busy}
                          onClick={() => void run(pick, "venue.default", { venueId: v.id }, () => notify(`${v.name} is now your cook location. New dinners start there.`))}>
                          {doing(pick, "venue.default") ? "Saving…" : "Use as my cook location"}
                        </button>
                      ))}
                      {canRemove && ask(key, "Remove", `Remove ${v.name} from this group’s cook locations?${home ? " It’s your cook location right now." : ""}`, "Remove",
                        () => void run(key, "venue.remove", { venueId: v.id }, () => notify(`${v.name} removed.`)), true)}
                    </div>
                  )}
                  {err(key)}{err(pick)}
                </li>
              );
            })}
          </ul>
        )}
        <button type="button" className="btn soft mini more" onClick={onAddLocation}><Icon name="plus" size={14} stroke={2.4} /> Add a cook location</button>
        <p className="tiny"><Icon name="lock" size={12} stroke={2.4} /> Members see full addresses. The map only shows a soft patch around each area.</p>
      </section>

      {isOwner && me && (
        <section className="col" style={{ gap: 10 }} aria-label="Close group">
          {ask("close", "Close this group", `Close ${group.name}? It leaves the map and everyone’s groups for good. Dinners that happened and what was settled stay as history.`, "Close the group",
            () => void run("close", "group.close", {}, () => { notify(`${group.name} has closed.`); onLeft(); }), true)}
          <p className={closeProblem ? "tiny center warn" : "tiny center"}>
            {closeProblem || "Once every dinner has happened and Money is settled. To leave without closing, make someone a host and hand the group over above."}
          </p>
          {err("close")}
        </section>
      )}
      {!isOwner && (
        <section className="col" style={{ gap: 10 }} aria-label="Leave group">
          {ask("leave", "Leave group", `Leave ${group.name}? You’d need a new invite or approval to come back.`, "Leave",
            () => void run("leave", "group.leave", {}, () => { notify(`You left ${group.name}.`); onLeft(); }), true)}
          <p className={owing ? "tiny center warn" : "tiny center"}>
            {owing
              ? `You still owe ${plural(owing, "cooking night")}. Make ${owing === 1 ? "it" : "them"} up in Money before leaving.`
              : "Hand over any nights you’re cooking, make up owed nights and settle up first."}
          </p>
          {err("leave")}
        </section>
      )}
    </>
  );
}

/** One line of how the group works, its icon on a soft dot. */
function Rule({ icon, children }: { icon: IconName; children: ReactNode }) {
  return <li><span className="rule-dot" aria-hidden="true"><Icon name={icon} size={15} stroke={2.3} /></span><span>{children}</span></li>;
}

/* ---------- how you take part: cooking, or an ongoing paid spot ---------- */

/** Where your ongoing spot stands in a coming week, in a few words (see spotWeek). */
function spotWords(status: SpotStatus, word: string): string {
  switch (status) {
    case "spot": return `Your ${word}`;
    case "open": return `Your ${word}, with the next change`;
    case "cooking": return "You cook, so no spot";
    case "covered": return "Covered another way, so no spot";
    case "hand": return "Set by hand, so left as you set it";
    case "before": return "Before your spot starts";
    case "started": return "Already under way, so left as it is";
    case "price": return "On hold: the price changed since you agreed";
    case "paid": return "Waiting: a marked payment would change";
    case "paused": return "Paused";
    default: return "";
  }
}
/**
 * A coming week your spot leaves alone because something else covers it, when that covers only part of it: one of a
 * couple, or dinners paid for one by one. Your spot never adds to cover arranged another way, so the rest is that
 * week's own cover. "" when the week is covered for everyone, or isn't one your spot leaves to other cover.
 */
function partWords(group: GroupState, me: Member, week: string, status: SpotStatus): string {
  if (status !== "cooking" && status !== "covered") return "";
  const have = coverage(group, me.userId, week);
  if (have >= me.diners.length) return "";
  if (!have) return "Paid dinner by dinner, so no spot, and the week isn’t covered";
  return `${status === "cooking" ? "You cook for one of you" : "One of you is covered"}, so no spot. The other isn’t covered`;
}
/** Why a coming week keeps its spots as an ongoing spot is paused, in a few words. */
function keptWhy(group: GroupState, uid: string, week: string, today: string): string {
  if (weekStarted(group, week, today)) return "a dinner that week has happened";
  const booked = group.dinners.some((d) => {
    const r = monday(d.date) === week && d.date >= today ? d.rsvps[uid] : undefined;
    return !!r && !r.auto && r.mode !== "skip";
  }) || dinnerRequests(group).some((r) => r.userId === uid && monday(r.date) === week);
  return booked ? "you booked dinners on it" : "a payment for it is marked";
}

type Panel = "" | "cook" | "paid" | "pause";

/**
 * How you take part, and only ever yours: cooking, or an ongoing paid spot, started, paused or resumed here with its
 * terms shown first, from the next full week unless you choose this week too. Every change is previewed by the
 * server's own rules: the weeks your spot covers, and, pausing, the weeks it leaves and those it keeps, and why. Your
 * usual cooking night and joining automatically stay as they are, and nothing starts by itself.
 */
function TakePart({ group, me, act, onPlan, onSpots }: { group: GroupState; me: Member; act: Props["act"]; onPlan?: () => void; onSpots?: (week: string) => void }) {
  const notify = useToast();
  const [panel, setPanel] = useState<Panel>("");
  const [when, setWhen] = useState<"next" | "now">("next");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const uid = me.userId;
  const today = londonToday();
  const role = me.joiningRole;
  const s = me.spot;
  const on = role === "paid" && !!s && !s.paused;
  const terms = spotTerms(group, uid);
  // Going on terms the group has since changed: weeks it covers stay as agreed, and it adds no more until you carry on
  // at the terms now (see spotWeek).
  const held = on && !!s && !!terms && !sameTerms(s, terms);
  const word = group.weeklyPrice ? "paid spot" : "free spot";
  const week = monday(today), next = nextWeek(today);
  const cook = me.plan?.cook;
  // This week too only when it's a real choice: a dinner night still to come, and nothing covering you in it yet.
  const nowOk = group.nights.some((n) => addDays(week, n) >= today) && coverage(group, uid, week) === 0;
  const from = when === "now" && nowOk ? week : next;
  const started = weekStarted(group, week, today);
  // What the open choice sends, and what it would do, by the server's own rules.
  const resume = panel === "paid" && role === "paid";
  const fields: Record<string, unknown> | null = !terms ? null
    : panel === "paid" ? { ...(resume ? {} : { joiningRole: "paid" }), spot: terms, from }
    : panel === "cook" ? { joiningRole: "cook" }
    : panel === "pause" ? { spot: null } : null;
  const action: Action = panel === "pause" || resume ? "member.spot" : "member.joining";
  const tried = fields ? tryChange(group, me, action, fields) : null;
  const after = tried?.next?.members.find((m) => m.userId === uid);
  // Pausing, or switching to cooking: the coming weeks its spots leave, and those that keep them.
  const had = on ? (s?.weeks ?? []).filter((w) => w >= week) : [];
  const kept = after ? had.filter((w) => after.spot?.weeks?.includes(w)) : [];
  const freed = after ? had.filter((w) => !after.spot?.weeks?.includes(w)) : [];
  const lost = platesLost(group, uid, tried?.next ?? null);
  // Starting: the coming weeks that get a spot straight away, beside any it already covers.
  const covers = tried?.next && panel === "paid" ? planWeeks(today).filter((w) => spotWeek(tried.next!, uid, w, today) === "spot" && spotWeek(group, uid, w, today) !== "spot") : [];
  // Paused, the coming weeks still holding its spots, as agreed.
  const holding = s?.paused ? (s.weeks ?? []).filter((w) => w >= week && spotWeek(group, uid, w, today) === "spot") : [];
  const weekOf = (w: string) => `the week of ${shortDate(w)}`;
  const close = () => { setPanel(""); setWhen("next"); setErr(""); };
  const open = (p: Panel) => { setPanel(p); setWhen("next"); setErr(""); };

  async function save() {
    if (busy || !fields || tried?.problem) return;
    setBusy(true);
    setErr("");
    try {
      await act(action, { groupId: group.id, ...fields });
      notify(panel === "paid" && held ? `Your ${word} carries on at the new price from ${weekOf(from)}. Weeks it already covered stay as agreed.`
        : panel === "paid" ? `Your ${word} starts ${weekOf(from)} and repeats every week until you pause it.${group.weeklyPrice ? " Settle up with each cook in Money." : ""}`
        : panel === "pause" ? `Your ${word} is paused.${kept.length ? ` Kept as agreed for ${joinAnd(kept.map(weekOf))}.` : ""}`
        : "You take part as a cook. Pick your nights from the week.");
      close();
    } catch (e) {
      setErr(failure(e, "That didn’t save. Please try again."));
    } finally {
      setBusy(false);
    }
  }

  const title = role === "cook" ? "You cook" : on ? `Ongoing ${word}` : role === "paid" ? `${cap(word)}, paused` : "Not chosen yet";
  const about = role === "cook" ? "You pick the nights you cook, week by week or as a usual night, and you’re in for every dinner without paying or owing. Can’t make a night you took? Swap with someone, or release the night, from that night."
    : held && s && terms ? `${spotPrice(s)}, as you agreed. The group’s price is now ${terms.cents ? `${money(terms.cents, terms.currency)} a week per person` : "free"}, so it adds no more weeks until you carry on at the new price. Weeks it already covers stay as agreed.`
    : on && s ? `${spotPrice(s)}. ${spotSplit(group)} Every week from ${weekOf(s.from)} until you pause it.`
    : role === "paid" ? `It adds no spots while it’s paused. Resume it and it starts again from the next full week${group.weeklyPrice ? `, at ${money(group.weeklyPrice, group.currency)} a week per person` : ""}.`
    : "You joined before people chose. Choose how you take part: nothing starts until you do, and your cooking, cover and payments stay as they are.";
  const pauseNote = (
    <>
      {freed.length > 0 && <p className="tiny">{`Its spots go from ${joinAnd(freed.map(weekOf))}.`}</p>}
      {kept.length > 0 && (
        <p className="tiny warn">{`Kept as agreed: ${joinAnd(kept.map((w) => `${weekOf(w)} (${keptWhy(group, uid, w, today)})`))}. What’s owed for ${kept.length === 1 ? "it" : "them"} stays in Money, marks and all.`}</p>
      )}
      {!had.length && <p className="tiny">No coming week holds its spots yet.</p>}
      {lost.length > 0 && <p className="tiny warn">{`Your automatic plates on ${joinAnd(lost.map(dayLabel))} go with ${freed.length === 1 ? "it" : "them"}.`}</p>}
      <p className="tiny">Anything you cook, owe or pay stays as it is.</p>
    </>
  );

  return (
    <section className="card" aria-labelledby="part-h">
      <div className="row" style={{ alignItems: "flex-start" }}>
        <span className="tile pop" aria-hidden="true" style={{ width: 46, height: 46 }}><Icon name={role === "cook" ? "bowl" : role === "paid" ? "ticket" : "people"} size={22} /></span>
        <div className="col grow" style={{ gap: 2 }}>
          <span className="kicker" id="part-h">how you take part</span>
          <span className="h2">{title}</span>
          <span className="sub">{about}</span>
        </div>
      </div>
      {on && (
        <ul className="facts" aria-label="Coming weeks">
          {planWeeks(today).map((w) => {
            const st = spotWeek(group, uid, w, today);
            // Partly covered another way: say so, and lead to that week's own cover rather than add to it.
            const part = partWords(group, me, w, st);
            return (
              <li key={w}><Icon name={st === "spot" ? "ticket" : "clock"} size={14} stroke={2.4} />
                <span>{`Week of ${shortDate(w)}: ${part || spotWords(st, word)}.`}{part && onSpots && <>{" "}<button type="button" className="linkbtn" onClick={() => onSpots(w)}>Change that week’s cover</button></>}</span>
              </li>
            );
          })}
        </ul>
      )}
      {holding.length > 0 && (
        <p className="tiny">{`Still on your ${word}, as agreed: ${joinAnd(holding.map((w) => `${weekOf(w)} (${keptWhy(group, uid, w, today)})`))}.`}</p>
      )}
      {panel === "" && (
        <div className="wrap">
          {!role && joiningRoles(group).map((r: JoiningRole) => (
            <button key={r} type="button" className="btn soft mini" onClick={() => open(r === "cook" ? "cook" : "paid")}>{r === "cook" ? "I’ll cook" : `Take a ${word}`}</button>
          ))}
          {role === "cook" && takesRole(group, "paid") && <button type="button" className="btn soft mini" onClick={() => open("paid")}>{`Switch to a ${word}`}</button>}
          {held && <button type="button" className="btn primary mini" onClick={() => open("paid")}>Carry on at the new price</button>}
          {on && <button type="button" className="btn soft mini" onClick={() => open("pause")}>{`Pause my ${word}`}</button>}
          {role === "paid" && !on && <button type="button" className="btn soft mini" onClick={() => open("paid")}>{`Resume my ${word}`}</button>}
          {role === "paid" && takesRole(group, "cook") && <button type="button" className="btn ghost mini" onClick={() => open("cook")}>Switch to cooking</button>}
        </div>
      )}
      {panel === "" && role && !takesRole(group, role === "cook" ? "paid" : "cook") && (
        <p className="tiny">{`This group takes ${rolesNoun(group)} right now, so you can’t switch for now.`}</p>
      )}
      {panel === "paid" && terms && (
        <div className="well">
          <span className="kicker">{held ? "carry on at the new price" : resume ? `resume your ${word}` : `your ongoing ${word}`}</span>
          <SpotTermsFacts group={group} terms={terms} start={held
            ? `It carries on ${weekOf(from)} (${longDate(from)}), then repeats every week until you pause it. Weeks it already covers stay as agreed.`
            : `It starts ${weekOf(from)} (${longDate(from)}), then repeats every week until you pause it.`} />
          <div className="field">
            <span className="kicker">starting</span>
            <Seg label="When it starts" value={from === week ? "now" : "next"} disabled={busy} onChange={setWhen}
              options={[{ value: "next", label: `Week of ${shortDate(next)}` },
                { value: "now", label: "This week too", disabled: !nowOk, title: nowOk ? undefined : "Something covers you this week already, or its dinners are over." }]} />
            <span className="tiny">{from === week
              ? `This week’s ${terms.diners === 2 ? "spots are" : "spot is"} added now, for the whole week${started ? ", nights already past included" : ""}${terms.cents ? `: up to ${money(spotTotal(terms), terms.currency)}` : ""}. It can’t be dropped once a dinner has happened.`
              : "This week’s cover stays as it is."}</span>
          </div>
          {cook && (
            <p className="tiny">
              {`Your usual ${DAY_LONG[cook.night]} cooking stays: weeks you cook don’t get a spot. `}
              {group.contributionRule === "individual" && me.diners.length === 2 && "Each night you cook covers one of you, so the other is covered from that week. "}
              {onPlan && <button type="button" className="linkbtn" onClick={onPlan}>Change your usual week</button>}
            </p>
          )}
          <p className="tiny">{me.plan?.join
            ? "You join dinners automatically, so you’re booked in whenever your spot covers you."
            : "Book the dinners you want each week, or turn on joining automatically in your usual week."}</p>
          {covers.length > 0 && <p className="tiny">{`Spots for ${joinAnd(covers.map(weekOf))} straight away, then each week as it comes up.`}</p>}
        </div>
      )}
      {panel === "cook" && (
        <div className="well">
          <span className="kicker">take part as a cook</span>
          <p className="sub">{`You’ll pick the nights you cook, and you’re in for every dinner without paying or owing. ${on ? `Your ${word} pauses:` : "Nothing else changes."}`}</p>
          {on && pauseNote}
        </div>
      )}
      {panel === "pause" && (
        <div className="well">
          <span className="kicker">{`pause your ${word}`}</span>
          {pauseNote}
          <p className="tiny">Resume any time: it starts again from the next full week.</p>
        </div>
      )}
      {panel !== "" && (
        <div className="wrap">
          <button type="button" className="btn primary mini" disabled={busy || !fields || !!tried?.problem} onClick={() => void save()}>
            {busy ? "Saving…" : panel === "paid" ? (held ? "Carry on at the new price" : resume ? `Resume my ${word}` : `Take a ${word}`) : panel === "pause" ? `Pause my ${word}` : role ? "Switch to cooking" : "I’ll cook"}
          </button>
          <button type="button" className="btn soft mini" disabled={busy} onClick={close}>Cancel</button>
        </div>
      )}
      {tried?.problem && <p className="err" role="alert">{tried.problem}</p>}
      {err && <p className="err" role="alert">{err}</p>}
    </section>
  );
}

/**
 * A host's Remove button, and what it asks: with nothing holding the household, a plain confirmation; otherwise what
 * still holds them (see leaveBlockers), and what removing them anyway does, as the server will do it.
 */
function RemoveHousehold({ group, member, busy, working, onRemove }: { group: GroupState; member: Member; busy: boolean; working: boolean; onRemove: (writeOff: boolean) => void }) {
  const [open, setOpen] = useState(false);
  if (!open) return <button type="button" className="btn ghost mini" disabled={busy} onClick={() => setOpen(true)}>Remove</button>;
  const b = leaveBlockers(group, member.userId, londonToday());
  const they = member.diners.length === 2 ? "They" : firstName(member.name);
  const held: string[] = [];
  if (b.cooking.length) held.push(`${they} still cook${member.diners.length === 2 ? "" : "s"} ${joinAnd(b.cooking.map((d) => dayLabel(d.date)))}.`);
  if (b.transfers.length) held.push(`${plural(b.transfers.length, "payment")} with them on ${b.transfers.length === 1 ? "it isn’t" : "them aren’t"} marked paid (${joinAnd(b.transfers.map((l) => money(l.cents, group.currency)))}).`);
  if (b.owed.length) held.push(`${they} owe${member.diners.length === 2 ? "" : "s"} ${plural(b.owed.length, "cooking night")}.`);
  const question = held.length
    ? `${held.join(" ")} Remove them anyway, and their nights wait for a replacement cook with every booking kept, money with them on it is marked paid by you, and owed nights are written off.`
    : `Remove ${member.name} from ${group.name}? They’d need a new invite or approval to come back.`;
  return (
    <div className="banner wait" role="group" aria-label={`Remove ${member.name}`}>
      <Icon name="info" size={20} />
      <span>{question}</span>
      <div className="acts">
        <button type="button" className="btn primary mini" disabled={busy} onClick={() => onRemove(held.length > 0)}>{working ? "Working…" : held.length ? "Remove and write off" : "Remove"}</button>
        <button type="button" className="btn soft mini" disabled={working} onClick={() => setOpen(false)}>Cancel</button>
      </div>
    </div>
  );
}

type DemoStage = "idle" | "open" | "confirm" | "approved" | "declined";

/** A practice request for hosts. Only local state changes here: no act(), no storage, no new member. */
function DemoRequest({ request, fit }: { request: DemoAsk; fit: { ok: boolean; text: string } }) {
  const [stage, setStage] = useState<DemoStage>("idle");
  const box = useRef<HTMLDivElement>(null);
  const aim = useRef<string | null>(null);
  // The pressed button often disappears, so move focus to the control that takes its place.
  useEffect(() => {
    const target = aim.current;
    aim.current = null;
    if (target) box.current?.querySelector<HTMLElement>(`[data-aim="${target}"]`)?.focus();
  }, [stage]);
  const go = (next: DemoStage, focus: string) => {
    aim.current = focus;
    setStage(next);
  };

  const n = request.diners.length;
  const live = stage === "open" || stage === "confirm";
  const question = `Decline ${request.name}’s demo request? Nothing is sent.`;
  const note: { tone: string; icon: IconName; text: string } = stage === "approved"
    ? { tone: "banner good", icon: "check", text: "Demo approved, and no one was added. A real approval adds the household to your group." }
    : stage === "declined"
      ? { tone: "banner", icon: "x", text: "Demo declined, and nothing was sent. With a real request, they could ask again later." }
      : { tone: "banner info", icon: "info", text: "This private preview is only for you, and approving it won’t add anyone to the group." };

  return (
    <div ref={box}>
      {stage === "idle" ? (
        <div className="wrap">
          <button type="button" className="btn ghost mini" data-aim="try" onClick={() => go("open", "card")}>Try a demo request</button>
        </div>
      ) : (
        <article className="req" tabIndex={-1} data-aim="card" aria-label={`Demo request from ${request.name}`}>
          <div className="req-head">
            <Household people={n === 2 ? 2 : 1} color="soda" size={42} />
            <div className="col grow">
              <b>{request.name}</b>
              <span className="tiny">{n === 2 ? "Two diners" : "One diner"} · example only</span>
            </div>
            <span className="chip static sm info" style={{ flexShrink: 0 }}>Demo request</span>
          </div>
          {live && (
            <ul className="diners">
              {request.diners.map((d) => <li key={d.id}><b>{d.name}</b><span className="tiny">{d.diet}</span></li>)}
            </ul>
          )}
          {live && <blockquote className="quote">{request.message}</blockquote>}
          <div className={note.tone} role="status">
            <Icon name={note.icon} size={20} />
            <span>{note.text}</span>
          </div>
          {(live || !fit.ok) && <p className={fit.ok ? "tiny" : "tiny warn"}>{fit.text}</p>}
          {stage === "open" && (
            <div className="wrap">
              <button type="button" className="btn primary mini" disabled={!fit.ok} onClick={() => go("approved", "again")}>Approve</button>
              <button type="button" className="btn soft mini" data-aim="decline" onClick={() => go("confirm", "sure")}>Decline</button>
              <button type="button" className="btn ghost mini" onClick={() => go("idle", "try")}>Dismiss</button>
            </div>
          )}
          {stage === "confirm" && (
            <div className="banner wait" role="group" aria-label={question}>
              <Icon name="info" size={20} />
              <span>{question}</span>
              <div className="acts">
                <button type="button" className="btn primary mini" data-aim="sure" onClick={() => go("declined", "again")}>Decline</button>
                <button type="button" className="btn soft mini" onClick={() => go("open", "decline")}>Cancel</button>
              </div>
            </div>
          )}
          {(stage === "approved" || stage === "declined") && (
            <div className="wrap">
              <button type="button" className="btn soft mini" data-aim="again" onClick={() => go("open", "card")}>Try again</button>
              <button type="button" className="btn ghost mini" onClick={() => go("idle", "try")}>Dismiss</button>
            </div>
          )}
        </article>
      )}
    </div>
  );
}

export default PeopleView;
