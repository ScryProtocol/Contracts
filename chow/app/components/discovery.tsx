"use client";

import { useMemo, useRef, useState, type CSSProperties, type FormEvent, type KeyboardEvent, type RefObject } from "react";
import HotspotMap from "./hotspot-map";
import { searchAreas } from "../lib/client";
import { nextWeek } from "../lib/calculations";
import { joiningRoles, roleName, rolesNoun } from "../lib/joining";
import { SAMPLE_GROUPS } from "../lib/sample-groups";
import { KINDS, distanceTo, fitsKind, isSample, readPlace, savePlace, shortArea, type Kind, type Place } from "../lib/discover";
import type { Action, Bootstrap, FoodStyle, GroupListing, JoiningRole, SpotTerms } from "../lib/types";
import type { Act } from "../lib/use-chow";
import { Icon } from "./icons";
import { Avatar, Household, Seg, Simmer, money, useToast } from "./ui";
import {
  ELIGIBILITY_LABEL, FOOD_STYLE_LABEL, FOOD_STYLE_LIST, RULE_LABEL, cap, eligibilityText, failure, foodStyleLabel, foodStyleText,
  COOK_IN, householdNames, joinAnd, londonToday, longDate, nightLongNames, nightNames, nightPayHelp, peopleFor, plural, ruleText, spotPrice, spotSplit,
} from "./kit";

/* ---------- listing helpers ---------- */

export { isSample };
export const spaceIn = (g: GroupListing) => Math.max(0, g.maxDiners - g.memberCount);

/** Invite preview (even when unlisted), public listings, then example groups, each once. */
export function allListings(data: Bootstrap): GroupListing[] {
  const byId = new Map<string, GroupListing>();
  for (const g of [...(data.inviteGroup ? [data.inviteGroup] : []), ...data.listings, ...SAMPLE_GROUPS]) if (!byId.has(g.id)) byId.set(g.id, g);
  return Array.from(byId.values());
}

/** Why this household can't ask to join ("" when it can). `party` is null when there is no household yet. */
export function blocker(g: GroupListing, party: number | null): string {
  const left = spaceIn(g);
  if (!g.accepting) return "This group isn’t taking new requests right now.";
  if (!left) return "This group is full for now.";
  if (party === null) return "";
  if (!party) return "Add who’s eating to your household before asking to join.";
  if (g.eligibility === "singles" && party !== 1) return "This group is for people dining solo, and your household is two of you.";
  if (g.eligibility === "couples" && party !== 2) return "This group is for couples, and your household is just you.";
  if (party > left) return `There’s room for ${plural(left, "more diner")}, and your household is ${party}.`;
  return "";
}

type Tone = "good" | "wait" | "bad" | "info" | "plain";
const TONE_CLASS: Record<Tone, string> = { good: "like", wait: "sent", bad: "love", info: "info", plain: "" };
export function listingStatus(g: GroupListing, data: Bootstrap): { text: string; tone: Tone } | null {
  if (g.relationship === "member" || data.groups.some((x) => x.id === g.id)) return { text: "You’re in", tone: "good" };
  if (g.relationship === "pending") return { text: "Request pending", tone: "wait" };
  if (data.inviteGroup?.id === g.id) return { text: "Invited", tone: "info" };
  if (g.relationship === "declined") return { text: "Request declined", tone: "bad" };
  if (g.relationship === "withdrawn") return { text: "Request withdrawn", tone: "plain" };
  if (isSample(g.id)) return null;
  if (!g.accepting) return { text: "Not taking requests", tone: "plain" };
  const left = spaceIn(g);
  if (!left) return { text: "Full for now", tone: "plain" };
  return { text: `${plural(left, "place")} left`, tone: "good" };
}
export function StatusChip({ g, data }: { g: GroupListing; data: Bootstrap }) {
  const s = listingStatus(g, data);
  return s ? <span className={`chip static sm ${TONE_CLASS[s.tone]}`}>{s.text}</span> : null;
}

const distanceText = (d: number | null) => (d === null ? "" : d < 1 ? " · under 1 km away" : ` · about ${Math.round(d)} km away`);
const lower = (s: string) => s.charAt(0).toLowerCase() + s.slice(1);

