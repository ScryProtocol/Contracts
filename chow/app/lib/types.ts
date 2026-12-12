export type Eligibility = "singles" | "couples" | "mixed";
export type ContributionRule = "household" | "individual";
export type Color = "yolk" | "salmon" | "matcha" | "sakura" | "ube" | "soda";
/** What the group cooks. Older groups have no value, which means "not set", never a default style. */
export type FoodStyle = "meat" | "vegetarian" | "vegan" | "pescatarian";
/** A household's character. Profiles saved before characters existed have none, which shows as Simmer. */
export type MascotId = "simmer" | "pip-and-poppy" | "brew" | "radi" | "crumb";
export type Diner = { id: string; name: string; diet: string };
/** `payNote`: how to pay this household, in their words ("monzo.me/dee", "cash is fine"): shown only to people in their groups, beside what they owe them. */
export type Profile = { name: string; color: Color; diners: Diner[]; mascot?: MascotId; payNote?: string };
export type Venue = { id: string; name: string; address: string; area: string; lat: number; lng: number; by: string };
export type PublicLocation = { lat: number; lng: number; area: string };
/**
 * What the hosts of a paid group cooking in California post of its home kitchen (a "microenterprise home kitchen
 * operation", see lib/home-kitchen.ts), every part optional: `permit`, the permit's number, and `agency`, the local
 * health agency that issued it; `business`, the name it trades under; `address`, an address they chose to show
 * everyone, unlike a cook location's, which only members see. `consentAt`: when a host agreed that chow may give the
 * kitchen's name and permit number to health agencies when the law asks it to (Health & Safety Code §114367.6(a)(9));
 * a permit is only ever posted with it, and it never leaves the group (see PostedKitchen).
 */
export type HomeKitchen = { permit?: string; agency?: string; business?: string; address?: string; consentAt?: number };
/** A home kitchen as anyone is shown it: what was posted, and never when its hosts consented. */
export type PostedKitchen = Omit<HomeKitchen, "consentAt">;
/** The dinner settings a regular night is claimed with each week, at its cook's cook location. `night`: 0 = Monday. */
export type CookPlan = { night: number; time: string; pickupTime: string; allowTable: boolean; allowPickup: boolean; seats: number };
/** How a household eats on a dinner night it joins automatically; "skip": it isn't booked in that night. */
export type JoinMode = "table" | "pickup" | "skip";
/**
 * Which of a household's diners are booked into everyone else's dinners automatically, and how they eat: `mode`, unless
 * `byDay` says otherwise for that night of the week (0 = Monday, as in `GroupState.nights`; see joinMode). `byDay` only
 * ever holds the group's dinner nights that differ from `mode`, never the night its household cooks, and is left out
 * when none does: so a usual week saved before nights could differ has none, and reads as it always did.
 */
export type JoinPlan = { dinerIds: string[]; mode: "table" | "pickup"; byDay?: Partial<Record<number, JoinMode>> };
/**
 * A household's usual week, saved by them and seen only by the group's members. Households without one plan
 * every week by hand, as before. `skipWeeks`: Mondays of weeks they won't cook. `skipDates`: dinner nights
 * they won't be booked into. Both only ever hold coming dates (see PLAN_WEEKS), so they never pile up.
 */
export type WeeklyPlan = { cook?: CookPlan; join?: JoinPlan; skipWeeks?: string[]; skipDates?: string[] };
/**
 * How a household takes part, chosen as it asks to join and changed later only by itself: "cook" takes cooking nights,
 * and picks them itself; "paid" takes an ongoing paid spot instead (a free spot in a free group, see OngoingSpot).
 * Nothing to do with `role`, which is who can host. A cook is in for every dinner: it books, asks for dinner and joins
 * automatically whether or not it cooks that week, and never pays or owes to (see needsCover), so it never adds shared
 * spots (see canAddSpots). A night it took but can't cook it gives up, or has someone cook in its place for pay or for a
 * night owed (see NightPay). Households that joined, and requests made, before joining roles existed have none:
 * unspecified, never guessed from what they cook or pay, never given a spot until they choose one themselves, and
 * covering what they book as they always did.
 */
