import { motion, useReducedMotion } from "framer-motion";
import { ArrowLeft } from "lucide-react";
import { Tape } from "./studio.jsx";

export default function QueueScreen({ role, size, onCancel }) {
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
        </div>
        <span className="eyebrow">matchmaking · live</span>
        <h1>{drawer ? "Finding your other half." : "A gallery needs your eye."}</h1>
        <p>{drawer ? "We’re pairing you with a painter near your level." : "Hold tight—we’ll bring in two finished canvases."}</p>
        <div className="queue-count"><strong>{size}</strong> {size === 1 ? "person" : "people"} in the studio</div>
        <div><button className="btn btn-ghost" onClick={onCancel}><ArrowLeft size={17} /> Back to lobby</button></div>
      </section>
    </main>
  );
}
