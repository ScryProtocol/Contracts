import { env } from "cloudflare:workers";
import type { Metadata } from "next";
import { headers } from "next/headers";
import { withBase } from "./base-path";
import { publicGroup } from "./domain";
import { isCaHomeKitchen, kitchenTagline } from "./home-kitchen";
import type { GroupListing, GroupState } from "./types";
import { ELIGIBILITY_LABEL, foodStyleLabel, joinAnd, money, nightNames } from "./words";

// A group's public page (app/g/[id]) and the tags an invite or shared link unfurls with: read on the server, from the
// same projection the Find screen gets (publicGroup), so the HTML never carries more than a listing does.

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const db = () => env.DB as D1Database;

/** A closed group is history, and an unlisted one is its invitees' alone: null unless the link may see it. */
function openTo(g: GroupState, invite: string): GroupListing | null {
  if (g.closed) return null;
  if (!g.listed && !(invite && invite === g.inviteCode)) return null;
  return publicGroup(g);
}
/** The public listing of the group `id` names: a listed group's, or an unlisted one's with its invite code. */
export async function listingFor(id: string, invite = ""): Promise<GroupListing | null> {
  if (!UUID.test(id)) return null;
  const row = await db().prepare("SELECT data FROM groups WHERE id=?").bind(id).first<{ data: string }>();
  return row ? openTo(JSON.parse(row.data) as GroupState, invite) : null;
}
/** The public listing of the group an invite code names, listed or not (by index: see db/schema.ts). */
export async function listingByInvite(invite: string): Promise<GroupListing | null> {
  if (!invite || invite.length > 100) return null;
  const row = await db().prepare("SELECT data FROM groups WHERE invite_code=?").bind(invite).first<{ data: string }>();
  return row ? openTo(JSON.parse(row.data) as GroupState, invite) : null;
}
/** Where this deployment is reached, for absolute links in the tags: the proxy's scheme behind nginx, else the request's. */
export async function siteOrigin(): Promise<string> {
  const h = await headers();
  const host = h.get("host") || "";
  const proto = h.get("x-forwarded-proto") || (/^(127\.0\.0\.1|localhost)(:|$)/.test(host) ? "http" : "https");
  return host ? `${proto}://${host}` : "";
}
/**
 * One line about a group, for a link preview: "Around Peckham · Everyone · Vegetarian · £25 a week each · Dinner on Tue,
 * Wed and Thu". A paid group cooking in California is advertised by its preview, so it ends as the law has a home
 * kitchen's advertising end: "Made in a Home Kitchen", with the permit's number and agency once posted (see
 * kitchenTagline in ./home-kitchen.ts).
 */
export function describe(g: GroupListing): string {
  return [
    `Around ${g.area}`, ELIGIBILITY_LABEL[g.eligibility], foodStyleLabel(g.foodStyle),
    g.weeklyPrice ? `${money(g.weeklyPrice, g.currency)} a week each` : "Free spots",
    `Dinner on ${joinAnd(nightNames(g.nights)) || "nights to be set"}`,
    ...(isCaHomeKitchen(g) ? [kitchenTagline(g.homeKitchen)] : []),
  ].join(" · ");
}
/** What a messenger shows when the link at `path` is pasted. An unlisted group's page is not for search engines. */
export function listingMetadata(g: GroupListing, origin: string, path: string): Metadata {
  const description = describe(g);
  return {
    title: `${g.name} · chow`,
    description,
    openGraph: {
      title: g.name, description, url: origin + path, siteName: "chow", type: "website",
      images: [{ url: origin + withBase("/icons/icon-512.png"), width: 512, height: 512, alt: "Simmer, chow’s stockpot" }],
    },
    twitter: { card: "summary", title: g.name, description },
    ...(g.listed ? {} : { robots: { index: false, follow: false } }),
  };
}
