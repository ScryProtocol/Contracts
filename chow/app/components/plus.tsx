"use client";

import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import { goPlus, stashPlusThen, type PlusThen } from "../lib/client";
import { isSample } from "../lib/discover";
import { OWNER_SPOT, PLUS_SPOT } from "../lib/plus-spots";
import { HOST_MEMBERS, PLUS_PLAN, TIER_NAME, covers } from "../lib/plus-tiers";
import type { GroupState, PlusTier, PlusView } from "../lib/types";
import { Icon } from "./icons";
import { failure } from "./kit";

// chow+ and chow host on the screens (see app/lib/plus.ts), where the deployment offers them: chow+ is a person's own,
// for planning dinners with AI; chow host is a group owner's, for running paid spots in the groups they own, and the
// members of those groups pay chow nothing. In the household sheet: a row for each saying who it is for or where the
// account stands, and one button that goes straight to Stripe's own page, Checkout to start or its portal to look
// after what's there. No step in between: nothing is paid until Stripe's page says so, and leaving it changes nothing.
// And wherever one of them is needed, the button that would do the thing gives way to one line and that same button
// (see PlusGate): planning a recipe, which needs the account's own chow+, and running paid spots, which needs the chow
// host of the group's owner (see app/lib/plus-spots.ts). Only the owner is ever shown the way to chow host: everyone
// else in the group is told it is the owner's to get, and offered nothing (see SpotsOff). The server refuses all the
// same; this only says so first.

const PlusContext = createContext<PlusView | undefined>(undefined);
/** The signed-in account's chow+ or chow host, for every screen beneath (see Bootstrap.plus): nothing where neither is offered. */
export const PlusProvider = PlusContext.Provider;
/** Where the account stands as the app last loaded it, or nothing where the deployment offers neither. */
export function usePlus() {
  return useContext(PlusContext);
}
/** Which of the two the account is on, or null. */
const tierOn = (plus: PlusView | undefined): PlusTier | null => (plus?.active && plus.tier ? plus.tier : null);
/**
 * Whether planning a recipe with AI waits on chow+ for this account: offered here (so recipes can be planned at all),
 * and the account on neither chow+ nor chow host. Never outside a provider, so a screen on its own plans as it always did.
 */
export function usePlanLock(): boolean {
  const plus = useContext(PlusContext);
  return !!plus?.planning && !covers(tierOn(plus), "plus");
}
/**
 * Whether this account, as a group's owner, would be refused a price on its spots: chow host is offered here and it isn't
 * on it. Never outside a provider. The group form asks, for the group being made or one of the account's own.
 */
export function useOwnerLock(): boolean {
  const plus = useContext(PlusContext);
  return !!plus && !covers(tierOn(plus), "plusplus");
}
/** Whose it is to get chow host where paid spots wait on it: the group's "owner", or everyone else, who can only "wait". "" where nothing waits. */
export type SpotLock = "" | "owner" | "wait";
/**
 * Whether taking a paid spot in `group` waits on its owner's chow host, as the server said when it was loaded (see
 * GroupState.paidSpotsOff), and whose it is to get: the owner's, when `userId` is theirs. Never in a practice group,
 * which runs on the device and never reaches the server. A listing names no owner: whoever reads one isn't in the
 * group yet, so can only wait.
 */
export function spotLock(group: Pick<GroupState, "id"> & { ownerId?: string; paidSpotsOff?: true }, userId?: string): SpotLock {
  if (!group.paidSpotsOff || isSample(group.id)) return "";
  return !!userId && group.ownerId === userId ? "owner" : "wait";
}

/** "3 March": the day what's paid for runs to. */
const day = (at: number) => new Date(at).toLocaleDateString("en-GB", { day: "numeric", month: "long" });

/** Where an account on one of the two stands, in one line. A payment that didn't go through comes first: it is the one to act on. */
export function plusLine(plus: PlusView): string {
  const name = TIER_NAME[tierOn(plus) ?? "plus"];
  if (plus.due) return "Your last payment didn’t go through.";
  if (plus.ending && plus.ends) return `${name} until ${day(plus.ends)}.`;
  return `You’re on ${name}. Thank you.`;
}
/**
 * Who `tier` is for and what it does, in one line, to an account that isn't on it: chow+ is theirs alone; chow host is
 * for the groups they own, whose members pay chow nothing. chow host gives chow+ too, where there is any to give.
 */
export function tierPitch(tier: PlusTier, plus: PlusView): string {
  if (tier === "plus") return "For you: plan dinners with AI.";
  return `For groups you own: run paid spots. ${HOST_MEMBERS}${plus.planning ? " Includes chow+." : ""}`;
}
/** "3 March", the day an owner's chow host is set to stop on rather than renew: when the ongoing spots started under it pause. "" while it carries on. */
export const plusEnds = (plus: PlusView | undefined): string => (tierOn(plus) === "plusplus" && plus?.ending && plus.ends ? day(plus.ends) : "");

/**
 * Off to Stripe at one press, busy until the browser has left; what went wrong is said beside it. `tier`: which of the
 * two Checkout is for. `then`: the choice being made, kept for the way back from Checkout (see stashPlusThen); a press
 * without one drops whatever was kept, so only the choice that led to paying is ever finished. `children` sit beside
 * the button.
 */
