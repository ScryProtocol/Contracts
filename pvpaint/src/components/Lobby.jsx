import { useEffect, useState } from "react";
import { ArrowUpRight, Brush, LogOut, Sparkles, Star } from "lucide-react";
import { api } from "../lib/api.js";
import { Wordmark } from "./studio.jsx";
import Leaderboard from "./Leaderboard.jsx";

function ModeCard({ type, title, sub, eloLabel, elo, cta, onClick }) {
  const painter = type === "paint";
  return (
    <section className={`mode-card mode-card-${type}`}>
      <div className="mode-art" aria-hidden>
        {painter ? (
          <div className="mini-easel"><span><i>✦</i></span><b /><b /></div>
        ) : (
          <div className="mini-gallery"><span>♥</span><i>8.5</i><b>★</b></div>
        )}
      </div>
      <div className="mode-content">
        <div>
          <span className="mode-number">{painter ? "grab a brush" : "use your good eye"}</span>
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
        <div className="lobby-copy">
          <span className="studio-stamp"><Sparkles size={13} /> the studio is buzzing</span>
          <h1>What are we<br /><em>making today?</em></h1>
          <p>Pick your corner of the studio. Make something weird, or help the loveliest work find the wall.</p>
        </div>
        <div className="hero-doodle" aria-hidden>
          <span className="hero-paper"><i className="doodle-sun" /> <b>make<br />magic</b></span>
          <span className="hero-palette"><i /><i /><i /><i /></span>
          <span className="hero-pencil" />
        </div>
        <aside className="duel-note">Psst… your rival can’t peek until brushes are down. Promise!</aside>
      </section>

      <div className="mode-grid">
        <ModeCard
          type="paint"
          title="Paint a duel"
          sub="Same silly prompt, three speedy minutes, two totally different imaginations."
          eloLabel="Painter elo"
          elo={user.drawerElo}
          cta="Find my art buddy"
          onClick={() => onQueue("drawer")}
        />
        <ModeCard
          type="judge"
          title="Join the jury"
          sub="Two anonymous paintings need a kind, sharp-eyed human to give them a score."
          eloLabel="Critic elo"
          elo={user.criticElo}
          cta="See fresh art"
          onClick={() => onQueue("critic")}
        />
      </div>

      <div className="lower-grid">
        <Leaderboard title="Golden paintbrushes" tone="yellow" rows={boards.drawers} cols={["elo", "matches", "wins"]} />
        <Leaderboard title="Gallery sweethearts" tone="blue" rows={boards.critics} cols={["elo", "matches"]} />
      </div>

      <section className="card recent-card">
        <div className="board-head">
          <div>
            <span className="eyebrow">paint still squishy</span>
            <h2>Fresh from the studio</h2>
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
