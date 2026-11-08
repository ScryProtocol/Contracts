"use client";

import { useId, useState, type KeyboardEvent } from "react";
import { searchAreas } from "../lib/client";
import { shortArea } from "../lib/discover";
import HotspotMap from "./hotspot-map";
import { Icon } from "./icons";

export type LocationDraft = { name: string; address: string; area: string; lat: number; lng: number };

type Area = { label: string; lat: number; lng: number };
type Search = { q: string; results: Area[] | null; error: string; pending: object | null };

const IDLE: Search = { q: "", results: null, error: "", pending: null };
const blank = (): LocationDraft => ({ name: "My kitchen", address: "", area: "", lat: NaN, lng: NaN });
const placed = (d: LocationDraft) => d.area.trim() !== "" && Number.isFinite(d.lat) && Number.isFinite(d.lng);
const same = (a: LocationDraft, b: LocationDraft) =>
  a.name === b.name && a.address === b.address && a.area === b.area && Object.is(a.lat, b.lat) && Object.is(a.lng, b.lng);
const squash = (text: string) => text.toLowerCase().replace(/[\s,.]+/g, " ").trim();
// Public listings round every location to a coarse grid; the preview shows exactly that.
const coarse = (v: number) => Math.round(v * 50) / 50;

// Network/JSON failures get a plain message, and the client's map hint doesn't apply here.
function problem(e: unknown) {
  const text = e instanceof Error && e.name === "Error" ? e.message.replace(/\s*You can still move the map\.?/i, "").trim() : "";
  return text || "Area search is unavailable right now. Please try again.";
}

