"use client";

import { useId, useImperativeHandle, useRef, useState, type Ref, type CSSProperties, type FormEvent } from "react";
import LocationFields, { type LocationDraft } from "./location-fields";
import { withBase } from "../lib/base-path";
import { dinnerRequests } from "../lib/calculations";
import { goPlus, stashPlusThen } from "../lib/client";
import { CATERING_PROBLEM, HK_LIMITS, HK_LIMITS_LONG, HK_PATH, HK_STATEMENT, LA_COUNTY, cateringWord, inCalifornia, kitchenProblem, postedKitchen } from "../lib/home-kitchen";
import { JOINING_ROLES, joiningRoles } from "../lib/joining";
import { PLUS_SPOT } from "../lib/plus-spots";
import { HOST_MEMBERS, TIER_NAME } from "../lib/plus-tiers";
import { DEFAULT_ZONE, deviceZone, zoneChoices, zoneLabel } from "../lib/zones";
import type { Color, ContributionRule, Eligibility, FoodStyle, GroupState, JoiningRole } from "../lib/types";
import { Icon } from "./icons";
import { PlusNote, useOwnerLock } from "./plus";
import { Household, money } from "./ui";
import {
  COLORS, COLOR_NAME, DAY_LONG, DAY_SHORT, FOOD_STYLE_LABEL, FOOD_STYLE_LIST, cap, dayLabel, dinerCount, failure, fits, isFoodStyle, joinAnd, todayIn,
  nightLongNames, weekday,
} from "./kit";

type Currency = GroupState["currency"];
type Props = {
  group?: GroupState;
  /** Whether the group being changed is this account's own. A new one always is. */
  owner?: boolean;
  partySize: number;
  save: (fields: Record<string, unknown>) => Promise<void>;
  onCancel: () => void;
  dismissRef?: Ref<() => boolean>;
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
  /** A California home kitchen's permit, as its host posts it: asked for only of a paid group cooking there (see KitchenDraft). */
  kitchen: KitchenDraft;
};
/** What a host fills in of their home kitchen (see HomeKitchen in lib/types), and `consent`, the box beside it. */
type KitchenDraft = { permit: string; agency: string; business: string; address: string; consent: boolean };
/** The draft as the server takes it and as it's compared with what's saved: the parts filled in, trimmed, and the box. */
const kitchenFields = (k: KitchenDraft) => ({ ...postedKitchen({ permit: k.permit.trim(), agency: k.agency.trim(), business: k.business.trim(), address: k.address.trim() }), consent: k.consent });

