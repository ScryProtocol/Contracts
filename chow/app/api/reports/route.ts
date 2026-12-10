import { env } from "cloudflare:workers";
import { z } from "zod";
import { getChowUser } from "../../lib/chow-auth";
import { ChowError, need } from "../../lib/domain";
import { fileReport, reportInput } from "../../lib/moderation";
import { requestOrigin } from "../../lib/origin";
import { takeTurn } from "../../lib/rate-limit";
import { readBody } from "../../lib/request-body";
import { reportFailure, withRef } from "../../lib/report";

// Telling whoever runs chow that something is wrong (see app/lib/moderation.ts): POST files the signed-in account's
// report of a group it can see, a household in a group of its own, or a message in that group's chat. A row of its
// own (reports, see db/schema.ts): nothing about the group changes, and nobody in it is told. The answer says only
// that it was taken. The operator reads and acts on reports through a door of their own (app/api/moderation).

const db = () => env.DB as D1Database;
const headers = { "Cache-Control": "private, no-store", "Vary": "Cookie", "X-Content-Type-Options": "nosniff" };
const json = (data: unknown, status = 200, more: Record<string, string> = {}) => Response.json(data, { status, headers: { ...headers, ...more } });
/** A report takes six minutes of a rolling hour (see takeTurn): ten at once, then one every six minutes, an account. */
const TURN = { spacing: 6 * 60_000, window: 60 * 60_000 };

export async function POST(request: Request) {
  try {
    need(request.headers.get("Content-Type")?.startsWith("application/json"), "Send JSON.", 415);
    // Same-origin only: the browser sends Origin on this page's own requests, never another site's.
    need(request.headers.get("Origin") === requestOrigin(request), "Open Chow in its own tab and try again.", 403);
    const raw = await readBody(request, 4000, () => new ChowError("This report is too long.", 413));
    need(raw !== null, "Send a report.", 400);
    const user = await getChowUser(request);
    need(user, "Sign in to continue.", 401);
    let input: unknown;
    try { input = JSON.parse(raw); } catch { throw new ChowError("Invalid JSON.", 400); }
    need(input && typeof input === "object" && !Array.isArray(input), "Invalid report.", 400);
    const report = reportInput.parse(input);
    // Every report that reads as one takes its turn, whatever it is about: nobody tries groups or messages one after another.
    const now = Date.now();
    if (!await takeTurn(`report:${user.userId}`, now, TURN.spacing, TURN.window)) {
      return json({ error: "That’s a lot of reports at once. Give it a few minutes, then try again." }, 429, { "Retry-After": String(TURN.spacing / 1000) });
    }
    await fileReport(db(), user.userId, report, now);
    // One line for whoever watches the log: that there is something to look at, never what or by whom.
    console.log(JSON.stringify({ level: "info", where: "reports", kind: report.kind, reason: report.reason }));
    return json({ ok: true });
  } catch (e) { return failure(e); }
}

function failure(e: unknown) {
  if (e instanceof ChowError) return json({ error: e.message }, e.status);
  // What the form says of itself is a sentence (see reportInput); anything else is named by its field.
  if (e instanceof z.ZodError) return json({ error: e.issues.map(i => (i.message.endsWith(".") ? i.message : `${i.path.join(".")}: ${i.message}`)).slice(0, 3).join(" · ") }, 422);
  const ref = reportFailure("api/reports", e);
  return json({ error: withRef("Chow couldn’t take your report. Please try again.", ref), ref }, 500);
}
