import { useState } from "react";
import { ArrowRight, Sparkles } from "lucide-react";
import { api, setToken } from "../lib/api.js";
import { StudioStamp, Wordmark } from "./studio.jsx";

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
        <section className="auth-visual" aria-label="Two easels waiting in a colorful art studio">
          <img className="studio-art" src="/art/studio-duel.png" alt="A sunlit paint studio with two blank easels and colorful art supplies" />
          <div className="auth-hero-copy">
            <div className="auth-kicker">live creative duels</div>
            <h1>Same prompt. Different magic.</h1>
            <p>Two artists, three minutes, one friendly jury. Make something only you could make.</p>
          </div>
        </section>

        <section className="auth-panel">
          <Wordmark />
          <h2>{mode === "login" ? "Your easel is waiting." : "Pull up an easel."}</h2>
          <p className="auth-panel-copy">
            {mode === "login" ? "Step back into the studio and keep climbing." : "Choose a studio name and join your first duel."}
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
                {tab === "login" ? "Log in" : "Sign up"}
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
              {busy ? "Mixing your colors…" : mode === "login" ? "Enter the studio" : "Make my account"}
              {!busy && <ArrowRight size={18} />}
            </button>
          </form>

          <p className="auth-foot"><Sparkles size={12} className="inline mr-1" /> human-made art · human judges · no AI</p>
          <div className="absolute -right-5 bottom-12 hidden xl:block"><StudioStamp>mess welcome</StudioStamp></div>
        </section>
      </div>
    </main>
  );
}