export type JoiningRole = "cook" | "paid";
/**
 * The terms of an ongoing paid spot, exactly as its household was shown them: a spot for each of `diners` (the whole
 * household), at `cents` per person per week in `currency`, the group's price then. Each week that's the group's usual
 * shared paid spots, split night by night among whoever cooks that week (see ledger).
 */
export type SpotTerms = { diners: number; cents: number; currency: GroupState["currency"] };
/**
 * A household's ongoing paid spot: every week from `from` (a Monday), as usual weeks reach it, its household gets the
 * paid spots of `terms` in any week nothing else covers them, until they pause it or leave. It only ever adds a week's
 * spots the household could have taken by hand, never on top of cooking, owed nights, spots already saved, a payment to
 * one cook or a direct payment, and never at a price other than agreed (see spotWeek). Chow records what's owed; nothing
 * is ever marked sent or paid for anyone. `at`: when it was agreed or last resumed. `paused`: it adds no more weeks.
 * `weeks`: coming weeks it put spots in, so it never adds them twice and pausing takes back only those. `skipWeeks`:
 * coming weeks the household set by hand since, left as they set them. Both only ever hold coming weeks.
 * `plusplus`: started while paid spots here needed the group owner's chow host, so it pauses when that ends (see
 * lib/plus-spots.ts). Shown to its own household only (see privateGroup). `plus`: the mark of the single chow Plus
 * there was before, which a household held for itself: it means nothing now, pauses nothing and is shown to nobody.
 */
export type OngoingSpot = SpotTerms & { from: string; at: number; paused?: true; weeks?: string[]; skipWeeks?: string[]; plusplus?: true; plus?: true };
/**
 * `hidden`: rows of the Week tab's To do list this household put away with their ✕ (see "todo.hide"), by key (see
 * todoKey in lib/todo.ts): hidden in this group on every device, until brought back. Only rows that are listed are ever
 * kept, and ones that have gone are dropped as others are put away, so it never piles up.
 */
export type Member = { userId: string; name: string; color: Color; diners: Diner[]; role: "owner" | "host" | "member"; joinedAt: number; cookVenueId?: string | null; mascot?: MascotId; payNote?: string; plan?: WeeklyPlan; joiningRole?: JoiningRole; spot?: OngoingSpot; hidden?: string[] };
/**
 * `spot`: for a paid spot, the terms the household was shown as it asked, which approval holds to. `answeredAt`: when
 * it stopped waiting (approved, declined or withdrawn); requests answered before it was kept have none, and count from
 * `at`. Answered ones go 30 days on (see dropAnswered in lib/domain.ts).
 */
export type JoinRequest = { userId: string; name: string; diners: Diner[]; message: string; status: "pending" | "declined" | "withdrawn" | "accepted"; at: number; answeredAt?: number; joiningRole?: JoiningRole; spot?: SpotTerms };
/** `auto`: booked (or skipped) by the household's usual week. Any answer they give themselves replaces it and sticks. */
export type RSVP = { dinerIds: string[]; mode: "table" | "pickup" | "skip"; auto?: true };
/**
 * `planned`: claimed by its cook's regular night. An empty menu means the cook hasn't said what it is yet.
 * `replacing`: its cook gave it up and a replacement cook is needed. Nobody cooks it meanwhile (`cookId` and `venueId`
 * are ""), and it keeps its date, times, ways of eating, seats and everyone's bookings until a member takes it over
 * (see "meal.accept"). `from`: who gave it up; `at`: when. Never anyone's cooking, and never a cook to pay or owe.
 */
/** Estimated nutrition for one serving. Estimates from the planner, never a verified database lookup. */
export type RecipeNutrition = { kcal: number; proteinG: number; carbsG: number; fatG: number; fiberG: number; sodiumMg: number };
/**
 * A recipe planned with Claude for a dinner, or written by hand in the recipe book, scaled to its `servings`, and perhaps
 * changed by hand since (see readRecipeDraft). `ingredients` read as "quantity item". Its name and ingredients text are
 * the dinner's menu and ingredients as applied (see recipeMatches), so it's dropped once either changes without it.
 * `nutrition` is Claude's estimate, so a recipe written by hand has none.
 */
