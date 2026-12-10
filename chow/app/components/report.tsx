"use client";

import { useEffect, useId, useRef, useState } from "react";
import { sendReport } from "../lib/client";
import { CDPH } from "../lib/home-kitchen";
import { REPORT_NOTE_MAX, reportReasons, type ReportKind, type ReportReason } from "../lib/words";
import { Icon } from "./icons";

// Reporting, as the screens offer it (see app/lib/moderation.ts): a small flag by a message in Chat and by a household
// in People, a line under a group in People and on its public page, and the one short form each of them opens. A
// report goes to whoever runs chow, and nobody in the group is told. The group's public page (app/g/[id]) uses this
// file too, so it takes nothing from ./kit: only the words, the one request, and the flag.

/** What is being reported: a group, a household in it (`targetId`, its account) or a message (`targetId`, its id). */
export type Reported = { kind: ReportKind; groupId: string; targetId?: string; invite?: string };

/** What anyone is told once their report has gone. */
export const REPORT_THANKS = "Reported. Thank you.";
/** What a failure has to say to people, else `fallback`: only a plain Error carries the server's words (see failure in ./kit). */
const said = (e: unknown, fallback: string) => (e instanceof Error && e.name === "Error" && e.message ? e.message : fallback);

/** The flag by something that can be reported: there when it's wanted, and quiet until then. `label` says what it reports. */
export function ReportFlag({ label, open, onClick }: { label: string; open: boolean; onClick: () => void }) {
  return (
    <button type="button" className="flag" aria-label={label} aria-expanded={open} onClick={onClick}>
      <Icon name="flag" size={13} stroke={2.4} />
    </button>
  );
}

/**
 * What stands where a flag was once its report has gone. The flag had the focus back as its form closed, and has
 * itself just gone, so this takes it: whoever is using a keyboard carries on from where they were.
 */
export function Reported({ className = "tiny" }: { className?: string }) {
  const ref = useRef<HTMLSpanElement>(null);
  useEffect(() => { ref.current?.focus(); }, []);
  return <span ref={ref} className={className} tabIndex={-1}>Reported</span>;
}

/**
 * The report itself: what's wrong, picked from a few plain words, anything to add, and Send. Sending is its own
 * press, as a report can't be taken back. Focus starts at its heading and goes back to whatever opened it. `about`:
 * what it reports, in words ("this message"). `onSent`: it went; the caller says so and puts the form away.
 * `foodSafety`: it's about a paid group cooking in California (see app/lib/home-kitchen.ts), so "Food safety or
 * hygiene" is one of the reasons, and the state's own complaint page is a press away. Nowhere else is either there.
 */
export function ReportForm({ what, about, onSent, onClose, foodSafety = false }: { what: Reported; about: string; onSent: () => void; onClose: () => void; foodSafety?: boolean }) {
  const uid = useId();
  const [reason, setReason] = useState<ReportReason | null>(null);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const headRef = useRef<HTMLSpanElement>(null);

  useEffect(() => {
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    headRef.current?.focus();
    return () => { if (opener?.isConnected) opener.focus(); };
  }, []);

  async function send() {
    if (busy) return;
    if (!reason) { setErr("Choose what’s wrong first."); return; }
    setBusy(true);
    setErr("");
    try {
      const words = note.trim();
      await sendReport({ ...what, reason, ...(words ? { note: words } : {}) });
      onSent();
    } catch (e) {
      setErr((e as { status?: number }).status === 401 ? "Sign in to chow first, then report it from here." : said(e, "Your report didn’t go. Please try again."));
      setBusy(false);
    }
  }

  return (
    <div className="well report" role="group" aria-label={`Report ${about}`}>
      <div className="spread">
        <span className="kicker" ref={headRef} tabIndex={-1}>report {about}</span>
        <button type="button" className="btn ghost mini" disabled={busy} onClick={onClose}>Cancel</button>
      </div>
      <div className="wrap" role="group" aria-label="What’s wrong">
        {reportReasons(foodSafety).map((r) => (
          <button key={r.id} type="button" className={reason === r.id ? "chip on" : "chip"} aria-pressed={reason === r.id} disabled={busy}
            onClick={() => { setReason(r.id); setErr(""); }}>{r.label}</button>
        ))}
      </div>
      <label className="sr" htmlFor={`${uid}-note`}>Anything to add (optional)</label>
      <input id={`${uid}-note`} className="input" type="text" maxLength={REPORT_NOTE_MAX} autoComplete="off" value={note} readOnly={busy}
        placeholder="Anything to add? (optional)" onChange={(e) => { setNote(e.target.value); setErr(""); }}
        onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); void send(); } }} />
      {err && <p className="err" role="alert">{err}</p>}
      <div className="wrap" style={{ alignItems: "center" }}>
        <button type="button" className="btn primary mini" disabled={busy} aria-busy={busy} onClick={() => void send()}>{busy ? "Sending…" : "Send report"}</button>
        <span className="tiny">Goes to whoever runs chow. Nobody in the group is told.</span>
      </div>
      {foodSafety && (
        <p className="tiny">Food safety or hygiene can also go straight to the <a href={CDPH.complaint} target="_blank" rel="noreferrer">California Department of Public Health</a>, or your county’s health agency.</p>
      )}
    </div>
  );
}

/**
 * "Report this group", by itself: one quiet line that opens the form under it, and says so in its place once the
 * report has gone. For a group's own People tab, and its public page, where `invite` is the code the page was opened
 * with (what lets someone outside an unlisted group report it). `foodSafety`: see ReportForm.
 */
export function ReportGroup({ groupId, invite, foodSafety = false }: { groupId: string; invite?: string; foodSafety?: boolean }) {
  const [state, setState] = useState<"idle" | "open" | "sent">("idle");
  const line = useRef<HTMLParagraphElement>(null);
  // The link that had the focus has gone: the line that took its place has it now.
  useEffect(() => { if (state === "sent") line.current?.focus(); }, [state]);
  return (
    <>
      <p ref={line} className="tiny center" role="status" tabIndex={-1}>
        {state === "sent" ? REPORT_THANKS
          : <button type="button" className="linkbtn" aria-expanded={state === "open"} onClick={() => setState(state === "open" ? "idle" : "open")}>Report this group</button>}
      </p>
      {state === "open" && (
        <ReportForm what={{ kind: "group", groupId, ...(invite ? { invite } : {}) }} about="this group" foodSafety={foodSafety} onSent={() => setState("sent")} onClose={() => setState("idle")} />
      )}
    </>
  );
}

export default ReportForm;
