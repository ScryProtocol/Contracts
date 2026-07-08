import { useEffect, useRef, useState } from "react";

export default function Timer({ endsAt, warnMs = 30_000, onExpire }) {
  const [left, setLeft] = useState(() => Math.max(0, endsAt - Date.now()));
  const firedRef = useRef(false);

  useEffect(() => {
    firedRef.current = false;
    const id = setInterval(() => {
      const rem = Math.max(0, endsAt - Date.now());
      setLeft(rem);
      if (rem === 0 && !firedRef.current) {
        firedRef.current = true;
        onExpire?.();
      }
    }, 250);
    return () => clearInterval(id);
  }, [endsAt, onExpire]);

  const s = Math.ceil(left / 1000);
  const warn = left <= warnMs && left > 0;
  return (
    <span className={`chip tabular-nums ${warn ? "animate-pulse" : ""}`}
      style={warn ? { background: "#ffd6df" } : undefined} aria-live="polite">
      ⏱ {Math.floor(s / 60)}:{String(s % 60).padStart(2, "0")}
    </span>
  );
}
