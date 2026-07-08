import { motion } from "framer-motion";
import { Brush, Star } from "lucide-react";

export default function QueueScreen({ role, size, onCancel }) {
  const drawer = role === "drawer";
  return (
    <div className="min-h-[70vh] grid place-items-center">
      <div className="card p-10 text-center max-w-sm">
        <motion.div
          animate={{ scale: [1, 1.15, 1] }} transition={{ repeat: Infinity, duration: 1.4 }}
          className="mx-auto w-16 h-16 grid place-items-center rounded-full border-4"
          style={{ borderColor: "var(--ink)", background: drawer ? "var(--pink)" : "var(--sky)" }}>
          {drawer ? <Brush color="#fff" /> : <Star color="#fff" />}
        </motion.div>
        <h2 className="text-2xl font-black mt-4">
          {drawer ? "Finding your opponent…" : "Waiting for drawings to judge…"}
        </h2>
        <p className="mt-1 opacity-60 font-semibold">{size} in queue</p>
        <button className="btn mt-5" onClick={onCancel}>Cancel</button>
      </div>
    </div>
  );
}
