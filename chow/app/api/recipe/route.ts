import { env } from "cloudflare:workers";
import { requestOrigin } from "../../lib/origin";
import { getChowUser } from "../../lib/chow-auth";
import { membership, need, ChowError } from "../../lib/domain";
import { groupNeeds, planInput, planRecipe, withCurrentProfiles } from "../../lib/recipe";
import type { GroupState, Profile } from "../../lib/types";
import { z } from "zod";

const db = () => env.DB as D1Database;
const json = (data: unknown, status = 200, headers: Record<string, string> = {}) =>
  Response.json(data, { status, headers: { "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff", ...headers } });

// Each plan takes 5 minutes of a rolling hour's allowance: 12 an hour per account, with room for a short burst.
const PLAN_SPACING = 5 * 60000, PLAN_WINDOW = 60 * 60000;
/**
 * Atomic per-account limit (generic cell rate) on the existing `rate_limits` table: `until` holds when the account's
 * allowance is next full. One statement, so two requests at once can't both take the last turn.
 */
async function takeTurn(key: string, now: number) {
  const result = await db().prepare(`INSERT INTO rate_limits (key,until) VALUES (?1,?2)
    ON CONFLICT(key) DO UPDATE SET until=MAX(rate_limits.until,?3)+?4 WHERE MAX(rate_limits.until,?3)+?4<=?3+?5`)
    .bind(key, now + PLAN_SPACING, now, PLAN_SPACING, PLAN_WINDOW).run();
  return result.meta.changes === 1;
}

export async function POST(request: Request) {
  try {
    need(request.headers.get("Content-Type")?.startsWith("application/json"), "Send JSON.", 415);
    // Same-origin only: the browser sends Origin on this page's own requests, never another site's.
    need(request.headers.get("Origin") === requestOrigin(request), "Open Chow in its own tab and try again.", 403);
    const raw = await limitedBody(request, 4096);
    const user = await getChowUser(request);
    need(user, "Sign in to continue.", 401);
    let input: unknown;
    try { input = JSON.parse(raw); } catch { throw new ChowError("Invalid JSON.", 400); }
    const v = planInput.parse(input);

    // A dinner's plan: only members, and only the food style and food needs of the group they're in are sent to the
    // provider. One for My recipes has no group, so nothing is read or sent but its brief, portions and time limit.
    const group = v.groupId ? await memberGroup(v.groupId, user.userId) : null;
    const apiKey = env.ANTHROPIC_API_KEY;
    if (!apiKey) return json({ error: `Recipe planning isn’t turned on for this site yet. You can still write ${group ? "the dinner" : "a recipe"} yourself.` }, 503);
    if (!await takeTurn(`recipe:${user.userId}`, Date.now())) return json({ error: "You’ve planned a lot of recipes just now. Try again in a few minutes." }, 429, { "Retry-After": "300" });

    // Food needs come from each member's current profile, as GET /api/chow shows them, not from the group's older snapshot.
    const { style, needs } = group
      ? groupNeeds(withCurrentProfiles(group, await memberProfiles(group.members.map(m => m.userId))))
      : { style: undefined, needs: [] };
    // At most two provider requests (one repair for a malformed reply). Provider failures are logged by status only.
    const result = await planRecipe(apiKey, { ...v, style, needs });
    if (!result.ok) {
      if (result.providerStatus !== undefined) console.error("Recipe planning unavailable", result.providerStatus);
      return json({ error: result.error }, result.status);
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

async function limitedBody(request: Request, max: number) {
  const reader = request.body?.getReader();
  need(reader, "Send a recipe brief.", 400);
  const decoder = new TextDecoder();
  let size = 0, result = "";
  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      size += value.byteLength;
      need(size <= max, "That brief is too long.", 413);
      result += decoder.decode(value, { stream: true });
    }
    return result + decoder.decode();
  } finally { await reader.cancel().catch(() => {}); }
}
function failure(e: unknown) {
  if (e instanceof ChowError) return json({ error: e.message }, e.status);
  if (e instanceof z.ZodError) return json({ error: e.issues.map(i => i.message).slice(0, 1).join("") || "Check the recipe details." }, 422);
  console.error("Recipe request failed", e instanceof Error ? e.name : "unknown");
  return json({ error: "Chow couldn’t plan that just now. Please try again." }, 500);
}