export function PlusButton({ action, tier = "plus", then, wide, children }: { action: "checkout" | "portal"; tier?: PlusTier; then?: PlusThen; wide?: boolean; children?: ReactNode }) {
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  // Come back with the browser's own Back, the page can be shown again just as it was left: not still busy.
  useEffect(() => {
    const shown = () => setBusy(false);
    window.addEventListener("pageshow", shown);
    return () => window.removeEventListener("pageshow", shown);
  }, []);
  async function go() {
    if (busy) return;
    setBusy(true);
    setErr("");
    stashPlusThen(then);
    try { await (action === "checkout" ? goPlus(action, tier) : goPlus(action)); }
    catch (e) {
      setErr(failure(e, action === "checkout" ? "Couldn’t open Stripe’s checkout. Please try again." : "Couldn’t open Stripe’s page. Please try again."));
      setBusy(false);
    }
  }
  const size = wide ? "wide" : "mini";
  return (
    <>
      <div className={wide ? "col" : "wrap"} style={wide ? { gap: 10 } : undefined}>
        <button type="button" className={action === "checkout" ? `btn primary ${size}` : `btn soft ${size}`} disabled={busy} onClick={() => void go()}>
          {busy ? "Off to Stripe…" : action === "checkout" ? `Get ${TIER_NAME[tier]}` : "Manage"}
        </button>
        {children}
      </div>
      {err && <p className="err" role="alert">{err}</p>}
    </>
  );
}

/**
 * The mark of chow+ and chow host, beside every word said of them: a yolk coin, the same in every world as a dinner's
 * star is, with a plus on it for chow+ and for chow host the crown a group's owner wears in its list of people, as it
 * is theirs to get. `off`: stitched and empty, for an account that isn't on it. Decorative.
 */
export function PlusMark({ tier, off }: { tier: PlusTier; off?: boolean }) {
  return (
    <span className={off ? "plus-mark off" : "plus-mark"} data-tier={tier} aria-hidden="true">
      {tier === "plus" ? <Icon name="plus" size={12} stroke={3.4} /> : <Icon name="crown" size={12} stroke={2.6} />}
    </span>
  );
}
/** One line about chow+ or chow host, led by the mark of the one it is about. */
export function PlusNote({ tier, children }: { tier: PlusTier; children: ReactNode }) {
  return <p className="plus-note"><PlusMark tier={tier} />{children}</p>;
}

/**
 * In the place of a button that needs `tier`, for an account that could get it and hasn't: why, in one line, and the
 * way to get it, as one block. chow+ where a recipe would be planned; chow host for a group's owner, where a paid spot
 * would be taken or priced. One press goes to Checkout, and for chow host paying finishes the tap: `then` is saved for
 * them as they come back (see app/chow-client.tsx). `wide`: as wide as the button it stands in for. `children`: what
 * sat beside that button, and still does.
 */
export function PlusGate({ tier, then, wide, children }: { tier: PlusTier; then?: PlusThen; wide?: boolean; children?: ReactNode }) {
  return (
    <div className="plus-gate">
      <PlusNote tier={tier}>{tier === "plus" ? PLUS_PLAN : PLUS_SPOT}</PlusNote>
      <PlusButton action="checkout" tier={tier} then={then} wide={wide}>{children}</PlusButton>
    </div>
  );
}
/**
 * In the place of a button that would take a paid spot, for anyone but the group's owner while its paid spots are off
 * (see spotLock): why, in one line, and nothing to buy, as chow host is the owner's to get and theirs alone. `children`:
 * what sat beside that button, and still does.
 */
export function SpotsOff({ wide, children }: { wide?: boolean; children?: ReactNode }) {
  return (
    <div className="plus-gate">
      <PlusNote tier="plusplus">{OWNER_SPOT}</PlusNote>
      {children && <div className={wide ? "col" : "wrap"} style={wide ? { gap: 10 } : undefined}>{children}</div>}
    </div>
  );
}
/** Whichever of the two stands in for a button that would take a paid spot (see spotLock): the way to chow host for the group's owner, one line for everyone else. */
export function SpotGate({ lock, then, wide, children }: { lock: Exclude<SpotLock, "">; then?: PlusThen; wide?: boolean; children?: ReactNode }) {
  return lock === "owner" ? <PlusGate tier="plusplus" then={then} wide={wide}>{children}</PlusGate> : <SpotsOff wide={wide}>{children}</SpotsOff>;
}

/**
 * The household sheet's section for chow+ and chow host, between this device and the account. A row each: its mark and
 * name, one button, and one line under them: for the one the account is on, where it stands and the way to Stripe's
 * portal; for what it could move to, who that is for and the way to Checkout. An account on chow host has everything,
 * so is shown that alone; chow+ is only offered where recipes can be planned (see PlusView.planning).
 */
export function PlusCare({ plus }: { plus: PlusView }) {
  const on = tierOn(plus);
  const tiers: PlusTier[] = on === "plusplus" ? ["plusplus"] : on === "plus" || plus.planning ? ["plus", "plusplus"] : ["plusplus"];
  return (
    <section className="well plus-care" aria-label={tiers.map((tier) => TIER_NAME[tier]).join(" and ")}>
      {tiers.map((tier) => (
        <PlusTierRow key={tier} tier={tier} plus={plus} on={on === tier} />
      ))}
    </section>
  );
}
function PlusTierRow({ tier, plus, on }: { tier: PlusTier; plus: PlusView; on: boolean }) {
  return (
    <div className="plus-tier">
      <span className="kicker"><PlusMark tier={tier} off={!on} />{TIER_NAME[tier]}</span>
      <p className={on && plus.due ? "tiny warn" : "tiny"}>{on ? plusLine(plus) : tierPitch(tier, plus)}</p>
      <PlusButton action={on ? "portal" : "checkout"} tier={tier} />
    </div>
  );
}
