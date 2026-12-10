import type { GroupState, HomeKitchen, PostedKitchen, Venue } from "./types";

// California's home kitchens. Someone living there may sell meals cooked at home with a permit from their county or
// city, as a "microenterprise home kitchen operation" (Health & Safety Code §113825 and §§114367 to 114367.6), and a
// site that lists one (an "internet food service intermediary", §114367.6) has to say a few things where the listing
// is: the permit's number and who issued it, in a field of their own; what a permit asks; the site's fees; whether it
// carries liability insurance; how to complain about food safety, with a link to the state's health department; and
// that nothing is delivered by a third party. All of it is here: where California is, which groups it applies to, the
// words, the numbers and the links. The screens only place them (components/home-kitchen-facts.tsx on a group's info
// card, app/california-home-kitchens for anyone signed out), and nothing of it shows on a group anywhere else.
//
// Plain module with nothing imported but types: the server, the screens and node:test all use it as it is.

/* ---------- where California is ---------- */

/**
 * California's outline as longitude, latitude pairs. Its land borders (Oregon, Nevada, Arizona along the Colorado
 * River, Mexico) follow the US Census Bureau's 1:5,000,000 state boundary, simplified to within about 400 m; the last
 * seven points run back up the Pacific well offshore, so the coast and its islands are inside without being traced.
 */
const CA_OUTLINE = [
  -124.2116,41.9985, -123.657,41.9951, -123.6246,41.9998, -123.3476,41.9991, -123.146,42.0092, -122.894,42.0026, -122.3782,42.0095, -121.0352,41.9933,
  -119.9992,41.9945, -120.001,38.9996, -118.7143,38.1022, -117.5001,37.2204, -116.542,36.5, -115.8529,35.9697, -114.633,35.0021, -114.6344,34.8729,
  -114.5868,34.8357, -114.5527,34.7669, -114.5166,34.7367, -114.4705,34.7114, -114.4387,34.6215, -114.4242,34.6105, -114.4297,34.5917, -114.4052,34.5696,
  -114.3808,34.5297, -114.3867,34.4579, -114.3737,34.4469, -114.3354,34.45, -114.3261,34.4373, -114.2948,34.4214, -114.2887,34.4066, -114.2643,34.4013,
  -114.2261,34.3659, -114.1995,34.3614, -114.1769,34.3493, -114.1572,34.3179, -114.1383,34.3032, -114.1344,34.2664, -114.1391,34.2595, -114.1618,34.257,
  -114.2252,34.2036, -114.2297,34.1869, -114.2541,34.1738, -114.2873,34.1705, -114.3208,34.1386, -114.353,34.1331, -114.3665,34.1186, -114.4117,34.11,
  -114.4342,34.0874, -114.4383,34.0226, -114.4612,34.0101, -114.4612,33.9947, -114.4999,33.9618, -114.522,33.9556, -114.5355,33.9347, -114.5079,33.9038,
  -114.5189,33.8917, -114.503,33.868, -114.5285,33.8549, -114.52,33.8254, -114.528,33.815, -114.5049,33.7605, -114.5123,33.7342, -114.4942,33.7079,
  -114.4965,33.6969, -114.524,33.6859, -114.5315,33.6751, -114.5252,33.6616, -114.5302,33.6501, -114.5248,33.6114, -114.5406,33.5914, -114.5403,33.5806,
  -114.5246,33.5522, -114.5589,33.5318, -114.5695,33.5092, -114.5916,33.4994, -114.6229,33.4566, -114.6296,33.4281, -114.6433,33.4167, -114.6584,33.413,
  -114.688,33.4179, -114.7017,33.4084, -114.7253,33.405, -114.7073,33.3825, -114.698,33.3524, -114.708,33.3234, -114.7312,33.3024, -114.7217,33.287,
  -114.6805,33.2736, -114.6721,33.2585, -114.6895,33.2464, -114.6736,33.2231, -114.6754,33.1855, -114.6794,33.1595, -114.7037,33.1138, -114.7065,33.0882,
  -114.689,33.084, -114.6651,33.0339, -114.6578,33.0338, -114.646,33.0489, -114.6188,33.0272, -114.5898,33.0262, -114.5752,33.0365, -114.5201,33.03,
  -114.5029,33.0112, -114.4929,32.9718, -114.469,32.9723, -114.4677,32.9563, -114.4809,32.9353, -114.4629,32.9079, -114.469,32.8452, -114.5102,32.8164,
  -114.5308,32.7935, -114.5269,32.7571, -114.5391,32.7569, -114.5392,32.7498, -114.5644,32.7496, -114.5645,32.7423, -114.5817,32.7423, -114.5818,32.7349,
  -114.6127,32.7345, -114.6184,32.7282, -114.6888,32.7377, -114.7019,32.7455, -114.7196,32.7188, -116.0466,32.6234, -117.1249,32.5342,
  -117.3,32.53, -120,32.53, -121,34, -122.3,36, -123.6,37.8, -125,40.4, -125,41.9985,
];

