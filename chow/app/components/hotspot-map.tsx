"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { MASCOTS } from "../lib/mascots";
import { Icon } from "./icons";
import { groupHull, hullCenter, placeLabels, type LabelBox, type Rect } from "./map-geometry";
import { Simmer } from "./ui";
import { withBase } from "../lib/base-path";

/** Anything with public coarse locations can be drawn: listings, or a preview of a new location. */
export type HotspotGroup = { id: string; name: string; color: string; locations: { lat: number; lng: number }[] };

type Props<G extends HotspotGroup> = {
  groups: G[];
  /** All discoverable groups, before food/household filters, for a stable geographic selection. */
  areaGroups?: G[];
  selectedId?: string | null;
  onSelect?: (group: G) => void;
  /** Called when someone taps the open map, away from every hotspot. */
  onClear?: () => void;
  /**
   * Called with the ids of hotspots inside the view when someone taps "Search this area", and once the camera has
   * landed on `center`; with null when "Show every group" widens the view to everything.
   */
  onAreaChange?: (ids: string[] | null) => void;
  /** Practice groups get a stitched (dashed) edge, so they never pass for real listings. */
  practice?: (id: string) => boolean;
  center?: { lat: number; lng: number } | null;
  /** Fly to this group's hotspot whenever `at` changes. */
  focus?: { id: string; at: number } | null;
  height?: number;
  label?: string;
  /** A small preview: no panning, zooming, controls or keyboard stop. */
  still?: boolean;
};

// Minimal typings for the vendored Leaflet build, loaded at runtime from /vendor rather than bundled.
type LatLng = [number, number];
type Point = { x: number; y: number };
interface LBounds { extend(b: LBounds): LBounds; intersects(b: LBounds): boolean; isValid(): boolean }
interface LLayer { addTo(map: LMap): this; remove(): this; on(type: string, fn: () => void): this }
interface LPolygon extends LLayer { bringToFront(): this; getBounds(): LBounds; getElement(): Element | undefined }
interface LMarker extends LLayer { setZIndexOffset(offset: number): this }
interface LMap {
  setView(center: LatLng, zoom: number, opts?: object): LMap;
  flyTo(center: LatLng, zoom: number, opts?: object): LMap;
  fitBounds(bounds: LBounds, opts?: object): LMap;
  panInside(at: LatLng, opts?: object): LMap;
  zoomIn(delta?: number, opts?: object): LMap;
  zoomOut(delta?: number, opts?: object): LMap;
  getZoom(): number;
  getMinZoom(): number;
  getMaxZoom(): number;
  getSize(): Point;
  latLngToContainerPoint(at: LatLng): Point;
  getBounds(): LBounds;
  invalidateSize(opts?: object): LMap;
  on(type: string, fn: () => void): LMap;
  once(type: string, fn: () => void): LMap;
  remove(): LMap;
}
interface Leaflet {
  map(el: HTMLElement, opts?: object): LMap;
  tileLayer(url: string, opts?: object): LLayer;
  polygon(points: unknown, opts?: object): LPolygon;
  marker(at: LatLng, opts?: object): LMarker;
  divIcon(opts: object): unknown;
  latLngBounds(points: LatLng[]): LBounds;
}

/** One drawn group: its patch, its name label and where that label sits. `w`: the label's open width, last measured. */
type Spot = { poly: LPolygon; pin: LMarker; tag: HTMLElement; hull: LatLng[]; center: LatLng; w: number };

const LONDON: LatLng = [51.5074, -0.1278];
const CSS_HREF = withBase("/vendor/leaflet.css");
const TILES = "https://tile.openstreetmap.org/{z}/{x}/{y}.png";
const CREDIT = '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors';
const LABEL_H = 30; // an open name's height, and a folded label's size: Simmer's face on the group's colour
const EDGE = 10; // names keep clear of the frame's stitched edge
let leafletPromise: Promise<Leaflet> | null = null;

function loadLeaflet(): Promise<Leaflet> {
  if (typeof window === "undefined") return Promise.reject(new Error("Leaflet needs a browser"));
  if (!document.querySelector(`link[href="${CSS_HREF}"]`)) {
    const link = document.createElement("link");
    link.rel = "stylesheet";
    link.href = CSS_HREF;
    document.head.appendChild(link);
  }
  const w = window as unknown as { L?: Leaflet };
  if (w.L) return Promise.resolve(w.L);
  if (!leafletPromise) {
    leafletPromise = new Promise<Leaflet>((resolve, reject) => {
      const script = document.createElement("script");
      const fail = (msg: string) => { script.remove(); reject(new Error(msg)); };
      script.src = withBase("/vendor/leaflet.js");
      script.async = true;
      script.onload = () => (w.L ? resolve(w.L) : fail("Leaflet missing after load"));
      script.onerror = () => fail("Leaflet failed to load");
      document.head.appendChild(script);
    }).catch((err: unknown) => {
      leafletPromise = null; // a later mount can retry with a fresh script tag
      throw err;
    });
  }
  return leafletPromise;
}

