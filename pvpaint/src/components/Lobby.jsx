import { useEffect, useState } from "react";
import { Brush, Star, LogOut } from "lucide-react";
import { api } from "../lib/api.js";
import { Wordmark, Tape, Splat, PaintBlob, PaintPalette } from "./studio.jsx";
import Leaderboard from "./Leaderboard.jsx";

// V2 juicier colorful drips on the doors
const DOOR_DRIPS = {
  pink: [
    ["6%", 9, 35, 0.02], ["15%", 5, 19, 0.32], ["24%", 8, 44, 0.09],
    ["36%", 4, 23, 0.48], ["49%", 7, 31, 0.14], ["61%", 5, 39, 0.55],
    ["73%", 8, 18, 0.22], ["86%", 4, 27, 0.39],
  ],
  sky: [
    ["7%", 8, 32, 0.06], ["18%", 5, 21, 0.41], ["29%", 9, 38, 0.11],
    ["42%", 4, 26, 0.51], ["55%", 7, 29, 0.17], ["67%", 5, 42, 0.6],
    ["79%", 6, 16, 0.25], ["90%", 4, 33, 0.35],
  ],
};

function Door({ tone, title, sub, eloLabel, elo, cta, emoji, onClick }) {
  return (
    <section className={`door door-${tone}`}>
      {DOOR_DRIPS[tone].map(([x, w, h, d], i) => (
        <span
          key={i}
          aria-hidden
          className="drip"
          style={{ left: x, width: w, height: h, "--w": `${w}px`, "--d": `${d}s` }}
        />
      ))}
      <div>
        <h2 className="font-display font-black text-4xl tracking-[-1.5px] flex items-center gap-3 drop-shadow">
          <span className="text-4xl">{emoji}</span> {title}
        </h2>
        <p className="mt-1.5 font-semibold text-white/90 max-w-[30ch]">{sub}</p>
      </div>
      <div className="flex items-end justify-between gap-3 flex-wrap">
        <div>
          <div className="eyebrow text-white/70">{eloLabel}</div>
          <div className="font-score font-black text-5xl tabular-nums leading-none mt-0.5 text-white drop-shadow">{elo}</div>
        </div>
        <button className="btn bg-white text-pink-600 font-black shadow-[0_4px_0_#ffe0ec]" onClick={onClick}>{cta}</button>
      </div>
      <PaintBlob size={18} color={tone === "pink" ? "#fff" : "#c1d9ff"} className="absolute bottom-4 right-4 opacity-40" />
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
    <div className="max-w-5xl mx-auto grid gap-7">
      <header className="flex flex-wrap items-center justify-between gap-3 relative z-10">
        <div className="flex items-center gap-3">
          <Wordmark />
          <div className="flex items-center gap-1">
            <Splat size={24} color="#ffd93d" />
            <PaintPalette />
          </div>
        </div>
        <div className="flex items-center gap-2.5">
          <span className="swatch">👋 {user.username}</span>
          <button className="btn btn-ghost text-sm py-2 px-4" onClick={onLogout}>
            <LogOut size={14} /> bye!
          </button>
        </div>
      </header>

      <div className="grid sm:grid-cols-2 gap-4">
        <Door
          tone="pink"
          emoji="🖌️"
          title="Paint!"
          sub="Same prompt. 3 minutes. Blind. Make the cutest painting ever."
          eloLabel="Painter Elo"
          elo={user.drawerElo}
          cta="🎨 Queue to paint"
          onClick={() => onQueue("drawer")}
        />
        <Door
          tone="sky"
          emoji="⭐"
          title="Judge!"
          sub="Score both cute canvases. Be a fair & honest art critic."
          eloLabel="Critic Elo"
          elo={user.criticElo}
          cta="🌟 Queue to judge"
          onClick={() => onQueue("critic")}
        />
      </div>

      <div className="grid md:grid-cols-2 gap-4">
        <Leaderboard title="🏆 Top painters" rows={boards.drawers} cols={["elo", "matches", "wins"]} />
        <Leaderboard title="🌟 Top critics" rows={boards.critics} cols={["elo", "matches"]} />
      </div>

      <section className="card relative p-6 pt-7">
        <Tape pos="c" />
        <h2 className="font-display font-black text-xl flex items-center gap-2">
          🖼️ Fresh off the easel
        </h2>
        {recent.length === 0 && (
          <p className="mt-3 text-ink/60 font-medium">No duels yet — be the first to hang something adorable!</p>
        )}
        <ul className="mt-2.5 grid gap-0.5">
          {recent.map((m) => (
            <li
              key={m.id}
              className="flex flex-wrap items-baseline gap-x-3 gap-y-0.5 py-2.5 border-t border-[#ffeaf2] first:border-t-0 first:pt-0 last:pb-0 text-[15px]"
            >
              <span className="font-marker text-pink-600">“{m.prompt}”</span>
              <span className="font-score text-xs tabular-nums text-ink/70">
                {m.a.username} {m.scoreA ?? "–"} : {m.scoreB ?? "–"} {m.b.username}
              </span>
              <span className="swatch text-[10px] px-2 py-px">
                {m.winner === "tie" ? "tie 💕" : m.winner === "unrated" ? "unrated"
                  : `${(m.winner === "A" ? m.a : m.b).username} won`}
              </span>
            </li>
          ))}
        </ul>
      </section>

      <div className="text-center text-[10px] opacity-50 tracking-[1px] flex items-center justify-center gap-2 pt-1">
        <PaintBlob size={14} color="#ff6b9d" /> THE DRIPPY STUDIO • NO AI • JUST PAINT + FRIENDS
      </div>
    </div>
  );
}