/** Whether the point is in California (see CA_OUTLINE): an even-odd count of the outline's edges due east of it. */
export function inCalifornia(lat: number, lng: number): boolean {
  if (!Number.isFinite(lat) || !Number.isFinite(lng) || lat < 32.5 || lat > 42.02 || lng < -125 || lng > -114.1) return false;
  let inside = false;
  for (let i = 0, j = CA_OUTLINE.length - 2; i < CA_OUTLINE.length; j = i, i += 2) {
    const x = CA_OUTLINE[i]!, y = CA_OUTLINE[i + 1]!, px = CA_OUTLINE[j]!, py = CA_OUTLINE[j + 1]!;
    if ((y > lat) !== (py > lat) && lng < ((px - x) * (lat - y)) / (py - y) + x) inside = !inside;
  }
  return inside;
}

/** A group as either side holds it: whole, with its cook locations, or as a listing, which says so itself (see GroupListing.homeKitchen). */
type Placed = Pick<GroupState, "weeklyPrice"> & { venues?: Pick<Venue, "lat" | "lng">[]; homeKitchen?: unknown };
/**
 * Whether `g` is a home kitchen in California's eyes: its spots cost, and food is cooked there for them, at any one of
 * its cook locations. Read off a whole group's own places, as they are; a listing's are rounded for the map, so the
 * server says it for a listing instead, by giving it a `homeKitchen` at all (see publicGroup in ./domain.ts). A free
 * group sells nothing, so it never is one, wherever it cooks.
 */
export function isCaHomeKitchen(g: Placed): boolean {
  if (!(g.weeklyPrice > 0)) return false;
  return g.venues ? g.venues.some(v => inCalifornia(v.lat, v.lng)) : g.homeKitchen !== undefined;
}

/* ---------- the permit a host posts ---------- */

/** Los Angeles County's agency, by its full name, for the group form's one-tap chip. */
export const LA_COUNTY = { label: "LA County", agency: "Los Angeles County Department of Public Health" } as const;

