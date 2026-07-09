import { useState } from "react";
import { motion } from "framer-motion";
import Timer from "./Timer.jsx";
import { CanvasFrame, Tape } from "./studio.jsx";

export default function RatingPanel({ reveal, progress, onRate }) {
  const critic = reveal.role === "critic";
  const [scores, setScores] = useState({ A: 5, B: 5 });
  const [comments, setComments] = useState({ A: "", B: "" });
  const [sent, setSent] = useState(Boolean(reveal.alreadyRated));

  function submit() {
    onRate({
      scoreA: scores.A, scoreB: scores.B,
      commentA: comments.A || undefined,
      commentB: comments.B || undefined,
    });
    setSent(true);
  }

  return (
    <main className="match-layout">
      <header className="card prompt-strip">
        <Tape pos="c" tone="blue" />
        <div className="prompt-copy">
          <span className="eyebrow">
            {reveal.ranked
              ? (critic ? "ranked jury · MMR on" : "your ranked work is in the gallery")
              : (critic ? "friendly jury · MMR off" : "friendly exhibition · MMR off")}
          </span>
          <h1>“{reveal.prompt}”</h1>
        </div>
        <div className="flex items-center gap-2">
          <span className="swatch">{progress.count}/{progress.needed} in</span>
          {progress.ratingEndsAt && <Timer endsAt={progress.ratingEndsAt} warnMs={15_000} />}
        </div>
      </header>

      <div className="gallery-grid">
        {["A", "B"].map((s) => (
          <motion.div
            key={s}
            initial={{ y: 14, opacity: 0 }}
            animate={{ y: 0, opacity: 1 }}
            transition={{ delay: s === "A" ? 0 : 0.1 }}
            className="gallery-entry"
          >
            <CanvasFrame
              src={reveal.images[s]}
              alt={`Canvas ${s}`}
              plaque={`Canvas ${s}`}
              tag={reveal.side === s ? "your canvas" : undefined}
              tilt={s === "A" ? "l" : "r"}
            />
            {critic && !sent && (
              <div className="card score-card">
                <label className="field">
                  <span className="score-top">
                    <span className="eyebrow">your happy little score · canvas {s}</span>
                    <output className="score-output">
                      {scores[s].toFixed(1)}
                    </output>
                  </span>
                  <input
                    type="range"
                    min={0}
                    max={10}
                    step={0.5}
                    value={scores[s]}
                    onChange={(e) => setScores({ ...scores, [s]: +e.target.value })}
                    aria-label={`Score for canvas ${s}`}
                    style={{
                      "--range-c": s === "A" ? "#ff5d67" : "#5577ff",
                      "--fill": `${scores[s] * 10}%`,
                    }}
                  />
                </label>
                <input
                  type="text"
                  maxLength={120}
                  placeholder="Leave a kind little note (optional)"
                  value={comments[s]}
                  onChange={(e) => setComments({ ...comments, [s]: e.target.value })}
                  aria-label={`Comment for canvas ${s}`}
                />
              </div>
            )}
          </motion.div>
        ))}
      </div>

      {critic && !sent && (
        <button className="btn btn-primary btn-wide" onClick={submit}>
          Seal my scorecard · {scores.A.toFixed(1)} / {scores.B.toFixed(1)}
        </button>
      )}
      {critic && sent && (
        <p className="gallery-status">Scorecard sealed with a sticker. Waiting for the rest of the jury…</p>
      )}
      {!critic && (
        <p className="gallery-status">Your paintings are on the wall. The verdict is almost ready.</p>
      )}
    </main>
  );
}
