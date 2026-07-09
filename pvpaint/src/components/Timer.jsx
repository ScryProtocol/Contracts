import { useEffect, useRef, useState } from "react";

export default function Timer({ endsAt, warnMs = 30_000, onExpire }) {
  const totalRef = useRef(Math.max(1000, endsAt - Date.now()));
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
  const frac = Math.min(1, left / totalRef.current);
  const warn = left <= warnMs && left > 0;
  const paint =
    frac > 0.5 ? "#43c59e" :
    frac > 0.22 ? "#ffc928" :
    "#ff5d67";

  return (
    <span className={`timer ${warn ? "timer-warn" : ""}`} aria-live="polite">
      <b>{Math.floor(s / 60)}:{String(s % 60).padStart(2, "0")}</b>
      <span className="timer-track">
        <span className="timer-fill" style={{ width: `${frac * 100}%`, background: paint }} />
      </span>
    </span>
  );
}