/** What anyone is shown of a home kitchen: the parts its hosts filled in, and never when they consented. */
export function postedKitchen(k: HomeKitchen | undefined): PostedKitchen {
  const { permit, agency, business, address } = k ?? {};
  return { ...(permit ? { permit } : {}), ...(agency ? { agency } : {}), ...(business ? { business } : {}), ...(address ? { address } : {}) };
}
/** "Permit #PR0012345, issued by Los Angeles County Department of Public Health", or "" with no number posted. */
export function permitLine(k: PostedKitchen | undefined): string {
  const permit = k?.permit?.replace(/^#\s*/, "");
  return permit ? `Permit #${permit}${k?.agency ? `, issued by ${k.agency}` : ""}` : "";
}

export const HK_NEEDS_AGENCY = "Add the agency that issued the permit, so the two are shown together.";
export const HK_NEEDS_CONSENT = "Turn on “Share with health agencies” to post the permit: California has chow ask you first (§114367.6).";
export const HK_NOT_HERE = "A home kitchen permit is for a group with paid spots that cooks in California.";
/**
 * Why what a host filled in can't be posted, or "": a permit's number goes up with the agency that issued it, as an
 * advert for the kitchen must name both (§114367.6(c)), and only once its host has agreed to what chow has to tell
 * health agencies (§114367.6(a)(9)). The group form and the server ask the same.
 */
export function kitchenProblem(k: PostedKitchen, consent: boolean): string {
  if (k.permit && !k.agency) return HK_NEEDS_AGENCY;
  if (k.permit && !consent) return HK_NEEDS_CONSENT;
  return "";
}

/* ---------- the word it can't use ---------- */

/** "cater", "caters", "catered", "caterer(s)" and "catering", whole words in any case; never "caterpillar" or "Caterina". */
const CATER = /\bcater(?:s|ed|ers?|ing)?\b/i;
/** The catering word in `text`, as written, or "": a home kitchen's advertising can't use one (§114367.6(c)). */
export const cateringWord = (text: string | null | undefined): string => CATER.exec(text ?? "")?.[0] ?? "";
/** What the server and the group form say when one is found. */
export const CATERING_PROBLEM = "A home kitchen in California can’t be advertised as “catering” (§114367.6). Use another word.";

/* ---------- what is said beside one ---------- */

/** The statement its advertising must carry, in the law's own words. */
export const HK_STATEMENT = "Made in a Home Kitchen";
/**
 * What a permit allows, as it stands for `year`: meals a day and a week (§113825(a)(7)), and gross sales a year,
 * which the state adjusts for inflation each January (§113825(a)(8); $110,442 from 1 January 2026, by the California
 * Department of Public Health's own notice). A local agency may set the meals lower, never higher.
 */
export const HK_LIMITS = { year: 2026, mealsPerDay: 30, mealsPerWeek: 90, salesPerYear: 110_442 } as const;
const dollars = (n: number) => `$${n.toLocaleString("en-US")}`;
/** "30 meals/day · 90/week · $110,442/year" */
export const HK_LIMITS_LONG = `${HK_LIMITS.mealsPerDay} meals/day · ${HK_LIMITS.mealsPerWeek}/week · ${dollars(HK_LIMITS.salesPerYear)}/year`;
/** chow's fees, its insurance and delivery, in one line: exactly these words wherever they are said. */
export const HK_DISCLOSURE = "Diners pay cooks directly. Betterrr, Inc. (chow) does not carry liability insurance covering food prepared, sold or eaten through chow. No third-party delivery (§114367.5).";
/** What a food safety report's reason is called: the report form's chip (see REPORT_REASONS in ./words.ts) and the lines that point to it. */
export const HK_REPORT_REASON = "Food safety or hygiene";

/** The California Department of Public Health's own pages: the programme, what a permit asks, what a site like chow owes, and where to complain. */
export const CDPH = {
  homeKitchens: "https://www.cdph.ca.gov/Programs/CEH/DFDCS/Pages/FDBPrograms/FoodSafetyProgram/MicroenterpriseHomeKitchenOperations.aspx",
  permits: "https://www.cdph.ca.gov/Programs/CEH/DFDCS/Pages/FDBPrograms/FoodSafetyProgram/GeneralPermitRequirementsMEHKO.aspx",
  platforms: "https://www.cdph.ca.gov/Programs/CEH/DFDCS/Pages/FDBPrograms/FoodSafetyProgram/InternetFoodServiceIntermediariesRequirements.aspx",
  complaint: "https://www.cdph.ca.gov/Programs/CEH/DFDCS/Pages/FDBPrograms/FoodSafetyProgram/ConsumerComplaint.aspx",
} as const;

/** chow's own page saying all of this to anyone, signed in or not (app/california-home-kitchens), as a path under the app. */
export const HK_PATH = "/california-home-kitchens";
/** One line for a link preview, which is advertising too: "Made in a Home Kitchen · Permit #PR0012345, issued by …". */
export const kitchenTagline = (k: PostedKitchen | undefined): string => [HK_STATEMENT, permitLine(k)].filter(Boolean).join(" · ");
