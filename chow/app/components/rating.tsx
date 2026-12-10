"use client";

import { useRef, useState } from "react";
import type { CSSProperties, KeyboardEvent, PointerEvent } from "react";
import type { Dinner, GroupState, MealRating } from "../lib/types";
import type { Act } from "../lib/use-chow";
import { needsCook } from "../lib/calculations";
import { NO_RATING, RATINGS_SHOWN, RATING_MAX, RATING_MIN, RATING_SCORES, canRate } from "../lib/ratings";
import { Icon } from "./icons";
import { useToast } from "./ui";
import { dayName, failure, plural, todayIn } from "./kit";

// What households made of a dinner once it had happened: a score out of 10 each, given in one tap on a meter that
// fills up to it, in the dinner's sheet and on its card. The screens are only ever sent how many households have
// scored a dinner, their average once two have, and this household's own score (see MealRating in ../lib/types), so
// nothing here can say who gave what: there is nothing to say it from. Who can score a dinner is the server's rule,
// asked here to know what to offer (see ../lib/ratings).

/** What this screen was sent of a dinner's scores: none yet, for a dinner nobody has scored. */
export const ratingOf = (group: Pick<GroupState, "ratings">, mealId: string): MealRating => group.ratings?.[mealId] ?? NO_RATING;
/** An average as it's written: always to one decimal place, "8.0" as much as "8.5", so it never reads as one household's score. */
export const averageText = (average: number) => average.toFixed(1);
/** Whether a dinner has happened, so has scores to show or to give. One nobody cooked never did. */
const happened = (group: GroupState, meal: Dinner) => meal.date < todayIn(group) && !needsCook(meal);
/** Whether `userId`'s household can score `meal` and hasn't yet: what the Week tab points out. */
export const toRate = (group: GroupState, meal: Dinner, userId: string) =>
  canRate(group, meal.id, userId, todayIn(group)) && ratingOf(group, meal.id).mine === null;

/** How many households have scored a dinner, in a few words: never what they gave, which only the pill says, and only as an average. */
export function ratingWords(rating: MealRating): string {
  if (rating.average !== null) return plural(rating.count, "rating");
  return rating.count ? `${plural(rating.count, "rating")} · average shows at ${RATINGS_SHOWN}` : "no ratings yet";
}

/** A dinner's average on a small star pill, for its card and its sheet. Nothing at all until two households have scored it. */
export function RatingPill({ rating }: { rating: MealRating }) {
  if (rating.average === null) return null;
  return (
    <span className="rated tnum" role="img" aria-label={`Rated ${averageText(rating.average)} out of ${RATING_MAX} by ${plural(rating.count, "household")}`}>
      <Icon name="star" size={13} stroke={2.2} />{averageText(rating.average)}
    </span>
  );
}

/** How far a finger or the mouse travels along the meter before it's a slide and not a tap, in px. */
const SLIDE = 6;
/** Where each key takes the focus along the meter, from the pip at `at` of `count`: up and right are higher, as on a slider. */
const moves = (at: number, count: number): Record<string, number> =>
  ({ ArrowRight: at + 1, ArrowUp: at + 1, ArrowLeft: at - 1, ArrowDown: at - 1, Home: 0, End: count - 1 });

/**
 * A finished dinner's scores: its average, once it has one, and how many households have scored it, for everyone in
 * the group; and for a household that was booked for it, a meter of ten to score it on. One tap gives a score and
 * another changes it: the meter fills at once and the score is sent as it does, with nothing to confirm. Sliding along
 * the meter gives the score it's let go on. One pip takes Tab and the arrow keys move along the rest, as in a group of
 * radios, though only Enter or Space gives a score.
 */
