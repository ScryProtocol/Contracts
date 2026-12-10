import { env } from "cloudflare:workers";
import { z } from "zod";
import { getChowUser } from "../../lib/chow-auth";
import { ChowError, need, today } from "../../lib/domain";
import { requestOrigin } from "../../lib/origin";
import { takeTurn } from "../../lib/rate-limit";
import { RATING_MAX, RATING_MIN, memberGroup, rateMeal, ratingProblem } from "../../lib/ratings";
import { readBody } from "../../lib/request-body";
import { reportFailure, withRef } from "../../lib/report";

// What a household made of a dinner once it had happened (see app/lib/ratings.ts): POST saves the signed-in account's
// score for it, 1 to 10, over any it gave before. Scores are rows of their own (meal_ratings, see db/schema.ts), so
// no group's version moves and nothing about who gave what is ever part of a group. The answer is all anyone is told
// of a dinner's scores: how many households have given one, their average once two have, and the asker's own.

const db = () => env.DB as D1Database;
const headers = { "Cache-Control": "private, no-store", "Vary": "Cookie", "X-Content-Type-Options": "nosniff" };
const json = (data: unknown, status = 200, more: Record<string, string> = {}) => Response.json(data, { status, headers: { ...headers, ...more } });
/** Scoring a dinner, or thinking again: 4 s of a rolling minute each (see takeTurn), so 15 at once, then one every 4 s. */
const TURN = { spacing: 4_000, window: 60_000 };
const PICK = "Choose a score from 1 to 10.";
const ratingInput = z.object({
  groupId: z.string().uuid(),
  mealId: z.string().min(1).max(100),
  score: z.number({ required_error: PICK, invalid_type_error: PICK }).int(PICK).min(RATING_MIN, PICK).max(RATING_MAX, PICK),
});

export async function POST(request: Request) {
  try {
    need(request.headers.get("Content-Type")?.startsWith("application/json"), "Send JSON.", 415);
    need(request.headers.get("Origin") === requestOrigin(request), "Open Chow in its own tab and try again.", 403);
    const raw = await readBody(request, 1000, () => new ChowError("This update is too large.", 413));
    need(raw !== null, "Send an update.", 400);
    const user = await getChowUser(request);
    need(user, "Sign in to continue.", 401);
    let input: unknown;
    try { input = JSON.parse(raw); } catch { throw new ChowError("Invalid JSON.", 400); }
    need(input && typeof input === "object" && !Array.isArray(input), "Invalid update.", 400);
    const { groupId, mealId, score } = ratingInput.parse(input);
    // Members only, in a group still open: asked before anything is said about the dinner, so a dinner's id tells
    // nobody outside its group whether it exists.
    const g = await memberGroup(db(), groupId, user.userId);
    need(g, "Join this group first.", 403);
    need(!g.closed, "This group has closed.", 410);
    const now = Date.now();
    if (!await takeTurn(`rating:${user.userId}`, now, TURN.spacing, TURN.window)) {
      return json({ error: "Give it a moment, then try again." }, 429, { "Retry-After": String(TURN.spacing / 1000) });
    }
    need(g.dinners.some(d => d.id === mealId), "Dinner not found.", 404);
    const problem = ratingProblem(g, mealId, user.userId, today(g));
    need(!problem, problem);
    // The write asks again whether they're a member of an open group (see rateMeal): a removal or a close that landed
    // since the read above lets nothing through, and is said for what it was.
    const rating = await rateMeal(db(), groupId, mealId, user.userId, score, now);
    if (!rating) {
      const closed = !!(await memberGroup(db(), groupId, user.userId))?.closed;
      throw new ChowError(closed ? "This group has closed." : "Join this group first.", closed ? 410 : 403);
    }
    return json({ ok: true, ...rating });
  } catch (e) { return failure(e); }
}

function failure(e: unknown) {
  if (e instanceof ChowError) return json({ error: e.message }, e.status);
  if (e instanceof z.ZodError) return json({ error: e.issues.map(i => (i.message === PICK ? PICK : `${i.path.join(".")}: ${i.message}`)).slice(0, 3).join(" · ") }, 422);
  const ref = reportFailure("api/ratings", e);
  return json({ error: withRef("Chow couldn’t save your score. Please try again.", ref), ref }, 500);
}
