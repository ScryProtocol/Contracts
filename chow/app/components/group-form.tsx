"use client";

import { useId, useState, type CSSProperties, type FormEvent } from "react";
import LocationFields, { type LocationDraft } from "./location-fields";
import { dinnerRequests } from "../lib/calculations";
import { JOINING_ROLES, joiningRoles } from "../lib/joining";
import { DEFAULT_ZONE, deviceZone, zoneChoices, zoneLabel } from "../lib/zones";
import type { Color, ContributionRule, Eligibility, FoodStyle, GroupState, JoiningRole } from "../lib/types";
import { Icon } from "./icons";
import { Household, money } from "./ui";
import {
  COLORS, COLOR_NAME, DAY_LONG, DAY_SHORT, FOOD_STYLE_LABEL, FOOD_STYLE_LIST, cap, dayLabel, dinerCount, failure, fits, foodStyleText, isFoodStyle, joinAnd, todayIn,
  nightLongNames, plural, weekday,
} from "./kit";

type Currency = GroupState["currency"];
type Props = {
  group?: GroupState;
  partySize: number;
  save: (fields: Record<string, unknown>) => Promise<void>;
  onCancel: () => void;
};
type Draft = {
  name: string; description: string; area: string; color: Color; eligibility: Eligibility;
  contributionRule: ContributionRule; price: string; currency: Currency; maxDiners: string;
  nights: number[]; accepting: boolean; listed: boolean;
  /** The clock the group's nights turn on (see zoneOf): the device's own for a new group, London for an older one. */
  timeZone: string;
  /** Unset for older groups until a host picks one. */
  foodStyle: FoodStyle | null;
  /** Who can ask to join, or switch to, as what. Older groups take both. */
  roles: JoiningRole[];
};

const CURRENCIES: { value: Currency; symbol: string }[] = [
  { value: "GBP", symbol: "£" }, { value: "USD", symbol: "$" }, { value: "EUR", symbol: "€" },
];
const KINDS: { value: Eligibility; label: string; people: 1 | 2 | 3; text: string }[] = [
  { value: "singles", label: "Singles", people: 1, text: "Singles only. Everyone joins on their own and books one plate." },
  { value: "couples", label: "Couples", people: 2, text: "Couples only. Every household is two people, and one account books for both." },
  { value: "mixed", label: "Everyone", people: 3, text: "Singles and couples together. Couples book for two, or just one of them." },
];

/**
 * What saving a new price or new dinner nights does, as the server does it (see keepTerms): they apply from now on, this
 * week included, and everything already agreed stays on the terms it was agreed on. `committed`: there's something agreed.
 */
function termsNotes(group: GroupState, price: number, nights: number[], committed: boolean): string[] {
  const repriced = price !== group.weeklyPrice;
  const dropped = group.nights.filter((n) => !nights.includes(n));
  const added = nights.filter((n) => !group.nights.includes(n));
  if (!repriced && !dropped.length && !added.length) return [];
  const today = todayIn(group), cur = group.currency, notes: string[] = [];
  if (repriced) notes.push(price
    ? `From now on, this week included, a paid spot is ${money(price, cur)} a week per person, and paying someone to cook your night is ${money(price, cur)}.`
    : "From now on, this week included, spots are free, so nobody pays anyone to cook their night.");
  if (dropped.length || added.length) {
    notes.push(`${repriced ? "Dinner" : "From now on, this week included, dinner"} is on ${joinAnd(nightLongNames(nights))}.${added.length ? ` ${joinAnd(nightLongNames(added))} ${added.length === 1 ? "opens" : "open"} up for someone to cook.` : ""}`);
  }
  if (!committed) return notes;
  notes.push("Everything already agreed stays as it was: paid spots already taken keep their price and nights, payments to cooks keep their amount, offers to cook a night included, and nothing owed or marked in Money changes.");
  // Ongoing spots never charge a price nobody agreed to: they wait for their households (see spotWeek).
  const going = repriced ? group.members.filter((m) => m.spot && !m.spot.paused && m.spot.cents !== price) : [];
  if (going.length) notes.push(`${cap(joinAnd(going.map((m) => `${m.name}’s`)))} ongoing ${going.length === 1 ? "spot keeps its" : "spots keep their"} agreed price for the weeks already covered, then ${going.length === 1 ? "waits" : "wait"} for them to carry on at the new one.`);
  const asked = repriced ? group.requests.filter((r) => r.status === "pending" && r.joiningRole === "paid" && r.spot && r.spot.cents !== price) : [];
  if (asked.length) notes.push(`${cap(joinAnd(asked.map((r) => r.name)))} asked for a paid spot at the old price, so they’ll need to ask again before you can approve.`);
  const kept = group.dinners.filter((d) => d.date >= today && dropped.includes(weekday(d.date))).map((d) => d.date).sort();
  if (kept.length) notes.push(`${joinAnd(kept.map(dayLabel))} ${kept.length === 1 ? "keeps its dinner" : "keep their dinners"}, bookings and all.`);
  const waiting = [...new Set(dinnerRequests(group).filter((r) => r.date >= today && dropped.includes(weekday(r.date))).map((r) => r.date))].sort();
  if (waiting.length) notes.push(`Anyone already waiting for a cook on ${joinAnd(waiting.map(dayLabel))} keeps waiting, and anyone can still cook it for them.`);
  const usual = group.members.filter((m) => m.plan?.cook && dropped.includes(m.plan.cook.night));
  if (usual.length) notes.push(`${cap(joinAnd(usual.map((m) => `${m.name}’s usual ${DAY_LONG[m.plan?.cook?.night ?? 0]}`)))} ${usual.length === 1 ? "isn’t" : "aren’t"} claimed from now on.`);
  return notes;
}