export function RatingSection({ group, meal, userId, act }: { group: GroupState; meal: Dinner; userId: string; act: Act }) {
  const notify = useToast();
  // The score just given, shown at once while it's sent; and the one under a finger sliding along the meter.
  const [sending, setSending] = useState<number | null>(null);
  const [sliding, setSliding] = useState<number | null>(null);
  const [err, setErr] = useState("");
  const inFlight = useRef(false);
  const scale = useRef<HTMLDivElement>(null);
  // A press on the meter that may turn into a slide: where it began, and whether it has gone far enough to be one.
  const press = useRef<{ id: number; x: number; y: number; slid: boolean } | null>(null);
  if (!happened(group, meal)) return null;

  const rating = ratingOf(group, meal.id);
  const can = canRate(group, meal.id, userId, todayIn(group));
  const mine = rating.mine;
  const given = sending ?? mine;
  const shown = sliding ?? given;

  /** One score at a time, and never the one already given: so a tap, a slide and the click after it can't send twice. */
  async function give(score: number) {
    if (inFlight.current || score === mine) return;
    inFlight.current = true;
    setSending(score);
    setErr("");
    try {
      await act("meal.rate", { groupId: group.id, mealId: meal.id, score });
      notify(`Rated ${score} out of ${RATING_MAX}. Thanks!`);
    } catch (e) {
      setErr(failure(e, "That didn’t save. Tap a score to try again."));
    } finally {
      inFlight.current = false;
      setSending(null);
    }
  }

  /** The score whose pip lies under `x`, or the nearest end's, whichever way the meter runs. */
  function scoreAt(x: number): number | null {
    const pips = scale.current?.querySelectorAll("button");
    const first = pips?.[0]?.getBoundingClientRect();
    const last = pips?.[pips.length - 1]?.getBoundingClientRect();
    if (!pips || !first || !last) return null;
    const from = Math.min(first.left, last.left);
    const width = Math.max(first.right, last.right) - from;
    if (!(width > 0)) return null;
    const i = Math.min(pips.length - 1, Math.max(0, Math.floor(((x - from) / width) * pips.length)));
    return RATING_SCORES[first.left <= last.left ? i : pips.length - 1 - i] ?? null;
  }
  function endSlide() {
    press.current = null;
    setSliding(null);
  }
  function onPointerDown(e: PointerEvent<HTMLDivElement>) {
    press.current = inFlight.current || (e.pointerType === "mouse" && e.button !== 0) ? null : { id: e.pointerId, x: e.clientX, y: e.clientY, slid: false };
  }
  function onPointerMove(e: PointerEvent<HTMLDivElement>) {
    const p = press.current;
    if (!p || p.id !== e.pointerId) return;
    // A mouse let go somewhere else never said so here.
    if (e.pointerType === "mouse" && !(e.buttons & 1)) return endSlide();
    if (!p.slid) {
      // Sideways, and further than a tap wobbles: up and down is the page scrolling, which takes the pointer away.
      const dx = Math.abs(e.clientX - p.x);
      if (dx < SLIDE || dx <= Math.abs(e.clientY - p.y)) return;
      p.slid = true;
      // Keep hearing of it once it strays off the meter. Not every browser can, and the pointer may already be gone.
      try { e.currentTarget.setPointerCapture?.(e.pointerId); } catch { /* the slide still works over the meter */ }
    }
    const score = scoreAt(e.clientX);
    if (score !== null) setSliding(score);
  }
  function onPointerUp(e: PointerEvent<HTMLDivElement>) {
    const p = press.current;
    if (!p || p.id !== e.pointerId) return;
    const score = p.slid ? scoreAt(e.clientX) : null;
    endSlide();
    if (score !== null) void give(score);
  }
  function onKeyDown(e: KeyboardEvent<HTMLDivElement>) {
    // Enter still held from whatever opened this isn't a score: giving one takes a press of its own.
    if (e.key === "Enter" && e.repeat) return e.preventDefault();
    const pips = Array.from(e.currentTarget.querySelectorAll("button"));
    const at = pips.findIndex((p) => p === document.activeElement);
    const to = moves(at, pips.length)[e.key];
    if (at < 0 || to === undefined || e.altKey || e.ctrlKey || e.metaKey) return;
    e.preventDefault();
    pips[Math.min(pips.length - 1, Math.max(0, to))]?.focus();
  }

  return (
    <section className="well rating" aria-label="Rating">
      <div className="spread">
        <span className="kicker">{can ? "how was it?" : "rating"}</span>
        <RatingPill rating={rating} />
      </div>
      {can && (
        // `--n` is how far the bar has filled (see .rate-scale): the score under a sliding finger, else the one given.
        <div ref={scale} className={sliding === null ? "rate-scale" : "rate-scale sliding"} role="group" style={{ "--n": shown ?? 0 } as CSSProperties}
          aria-label={`Rate ${dayName(meal.date)}’s dinner from ${RATING_MIN} to ${RATING_MAX}`} aria-busy={sending !== null}
          onPointerDown={onPointerDown} onPointerMove={onPointerMove} onPointerUp={onPointerUp} onPointerCancel={endSlide}
          onLostPointerCapture={(e) => { if (e.target === e.currentTarget) endSlide(); }} onKeyDown={onKeyDown}>
          {RATING_SCORES.map((n) => (
            // Never disabled while a score is sent: the pip pressed keeps the focus, and a second press is simply not taken (see give).
            <button key={n} type="button" className={"rate-pip" + (shown === n ? " on" : shown !== null && n < shown ? " under" : "")}
              aria-pressed={given === n} aria-label={`${n} out of ${RATING_MAX}`} tabIndex={n === (given ?? RATING_MIN) ? 0 : -1} onClick={() => void give(n)}>
              {n}
            </button>
          ))}
        </div>
      )}
      {err && <p className="err" role="alert">{err}</p>}
      <span className="tiny"><Icon name="lock" size={12} stroke={2.4} /> Anonymous · {can && mine === null && !rating.count ? "tap a score" : ratingWords(rating)}</span>
    </section>
  );
}

/**
 * The same on a finished dinner's card in the Week tab, once it's unfolded, so a score is one tap from there too.
 * Nothing for a dinner nobody has scored that this household can't score either: there is nothing to give or to show.
 */
export function RatingNote({ group, meal, userId, act }: { group: GroupState; meal: Dinner; userId: string; act: Act }) {
  if (!happened(group, meal)) return null;
  if (!ratingOf(group, meal.id).count && !canRate(group, meal.id, userId, todayIn(group))) return null;
  return <RatingSection group={group} meal={meal} userId={userId} act={act} />;
}

/** On a finished dinner's folded card: its average once it has one, and a tag where this household still has a score to give. */
export function RatingTags({ group, meal, userId }: { group: GroupState; meal: Dinner; userId: string }) {
  if (!happened(group, meal)) return null;
  return (
    <>
      <RatingPill rating={ratingOf(group, meal.id)} />
      {toRate(group, meal, userId) && <span className="rated ask"><Icon name="star" size={13} stroke={2.2} />Rate</span>}
    </>
  );
}

export default RatingSection;
