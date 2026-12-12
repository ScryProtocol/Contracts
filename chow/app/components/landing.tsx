"use client";

import { useState, type ReactNode } from "react";
import type { Bootstrap } from "../lib/types";
import { deviceStorage, nearest, readPlace, shortArea } from "../lib/discover";
import { withBase } from "../lib/base-path";
import { Icon } from "./icons";
import { LegalLinks } from "./legal";
import { Household, Mascot, Simmer } from "./ui";
import { StatusChip, allListings } from "./discovery";
import { ELIGIBILITY_LABEL, foodStyleLabel, isFoodStyle, peopleFor } from "./kit";
import ProfileForm from "./profile-form";

const HOW = [
  { icon: "map", title: "Join a dinner group", text: "Ask to join a group nearby or invite friends to start one with you." },
  { icon: "bowl", title: "Take turns cooking", text: "Pick a night to cook for everyone. Some groups also offer paid spots." },
  { icon: "people", title: "Enjoy dinner together", text: "Book a plate for one or two. Pull up a chair or pick up dinner to go." },
] as const;

export function HowItWorks() {
  return (
    <section className="how" aria-labelledby="how-title">
      <h2 id="how-title" tabIndex={-1}>How it works</h2>
      <ol className="steps">
        {HOW.map((step) => (
          <li key={step.icon}>
            <span className="step-icon"><Icon name={step.icon} size={36} stroke={1.9} /></span>
            <div><h3>{step.title}</h3><p>{step.text}</p></div>
          </li>
        ))}
      </ol>
    </section>
  );
}

export function Landing({ data, onFind, onSignIn, onCreate, onOpenListing, onInviteCode }: {
  data: Bootstrap; onFind: () => void; onSignIn: () => void; onCreate: () => void; onOpenListing: (id: string) => void; onInviteCode: () => void;
}) {
  // The place the map was last taken to on this device: the real groups nearest it come first. Never a practice group.
  const [place] = useState(() => readPlace(deviceStorage()));
  const near = nearest(allListings(data), place, 3);
  const where = place ? (place.label === "Near you" ? "you" : shortArea(place.label)) : "";
  return (
    <>
      <header className="front-nav">
        <span className="wordmark"><Simmer size={59} />chow</span>
        <a href="#how-title">How it works</a>
        <button type="button" className="front-invite" onClick={onInviteCode}>
          <Icon name="mail" size={20} /> <span>Have an invite<span className="front-long"> link</span>?</span>
        </button>
        <button type="button" className="btn front-login" aria-label="Sign in or create an account" onClick={onSignIn}>Sign in</button>
      </header>
      <section className="front-intro">
        <img src={withBase("/dinner-together.webp")} className="front-art" alt="" width="1536" height="1024" fetchPriority="high" />
        <div className="front-copy">
          <h1>Cook one night. <span>Eat all week.
            <svg viewBox="0 0 360 17" preserveAspectRatio="none" aria-hidden="true">
              <path fill="currentColor" d="M1 14Q76 -6 296 4 C340 6 385 15 340 13 C255 8 130 7 11 17Z" />
            </svg>
          </span></h1>
          <p>Share home-cooked dinners with neighbours and friends. Take turns cooking, then eat together or pick up a plate to go.</p>
          <div className="front-actions">
            <button type="button" className="btn front-find" onClick={onFind}><Icon name="map" size={21} /> Find a group nearby</button>
            <button type="button" className="btn front-start" onClick={onCreate}><Icon name="plus" size={20} stroke={2.6} /> Start a group</button>
          </div>
        </div>
      </section>
      <HowItWorks />
      {near.length > 0 && (
        <section className="card front-near" aria-labelledby="near-h">
          <div className="spread">
            <span className="kicker" id="near-h">{where ? `groups near ${where}` : "groups on the map"}</span>
            <button type="button" className="btn ghost mini" onClick={onFind}>See the map</button>
          </div>
          <ul className="plain">
            {near.map((g) => (
              <li key={g.id}>
                <button type="button" className="prow rowbtn" aria-haspopup="dialog" onClick={() => onOpenListing(g.id)}>
                  <Household people={peopleFor(g.eligibility)} color={g.color} size={40} />
                  <span className="nm"><b>{g.name}</b><span className="tiny">Around {g.area} · {ELIGIBILITY_LABEL[g.eligibility]}{isFoodStyle(g.foodStyle) ? ` · ${foodStyleLabel(g.foodStyle)}` : ""}</span></span>
                  <StatusChip g={g} data={data} />
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}
      {/* One press from the front door: chow's terms and privacy policy (app/terms, app/privacy), and what California asks a site listing home kitchens to post (app/california-home-kitchens). */}
      <footer className="front-links"><LegalLinks california /></footer>
    </>
  );
}

export function Welcome({ data, save, footer }: { data: Bootstrap; save: (fields: Record<string, unknown>) => Promise<void>; footer?: ReactNode }) {
  return (
    <>
      <section className="hello">
        <Mascot size={68} />
        <span className="kicker">nice to meet you</span>
        <h1 className="h1">Who’s eating at your table?</h1>
        {data.inviteGroup && <p className="sub">{`Then you can ask to join ${data.inviteGroup.name}.`}</p>}
      </section>
      <section className="card stitch">
        <ProfileForm onboarding profile={null} hasGroups={data.groups.length > 0} userName={data.user?.name ?? ""} save={save} />
      </section>
      {footer}
    </>
  );
}
