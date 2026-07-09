import { motion, useReducedMotion } from "framer-motion";
import { ArrowLeft } from "lucide-react";
import { Tape } from "./studio.jsx";
import RankBadge from "./RankBadge.jsx";

export default function QueueScreen({ role, size, user, onCancel }) {
  const drawer = role === "drawer";
  const reduce = useReducedMotion();

  return (
    <main className="queue-stage">
      <section className="card queue-card">
        <Tape pos="c" tone={drawer ? "coral" : "blue"} />
        <div className="stir-wrap" aria-hidden>
          <motion.div
            className="stir"
            animate={reduce ? undefined : { rotate: 360 }}
            transition={{ repeat: Infinity, duration: drawer ? 5 : 7, ease: "linear" }}
          />
          <span className="stir-face"><i /><i /><b /></span>
          <span className="stir-brush" />
        </div>
        <span className="eyebrow">mixing up a match</span>
        <h1>{drawer ? "Looking for your art buddy…" : "Hanging two paintings for you…"}</h1>
        <p>{drawer ? "We’re finding a painter near your level. Wiggle your brush hand while you wait." : "The gallery crew is almost ready. Your good eye is very important around here."}</p>
        <div className="queue-rank">
          <span>matching from</span>
          <RankBadge
            rank={drawer ? user?.drawerRank : user?.criticRank}
            mmr={drawer ? user?.drawerMmr : user?.criticMmr}
            progress
          />
        </div>
        <div className="queue-dots" aria-hidden><i /><i /><i /></div>
        <div className="queue-count"><strong>{size}</strong> {size === 1 ? "creative soul" : "creative souls"} in the studio</div>
        <div><button className="btn btn-ghost" onClick={onCancel}><ArrowLeft size={17} /> Back to lobby</button></div>
      </section>
    </main>
  );
}
