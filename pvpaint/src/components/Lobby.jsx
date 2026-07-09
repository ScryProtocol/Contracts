import { useEffect, useState } from "react";
import { ArrowUpRight, Brush, LogOut, Sparkles, Star } from "lucide-react";
import { api } from "../lib/api.js";
import { Wordmark } from "./studio.jsx";
import Leaderboard from "./Leaderboard.jsx";

function ModeCard({ type, title, sub, eloLabel, elo, cta, onClick }) {
  const painter = type === "paint";
  return (
    <section className={`mode-card mode-card-${type}`}>
      <div className="mode-content">
        <div>
          <span className="mode-number">{painter ? "01 · take the canvas" : "02 · join the jury"}</span>
          <h2>{title}</h2>
          <p>{sub}</p>
        </div>
        <button className="btn" onClick={onClick}>
          {painter ? <Brush size={18} /> : <Star size={18} />} {cta} <ArrowUpRight size={17} />
        </button>
      </div>
      <div className="mode-score">
        <span>{eloLabel}</span>
        <strong>{elo}</strong>
      </div>
    </section>
  );
}

export default function Lobby({ user, onQueue, onLogout }) {
  const [boards, setBoards] = useState({ drawers: [], critics: [] });
  const [recent, setRecent] = useState([]);

  useEffect(() => {
    api("leaderboards").then(setBoards).catch(() => {});
    api("recent").then(({ matches }) => setRecent(matches)).catch(() => {});
  }, []);

  return (
    <main className="studio-page">
      <header className="topbar">
        <Wordmark />
        <div className="user-cluster">
          <div className="avatar-splotch" aria-hidden>{user.username.slice(0, 1)}</div>
          <span className="swatch">{user.username}</span>
          <button className="btn btn-ghost" onClick={onLogout} aria-label="Log out">
            <LogOut size={16} /> Log out
          </button>
        </div>
      </header>

      <section className="lobby-intro">
        <div>
          <span className="studio-stamp"><Sparkles size={13} /> studio is open</span>
          <h1>Make a mess.<br /><em>Earn a masterpiece.</em></h1>
          <p>Pick your side of the studio. Paint blind or help the best work rise.</p>
        </div>
        <aside className="duel-note">Psst—your opponent never sees your canvas until brushes are down.</aside>
      </section>

      <div className="mode-grid">
        <ModeCard
          type="paint"
          title="Paint"
          sub="You both get one prompt and three minutes. Trust your brush, not your opponent."
          eloLabel="Painter elo"
          elo={user.drawerElo}
          cta="Find a rival"
          onClick={() => onQueue("drawer")}
        />
        <ModeCard
          type="judge"
          title="Judge"
          sub="Score two anonymous pieces. Taste, fairness and calibration all count."
          eloLabel="Critic elo"
          elo={user.criticElo}
          cta="Join a jury"
          onClick={() => onQueue("critic")}
        />
      </div>

      <div className="lower-grid">
        <Leaderboard title="Painter wall of fame" tone="yellow" rows={boards.drawers} cols={["elo", "matches", "wins"]} />
        <Leaderboard title="Sharpest critics" tone="blue" rows={boards.critics} cols={["elo", "matches"]} />
      </div>

      <section className="card recent-card">
        <div className="board-head">
          <div>
            <span className="eyebrow">still wet</span>
            <h2>Fresh off the easel</h2>
          </div>
          <span className="board-icon"><Sparkles size={17} /></span>
        </div>
        {recent.length === 0 ? (
          <p className="board-empty">The gallery is empty. Your first match could be the opening piece.</p>
        ) : (
          <ul className="recent-list">
            {recent.map((m) => (
              <li className="recent-row" key={m.id}>
                <span className="recent-prompt">“{m.prompt}”</span>
                <span className="recent-score">{m.a.username} {m.scoreA ?? "–"} : {m.scoreB ?? "–"} {m.b.username}</span>
                <span className="swatch">
                  {m.winner === "tie" ? "tie" : m.winner === "unrated" ? "unrated" : `${(m.winner === "A" ? m.a : m.b).username} won`}
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>
    </main>
  );
}