/** Who it's for, what it cooks, which nights and the spot price: the same few tags on the list and the map. */
function ListingTags({ g }: { g: GroupListing }) {
  const nights = nightNames(g.nights);
  return (
    <span className="tags">
      <span className="chip static sm">{ELIGIBILITY_LABEL[g.eligibility]}</span>
      <span className="chip static sm">{foodStyleLabel(g.foodStyle)}</span>
      <span className="chip static sm">{nights.length > 4 ? plural(nights.length, "night") : nights.join(" · ")}</span>
      <span className="chip static sm">{g.weeklyPrice ? `${money(g.weeklyPrice, g.currency)} a week each` : "Free spots"}</span>
    </span>
  );
}

/** The group picked on the map, in a small card under it: enough to compare, and the way into the full group. */
function MapPeek({ g, data, d, onOpen, onClose, peekRef }: {
  g: GroupListing; data: Bootstrap; d: number | null; onOpen: () => void; onClose: () => void; peekRef: RefObject<HTMLDivElement | null>;
}) {
  return (
    <div ref={peekRef} className="card map-peek" role="group" aria-label={`${g.name}, picked on the map`}
      style={{ "--g-edge": `var(--${g.color}-edge)` } as CSSProperties}>
      <Household people={peopleFor(g.eligibility)} color={g.color} size={48} />
      <span className="map-peek-main">
        <span className="gcard-top">
          <b className="gcard-name">{g.name}</b>
          {isSample(g.id) && <span className="chip static sm practice">Practice</span>}
          <StatusChip g={g} data={data} />
        </span>
        <span className="tiny">Around {g.area}{distanceText(d)}</span>
        <ListingTags g={g} />
      </span>
      <button type="button" className="iconbtn map-peek-x" aria-label="Close preview" onClick={onClose}>
        <Icon name="x" size={16} stroke={2.6} />
      </button>
      <button type="button" className="btn primary mini map-peek-go" aria-haspopup="dialog" onClick={onOpen}>
        See the group<Icon name="arrow" size={16} stroke={2.6} />
      </button>
    </div>
  );
}

/* ---------- the Find screen ---------- */

/** "any" also shows older groups whose food style isn't set; a specific style never matches them. */
type Food = "any" | FoodStyle;
const FOODS: { value: Food; label: string }[] = [
  { value: "any", label: "Any food" }, ...FOOD_STYLE_LIST.map((s) => ({ value: s, label: FOOD_STYLE_LABEL[s] })),
];

type Props = {
  data: Bootstrap;
  selectedId: string | null;
  onOpen: (id: string) => void;
  onBack?: () => void;
  backLabel?: string;
  greeting?: string;
  onCreate: () => void;
  onProfile: () => void;
  onSignIn: () => void;
  onInviteCode: () => void;
};

