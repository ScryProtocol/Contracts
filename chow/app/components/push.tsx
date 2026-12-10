"use client";

import { useEffect, useId, useState } from "react";
import { pushAsked, readPush, setPushAsked, testPush, turnOffPush, turnOnPush } from "../lib/push-client";
import type { PushState } from "../lib/push-state";
import { Icon } from "./icons";
import { failure } from "./kit";
import { useToast } from "./ui";

// Notifications on this device (see app/lib/push-client.ts): offered once, after someone's first answer, never on
// arriving (PushOffer, above the group screen); and switched on or off any time from the household sheet's "This
// device" (PushSwitch). The browser's own question only ever opens from a press of the button.

const HOME_SCREEN = "Tap Share, then Add to Home Screen, and open chow from there.";
const NOTE: Partial<Record<PushState, string>> = {
  on: "On for this device.",
  blocked: "This browser is blocking chow’s notifications. Allow them in its site settings.",
  "ios-install": `Notifications need chow on your home screen. ${HOME_SCREEN}`,
  unsupported: "This browser can’t show notifications.",
};

/** Where this device stands, read once it shows (null until then), with a way to set it and a way to read it again. */
function usePushState(key: string | undefined) {
  const [state, setState] = useState<PushState | null>(null);
  const [round, setRound] = useState(0);
  useEffect(() => {
    let live = true;
    readPush(key).then((s) => { if (live) setState(s); }, () => { if (live) setState("unsupported"); });
    return () => { live = false; };
  }, [key, round]);
  return { state, setState, reread: () => setRound((r) => r + 1) };
}

/**
 * The offer, as a card above the group screen: shown by the app shell after this device's first booking answer, or a
 * host's yes. "Not now", or any answer, and it's never offered again (the household sheet still has the switch). An
 * iPhone outside the home screen is told how to get there first; opened from there afterwards, the offer comes once.
 */
export function PushOffer({ pushKey, onCalendar, onClose }: { pushKey?: string; onCalendar: () => void; onClose: () => void }) {
  const notify = useToast();
  const { state } = usePushState(pushKey);
  const [asked] = useState(pushAsked);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  // Sent to the home screen and come back from it: this is the once.
  useEffect(() => { if (state === "off" && asked === "install") setPushAsked("done"); }, [state, asked]);
  const settled = () => { setPushAsked("done"); onClose(); };

  async function turnOn() {
    if (busy || !pushKey) return;
    setBusy(true);
    setError("");
    try {
      // Refused in the browser's own question: they've answered, so the card goes with nothing more said.
      if (await turnOnPush(pushKey) === "on") notify("Notifications are on for this device.");
      settled();
    } catch (e) {
      setError(failure(e, "Couldn’t turn notifications on. Please try again."));
      setBusy(false);
    }
  }

  if (state === "off") return (
    <section className="banner info" aria-label="Notifications">
      <Icon name="bell" size={20} />
      <span><b>Want to hear when dinner needs you?</b> Bookings, asks, nudges and new messages.</span>
      <div className="acts">
        <button type="button" className="btn primary mini" disabled={busy} onClick={() => void turnOn()}>{busy ? "Turning on…" : "Turn on notifications"}</button>
        <button type="button" className="btn soft mini" disabled={busy} onClick={settled}>Not now</button>
        <button type="button" className="linkbtn tiny" onClick={onCalendar}>Every dinner in your calendar</button>
      </div>
      {error && <p className="err" role="alert" style={{ gridColumn: "1 / -1" }}>{error}</p>}
    </section>
  );
  if (state === "ios-install" && asked !== "install") return (
    <section className="banner info" aria-label="Notifications">
      <Icon name="bell" size={20} />
      <span><b>Notifications need chow on your home screen.</b> {HOME_SCREEN}</span>
      <div className="acts">
        <button type="button" className="btn soft mini" onClick={() => { setPushAsked("install"); onClose(); }}>Got it</button>
      </div>
    </section>
  );
  return null;
}

/** The household sheet's switch for this device, with a test to see one arrive. Not shown where the deployment sends none. */
export function PushSwitch({ pushKey }: { pushKey?: string }) {
  const uid = useId();
  const { state, setState, reread } = usePushState(pushKey);
  const [busy, setBusy] = useState<"" | "on" | "off" | "test">("");
  const [note, setNote] = useState("");
  if (state === null || state === "hidden") return null;

  async function toggle(on: boolean) {
    if (busy || !pushKey) return;
    setBusy(on ? "on" : "off");
    setNote("");
    try {
      if (on) {
        const answer = await turnOnPush(pushKey);
        setPushAsked("done");
        // Refused in the browser's own question: blocked from now on, or only put away; the state says which.
        if (answer === "refused") reread();
        else { setState("on"); setNote("On for this device."); }
      } else {
        await turnOffPush();
        setState("off");
        setNote("Off for this device.");
      }
    } catch (e) {
      // The switch goes back to where it was, and says why. A turn-off that failed leaves them coming: where this
      // device stands is read again, never assumed off.
      setNote(failure(e, on ? "Couldn’t turn notifications on. Please try again." : "Couldn’t turn notifications off. Please try again."));
      if (!on) reread();
    } finally {
      setBusy("");
    }
  }
  async function test() {
    if (busy) return;
    setBusy("test");
    setNote("");
    try {
      await testPush();
      setNote("Test sent.");
    } catch (e) {
      if ((e as { gone?: boolean }).gone) setState("off");
      setNote(failure(e, "That didn’t get through. Please try again."));
    } finally {
      setBusy("");
    }
  }

  const usable = state === "on" || state === "off";
  const checked = busy === "on" || (busy !== "off" && state === "on");
  return (
    <div className="col" style={{ gap: 6 }}>
      <label className="switchrow">
        <span className="col">
          <b>Notifications on this device</b>
          <span className="tiny" id={`${uid}-what`}>Bookings, asks, nudges and new messages.</span>
        </span>
        <input type="checkbox" role="switch" checked={checked} disabled={!usable || !!busy} aria-describedby={`${uid}-what ${uid}-note`}
          onChange={(e) => void toggle(e.target.checked)} />
      </label>
      <p className="tiny" id={`${uid}-note`} aria-live="polite">
        {busy === "on" ? "Turning on…" : note || NOTE[state] || ""}
        {state === "on" && busy !== "on" && (
          <> <button type="button" className="linkbtn" disabled={!!busy} onClick={() => void test()}>{busy === "test" ? "Sending…" : "Send a test"}</button></>
        )}
      </p>
    </div>
  );
}
