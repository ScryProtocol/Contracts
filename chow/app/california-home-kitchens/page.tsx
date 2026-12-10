import type { Metadata } from "next";
import { Icon } from "../components/icons";
import { LegalLinks } from "../components/legal";
import { withBase } from "../lib/base-path";
import { CDPH, HK_DISCLOSURE, HK_LIMITS, HK_REPORT_REASON, HK_STATEMENT } from "../lib/home-kitchen";

// What California asks a site that lists home kitchens to post (an "internet food service intermediary", Health &
// Safety Code §114367.6; see app/lib/home-kitchen.ts), on one page anyone can read without signing in or joining a
// group: what a permit asks, chow's fees, its insurance, how to complain about food safety, what chow tells health
// agencies, and what it never does. The landing page links here, and so does every California group's info card,
// which says the same of that one group. Static: nothing here is read from the database or the request.

const TITLE = "California home kitchens · chow";
const ABOUT = "What chow posts for home kitchens in California: permits, fees, insurance, food safety complaints and delivery.";
export const metadata: Metadata = { title: TITLE, description: ABOUT, openGraph: { title: TITLE, description: ABOUT, siteName: "chow", type: "website" } };

const out = { target: "_blank", rel: "noreferrer" } as const;
const sales = `$${HK_LIMITS.salesPerYear.toLocaleString("en-US")}`;

export default function CaliforniaHomeKitchens() {
  return (
    <div id="chow-root" style={{ height: "100dvh" }}>
      <div className="stage">
        <div className="phone">
          <main className="scr noTab">
            <section className="hello">
              <span className="kicker">california</span>
              <h1 className="h1 big">Home kitchens on chow</h1>
              <p className="sub">In California, chow treats a dinner group with paid spots as a home kitchen (a “microenterprise home kitchen operation”). This is what state law has chow post about them. It applies to those groups only.</p>
            </section>

            <section className="card" aria-labelledby="hk-permit">
              <h2 className="kicker" id="hk-permit">a permit comes first</h2>
              <ul className="facts">
                <li><Icon name="home" size={16} stroke={2.3} /><span>A home kitchen needs a permit from its county or city health agency before it sells a meal. Not every county gives them, so ask yours first.</span></li>
                <li><Icon name="check" size={16} stroke={2.3} /><span>The agency inspects the kitchen, and the cook passes a food safety manager exam. Anyone else who handles the food holds a food handler card.</span></li>
                <li><Icon name="clock" size={16} stroke={2.3} /><span>Food is made, cooked and served the same day: eaten there, picked up, or brought over by the cook’s own household or staff.</span></li>
                <li><Icon name="plate" size={16} stroke={2.3} /><span>{`For ${HK_LIMITS.year}, a permit allows up to ${HK_LIMITS.mealsPerDay} meals a day, ${HK_LIMITS.mealsPerWeek} a week and ${sales} in sales a year. A local agency can set the meals lower.`}</span></li>
                <li><Icon name="info" size={16} stroke={2.3} /><span>The state’s own pages: <a href={CDPH.permits} {...out}>permit requirements</a>, <a href={CDPH.homeKitchens} {...out}>home kitchens</a> and <a href={CDPH.platforms} {...out}>what sites like chow owe</a>, from the California Department of Public Health (CDPH).</span></li>
              </ul>
            </section>

            <section className="card" aria-labelledby="hk-shown">
              <h2 className="kicker" id="hk-shown">on every california group</h2>
              <ul className="facts">
                <li><Icon name="home" size={16} stroke={2.3} /><span><b>{HK_STATEMENT}.</b> Each one says so, with its permit number and the agency that issued it once its hosts post them, in a field of their own in group settings.</span></li>
                <li><Icon name="x" size={16} stroke={2.3} /><span>None is called “catering”: chow doesn’t take the word in a California group’s name, description or menus.</span></li>
              </ul>
            </section>

            <section className="card" aria-labelledby="hk-fees">
              <h2 className="kicker" id="hk-fees">fees and insurance</h2>
              <ul className="facts">
                <li><Icon name="coin" size={16} stroke={2.3} /><span><b>chow’s fees: $0.</b> chow charges nothing to list, run, cook for or eat with one of these groups: no listing fee, no commission, and no chow host subscription for its paid spots, which other paid groups’ owners need. Planning recipes with AI is apart from any group: an optional subscription of a person’s own (chow+).</span></li>
                <li><Icon name="lock" size={16} stroke={2.3} /><span>{HK_DISCLOSURE}</span></li>
              </ul>
            </section>

            <section className="card" aria-labelledby="hk-safety">
              <h2 className="kicker" id="hk-safety">food safety or hygiene complaints</h2>
              <ul className="facts">
                <li><Icon name="flag" size={16} stroke={2.3} /><span><b>Tell chow.</b> {`Open the group in chow, press “Report this group” and choose “${HK_REPORT_REASON}”. It goes to the people who run chow, and nobody in the group is told.`}</span></li>
                <li><Icon name="globe" size={16} stroke={2.3} /><span><b>Tell the state.</b> <a href={CDPH.complaint} {...out}>CDPH’s consumer complaint page</a>, or your county’s environmental health agency.</span></li>
                <li><Icon name="mail" size={16} stroke={2.3} /><span><b>What the law has chow pass on.</b> After three unrelated food safety or hygiene complaints about one kitchen in a calendar year: its name and permit number, to the agency that issued the permit, within two weeks. And if that agency tells chow of a serious complaint: who bought food there that day. Hosts agree to this before they post a permit (§114367.6).</span></li>
              </ul>
            </section>

            <p className="tiny center">chow is run by Betterrr, Inc. <LegalLinks /> · <a href={withBase("/")}>Back to chow</a></p>
          </main>
        </div>
      </div>
    </div>
  );
}
