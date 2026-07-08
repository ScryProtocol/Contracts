import { useState } from "react";
import { Palette } from "lucide-react";
import { api, setToken } from "../lib/api.js";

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
    <div className="min-h-screen grid place-items-center p-6">
      <div className="card p-8 w-full max-w-sm">
        <h1 className="text-3xl font-black flex items-center gap-2"><Palette /> PvPaint</h1>
        <p className="mt-1 font-semibold opacity-60">Draw. Get judged. Climb two Elos.</p>
        <div className="flex gap-2 mt-5" role="tablist">
          {["login", "register"].map((m) => (
            <button key={m} type="button" role="tab" aria-selected={mode === m}
              className={`btn flex-1 ${mode === m ? "btn-primary" : ""}`}
              onClick={() => { setMode(m); setError(null); }}>
              {m === "login" ? "Log in" : "Sign up"}
            </button>
          ))}
        </div>
        <form onSubmit={submit} className="mt-4 grid gap-3">
          <label className="grid gap-1 font-bold text-sm">Username
            <input type="text" value={username} onChange={(e) => setUsername(e.target.value)}
              autoComplete="username" required minLength={3} maxLength={20} />
          </label>
          <label className="grid gap-1 font-bold text-sm">Password
            <input type="password" value={password} onChange={(e) => setPassword(e.target.value)}
              autoComplete={mode === "login" ? "current-password" : "new-password"} required minLength={4} />
          </label>
          {error && <p role="alert" className="text-sm font-bold" style={{ color: "#e11d48" }}>{error}</p>}
          <button className="btn btn-teal" disabled={busy}>
            {busy ? "…" : mode === "login" ? "Log in" : "Create account"}
          </button>
        </form>
      </div>
    </div>
  );
}
