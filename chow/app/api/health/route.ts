import { env } from "cloudflare:workers";
import journal from "../../../drizzle/meta/_journal.json";
import { usesFirebase } from "../../lib/firebase-auth";
import { mailConfigured } from "../../lib/notify";
import { pushReady } from "../../lib/notify-push";
import { plusMode } from "../../lib/plus";
import { reportFailure } from "../../lib/report";
import { schemaServes } from "../../lib/schema-version";

/**
 * GET /api/health: whether this deployment is fit to serve. 200 when all of it holds, 503 otherwise, so a monitor or
 * a deploy script can tell at a glance, and production and a checkout can be compared:
 *   - the database answers, and has every table, trigger and index the app needs;
 *   - its schema is at least the one this build was made for: the latest migration recorded (scripts/worker-host.mjs)
 *     is the last one in the build's own journal, or a later one (see schemaServes: migrations only add, so a build
 *     rolled back behind its database still serves). A build ahead of its database answers 503 until the migrations
 *     are run;
 *   - notices aren't piling up: nothing has waited longer than half an hour to be emailed or pushed, which means the
 *     sender is running (the cron trigger, or the timer in scripts/serve.mjs);
 *   - notifications, when their keys are set, can be signed with them: Web Crypto takes them as a P-256 pair (see
 *     pushReady; "invalid" means keys are set and nothing would send).
 * `settings` says which optional parts are switched on, never a value: who keeps the passwords, whether email leaves
 * (or is only logged), whether devices can be sent notifications, whether link keys have the deployment's secret
 * behind them, whether recipes can be planned, and whether chow+ and chow host are offered (`plus`): with a test or a
 * live Stripe key, or "incomplete" when only some of Stripe's four settings are there. Nobody is offered either then,
 * and health still answers ok: the rest of chow is none the worse for it.
 * `reports` says how many reports people have made are still open (see app/lib/moderation.ts), so whoever runs this
 * deployment sees there is something to look at (node scripts/moderate.mjs) without being told what. Reporting needs
 * no setting: it is always on, and waiting reports are nothing wrong with the deployment.
 */
const TABLES = ["profiles", "groups", "group_people", "area_cache", "rate_limits", "chow_accounts", "chow_sessions", "chow_auth_limits", "saved_recipes", "messages", "chat_seen", "notices", "push_subscriptions", "meal_ratings", "ai_plans", "chow_plus", "reports", "operator_key", "schema_migrations"];
const TRIGGERS = ["group_people_insert", "group_people_update", "group_people_delete"];
/**
 * The indexes the Find screen and the open-groups checks read instead of group documents (0009_listing, see
 * app/lib/group-store.ts), the one an account's own scores are found by (0010_ratings, see app/lib/ratings.ts), the
 * one a Stripe customer's account is found by (0012_plus, see app/lib/plus.ts), and the ones that keep a report to one
 * per reporter and thing and find an account's own (0013_reports, see app/lib/moderation.ts).
 */
const INDEXES = ["groups_listing", "groups_listing_due", "groups_owner_open", "meal_ratings_account", "ai_plans_group_time", "ai_plans_account_group_time", "chow_plus_customer", "reports_once", "reports_reporter"];
const EXPECTED = (journal.entries as { tag: string }[]).at(-1)?.tag ?? null;
/** Chat waits a quarter of an hour to be gathered up, then goes at the next five-minute run: half an hour means nothing is running. */
const STALE_MINUTES = 30;
const headers = { "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" };

export async function GET() {
  const build = process.env.__VINEXT_BUILD_ID ?? null;
  const vapid = await pushReady();
  const settings = {
    signIn: usesFirebase() ? "firebase" : "password",
    mail: mailConfigured() ? "resend" : "log",
    push: typeof vapid === "string" ? vapid : "vapid",
    origin: !!env.APP_ORIGIN,
    keys: env.KEY_SECRET ? "secret" : "plain",
    recipes: !!env.ANTHROPIC_API_KEY,
    plus: plusMode(env),
  };
  const started = Date.now();
  try {
    const db = env.DB as D1Database;
    const made = (await db.prepare("SELECT type, name FROM sqlite_master WHERE type IN ('table','trigger','index')").all<{ type: string; name: string }>()).results;
    const has = (type: string, name: string) => made.some(r => r.type === type && r.name === name);
    const missing = [...TABLES.filter(t => !has("table", t)), ...TRIGGERS.filter(t => !has("trigger", t)), ...INDEXES.filter(t => !has("index", t))];
    const migration = has("table", "schema_migrations")
      ? (await db.prepare("SELECT tag FROM schema_migrations ORDER BY tag DESC LIMIT 1").first<{ tag: string }>())?.tag ?? null
      : null;
    // Only what the sender would send: a notice whose account has gone waits for nobody. Before 0008_push there is no
    // `pushed` to ask about, and the rest of this answer already says the migration is missing.
    const pushes = has("table", "push_subscriptions");
    const waiting = has("table", "notices")
      ? await db.prepare(`SELECT SUM(n.sent IS NULL) AS unsent, ${pushes ? "SUM(n.pushed IS NULL)" : "0"} AS unpushed, MIN(n.created) AS oldest FROM notices n
          WHERE (n.sent IS NULL${pushes ? " OR n.pushed IS NULL" : ""}) AND EXISTS (SELECT 1 FROM chow_accounts a WHERE a.id=n.account_id)`).first<{ unsent: number | null; unpushed: number | null; oldest: number | null }>()
      : null;
    const oldestMinutes = waiting?.oldest ? Math.max(0, Math.floor((Date.now() - waiting.oldest) / 60000)) : 0;
    // Before 0013_reports there is no table to count, and the rest of this answer already says the migration is missing.
    const open = has("table", "reports") ? (await db.prepare("SELECT COUNT(*) AS n FROM reports WHERE resolved IS NULL").first<{ n: number }>())?.n ?? 0 : 0;
    const ok = missing.length === 0 && schemaServes(migration, EXPECTED) && oldestMinutes <= STALE_MINUTES && settings.push !== "invalid";
    return Response.json({
      ok, build, settings,
      database: { ok: true, ms: Date.now() - started, missing, migration, expected: EXPECTED },
      notices: { unsent: waiting?.unsent ?? 0, unpushed: waiting?.unpushed ?? 0, oldestMinutes },
      reports: { open },
    }, { status: ok ? 200 : 503, headers });
  } catch (e) {
    const ref = reportFailure("api/health", e);
    return Response.json({ ok: false, build, settings, database: { ok: false, ms: Date.now() - started }, ref }, { status: 503, headers });
  }
}
