import { useCallback, useEffect, useRef, useState } from "react";
import { Brush, Eraser, PaintBucket, Undo2, Redo2, Trash2, Check } from "lucide-react";
import Timer from "./Timer.jsx";

const SIZE = 1120;
const PALETTE = [
  "#1c1c1c", "#ffffff", "#e11d48", "#f97316", "#facc15", "#22c55e",
  "#0ea5e9", "#6366f1", "#a855f7", "#ec4899", "#8b5e3c", "#94a3b8",
];
const MAX_HISTORY = 30;

export default function DrawingCanvas({
  prompt, endsAt, opponent, oppStrokes, oppSubmitted, submitted, onSubmit, onActivity,
}) {
  const canvasRef = useRef(null);
  const ctxRef = useRef(null);
  const strokeRef = useRef(null); // {lastX, lastY} while pointer is down
  const undoRef = useRef([]);
  const redoRef = useRef([]);
  const strokesRef = useRef(0);
  const lastActivityAtRef = useRef(0);
  const [tool, setTool] = useState("brush");
  const [color, setColor] = useState("#1c1c1c");
  const [size, setSize] = useState(8);
  const [, bumpHist] = useState(0); // re-render for undo/redo disabled states

  useEffect(() => {
    const ctx = canvasRef.current.getContext("2d", { willReadFrequently: true });
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, SIZE, SIZE);
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    ctxRef.current = ctx;
  }, []);

  const pushUndo = useCallback(() => {
    undoRef.current.push(ctxRef.current.getImageData(0, 0, SIZE, SIZE));
    if (undoRef.current.length > MAX_HISTORY) undoRef.current.shift();
    redoRef.current = [];
    bumpHist((v) => v + 1);
  }, []);

  const bumpActivity = useCallback(() => {
    strokesRef.current += 1;
    const t = Date.now();
    if (t - lastActivityAtRef.current > 500) {
      lastActivityAtRef.current = t;
      onActivity(strokesRef.current);
    }
  }, [onActivity]);

  function canvasPoint(e) {
    const rect = canvasRef.current.getBoundingClientRect();
    return {
      x: (e.clientX - rect.left) * (SIZE / rect.width),
      y: (e.clientY - rect.top) * (SIZE / rect.height),
    };
  }

  function onPointerDown(e) {
    e.preventDefault();
    const p = canvasPoint(e);
    pushUndo();
    if (tool === "fill") {
      floodFill(ctxRef.current, Math.round(p.x), Math.round(p.y), color);
      bumpActivity();
      return;
    }
    canvasRef.current.setPointerCapture(e.pointerId);
    strokeRef.current = { lastX: p.x, lastY: p.y };
    const ctx = ctxRef.current;
    ctx.strokeStyle = tool === "eraser" ? "#ffffff" : color;
    ctx.lineWidth = tool === "eraser" ? size * 2 : size;
    ctx.beginPath();
    ctx.moveTo(p.x, p.y);
    ctx.lineTo(p.x + 0.01, p.y + 0.01); // renders a dot on a plain click
    ctx.stroke();
  }

  function onPointerMove(e) {
    const st = strokeRef.current;
    if (!st) return;
    const p = canvasPoint(e);
    const ctx = ctxRef.current;
    ctx.quadraticCurveTo(st.lastX, st.lastY, (st.lastX + p.x) / 2, (st.lastY + p.y) / 2);
    ctx.stroke();
    st.lastX = p.x;
    st.lastY = p.y;
  }

  function onPointerUp() {
    if (!strokeRef.current) return;
    strokeRef.current = null;
    bumpActivity();
  }

  const undo = useCallback(() => {
    const prev = undoRef.current.pop();
    if (!prev) return;
    redoRef.current.push(ctxRef.current.getImageData(0, 0, SIZE, SIZE));
    ctxRef.current.putImageData(prev, 0, 0);
    bumpHist((v) => v + 1);
  }, []);

  const redo = useCallback(() => {
    const next = redoRef.current.pop();
    if (!next) return;
    undoRef.current.push(ctxRef.current.getImageData(0, 0, SIZE, SIZE));
    ctxRef.current.putImageData(next, 0, 0);
    bumpHist((v) => v + 1);
  }, []);

  function clearAll() {
    pushUndo();
    ctxRef.current.fillStyle = "#ffffff";
    ctxRef.current.fillRect(0, 0, SIZE, SIZE);
  }

  useEffect(() => {
    function onKey(e) {
      if (!(e.ctrlKey || e.metaKey) || e.key.toLowerCase() !== "z") return;
      e.preventDefault();
      if (e.shiftKey) redo();
      else undo();
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [undo, redo]);

  const submit = useCallback(() => {
    onSubmit(canvasRef.current.toDataURL("image/png"));
  }, [onSubmit]);

  return (
    <div className="max-w-3xl mx-auto grid gap-4">
      <header className="card p-4 flex flex-wrap items-center gap-3 justify-between">
        <div>
          <div className="text-xs font-black uppercase opacity-60">Draw this</div>
          <div className="text-xl font-black">“{prompt}”</div>
        </div>
        <Timer endsAt={endsAt} onExpire={submit} />
      </header>

      <div className="card p-3 flex flex-wrap items-center gap-2" role="toolbar" aria-label="Drawing tools">
        {[["brush", Brush], ["eraser", Eraser], ["fill", PaintBucket]].map(([t, Icon]) => (
          <button key={t} className={`btn !px-3 ${tool === t ? "btn-primary" : ""}`}
            aria-pressed={tool === t} aria-label={t} onClick={() => setTool(t)}>
            <Icon size={18} />
          </button>
        ))}
        <span className="w-px h-8 opacity-20 mx-1" style={{ background: "var(--ink)" }} />
        {PALETTE.map((c) => (
          <button key={c} onClick={() => setColor(c)} aria-label={`color ${c}`}
            className="w-7 h-7 rounded-full border-2"
            style={{
              background: c, borderColor: "var(--ink)",
              outline: color === c ? "3px solid var(--grape)" : "none", outlineOffset: 2,
            }} />
        ))}
        <input type="color" value={color} onChange={(e) => setColor(e.target.value)}
          aria-label="Custom color" className="w-9 h-9 rounded-lg border-2" style={{ borderColor: "var(--ink)" }} />
        <label className="flex items-center gap-2 font-bold text-sm ml-1">
          <input type="range" min={2} max={48} value={size}
            onChange={(e) => setSize(+e.target.value)} aria-label="Brush size" />
          <span className="inline-block rounded-full" style={{
            background: "var(--ink)",
            width: Math.max(4, size / 2), height: Math.max(4, size / 2),
          }} />
        </label>
        <span className="w-px h-8 opacity-20 mx-1" style={{ background: "var(--ink)" }} />
        <button className="btn !px-3" onClick={undo} disabled={undoRef.current.length === 0} aria-label="Undo"><Undo2 size={18} /></button>
        <button className="btn !px-3" onClick={redo} disabled={redoRef.current.length === 0} aria-label="Redo"><Redo2 size={18} /></button>
        <button className="btn !px-3" onClick={clearAll} aria-label="Clear canvas"><Trash2 size={18} /></button>
      </div>

      <div className="grid sm:grid-cols-[1fr_auto] gap-4 items-start">
        <canvas
          ref={canvasRef} width={SIZE} height={SIZE}
          className="w-full max-w-[560px] aspect-square bg-white border-4 rounded-2xl touch-none cursor-crosshair"
          style={{ borderColor: "var(--ink)" }}
          onPointerDown={onPointerDown} onPointerMove={onPointerMove}
          onPointerUp={onPointerUp} onPointerLeave={onPointerUp}
          aria-label="Your drawing canvas"
        />
        <aside className="card p-4 min-w-[180px]">
          <div className="text-xs font-black uppercase opacity-60">Opponent</div>
          <div className="font-black">{opponent.username}</div>
          <div className="chip mt-2">elo {opponent.drawerElo}</div>
          {oppSubmitted ? (
            <p className="mt-3 font-bold" style={{ color: "var(--teal)" }}>✅ Submitted!</p>
          ) : (
            <p className="mt-3 font-bold flex items-center gap-2">
              <span className="w-2.5 h-2.5 rounded-full animate-pulse" style={{ background: "var(--pink)" }} />
              drawing… {oppStrokes} stroke{oppStrokes === 1 ? "" : "s"}
            </p>
          )}
        </aside>
      </div>

      <button className="btn btn-primary text-lg py-4" onClick={submit}>
        <Check /> {submitted ? "Update submission" : "Submit drawing"}
      </button>
      {submitted && !oppSubmitted && (
        <p className="text-center font-semibold opacity-60 -mt-2">
          Submitted — keep polishing and hit update until your opponent finishes.
        </p>
      )}
    </div>
  );
}

function floodFill(ctx, x, y, hexColor) {
  if (x < 0 || y < 0 || x >= SIZE || y >= SIZE) return;
  const img = ctx.getImageData(0, 0, SIZE, SIZE);
  const data = img.data;
  const startIdx = (y * SIZE + x) * 4;
  const target = [data[startIdx], data[startIdx + 1], data[startIdx + 2]];
  const fill = [
    parseInt(hexColor.slice(1, 3), 16),
    parseInt(hexColor.slice(3, 5), 16),
    parseInt(hexColor.slice(5, 7), 16),
  ];
  if (target[0] === fill[0] && target[1] === fill[1] && target[2] === fill[2]) return;
  const TOL = 32;
  const close = (i) =>
    Math.abs(data[i] - target[0]) <= TOL &&
    Math.abs(data[i + 1] - target[1]) <= TOL &&
    Math.abs(data[i + 2] - target[2]) <= TOL;
  const stack = [[x, y]];
  const seen = new Uint8Array(SIZE * SIZE);
  while (stack.length) {
    const [cx, cy] = stack.pop();
    const p = cy * SIZE + cx;
    if (seen[p]) continue;
    seen[p] = 1;
    const i = p * 4;
    if (!close(i)) continue;
    data[i] = fill[0];
    data[i + 1] = fill[1];
    data[i + 2] = fill[2];
    data[i + 3] = 255;
    if (cx > 0) stack.push([cx - 1, cy]);
    if (cx < SIZE - 1) stack.push([cx + 1, cy]);
    if (cy > 0) stack.push([cx, cy - 1]);
    if (cy < SIZE - 1) stack.push([cx, cy + 1]);
  }
  ctx.putImageData(img, 0, 0);
}
