"use client";

import { useState, type ReactNode } from "react";
import type { Bootstrap } from "../lib/types";
import { nearest, readPlace, shortArea } from "../lib/discover";
import { Icon, type IconName } from "./icons";
import { Household, Mascot, Simmer } from "./ui";
import { StatusChip, allListings } from "./discovery";
import { ELIGIBILITY_LABEL, foodStyleLabel, isFoodStyle, peopleFor } from "./kit";
import ProfileForm from "./profile-form";

const HOW: { icon: IconName; pop?: boolean; title: string; text: string }[] = [
  { icon: "map", pop: true, title: "Find your table", text: "Groups show up as soft patches on the map. Exact addresses stay private until you’re in." },
  { icon: "mail", title: "Ask to join", text: "Say hello. A host says yes, and the week, the menu and the chat open up." },
  { icon: "bowl", title: "Grab a night", text: "Cook one night for everyone. The others eat at your table or pick up a plate." },
  { icon: "people", title: "Just you, or two of you", text: "One account can book for you alone, or for you and your partner, each with their own food notes." },
  { icon: "ticket", title: "Can’t cook? Grab a spot", text: "Take a paid spot: each night’s share goes to whoever cooks it." },
];

export function HowItWorks() {
  return (
    <>
      <span className="kicker">how it works</span>
      <section className="card" aria-label="How it works">
        {HOW.map((h) => (
          <div key={h.title} className="howrow">
            <span className={h.pop ? "tile pop" : "tile"} aria-hidden="true" style={{ width: 46, height: 46 }}><Icon name={h.icon} size={22} /></span>
            <div className="col grow"><span className="h2">{h.title}</span><span className="sub">{h.text}</span></div>
          </div>
        ))}
      </section>
    </>
  );
}

export function Landing({ data, onFind, onSignIn, onCreate, onOpenListing, onInviteCode }: {
  data: Bootstrap; onFind: () => void; onSignIn: () => void; onCreate: () => void; onOpenListing: (id: string) => void; onInviteCode: () => void;
}) {
  // The place the map was last taken to on this device: the real groups nearest it come first. Never a practice group.
  const [place] = useState(() => readPlace(typeof localStorage === "undefined" ? undefined : localStorage));
  const near = nearest(allListings(data), place, 3);
  const where = place ? (place.label === "Near you" ? "you" : shortArea(place.label)) : "";
  return (
    <>
      <section className="hello">
        <Mascot size={112} />
        <span className="kicker">welcome to chow</span>
        <h1 className="h1 big">Cook one night. Eat all week.</h1>
        <p className="sub">Join a dinner group near you, or start one with friends and neighbours. Each week a few people cook one night each for everyone. Grab your plate to go, or stay and eat together.</p>
        <button type="button" className="btn primary wide" onClick={onFind}><Icon name="map" size={18} /> Find a group nearby</button>
        <button type="button" className="btn soft wide" onClick={onCreate}><Icon name="home" size={18} /> Start a group</button>
        <div className="wrap">
          <button type="button" className="btn ghost mini" onClick={onSignIn}>Sign in or create an account</button>
          <button type="button" className="btn ghost mini" onClick={onInviteCode}>Have an invite link?</button>
        </div>
      </section>
      {near.length === 0 && (
        <section className="card empty" aria-label="No groups yet">
          <Simmer size={56} />
          <span className="h2">{where ? `No groups near ${where} yet` : "No groups on the map yet"}</span>
          <span className="sub">Start one; it takes two minutes. Neighbours find it on the map, or come by your invite link.</span>
          <button type="button" className="btn primary mini" onClick={onCreate}>Start a group</button>
        </section>
      )}
      {near.length > 0 && (
        <section className="card" aria-labelledby="near-h">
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
      <HowItWorks />
    </>
  );
}

export function Welcome({ data, save, footer }: { data: Bootstrap; save: (fields: Record<string, unknown>) => Promise<void>; footer?: ReactNode }) {
  return (
    <>
      <section className="hello">
        <Mascot size={96} />
        <span className="kicker">nice to meet you</span>
        <h1 className="h1">Who’s eating at your table?</h1>
        <p className="sub">
          {data.inviteGroup ? `Tell us who’s coming, then you can ask to join ${data.inviteGroup.name}.` : "Tell us who’s coming. Hosts and cooks see these names and food notes. You can change them later."}
        </p>
      </section>
      <section className="card stitch">
        <ProfileForm profile={null} hasGroups={data.groups.length > 0} userName={data.user?.name ?? ""} save={save} />
      </section>
      {footer}
    </>
  );
}
