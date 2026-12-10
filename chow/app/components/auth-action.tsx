"use client";

import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import { withBase } from "../lib/base-path";
import {
  fbApplyActionCode, fbCheckActionCode, fbConfirmPasswordReset, fbForgot, fbVerifyPasswordResetCode, firebaseCode, type FirebaseConfig,
} from "../lib/firebase-client";
import { loadMode } from "./group-sheets";
import { failure } from "./kit";
import { Mascot, accentVars, worldVars } from "./ui";

// Where the links in Firebase's emails land (app/auth/action): choose a new password, confirm an email, change it, or
// put it back after a change. Each link carries a one-time code. Opening the page only ever reads what the code is for,
// which leaves it good: it is used when the person presses the button, never before, so a mail scanner that follows
// every link in a message can't spend it first.

const MODES = ["resetPassword", "verifyEmail", "verifyAndChangeEmail", "recoverEmail"] as const;
type Mode = (typeof MODES)[number];
/** What Firebase calls each kind of link's code: a code for one is no good on another's page. */
const OPERATION: Record<Mode, string> = {
  resetPassword: "PASSWORD_RESET", verifyEmail: "VERIFY_EMAIL", verifyAndChangeEmail: "VERIFY_AND_CHANGE_EMAIL", recoverEmail: "RECOVER_EMAIL",
};
const TEXT: Record<Mode, { title: string; submit: string; done: string }> = {
  resetPassword: { title: "Choose a new password", submit: "Set new password", done: "Password changed" },
  verifyEmail: { title: "Confirm your email", submit: "Confirm my email", done: "Email confirmed" },
  verifyAndChangeEmail: { title: "Change your email", submit: "Change my email", done: "Email changed" },
  recoverEmail: { title: "Undo the email change", submit: "Put my email back", done: "Your email is back" },
};

/** `dead`: the link is no good, for good. `stuck`: it couldn't be checked just now, and may be yet. */
type Step =
  | { at: "checking" }
  | { at: "ready"; email: string }
  | { at: "dead"; expired: boolean; words: string }
  | { at: "stuck"; words: string }
  | { at: "done"; email: string };

const USED = "That link has already been used, or part of it is missing. Ask for a new one from chow and try again.";
/** A refusal no second try will change: the code is spent, expired or not for this, or its account is gone. */
const DEAD = ["auth/expired-action-code", "auth/invalid-action-code", "auth/user-not-found", "auth/user-disabled"];
function refused(error: unknown): Step {
  const code = firebaseCode(error);
  if (!DEAD.includes(code)) return { at: "stuck", words: failure(error, "Couldn’t check your link. Please try again.") };
  // Firebase's words for a missing user are a sign-in screen's.
  return { at: "dead", expired: code === "auth/expired-action-code", words: code === "auth/user-not-found" ? "The account this link was for isn’t there any more." : failure(error, USED) };
}

const MISMATCH = "Those passwords don’t match.";
// Lets an input share a .row with a button without squeezing the button.
const grow = { flex: 1, minWidth: 0 } as const;
// A password can be shown as plain text; stop mobile keyboards "fixing" it.
const verbatim = { autoCapitalize: "off", autoCorrect: "off", spellCheck: false } as const;

