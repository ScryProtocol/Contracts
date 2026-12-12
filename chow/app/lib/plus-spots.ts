import { sameTerms } from "./calculations.ts";
import { currentGroup } from "./domain.ts";
import { isCaHomeKitchen } from "./home-kitchen.ts";
import type { GroupState, OngoingSpot } from "./types";

/**
 * What chow host unlocks, where a deployment offers it (see ./plus.ts): running paid spots in a group. It is the group's
 * owner who needs it, once for every group they own, and never the households in it: members and diners take, start,
 * resume and add paid spots without a subscription of their own. Two kinds of change wait on the owner's chow host:
 *  - pricing the spots: a price set where there was none, or another one (see pricesSpots), and a new group made with
 *    one (see runsPaid);
 *  - a spot that costs being taken, by anyone (see spotTaker).
 * A free spot needs nothing, nor does cooking, owing a night, pausing or leaving, and money between members is
 * untouched: chow still moves none of it.
 *
 * Which changes take a spot is read off the group before and after, never from the action's name (as ./notices.ts
 * reads what a change means to people), so every way of taking one is covered, the ones still to come included. The
 * route asks before it saves a change (see app/api/chow), and the screens say the same first (see components/plus).
 * The rules themselves (./domain.ts) know nothing of it, so previews and practice groups run as they always did.
 *
 * Never in a paid group cooking in California (see plusFree): chow says beside every one of those that cooks and
 * diners pay chow nothing (see ./home-kitchen.ts), so no spot there waits on chow host, and none pauses for want of it.
 *
 * Pure: no database, so it runs in the browser and under node:test.
 */

/** Said to a group's owner who isn't on chow host, by the server and the screens alike. */
export const PLUS_SPOT = "Paid spots need chow host.";
/** Said to everyone else in or around that group: it is the owner's to get, never theirs. */
export const OWNER_SPOT = "Paid spots are off here until the group’s owner is on chow host.";

/**
 * Whether spots in `g` never need chow host, though they cost: a home kitchen in California (see isCaHomeKitchen),
 * where what chow charges is posted as nothing. A whole group or a listing, as the server and the screens each ask.
 */
export const plusFree = (g: Parameters<typeof isCaHomeKitchen>[0]): boolean => isCaHomeKitchen(g);
/** Whether `g` runs paid spots that take its owner's chow host: its spots cost, and it isn't exempt (see plusFree). A whole group or a listing. */
export const runsPaid = (g: Parameters<typeof isCaHomeKitchen>[0]): boolean => g.weeklyPrice > 0 && !plusFree(g);
/**
 * Whether the change taking `stored` to `after` prices the group's spots, which waits on its owner's chow host: they cost
 * once it is made, at a price or in a currency other than before. So does making a free group a paid one, and
 * re-pricing one; never making spots free, nor any other setting of a group already priced, whose hosts change it as
 * they always did.
 */
export const pricesSpots = (stored: Pick<GroupState, "weeklyPrice" | "currency">, after: GroupState): boolean =>
  runsPaid(after) && (stored.weeklyPrice !== after.weeklyPrice || stored.currency !== after.currency);

/** Who takes a paid spot by a change. `ongoing`: it started their ongoing spot, which is then marked (see markPlus). */
export type SpotTaker = { who: string; ongoing: boolean };

const going = (s: OngoingSpot | undefined): s is OngoingSpot => !!s && !s.paused;
const spotsIn = (g: GroupState, week: string, userId: string) => g.paidSpots[week]?.[userId] || 0;
const placedIn = (g: GroupState, week: string, userId: string) => !!g.members.find(m => m.userId === userId)?.spot?.weeks?.includes(week);

/**
 * Who takes a spot that costs by the change taking `stored` (the group as saved) to `after`, `actor` having made it,
 * or null when it takes none. The group's owner must be on chow host for it to be saved (see app/api/chow); the household
 * named needs nothing itself:
 *  - `actor` asked to join with a paid spot: asked up front, so an approval never dead-ends on the owner's billing;
 *  - a household was let in with one: the applicant, whoever let them in;
 *  - `actor`'s own ongoing spot started: taken, resumed, carried on at a new price, or switched to from cooking (only
 *    startSpot and approval ever make one, each with a new `at`);
 *  - `actor` added paid spots to a week by hand: from the week's own cover, or to keep plates as they give up a night.
 * Never pausing, switching to cooking, lowering spots, owing a night, leaving, or anything a host sets (for a price,
 * see pricesSpots); and never what rolling forward does: the weeks an ongoing spot puts spots in are compared with the
 * group as it stands today (see currentGroup), so they don't count on a copy saved a day ago, or a month, nor when it
 * takes a week over in this very change. That copy is made only once a look at `stored` shows the actor's spots rose
 * at all (rolling never lowers them), so every other change costs nothing. And nobody in a group that needs no chow host
 * (see plusFree), as it stands once the change is made.
 */
export function spotTaker(stored: GroupState, after: GroupState, actor: string): SpotTaker | null {
  if (plusFree(after)) return null;
  const asked = after.requests.some(r => r.userId === actor && r.status === "pending" && r.joiningRole === "paid" && (r.spot?.cents ?? 0) > 0
    && !stored.requests.some(x => x.userId === actor && x.at === r.at && x.status === "pending" && x.joiningRole === "paid"));
  if (asked) return { who: actor, ongoing: false };
  const joined = after.members.find(m => going(m.spot) && m.spot.cents > 0 && !stored.members.some(x => x.userId === m.userId));
  if (joined) return { who: joined.userId, ongoing: true };
  const mine = after.members.find(m => m.userId === actor)?.spot, was = stored.members.find(m => m.userId === actor)?.spot;
  if (going(mine) && mine.cents > 0 && (!going(was) || was.at !== mine.at || !sameTerms(was, mine))) return { who: actor, ongoing: true };
  if (after.weeklyPrice > 0 && Object.keys(after.paidSpots).some(w => spotsIn(after, w, actor) > spotsIn(stored, w, actor))) {
    const now = currentGroup(stored);
    const byHand = (w: string) => spotsIn(after, w, actor) > spotsIn(now, w, actor) && !(placedIn(after, w, actor) && !placedIn(now, w, actor));
    if (Object.keys(after.paidSpots).some(byHand)) return { who: actor, ongoing: false };
  }
  return null;
}

/**
 * Marks `userId`'s ongoing spot in `g` as started while it needed the owner's chow host (see OngoingSpot.plusplus), in
 * place. Only for a change that started it: spots added to a week by hand never mark an older ongoing spot. Starting
 * one again makes a fresh spot (see startSpot in ./domain.ts), so one resumed where nothing is needed has no mark.
 */
export function markPlus(g: GroupState, userId: string): void {
  const s = g.members.find(m => m.userId === userId)?.spot;
  if (s) s.plusplus = true;
}

/**
 * The households whose ongoing spot is going and marked: the ones it pauses for when the chow host of the group's owner
 * ends (see keepUp in ./group-store.ts). Nobody where spots need no chow host (see plusFree): a mark made before that was
 * so pauses nothing. Nor does the mark of the chow Plus there was before (OngoingSpot.plus), which was a household's
 * own: what was agreed then carries on.
 */
export const plusHolders = (g: GroupState): string[] => (plusFree(g) ? [] : g.members.filter(m => going(m.spot) && m.spot.plusplus).map(m => m.userId));
