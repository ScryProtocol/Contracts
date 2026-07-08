import { useEffect, useState } from "react";
import { Brush, Star, LogOut } from "lucide-react";
import { api } from "../lib/api.js";
import EloBadge from "./EloBadge.jsx";
import Leaderboard from "./Leaderboard.jsx";

export default function Lobby({ user, onQueue, onLogout }) {
  const [boards, setBoards] = useState({ drawers: [], critics: [] });
  const [recent, setRecent] = useState([]);

  useEffect(() => {
    api("leaderboards").then(setBoards).catch(() => {});
    api("recent").then(({ matches }) => setRecent(matches)).catch(() => {});
  }, []);

  return (
    <div className="max-w-5xl mx-auto grid gap-6">
      <header className="flex flex-wrap items-center gap-3 justify-between">
        <h1 className="text-4xl font-black tracking-tight">🎨 PvPaint</h1>
        <div className="flex items-center gap-2">
          <span className="chip">{user.username}</span>
          <button className="btn" onClick={onLogout}><LogOut size={16} /> Log out</button>
        </div>
      </header>

      <div className="grid sm:grid-cols-2 gap-4">
        <EloBadge icon={Brush} label="Drawer Elo" value={user.drawerElo} tone="var(--sun)" />
        <EloBadge icon={Star} label="Critic Elo" value={user.criticElo} tone="var(--sky)" />
      </div>

      <div className="grid sm:grid-cols-2 gap-4">
        <button className="btn btn-primary text-xl py-6" onClick={() => onQueue("drawer")}>
          <Brush /> Queue as Drawer
        </button>
        <button className="btn btn-teal text-xl py-6" onClick={() => onQueue("critic")}>
          <Star /> Queue as Critic
        </button>
      </div>

      <div className="grid md:grid-cols-2 gap-4">
        <Leaderboard title="Top Drawers" rows={boards.drawers} cols={["elo", "matches", "wins"]} />
        <Leaderboard title="Top Critics" rows={boards.critics} cols={["elo", "matches"]} />
      </div>

      <section className="card p-5">
        <h2 className="font-black text-lg">Recent matches</h2>
        {recent.length === 0 && <p className="opacity-60 mt-2 font-semibold">No matches yet — be the first!</p>}
        <ul className="mt-2 grid gap-1">
          {recent.map((m) => (
            <li key={m.id} className="flex flex-wrap gap-2 items-baseline text-sm">
              <span className="font-bold">“{m.prompt}”</span>
              <span>
                {m.a.username} {m.scoreA ?? "–"} : {m.scoreB ?? "–"} {m.b.username}
              </span>
              <span className="chip">
                {m.winner === "tie" ? "tie" : m.winner === "unrated" ? "unrated"
                  : `${(m.winner === "A" ? m.a : m.b).username} won`}
              </span>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}
