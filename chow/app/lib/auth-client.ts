import { withBase } from "./base-path";
import type { NotifyLevel } from "./types";

/** The sign-in sheet's ways in: "forgot" asks for a reset link by email, "reset" uses one (see POST /api/auth). */
export type AuthMode = "login" | "signup" | "recover" | "forgot" | "reset";
/** "notify": what the signed-in account wants email about; "password" and "email": change them, with the password (see POST /api/auth). */
export async function authRequest(action: AuthMode | "logout" | "notify" | "password" | "email", fields: {
  email?: string; password?: string; recoveryCode?: string; linkLegacy?: boolean; notify?: NotifyLevel; token?: string; current?: string;
} = {}): Promise<{ ok: true; recoveryCode?: string; email?: string }> {
  const res = await fetch(withBase("/api/auth"), {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ action, ...fields }),
  });
  const data = await res.json() as { ok: true; recoveryCode?: string; email?: string; error?: string };
  if (!res.ok) throw new Error(data.error || "That didn't work. Please try again.");
  return data;
}

/** Everything Chow holds about the signed-in account, as one JSON file (see GET /api/auth?export=1). */
export const exportUrl = () => withBase("/api/auth?export=1");

/**
 * Deletes the signed-in account with its password: sessions, household and saved recipes go, after leaving every
 * group by the usual rules (see DELETE /api/auth). Throws with the server's reason when something holds it.
 */
export async function deleteAccount(password: string): Promise<void> {
  const res = await fetch(withBase("/api/auth"), {
    method: "DELETE", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ password }),
  });
  const data = await res.json().catch(() => ({})) as { ok?: true; error?: string };
  if (!res.ok) throw new Error(data.error || "Couldn’t delete your account. Please try again.");
}
