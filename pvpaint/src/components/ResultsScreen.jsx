import { motion } from "framer-motion";
import { Brush, Star, Download, Home } from "lucide-react";

export default function ResultsScreen({ results, user, onQueueAgain, onLobby }) {
  const { winner, scoreA, scoreB, a, b, critics, images, you, prompt, matchId } = results;
  const headline =
    winner === "tie" ? "IT'S A TIE!" :
    winner === "unrated" ? "UNRATED — the judges never showed" :
    `${(winner === "A" ? a : b).username.toUpperCase()} WINS!`;
  const mySide = you.role === "drawer" ? you.side : null;

  function saveMine() {
    const link = document.createElement("a");
    link.href = images[mySide];
    link.download = `pvpaint-${matchId}.png`;
    link.click();
  }

  return (
    <div className="max-w-4xl mx-auto grid gap-4">
      <motion.header initial={{ scale: 0.7, opacity: 0 }} animate={{ scale: 1, opacity: 1 }}
        transition={{ type: "spring", stiffness: 300, damping: 18 }}
        className="card p-6 text-center" style={{ background: "var(--sun)" }}>
        <div className="text-xs font-black uppercase opacity-60">“{prompt}”</div>
        <h1 className="text-4xl font-black mt-1">{headline}</h1>
        {winner !== "unrated" && (
          <div className="text-2xl font-black tabular-nums mt-1">
            {scoreA.toFixed(2)} — {scoreB.toFixed(2)}
          </div>
        )}
      </motion.header>

      <div className="grid md:grid-cols-2 gap-4">
        {[["A", a], ["B", b]].map(([s, d]) => (
          <section key={s} className="card p-4 grid gap-2"
            style={winner === s ? { outline: "4px solid var(--teal)", outlineOffset: 2 } : undefined}>
            <div className="flex items-center justify-between">
              <h2 className="font-black">{d.username} <span className="opacity-50">({s})</span></h2>
              <EloDelta delta={d.eloDelta} after={d.eloAfter} />
            </div>
            {images[s] ? (
              <img src={images[s]} alt={`Drawing ${s} by ${d.username}`}
                className="w-full aspect-square object-contain bg-white border-4 rounded-2xl"
                style={{ borderColor: "var(--ink)" }} />
            ) : (
              <div className="w-full aspect-square grid place-items-center bg-white border-4 border-dashed rounded-2xl opacity-50 font-bold"
                style={{ borderColor: "var(--ink)" }}>
                😴 nothing submitted
              </div>
            )}
            {mySide === s && images[s] && (
              <button className="btn" onClick={saveMine}><Download size={16} /> Save my drawing</button>
            )}
          </section>
        ))}
      </div>

      {critics.length > 0 && (
        <section className="card p-5">
          <h2 className="font-black text-lg">The judges</h2>
          <table className="w-full mt-2 text-sm">
            <thead>
              <tr className="text-left opacity-60">
                <th>critic</th>
                <th className="text-right">A</th>
                <th className="text-right">B</th>
                <th className="text-right">err vs consensus</th>
                <th className="text-right">pick</th>
                <th className="text-right">Δ elo</th>
              </tr>
            </thead>
            <tbody>
              {critics.map((c) => (
                <tr key={c.userId} className="font-semibold">
                  <td>{c.username}{c.userId === user.id ? " (you)" : ""}</td>
                  <td className="text-right tabular-nums">{c.scoreA.toFixed(1)}</td>
                  <td className="text-right tabular-nums">{c.scoreB.toFixed(1)}</td>
                  <td className="text-right tabular-nums">{c.err.toFixed(2)}</td>
                  <td className="text-right">{c.correctPick ? "✓" : "✗"}</td>
                  <td className="text-right"><EloDelta delta={c.eloDelta} after={c.eloAfter} small /></td>
                </tr>
              ))}
            </tbody>
          </table>
          {critics.some((c) => c.commentA || c.commentB) && (
            <ul className="mt-3 grid gap-1 text-sm">
              {critics.flatMap((c) => [
                c.commentA && <li key={c.userId + "A"}><b>{c.username}</b> on A: “{c.commentA}”</li>,
                c.commentB && <li key={c.userId + "B"}><b>{c.username}</b> on B: “{c.commentB}”</li>,
              ]).filter(Boolean)}
            </ul>
          )}
        </section>
      )}

      <div className="grid sm:grid-cols-3 gap-3">
        <button className="btn btn-primary py-4" onClick={() => onQueueAgain("drawer")}>
          <Brush size={18} /> Draw again
        </button>
        <button className="btn btn-teal py-4" onClick={() => onQueueAgain("critic")}>
          <Star size={18} /> Judge next
        </button>
        <button className="btn py-4" onClick={onLobby}><Home size={18} /> Lobby</button>
      </div>
    </div>
  );
}

function EloDelta({ delta, after, small }) {
  const up = delta > 0;
  const zero = delta === 0;
  return (
    <motion.span initial={{ y: 10, opacity: 0 }} animate={{ y: 0, opacity: 1 }}
      transition={{ delay: 0.4, type: "spring", stiffness: 260 }}
      className={`inline-flex items-baseline gap-1 font-black tabular-nums ${small ? "" : "text-lg"}`}
      style={{ color: zero ? "inherit" : up ? "var(--teal)" : "var(--pink)" }}>
      {zero ? "±0" : `${up ? "+" : ""}${delta}`}
      <span className="opacity-50 text-xs font-bold">→ {after}</span>
    </motion.span>
  );
}
