"use client";

import { useId, useState, type FormEvent } from "react";
import { authRequest, deleteAccount, exportUrl } from "../lib/auth-client";
import type { NotifyLevel } from "../lib/types";
import { Icon } from "./icons";
import { failure } from "./kit";

const LEVEL_NOTE: Record<NotifyLevel, string> = {
  all: "Email about everything in your groups.",
  some: "Email about requests and bookings only.",
  none: "No more email from chow.",
};

/**
 * The account itself, under the household: a copy of everything Chow holds about it, and deleting it. Deleting asks
 * for the password, leaves every group by the usual rules, and holds an owner until their groups are handed over or
 * closed (see DELETE /api/auth); the server's reason shows here when something holds it.
 */
export function AccountCare({ ownsGroups, notify, onDeleted }: { ownsGroups: boolean; notify: NotifyLevel; onDeleted: () => void }) {
  const uid = useId();
  const [level, setLevel] = useState<NotifyLevel>(notify);
  const [levelBusy, setLevelBusy] = useState(false);
  const [levelNote, setLevelNote] = useState("");
  const [open, setOpen] = useState(false);

  // What the account wants email about: saved on the account, so it holds on every device (see app/lib/notify.ts).
  async function changeLevel(next: NotifyLevel) {
    const before = level;
    setLevel(next);
    setLevelBusy(true);
    setLevelNote("");
    try {
      await authRequest("notify", { notify: next });
      setLevelNote(LEVEL_NOTE[next]);
    } catch (e) {
      setLevel(before);
      setLevelNote(failure(e, "That didn’t save. Please try again."));
    } finally {
      setLevelBusy(false);
    }
  }
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function remove(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy || !password) return;
    setBusy(true);
    setError("");
    try {
      await deleteAccount(password);
      onDeleted();
    } catch (e) {
      setError(failure(e, "Couldn’t delete your account. Please try again."));
      setBusy(false);
    }
  }

  return (
    <section className="well col" style={{ gap: 10 }} aria-label="Your account">
      <span className="kicker">your account</span>
      <div className="field">
        <label className="tiny" htmlFor={`${uid}-notify`}>Email me about</label>
        <select id={`${uid}-notify`} className="input" value={level} disabled={levelBusy} onChange={(e) => void changeLevel(e.target.value as NotifyLevel)} aria-describedby={`${uid}-notify-note`}>
          <option value="all">Everything in my groups</option>
          <option value="some">Requests and bookings only</option>
          <option value="none">Nothing</option>
        </select>
        <span className="tiny" id={`${uid}-notify-note`} aria-live="polite">{levelNote || "Requests to join and answers to yours, bookings, nights given up, offers and asks, nudges, and new messages gathered up. Every email has a link to change this."}</span>
      </div>
      <p className="tiny">Everything Chow holds about you, as one file: your household, your groups as you see them, your messages and your recipes.</p>
      <div className="wrap">
        <a className="btn soft mini" href={exportUrl()} download><Icon name="copy" size={15} stroke={2.3} /> Download your data</a>
        {!open && <button type="button" className="btn ghost mini" onClick={() => setOpen(true)}>Delete account</button>}
      </div>
      {open && (
        <form className="col" style={{ gap: 10 }} onSubmit={remove} aria-busy={busy}>
          <p className="tiny warn">
            {ownsGroups
              ? "You own a group. Hand it over to a host, or close it, from People first; then your account can go."
              : "Your account, household, saved recipes and sign-ins go for good. You leave every group by the usual rules: nights handed over, money settled, owed nights made up. What happened in each group stays as history."}
          </p>
          <div className="field">
            <label className="tiny" htmlFor={`${uid}-pw`}>Your password, to be sure</label>
            <input id={`${uid}-pw`} className="input" type="password" autoComplete="current-password" value={password} disabled={busy}
              onChange={(e) => { setPassword(e.target.value); setError(""); }} />
          </div>
          <div className="wrap">
            <button type="submit" className="btn primary mini" disabled={busy || !password}>{busy ? "Deleting…" : "Delete my account"}</button>
            <button type="button" className="btn soft mini" disabled={busy} onClick={() => { setOpen(false); setPassword(""); setError(""); }}>Cancel</button>
          </div>
          {error && <p className="err" role="alert">{error}</p>}
        </form>
      )}
    </section>
  );
}