export type DinnerRecipe = {
  name: string; servings: number; prepMinutes: number; cookMinutes: number;
  ingredients: { quantity: string; item: string }[]; steps: string[]; allergens: string[]; nutrition?: RecipeNutrition;
};
/**
 * A recipe's place in its owner's recipe book (see lib/recipe-book.ts): `starred`, a favourite; `chapter`, the chapter
 * it's filed under ("" for none); `note`, the cook's own note on it. Kept beside the recipe, never in it: a dinner
 * that uses the recipe carries none of this.
 */
export type RecipeMark = { starred: boolean; chapter: string; note: string };
/**
 * A recipe in the signed-in account's own recipe book. Never tied to a dinner: changing or removing it leaves dinners
 * alone. The summary is what the book's contents list: `items`, its ingredients' names, so a search finds it by what's in it.
 */
export type SavedRecipeSummary = { id: string; name: string; servings: number; prepMinutes: number; cookMinutes: number; savedAt: number; starred: boolean; chapter: string; items: string[]; allergens: string[] };
export type SavedRecipe = RecipeMark & { id: string; savedAt: number; recipe: DinnerRecipe };
/**
 * `recipe`: optional, so dinners saved before recipes existed stay as they are. Only its cook's recipe, never kept on a
 * takeover or once its menu or ingredients change (see domain.ts).
 */
export type Dinner = { id: string; date: string; menu: string; ingredients: string; allergens: string; note: string; cookId: string; venueId: string; time: string; pickupTime: string; allowTable: boolean; allowPickup: boolean; seats: number; swapRequested: boolean; rsvps: Record<string, RSVP>; planned?: true; replacing?: { from: string; at: number }; recipe?: DinnerRecipe };
export type Message = { id: string; userId: string; name: string; text: string; at: number };
/**
 * What a member is shown of the scores a finished dinner got (see app/lib/ratings.ts), and all that ever leaves the
 * server about them: `count`, how many households scored it; `average`, out of 10 to one decimal place, once two have,
 * and null until then, so one household's score is never there to read; `mine`, the asker's own, or null. Never who
 * gave what, or which households have.
 */
export type MealRating = { count: number; average: number | null; mine: number | null };
/**
 * A line of what's owed. `mealId`: a direct payment for that one dinner, saved before paying the cook covered the week.
 * `kind: "week"`: one cook paid for a household's whole week, saved before paying covered your own night instead (see
 * WeekPay). `kind: "night"`: someone paid to cook `night`, the dinner of one of `from`'s own cooking nights, in their
 * place (see NightPay). None of these: a share of weekly paid spots.
 */
export type Payment = { key: string; week: string; from: string; to: string; cents: number; sent: boolean; received: boolean; mealId?: string; kind?: "week" | "night"; night?: string; archived?: true;
  /** Marked paid by a host as its payer or payee was removed from the group, rather than settled (see "member.remove"); or by OPERATOR (lib/domain.ts), whoever runs chow. */
  writtenOff?: { by: string; at: number } };
/**
 * A payment of a kind no longer made, put away once its week was over: `kind: "week"`, one cook paid for a household's
 * whole week (see WeekPay); `kind: "dinner"`, one dinner's cook paid directly (see DinnerPay), for the dinner `mealId`
 * on `date`. One frozen line of what was owed then, `cents` from `from` to `to`, under the same `key` Money marked it
 * by, so marks already made still hold and it can still be settled; nothing works it out again. `at`: when it was agreed.
 */
export type ArchivedPay = { key: string; week: string; from: string; to: string; cents: number; kind: "week" | "dinner"; mealId?: string; date?: string; at: number };
/**
 * How paying a cook is priced. "household": the group's price once, for the whole household, one or both of them.
 * "diner": that price for each diner paid for.
 */