const calm = () => typeof window !== "undefined" && !!window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
/** v8 palette names only; anything else is drawn in soda rather than reaching into CSS. */
const tone = (color: string) => (/^[a-z]+$/.test(color) ? color : "soda");
/** Room for the controls on the right and the credit underneath. */
const padFor = (still: boolean) => (still ? { padding: [24, 24] } : { paddingTopLeft: [28, 28], paddingBottomRight: [68, 36] });

/** A group's name on the map, built from text nodes only: a button when it can be chosen, plain text in a preview. */
function labelFor(name: string, color: string, practice: boolean, button: boolean): HTMLElement {
  const el = document.createElement(button ? "button" : "span");
  el.className = practice ? "hs-label practice" : "hs-label";
  el.style.setProperty("--hs", `var(--${color}, var(--soda))`);
  el.style.setProperty("--hs-edge", `var(--${color}-edge, var(--soda-edge))`);
  if (el instanceof HTMLButtonElement) {
    el.type = "button";
    // Folded labels hide the name visually, so the accessible name never depends on it.
    el.setAttribute("aria-label", practice ? `${name}, practice group` : name);
    el.setAttribute("aria-pressed", "false");
  }
  const face = document.createElement("span");
  face.className = "simmer disc hs-face";
  face.setAttribute("aria-hidden", "true");
  const img = document.createElement("img");
  img.src = withBase(MASCOTS.simmer.src);
  img.alt = "";
  img.draggable = false;
  img.decoding = "async";
  face.appendChild(img);
  const text = document.createElement("span");
  text.className = "hs-name";
  text.textContent = name; // text only, never HTML
  el.appendChild(face);
  el.appendChild(text);
  return el;
}

/**
 * Opens as many names as fit without piling up, each running right from Simmer's face on its patch, or left near
 * the edge; the rest fold to just his face, which never moves.
 */
function arrange(map: LMap, spots: Map<string, Spot>, selectedId: string | null | undefined, frame: HTMLElement | null, cover: (HTMLElement | null)[]) {
  const size = map.getSize();
  if (!size.x || !size.y) return;
  const origin = frame?.getBoundingClientRect();
  const blocked: Rect[] = [];
  for (const el of cover) {
    const r = el?.getBoundingClientRect();
    if (origin && r && r.width && r.height) blocked.push({ x0: r.left - origin.left, y0: r.top - origin.top, x1: r.right - origin.left, y1: r.bottom - origin.top });
  }
  const items: LabelBox[] = [];
  spots.forEach((s, id) => {
    if (!s.tag.classList.contains("mini")) s.w = s.tag.offsetWidth || s.w;
    const p = map.latLngToContainerPoint(s.center);
    items.push({ id, x: p.x, y: p.y, w: s.w, h: LABEL_H, keep: id === selectedId });
  });
  const open = placeLabels(items, { w: size.x, h: size.y }, LABEL_H, blocked, EDGE);
  spots.forEach((s, id) => {
    const side = open.get(id);
    s.tag.classList.toggle("mini", !side);
    s.tag.classList.toggle("flip", side === "left");
  });
}