export default function AuthAction({ firebase, mode: asked, code }: {
  /** The deployment's Firebase web config; unset where accounts are chow's own, and no such link was ever sent. */
  firebase?: FirebaseConfig;
  /** ?mode= and ?oobCode= as the link gave them: which job, and the one-time code for it. */
  mode: string;
  code: string;
}) {
  const id = useId();
  const mode = MODES.find((m) => m === asked) ?? null;
  const [step, setStep] = useState<Step>({ at: "checking" });
  const [attempt, setAttempt] = useState(0);
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showPw, setShowPw] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  // What's wrong with a password field, said under that field. The form's own `error` is for what Firebase says.
  const [problem, setProblem] = useState<{ field: "pw" | "pw2"; words: string } | null>(null);
  const [compared, setCompared] = useState(false); // the second password has been left, or the button pressed
  const [relock, setRelock] = useState<"" | "busy" | "sent">("");
  const [focusOnMount] = useState(() => (el: HTMLElement | null) => el?.focus());
  const inFlight = useRef(false); // blocks a double submit before React re-renders
  const pwRef = useRef<HTMLInputElement>(null);
  const pw2Ref = useRef<HTMLInputElement>(null);
  // Said as soon as it's certain: the second password has gone off the first's path, or was left not matching.
  // While it is still a beginning of the first, the person is only part-way through typing it.
  const mismatch = password !== "" && confirmPassword !== "" && confirmPassword !== password && (compared || !password.startsWith(confirmPassword));

  useEffect(() => { loadMode(); }, []);

  // Reads what the code is for and whose it is. Neither call uses the code up (see app/lib/firebase-client.ts).
  useEffect(() => {
    if (!firebase || !mode || !code) return;
    let stale = false;
    const check = mode === "resetPassword"
      ? fbVerifyPasswordResetCode(firebase, code)
      : fbCheckActionCode(firebase, code).then((c) => {
          if (c.operation !== OPERATION[mode]) throw Object.assign(new Error(USED), { code: "auth/invalid-action-code" });
          return c.email;
        });
    check.then(
      (email) => { if (!stale) setStep({ at: "ready", email }); },
      (e: unknown) => { if (!stale) setStep(refused(e)); },
    );
    return () => { stale = true; };
  }, [firebase, mode, code, attempt]);

  /** The one place the code is used up: only ever from a press of the button. */
  async function apply(e?: FormEvent<HTMLFormElement>) {
    e?.preventDefault();
    if (inFlight.current || !firebase || !mode || step.at !== "ready") return;
    if (mode === "resetPassword") {
      const wrong = !password ? "Enter a new password."
        : password.length > 128 ? "Passwords can be up to 128 characters."
        : password.length < 8 ? "Use at least 8 characters for your password."
        : "";
      const again = wrong ? "" : !confirmPassword ? "Enter your new password again." : confirmPassword !== password ? MISMATCH : "";
      if (wrong || again) {
        setError("");
        setCompared(true);
        // A mismatch is said by `mismatch` itself, so it goes the moment the two agree.
        setProblem(wrong ? { field: "pw", words: wrong } : again === MISMATCH ? null : { field: "pw2", words: again });
        (wrong ? pwRef : pw2Ref).current?.focus();
        return;
      }
    }
    inFlight.current = true;
    setBusy(true);
    setError("");
    try {
      if (mode === "resetPassword") await fbConfirmPasswordReset(firebase, code, password);
      else await fbApplyActionCode(firebase, code);
      setPassword("");
      setConfirmPassword("");
      setStep({ at: "done", email: step.email });
    } catch (err) {
      const next = refused(err);
      if (next.at === "dead") setStep(next);
      else setError(failure(err, "Something went wrong. Please try again."));
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  }

  /** After an email change is undone: whoever made it may know the password, so offer a new one. */
  async function lockAgain(email: string) {
    if (!firebase || relock) return;
    setRelock("busy");
    setError("");
    try { await fbForgot(firebase, email); setRelock("sent"); }
    catch (err) { setError(failure(err, "Couldn’t send that. Please try again.")); setRelock(""); }
  }

  const home = withBase("/");
  const retry = () => { setStep({ at: "checking" }); setAttempt((n) => n + 1); };
  const titleId = `${id}-title`;
  const pwNote = problem?.field === "pw" ? problem.words : "";
  const pw2Note = problem?.field === "pw2" ? problem.words : mismatch ? MISMATCH : "";
  let body;
  if (!firebase) {
    body = (
      <>
        <h1 className="h1" id={titleId}>This link can’t be used here</h1>
        <p className="sub" role="alert">This chow doesn’t send links like this one.</p>
        <a className="btn primary wide" href={home}>Back to chow</a>
      </>
    );
  } else if (!mode || !code) {
    body = (
      <>
        <h1 className="h1" id={titleId}>This link isn’t complete</h1>
        <p className="sub" role="alert">Open it straight from the email, or ask for a new one from chow.</p>
        <a className="btn primary wide" href={home}>Back to chow</a>
      </>
    );
  } else if (step.at === "checking") {
    body = <p className="sub" role="status">Checking your link…</p>;
  } else if (step.at === "stuck") {
    body = (
      <>
        <h1 className="h1" id={titleId}>Couldn’t check your link</h1>
        <p className="sub" role="alert">{step.words}</p>
        <button type="button" className="btn soft" onClick={retry}>Try again</button>
        <a className="btn ghost" href={home}>Back to chow</a>
      </>
    );
  } else if (step.at === "dead") {
    body = (
      <>
        <h1 className="h1" id={titleId} tabIndex={-1} ref={focusOnMount}>{step.expired ? "This link has expired" : "This link can’t be used"}</h1>
        <p className="sub" role="alert">{step.words}</p>
        <a className="btn primary wide" href={home}>Back to chow</a>
      </>
    );
  } else if (step.at === "done") {
    const who = step.email || "your email";
    body = (
      <>
        <h1 className="h1" id={titleId} tabIndex={-1} ref={focusOnMount}>{TEXT[mode].done}</h1>
        <p className="sub" role="status">
          {mode === "resetPassword" ? "Head back to chow and sign in with your new password."
            : mode === "verifyEmail" ? `Thanks. We know ${who} is yours now.`
            : mode === "verifyAndChangeEmail" ? `You sign in with ${who} from now on.`
            : `You sign in with ${who} again. If the change wasn’t yours, choose a new password.`}
        </p>
        <a className="btn primary wide" href={home}>Back to chow</a>
        {mode === "recoverEmail" && step.email && relock !== "sent" && (
          <button type="button" className="btn soft" disabled={relock === "busy"} onClick={() => void lockAgain(step.email)}>
            {relock === "busy" ? "One sec…" : "Email me a link to change my password"}
          </button>
        )}
        {relock === "sent" && <p className="tiny" role="status">{`A link to choose a new password is on its way to ${who}.`}</p>}
        {error && <p className="err" role="alert">{error}</p>}
      </>
    );
  } else {
    const who = step.email || "your email";
    body = (
      <>
        <h1 className="h1" id={titleId}>{TEXT[mode].title}</h1>
        <p className="sub">
          {mode === "resetPassword" ? `For ${who}.`
            : mode === "verifyEmail" ? `Is ${who} yours?`
            : mode === "verifyAndChangeEmail" ? `Sign in to chow with ${who} from now on?`
            : `Put your chow sign-in back to ${who}?`}
        </p>
        {mode !== "resetPassword" && (
          <>
            {error && <p className="err" role="alert">{error}</p>}
            <button type="button" className="btn primary wide" disabled={busy} onClick={() => void apply()}>
              {busy ? "One sec…" : TEXT[mode].submit}
            </button>
          </>
        )}
      </>
    );
  }

  return (
    <div id="chow-root" style={{ height: "100dvh" }}>
      <div className="stage">
        <div className="phone" style={{ ...worldVars("yolk"), ...accentVars("yolk") }}>
          <main className="scr noTab">
            <section className="hello">
              <Mascot size={96} />
              <span className="kicker">your chow account</span>
              {body}
            </section>
            {firebase && mode === "resetPassword" && code && step.at === "ready" && (
              <form className="card form" aria-labelledby={titleId} onSubmit={(e) => void apply(e)} noValidate>
                {/* Not shown: tells a password manager whose password this is. */}
                <input type="email" name="email" autoComplete="username" value={step.email} readOnly hidden />
                <div className="field">
                  <label className="kicker" htmlFor={`${id}-pw`}>new password</label>
                  <div className="row">
                    <input id={`${id}-pw`} ref={pwRef} className="input" style={grow} name="password" {...verbatim}
                      type={showPw ? "text" : "password"} autoComplete="new-password"
                      required minLength={8} maxLength={128}
                      aria-invalid={pwNote ? true : undefined} aria-describedby={pwNote ? `${id}-hint ${id}-pw-err` : `${id}-hint`}
                      value={password} onChange={(e) => { setPassword(e.target.value); setProblem(null); }} />
                    <button type="button" className="btn ghost mini" aria-label={showPw ? "Hide password" : "Show password"}
                      aria-pressed={showPw} onClick={() => setShowPw((s) => !s)}>
                      {showPw ? "Hide" : "Show"}
                    </button>
                  </div>
                  <p className="tiny" id={`${id}-hint`}>At least 8 characters.</p>
                  {pwNote && <p className="err" id={`${id}-pw-err`} role="alert">{pwNote}</p>}
                </div>
                <div className="field">
                  <label className="kicker" htmlFor={`${id}-pw2`}>confirm new password</label>
                  <input id={`${id}-pw2`} ref={pw2Ref} className="input" name="confirmPassword" {...verbatim}
                    type={showPw ? "text" : "password"} autoComplete="new-password"
                    required maxLength={128}
                    aria-invalid={pw2Note ? true : undefined} aria-describedby={pw2Note ? `${id}-pw2-err` : undefined}
                    value={confirmPassword} onChange={(e) => { setConfirmPassword(e.target.value); setProblem(null); }}
                    onBlur={() => { if (confirmPassword) setCompared(true); }} />
                  {pw2Note && <p className="err" id={`${id}-pw2-err`} role="alert">{pw2Note}</p>}
                </div>
                {error && <p className="err" role="alert">{error}</p>}
                <button type="submit" className="btn primary wide" disabled={busy}>
                  {busy ? "One sec…" : TEXT.resetPassword.submit}
                </button>
              </form>
            )}
          </main>
        </div>
      </div>
    </div>
  );
}
