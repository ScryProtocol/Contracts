import { motion } from "framer-motion";
import { Brush, Star, Download, Home } from "lucide-react";
import { CanvasFrame, Smear, Tape, Splat, PaintBlob, Rosette } from "./studio.jsx";

export default function ResultsScreen({ results, user, onQueueAgain, onLobby }) {
  const { winner, scoreA, scoreB, a, b, critics, images, you, prompt, matchId } = results;
  const headline =
    winner === "tie" ? "DEAD HEAT — A TIE" :
    winner === "unrated" ? "UNRATED — NO JURY SHOWED" :
    `${(winner === "A" ? a : b).username.toUpperCase()} TAKES IT`;
  const mySide = you.role === "drawer" ? you.side : null;

  function saveMine() {
    const link = document.createElement("a");
    link.href = images[mySide];
    link.download = `pvpaint-${matchId}.png`;
    link.click();
  }

  return (
    <div className="max-w-5xl mx-auto grid gap-5 pt-1">
      <motion.header
        initial={{ scale: 0.8, opacity: 0 }}
        animate={{ scale: 1, opacity: 1 }}
        transition={{ type: "spring", stiffness: 240, damping: 18 }}
        className="text-center pt-2 relative"
      >
        <div className="font-marker text-pink-500/80">“{prompt}”</div>
        <div className="mt-2">
          <Smear
            tone={winner === "tie" ? "yellow" : "pink"}
            drips={[["7%", 7, 25, 0.08], ["28%", 9, 45, 0.01], ["56%", 6, 18, 0.55], ["77%", 8, 33, 0.17]]}
          >
            <h1 className="font-display font-black tracking-[-1.8px] text-4xl sm:text-[44px] px-1">
              {headline}
            </h1>
          </Smear>
        </div>
        {winner !== "unrated" && (
          <div className="font-score font-black text-3xl tabular-nums mt-7 text-pink-600 flex items-center justify-center gap-2">
            {scoreA.toFixed(2)} <span className="text-pink-400">—</span> {scoreB.toFixed(2)}
            <Splat size={18} color="#ffd93d" className="-mb-1" />
          </div>
        )}
        <div className="absolute -top-1 right-[12%]"><PaintBlob size={22} color="#ff6b9d" /></div>
      </motion.header>

      <div className="grid md:grid-cols-2 gap-5">
        {[["A", a], ["B", b]].map(([s, d]) => (
          <div key={s} className="grid gap-3 content-start">
            <CanvasFrame
              src={images[s]}
              alt={`Canvas ${s} by ${d.username}`}
              plaque={`${d.username} — ${s}`}
              tag={mySide === s ? "yours 💖" : undefined}
              winner={winner === s}
              tilt={s === "A" ? "l" : "r"}
            />
            <div className="card py-2.5 px-5 flex items-center justify-between gap-3">
              <span className="font-display font-black text-lg text-pink-600">{d.username}</span>
              <EloDelta delta={d.eloDelta} after={d.eloAfter} />
            </div>
            {mySide === s && images[s] && (
              <button className="btn btn-ink text-sm" onClick={saveMine}>
                <Download size={15} /> save my painting
              </button>
            )}
          </div>
        ))}
      </div>

      <div className="flex justify-center gap-3 pt-1">
        <Splat size={17} color="#ff6b9d" />
        <Splat size={21} color="#ffd93d" />
        <Splat size={15} color="#6bcb77" />
        <Splat size={19} color="#c77dff" />
      </div>

      {critics.length > 0 && (
        <section className="card relative p-6 pt-7">
          <Tape pos="c" />
          <h2 className="font-display font-black text-xl text-pink-600 flex items-center gap-2">
            the jury’s scores 🌟 <PaintBlob size={16} color="#c77dff" />
          </h2>
          <table className="sheet mt-3">
            <thead>
              <tr>
                <th>critic</th>
                <th className="num">A</th>
                <th className="num">B</th>
                <th className="num">err</th>
                <th className="num">pick</th>
                <th className="num">Δ elo</th>
              </tr>
            </thead>
            <tbody>
              {critics.map((c) => (
                <tr key={c.userId}>
                  <td>
                    <span className="font-display font-semibold">{c.username}</span>
                    {c.userId === user.id && <span className="marker-tag ml-2">you</span>}
                  </td>
                  <td className="num">{c.scoreA.toFixed(1)}</td>
                  <td className="num">{c.scoreB.toFixed(1)}</td>
                  <td className="num">{c.err.toFixed(2)}</td>
                  <td className="num font-bold" style={{ color: c.correctPick ? "#6bcb77" : "#ff6b9d" }}>
                    {c.correctPick ? "✓" : "✗"}
                  </td>
                  <td className="num"><EloDelta delta={c.eloDelta} after={c.eloAfter} small /></td>
                </tr>
              ))}
            </tbody>
          </table>
          {critics.some((c) => c.commentA || c.commentB) && (
            <ul className="mt-4 grid gap-1 text-sm">
              {critics.flatMap((c) => [
                c.commentA && (
                  <li key={c.userId + "A"} className="font-marker text-pink-600/90">
                    <span className="opacity-60">{c.username} on A:</span> “{c.commentA}”
                  </li>
                ),
                c.commentB && (
                  <li key={c.userId + "B"} className="font-marker text-pink-600/90">
                    <span className="opacity-60">{c.username} on B:</span> “{c.commentB}”
                  </li>
                ),
              ]).filter(Boolean)}
            </ul>
          )}
        </section>
      )}

      <div className="grid sm:grid-cols-3 gap-3 pt-1">
        <button className="btn btn-primary py-[15px]" onClick={() => onQueueAgain("drawer")}>
          <Brush size={17} /> paint again 🎨
        </button>
        <button className="btn btn-cobalt py-[15px]" onClick={() => onQueueAgain("critic")}>
          <Star size={17} /> judge more ⭐
        </button>
        <button className="btn btn-ghost py-[15px]" onClick={onLobby}>
          <Home size={17} /> back to studio
        </button>
      </div>
    </div>
  );
}

function EloDelta({ delta, after, small }) {
  const up = delta > 0;
  const zero = delta === 0;
  return (
    <motion.span
      initial={{ y: 10, opacity: 0 }}
      animate={{ y: 0, opacity: 1 }}
      transition={{ delay: 0.4, type: "spring", stiffness: 260 }}
      className={`inline-flex items-baseline gap-1 font-score font-bold tabular-nums ${small ? "" : "text-lg"}`}
      style={{ color: zero ? "inherit" : up ? "#6bcb77" : "#ff6b9d" }}
    >
      {zero ? "±0" : `${up ? "+" : ""}${delta}`}
      <span className="text-ink/55 text-xs font-bold">→ {after}</span>
    </motion.span>
  );
}