export type PayBasis = "household" | "diner";
/**
 * Paying one dinner's cook directly, for `diners` of `userId`'s plate there: that dinner only, never the rest of its
 * week. Saved before paying the cook covered the whole week (see WeekPay): none are made any more, and each keeps the
 * one dinner and amount it was agreed for. It shrinks or goes with the plate, and never pays for diners that cooking,
 * paid spots, owed nights, a weekly payment or an earlier free return dinner cover. A weekly payment agreed once that
 * dinner had happened leaves it as it was (see paidPlates). `basis`: chosen under the group's
 * rule when it was paid. Payments saved before households paid once have none, and stay per diner (see payBasis).
 * `price`: the group's price it was agreed at, kept when that price changed since. Without it, the price now (see payPrice).
 * Some were made to cover their whole week before paying covered your own night instead (see WeekPay.fromDinner); none
 * are any more.
 */
export type DinnerPay = { mealId: string; userId: string; diners: number; at: number; basis?: PayBasis; price?: number };
/**
 * Some of a household's paid spots in one week, on terms the group has since changed: `spots` of them, at `cents` per
 * person for the week, shared night by night over the dinner nights `nights` as they were then, so they pay a share of
 * dinners on those nights only. Its household's other spots that week are on the group's terms now (see spotParts).
 */
export type SpotPart = { spots: number; cents: number; nights: number[] };
/**
 * Paying one cook, `toUserId`, for `userId`'s whole `week` (its Monday): every dinner they book that week, whoever cooks
 * it, and never another week. Saved before paying covered your own cooking night instead (see NightPay): none are made,
 * moved to another cook or raised any more, and each stays as agreed. The cook they chose gets all of it, `cents`, agreed
 * on `basis` for `diners` of their household as the group's rule had it then, and that stays as agreed whatever happens
 * to the dinner it was chosen from. Only its payer stops one, while it's unmarked and the week hasn't started (see
 * week.cover). `at`: when it was agreed or last raised.
 * Dinners that had already happened by then keep their own direct payments (see DinnerPay).
 * `fromDinner`: its payer's direct payment for one dinner it was made from, when they asked for that to cover the whole
 * week instead: the same transfer, cook, amount, basis and marks. That dinner's id and date, and when the direct payment
 * was first agreed; `at` is then when it was made to cover the week. Payments without it were agreed for the week from
 * the start.
 */
export type WeekPay = { id: string; week: string; userId: string; toUserId: string; basis: PayBasis; diners: number; cents: number; at: number; fromDinner?: { mealId: string; date: string; at: number } };
/**
 * Someone cooking one of your own coming cooking nights in your place, for pay or for a night owed: `byUserId`, its cook,
 * offers `cents`, the group's price when offered, or, `owe`, a night they'll owe instead (`cents` 0), for dinner `mealId`
 * on `date`, to `toUserId`, the member they chose to ask, or, `null`, to anyone in the group. Nothing changes until
 * someone accepts. Then they take over cooking that dinner, at a place they choose, bound to that night: it stays
 * `byUserId`'s cooking for its week, never theirs, and `byUserId` owes them `cents` (see ledger), or the night (see
 * OwedTurn.night). `toUserId` is then whoever took it. Only an ask can be declined, which says so until its dinner has
 * passed; a cancelled one just goes. An ask is seen only by its two people until it's accepted; an offer to anyone, by
 * everyone. Offers saved before owing a night was a way have no `owe`, and are paid.
 */
