import type { Metadata } from "next";
import AuthAction from "../../components/auth-action";
import { ErrorBoundary } from "../../components/error-boundary";
import { withBase } from "../../lib/base-path";
import { firebaseSettings, type FirebaseClientConfig } from "../../lib/firebase-auth";
import { siteOrigin } from "../../lib/listing-page";

// Where the links in Firebase's emails lead (reset your password, your new email, undo an email change), once the
// project's email templates point their action URL here: <site>/auth/action?mode=…&oobCode=…. chow's own page for
// them, in place of Firebase's plain one. The server only hands over the public web config; the browser does the rest
// (app/components/auth-action.tsx), and nothing is done with the link's one-time code until a button is pressed.

type Props = { searchParams: Promise<Record<string, string | string[] | undefined>> };
const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) || "";

// The address carries a one-time code: not for search engines.
export const metadata: Metadata = { title: "chow · Your account", robots: { index: false, follow: false } };

/** What the browser needs to start Firebase's SDK, as GET /api/chow gives it; null where there is none to give. */
async function firebaseConfig(): Promise<FirebaseClientConfig | null> {
  // firebaseSettings asks where the request came from only to believe a test stand-in (loopback alone).
  try { return firebaseSettings(new Request(((await siteOrigin()) || "https://chow.invalid") + withBase("/auth/action"))); }
  catch { return null; }
}

export default async function AuthActionPage({ searchParams }: Props) {
  const q = await searchParams;
  const firebase = await firebaseConfig();
  return (
    <ErrorBoundary>
      <AuthAction firebase={firebase ?? undefined} mode={one(q.mode)} code={one(q.oobCode)} />
    </ErrorBoundary>
  );
}
