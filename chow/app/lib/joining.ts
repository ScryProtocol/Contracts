import type { GroupState, JoiningRole, Member } from "./types";

/** Joining roles, in picker order. */
export const JOINING_ROLES = ["cook", "paid"] as const;
export const isJoiningRole = (v: unknown): v is JoiningRole => typeof v === "string" && (JOINING_ROLES as readonly string[]).includes(v);
/**
 * The joining roles `g` takes now, for asking to join or switching to, in picker order. Groups saved before roles
 * existed take both, as anyone could join them and then cook or take spots. It only decides who's let in, as they ask
 * and again as they're approved, and who can switch: households already in keep their role, and requests waiting stay
 * as they are, whatever it says now.
 */
export function joiningRoles(g: Pick<GroupState, "joiningRoles">): JoiningRole[] {
  const saved = Array.isArray(g.joiningRoles) ? g.joiningRoles.filter(isJoiningRole) : [];
  return saved.length ? JOINING_ROLES.filter(r => saved.includes(r)) : [...JOINING_ROLES];
}
export const takesRole = (g: Pick<GroupState, "joiningRoles">, role: JoiningRole) => joiningRoles(g).includes(role);
/** Whether `g` takes every role, so a request that chose none, as older screens send, gets round nothing. */
export const takesEvery = (g: Pick<GroupState, "joiningRoles">) => joiningRoles(g).length === JOINING_ROLES.length;
/**
 * Whether `m` needs cover to book a dinner, ask for one or be booked automatically: everyone but a household taking part
 * as a cook, which is in for every dinner whether or not it cooks that week, and never pays or owes to book one. Cover it
 * already has stays, or goes, as it always could. Households that joined before roles existed have none, and cover what
 * they book as they always did.
 */
export const needsCover = (m: Pick<Member, "joiningRole"> | undefined) => m?.joiningRole !== "cook";
/**
 * Whether `m` can add shared spots to a week, paid or free: everyone but a household taking part as a cook, which is in
 * for every dinner without them (see needsCover), and has someone cook a night it can't for pay or a night owed (see
 * NightPay). Spots it already has stay, or go, as they always could. Households that joined before roles existed have
 * none, and take spots as they always did.
 */
export const canAddSpots = (m: Pick<Member, "joiningRole"> | undefined) => m?.joiningRole !== "cook";
/** "cooks", "paid spots", or "free spots" in a group where spots cost nothing. */
export const roleNoun = (g: Pick<GroupState, "weeklyPrice">, role: JoiningRole) => (role === "cook" ? "cooks" : g.weeklyPrice > 0 ? "paid spots" : "free spots");
/** "as a cook", or "with a paid spot" ("a free spot" where spots cost nothing). */
export const roleAs = (g: Pick<GroupState, "weeklyPrice">, role: JoiningRole) => (role === "cook" ? "as a cook" : `with a ${g.weeklyPrice > 0 ? "paid" : "free"} spot`);
/** "Cook", or "Paid spot" ("Free spot" where spots cost nothing): a role's name. */
export const roleName = (g: Pick<GroupState, "weeklyPrice">, role: JoiningRole) => (role === "cook" ? "Cook" : g.weeklyPrice > 0 ? "Paid spot" : "Free spot");
/** "cooks only", "paid spots only", or "cooks and paid spots". */
export const rolesNoun = (g: Pick<GroupState, "weeklyPrice" | "joiningRoles">) => {
  const roles = joiningRoles(g);
  return roles.length === 1 ? `${roleNoun(g, roles[0])} only` : roles.map(r => roleNoun(g, r)).join(" and ");
};
