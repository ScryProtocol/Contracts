import { motion, AnimatePresence } from "framer-motion";

export default function EloBadge({ icon: Icon, label, value, tone }) {
  return (
    <div className="card px-4 py-3 flex items-center gap-3" style={{ background: tone }}>
      <Icon size={22} aria-hidden />
      <div>
        <div className="text-xs font-black uppercase tracking-wide opacity-70">{label}</div>
        <AnimatePresence mode="popLayout" initial={false}>
          <motion.div key={value} initial={{ y: 8, opacity: 0 }} animate={{ y: 0, opacity: 1 }}
            className="text-2xl font-black tabular-nums">
            {value}
          </motion.div>
        </AnimatePresence>
      </div>
    </div>
  );
}