export default function GroupForm({ group, partySize, save, onCancel }: Props) {
  const uid = useId();
  const [draft, setDraft] = useState<Draft>(() => ({
    name: group?.name ?? "",
    description: group?.description ?? "",
    area: group?.area ?? "",
    color: group?.color ?? "yolk",
    eligibility: group?.eligibility ?? "mixed",
    contributionRule: group?.contributionRule ?? "household",
    price: String((group?.weeklyPrice ?? 2500) / 100),
    currency: group?.currency ?? "GBP",
    maxDiners: String(group?.maxDiners ?? 12),
    nights: group ? [...group.nights] : [0, 1, 2, 3],
    accepting: group?.accepting ?? true,
    listed: group?.listed ?? false,
    timeZone: group ? group.timeZone ?? DEFAULT_ZONE : deviceZone(),
    foodStyle: group && isFoodStyle(group.foodStyle) ? group.foodStyle : null,
    roles: joiningRoles(group ?? {}),
  }));
  const [location, setLocation] = useState<LocationDraft>(() => ({ name: "My kitchen", address: "", area: "", lat: NaN, lng: NaN }));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  const set = <K extends keyof Draft>(key: K, value: Draft[K]) => { setDraft((d) => ({ ...d, [key]: value })); setError(""); };
  // Something is agreed once dinners exist, anyone has a paid spot, taken or going on, owes a night, or pays a cook for a
  // week or someone to cook their night. How cooking counts and the currency are fixed from then on; the price and nights
  // still change, from this week.
  const locked = !!group && (group.dinners.length > 0
    || Object.values(group.paidSpots).some((week) => Object.values(week).some((count) => count > 0))
    || (group.owedTurns ?? []).length > 0
    || (group.weekPays ?? []).length > 0
    || (group.nightPays ?? []).length > 0
    || group.members.some((m) => m.spot && !m.spot.paused));
  const minDiners = Math.max(2, group ? dinerCount(group) : partySize);
  const symbol = CURRENCIES.find((c) => c.value === draft.currency)?.symbol ?? "";
  const priceCents = Math.round((Number(draft.price.replace(",", ".")) || 0) * 100);
  const nightsCount = draft.nights.length;
  const capacity = Number(draft.maxDiners) || 0;
  // What a new price or new nights would do, once both read as something that could be saved.
  const priceOk = draft.price.trim() !== "" && Number.isFinite(Number(draft.price.replace(",", "."))) && priceCents >= 0;
  const notes = group ? termsNotes(group, priceOk ? priceCents : group.weeklyPrice, nightsCount ? draft.nights : group.nights, locked) : [];

  const kindOff = (k: Eligibility): string => {
    if (group) return group.members.every((m) => fits(k, m.diners.length)) ? "" : "Some households here wouldn’t fit.";
    if (fits(k, partySize)) return "";
    return partySize === 2 ? "Your household is two of you." : "Your household is just you.";
  };

  function toggleRole(role: JoiningRole) {
    setDraft((d) => ({ ...d, roles: JOINING_ROLES.filter((r) => (r === role ? !d.roles.includes(r) : d.roles.includes(r))) }));
    setError("");
  }
  function toggleNight(day: number) {
    setDraft((d) => ({ ...d, nights: d.nights.includes(day) ? d.nights.filter((n) => n !== day) : [...d.nights, day].sort((a, b) => a - b) }));
    setError("");
  }
  const bump = (n: number) => set("maxDiners", String(Math.min(100, Math.max(minDiners, (capacity || minDiners) + n))));

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (saving) return;
    const weeklyPrice = draft.price.trim() ? Math.round(Number(draft.price.replace(",", ".")) * 100) : NaN;
    const maxDiners = Number(draft.maxDiners);
    const problem =
      !draft.name.trim() ? "Give the group a name." :
      !group && !(Number.isFinite(location.lat) && Number.isFinite(location.lng) && location.area.trim()) ? "Search for your neighbourhood and pick a match, so the group has a place." :
      !group && (!location.name.trim() || !location.address.trim()) ? "Add the name and full address of the first place. Only members see the address." :
      group && !draft.area.trim() ? "Add an area name, like a neighbourhood." :
      !Number.isFinite(weeklyPrice) || weeklyPrice < 0 ? "Enter a paid spot price of 0 or more." :
      weeklyPrice > 100000 ? "That spot price is a bit high. Keep it under 1,000." :
      !Number.isInteger(maxDiners) || maxDiners < minDiners || maxDiners > 100 ? `Group size must be a whole number from ${minDiners} to 100.` :
      draft.nights.length === 0 ? "Pick at least one dinner night." :
      !group && !draft.foodStyle ? "Pick what the group cooks: meat, vegetarian, vegan or pescatarian." :
      !draft.roles.length ? "Take cooks, paid spots or both." :
      weeklyPrice === 0 && !draft.roles.includes("cook") ? "Spots are free here, so the group needs cooks. Take cooks too, or set a price for paid spots." :
      kindOff(draft.eligibility) ? kindOff(draft.eligibility) : "";
    if (problem) { setError(problem); return; }
    const fields: Record<string, unknown> = {
      name: draft.name.trim(),
      description: draft.description.trim(),
      area: group ? draft.area.trim() : location.area,
      color: draft.color,
      eligibility: draft.eligibility,
      contributionRule: draft.contributionRule,
      listed: draft.listed,
      accepting: draft.accepting,
      maxDiners,
      weeklyPrice,
      currency: draft.currency,
      nights: [...draft.nights].sort((a, b) => a - b),
      timeZone: draft.timeZone,
    };
    // An older group with no style stays "not set" until a host actually picks one.
    if (draft.foodStyle) fields.foodStyle = draft.foodStyle;
    // Who's let in as what, compared as it's taken now: an older group taking both stays as saved until it changes.
    if (!group || JSON.stringify(draft.roles) !== JSON.stringify(joiningRoles(group))) fields.joiningRoles = draft.roles;
    let payload = fields;
    if (group) {
      // Send only what changed, so untouched rules never trip the "fixed after commitments" check. An older group with no
      // zone saved is London's (see zoneOf), so the zone goes only when it's been changed from that.
      const before: Record<string, unknown> = { ...(group as unknown as Record<string, unknown>), timeZone: group.timeZone ?? DEFAULT_ZONE };
      payload = Object.fromEntries(Object.entries(fields).filter(([k, v]) => JSON.stringify(before[k]) !== JSON.stringify(v)));
      if (!Object.keys(payload).length) { onCancel(); return; }
    } else {
      payload = { ...fields, venue: { name: location.name.trim(), address: location.address.trim(), area: location.area, lat: location.lat, lng: location.lng } };
    }
    setSaving(true);
    setError("");
    try {
      await save(payload); // the parent closes the form on success
    } catch (err) {
      setError(failure(err, "That couldn’t be saved. Please try again."));
    } finally {
      setSaving(false);
    }
  }

  const kind = KINDS.find((k) => k.value === draft.eligibility);
  const example = draft.eligibility === "singles"
    ? "With singles only, both work the same way: one night of cooking covers one person."
    : draft.contributionRule === "household"
      ? "Example: Mia and Jo cook on Tuesday. That covers both of them for every dinner that week."
      : "Example: Mia and Jo cook on Tuesday. That covers one of them, so they cook Thursday too, or cover the other with a paid spot or an owed night.";

  return (
    <form className="form" onSubmit={submit} aria-busy={saving} noValidate>
      {!group && <p className="sub">You can change most of this later. Whether neighbours find it on the map, or only by your invite link, is the next step.</p>}
      <div className="field">
        <label className="kicker" htmlFor={`${uid}-name`}>group name</label>
        <input id={`${uid}-name`} className="input" maxLength={70} value={draft.name} placeholder="Elm Street dinners" onChange={(e) => set("name", e.target.value)} required />
      </div>
      <div className="field">
        <label className="kicker" htmlFor={`${uid}-desc`}>a few words about it (optional)</label>
        <textarea id={`${uid}-desc`} className="input" rows={3} maxLength={1000} value={draft.description}
          placeholder="What you like to cook, how relaxed it is, what newcomers can expect" onChange={(e) => set("description", e.target.value)} />
      </div>

      {group ? (
        <div className="field">
          <label className="kicker" htmlFor={`${uid}-area`}>area name</label>
          <input id={`${uid}-area`} className="input" maxLength={120} value={draft.area} onChange={(e) => set("area", e.target.value)} required aria-describedby={`${uid}-area-hint`} />
          <span className="tiny" id={`${uid}-area-hint`}>Shown on the map and on invites. Keep it general, like a neighbourhood. Places are in People.</span>
        </div>
      ) : (
        <fieldset className="well">
          <legend className="kicker">your first place</legend>
          <LocationFields value={location} onChange={setLocation} disabled={saving} />
        </fieldset>
      )}

      <fieldset className="field">
        <legend className="kicker">dinner nights</legend>
        <div className="wrap" role="group" aria-label="Dinner nights">
          {DAY_SHORT.map((day, i) => (
            <button key={day} type="button" className={draft.nights.includes(i) ? "chip on" : "chip"} aria-pressed={draft.nights.includes(i)}
              disabled={saving} onClick={() => toggleNight(i)}>{day}</button>
          ))}
        </div>
        <span className="tiny">Every week these nights open up for someone to cook.</span>
      </fieldset>

      <div className="field">
        <label className="kicker" htmlFor={`${uid}-zone`}>time zone</label>
        <select id={`${uid}-zone`} className="input" value={draft.timeZone} disabled={saving} onChange={(e) => set("timeZone", e.target.value)} aria-describedby={`${uid}-zone-hint`}>
          {zoneChoices(draft.timeZone, group?.timeZone).map((z) => <option key={z} value={z}>{zoneLabel(z)}</option>)}
        </select>
        <span className="tiny" id={`${uid}-zone-hint`}>Nights open and close, and tonight is tonight, by this clock.</span>
      </div>

      <fieldset className="field">
        <legend className="kicker">who it’s for</legend>
        <div className="opts three-up">
          {KINDS.map((k) => {
            const off = kindOff(k.value);
            return (
              <label key={k.value} className={"opt" + (draft.eligibility === k.value ? " on" : "") + (off ? " off" : "")} title={off || undefined}>
                <input type="radio" name={`${uid}-kind`} checked={draft.eligibility === k.value} disabled={saving || (!!off && draft.eligibility !== k.value)}
                  onChange={() => set("eligibility", k.value)} />
                <Household people={k.people} color={draft.color} size={40} />
                <b>{k.label}</b>
              </label>
            );
          })}
        </div>
        <span className="tiny">{kind?.text}</span>
        {KINDS.some((k) => kindOff(k.value)) && (
          <span className="tiny">{group ? "Types that would leave out a current household are off." : `${partySize === 2 ? "Your household is two of you" : "Your household is just you"}, so a type that would leave you out is off.`}</span>
        )}
      </fieldset>

      <fieldset className="field">
        <legend className="kicker">what the group cooks</legend>
        <div className="opts two-up">
          {FOOD_STYLE_LIST.map((style) => (
            <label key={style} className={"opt" + (draft.foodStyle === style ? " on" : "")}>
              <input type="radio" name={`${uid}-food`} checked={draft.foodStyle === style} disabled={saving}
                onChange={() => set("foodStyle", style)} />
              <b>{FOOD_STYLE_LABEL[style]}</b>
              <span className="tiny">{foodStyleText(style)}</span>
            </label>
          ))}
        </div>
        <span className="tiny">
          {group && !draft.foodStyle ? "Not set yet. Pick one so neighbours know what’s cooked. " : ""}
          This is the group’s cooking style. Allergies and other needs stay in each diner’s own food notes.
        </span>
      </fieldset>

      <fieldset className="field">
        <legend className="kicker">how cooking counts</legend>
        <div className="opts two-up">
          <label className={"opt" + (draft.contributionRule === "household" ? " on" : "") + (locked ? " off" : "")}>
            <input type="radio" name={`${uid}-rule`} checked={draft.contributionRule === "household"} disabled={locked || saving} onChange={() => set("contributionRule", "household")} />
            <Icon name="home" size={22} />
            <b>Per household</b>
            <span className="tiny">Cook one night and your whole household eats all week.</span>
          </label>
          <label className={"opt" + (draft.contributionRule === "individual" ? " on" : "") + (locked ? " off" : "")}>
            <input type="radio" name={`${uid}-rule`} checked={draft.contributionRule === "individual"} disabled={locked || saving} onChange={() => set("contributionRule", "individual")} />
            <Icon name="user" size={22} />
            <b>Per diner</b>
            <span className="tiny">Each night you cook covers one person for the week.</span>
          </label>
        </div>
        <p className="well tiny example">{example}</p>
      </fieldset>

      <div className="field">
        <span className="kicker" id={`${uid}-price-lab`}>paid spot, per person per week</span>
        <div className="two">
          <div className="money">
            <span aria-hidden="true">{symbol}</span>
            <input className="input" type="number" inputMode="decimal" min={0} max={1000} step={0.5} value={draft.price} disabled={saving}
              aria-labelledby={`${uid}-price-lab`} onChange={(e) => set("price", e.target.value)} />
          </div>
          <label className="sr" htmlFor={`${uid}-cur`}>Currency</label>
          <select id={`${uid}-cur`} className="input" value={draft.currency} disabled={locked} onChange={(e) => set("currency", e.target.value as Currency)}>
            {CURRENCIES.map((c) => <option key={c.value} value={c.value}>{`${c.value} (${c.symbol})`}</option>)}
          </select>
        </div>
        <span className="tiny">
          {priceCents > 0 && nightsCount > 0
            ? `A paid spot covers one person for ${money(priceCents, draft.currency)} a week, and each night’s share, ${money(Math.round(priceCents / nightsCount), draft.currency)}, goes to whoever cooks it. Cooks are in for every dinner without one. Can’t make a night they cook? They pay someone ${money(priceCents, draft.currency)} or owe them a night to cook it in their place, and it still counts as their night.`
            : priceCents > 0 ? "Pick dinner nights to see the price per night." : "Spots are free: anyone not cooking still eats. Can’t make a night they cook? They owe someone a night to cook it in their place."}
        </span>
      </div>

      <fieldset className="field">
        <legend className="kicker">who can join</legend>
        <div className="opts two-up">
          {JOINING_ROLES.map((r) => (
            <label key={r} className={"opt" + (draft.roles.includes(r) ? " on" : "")}>
              <input type="checkbox" checked={draft.roles.includes(r)} disabled={saving} onChange={() => toggleRole(r)} />
              <Icon name={r === "cook" ? "bowl" : "ticket"} size={22} />
              <b>{r === "cook" ? "Cooks" : priceCents > 0 ? "Paid spots" : "Free spots"}</b>
              <span className="tiny">{r === "cook"
                ? "They pick the nights they cook, and are in for every dinner without paying or owing."
                : priceCents > 0 ? `An ongoing paid spot instead of cooking, ${money(priceCents, draft.currency)} a week per person, every week until they pause it.` : "An ongoing free spot instead of cooking, every week until they pause it."}</span>
            </label>
          ))}
        </div>
        <span className="tiny">People choose one as they ask to join, and can switch later to one you take. Changing this never moves anyone already in; requests waiting are checked again when you approve them.</span>
      </fieldset>

      <div className="field">
        <label className="kicker" htmlFor={`${uid}-size`}>group size</label>
        <div className="row">
          <div className="stepper">
            <button type="button" className="iconbtn sm" aria-label="Smaller group" disabled={capacity <= minDiners} onClick={() => bump(-1)}><Icon name="minus" size={16} stroke={2.6} /></button>
            <input id={`${uid}-size`} className="input tnum" type="number" inputMode="numeric" min={minDiners} max={100} step={1} value={draft.maxDiners}
              onChange={(e) => set("maxDiners", e.target.value)} aria-describedby={`${uid}-size-hint`} />
            <button type="button" className="iconbtn sm" aria-label="Bigger group" disabled={capacity >= 100} onClick={() => bump(1)}><Icon name="plus" size={16} stroke={2.6} /></button>
          </div>
          <span className="tiny" id={`${uid}-size-hint`}>diners in total. A couple counts as two.{group ? ` ${plural(dinerCount(group), "place")} taken now.` : ""}</span>
        </div>
      </div>

      {/* A new group is asked this on its own, once it exists, with the patch as neighbours would see it (see ListOnMap). */}
      {group && (
        <fieldset className="field">
          <legend className="kicker">who can find it</legend>
          <div className="opts two-up">
            <label className={"opt" + (!draft.listed ? " on" : "")}>
              <input type="radio" name={`${uid}-vis`} checked={!draft.listed} onChange={() => set("listed", false)} />
              <Icon name="lock" size={22} />
              <b>Invite only</b>
              <span className="tiny">Only people with your link can see it and ask.</span>
            </label>
            <label className={"opt" + (draft.listed ? " on" : "")}>
              <input type="radio" name={`${uid}-vis`} checked={draft.listed} onChange={() => set("listed", true)} />
              <Icon name="map" size={22} />
              <b>On the map</b>
              <span className="tiny">Neighbours can find it and ask to join.</span>
            </label>
          </div>
          <span className="tiny">
            {draft.listed
              ? "People nearby see the name, description, nights and a soft patch around your area. Addresses, menus and chat stay with members, and you approve every request."
              : "It stays off the map. You approve everyone who asks with your link."}
          </span>
        </fieldset>
      )}

      <label className="switchrow">
        <span className="col">
          <b>Taking requests to join</b>
          <span className="tiny">When this is off, nobody can ask, even with your link.</span>
        </span>
        <input type="checkbox" role="switch" checked={draft.accepting} onChange={(e) => set("accepting", e.target.checked)} />
      </label>

      <fieldset className="field">
        <legend className="kicker">group colour</legend>
        <div className="swatches">
          {COLORS.map((c) => (
            <label key={c} className={draft.color === c ? "swatch on" : "swatch"} title={COLOR_NAME[c]} style={{ "--sw": `var(--${c})`, "--sw-edge": `var(--${c}-edge)` } as CSSProperties}>
              <input type="radio" name={`${uid}-color`} checked={draft.color === c} onChange={() => set("color", c)} aria-label={COLOR_NAME[c]} />
              {draft.color === c ? <Icon name="check" size={18} stroke={3} /> : null}
            </label>
          ))}
        </div>
        <span className="tiny">Tints the group on the map and in lists.</span>
      </fieldset>

      {notes.length > 0 && (
        <div className="well" aria-live="polite">
          <span className="kicker">when you save</span>
          <ul className="facts">{notes.map((l) => <li key={l}><Icon name="check" size={14} stroke={2.6} /><span>{l}</span></li>)}</ul>
        </div>
      )}
      {locked && (
        <p className="tiny well">How cooking counts and the currency are fixed once dinners are planned, paid spots are taken or going on, nights are owed or a cook is paid for a week, as every week’s cover and amounts depend on them. Start a new group for different ones. The price and dinner nights can still change: from this week, with everything already agreed kept as it is.</p>
      )}
      {error && <p className="err" role="alert">{error}</p>}
      <div className="col" style={{ gap: 10 }}>
        <button className="btn primary wide" type="submit" disabled={saving}>{saving ? "Saving…" : group ? "Save settings" : "Create group"}</button>
        <button className="btn ghost wide" type="button" onClick={onCancel}>Cancel</button>
      </div>
    </form>
  );
}
