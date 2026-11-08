import { env } from "cloudflare:workers";
import { reportFailure } from "../../lib/report";

/**
 * GET /api/health: whether the Worker can reach its database, which build is running, and where the schema stands:
 * the tables the app needs that are missing, and the latest migration scripts/migrate.mjs recorded. 200 when all is
 * well, 503 otherwise, so a monitor or a deploy script can tell at a glance, and production and local can be compared.
 */
const TABLES = ["profiles", "groups", "group_people", "area_cache", "rate_limits", "chow_accounts", "chow_sessions", "chow_auth_limits", "saved_recipes"];
const headers = { "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" };

export async function GET() {
  const build = process.env.__VINEXT_BUILD_ID ?? null;
  const started = Date.now();
  try {
    const db = env.DB as D1Database;
    const tables = new Set((await db.prepare("SELECT name FROM sqlite_master WHERE type='table'").all<{ name: string }>()).results.map(r => r.name));
    const missing = TABLES.filter(t => !tables.has(t));
    const migration = tables.has("schema_migrations")
      ? (await db.prepare("SELECT tag FROM schema_migrations ORDER BY tag DESC LIMIT 1").first<{ tag: string }>())?.tag ?? null
      : null;
    const ok = missing.length === 0;
    return Response.json({ ok, build, database: { ok: true, ms: Date.now() - started, missing, migration } }, { status: ok ? 200 : 503, headers });
  } catch (e) {
    const ref = reportFailure("api/health", e);
    return Response.json({ ok: false, build, database: { ok: false, ms: Date.now() - started }, ref }, { status: 503, headers });
  }
}
