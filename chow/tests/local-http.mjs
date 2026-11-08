// Deliberately fixed to the local built Worker; never run these account tests against production.
import { withBase } from "../app/lib/base-path.ts";
// The port npm run start:test listens on; CHOW_PORT picks another for both sides.
export const port = process.env.CHOW_PORT || "5174";
export const origin = `http://127.0.0.1:${port}`;
export const appUrl = (path) => origin + withBase(path);
const network = crypto.getRandomValues(new Uint8Array(2));
const testIp = `198.18.${network[0]}.${network[1]}`;
export async function call(path, data, cookie = "", extra = {}) {
  const response = await fetch(appUrl(path), {
    method: data ? "POST" : "GET",
    headers: { Connection: "close", "CF-Connecting-IP": testIp, ...(cookie ? { Cookie: cookie } : {}),
      ...(data ? { Origin: origin, "Content-Type": "application/json" } : {}), ...extra },
    ...(data ? { body: JSON.stringify(data) } : {}),
  });
  const raw = await response.text();
  const body = response.headers.get("Content-Type")?.includes("json") ? JSON.parse(raw) : { error: raw };
  return { status: response.status, data: body, headers: response.headers,
    cookie: response.headers.getSetCookie().map(x => x.split(";")[0]).join("; ") };
}
