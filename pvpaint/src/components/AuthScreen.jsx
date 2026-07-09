import { useState } from "react";
import { ArrowRight, Sparkles } from "lucide-react";
import { api, setToken } from "../lib/api.js";
import { StudioScene, StudioStamp, Wordmark } from "./studio.jsx";

export default function AuthScreen({ onAuth }) {
  const [mode, setMode] = useState("login");
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);

  async function submit(e) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const { token, user } = await api(mode, { method: "POST", body: { username, password } });
      setToken(token);
      onAuth(user);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="auth-shell">
      <div className="auth-layout">
        <section className="auth-visual">
          <div className="auth-hero-copy">
            <StudioStamp><Sparkles size={13} /> live creative duels</StudioStamp>
            <h1>Come make<br /><em>happy little messes.</em></h1>
            <p>One prompt, two artists, three tiny minutes. Then real people pick what made them smile.</p>
          </div>
          <StudioScene />
          <span className="auth-sticker sticker-no-ai">100%<br />human</span>
          <span className="auth-sticker sticker-fun">✦ fun<br />inside ✦</span>
        </section>

        <section className="auth-panel">
          <Wordmark />
          <h2>{mode === "login" ? "Welcome back, artist!" : "Claim your apron."}</h2>
          <p className="auth-panel-copy">
            {mode === "login" ? "The paint is mixed and your easel missed you." : "Choose a studio name and make your first tiny masterpiece."}
          </p>

          <div className="auth-tabs" role="tablist" aria-label="Account access">
            {["login", "register"].map((tab) => (
              <button
                key={tab}
                type="button"
                role="tab"
                aria-selected={mode === tab}
                className="btn"
                onClick={() => { setMode(tab); setError(null); }}
              >
                {tab === "login" ? "I’m back" : "I’m new"}
              </button>
            ))}
          </div>

          <form className="auth-form" onSubmit={submit}>
            <label className="field">
              <span className="eyebrow">Studio name</span>
              <input
                type="text"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                autoComplete="username"
                required
                minLength={3}
                maxLength={20}
                placeholder="paintbandit"
              />
            </label>
            <label className="field">
              <span className="eyebrow">Password</span>
              <input
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                autoComplete={mode === "login" ? "current-password" : "new-password"}
                required
                minLength={4}
                placeholder="4+ characters"
              />
            </label>
            {error && <p role="alert" className="form-error">Hmm—{error}</p>}
            <button className="btn btn-primary btn-wide" disabled={busy}>
              {busy ? "Mixing your colors…" : mode === "login" ? "Let’s make art" : "Make my artist card"}
              {!busy && <ArrowRight size={18} />}
            </button>
          </form>

          <p className="auth-foot"><Sparkles size={12} className="inline mr-1" /> made by people · judged by people · delightfully imperfect</p>
          <div className="auth-mess-stamp"><StudioStamp>mess welcome</StudioStamp></div>
        </section>
      </div>
    </main>
  );
}