const CURRENCIES: { value: Currency; symbol: string }[] = [
  { value: "GBP", symbol: "£" }, { value: "USD", symbol: "$" }, { value: "EUR", symbol: "€" },
];
const KINDS: { value: Eligibility; label: string; people: 1 | 2 | 3 }[] = [
  { value: "singles", label: "Singles", people: 1 },
  { value: "couples", label: "Couples", people: 2 },
  { value: "mixed", label: "Everyone", people: 3 },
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
  notes.push("Everything already agreed stays as it was.");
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

export default function GroupForm({ group, owner = !group, partySize, save, onCancel, dismissRef }: Props) {
  const uid = useId();
  const ownerLock = useOwnerLock();
  const [step, setStep] = useState(0);
  const titleRef = useRef<HTMLHeadingElement>(null);
  const [initial] = useState<Draft>(() => ({
    name: group?.name ?? "",
    description: group?.description ?? "",
    area: group?.area ?? "",
    color: group?.color ?? "yolk",
    eligibility: group?.eligibility ?? "mixed",
    contributionRule: group?.contributionRule ?? "household",
    price: String((group?.weeklyPrice ?? 0) / 100),
    currency: group?.currency ?? "GBP",
    maxDiners: String(group?.maxDiners ?? 12),
    nights: group ? [...group.nights] : [0, 1, 2, 3],
    accepting: group?.accepting ?? true,
    listed: group?.listed ?? false,
    timeZone: group ? group.timeZone ?? DEFAULT_ZONE : deviceZone(),
    foodStyle: group && isFoodStyle(group.foodStyle) ? group.foodStyle : null,
    roles: group ? joiningRoles(group) : ["cook"],
    kitchen: {
      permit: group?.homeKitchen?.permit ?? "", agency: group?.homeKitchen?.agency ?? "", business: group?.homeKitchen?.business ?? "",
      address: group?.homeKitchen?.address ?? "", consent: !!group?.homeKitchen?.consentAt,
    },
  }));
  const [draft, setDraft] = useState(initial);
  const [location, setLocation] = useState<LocationDraft>(() => ({ name: "My kitchen", address: "", area: "", lat: NaN, lng: NaN }));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  const reviewing = !!group || step === 2;
  const dismiss = () => {
    if (saving) return false;
    if ((draft !== initial || step > 0) && !window.confirm("Discard your changes to this group?")) return false;
    onCancel();
    return true;
  };
  useImperativeHandle(dismissRef, () => dismiss);

  function goTo(next: number) {
    setError("");
    setStep(next);
    titleRef.current?.focus({ preventScroll: true });
    const sheet = titleRef.current?.closest(".sheet");
    if (sheet) sheet.scrollTop = 0;
  }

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
  // A home kitchen in California's eyes (see isCaHomeKitchen), as the form stands: spots that cost, and a cook location
  // there, the first place being a new group's only one. Only then is a permit asked about, or "catering" refused.
  const inCa = group ? group.venues.some((v) => inCalifornia(v.lat, v.lng)) : inCalifornia(location.lat, location.lng);
  const kitchenHere = inCa && priceCents > 0;
  // A price on the spots of a group of their own waits on chow host (see pricesSpots in lib/plus-spots.ts): one set where
  // there was none, or another one, outside California's home kitchens. Saving goes by way of Checkout then, and what
  // was being saved is kept for the way back (see submit). A host who isn't the owner is told by the server instead.
  const waits = ownerLock && owner && priceOk && priceCents > 0 && !kitchenHere && (!group || priceCents !== group.weeklyPrice || draft.currency !== group.currency);
  const setKitchen = (patch: Partial<KitchenDraft>) => { setDraft((d) => ({ ...d, kitchen: { ...d.kitchen, ...patch } })); setError(""); };

  const kindOff = (k: Eligibility): string => {
    if (group) return group.members.every((m) => fits(k, m.diners.length)) ? "" : "Some households here wouldn’t fit.";
    if (fits(k, partySize)) return "";
    return partySize === 2 ? "Your household is two of you." : "Your household is just you.";
  };

  function toggleRole(role: JoiningRole) {
    setDraft((d) => {
      const roles = JOINING_ROLES.filter((r) => (r === role ? !d.roles.includes(r) : d.roles.includes(r)));
      return { ...d, roles, ...(role === "paid" && !roles.includes("paid") ? { price: "0" } : {}) };
    });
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
    const tableProblem = !draft.name.trim() ? "Give the group a name." :
      draft.nights.length === 0 ? "Pick at least one dinner night." :
      !group && !draft.foodStyle ? "Pick what the group cooks." : "";
    const locationProblem = !(Number.isFinite(location.lat) && Number.isFinite(location.lng) && location.area.trim())
      ? "Search for your neighbourhood and pick a match, so the group has a place."
      : !location.name.trim() || !location.address.trim() ? "Add the name and full address of the first place. Only members see the address." : "";
    if (!reviewing) {
      const problem = step === 0 ? tableProblem : locationProblem;
      if (problem) setError(problem);
      else goTo(step + 1);
      return;
    }
    const problem = tableProblem || (
      group && !draft.area.trim() ? "Add an area name, like a neighbourhood." :
      kitchenHere && (cateringWord(draft.name) || cateringWord(draft.description) || cateringWord(draft.kitchen.business)) ? CATERING_PROBLEM :
      kitchenHere && kitchenProblem(kitchenFields(draft.kitchen), draft.kitchen.consent) ? kitchenProblem(kitchenFields(draft.kitchen), draft.kitchen.consent) :
      !Number.isFinite(weeklyPrice) || weeklyPrice < 0 ? "Enter a paid spot price of 0 or more." :
      weeklyPrice > 100000 ? "That spot price is a bit high. Keep it under 1,000." :
      !Number.isInteger(maxDiners) || maxDiners < minDiners || maxDiners > 100 ? `Group size must be a whole number from ${minDiners} to 100.` :
      !draft.roles.length ? "Take cooks, paid spots or both." :
      weeklyPrice === 0 && !draft.roles.includes("cook") ? "Spots are free here, so the group needs cooks. Take cooks too, or set a price for paid spots." :
      kindOff(draft.eligibility) || "");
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
    // A home kitchen's permit goes only from a paid group cooking in California, and a new group's only once there's
    // something of it to post; anywhere else whatever was saved is left alone.
    const kitchen = kitchenFields(draft.kitchen);
    if (kitchenHere && (group || Object.keys(kitchen).length > 1 || kitchen.consent)) fields.homeKitchen = kitchen;
    let payload = fields;
    if (group) {
      // Send only what changed, so untouched rules never trip the "fixed after commitments" check. An older group with no
      // zone saved is London's (see zoneOf), so the zone goes only when it's been changed from that. Its home kitchen is
      // compared as the form sends it.
      const saved = kitchenFields({ permit: "", agency: "", business: "", address: "", ...group.homeKitchen, consent: !!group.homeKitchen?.consentAt });
      const before: Record<string, unknown> = { ...(group as unknown as Record<string, unknown>), timeZone: group.timeZone ?? DEFAULT_ZONE, homeKitchen: saved };
      payload = Object.fromEntries(Object.entries(fields).filter(([k, v]) => JSON.stringify(before[k]) !== JSON.stringify(v)));
      if (!Object.keys(payload).length) { onCancel(); return; }
    } else {
      payload = { ...fields, venue: { name: location.name.trim(), address: location.address.trim(), area: location.area, lat: location.lat, lng: location.lng } };
    }
    setSaving(true);
    setError("");
    if (waits) {
      // Off to Stripe's Checkout for chow host, with this save kept for the way back: paying finishes it (see app/chow-client.tsx).
      stashPlusThen({ action: group ? "group.update" : "group.create", fields: group ? { ...payload, groupId: group.id } : payload });
      try {
        await goPlus("checkout", "plusplus"); // the browser leaves; the form stays busy until it has
      } catch (err) {
        setError(failure(err, "Couldn’t open Stripe’s checkout. Please try again."));
        setSaving(false);
      }
      return;
    }
    try {
      await save(payload); // the parent closes the form on success
    } catch (err) {
      setError(failure(err, "That couldn’t be saved. Please try again."));
    } finally {
      setSaving(false);
    }
  }

  return (
    <form className="form" onSubmit={submit} aria-busy={saving} noValidate>
      {!group && (
        <div className="group-progress">
          <h3 ref={titleRef} tabIndex={-1} aria-live="polite">
            <span className="kicker">Step {step + 1} of 3</span>
            {["Your table", "Your kitchen", "How it works"][step]}
          </h3>
          <progress aria-label="Group setup" max={3} value={step + 1} />
        </div>
      )}
      {(group || step === 0) && <>
        <div className="field">
          <label className="kicker" htmlFor={`${uid}-name`}>group name</label>
          <input id={`${uid}-name`} className="input" maxLength={70} value={draft.name} placeholder="Elm Street dinners" onChange={(e) => set("name", e.target.value)} required />
        </div>
        <div className="field">
          <label className="kicker" htmlFor={`${uid}-desc`}>a few words about it (optional)</label>
          <textarea id={`${uid}-desc`} className="input" rows={3} maxLength={1000} value={draft.description}
            placeholder="What you like to cook, how relaxed it is, what newcomers can expect" onChange={(e) => set("description", e.target.value)} />
        </div>

        <fieldset className="field">
          <legend className="kicker">dinner nights</legend>
          <div className="wrap" role="group" aria-label="Dinner nights">
            {DAY_SHORT.map((day, i) => (
              <button key={day} type="button" className={draft.nights.includes(i) ? "chip on" : "chip"} aria-pressed={draft.nights.includes(i)}
                disabled={saving} onClick={() => toggleNight(i)}>{day}</button>
            ))}
          </div>
        </fieldset>

        <fieldset className="field">
          <legend className="kicker">what the group cooks</legend>
          <div className="opts two-up">
            {FOOD_STYLE_LIST.map((style) => (
              <label key={style} className={"opt" + (draft.foodStyle === style ? " on" : "")}>
                <input type="radio" name={`${uid}-food`} checked={draft.foodStyle === style} disabled={saving}
                  onChange={() => set("foodStyle", style)} />
                <b>{FOOD_STYLE_LABEL[style]}</b>
              </label>
            ))}
          </div>
        </fieldset>
      </>}
      {(group || step === 1) && <>
        {group ? (
          <div className="field">
            <label className="kicker" htmlFor={`${uid}-area`}>area name</label>
            <input id={`${uid}-area`} className="input" maxLength={120} value={draft.area} onChange={(e) => set("area", e.target.value)} required />
          </div>
        ) : (
          <fieldset className="well">
            <legend className="kicker">your first place</legend>
            <LocationFields value={location} onChange={setLocation} disabled={saving} />
          </fieldset>
        )}

        <div className="field">
          <label className="kicker" htmlFor={`${uid}-zone`}>time zone</label>
          <select id={`${uid}-zone`} className="input" value={draft.timeZone} disabled={saving} onChange={(e) => set("timeZone", e.target.value)}>
            {zoneChoices(draft.timeZone, group?.timeZone).map((z) => <option key={z} value={z}>{zoneLabel(z)}</option>)}
          </select>
        </div>
      </>}
      {reviewing && <>
        <fieldset className="field">
          <legend className="kicker">who can join</legend>
          <div className="opts two-up">
            {JOINING_ROLES.map((r) => (
              <label key={r} className={"opt" + (draft.roles.includes(r) ? " on" : "")}>
                <input type="checkbox" checked={draft.roles.includes(r)} disabled={saving} onChange={() => toggleRole(r)} />
                <Icon name={r === "cook" ? "bowl" : "ticket"} size={22} />
                <b>{r === "cook" ? "Cooks" : !group ? "Offer spots" : priceCents > 0 ? "Paid spots" : "Free spots"}</b>
              </label>
            ))}
          </div>
          {!group && <span className="tiny">{draft.roles.includes("paid") ? "Set a price below, or leave it at zero for free spots." : "Everyone takes a turn cooking. No subscription needed."}</span>}
        </fieldset>

        {draft.roles.includes("paid") && (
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
            {priceCents > 0 && nightsCount > 0 && <span className="tiny">{`${money(Math.round(priceCents / nightsCount), draft.currency)} a night, to whoever cooks it.`}</span>}
          </div>
        )}

        {/* Only a paid group cooking in California is asked this (see app/lib/home-kitchen.ts): every part is optional. */}
        {kitchenHere && (
          <fieldset className="well">
            <legend className="kicker">california home kitchen (optional)</legend>
            <span className="tiny">{`Shown to everyone as “${HK_STATEMENT}”, with your permit. ${HK_LIMITS.year} permit limits: ${HK_LIMITS_LONG}. `}
              <a href={withBase(HK_PATH)} target="_blank" rel="noreferrer">What chow posts</a>
            </span>
            <div className="field">
              <label className="kicker" htmlFor={`${uid}-permit`}>permit #</label>
              <input id={`${uid}-permit`} className="input" maxLength={40} value={draft.kitchen.permit} disabled={saving} autoComplete="off"
                onChange={(e) => setKitchen({ permit: e.target.value })} />
            </div>
            <div className="field">
              <label className="kicker" htmlFor={`${uid}-agency`}>issuing agency</label>
              <input id={`${uid}-agency`} className="input" maxLength={120} value={draft.kitchen.agency} disabled={saving} autoComplete="off"
                placeholder="The county or city health agency on your permit" onChange={(e) => setKitchen({ agency: e.target.value })} />
              <div className="wrap">
                <button type="button" className={draft.kitchen.agency === LA_COUNTY.agency ? "chip sm on" : "chip sm"} aria-pressed={draft.kitchen.agency === LA_COUNTY.agency}
                  disabled={saving} title={LA_COUNTY.agency} onClick={() => setKitchen({ agency: LA_COUNTY.agency })}>{LA_COUNTY.label}</button>
              </div>
            </div>
            <div className="field">
              <label className="kicker" htmlFor={`${uid}-business`}>business name (optional)</label>
              <input id={`${uid}-business`} className="input" maxLength={70} value={draft.kitchen.business} disabled={saving} autoComplete="off"
                onChange={(e) => setKitchen({ business: e.target.value })} />
            </div>
            <div className="field">
              <label className="kicker" htmlFor={`${uid}-public-address`}>public address (optional)</label>
              <input id={`${uid}-public-address`} className="input" maxLength={200} value={draft.kitchen.address} disabled={saving} autoComplete="off"
                aria-describedby={`${uid}-public-address-hint`} onChange={(e) => setKitchen({ address: e.target.value })} />
              <span className="tiny" id={`${uid}-public-address-hint`}>Everyone sees this one, unlike your cook locations.</span>
            </div>
            <label className="switchrow">
              <span className="col">
                <b>Share with health agencies</b>
                <span className="tiny">chow may give this kitchen’s name and permit number to health agencies when California law asks it to (§114367.6).</span>
              </span>
              <input type="checkbox" checked={draft.kitchen.consent} disabled={saving} onChange={(e) => setKitchen({ consent: e.target.checked })} />
            </label>
          </fieldset>
        )}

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
          {KINDS.some((k) => kindOff(k.value)) && (
            <span className="tiny">{group ? "Types that would leave out a household here are off." : "Types that would leave you out are off."}</span>
          )}
        </fieldset>

        <fieldset className="field">
          <legend className="kicker">how cooking counts</legend>
          <div className="opts two-up">
            <label className={"opt" + (draft.contributionRule === "household" ? " on" : "") + (locked ? " off" : "")}>
              <input type="radio" name={`${uid}-rule`} checked={draft.contributionRule === "household"} disabled={locked || saving} onChange={() => set("contributionRule", "household")} />
              <Icon name="home" size={22} />
              <b>Per household</b>
              <span className="tiny">One night’s cooking covers the whole household.</span>
            </label>
            <label className={"opt" + (draft.contributionRule === "individual" ? " on" : "") + (locked ? " off" : "")}>
              <input type="radio" name={`${uid}-rule`} checked={draft.contributionRule === "individual"} disabled={locked || saving} onChange={() => set("contributionRule", "individual")} />
              <Icon name="user" size={22} />
              <b>Per diner</b>
              <span className="tiny">One night’s cooking covers one person.</span>
            </label>
          </div>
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
            <span className="tiny" id={`${uid}-size-hint`}>diners in total{group ? ` · ${dinerCount(group)} taken` : ""}</span>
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
              </label>
              {/* Taken off the map by whoever runs chow (see GroupState.mapHold): not theirs to put back, and said so. */}
              <label className={"opt" + (draft.listed ? " on" : "") + (group.mapHold ? " off" : "")}>
                <input type="radio" name={`${uid}-vis`} checked={draft.listed} disabled={!!group.mapHold} onChange={() => set("listed", true)} />
                <Icon name="map" size={22} />
                <b>On the map</b>
              </label>
            </div>
            {group.mapHold
              ? <span className="tiny">chow has taken this group off the map, so it can’t go back on for now.</span>
              : draft.listed && <span className="tiny">Addresses, menus and chat stay with members.</span>}
          </fieldset>
        )}

        <label className="switchrow">
          <b>Taking requests to join</b>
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
        </fieldset>

        {notes.length > 0 && (
          <div className="well" aria-live="polite">
            <span className="kicker">when you save</span>
            <ul className="facts">{notes.map((l) => <li key={l}><Icon name="check" size={14} stroke={2.6} /><span>{l}</span></li>)}</ul>
          </div>
        )}
        {locked && (
          <p className="tiny well">How cooking counts and the currency are fixed once the group is under way.</p>
        )}
        {!group && (
          <div className="well">
            <b>{draft.name} · {location.area}</b>
            <span className="sub">{joinAnd(nightLongNames(draft.nights))} · {draft.foodStyle && FOOD_STYLE_LABEL[draft.foodStyle]}</span>
            <span className="tiny">Invite only to start. You can choose to appear on the map after creating the group.</span>
          </div>
        )}
      </>}
      {error && <p className="err" role="alert">{error}</p>}
      {reviewing && waits && <PlusNote tier="plusplus">{`${PLUS_SPOT} ${HOST_MEMBERS} Free spots need nothing.`}</PlusNote>}
      <div className="col" style={{ gap: 10 }}>
        <button className="btn primary wide" type="submit" disabled={saving}>
          {!reviewing ? step === 0 ? "Next · Your kitchen" : "Next · How it works" : waits ? (saving ? "Off to Stripe…" : `Get ${TIER_NAME.plusplus} and ${group ? "save" : "create group"}`) : saving ? "Saving…" : group ? "Save settings" : "Create group"}
        </button>
        {!group && step > 0 && <button className="btn soft wide" type="button" disabled={saving} onClick={() => goTo(step - 1)}>Back</button>}
        <button className="btn ghost wide" type="button" onClick={dismiss} disabled={saving}>Cancel</button>
      </div>
    </form>
  );
}
