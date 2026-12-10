import { env } from "cloudflare:workers";
import { z } from "zod";
import { ChowError, need } from "../../lib/domain";
import { isOperator, operate } from "../../lib/moderation";
import { readBody } from "../../lib/request-body";
import { reportFailure, withRef } from "../../lib/report";

// The operator's door (see app/lib/moderation.ts): POST looks at the reports people have made and acts on what they
// are about (delete a message, take a group off the map, remove a household from a group, dismiss a report). It is
// scripts/moderate.mjs that knocks, on the server itself, with the key it read off the database file: `Authorization:
// Bearer <key>`, and JSON naming one thing to do. No session opens it, and nothing a browser holds does: without the
// key every request gets the same answer, whatever it asked for. nginx doesn't pass this address on at all
// (deploy/nginx-chow.conf), so on a server of our own it is only ever reached from the machine itself.

const db = () => env.DB as D1Database;
const headers = { "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" };
const json = (data: unknown, status = 200) => Response.json(data, { status, headers });
/** The ids an action named, for the log: which report, message, group or household, never what any of them said. */
const NAMED = ["report", "messageId", "groupId", "userId"] as const;

export async function POST(request: Request) {
  let action: string | undefined;
  try {
    need(request.headers.get("Content-Type")?.startsWith("application/json"), "Send JSON.", 415);
    const raw = await readBody(request, 2000, () => new ChowError("This is too large.", 413));
    need(raw !== null, "Say what to do.", 400);
    // The key first, before a word of what was sent is read: a knock without it makes the key if there is none yet
    // (so the script can then read it), and learns nothing else.
    const given = (request.headers.get("Authorization") ?? "").replace(/^Bearer\s+/i, "");
    need(await isOperator(db(), given), "Not allowed.", 401);
    let input: unknown;
    try { input = JSON.parse(raw); } catch { throw new ChowError("Invalid JSON.", 400); }
    need(input && typeof input === "object" && !Array.isArray(input), "Say what to do.", 400);
    const asked = input as Record<string, unknown>;
    action = typeof asked.action === "string" ? asked.action.slice(0, 40) : undefined;
    const done = await operate(db(), input);
    // What the operator did, as one line in the server's log: looking is not logged.
    if (done.action !== "list" && done.action !== "show") {
      const named = Object.fromEntries(NAMED.filter(k => typeof asked[k] === "string").map(k => [k, asked[k]]));
      console.log(JSON.stringify({ level: "info", where: "moderation", action: done.action, ...named }));
    }
    return json(done.answer);
  } catch (e) {
    if (e instanceof ChowError) return json({ error: e.message }, e.status);
    if (e instanceof z.ZodError) return json({ error: e.issues.map(i => `${i.path.join(".") || "action"}: ${i.message}`).slice(0, 3).join(" · ") }, 422);
    const ref = reportFailure("api/moderation", e, { action });
    return json({ error: withRef("That didn’t work.", ref), ref }, 500);
  }
}
