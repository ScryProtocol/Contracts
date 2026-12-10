import { withBase } from "../lib/base-path";
import { useId, useRef, useState, type FormEvent } from "react";
import { authRequest, firebaseSignIn, firebaseSignUp, type AuthMode } from "../lib/auth-client";
import { fbForgot, type FirebaseConfig } from "../lib/firebase-client";
import { Simmer } from "./ui";
import { failure } from "./kit";
import { PRIVACY_PATH, TERMS_PATH } from "../lib/legal";

type Fields = Parameters<typeof authRequest>[1];
type Result = Awaited<ReturnType<typeof authRequest>>;

const TEXT: Record<AuthMode, { title: string; submit: string }> = {
  login: { title: "Welcome back", submit: "Sign in" },
  signup: { title: "Make yourself at home", submit: "Create account" },
  recover: { title: "Reset with your recovery code", submit: "Reset password" },
  forgot: { title: "Forgot your password?", submit: "Email me a reset link" },
  reset: { title: "Choose a new password", submit: "Set it and sign in" },
};

// Lets an input share a .row with a button without squeezing the button.
const grow = { flex: 1, minWidth: 0 } as const;
// Passwords and codes can be shown as plain text; stop mobile keyboards "fixing" them.
const verbatim = { autoCapitalize: "off", autoCorrect: "off", spellCheck: false } as const;

