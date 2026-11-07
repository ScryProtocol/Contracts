import { withBase } from "./base-path";

export type AuthMode = "login" | "signup" | "recover";
export async function authRequest(action: AuthMode | "logout", fields: {
  email?: string; password?: string; recoveryCode?: string; linkLegacy?: boolean;
} = {}): Promise<{ ok: true; recoveryCode?: string }> {
  const res = await fetch(withBase("/api/auth"), {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ action, ...fields }),
  });
  const data = await res.json() as { ok: true; recoveryCode?: string; error?: string };
  if (!res.ok) throw new Error(data.error || "That didn't work. Please try again.");
  return data;
}
