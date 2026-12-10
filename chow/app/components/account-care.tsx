"use client";

import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import { authRequest, deleteAccount, exportUrl, firebaseChangePassword } from "../lib/auth-client";
import { fbChangeEmail, firebaseCode, type FirebaseConfig } from "../lib/firebase-client";
import { Icon } from "./icons";
import { failure } from "./kit";
import { LegalLinks } from "./legal";
import { useToast } from "./ui";

/** Firebase's way of saying the password given was wrong (it words it for a sign-in screen; these forms only ask for the password). */
const wrongPassword = (e: unknown) => ["auth/invalid-credential", "auth/invalid-login-credentials", "auth/wrong-password"].includes(firebaseCode(e));

const MISMATCH = "Those passwords don’t match.";
// Lets an input share a .row with a button without squeezing the button.
const grow = { flex: 1, minWidth: 0 } as const;
// A password can be shown as plain text; stop mobile keyboards "fixing" it.
const verbatim = { autoCapitalize: "off", autoCorrect: "off", spellCheck: false } as const;

/**
 * The account itself, under the household: a copy of everything Chow holds about it, and deleting it. Deleting asks
 * for the password, leaves every group by the usual rules, and holds an owner until their groups are handed over or
 * closed (see DELETE /api/auth); the server's reason shows here when something holds it.
 *
 * `firebase`: set for an account whose password Firebase keeps (see app/lib/firebase-auth.ts). The password is then
 * proven to Firebase, a new one is set there, and a new email takes effect when the link Firebase sends it is opened.
 *
 * `plus`: what the account is on, "chow+" or "chow host", which deleting it ends at once: said before they do. "" on neither.
 */
