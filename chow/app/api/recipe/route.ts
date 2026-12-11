import { env } from "cloudflare:workers";
import { requestOrigin } from "../../lib/origin";
import { getChowUser } from "../../lib/chow-auth";
import { membership, need, ChowError } from "../../lib/domain";
import { RECENT_PLANS_LIMIT, anonymizePlanNames, groupNeeds, planInput, planRecipe, recentMenus, recentSavedNames, withCurrentProfiles } from "../../lib/recipe";
import { recentAiPlans, recordAiPlan } from "../../lib/ai-plans";
import { hasTier, plusSettings } from "../../lib/plus";
import { PLUS_PLAN } from "../../lib/plus-tiers";
import type { GroupState, Profile } from "../../lib/types";
import { takeTurn } from "../../lib/rate-limit";
import { readBody } from "../../lib/request-body";
import { reportFailure, withRef } from "../../lib/report";
import { z } from "zod";

const db = () => env.DB as D1Database;
const json = (data: unknown, status = 200, headers: Record<string, string> = {}) =>
  Response.json(data, { status, headers: { "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff", ...headers } });

// Each plan takes 5 minutes of a rolling hour's allowance (see takeTurn): 12 an hour per account, with room for a short burst.
const PLAN_SPACING = 5 * 60000, PLAN_WINDOW = 60 * 60000;

export async function POST(request: Request) {
  try {
    need(request.headers.get("Content-Type")?.startsWith("application/json"), "Send JSON.", 415);
    // Same-origin only: the browser sends Origin on this page's own requests, never another site's.
    need(request.headers.get("Origin") === requestOrigin(request), "Open Chow in its own tab and try again.", 403);
    const raw = await readBody(request, 4096, () => new ChowError("That brief is too long.", 413));
    need(raw !== null, "Send a recipe brief.", 400);
    const user = await getChowUser(request);
    need(user, "Sign in to continue.", 401);
    let input: unknown;
    try { input = JSON.parse(raw); } catch { throw new ChowError("Invalid JSON.", 400); }
    const v = planInput.parse(input);

    // A dinner's plan: only members, and only the food style and food needs of the group they're in are sent to the
    // provider. One for the recipe book has no group, so nothing is read or sent but its brief, portions and time limit.
    const group = v.groupId ? await memberGroup(v.groupId, user.userId) : null;
    const apiKey = env.ANTHROPIC_API_KEY;
    if (!apiKey) return json({ error: `Recipe planning isn’t turned on for this site yet. You can still write ${group ? "the dinner" : "a recipe"} yourself.` }, 503);
    // Where this deployment offers chow+, planning a recipe needs it (see app/lib/plus.ts): the account's own, whoever's
    // group the dinner is in, and chow host gives it too. Asked after everything else that could refuse, and before a turn
    // is taken or anything goes to the provider, so a refusal costs nothing. The screens say so first (see RecipePlanner).
    const plus = plusSettings(env);
    if (plus) need(await hasTier(db(), plus, user.userId, "plus"), PLUS_PLAN, 402);
    if (!await takeTurn(`recipe:${user.userId}`, Date.now(), PLAN_SPACING, PLAN_WINDOW)) return json({ error: "You’ve planned a lot of recipes just now. Try again in a few minutes." }, 429, { "Retry-After": "300" });

    // Food needs, last 10 AI plans, and recent dinner/saved menus come from the server so Claude avoids repeats across
    // reloads and sessions unless the brief specifically asks for one.
    let style: GroupState["foodStyle"] | undefined;
    let needs: string[] = [];
    let recent: string[] = [];
    // The names the planner says it was just shown come from the browser, so for a group they lose its names like the rest.
    let avoid = v.avoid;
    const aiRecent = await recentAiPlans(db(), { accountId: user.userId, groupId: group?.id, limit: RECENT_PLANS_LIMIT });
    if (group) {
      const current = withCurrentProfiles(group, await memberProfiles(group.members.map(m => m.userId)));
      ({ style, needs } = groupNeeds(current));
      recent = [...anonymizePlanNames(aiRecent, current, RECENT_PLANS_LIMIT), ...recentMenus(current, RECENT_PLANS_LIMIT)];
      if (avoid) avoid = anonymizePlanNames(avoid, current, RECENT_PLANS_LIMIT);
    } else {
      const rows = await db()
        .prepare("SELECT data FROM saved_recipes WHERE owner_id=? ORDER BY saved_at DESC LIMIT ?")
        .bind(user.userId, RECENT_PLANS_LIMIT * 2)
        .all<{ data: string }>();
      recent = [...aiRecent, ...recentSavedNames(rows.results, RECENT_PLANS_LIMIT)];
    }
    // At most two provider requests (one repair for a malformed reply). Provider failures are logged by status only.
    const result = await planRecipe(apiKey, { ...v, avoid, style, needs, recent });
    if (!result.ok) {
      if (result.providerStatus !== undefined) console.error("Recipe planning unavailable", result.providerStatus);
      return json({ error: result.error }, result.status);
    }
    try {
      await recordAiPlan(db(), { accountId: user.userId, groupId: group?.id, name: result.recipe.name });
    } catch (e) {
      reportFailure("api/recipe:recordAiPlan", e);
    }
    return json({ recipe: result.recipe });
  } catch (e) { return failure(e); }
}

/** The group a dinner's plan is for, read on the server. Only its members plan for it. */
async function memberGroup(groupId: string, userId: string): Promise<GroupState> {
  const row = await db().prepare("SELECT data FROM groups WHERE id=?").bind(groupId).first<{ data: string }>();
  need(row, "Group not found.", 404);
  const group: GroupState = JSON.parse(row.data);
  membership(group, userId);
  return group;
}

/** Saved profiles of the given members only, read in batches of 80 (D1's parameter limit). Nothing is written. */
async function memberProfiles(userIds: string[]) {
  const profiles = new Map<string, Profile>();
  for (let i = 0; i < userIds.length; i += 80) {
    const ids = userIds.slice(i, i + 80);
    const result = await db().prepare(`SELECT id,data FROM profiles WHERE id IN (${ids.map(() => "?").join(",")})`).bind(...ids).all<{ id: string; data: string }>();
    for (const r of result.results) profiles.set(r.id, JSON.parse(r.data));
  }
  return profiles;
}

function failure(e: unknown) {
  if (e instanceof ChowError) return json({ error: e.message }, e.status);
  if (e instanceof z.ZodError) return json({ error: e.issues.map(i => i.message).slice(0, 1).join("") || "Check the recipe details." }, 422);
  const ref = reportFailure("api/recipe", e);
  return json({ error: withRef("Chow couldn’t plan that just now. Please try again.", ref), ref }, 500);
}
