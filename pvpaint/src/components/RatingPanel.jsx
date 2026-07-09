import { useState } from "react";
import { motion } from "framer-motion";
import Timer from "./Timer.jsx";
import { CanvasFrame, Tape, Splat, PaintBlob } from "./studio.jsx";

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
    <div className="max-w-5xl mx-auto grid gap-5 pt-1">
      <header className="card relative p-4 pt-6 flex flex-wrap items-center justify-between gap-x-4 gap-y-2 tilt-r">
        <Tape pos="c" />
        <div className="min-w-0">
          <div className="eyebrow flex items-center gap-1.5">
            {critic ? "you’re on the jury! 🎨" : "jury is out…"} <PaintBlob size={14} color="#c77dff" />
          </div>
          <div className="font-marker text-pink-600 text-[22px] leading-tight">“{reveal.prompt}”</div>
        </div>
        <div className="flex items-center gap-2">
          <span className="swatch text-xs">{progress.count}/{progress.needed} scored</span>
          {progress.ratingEndsAt && <Timer endsAt={progress.ratingEndsAt} warnMs={15_000} />}
        </div>
      </header>

      <div className="grid md:grid-cols-2 gap-5">
        {["A", "B"].map((s) => (
          <motion.div
            key={s}
            initial={{ y: 16, opacity: 0, rotate: s === "A" ? -1 : 1 }}
            animate={{ y: 0, opacity: 1, rotate: s === "A" ? -1.2 : 1.1 }}
            transition={{ delay: s === "A" ? 0 : 0.08, type: "spring", stiffness: 160 }}
            className="grid gap-3 content-start"
          >
            <CanvasFrame
              src={reveal.images[s]}
              alt={`Canvas ${s}`}
              plaque={`Canvas ${s}`}
              tag={reveal.side === s ? "yours 💖" : undefined}
              tilt={s === "A" ? "l" : "r"}
            />
            {critic && !sent && (
              <div className="card p-4 grid gap-3">
                <label className="grid gap-1.5">
                  <span className="flex items-baseline justify-between px-0.5">
                    <span className="eyebrow">how cute is it?</span>
                    <output className="font-score font-black text-4xl text-pink-600 tabular-nums">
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
                      "--range-c": s === "A" ? "#ff6b9d" : "#4d96ff",
                      "--fill": `${scores[s] * 10}%`,
                    }}
                  />
                </label>
                <input
                  type="text"
                  maxLength={120}
                  placeholder="cute note? (optional)"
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
        <div className="max-w-xs mx-auto w-full">
          <button className="btn btn-primary w-full text-lg py-4" onClick={submit} disabled={sent}>
            Submit scores 🌟
          </button>
          <p className="text-center text-xs mt-2 opacity-60">half points encouraged. be kind but honest!</p>
        </div>
      )}
      {critic && sent && (
        <p className="text-center text-pink-600/70 font-semibold">
          scores in — waiting on the rest of the jury…
        </p>
      )}
      {!critic && (
        <p className="text-center text-pink-600/70 font-semibold">
          sit tight — the results are almost ready ✨
        </p>
      )}
    </div>
  );
}