export type NightPay = { id: string; mealId: string; date: string; byUserId: string; toUserId: string | null; cents: number; owe?: true; status: "pending" | "accepted" | "declined"; at: number; answeredAt?: number };
/**
 * A cooking night owed instead of cooking or paying in `week` (its Monday).
 * Household rule: one turn covers the whole household. Individual rule: one turn per covered diner.
 * `chosen`: owed to `toUserId`, the cook its debtor chose from that week's cooks as they owed it (see weekCooks). It
 * stays theirs whatever anyone books, cooks or gives up; `fromMealId` is then just the debtor's first dinner that week,
 * and the cook can ask for the night once that has happened (see turnFixed).
 * Without `chosen` (saved before debtors chose, or by older screens): owed to the cook of the first dinner the member
 * booked that week (`toUserId`, from `fromMealId`), fixed once that dinner has happened. No `toUserId` at all: saved
 * before nights had a cook, so owed to the group. `null`: no dinner booked that week (yet).
 * Made up by covering one of the named cook's cooking nights when they ask (see CallIn), once that dinner has happened
 * (`mealId`), marked by either of them (`confirmedBy` when it's the cook). `returnMealId`: a later dinner of the debtor's
 * the cook booked free, saved before covering a cooking night was the only way to repay one. It stays bound, and makes
 * the night up once it has happened, but none are made any more. Owed to the group, to nobody, or to a cook who has
 * left, there's nobody to cover for, so an extra later night of the debtor's own cooking makes it up, as it always did.
 * `date`: the day its debtor picked when owing it, and goes with their plate there until they stop eating there (see
 * DinnerRequest). Unless they chose a cook, it's owed to whoever cooks that day's dinner for them instead of their first
 * booking that week.
 * `night`: owed for dinner `night`, one of its debtor's own cooking nights that `toUserId` cooked in their place (see
 * NightPay.owe), which is also `fromMealId`. It's never cover for its week, as that dinner still counts as the debtor's
 * cooking there, so nothing about the week changes it. Its cook can ask for it once that dinner has happened.
 */
export type OwedTurn = {
  id: string; userId: string; week: string; status: "pending" | "fulfilled"; createdAt: number;
  mealId?: string; mealDate?: string; fulfilledAt?: number;
  toUserId?: string | null; fromMealId?: string; returnMealId?: string; confirmedBy?: string;
  date?: string; chosen?: true; night?: string;
  /** Marked made up by a host as its debtor was removed from the group, never cooked (see "member.remove"). */
  writtenOff?: { by: string; at: number };
};
/**
 * A member asking for dinner on a dinner night nobody has claimed yet, with the plate they want. Whoever claims
 * the night books them in exactly as asked. Their cover is checked when they ask, usually a night owed to that cook,
 * or to another cook of that week they chose.
 */
export type DinnerRequest = { id: string; date: string; userId: string; mode: "table" | "pickup"; dinerIds: string[]; at: number };
/**
 * Asking for an owed night back: `byUserId`, the cook night `turnId` is owed to, asks its debtor `toUserId` to cover
 * `mealId`, one of their own coming cooking nights on `date`. Nothing changes until the debtor accepts. Then they take
 * over cooking that dinner, at a place they choose, bound to that night: still `byUserId`'s cooking for its week, never
 * the debtor's own, and the night is made up once it has happened and either of them marks it. A declined one says so
 * until its dinner has passed; a cancelled one just goes. Only its two people see it before it's accepted.
 */
