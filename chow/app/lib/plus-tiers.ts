import type { PlusTier } from "./types";

/**
 * chow's two subscriptions, as the server and the screens both speak of them (see ./plus.ts for how they are paid for
 * and kept, and ./types for PlusTier):
 *  - chow+ ("plus"), a person's own: planning recipes with AI (see app/api/recipe);
 *  - chow host ("plusplus"), a group owner's: running paid spots in the groups they own (see ./plus-spots.ts). The
 *    households that take those spots need nothing: members pay chow nothing.
 * An account is on one at most, and chow host gives everything chow+ does (see covers).
 *
 * "plusplus" is what chow host is called wherever it is stored or sent (the account's row, Stripe's metadata, the
 * mark on an ongoing spot): it was named chow++ first, and only the name people read has changed.
 *
 * Pure, with nothing imported but a type: it runs in the browser and under node:test.
 */

export const TIERS = ["plus", "plusplus"] as const satisfies readonly PlusTier[];
/** What each is called, wherever it is named. */
export const TIER_NAME: Record<PlusTier, string> = { plus: "chow+", plusplus: "chow host" };
export const isTier = (value: unknown): value is PlusTier => value === "plus" || value === "plusplus";

/**
 * Whether an account on `held` has what `asked` unlocks: its own tier, or chow host where chow+ is asked for. The one
 * place that says chow host includes chow+.
 */
export const covers = (held: PlusTier | null | undefined, asked: PlusTier): boolean => held === asked || held === "plusplus";

/** What chow host never asks of anyone but the group's owner, said wherever an owner is shown the way to it. */
export const HOST_MEMBERS = "Members pay chow nothing.";
/** The one line the server and the screens share where planning a recipe waits on chow+. */
export const PLUS_PLAN = "Plan with AI needs chow+.";