export function HotspotMap<G extends HotspotGroup>({ groups, areaGroups, selectedId, onSelect, onClear, onAreaChange, practice, center, focus, height = 300, label = "Map of dinner groups", still = false }: Props<G>) {
  const elRef = useRef<HTMLDivElement>(null);
  const frameRef = useRef<HTMLDivElement>(null);
  const ctrlRef = useRef<HTMLDivElement>(null);
  const hereRef = useRef<HTMLButtonElement>(null);
  const mapRef = useRef<{ L: Leaflet; map: LMap } | null>(null);
  const spotsRef = useRef(new Map<string, Spot>());
  const groupsRef = useRef(groups);
  const areaGroupsRef = useRef(areaGroups);
  const areaChangeRef = useRef(onAreaChange);
  // Where the map opens: the place given at mount, else London. Opening on a known place is a choice of what to show,
  // so the first drawing doesn't widen the view to every group there is.
  const startRef = useRef(center);
  const fittedRef = useRef(false);
  const autoUntil = useRef(0); // camera moves we start ourselves don't count as the person exploring
  const focusDone = useRef(0);
  const selectRef = useRef(onSelect);
  const clearRef = useRef(onClear);
  const practiceRef = useRef(practice);
  const pickedRef = useRef(selectedId);
  const [mapVersion, setMapVersion] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [moved, setMoved] = useState(false);
  const [zoom, setZoom] = useState({ at: 11, min: 0, max: 19 });
  const lat = center?.lat;
  const lng = center?.lng;
  // Redraw only when what is drawn changes, not on every refresh of the same listings.
  const signature = groups.map((g) => `${g.id}|${g.name}|${g.color}|${practice?.(g.id) ? 1 : 0}|${g.locations.map((l) => `${l.lat},${l.lng}`).join(";")}`).join("~");

  useEffect(() => { selectRef.current = onSelect; }, [onSelect]);
  useEffect(() => { clearRef.current = onClear; }, [onClear]);
  useEffect(() => { practiceRef.current = practice; }, [practice]);
  useEffect(() => { groupsRef.current = groups; }, [groups]);
  useEffect(() => { areaGroupsRef.current = areaGroups; }, [areaGroups]);
  useEffect(() => { areaChangeRef.current = onAreaChange; }, [onAreaChange]);

  // Our own camera moves: mark them so the "Search this area" pill only follows the person.
  const move = useCallback((fn: (map: LMap) => void) => {
    const map = mapRef.current?.map;
    if (!map) return;
    autoUntil.current = Date.now() + 1600;
    fn(map);
  }, []);
  const relayout = useCallback(() => {
    const map = mapRef.current?.map;
    if (map) arrange(map, spotsRef.current, pickedRef.current, frameRef.current, [ctrlRef.current, hereRef.current]);
  }, []);
  /** The groups whose patch is in view now, to whoever asked: "Search this area", or the camera landing on a place. */
  const searchArea = useCallback(() => {
    const inst = mapRef.current;
    const tell = areaChangeRef.current;
    if (!inst || !tell) return;
    const view = inst.map.getBounds();
    const ids: string[] = [];
    // Keep the geographic choice independent of the current food/household chips.
    // Otherwise changing a chip would remain trapped in the previous chip's IDs.
    for (const group of areaGroupsRef.current ?? groupsRef.current) {
      const hull = groupHull(group.locations);
      if (!hull.length) continue;
      const bounds = inst.L.latLngBounds(hull);
      if (bounds.isValid() && view.intersects(bounds)) ids.push(group.id);
    }
    tell(ids);
    setMoved(false);
  }, []);

  useEffect(() => {
    let cancelled = false;
    let map: LMap | null = null;
    let observer: ResizeObserver | null = null;
    loadLeaflet().then(
      (L) => {
        const el = elRef.current;
        if (cancelled || !el) return;
        const quiet = calm();
        const start = startRef.current;
        map = L.map(el, {
          zoomControl: false, dragging: !still, touchZoom: !still, doubleClickZoom: !still, boxZoom: false,
          keyboard: !still, scrollWheelZoom: false,
          zoomAnimation: !quiet, fadeAnimation: !quiet, markerZoomAnimation: !quiet,
        }).setView(start ? [start.lat, start.lng] : LONDON, start ? 13 : 11);
        fittedRef.current = !!start;
        let loaded = 0;
        let failed = 0;
        L.tileLayer(TILES, { maxZoom: 19, attribution: CREDIT })
          .on("tileload", () => { loaded += 1; })
          .on("tileerror", () => {
            failed += 1;
            if (failed >= 4 && loaded === 0) setError((e) => e ?? "The map couldn’t load right now.");
          })
          .addTo(map);
        const m = map;
        const zoomed = () => setZoom({ at: m.getZoom(), min: m.getMinZoom(), max: m.getMaxZoom() });
        zoomed();
        m.on("movestart", () => {
          if (Date.now() < autoUntil.current) return;
          setMoved(true);
        });
        m.on("zoomend", zoomed);
        m.on("zoomend moveend resize", relayout);
        // Hotspots and labels don't bubble their clicks, so this is a tap on the open map.
        m.on("click", () => clearRef.current?.());
        if (typeof ResizeObserver !== "undefined") {
          observer = new ResizeObserver(() => m.invalidateSize({ animate: false }));
          observer.observe(el);
        }
        mapRef.current = { L, map: m };
        setMapVersion((v) => v + 1);
        // Names measured before the display font arrived are re-measured once it has.
        void document.fonts?.ready.then(() => {
          if (cancelled) return;
          spotsRef.current.forEach((s) => s.tag.classList.remove("mini"));
          relayout();
        });
      },
      () => { if (!cancelled) setError("The map couldn’t load right now."); },
    );
    return () => {
      cancelled = true;
      observer?.disconnect();
      map?.remove();
      mapRef.current = null;
      spotsRef.current = new Map();
      fittedRef.current = false;
    };
  }, [still, relayout]);

  useEffect(() => {
    const inst = mapRef.current;
    if (!inst) return;
    const { L, map } = inst;
    // v8 palette tokens: pastel fill from --{color}, outline from --{color}-edge.
    const css = getComputedStyle(elRef.current ?? document.documentElement);
    const token = (name: string, fallback: string) => css.getPropertyValue(name).trim() || fallback;
    const choosable = !still && !!selectRef.current;
    const spots = new Map<string, Spot>();
    for (const g of groupsRef.current) {
      if (spots.has(g.id)) continue;
      const hull = groupHull(g.locations);
      const mid = hullCenter(hull);
      if (!hull.length || !mid) continue;
      const color = tone(g.color);
      const stitched = !!practiceRef.current?.(g.id);
      const poly = L.polygon(hull, {
        className: stitched ? "hs practice" : "hs",
        color: token(`--${color}-edge`, "#A9C6DB"),
        fillColor: token(`--${color}`, "#C3DAEA"),
        fillOpacity: 0.42, weight: 2, lineJoin: "round", lineCap: "round",
        interactive: choosable, bubblingMouseEvents: false,
      }).addTo(map);
      const tag = labelFor(g.name, color, stitched, choosable);
      // A zero-size anchor at the patch's centre; CSS sets the label's Simmer face on it.
      const pin = L.marker(mid, {
        icon: L.divIcon({ html: tag, className: "hs-pin", iconSize: [0, 0] }),
        interactive: choosable, keyboard: false, bubblingMouseEvents: false,
      }).addTo(map);
      if (choosable) {
        const pick = () => selectRef.current?.(g);
        // Hovering a patch or focusing its label opens a folded name above its neighbours.
        const warm = (hot: boolean) => () => {
          tag.classList.toggle("hot", hot);
          pin.setZIndexOffset(pickedRef.current === g.id ? 1000 : hot ? 900 : 0);
        };
        poly.on("click", pick).on("mouseover", warm(true)).on("mouseout", warm(false));
        pin.on("click", pick);
        tag.addEventListener("mouseenter", warm(true));
        tag.addEventListener("mouseleave", warm(false));
        tag.addEventListener("blur", warm(false));
        tag.addEventListener("focus", () => {
          warm(true)();
          // Tabbing onto a label out of view brings its patch into view; a tap or click leaves the camera alone.
          let keyed = false;
          try { keyed = tag.matches(":focus-visible"); } catch { /* older browsers */ }
          if (keyed) move((m) => m.panInside(mid, { padding: [56, 56], animate: !calm() }));
        });
      }
      spots.set(g.id, { poly, pin, tag, hull, center: mid, w: 48 + g.name.length * 7 });
    }
    spotsRef.current = spots;
    // Fit everything once for browsing; a still preview follows whatever it shows.
    if ((!fittedRef.current || still) && spots.size) {
      const all = L.latLngBounds([]);
      spots.forEach(({ poly }) => all.extend(poly.getBounds()));
      if (all.isValid()) {
        move((m) => m.fitBounds(all, { ...padFor(still), maxZoom: 14, animate: false }));
        fittedRef.current = true;
      }
    }
    relayout();
    return () => spots.forEach(({ poly, pin }) => { poly.remove(); pin.remove(); });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [signature, mapVersion]);

  // The chosen patch: bolder and on top, ringed like a sticker, its name always open; the rest step back.
  useEffect(() => {
    pickedRef.current = selectedId;
    const inst = mapRef.current;
    let halo: LPolygon | null = null;
    for (const [id, s] of spotsRef.current) {
      const on = id === selectedId;
      s.poly.getElement()?.classList.toggle("on", on);
      s.tag.classList.toggle("on", on);
      if (s.tag instanceof HTMLButtonElement) s.tag.setAttribute("aria-pressed", String(on));
      s.pin.setZIndexOffset(on ? 1000 : 0);
      if (on && inst) {
        const ring = getComputedStyle(elRef.current ?? document.documentElement).getPropertyValue("--surface").trim() || "#FFFFFF";
        halo = inst.L.polygon(s.hull, { className: "hs-halo", color: ring, weight: 9, opacity: 0.9, fill: false, lineJoin: "round", interactive: false }).addTo(inst.map);
        s.poly.bringToFront();
      }
    }
    relayout();
    return () => { halo?.remove(); };
  }, [selectedId, signature, mapVersion, relayout]);

  // The "Search this area" pill takes room at the top: names fold away from it.
  useEffect(() => { relayout(); }, [moved, relayout]);

  useEffect(() => {
    if (lat == null || lng == null) return;
    const inst = mapRef.current;
    if (!inst) return;
    const quiet = calm();
    // Once the camera has landed there, the list follows the view, as "Search this area" would.
    if (areaChangeRef.current) inst.map.once("moveend", searchArea);
    move((m) => (quiet ? m.setView([lat, lng], 13, { animate: false }) : m.flyTo([lat, lng], 13, { duration: 0.8 })));
  }, [lat, lng, mapVersion, move, searchArea]);

  const focusId = focus?.id;
  const focusAt = focus?.at;
  useEffect(() => {
    if (!focusId || !focusAt || focusDone.current === focusAt) return;
    const spot = spotsRef.current.get(focusId);
    if (!spot) return; // not drawn yet: try again once it is
    const bounds = spot.poly.getBounds();
    if (!bounds.isValid()) return;
    focusDone.current = focusAt;
    move((m) => m.fitBounds(bounds, { ...padFor(still), maxZoom: 14, animate: !calm() }));
  }, [focusId, focusAt, signature, mapVersion, still, move]);

  const zoomBy = (step: 1 | -1) => {
    const map = mapRef.current?.map;
    if (!map) return;
    if (step > 0) map.zoomIn(1, { animate: !calm() });
    else map.zoomOut(1, { animate: !calm() });
  };
  /** Every group in view, and the list with them: a part of the map is no longer what's being looked at. */
  const showAll = () => {
    const inst = mapRef.current;
    if (!inst) return;
    const all = inst.L.latLngBounds([]);
    spotsRef.current.forEach(({ poly }) => all.extend(poly.getBounds()));
    if (all.isValid()) move((m) => m.fitBounds(all, { ...padFor(false), maxZoom: 14, animate: !calm() }));
    areaChangeRef.current?.(null);
    setMoved(false);
  };

  const live = !still && mapVersion > 0 && !error;
  const picking = !!selectedId && groups.some((g) => g.id === selectedId);
  return (
    <div className={`chow-map${still ? " still" : ""}${picking ? " picking" : ""}`}>
      <div ref={frameRef} className="map-frame" style={{ height }}>
        <div ref={elRef} className="map-el" role="region" aria-label={label} />
        {!mapVersion && !error && (
          <div className="map-veil loading" aria-hidden="true">
            <Simmer size={still ? 34 : 46} />
            <span>Unrolling the map…</span>
          </div>
        )}
        {error && (
          <div className="map-veil">
            <Simmer size={still ? 34 : 46} />
            <span>{error}</span>
          </div>
        )}
        {live && (
          <div ref={ctrlRef} className="map-ctrl" role="group" aria-label="Map controls">
            <div className="map-zoom">
              <button type="button" aria-label="Zoom in" disabled={zoom.at >= zoom.max} onClick={() => zoomBy(1)}>
                <Icon name="plus" size={18} stroke={2.6} />
              </button>
              <button type="button" aria-label="Zoom out" disabled={zoom.at <= zoom.min} onClick={() => zoomBy(-1)}>
                <Icon name="minus" size={18} stroke={2.6} />
              </button>
            </div>
            {groups.length > 0 && (
              <button type="button" className="map-fit" aria-label="Show every group" title="Show every group" onClick={showAll}>
                <Icon name="frame" size={18} stroke={2.4} />
              </button>
            )}
          </div>
        )}
        {live && onAreaChange && moved ? (
          <button ref={hereRef} type="button" className="btn soft mini map-here" onClick={searchArea}>
            <Icon name="search" size={15} stroke={2.6} />Search this area
          </button>
        ) : null}
      </div>
      {error && !still ? <p className="tiny" role="status">Every group is still in the list below.</p> : null}
    </div>
  );
}

export default HotspotMap;