export default function Discovery({ data, selectedId, onOpen, onBack, backLabel, greeting, onCreate, onProfile, onSignIn, onInviteCode }: Props) {
  const [kind, setKind] = useState<Kind>("all");
  const [food, setFood] = useState<Food>("any");
  const [roomOnly, setRoomOnly] = useState(false);
  const [area, setArea] = useState<string[] | null>(null);
  // The map opens where it was last taken on this device (a search or "Use my location"); London with nowhere known.
  const [center, setCenter] = useState<Place | null>(() => readPlace(typeof localStorage === "undefined" ? undefined : localStorage));
  const [focus, setFocus] = useState<{ id: string; at: number } | null>(null);
  const [q, setQ] = useState("");
  const [places, setPlaces] = useState<Place[]>([]);
  const [seeking, setSeeking] = useState<"" | "search" | "locate">("");
  const [findErr, setFindErr] = useState("");
  const qRef = useRef<HTMLInputElement>(null);
  const heroRef = useRef<HTMLElement>(null);
  const peekRef = useRef<HTMLDivElement>(null);
  // The group picked here, on the map or the list. It follows the app's choice whenever that changes
  // (a group opened from elsewhere), and can be let go of without closing anything.
  const [pick, setPick] = useState<string | null>(selectedId);
  const [picked, setPicked] = useState(""); // said aloud when a group is picked on the map
  const [seenSelected, setSeenSelected] = useState(selectedId);
  if (seenSelected !== selectedId) {
    setSeenSelected(selectedId);
    setPick(selectedId);
  }

  const all = useMemo(() => allListings(data), [data]);
  const party = data.profile ? data.profile.diners.length : null;
  const roomLabel = party === 2 ? "Room for you two" : party === 1 ? "Room for you" : "Has room";
  // One filtered set feeds both the map and the list, so the area search and map panning agree with it.
  const matching = useMemo(
    () => all.filter((g) => fitsKind(g.eligibility, kind) && (food === "any" || g.foodStyle === food) && (!roomOnly || !blocker(g, party))),
    [all, kind, food, roomOnly, party],
  );
  const rank = (g: GroupListing) =>
    g.id === data.inviteGroup?.id ? 0 : g.relationship === "member" ? 1 : g.relationship === "pending" ? 2 : isSample(g.id) ? 4 : 3;
  const shown = (area ? matching.filter((g) => area.includes(g.id) || g.id === pick) : matching)
    .map((g) => ({ g, d: distanceTo(g, center) }))
    .sort((a, b) => rank(a.g) - rank(b.g) || (a.d ?? 0) - (b.d ?? 0) || a.g.name.localeCompare(b.g.name));
  // The heading and the empty state speak of real groups; practice groups are listed all the same, stitched like on the map.
  const real = shown.filter(({ g }) => !isSample(g.id));
  const pending = all.filter((g) => g.relationship === "pending");
  const filtered = kind !== "all" || food !== "any" || roomOnly;
  const peek = pick ? matching.find((g) => g.id === pick && g.locations.length > 0) ?? null : null;
  const practiceOnMap = matching.some((g) => isSample(g.id) && g.locations.length > 0);

  async function find(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const query = q.trim();
    if (seeking) return;
    if (query.length < 2) { setFindErr("Type a neighbourhood or postcode first."); qRef.current?.focus(); return; }
    setSeeking("search");
    setFindErr("");
    setPlaces([]);
    try {
      const found = (await searchAreas(query)).filter((r) => r.label && Number.isFinite(r.lat) && Number.isFinite(r.lng));
      if (found.length === 1 && found[0]) goTo(found[0]);
      else setPlaces(found.slice(0, 6));
      if (!found.length) setFindErr("No places matched. Try a nearby area or a postcode.");
    } catch (x) {
      setFindErr(failure(x, "Area search isn’t working right now. You can still move the map."));
    } finally {
      setSeeking("");
    }
  }

  function locate() {
    const fail = (x?: GeolocationPositionError) => {
      setSeeking("");
      setFindErr(`${x?.code === 1 ? "Location access is off for this page." : "We couldn’t find your location."} Search for your neighbourhood instead.`);
      qRef.current?.focus();
    };
    setFindErr("");
    setPlaces([]);
    if (!navigator.geolocation) { fail(); return; }
    setSeeking("locate");
    try {
      // Your position moves the map, and is kept on this device so the map opens here next time. It is never sent.
      navigator.geolocation.getCurrentPosition((p) => {
        setSeeking("");
        goTo({ label: "Near you", lat: p.coords.latitude, lng: p.coords.longitude });
      }, fail, { timeout: 10000, maximumAge: 600000 });
    } catch {
      fail();
    }
  }

  /** Take the map to `p`: the list follows once the camera lands there (see HotspotMap), and the device remembers it. */
  function goTo(p: Place) {
    setCenter(p);
    setQ(p.label === "Near you" ? "" : p.label);
    setPlaces([]);
    setArea(null);
    savePlace(typeof localStorage === "undefined" ? undefined : localStorage, p);
  }
  function openFromList(id: string) {
    setPick(id);
    setPicked("");
    setFocus({ id, at: Date.now() });
    onOpen(id);
  }
  function pickOnMap(g: GroupListing) {
    setPick(g.id);
    setPicked(`${g.name}${isSample(g.id) ? ", a practice group," : ""} picked. Its details are under the map.`);
  }
  /** Let go of the map's pick; if focus was in its card, hand it back to the map. */
  function closePeek() {
    const back = !!peekRef.current?.contains(document.activeElement);
    setPick(null);
    setPicked("");
    if (back) heroRef.current?.querySelector<HTMLElement>(".leaflet-container")?.focus({ preventScroll: true });
  }
  const escapePeek = (e: KeyboardEvent<HTMLElement>) => {
    if (e.key !== "Escape" || !peek) return;
    e.stopPropagation();
    closePeek();
  };
  const clearAll = () => { setKind("all"); setFood("any"); setRoomOnly(false); setArea(null); };

  return (
    <>
      <div className="spread hdr">
        <div className="row hdr-lead">
          {onBack && (
            <button type="button" className="iconbtn" aria-label={backLabel || "Back"} onClick={onBack}>
              <Icon name="chevronL" size={20} stroke={2.4} />
            </button>
          )}
          <div className="col">
            <span className="kicker">{greeting || "dinner groups nearby"}</span>
            <h1 className="h1">Find your table</h1>
          </div>
        </div>
        <div className="hdr-actions">
          {!data.user ? (
            <button type="button" className="btn soft mini" onClick={onSignIn}>Sign in</button>
          ) : data.profile ? (
            <button type="button" className="me-btn" aria-label="Your household" onClick={onProfile}>
              <Avatar mascot={data.profile.mascot} color={data.profile.color} />
            </button>
          ) : null}
        </div>
      </div>

      {pending.length > 0 && (
        <section className="card stitch" aria-labelledby="mine-h">
          <span className="kicker" id="mine-h">waiting to hear back</span>
          <ul className="plain">
            {pending.map((g) => (
              <li key={g.id}>
                <button type="button" className="prow rowbtn" onClick={() => openFromList(g.id)}>
                  <Household people={peopleFor(g.eligibility)} color={g.color} size={36} />
                  <span className="nm"><b>{g.name}</b><span className="tiny">{isSample(g.id) ? "Request pending · try approval" : "Request pending · the hosts will reply here"}</span></span>
                  <Icon name="chevronR" size={18} stroke={2.4} />
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}

      <form className="findbar" role="search" aria-label="Find groups by area" onSubmit={(e) => void find(e)}>
        <Icon name="search" size={18} stroke={2.3} />
        <label className="sr" htmlFor="find-q">Neighbourhood or postcode</label>
        <input id="find-q" ref={qRef} className="input" maxLength={120} value={q} placeholder="Neighbourhood or postcode" autoComplete="off" enterKeyHint="search"
          onChange={(e) => { setQ(e.target.value); setPlaces([]); setFindErr(""); }} />
        <button type="submit" className="iconbtn sm go" aria-label="Search" disabled={!!seeking}>
          {seeking === "search" ? <span className="dots" aria-hidden="true" /> : <Icon name="arrow" size={18} stroke={2.4} />}
        </button>
        <button type="button" className="iconbtn sm" aria-label="Use my location" disabled={!!seeking} onClick={locate}>
          {seeking === "locate" ? <span className="dots" aria-hidden="true" /> : <Icon name="locate" size={18} stroke={2.2} />}
        </button>
      </form>
      {(seeking || findErr || places.length > 0) && (
        <div className="find-under" aria-live="polite">
          {seeking && <p className="tiny" role="status">{seeking === "search" ? "Looking that up…" : "Finding where you are…"}</p>}
          {findErr && <p className="err" role="alert">{findErr}</p>}
          {places.length > 0 && (
            <div className="wrap" role="group" aria-label="Matching places">
              {places.map((p, i) => <button key={i + p.label} type="button" className="chip" onClick={() => goTo(p)}>{p.label}</button>)}
            </div>
          )}
        </div>
      )}

      <section className="map-hero" aria-label="Map" ref={heroRef} onKeyDown={escapePeek}>
        <HotspotMap groups={matching} areaGroups={all} selectedId={pick} onSelect={pickOnMap} onClear={() => { setPick(null); setPicked(""); }}
          onAreaChange={setArea} practice={isSample} center={center} focus={focus} height={320}
          label="Map of dinner groups. Each soft patch is one group’s rough area. The same groups are listed below." />
        {peek && (
          <MapPeek g={peek} data={data} d={distanceTo(peek, center)} peekRef={peekRef} onOpen={() => onOpen(peek.id)} onClose={closePeek} />
        )}
        <p className="sr" aria-live="polite">{peek ? picked : ""}</p>
        <p className="tiny map-note">
          <Icon name="lock" size={13} stroke={2.4} />
          {practiceOnMap ? "Each patch is a rough area; dashed ones are practice groups. Exact addresses stay with members." : "Each patch is a rough area. Exact addresses stay with members."}
        </p>
      </section>

      <section className="filters" aria-label="Filter groups">
        <Seg label="Who the group is for" value={kind} options={KINDS} onChange={setKind} />
        <div className="wrap" role="group" aria-label="What the group cooks">
          {FOODS.map((f) => (
            <button key={f.value} type="button" className={food === f.value ? "chip on" : "chip"} aria-pressed={food === f.value}
              onClick={() => setFood(f.value)}>
              {food === f.value && <Icon name="check" size={14} stroke={3} />}{f.label}
            </button>
          ))}
        </div>
        <div className="wrap">
          <button type="button" className={roomOnly ? "chip on" : "chip"} aria-pressed={roomOnly} onClick={() => setRoomOnly((v) => !v)}>
            {roomOnly && <Icon name="check" size={14} stroke={3} />}{roomLabel}
          </button>
          {center && <span className="chip static">{center.label === "Near you" ? "Near you" : `Near ${shortArea(center.label)}`}</span>}
        </div>
      </section>

      {real.length > 0 && (
        <div className="spread list-head" aria-live="polite">
          <span className="kicker">{area ? `${plural(real.length, "group")} in this part of the map` : plural(real.length, "group")}</span>
          {area && <button type="button" className="btn ghost mini" onClick={() => setArea(null)}>Show everywhere</button>}
        </div>
      )}
      {real.length === 0 && (
        // No real group here: say so, and offer to start one, above whatever practice groups are listed.
        <section className="card empty" aria-live="polite">
          <Simmer size={64} />
          <span className="h2">{filtered ? "No groups match those filters" : area ? "No groups around here yet" : "No groups on the map yet"}</span>
          <span className="sub">{filtered ? "Loosen the filters to see more tables." : "Start one; it takes two minutes."}</span>
          {filtered ? (
            <button type="button" className="btn soft mini" onClick={clearAll}>Show all groups</button>
          ) : (
            <div className="wrap" style={{ justifyContent: "center" }}>
              <button type="button" className="btn primary mini" onClick={onCreate}>Start a group</button>
              {area && <button type="button" className="btn ghost mini" onClick={() => setArea(null)}>Show everywhere</button>}
            </div>
          )}
        </section>
      )}

      {shown.length > 0 && (
        <ul className="glist" aria-label="Groups">
          {shown.map(({ g, d }) => {
            const on = g.id === pick;
            const practice = isSample(g.id);
            return (
              <li key={g.id} id={"g-" + g.id}>
                <button type="button" className={`card gcard${practice ? " practice" : ""}${on ? " on" : ""}`} aria-haspopup="dialog"
                  style={{ "--g-edge": `var(--${g.color}-edge)` } as CSSProperties} onClick={() => openFromList(g.id)}>
                  <Household people={peopleFor(g.eligibility)} color={g.color} size={48} />
                  <span className="gcard-main">
                    <span className="gcard-top">
                      <b className="gcard-name">{practice && <span className="sr">Practice group: </span>}{g.name}</b>
                      <StatusChip g={g} data={data} />
                    </span>
                    <span className="tiny">Around {g.area}{distanceText(d)}</span>
                    <ListingTags g={g} />
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      )}

      <section className="card stitch" aria-labelledby="own-h">
        <div className="row" style={{ alignItems: "flex-start" }}>
          <span className="tile pop" aria-hidden="true" style={{ width: 46, height: 46 }}><Icon name="home" size={22} /></span>
          <div className="col grow" style={{ gap: 2 }}>
            <span className="kicker" id="own-h">your own table</span>
            <span className="h2">Don’t see one near you?</span>
            <span className="sub">Start a group with friends or neighbours. You choose whether it shows on the map or stays invite only.</span>
          </div>
        </div>
        <div className="btn-row">
          <button type="button" className="btn primary" onClick={onCreate}>Start a group</button>
          <button type="button" className="btn soft" onClick={onInviteCode}>Have an invite?</button>
        </div>
      </section>
    </>
  );
}

/* ---------- an ongoing paid spot's terms ---------- */

/**
 * An ongoing paid spot's terms, as anyone agreeing to one sees them: the price per person and for the household, how
 * it's split among each week's cooks, when it starts (`start`), that it repeats until paused, and that it steps aside
 * for other cover. Chow only records what's owed.
 */
export function SpotTermsFacts({ group, terms, start }: { group: Pick<GroupListing, "weeklyPrice" | "currency" | "nights">; terms: SpotTerms; start: string }) {
  return (
    <ul className="facts">
      <li><Icon name="ticket" size={16} stroke={2.3} /><span><b>{spotPrice(terms)}.</b> {spotSplit(group)}</span></li>
      <li><Icon name="refresh" size={16} stroke={2.3} /><span>{start}</span></li>
      <li><Icon name="swap" size={16} stroke={2.3} /><span>Any week you cook or owe a night instead, it steps aside, so you’re never covered twice.</span></li>
      {terms.cents > 0 && <li><Icon name="lock" size={16} stroke={2.3} /><span>You pay each cook yourself, however your group likes, and mark it in Money. chow never moves money.</span></li>}
    </ul>
  );
}

/* ---------- one group, in a sheet: details and the request to join ---------- */

type DetailProps = {
  listing: GroupListing;
  data: Bootstrap;
  invite: string;
  act: Act;
  showMap?: boolean;
  onOpenGroup: (id: string) => void;
  onSignIn: () => void;
  onProfile: () => void;
};

export function ListingDetail({ listing: g, data, invite, act, showMap = false, onOpenGroup, onSignIn, onProfile }: DetailProps) {
  const notify = useToast();
  const [message, setMessage] = useState("");
  const [role, setRole] = useState<JoiningRole | null>(null);
  const [busy, setBusy] = useState<"" | "request" | "withdraw" | "approve">("");
  const [err, setErr] = useState("");
  const inFlight = useRef(false);
  const sample = isSample(g.id);
  const party = data.profile ? data.profile.diners.length : null;
  const member = g.relationship === "member" || data.groups.some((x) => x.id === g.id);
  const invited = !!invite && data.inviteGroup?.id === g.id;
  const why = blocker(g, party);
  const status = g.relationship;
  // How they'll take part: one of the roles the group takes now, chosen here, never picked for them where there's a choice.
  const roles = joiningRoles(g);
  const picked = roles.length === 1 ? roles[0] ?? null : role && roles.includes(role) ? role : null;
  // A paid spot's terms, exactly as shown: the whole household at the group's price now. Approval holds to them.
  const terms: SpotTerms | null = party ? { diners: party, cents: g.weeklyPrice, currency: g.currency } : null;
  const spotWord = g.weeklyPrice ? "paid spot" : "free spot";
  const startWords = `It starts the week of ${longDate(nextWeek(londonToday()))} if you’re let in before then, or else the first full week after you’re let in. Then it repeats every week until you pause it in People.`;

  async function run(key: "request" | "withdraw" | "approve", action: Action, fields: Record<string, unknown>, done: () => void) {
    if (inFlight.current) return;
    inFlight.current = true;
    setBusy(key);
    setErr("");
    try {
      await act(action, fields);
      done();
    } catch (e) {
      setErr(failure(e, "That didn’t go through. Please try again."));
    } finally {
      inFlight.current = false;
      setBusy("");
    }
  }
  const request = () => {
    if (!picked) { setErr("Choose how you’ll take part first."); return; }
    void run("request", "group.request", { groupId: g.id, message: message.trim(), joiningRole: picked, ...(picked === "paid" && terms ? { spot: terms } : {}), ...(invited ? { inviteCode: invite } : {}) },
      () => { setMessage(""); notify(sample ? "Practice request saved. You can now preview approval." : `Request sent to ${g.name}. The hosts will take a look.`); });
  };
  const withdraw = () => run("withdraw", "request.withdraw", { groupId: g.id }, () => notify("Request withdrawn. You can ask again any time."));
  const approve = () => run("approve", "demo.approve", { groupId: g.id }, () => {
    notify("You’ve joined the practice group.");
    onOpenGroup(g.id);
  });

  const nights = nightLongNames(g.nights);
  return (
    <div className="form listing">
      <div className="row listing-head">
        <Household people={peopleFor(g.eligibility)} color={g.color} size={56} />
        <div className="col grow">
          <span className="kicker">around {g.area}</span>
          <span className="sub">{ELIGIBILITY_LABEL[g.eligibility]} · {foodStyleLabel(g.foodStyle)} · {g.weeklyPrice ? `${money(g.weeklyPrice, g.currency)} a week each` : "free spots"}</span>
        </div>
      </div>
      {sample && <p className="tiny well" role="note">An example group, to try Chow on. Asking to join stays on this device: no real host, address or dinner is involved.</p>}

      {member ? (
        <div className="banner good" role="status">
          <Simmer size={40} />
          <span><b>You’re in this group.</b> {sample ? "Explore your private practice space." : "The week, chat and addresses are all open to you."}</span>
          <div className="acts"><button type="button" className="btn primary mini" onClick={() => onOpenGroup(g.id)}>Open group</button></div>
        </div>
      ) : status === "pending" ? (
        <div className="banner wait" role="status">
          <Simmer size={40} />
          <span>
            <b>Request pending.</b> {sample ? "This is a practice request. Preview approval to try joining; no real host is contacted." : "The hosts will review it soon. You’ll see the group here as soon as they approve."}
            {g.requestRole === "cook" ? " You asked to join as a cook."
              : g.requestRole === "paid" ? ` You asked for an ongoing ${spotWord}${g.requestSpot ? `: ${lower(spotPrice(g.requestSpot))}` : ""}.` : ""}
            {/* Approval holds to the terms asked for, so a price changed since needs asking again. */}
            {g.requestSpot && (g.requestSpot.cents !== g.weeklyPrice || g.requestSpot.currency !== g.currency) ? " The price has changed since you asked, so the hosts can’t let you in on it. Withdraw and ask again at the new price." : ""}
          </span>
          <div className="acts">
            {sample && <button type="button" className="btn primary mini" disabled={!!busy} onClick={() => void approve()}>{busy === "approve" ? "Joining…" : "Preview approval"}</button>}
            <button type="button" className="btn soft mini" disabled={!!busy} onClick={() => void withdraw()}>{busy === "withdraw" ? "Withdrawing…" : "Withdraw request"}</button>
          </div>
        </div>
      ) : status === "declined" ? (
        <div className="banner bad">
          <Simmer size={40} />
          <span><b>Your last request was declined.</b> If things have changed, you can ask again.</span>
        </div>
      ) : status === "withdrawn" ? (
        <div className="banner">
          <Simmer size={40} />
          <span><b>You withdrew your request.</b> You can ask again any time.</span>
        </div>
      ) : invited ? (
        <div className="banner info">
          <Simmer size={40} />
          <span><b>You’ve been invited.</b> Send a request and a host will let you in.</span>
        </div>
      ) : null}

      {g.description && <p className="sub listing-desc">{g.description}</p>}

      <ul className="facts">
        <li><Icon name="people" size={16} stroke={2.3} /><span><b>{ELIGIBILITY_LABEL[g.eligibility]}.</b> {eligibilityText(g.eligibility)}</span></li>
        <li><Icon name="bowl" size={16} stroke={2.3} /><span>Dinner on {joinAnd(nights) || "nights to be set"}.</span></li>
        <li><Icon name="plate" size={16} stroke={2.3} /><span><b>{foodStyleLabel(g.foodStyle)}.</b> {foodStyleText(g.foodStyle)}</span></li>
        <li><Icon name="swap" size={16} stroke={2.3} /><span><b>{RULE_LABEL[g.contributionRule]}.</b> {roles.includes("paid") ? ruleText(g.contributionRule, party) : COOK_IN}</span></li>
        {/* A paid spot is a way to take part; a cook is in for every dinner, and pays or owes someone to cook a night they can't make. */}
        <li><Icon name="ticket" size={16} stroke={2.3} /><span>{`${g.weeklyPrice
          ? (roles.includes("paid") ? `A paid spot is up to ${money(g.weeklyPrice, g.currency)} a week per person, each night’s share going to whoever cooks it. ` : "")
          : "Spots are free. "}Cooking but can’t make your night? ${cap(nightPayHelp(g))}.`}</span></li>
        <li><Icon name="people" size={16} stroke={2.3} /><span><b>{cap(rolesNoun(g))}{roles.length === 1 ? " right now" : " welcome"}.</b> {[
          roles.includes("cook") ? "Cooks pick the nights they cook, and are in for every dinner without paying or owing." : "",
          roles.includes("paid") ? `A ${spotWord} repeats every week until you pause it.` : "",
        ].filter(Boolean).join(" ")}</span></li>
        {!sample && <li><Icon name="home" size={16} stroke={2.3} /><span>{plural(g.householdCount, "household")} · {g.memberCount} of {g.maxDiners} places taken</span></li>}
        <li><Icon name="lock" size={16} stroke={2.3} /><span>{sample ? "Try requesting and joining on this device. No real address or host is involved." : "Exact addresses, the menu and the chat open up once a host approves you."}</span></li>
      </ul>

      {showMap && g.locations.length > 0 && (
        <HotspotMap groups={[g]} selectedId={g.id} practice={isSample} still height={150} label={`Rough area of ${g.name}`} />
      )}

      {member || status === "pending" ? null : !data.user ? (
        <div className="col" style={{ gap: 10 }}>
          <p className="sub">Sign in to ask for a place. It only takes a minute, and you’ll come straight back here.</p>
          <button type="button" className="btn primary wide" onClick={onSignIn}>Sign in to request</button>
        </div>
      ) : !data.profile ? (
        <div className="col" style={{ gap: 10 }}>
          <p className="sub">{sample ? "Tell us who’s eating first, so you can try joining as one person or two." : "Tell us who’s eating first, so the hosts know who they’re saying yes to."}</p>
          <button type="button" className="btn primary wide" onClick={onProfile}>Set up your household</button>
        </div>
      ) : why ? (
        <div className="col" style={{ gap: 10 }}>
          <p className="tiny" id={"why-" + g.id}>{why}</p>
          <button type="button" className="btn primary wide" disabled aria-describedby={"why-" + g.id}>Request to join</button>
        </div>
      ) : (
        <form className="form" onSubmit={(e) => { e.preventDefault(); void request(); }}>
          <div className="well who">
            <span className="kicker">your request</span>
            <ul className="diners">
              {data.profile.diners.map((d) => (
                <li key={d.id}><b>{d.name}</b><span className="tiny">{d.diet.trim() || "No food notes"}</span></li>
              ))}
            </ul>
            <span className="tiny">
              {sample ? "This practice request stays on your device. " : `The hosts see ${data.profile.diners.length === 2 ? `${householdNames(data.profile.diners)}’s names` : "your name"}, food notes and how you’ll take part. `}
              <button type="button" className="linkbtn" onClick={onProfile}>Edit</button>
            </span>
          </div>
          <fieldset className="field">
            <legend className="kicker">how you’ll take part</legend>
            <div className="opts">
              {roles.map((r) => (
                <label key={r} className={"opt wide" + (picked === r ? " on" : "")}>
                  <input type="radio" name={"role-" + g.id} checked={picked === r} disabled={!!busy} onChange={() => { setRole(r); setErr(""); }} />
                  <span className="tile" aria-hidden="true" style={{ width: 38, height: 38 }}><Icon name={r === "cook" ? "bowl" : "ticket"} size={18} /></span>
                  <span className="col" style={{ minWidth: 0 }}>
                    <b>{roleName(g, r)}</b>
                    <span className="tiny">{r === "cook"
                      ? "You pick the nights you cook, week by week or as a usual night, and you’re in for every dinner, whether or not you cook that week. Nothing to pay or owe to book."
                      : `${terms ? spotPrice(terms) : cap(spotWord)}, instead of cooking.`}</span>
                  </span>
                </label>
              ))}
            </div>
            {roles.length === 1 && <span className="tiny">{`This group takes ${rolesNoun(g)} right now.`}</span>}
          </fieldset>
          {picked === "paid" && terms && (
            <div className="well">
              <span className="kicker">{`your ongoing ${spotWord}`}</span>
              <SpotTermsFacts group={g} terms={terms} start={startWords} />
            </div>
          )}
          <div className="field">
            <label className="kicker" htmlFor={"msg-" + g.id}>say hello (optional)</label>
            <textarea id={"msg-" + g.id} className="input" rows={3} maxLength={500} value={message}
              placeholder="A little about you, nights that suit, anything the cooks should know"
              onChange={(e) => setMessage(e.target.value.slice(0, 500))} aria-describedby={"msg-count-" + g.id} />
            <span className="tiny" id={"msg-count-" + g.id}>{message.length}/500</span>
          </div>
          {(status === "declined" || status === "withdrawn") && <p className="tiny">This sends a fresh request.</p>}
          <button type="submit" className="btn primary wide" disabled={!!busy || !picked}>
            {busy === "request" ? "Sending…" : !picked ? "Choose how you’ll take part" : picked === "paid" ? `Request to join with a ${spotWord}` : "Request to join as a cook"}
          </button>
        </form>
      )}
      {err && <p className="err" role="alert">{err}</p>}
    </div>
  );
}
