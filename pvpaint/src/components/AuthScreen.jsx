import { useState } from "react";
import { api, setToken } from "../lib/api.js";
import { Tape, Wordmark, Splat } from "./studio.jsx";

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
    <div className="min-h-screen grid place-items-center p-6 relative overflow-hidden">
      <div className="w-full max-w-sm relative">
        <div className="text-center relative z-10">
          <h1 className="inline-block">
            <Wordmark big />
          </h1>
          <p className="mt-6 text-pink-500/80 font-bold tracking-tight">
            blind duels · cute canvases · happy juries ✨
          </p>
          <div className="flex justify-center gap-2 mt-3">
            <Splat size={19} color="#ffd93d" />
            <Splat size={25} color="#6bcb77" />
            <Splat size={16} color="#4d96ff" />
            <Splat size={20} color="#ff7f6b" />
          </div>
        </div>

        <div className="card relative mt-7 p-7 pt-9 tilt-r border-[#ffe0ec]">
          <Tape pos="c" />
          <div className="flex gap-2 mb-1" role="tablist" aria-label="Log in or sign up">
            {["login", "register"].map((m) => (
              <button
                key={m}
                type="button"
                role="tab"
                aria-selected={mode === m}
                className={`btn flex-1 text-sm py-2.5 ${mode === m ? "btn-ink" : "btn-line"}`}
                onClick={() => { setMode(m); setError(null); }}
              >
                {m === "login" ? "✨ Log in" : "🌈 Sign up"}
              </button>
            ))}
          </div>
          <form onSubmit={submit} className="mt-6 grid gap-4">
            <label className="grid gap-1.5">
              <span className="eyebrow">your cute artist name</span>
              <input
                type="text"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                autoComplete="username"
                required
                minLength={3}
                maxLength={20}
                placeholder="artlover42"
              />
            </label>
            <label className="grid gap-1.5">
              <span className="eyebrow">secret password</span>
              <input
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                autoComplete={mode === "login" ? "current-password" : "new-password"}
                required
                minLength={4}
                placeholder="••••••"
              />
            </label>
            {error && (
              <p role="alert" className="text-sm font-bold text-pink-600">
                {error} 😢
              </p>
            )}
            <button className="btn btn-primary text-lg mt-1 py-[14px]" disabled={busy}>
              {busy ? "🎨 mixing colors…" : mode === "login" ? "Enter the studio →" : "Join the fun!"}
            </button>
          </form>
        </div>

        <div className="text-center mt-6 text-xs opacity-60 flex items-center justify-center gap-1.5">
          <span>no ai.</span> <span className="text-pink-500">just paint + friends.</span>
        </div>
      </div>
    </div>
  );
}
