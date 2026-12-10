import type { Metadata } from "next";
import { notFound } from "next/navigation";
import type { CSSProperties } from "react";
import { HomeKitchenFacts } from "../../components/home-kitchen-facts";
import HotspotMap from "../../components/hotspot-map";
import { Icon } from "../../components/icons";
import { ReportGroup } from "../../components/report";
import { Household } from "../../components/ui";
import { withBase } from "../../lib/base-path";
import { isCaHomeKitchen } from "../../lib/home-kitchen";
import { listingFor, listingMetadata, siteOrigin } from "../../lib/listing-page";
import { ELIGIBILITY_LABEL, eligibilityText, foodStyleLabel, foodStyleText, joinAnd, money, nightLongNames, plural } from "../../lib/words";

// A group's own page, to share: what the Find screen shows of it (publicGroup), rendered on the server with Open
// Graph tags, so an invite link or /g/<id> pasted into a chat unfurls as the group. A listed group's page is open to
// anyone; an unlisted one's needs the invite code in the link. "Open in chow" carries on into the app.

type Props = { params: Promise<{ id: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> };
const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) || "";
/** The phone frame's palette for the page, as chow-client.tsx sets it: the group's colour as the world and accent. */
const frameVars = (color: string): CSSProperties => {
  const c = /^[a-z]+$/.test(color) ? color : "yolk";
  return { "--w-deep": `var(--${c})`, "--w-soft": `var(--${c}-soft)`, "--w-edge": `var(--${c}-edge)`, "--accent": `var(--${c})`, "--accent-soft": `var(--${c}-soft)`, "--accent-edge": `var(--${c}-edge)` } as CSSProperties;
};

export async function generateMetadata({ params, searchParams }: Props): Promise<Metadata> {
  const { id } = await params;
  const invite = one((await searchParams).invite);
  const g = await listingFor(id, invite);
  if (!g) return { title: "chow · Group not found", robots: { index: false, follow: false } };
  return listingMetadata(g, await siteOrigin(), withBase(`/g/${g.id}`) + (invite ? `?invite=${encodeURIComponent(invite)}` : ""));
}

export default async function GroupPage({ params, searchParams }: Props) {
  const { id } = await params;
  const invite = one((await searchParams).invite);
  const g = await listingFor(id, invite);
  if (!g) notFound();
  const open = withBase("/") + (invite ? `?invite=${encodeURIComponent(invite)}` : `?g=${encodeURIComponent(g.id)}`);
  const nights = nightLongNames(g.nights);
  const people = g.eligibility === "singles" ? 1 : g.eligibility === "couples" ? 2 : 3;
  return (
    <div id="chow-root" style={{ height: "100dvh" }}>
      <div className="stage">
        <div className="phone" style={frameVars(g.color)}>
          <main className="scr noTab">
            <section className="hello">
              <Household people={people} color={g.color} size={72} />
              <span className="kicker">around {g.area}</span>
              <h1 className="h1 big">{g.name}</h1>
              {g.description && <p className="sub">{g.description}</p>}
              <a className="btn primary wide" href={open}>Open in chow</a>
            </section>
            <section className="card" aria-label="About this group">
              <ul className="facts">
                <li><Icon name="people" size={16} stroke={2.3} /><span><b>{ELIGIBILITY_LABEL[g.eligibility]}.</b> {eligibilityText(g.eligibility)}</span></li>
                <li><Icon name="bowl" size={16} stroke={2.3} /><span>Dinner on {joinAnd(nights) || "nights to be set"}.</span></li>
                <li><Icon name="plate" size={16} stroke={2.3} /><span><b>{foodStyleLabel(g.foodStyle)}.</b> {foodStyleText(g.foodStyle)}</span></li>
                <li><Icon name="ticket" size={16} stroke={2.3} /><span>{g.weeklyPrice ? `A paid spot is up to ${money(g.weeklyPrice, g.currency)} a week each, each night’s share going to whoever cooks it. Cooks are in for every dinner without one.` : "Spots are free: anyone not cooking still eats."}</span></li>
                <li><Icon name="home" size={16} stroke={2.3} /><span>{plural(g.householdCount, "household")} · {g.memberCount} of {g.maxDiners} places taken{g.accepting ? "" : " · not taking requests right now"}</span></li>
                <li><Icon name="lock" size={16} stroke={2.3} /><span>Exact addresses, the menu and the chat open up once a host approves you.</span></li>
                {/* A paid group cooking in California: what the law asks a listing to say (see app/lib/home-kitchen.ts). */}
                <HomeKitchenFacts group={g} />
              </ul>
            </section>
            {g.locations.length > 0 && (
              <HotspotMap still height={180} selectedId={g.id} label={`Rough area of ${g.name}`}
                groups={[{ id: g.id, name: g.name, color: g.color, locations: g.locations }]} />
            )}
            <p className="tiny center">chow: cook one night, eat all week. <a href={withBase("/")}>Find a group near you</a>.</p>
            {/* Something wrong with what this page says goes to whoever runs chow, from anyone signed in (see ReportGroup). */}
            <ReportGroup groupId={g.id} {...(invite ? { invite } : {})} foodSafety={isCaHomeKitchen(g)} />
          </main>
        </div>
      </div>
    </div>
  );
}
