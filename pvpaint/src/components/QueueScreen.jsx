import { motion, useReducedMotion } from "framer-motion";
import { Tape, Splat, PaintBlob, PaintPalette } from "./studio.jsx";

export default function QueueScreen({ role, size, onCancel }) {
  const drawer = role === "drawer";
  const reduce = useReducedMotion();

  return (
    <div className="min-h-[70vh] grid place-items-center px-4">
      <div className="card relative p-9 pt-11 text-center max-w-sm w-full tilt-l border-4 border-[#ffe0ec]">
        <Tape pos="c" />
        <div className="flex justify-center mb-2">
          <PaintPalette />
        </div>
        <div className="stir-wrap mx-auto mb-1">
          <motion.div
            className="stir"
            animate={reduce ? undefined : { rotate: 360 }}
            transition={{ repeat: Infinity, duration: drawer ? 4.6 : 6.4, ease: "linear" }}
          />
        </div>
        <div className="flex justify-center gap-2 mb-3 -mt-1">
          <Splat size={19} color="#ff6b9d" />
          <Splat size={23} color="#ffd93d" />
          <Splat size={17} color="#6bcb77" />
          <PaintBlob size={17} color="#c77dff" />
        </div>
        <h2 className="font-display font-black text-3xl tracking-tight">
          {drawer ? "Mixing the paint..." : "Setting up the gallery..."}
        </h2>
        <p className="mt-1.5 text-ink/65 font-semibold">
          {drawer ? "looking for your painting partner 💕" : "waiting for beautiful art to rate"}
        </p>
        <div className="inline-flex items-center gap-2 mt-3 mb-1">
          <span className="font-score font-bold text-pink-600 text-xl tabular-nums">{size}</span>
          <span className="text-xs uppercase tracking-[2px] opacity-60">in the studio</span>
        </div>
        <button className="btn btn-ghost mt-4 text-sm" onClick={onCancel}>nevermind, take me back</button>
      </div>
    </div>
  );
}