export default function EmailAuth({
  onDone,
  invite,
  legacyName,
  reset,
  firebase,
  move = false,
  start = "login",
}: {
  onDone: () => void;
  invite: string;
  legacyName?: string | null;
  /** The token from a reset link (?reset=…): opens straight on choosing a new password. */
  reset?: string;
  /**
   * Set where Firebase keeps the passwords (see app/lib/firebase-auth.ts): signing in and up go through it, it emails
   * the reset link, and there is no recovery code to save. Unset, accounts are chow's own. Either way there is no
   * email to confirm.
   */
  firebase?: FirebaseConfig;
  /** Whether to offer moving an account over from a ChatGPT sign-in: only where that platform hosts chow. */
  move?: boolean;
  /** Which way in to open on: someone who came to start a group or by an invite is most likely new. */
  start?: "login" | "signup";
}) {
  const id = useId();
  const [picked, setPicked] = useState<AuthMode>(legacyName ? "signup" : reset && !firebase ? "reset" : start);
  const mode: AuthMode = legacyName ? "signup" : picked; // moving a legacy account is signup-only
  const [linkSent, setLinkSent] = useState(false);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [recovery, setRecovery] = useState("");
  const [showPw, setShowPw] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [issued, setIssued] = useState<string | null>(null); // new recovery code, held only here
  const [showCode, setShowCode] = useState(false);
  const [copied, setCopied] = useState<"" | "ok" | "fail">("");
  const [focusOnMount] = useState(() => (el: HTMLElement | null) => el?.focus());
  const inFlight = useRef(false); // blocks a double submit before React re-renders
  const headRef = useRef<HTMLHeadingElement>(null);
  // Whether the password field is for choosing one (signing up, resetting), with its length rule and hint.
  const newPw = mode !== "login" && mode !== "forgot";

  function switchMode(next: AuthMode, moveFocus = false) {
    if (next === mode) return;
    setPicked(next);
    setPassword("");
    setRecovery("");
    setError("");
    if (moveFocus) headRef.current?.focus(); // the clicked button is about to disappear
  }

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (inFlight.current) return;
    const code = recovery.trim();
    const problem =
      mode !== "reset" && !email.trim() ? "Enter your email." :
      mode === "recover" && !code ? "Enter your recovery code."
      : mode !== "forgot" && !password ? "Enter your password."
      : password.length > 128 ? "Passwords can be up to 128 characters."
      : newPw && password.length < 8 ? "Use at least 8 characters for your password."
      : "";
    if (problem) {
      setError(problem);
      return;
    }
    const fields: Fields = mode === "forgot" ? { email: email.trim() } : mode === "reset" ? { token: reset, password } : { email: email.trim(), password };
    if (mode === "recover") fields.recoveryCode = code;
    if (mode === "signup" && legacyName) fields.linkLegacy = true;

    inFlight.current = true;
    setBusy(true);
    setError("");
    let result: Result | null = null;
    try {
      if (firebase && mode === "login") { await firebaseSignIn(firebase, email.trim(), password); result = { ok: true }; }
      else if (firebase && mode === "signup" && !legacyName) { await firebaseSignUp(firebase, email.trim(), password); result = { ok: true }; }
      else if (firebase && mode === "forgot") {
        // chow first (an account from before Firebase needs a Firebase user for the link to go to), then the link.
        await authRequest("forgot", fields);
        await fbForgot(firebase, email.trim());
        result = { ok: true };
      } else result = await authRequest(mode, fields);
    } catch (err) {
      setError(failure(err, "Something went wrong. Please try again."));
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
    if (!result) return;
    setPassword("");
    setRecovery("");
    if (mode === "forgot") { setLinkSent(true); return; }
    if (result.recoveryCode) setIssued(result.recoveryCode);
    else onDone();
  }

  async function copyCode() {
    if (!issued) return;
    try {
      await navigator.clipboard.writeText(issued);
      setCopied("ok");
    } catch {
      setShowCode(true); // a masked field can't be copied by hand, so reveal it
      setCopied("fail");
    }
  }

  function downloadCode() {
    if (!issued) return;
    const url = URL.createObjectURL(new Blob([issued], { type: "text/plain;charset=utf-8" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = "chow-recovery-code.txt";
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 30_000); // some browsers read the file after click()
  }

  function finish() {
    setIssued(null);
    setShowCode(false);
    setCopied("");
    onDone();
  }

  if (issued) {
    return (
      <div className="form">
        <div className="row" style={{ alignItems: "flex-start" }}>
          <Simmer size={52} />
          <div className="col grow" style={{ gap: 4 }}>
            <h3 className="h2" tabIndex={-1} ref={focusOnMount}>Save your recovery code</h3>
            <p className="sub">It’s the only way to reset your password if you forget it.</p>
          </div>
        </div>
        <div className="field">
          <label className="kicker" htmlFor={`${id}-code`}>recovery code</label>
          <div className="row">
            <input id={`${id}-code`} className="input" style={grow} readOnly value={issued}
              type={showCode ? "text" : "password"} autoComplete="off" spellCheck={false}
              onFocus={(e) => e.currentTarget.select()} />
            <button type="button" className="btn ghost mini" onClick={() => setShowCode((s) => !s)}>
              {showCode ? "Hide code" : "Show code"}
            </button>
          </div>
        </div>
        <div className="btn-row">
          <button type="button" className="btn soft" onClick={() => void copyCode()}>Copy code</button>
          <button type="button" className="btn soft" onClick={downloadCode}>Download .txt</button>
        </div>
        {copied === "ok" && <p className="tiny" role="status">Copied.</p>}
        {copied === "fail" && (
          <p className="err" role="alert">{"Couldn't copy. Select the code above and copy it yourself."}</p>
        )}
        <button type="button" className="btn primary wide" onClick={finish}>I’ve saved it, continue</button>
      </div>
    );
  }

  const back = withBase("/") + (invite ? `?move=1&invite=${encodeURIComponent(invite)}` : "?move=1");
  const moveHref = `/signin-with-chatgpt?return_to=${encodeURIComponent(back)}`;
  // Only what the title and button don't already say: whose groups are moving, and what a reset does elsewhere.
  const lead = legacyName ? `Move ${legacyName}’s groups to an email sign-in.` : mode === "reset" ? "Other devices will be signed out." : "";

  if (linkSent) {
    return (
      <div className="form">
        <div className="row" style={{ alignItems: "flex-start" }}>
          <Simmer size={48} />
          <div className="col grow" style={{ gap: 4 }}>
            <h3 className="h2" tabIndex={-1} ref={focusOnMount}>Check your email</h3>
            <p className="sub">{`If ${email.trim()} has a chow account, a link to choose a new password is on its way.`}</p>
          </div>
        </div>
        <button type="button" className="btn soft wide" onClick={() => { setLinkSent(false); switchMode("recover", true); }}>{firebase ? "I have a recovery code from before" : "Use my recovery code instead"}</button>
        <button type="button" className="btn ghost wide" onClick={() => { setLinkSent(false); switchMode("login", true); }}>Back to sign in</button>
      </div>
    );
  }

  return (
    <form className="form" aria-labelledby={`${id}-title`} onSubmit={(e) => void submit(e)} noValidate>
      <div className="row" style={{ alignItems: "flex-start" }}>
        <Simmer size={48} />
        <div className="col grow" style={{ gap: 2 }}>
          <h3 className="h2" id={`${id}-title`} tabIndex={-1} ref={headRef}>{TEXT[mode].title}</h3>
          {lead && <p className="sub">{lead}</p>}
        </div>
      </div>
      {!legacyName && mode !== "recover" && (
        <div className="seg" role="group" aria-label="Account">
          {(["login", "signup"] as const).map((m) => (
            <button key={m} type="button" className={mode === m ? "on" : undefined}
              aria-pressed={mode === m} disabled={busy} onClick={() => switchMode(m)}>
              {m === "login" ? "Sign in" : "Create account"}
            </button>
          ))}
        </div>
      )}
      {mode !== "reset" && (
        <div className="field">
          <label className="kicker" htmlFor={`${id}-email`}>email</label>
          <input id={`${id}-email`} className="input" type="email" name="email" autoComplete="email" inputMode="email"
            required maxLength={254} value={email} onChange={(e) => setEmail(e.target.value)} />
        </div>
      )}
      {mode === "recover" && (
        <div className="field">
          <label className="kicker" htmlFor={`${id}-rc`}>recovery code</label>
          <input id={`${id}-rc`} className="input" name="recovery-code" autoComplete="off" {...verbatim}
            required maxLength={200} value={recovery} onChange={(e) => setRecovery(e.target.value)} />
        </div>
      )}
      {mode !== "forgot" && (
      <div className="field">
        <label className="kicker" htmlFor={`${id}-pw`}>{mode === "recover" || mode === "reset" ? "new password" : "password"}</label>
        <div className="row">
          <input id={`${id}-pw`} className="input" style={grow} name="password" {...verbatim}
            type={showPw ? "text" : "password"} autoComplete={newPw ? "new-password" : "current-password"}
            required minLength={newPw ? 8 : undefined} maxLength={128} aria-describedby={newPw ? `${id}-hint` : undefined}
            value={password} onChange={(e) => setPassword(e.target.value)} />
          <button type="button" className="btn ghost mini" aria-label={showPw ? "Hide password" : "Show password"}
            aria-pressed={showPw} onClick={() => setShowPw((s) => !s)}>
            {showPw ? "Hide" : "Show"}
          </button>
        </div>
        {newPw && <p className="tiny" id={`${id}-hint`}>At least 8 characters.</p>}
      </div>
      )}
      {error && <p className="err" role="alert">{error}</p>}
      {/* What making an account agrees to, said beside the button that makes it (app/terms, app/privacy); each opens apart, so the form keeps what was typed. */}
      {mode === "signup" && (
        <p className="tiny center">
          By creating an account you agree to chow’s <a href={withBase(TERMS_PATH)} target="_blank" rel="noreferrer">Terms</a> and <a href={withBase(PRIVACY_PATH)} target="_blank" rel="noreferrer">Privacy policy</a>.
        </p>
      )}
      <button type="submit" className="btn primary wide" disabled={busy}>
        {busy ? "One sec…" : TEXT[mode].submit}
      </button>
      {mode === "login" && (
        <button type="button" className="btn ghost" disabled={busy} onClick={() => switchMode("forgot", true)}>
          Forgot your password?
        </button>
      )}
      {mode === "forgot" && (
        <button type="button" className="btn ghost" disabled={busy} onClick={() => switchMode("recover", true)}>
          {firebase ? "I have a recovery code from before" : "Use my recovery code instead"}
        </button>
      )}
      {(mode === "recover" || mode === "forgot" || mode === "reset") && (
        <button type="button" className="btn ghost" disabled={busy} onClick={() => switchMode("login", true)}>
          Back to sign in
        </button>
      )}
      {!legacyName && move && (
        <p className="tiny center">
          Used chow before with a ChatGPT sign-in? <a href={moveHref} target="_top">Move your groups over</a>
        </p>
      )}
    </form>
  );
}
