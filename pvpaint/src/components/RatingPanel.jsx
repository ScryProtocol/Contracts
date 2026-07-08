import { useState } from "react";
import { motion } from "framer-motion";
import Timer from "./Timer.jsx";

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
    <div className="max-w-4xl mx-auto grid gap-4">
      <header className="card p-4 flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="text-xs font-black uppercase opacity-60">
            {critic ? "You're a judge — rate both" : "The judges are deliberating…"}
          </div>
          <div className="text-xl font-black">“{reveal.prompt}”</div>
        </div>
        <div className="flex items-center gap-2">
          <span className="chip">{progress.count}/{progress.needed} rated</span>
          {progress.ratingEndsAt && <Timer endsAt={progress.ratingEndsAt} warnMs={15_000} />}
        </div>
      </header>

      <div className="grid md:grid-cols-2 gap-4">
        {["A", "B"].map((s) => (
          <motion.section key={s} initial={{ y: 16, opacity: 0 }} animate={{ y: 0, opacity: 1 }}
            transition={{ delay: s === "A" ? 0 : 0.12 }} className="card p-4 grid gap-3">
            <h2 className="font-black text-lg">
              Drawing {s}
              {reveal.side === s && <span className="chip ml-2">you</span>}
            </h2>
            {reveal.images[s] ? (
              <img src={reveal.images[s]} alt={`Drawing ${s}`}
                className="w-full aspect-square object-contain bg-white border-4 rounded-2xl"
                style={{ borderColor: "var(--ink)" }} />
            ) : (
              <div className="w-full aspect-square grid place-items-center bg-white border-4 border-dashed rounded-2xl font-bold opacity-50"
                style={{ borderColor: "var(--ink)" }}>
                😴 nothing submitted
              </div>
            )}
            {critic && !sent && (
              <>
                <label className="grid gap-1 font-bold text-sm">
                  <span className="flex items-baseline justify-between">
                    Score
                    <output className="text-2xl font-black tabular-nums">{scores[s].toFixed(1)}</output>
                  </span>
                  <input type="range" min={0} max={10} step={0.5} value={scores[s]}
                    onChange={(e) => setScores({ ...scores, [s]: +e.target.value })}
                    aria-label={`Score for drawing ${s}, 0 to 10 in half steps`} />
                </label>
                <input type="text" maxLength={120} placeholder="one-line note (optional)"
                  value={comments[s]} onChange={(e) => setComments({ ...comments, [s]: e.target.value })}
                  aria-label={`Comment for drawing ${s}`} />
              </>
            )}
          </motion.section>
        ))}
      </div>

      {critic && !sent && (
        <button className="btn btn-primary text-lg py-4" onClick={submit}>
          Submit ratings ({scores.A.toFixed(1)} / {scores.B.toFixed(1)})
        </button>
      )}
      {critic && sent && (
        <p className="text-center font-bold opacity-60">Ratings in — waiting for the other judges…</p>
      )}
      {!critic && (
        <p className="text-center font-bold opacity-60">Hang tight — results land the moment all judges are in.</p>
      )}
    </div>
  );
}
