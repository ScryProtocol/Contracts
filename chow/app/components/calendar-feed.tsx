"use client";

import { Icon } from "./icons";
import { useToast } from "./ui";
import { copyText, useOrigin } from "./kit";

/**
 * Your calendar feed, in People: subscribe once, and every dinner you cook or book, in every group, shows up in your
 * own calendar and keeps up as plans change. The link is the account's alone (see Bootstrap.calendar).
 */
export function FeedCard({ path }: { path: string }) {
  const notify = useToast();
  const origin = useOrigin();
  const url = origin ? origin + path : "";
  // webcal: a calendar app opens a subscription straight from the link; otherwise the copied link goes into
  // "add a calendar from a URL".
  const webcal = url.replace(/^https?:\/\//, "webcal://");
  async function copy() {
    notify((await copyText(url)) ? "Calendar link copied. Add it to your calendar app as a subscription." : "Couldn’t copy here. Try the Subscribe button instead.");
  }
  if (!url) return null;
  return (
    <section className="card stitch feed" aria-labelledby="feed-h">
      <div className="row" style={{ alignItems: "flex-start" }}>
        <span className="tile feed-badge" aria-hidden="true"><Icon name="calAdd" size={22} /></span>
        <div className="col grow" style={{ gap: 2 }}>
          <span className="kicker" id="feed-h">your calendar</span>
          <span className="h2">Every dinner, in your calendar</span>
          <span className="sub">Subscribe once, and every dinner you cook or book, in every group, shows up on its own and keeps up as plans change.</span>
        </div>
      </div>
      <div className="btn-row">
        <a className="btn primary" href={webcal}><Icon name="calAdd" size={16} stroke={2.3} /> Subscribe</a>
        <button type="button" className="btn soft" onClick={() => void copy()}><Icon name="copy" size={16} stroke={2.3} /> Copy link</button>
      </div>
      <p className="tiny">Works with Apple, Google and Outlook calendars: add a calendar from a link. The link is yours alone, so share it with nobody; changing your password makes a new one.</p>
    </section>
  );
}

export default FeedCard;
