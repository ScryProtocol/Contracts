"use client";

import { useId, useState, type FormEvent } from "react";
import { authRequest, deleteAccount, exportUrl } from "../lib/auth-client";
import type { NotifyLevel } from "../lib/types";
import { Icon } from "./icons";
import { failure } from "./kit";
import { useToast } from "./ui";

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
  const notify_ = useToast();
  // Changing the password or the email, with the password (see POST /api/auth): one form open at a time.
  const [form, setForm] = useState<"" | "password" | "email">("");
  const [current, setCurrent] = useState("");
  const [fresh, setFresh] = useState("");
  const [formBusy, setFormBusy] = useState(false);
  const [formErr, setFormErr] = useState("");
  function openForm(which: "" | "password" | "email") { setForm(which); setCurrent(""); setFresh(""); setFormErr(""); }
  async function change(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (formBusy || !form) return;
    if (form === "password" && fresh.length < 8) { setFormErr("Use at least 8 characters for your new password."); return; }
    setFormBusy(true);
    setFormErr("");
    try {
      if (form === "password") { await authRequest("password", { current, password: fresh }); notify_("Password changed. Other devices are signed out."); }
      else { const r = await authRequest("email", { password: current, email: fresh.trim() }); notify_(`Your email is ${r.email ?? fresh.trim()} now. The old address was told.`); }
      openForm("");
    } catch (e) {
      setFormErr(failure(e, "That didn’t save. Please try again."));
    } finally {
      setFormBusy(false);
    }
  }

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
        <button type="button" className="btn soft mini" disabled={formBusy} onClick={() => openForm(form === "password" ? "" : "password")}>Change password</button>
        <button type="button" className="btn soft mini" disabled={formBusy} onClick={() => openForm(form === "email" ? "" : "email")}>Change email</button>
      </div>
      {form && (
        <form className="col" style={{ gap: 10 }} onSubmit={change} aria-busy={formBusy}>
          <div className="field">
            <label className="tiny" htmlFor={`${uid}-cur`}>Your password now</label>
            <input id={`${uid}-cur`} className="input" type="password" autoComplete="current-password" value={current} disabled={formBusy} onChange={(e) => { setCurrent(e.target.value); setFormErr(""); }} />
          </div>
          <div className="field">
            <label className="tiny" htmlFor={`${uid}-new`}>{form === "password" ? "New password (at least 8 characters)" : "New email"}</label>
            <input id={`${uid}-new`} className="input" type={form === "password" ? "password" : "email"} autoComplete={form === "password" ? "new-password" : "email"} inputMode={form === "email" ? "email" : undefined}
              value={fresh} disabled={formBusy} onChange={(e) => { setFresh(e.target.value); setFormErr(""); }} />
          </div>
          <p className="tiny">{form === "password" ? "Every other device is signed out; this one stays in. Your calendar link changes with it." : "The old address is told, so a change that wasn’t yours can be put back with your password or recovery code."}</p>
          <div className="wrap">
            <button type="submit" className="btn primary mini" disabled={formBusy || !current || !fresh}>{formBusy ? "Saving…" : form === "password" ? "Change password" : "Change email"}</button>
            <button type="button" className="btn soft mini" disabled={formBusy} onClick={() => openForm("")}>Cancel</button>
          </div>
          {formErr && <p className="err" role="alert">{formErr}</p>}
        </form>
      )}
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
