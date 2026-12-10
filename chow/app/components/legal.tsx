import type { ReactNode } from "react";
import { withBase } from "../lib/base-path";
import { HK_PATH } from "../lib/home-kitchen";
import { LEGAL_COMPANY, LEGAL_UPDATED, PRIVACY_PATH, TERMS_PATH } from "../lib/legal";

// What chow's terms of service and its privacy policy share (app/terms, app/privacy): the frame, a section, and the
// line of links that leads to them from the landing page, the sign-up form and the household sheet. No state and
// nothing of the browser's, so the pages render on the server and the screens use the links as they are.

const fresh = { target: "_blank", rel: "noreferrer" } as const;

/**
 * "Terms · Privacy", and the California page with `california`. With `apart` each opens in a tab of its own: for a
 * place someone is in the middle of something (a half-filled form, an open sheet) that following a link would lose.
 */
export function LegalLinks({ california = false, apart = false }: { california?: boolean; apart?: boolean }) {
  const tab = apart ? fresh : {};
  return (
    <>
      <a href={withBase(TERMS_PATH)} {...tab}>Terms</a> · <a href={withBase(PRIVACY_PATH)} {...tab}>Privacy</a>
      {california && <> · <a href={withBase(HK_PATH)} {...tab}>California home kitchens</a></>}
    </>
  );
}

/** One page of the two: its title under the date it last changed, what it is in a sentence, its sections, and the way to the other. */
export function LegalPage({ title, lead, other, children }: { title: string; lead: ReactNode; other: { href: string; label: string }; children: ReactNode }) {
  return (
    <div id="chow-root" style={{ height: "100dvh" }}>
      <div className="stage">
        <div className="phone reading">
          <main className="scr noTab legal">
            <section className="hello">
              <span className="kicker">last updated {LEGAL_UPDATED}</span>
              <h1 className="h1 big">{title}</h1>
              <p className="sub">{lead}</p>
            </section>
            {children}
            <p className="tiny center">
              chow is run by {LEGAL_COMPANY} <a href={withBase(other.href)}>{other.label}</a> · <a href={withBase(HK_PATH)}>California home kitchens</a> · <a href={withBase("/")}>Back to chow</a>
            </p>
          </main>
        </div>
      </div>
    </div>
  );
}

/** A section of a page: a card under its own heading, which `id` ties to it (and lets a link land on it). */
export function LegalSection({ id, title, children }: { id: string; title: string; children: ReactNode }) {
  return (
    <section className="card" id={id} aria-labelledby={`${id}-h`}>
      <h2 className="kicker" id={`${id}-h`}>{title}</h2>
      {children}
    </section>
  );
}