export default function LocationFields({ value, onChange, disabled = false, preview = true }: {
  value: LocationDraft | null; onChange: (v: LocationDraft) => void; disabled?: boolean; preview?: boolean;
}) {
  const id = useId();
  const [draft, setDraft] = useState<LocationDraft>(() => value ?? blank());
  const [seen, setSeen] = useState(value);
  const [search, setSearch] = useState<Search>(IDLE);

  // Adopt outside changes (a reset or another location) but ignore echoes of our own edits.
  if (value !== seen) {
    setSeen(value);
    const next = value ?? blank();
    if (!same(next, draft)) {
      setDraft(next);
      setSearch(IDLE);
    }
  }

  const chosen = placed(draft);
  // A match was picked: its name can still be edited, or emptied, which only holds up saving until it's filled.
  const located = Number.isFinite(draft.lat) && Number.isFinite(draft.lng);
  const busy = search.pending !== null;
  const { results, error } = search;

  // Name/address stay local until an area is picked; after that every change reaches the parent.
  function commit(next: LocationDraft) {
    setDraft(next);
    if (value || chosen || placed(next)) onChange(next);
  }

  // New text drops old results, any in-flight search and the previous area, so nothing stale can be saved.
  function editQuery(q: string) {
    setSearch({ ...IDLE, q });
    if (draft.area || !Number.isNaN(draft.lat) || !Number.isNaN(draft.lng)) commit({ ...draft, area: "", lat: NaN, lng: NaN });
  }

  async function run() {
    const q = search.q.trim();
    if (disabled || busy) return;
    if (q.length < 2) {
      setSearch({ ...search, results: null, error: "Type a neighbourhood or postcode first." });
      return;
    }
    // Only the search box text is sent; refuse if the private address was pasted into it.
    const street = squash(draft.address);
    if (street.length >= 8 && squash(q).includes(street)) {
      setSearch({ ...search, results: null, error: "That’s your private address. Search just the neighbourhood or postcode." });
      return;
    }
    const ticket = {};
    setSearch({ ...search, results: null, error: "", pending: ticket });
    try {
      const found = (await searchAreas(q)).filter(r => typeof r.label === "string" && r.label.trim() !== "" && Number.isFinite(r.lat) && Number.isFinite(r.lng));
      setSearch(s => (s.pending === ticket ? { ...s, results: found, pending: null } : s));
    } catch (e) {
      const message = problem(e);
      setSearch(s => (s.pending === ticket ? { ...s, error: message, pending: null } : s));
    }
  }

  /** The match's first part is the area's name ("Peckham", not the borough, city and country after it); editable below. */
  function choose(r: Area) {
    commit({ ...draft, area: shortArea(r.label), lat: r.lat, lng: r.lng });
    setSearch(s => ({ ...s, results: null }));
  }

  function onKey(e: KeyboardEvent<HTMLInputElement>) {
    if (e.key !== "Enter" || e.nativeEvent.isComposing) return;
    e.preventDefault(); // search instead of submitting the parent form
    void run();
  }

  return (
    <div className="form location" role="group" aria-label="Location">
      <div className="field">
        <label className="kicker" htmlFor={`${id}-place`}>name of the place</label>
        <input id={`${id}-place`} className="input" maxLength={70} value={draft.name} placeholder="Mia’s kitchen, the community hall"
          onChange={e => commit({ ...draft, name: e.target.value })} disabled={disabled} autoComplete="off" />
      </div>
      <div className="field">
        <label className="kicker" htmlFor={`${id}-street`}>full address (private)</label>
        <input id={`${id}-street`} className="input" maxLength={300} value={draft.address} onChange={e => commit({ ...draft, address: e.target.value })}
          disabled={disabled} autoComplete="street-address" aria-describedby={`${id}-street-hint`} />
        <p id={`${id}-street-hint`} className="tiny"><Icon name="lock" size={12} stroke={2.4} /> Only approved members of the group see it.</p>
      </div>
      <div className="field">
        <label className="kicker" htmlFor={`${id}-area`}>neighbourhood for the map</label>
        <div className="findbar small">
          <Icon name="search" size={16} stroke={2.3} />
          <input id={`${id}-area`} className="input" maxLength={120} value={search.q} onChange={e => editQuery(e.target.value)} onKeyDown={onKey}
            disabled={disabled} autoComplete="off" enterKeyHint="search" placeholder="Neighbourhood or postcode" aria-describedby={`${id}-area-hint`} />
          <button type="button" className="btn soft mini" onClick={() => void run()} disabled={disabled || busy}>{busy ? "Searching…" : "Search"}</button>
        </div>
        <p id={`${id}-area-hint`} className="tiny">Search the area, not the street. Your address stays inside the group.</p>
      </div>
      {error && <p className="err" role="alert">{error}</p>}
      {results && results.length === 0 && <p className="tiny" role="status">No areas matched “{search.q.trim()}”. Try a postcode or a nearby neighbourhood.</p>}
      {results && results.length > 0 && (
        <div className="field" role="group" aria-label="Matching areas">
          <span className="tiny">Pick the closest match:</span>
          <div className="wrap">
            {results.map((r, i) => (
              <button key={`${i}-${r.label}`} type="button" className="chip" onClick={() => choose(r)} disabled={disabled}>{r.label}</button>
            ))}
          </div>
        </div>
      )}
      {located ? (
        <div className="field">
          <label className="kicker" htmlFor={`${id}-shown`}>shown on the map as</label>
          <input id={`${id}-shown`} className="input" maxLength={60} value={draft.area} onChange={e => commit({ ...draft, area: e.target.value })}
            disabled={disabled} autoComplete="off" aria-describedby={`${id}-shown-hint`} />
          <p id={`${id}-shown-hint`} className="tiny" aria-live="polite">
            {chosen ? "The neighbourhood, as neighbours would say it. Not the street." : "Give the area a name, like a neighbourhood."}
          </p>
        </div>
      ) : (
        <p className="tiny" aria-live="polite">No area chosen yet. Search, then pick a match.</p>
      )}
      {preview && chosen && (
        <div className="field">
          <span className="tiny">This soft patch is roughly what people outside the group can see:</span>
          <HotspotMap still height={140} selectedId="preview" label={`Preview of the public area around ${draft.area}`}
            groups={[{ id: "preview", name: draft.area, color: "soda", locations: [{ lat: coarse(draft.lat), lng: coarse(draft.lng) }] }]} />
        </div>
      )}
      <p className="tiny">Area search: © <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">OpenStreetMap contributors</a></p>
    </div>
  );
}