export type CallIn = { id: string; turnId: string; mealId: string; date: string; byUserId: string; toUserId: string; status: "pending" | "accepted" | "declined"; at: number; answeredAt?: number };
export type GroupState = {
  id: string; ownerId: string; name: string; description: string; area: string; color: Color;
  eligibility: Eligibility; contributionRule: ContributionRule; listed: boolean; accepting: boolean;
  maxDiners: number; weeklyPrice: number; currency: "GBP" | "USD" | "EUR"; nights: number[];
  inviteCode: string; venues: Venue[]; members: Member[]; requests: JoinRequest[];
  dinners: Dinner[]; chat: Message[]; paidSpots: Record<string, Record<string, number>>;
  payments: Payment[]; createdAt: number;
  foodStyle?: FoodStyle; owedTurns?: OwedTurn[]; dinnerRequests?: DinnerRequest[]; dinnerPays?: DinnerPay[]; callIns?: CallIn[]; weekPays?: WeekPay[]; nightPays?: NightPay[];
  /** Payments of kinds no longer made, each put away once its week was over (see ArchivedPay). Groups that never had one have none. */
  archivedPays?: ArchivedPay[];
  /** The joining roles taken now, for asking to join or switching to. Groups saved before roles existed have none (see joiningRoles). */
  joiningRoles?: JoiningRole[];
  /**
   * Paid spots taken before the price or dinner nights changed, by week and household, oldest first: they stay on the
   * terms they were taken at (see keepTerms). Groups whose terms never changed have none.
   */
  keptSpots?: Record<string, Record<string, SpotPart[]>>;
  /** Increased when priced terms change. New shared spots must quote the revision their member reviewed. */
  termsRevision?: number;
  /**
   * Closed by its owner (see "group.close"): off the map and out of everyone's group list, and no change is saved to it
   * again. Its record stays as history. Groups still going have none.
   */
  closed?: { at: number; by: string };
  /**
   * Taken off the map by whoever runs chow (see unlistGroup in lib/moderation.ts): `listed` is false and stays so, as
   * no host can list it again until that is lifted. Everything else about the group carries on, by invite link.
   * Groups nobody has taken off have none.
   */
  mapHold?: { at: number };
  /**
   * The IANA time zone the group's days turn on ("America/New_York"): what "today", "past" and "tonight" mean for it,
   * on the server and the screens, and the clock the calendar feed writes from. Groups saved before zones existed have
   * none, and are London's (see zoneOf in lib/zones.ts).
   */
  timeZone?: string;
  /**
   * Its California home kitchen permit, as a host posted it in settings (see HomeKitchen). Kept whatever the group's
   * price and places become, and shown only while it's a paid group with a cook location in California (see
   * isCaHomeKitchen in lib/home-kitchen.ts). Groups that never posted one have none.
   */
  homeKitchen?: HomeKitchen;
  /**
   * The day (YYYY-MM-DD, where the group is) its usual weeks and ongoing spots were last rolled forward to, while anyone
   * has either: rolling forward again first rolls each day missed since, so a dinner shown on any of them is still there
   * on its night and after (see bringUp in lib/domain.ts). Groups saved before it was kept have none.
   */
  rolledOn?: string;
  /**
   * Set on reads only, never stored (see app/api/chow): how many messages the group has, `chat` holding the last 50
   * of them, and how far the signed-in account has read (the `at` of the newest message it has seen, see
   * app/api/messages). Practice groups keep their chat in the document and have neither.
   */
  chatTotal?: number; chatSeen?: number;
  /**
   * Set on reads only, never stored (see app/api/chow): what the signed-in account is shown of the scores this group's
   * finished dinners got, by dinner id, for the dinners anyone has scored. The scores themselves are rows of their own
   * (meal_ratings, see db/schema.ts), never part of this document. A practice group, which only its own household is
   * in, keeps that household's scores here, on the device.
   */
  ratings?: Record<string, MealRating>;
  /**
   * Set on reads only, never stored (see app/api/chow): paid spots can't be taken here for now, as they need the
   * group owner's chow host and its owner isn't on it (see lib/plus-spots.ts). Never on a group whose spots are free, on
   * a home kitchen in California, or where the deployment offers no chow host.
   */
  paidSpotsOff?: true;
};
export type GroupListing = Pick<GroupState, "id" | "name" | "description" | "area" | "color" | "eligibility" | "contributionRule" | "listed" | "accepting" | "maxDiners" | "weeklyPrice" | "currency" | "nights" | "foodStyle" | "joiningRoles" | "timeZone"> & {
  memberCount: number; householdCount: number; locations: PublicLocation[];
  relationship: "none" | "member" | "pending" | "declined" | "withdrawn";
  /**
   * There only on a paid group with a cook location in California, which the server works out from its places as they
   * are, never the rounded ones here (see publicGroup): what its hosts posted of their permit, `{}` when nothing yet.
   */
  homeKitchen?: PostedKitchen;
  /** The joining role on your own pending request, when it has one, and its paid spot's terms. Never anyone else's. */
  requestRole?: JoiningRole;
  requestSpot?: SpotTerms;
  /** Paid spots can't be taken here for now: its owner isn't on chow host (see GroupState.paidSpotsOff). Set as it is read, never kept in a saved listing. */
  paidSpotsOff?: true;
};
/** What an account wants email about (see app/lib/notify.ts): everything in its groups, requests and bookings only, or nothing. */
export type NotifyLevel = "all" | "some" | "none";
export type Bootstrap = {
  /** `signIn`: who keeps its password, Firebase or chow itself (the household sheet changes it accordingly). */
  user: { id: string; name: string; email: string; notify?: NotifyLevel; signIn: "firebase" | "password" } | null;
  /**
   * How people sign in here. `firebase`: the project's web config for Firebase's SDK (public by design), when the
   * deployment signs in with Firebase, with the emulator's address under test (see app/lib/firebase-auth.ts); absent,
   * accounts are chow's own. `move`: whether "Move an existing ChatGPT account" can work (only on that platform).
   */
  auth: { firebase?: { apiKey: string; authDomain: string; projectId: string; appId?: string; emulator?: string }; move?: boolean };
  profile: Profile | null;
  listings: GroupListing[];
  groups: GroupState[];
  inviteGroup: GroupListing | null;
  /**
   * The signed-in account's own calendar feed, as a path under the app with its key: every dinner they cook or are
   * booked into, in every group, for calendar apps to subscribe to once (see app/lib/calendar.ts). Only ever theirs.
   */
  calendar?: string;
  /**
   * Notifications on this device (Web Push), when this deployment sends them and someone is signed in: `key` is its
   * VAPID public key (base64url), which the browser subscribes with; `here`, whether chow holds a subscription for
   * this very sign-in, so a device that wants them and was signed in afresh subscribes again (see app/lib/push-client.ts).
   */
  push?: { key: string; here: boolean };
  /** The signed-in account's chow+ or chow host, where this deployment offers them (see PlusView); absent where it doesn't. */
  plus?: PlusView;
};
/**
 * chow's two subscriptions (see app/lib/plus.ts), an account on one at most: "plus" is chow+, a person's own, for
 * planning recipes with AI; "plusplus" is chow host, a group owner's, for running paid spots in the groups they own, with
 * everything chow+ gives (see covers in app/lib/plus-tiers.ts).
 */