export function AccountCare({ ownsGroups, email, firebase, plus = "", onDeleted }: { ownsGroups: boolean; email: string; firebase?: FirebaseConfig; plus?: string; onDeleted: () => void }) {
  const uid = useId();
  const [open, setOpen] = useState(false);
  const notify_ = useToast();
  // Changing the password or the email, with the password (see POST /api/auth): one form open at a time.
  const [form, setForm] = useState<"" | "password" | "email">("");
  const [current, setCurrent] = useState("");
  const [fresh, setFresh] = useState("");
  const [formBusy, setFormBusy] = useState(false);
  const [formErr, setFormErr] = useState("");
  // A new password is typed twice (as on app/components/auth-action.tsx), and "Show" shows every password in the form.
  const [again, setAgain] = useState("");
  const [showPw, setShowPw] = useState(false);
  // What's wrong with one field, said under that field. `formErr` is for what the server says about the whole change.
  const [problem, setProblem] = useState<{ field: "cur" | "new" | "again"; words: string } | null>(null);
  const [compared, setCompared] = useState(false); // the second password has been left, or the button pressed
  const curRef = useRef<HTMLInputElement>(null);
  const newRef = useRef<HTMLInputElement>(null);
  const againRef = useRef<HTMLInputElement>(null);
  const refocus = useRef(false); // the password was wrong: back to its field, once the fields can be typed in again
  // Said as soon as it's certain: the second password has gone off the first's path, or was left not matching.
  // While it is still a beginning of the first, the person is only part-way through typing it.
  const mismatch = form === "password" && fresh !== "" && again !== "" && again !== fresh && (compared || !fresh.startsWith(again));
  useEffect(() => {
    if (formBusy || !refocus.current) return;
    refocus.current = false;
    curRef.current?.focus();
  }, [formBusy]);
  function openForm(which: "" | "password" | "email") {
    setForm(which); setCurrent(""); setFresh(""); setAgain(""); setShowPw(false); setFormErr(""); setProblem(null); setCompared(false);
  }
  const edited = () => { setFormErr(""); setProblem(null); };
  async function change(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (formBusy || !form) return;
    if (form === "password") {
      const wrong = !fresh ? "Enter a new password."
        : fresh.length > 128 ? "Passwords can be up to 128 characters."
        : fresh.length < 8 ? "Use at least 8 characters for your new password."
        : "";
      const twice = !again ? "Enter your new password again." : again !== fresh ? MISMATCH : "";
      if (!current || wrong || twice) {
        setFormErr("");
        if (!current) { setProblem({ field: "cur", words: "Enter your password." }); curRef.current?.focus(); }
        else if (wrong) { setProblem({ field: "new", words: wrong }); newRef.current?.focus(); }
        else {
          // A mismatch is said by `mismatch` itself, so it goes the moment the two agree.
          setCompared(true);
          setProblem(twice === MISMATCH ? null : { field: "again", words: twice });
          againRef.current?.focus();
        }
        return;
      }
    }
    setFormBusy(true);
    setFormErr("");
    setProblem(null);
    try {
      if (form === "password") {
        if (firebase) await firebaseChangePassword(firebase, email, current, fresh);
        else await authRequest("password", { current, password: fresh });
        notify_("Password changed. Other devices are signed out.");
      } else if (firebase) {
        await fbChangeEmail(firebase, email, current, fresh.trim());
        notify_(`We’ve emailed ${fresh.trim()} a link. Your email changes when you open it; then sign in with the new address.`);
      } else { const r = await authRequest("email", { password: current, email: fresh.trim() }); notify_(`Your email is ${r.email ?? fresh.trim()} now. The old address was told.`); }
      openForm("");
    } catch (e) {
      if (wrongPassword(e)) { setProblem({ field: "cur", words: "That password isn’t right." }); refocus.current = true; }
      else setFormErr(failure(e, "That didn’t save. Please try again."));
    } finally {
      setFormBusy(false);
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
      await deleteAccount(password, firebase ? { config: firebase, email } : undefined);
      onDeleted();
    } catch (e) {
      setError(wrongPassword(e) ? "That password isn’t right." : failure(e, "Couldn’t delete your account. Please try again."));
      setBusy(false);
    }
  }

  const curNote = problem?.field === "cur" ? problem.words : "";
  const newNote = problem?.field === "new" ? problem.words : "";
  const againNote = problem?.field === "again" ? problem.words : mismatch ? MISMATCH : "";
  return (
    <section className="well col" style={{ gap: 10 }} aria-label="Your account">
      <span className="kicker">your account</span>
      <p className="tiny">Signed in as {email}.</p>
      <div className="wrap">
        <button type="button" className="btn soft mini" disabled={formBusy} onClick={() => openForm(form === "password" ? "" : "password")}>Change password</button>
        <button type="button" className="btn soft mini" disabled={formBusy} onClick={() => openForm(form === "email" ? "" : "email")}>Change email</button>
      </div>
      {form && (
        <form className="col" style={{ gap: 10 }} onSubmit={change} aria-busy={formBusy} noValidate={form === "password"}>
          <div className="field">
            <label className="tiny" htmlFor={`${uid}-cur`}>Your password now</label>
            <div className="row">
              <input id={`${uid}-cur`} ref={curRef} className="input" style={grow} {...verbatim} type={showPw ? "text" : "password"} autoComplete="current-password"
                aria-invalid={curNote ? true : undefined} aria-describedby={curNote ? `${uid}-cur-err` : undefined}
                value={current} disabled={formBusy} onChange={(e) => { setCurrent(e.target.value); edited(); }} />
              <button type="button" className="btn ghost mini" aria-label={showPw ? "Hide password" : "Show password"}
                aria-pressed={showPw} onClick={() => setShowPw((s) => !s)}>
                {showPw ? "Hide" : "Show"}
              </button>
            </div>
            {curNote && <p className="err" id={`${uid}-cur-err`} role="alert">{curNote}</p>}
          </div>
          {form === "password" ? (
            <>
              <div className="field">
                <label className="tiny" htmlFor={`${uid}-new`}>New password</label>
                <input id={`${uid}-new`} ref={newRef} className="input" {...verbatim} type={showPw ? "text" : "password"} autoComplete="new-password"
                  required minLength={8} maxLength={128}
                  aria-invalid={newNote ? true : undefined} aria-describedby={newNote ? `${uid}-hint ${uid}-new-err` : `${uid}-hint`}
                  value={fresh} disabled={formBusy} onChange={(e) => { setFresh(e.target.value); edited(); }} />
                <span className="tiny" id={`${uid}-hint`}>At least 8 characters.</span>
                {newNote && <p className="err" id={`${uid}-new-err`} role="alert">{newNote}</p>}
              </div>
              <div className="field">
                <label className="tiny" htmlFor={`${uid}-again`}>Confirm new password</label>
                <input id={`${uid}-again`} ref={againRef} className="input" {...verbatim} type={showPw ? "text" : "password"} autoComplete="new-password"
                  required maxLength={128}
                  aria-invalid={againNote ? true : undefined} aria-describedby={againNote ? `${uid}-again-err` : undefined}
                  value={again} disabled={formBusy} onChange={(e) => { setAgain(e.target.value); edited(); }}
                  onBlur={() => { if (again) setCompared(true); }} />
                {againNote && <p className="err" id={`${uid}-again-err`} role="alert">{againNote}</p>}
              </div>
            </>
          ) : (
            <div className="field">
              <label className="tiny" htmlFor={`${uid}-new`}>New email</label>
              <input id={`${uid}-new`} className="input" type="email" autoComplete="email" inputMode="email"
                value={fresh} disabled={formBusy} onChange={(e) => { setFresh(e.target.value); edited(); }} />
            </div>
          )}
          {form === "password" && <p className="tiny">Signs out your other devices and changes your calendar link.</p>}
          <div className="wrap">
            <button type="submit" className="btn primary mini" disabled={formBusy || (form === "email" && (!current || !fresh))}>{formBusy ? "Saving…" : form === "password" ? "Change password" : "Change email"}</button>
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
              ? "You own a group. Hand it over or close it in People first."
              : `Your account, household, saved recipes and dinner scores go for good. You leave every group; its history stays.${plus ? ` Your ${plus} ends at once too, with no refund.` : ""}`}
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
      {/* What the account agreed to, and what chow does with what it holds (app/terms, app/privacy): apart, so the sheet stays open. */}
      <p className="tiny"><LegalLinks apart /></p>
    </section>
  );
}
