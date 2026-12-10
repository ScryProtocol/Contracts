import { env } from "cloudflare:workers";
import { Buffer } from "node:buffer";
import { timingSafeEqual } from "node:crypto";
import { secretHash } from "../../lib/auth-crypto";
import { notifyKey, sendPending } from "../../lib/notify";
import { requestOrigin } from "../../lib/origin";
import { reportFailure, withRef } from "../../lib/report";

// The notice sender's door (see app/lib/notify.ts): POST runs it, for a timer on a self-hosted deployment that holds
// NOTIFY_SECRET (the cron trigger needs no door, see build/sites-worker.ts). ?prefs=1 is the link under every email:
// GET shows a button, and only pressing it (a POST, as a mail app's one-click unsubscribe also sends) turns email off
// for that account, so a scanner that merely follows the links in a message changes nothing.

const db = () => env.DB as D1Database;
const headers = { "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff" };
const json = (data: unknown, status = 200) => Response.json(data, { status, headers });
const same = (a: string, b: string) => timingSafeEqual(Buffer.from(secretHash("cmp", a), "hex"), Buffer.from(secretHash("cmp", b), "hex"));
/** A small page of chow's own. `extra`: markup after the paragraph, written here and never from anything a visitor sent. */
const page = (title: string, text: string, status = 200, extra = "") => new Response(
  `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${title} · chow</title>
<style>body{margin:0;min-height:100vh;display:grid;place-items:center;font:16px/1.5 system-ui,sans-serif;background:#EEF2F5;color:#2b2622}main{max-width:28rem;padding:28px;border-radius:24px;background:#fff;box-shadow:0 2px 0 #d9dee3}h1{font-size:1.3rem;margin:0 0 .5rem}p{margin:0}form{margin:1rem 0 0}button{font:inherit;font-weight:600;padding:.7rem 1.2rem;border:0;border-radius:999px;background:#2b2622;color:#fff;cursor:pointer}</style></head>
<body><main><h1>${title}</h1><p>${text}</p>${extra}</main></body></html>`,
  { status, headers: { ...headers, "Content-Type": "text/html; charset=utf-8" } },
);

/** The account a manage-email link is for, when its key holds; null otherwise. */
async function linked(request: Request): Promise<string | null> {
  const q = new URL(request.url).searchParams;
  const userId = q.get("u") || "", key = q.get("k") || "";
  const row = userId && userId.length <= 200 ? await db().prepare("SELECT password_hash FROM chow_accounts WHERE id=?").bind(userId).first<{ password_hash: string }>() : null;
  return row && key && same(key, notifyKey(userId, row.password_hash)) ? userId : null;
}
const NOT_RIGHT = () => page("This link isn’t right", "It may be from before a password change. Open chow and change email settings from your household instead.", 404);

export async function POST(request: Request) {
  try {
    if (new URL(request.url).searchParams.get("prefs") === "1") {
      const userId = await linked(request);
      if (!userId) return NOT_RIGHT();
      await db().prepare("UPDATE chow_accounts SET notify='none' WHERE id=?").bind(userId).run();
      return page("Done", "chow won’t email you any more. To turn it back on, open your household in the app.");
    }
    const secret = env.NOTIFY_SECRET;
    if (!secret) return json({ error: "No NOTIFY_SECRET is set, so the sender runs only from the cron trigger." }, 503);
    const given = (request.headers.get("Authorization") ?? "").replace(/^Bearer\s+/i, "");
    if (!given || !same(given, secret)) return json({ error: "Not allowed." }, 401);
    return json(await sendPending(env.APP_ORIGIN || requestOrigin(request)));
  } catch (e) {
    const ref = reportFailure("api/notices", e, { method: "POST" });
    return json({ error: withRef("The sender failed.", ref), ref }, 500);
  }
}

export async function GET(request: Request) {
  try {
    const q = new URL(request.url).searchParams;
    if (q.get("prefs") !== "1") return page("Not found", "There’s nothing here.", 404);
    if (!(await linked(request))) return NOT_RIGHT();
    // The same address, posted: the form carries nothing of its own.
    return page("Stop chow’s emails?", "Nothing changes until you press the button. You can turn email back on from your household in the app.", 200, `<form method="post"><button type="submit">Stop emailing me</button></form>`);
  } catch (e) {
    const ref = reportFailure("api/notices", e, { method: "GET" });
    return page("Something went wrong", withRef("Please try again", ref), 500);
  }
}
