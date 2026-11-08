import type { Metadata } from "next";
import ChowClient from "./chow-client";
import { ErrorBoundary } from "./components/error-boundary";
import { withBase } from "./lib/base-path";
import { listingByInvite, listingFor, listingMetadata, siteOrigin } from "./lib/listing-page";

type Props = { searchParams: Promise<Record<string, string | string[] | undefined>> };
const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) || "";

/** An invite link, or a shared group link (?g=<id>), pasted into a chat unfurls as the group, by the same tags as its page (app/g/[id]). */
export async function generateMetadata({ searchParams }: Props): Promise<Metadata> {
  const q = await searchParams;
  const invite = one(q.invite), shared = one(q.g);
  const g = invite ? await listingByInvite(invite) : shared ? await listingFor(shared) : null;
  if (!g) return {};
  return listingMetadata(g, await siteOrigin(), withBase("/") + (invite ? `?invite=${encodeURIComponent(invite)}` : `?g=${encodeURIComponent(g.id)}`));
}

export default function Page() {
  return (
    <ErrorBoundary>
      <ChowClient />
    </ErrorBoundary>
  );
}
