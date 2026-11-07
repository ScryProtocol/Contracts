import { env } from "cloudflare:workers";

export async function GET(request: Request) {
  // Discovery is public. This endpoint returns place names, never group venues.
  const q = (new URL(request.url).searchParams.get("q") || "").trim();
  if (q.length < 2 || q.length > 120) return Response.json({ error: "Enter a neighbourhood, town or postcode." }, { status: 422 });
  const key = q.toLocaleLowerCase("en");
  const db = env.DB as D1Database, now = Date.now();
  const cached = await db.prepare("SELECT data FROM area_cache WHERE query=? AND expires>?").bind(key, now).first<{ data: string }>();
  if (cached) return Response.json(JSON.parse(cached.data));
  // A shared D1 lease enforces Nominatim's global one-request-per-second policy.
  const lock = await db.prepare("INSERT INTO rate_limits (key,until) VALUES ('geocode',?) ON CONFLICT(key) DO UPDATE SET until=excluded.until WHERE rate_limits.until<?").bind(now + 1500, now).run();
  if (!lock.meta.changes) return Response.json({ error: "Area search is busy. Try again in a moment." }, { status: 429, headers: { "Retry-After": "2" } });
  try {
    const upstream = await fetch(`https://nominatim.openstreetmap.org/search?format=jsonv2&limit=5&q=${encodeURIComponent(q)}`, {
      headers: { "User-Agent": "Chow/1.0 (https://chow-together-v9.chirpysnow3.chatgpt.site)", "Accept-Language": "en" }, signal: AbortSignal.timeout(8000),
    });
    if (!upstream.ok) throw new Error("search unavailable");
    const rows = await upstream.json() as { display_name: string; lat: string; lon: string }[];
    const result = { results: rows.map(r => ({ label: r.display_name, lat: +r.lat, lng: +r.lon })).filter(r => Number.isFinite(r.lat) && Number.isFinite(r.lng)) };
    await db.prepare("INSERT INTO area_cache (query,data,expires) VALUES (?,?,?) ON CONFLICT(query) DO UPDATE SET data=excluded.data,expires=excluded.expires").bind(key, JSON.stringify(result), now + 86400000 * 7).run();
    return Response.json(result);
  } catch {
    return Response.json({ error: "Area search is unavailable. Please try again shortly." }, { status: 503 });
  }
}