export type PlusTier = "plus" | "plusplus";
/**
 * Where its own account stands with them, as it is shown (see app/lib/plus.ts): paid for and managed on Stripe's
 * pages. `tier`: which one it is on, there whenever `active`. `ends`: when what is paid for runs out (ms); `ending`:
 * set to stop then rather than renew; `due`: the last payment didn't go through and Stripe is still trying it.
 * `planning`: recipes can be planned with AI on this deployment, so chow+ has something to unlock and is on offer.
 * Times are absolute, so an idle poll still answers 304.
 */
export type PlusView = { active: boolean; tier?: PlusTier; ends?: number; ending?: true; due?: true; planning?: true };
/** `meal.rate` is the one that isn't /api/chow's: a dinner's score goes to /api/ratings, which keeps it out of the group (see mutate in ./client). */
export type Action =
  "profile.save" | "group.create" | "group.update" | "group.request" | "group.leave" | "group.invite" | "group.transfer" | "group.close" |
  "request.withdraw" | "request.approve" | "request.decline" | "demo.approve" | "member.role" | "member.remove" | "member.joining" | "member.spot" |
  "venue.add" | "venue.remove" | "venue.default" | "meal.save" | "meal.remove" | "meal.swap" | "meal.take" | "meal.accept" | "meal.remind" | "meal.rate" |
  "rsvp.set" | "week.spots" | "week.cover" | "turn.settle" | "turn.confirm" | "day.request" | "day.withdraw" |
  "plan.save" | "plan.skipWeek" | "plan.skipDay" | "call.ask" | "call.cancel" | "call.accept" | "call.decline" |
  "night.ask" | "night.cancel" | "night.accept" | "night.decline" |
  "chat.send" | "payment.sent" | "payment.received" | "payment.settle" | "payment.widen" | "todo.hide" | "todo.show";
