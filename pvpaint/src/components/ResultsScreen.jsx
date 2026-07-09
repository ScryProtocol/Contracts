import { motion } from "framer-motion";
import { Brush, Download, Gamepad2, Home, ShieldCheck, Star } from "lucide-react";
import { CanvasFrame, Smear, Tape } from "./studio.jsx";
import RankBadge from "./RankBadge.jsx";

export default function ResultsScreen({ results, user, onQueueAgain, onFriendAgain, onLobby }) {
  const { winner, scoreA, scoreB, a, b, critics, images, you, prompt, matchId, ranked, friendCode } = results;
  const winnerName = winner === "A" ? a.username : b.username;
  const headline = winner === "tie" ? "Two peas in a paint pot!" : winner === "unrated" ? "The gallery got shy" : `${winnerName} gets the gold star!`;
  const mySide = you.role === "drawer" ? you.side : null;

  function saveMine() {
    const link = document.createElement("a");
    link.href = images[mySide];
    link.download = `pvpaint-${matchId}.png`;
    link.click();
  }

  return (
    <main className="match-layout">
      <motion.header
        initial={{ scale: .86, opacity: 0 }}
        animate={{ scale: 1, opacity: 1 }}
        transition={{ type: "spring", stiffness: 240, damping: 18 }}
        className="results-head"
      >
        <p className="results-prompt">“{prompt}”</p>
        <span className={ranked ? "ranked-result-tag" : "friend-off"}>
          {ranked ? "ranked · MMR counted" : <><ShieldCheck size={15} /> friendly {friendCode} · MMR off</>}
        </span>
        <Smear
          tone={winner === "tie" ? "yellow" : "coral"}
          drips={[["10%", 6, 21, .1], ["34%", 8, 34, .02], ["66%", 5, 16, .4], ["84%", 7, 27, .2]]}
        >
          <h1>{headline}</h1>
        </Smear>
        {winner !== "unrated" && (
          <div className="results-score">{scoreA.toFixed(2)} <span>—</span> {scoreB.toFixed(2)}</div>
        )}
      </motion.header>

      <div className="gallery-grid">
        {[["A", a], ["B", b]].map(([side, drawer]) => (
          <section key={side} className="gallery-entry">
            <CanvasFrame
              src={images[side]}
              alt={`Canvas ${side} by ${drawer.username}`}
              plaque={`canvas ${side}`}
              tag={mySide === side ? "your canvas" : undefined}
              winner={winner === side}
              tilt={side === "A" ? "l" : "r"}
            />
            <div className="card artist-strip">
              <strong>{drawer.username}</strong>
              <MmrChange entry={drawer} ranked={ranked} />
            </div>
            {mySide === side && images[side] && (
              <button className="btn btn-ink" onClick={saveMine}><Download size={16} /> Save my painting</button>
            )}
          </section>
        ))}
      </div>

      {critics.length > 0 && (
        <section className="card jury-card">
          <Tape pos="c" tone="yellow" />
          <span className="eyebrow">notes from nice humans</span>
          <h2>The jury’s sketchbook</h2>
          <table className="sheet">
            <thead>
              <tr><th>critic</th><th className="num">A</th><th className="num">B</th><th className="num">error</th><th className="num">pick</th><th className="num">MMR</th></tr>
            </thead>
            <tbody>
              {critics.map((critic) => (
                <tr key={critic.userId}>
                  <td className="player-name">{critic.username} {critic.userId === user.id && <span className="marker-tag">you</span>}</td>
                  <td className="num">{critic.scoreA.toFixed(1)}</td>
                  <td className="num">{critic.scoreB.toFixed(1)}</td>
                  <td className="num">{critic.err.toFixed(2)}</td>
                  <td className="num font-bold" style={{ color: critic.correctPick ? "#239a77" : "#e53b52" }}>{critic.correctPick ? "✓" : "×"}</td>
                  <td className="num"><MmrChange entry={critic} ranked={ranked} small /></td>
                </tr>
              ))}
            </tbody>
          </table>
          {critics.some((c) => c.commentA || c.commentB) && (
            <ul className="jury-comments">
              {critics.flatMap((critic) => [
                critic.commentA && <li key={`${critic.userId}A`}><strong>{critic.username} on A:</strong> “{critic.commentA}”</li>,
                critic.commentB && <li key={`${critic.userId}B`}><strong>{critic.username} on B:</strong> “{critic.commentB}”</li>,
              ]).filter(Boolean)}
            </ul>
          )}
        </section>
      )}

      <div className={`result-actions ${ranked ? "" : "result-actions-friend"}`}>
        {ranked ? (
          <>
            <button className="btn btn-primary" onClick={() => onQueueAgain("drawer")}><Brush size={17} /> Ranked paint again</button>
            <button className="btn btn-blue" onClick={() => onQueueAgain("critic")}><Star size={17} /> Judge ranked art</button>
          </>
        ) : (
          <button className="btn btn-primary" onClick={onFriendAgain}><Gamepad2 size={17} /> Host another friendly</button>
        )}
        <button className="btn btn-ghost" onClick={onLobby}><Home size={17} /> Studio lobby</button>
      </div>
    </main>
  );
}

function MmrChange({ entry, ranked, small = false }) {
  if (!ranked) return <span className="friend-off">MMR off</span>;
  const { mmrDelta: delta, mmrAfter: after, rankBefore, rankAfter } = entry;
  const color = delta === 0 ? "var(--muted)" : delta > 0 ? "#239a77" : "#e53b52";
  const changedRank = rankBefore?.key !== rankAfter?.key;
  return (
    <motion.span
      initial={{ y: 8, opacity: 0 }}
      animate={{ y: 0, opacity: 1 }}
      transition={{ delay: .35, type: "spring", stiffness: 260 }}
      className={`mmr-change ${small ? "mmr-change-small" : ""}`}
    >
      <span className="mmr-delta" style={{ color, fontSize: small ? ".72rem" : ".95rem" }}>
        {delta === 0 ? "±0" : `${delta > 0 ? "+" : ""}${delta}`}
        <small>→ {after}</small>
      </span>
      {!small && <RankBadge rank={rankAfter} compact />}
      {changedRank && !small && (
        <small className="rank-shift">
          {rankAfter.minMmr > rankBefore.minMmr ? "promoted" : "moved"} · {rankAfter.label}
        </small>
      )}
    </motion.span>
  );
}
