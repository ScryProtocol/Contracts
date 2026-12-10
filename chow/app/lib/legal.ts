// chow's terms of service and privacy policy: who stands behind them, where they live, and the numbers they quote.
// The words are on the two pages themselves (app/terms, app/privacy), static like app/california-home-kitchens:
// nothing there is read from the database or the request. Everything either page says of what chow keeps, and for
// how long, is what the code does, and the numbers are here so tests/legal.test.mjs can hold each to the constant
// that really decides it.
//
// Plain module with nothing imported: the pages, the screens that link to them and node:test all use it as it is.

/** The company that runs chow and is the other party to the terms, as app/lib/home-kitchen.ts names it. */
export const LEGAL_COMPANY = "Betterrr, Inc.";
/** Where questions, requests about someone's information and legal notices go. */
export const LEGAL_EMAIL = "hi@betterrr.me";
/** When the terms and the privacy policy last changed, as both pages show it. Move it with any change to their words. */
export const LEGAL_UPDATED = "10 December 2026";
/** The state whose law governs the terms, and whose courts hear a dispute about them. */
export const LEGAL_STATE = "California";
/** How old someone has to be to have an account. */
export const LEGAL_AGE = 18;
/** What a price change or a change to the terms that matters is announced ahead by, in days. */
export const LEGAL_NOTICE_DAYS = 30;
/** The most Betterrr owes anyone who has paid it less than this in the year before, in US dollars (see the terms' limits). */
export const LEGAL_FLOOR_USD = 100;

/** The two pages, as paths under the app. */
export const TERMS_PATH = "/terms";
export const PRIVACY_PATH = "/privacy";

/**
 * How long chow keeps things, as the privacy policy says it. Each is decided somewhere else, named beside it:
 * changing one there without changing it here fails tests/legal.test.mjs.
 */
export const KEPT = {
  /** How long a sign-in lasts on a device: SESSION_SECONDS in ./auth-crypto.ts. */
  sessionDays: 30,
  /** How long the sign-in limits remember an address or an email, scrambled: WINDOW_MS in app/api/auth. */
  signInMinutes: 15,
  /** How many messages a group's chat keeps: CHAT_KEEP in ./group-messages.ts. */
  chatMessages: 2000,
  /** How long a report stays once it has been dealt with: REPORTS_KEPT_DAYS in ./moderation.ts. */
  reportDays: 90,
  /** How many nightly backups are kept: --keep in deploy/chow-backup.service. */
  backupNights: 14,
  /** How many recent AI-planned recipe names are remembered: RECENT_PLANS_LIMIT in ./recipe.ts. */
  aiPlanNames: 10,
} as const;
