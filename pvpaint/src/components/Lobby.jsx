import { useEffect, useState } from "react";
import { ArrowUpRight, Brush, Gamepad2, KeyRound, LogOut, ShieldCheck, Sparkles, Star, Users } from "lucide-react";
import { api } from "../lib/api.js";
import { Wordmark } from "./studio.jsx";
import Leaderboard from "./Leaderboard.jsx";
import RankBadge from "./RankBadge.jsx";

function ModeCard({ type, title, sub, rank, mmr, cta, onClick }) {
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
        <span>ranked MMR</span>
        <RankBadge rank={rank} mmr={mmr} compact />
      </div>
    </section>
  );
}

export default function Lobby({
  user, onQueue, onLogout, onFriendCreate, onFriendJoin, onFriendJudge,
}) {
  const [boards, setBoards] = useState({ drawers: [], critics: [] });
  const [recent, setRecent] = useState([]);
  const [friendCode, setFriendCode] = useState("");

  useEffect(() => {
    api("leaderboards").then(setBoards).catch(() => {});
    api("recent").then(({ matches }) => setRecent(matches)).catch(() => {});
  }, []);

  function updateCode(value) {
    setFriendCode(value.toUpperCase().replace(/[^A-HJ-NP-Z2-9]/g, "").slice(0, 6));
  }

  function joinFriend(event) {
    event.preventDefault();
    if (friendCode.length === 6) onFriendJoin(friendCode);
  }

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
          rank={user.drawerRank}
          mmr={user.drawerMmr}
          cta="Find my art buddy"
          onClick={() => onQueue("drawer")}
        />
        <ModeCard
          type="judge"
          title="Join the jury"
          sub="Two anonymous paintings need a kind, sharp-eyed human to give them a score."
          rank={user.criticRank}
          mmr={user.criticMmr}
          cta="See fresh art"
          onClick={() => onQueue("critic")}
        />
      </div>

      <section className="card friend-card">
        <div className="friend-card-copy">
          <span className="friend-off"><ShieldCheck size={15} /> friendly game · MMR off</span>
          <span className="eyebrow">bring your own art crew</span>
          <h2>Paint with friends</h2>
          <p>Open a private duel, share one six-character code, and invite up to three friends to judge. Friendly results never touch anyone’s MMR.</p>
          <button className="btn btn-ink" onClick={onFriendCreate}>
            <Gamepad2 size={18} /> Host a friendly duel
          </button>
        </div>
        <form className="friend-code-form" onSubmit={joinFriend}>
          <div className="friend-code-heading">
            <span className="friend-key"><KeyRound size={19} /></span>
            <div><strong>Have a code?</strong><small>Choose your seat at the table.</small></div>
          </div>
          <input
            value={friendCode}
            onChange={(event) => updateCode(event.target.value)}
            maxLength={6}
            inputMode="text"
            autoComplete="off"
            spellCheck={false}
            placeholder="ABC234"
            aria-label="Six-character friend code"
            className="friend-code-input"
          />
          <div className="friend-code-actions">
            <button className="btn btn-primary" type="submit" disabled={friendCode.length !== 6}>
              <Brush size={17} /> Join as painter
            </button>
            <button className="btn btn-blue" type="button" disabled={friendCode.length !== 6} onClick={() => onFriendJudge(friendCode)}>
              <Users size={17} /> Join the jury
            </button>
          </div>
        </form>
      </section>

      <div className="lower-grid">
        <Leaderboard title="Golden paintbrushes" tone="yellow" rows={boards.drawers} cols={["tier", "mmr", "matches", "wins"]} />
        <Leaderboard title="Gallery sweethearts" tone="blue" rows={boards.critics} cols={["tier", "mmr", "matches"]} />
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
