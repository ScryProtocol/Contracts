import { useCallback, useEffect, useRef, useState } from "react";
import { Brush, Eraser, PaintBucket, Undo2, Redo2, Trash2, Check } from "lucide-react";
import Timer from "./Timer.jsx";
import { Tape } from "./studio.jsx";
import RankBadge from "./RankBadge.jsx";

const SIZE = 1120;
const PALETTE = [
  "#2e2344", "#ffffff", "#ff5d67", "#ff8f3d", "#ffc928", "#43c59e",
  "#27b9d4", "#5577ff", "#9a70ff", "#ed72b7", "#8a5b3d", "#8e96a3",
];
const MAX_HISTORY = 30;

export default function DrawingCanvas({
  prompt, endsAt, opponent, mode, friendCode, oppStrokes, oppSubmitted, submitted, onSubmit, onActivity,
}) {
  const canvasRef = useRef(null);
  const ctxRef = useRef(null);
  const strokeRef = useRef(null); // {lastX, lastY} while pointer is down
  const undoRef = useRef([]);
  const redoRef = useRef([]);
  const strokesRef = useRef(0);
  const lastActivityAtRef = useRef(0);
  const [tool, setTool] = useState("brush");
  const [color, setColor] = useState("#2e2344");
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
    <main className="match-layout">
      <header className="card prompt-strip">
        <Tape pos="c" tone="yellow" />
        <div className="prompt-copy">
          <span className="eyebrow">{mode === "friend" ? `friendly table · ${friendCode}` : "ranked canvas · MMR on"}</span>
          <h1>“{prompt}”</h1>
        </div>
        <Timer endsAt={endsAt} onExpire={submit} />
      </header>

      <div className="card tool-tray" role="toolbar" aria-label="Painting tools">
        {[["brush", Brush], ["eraser", Eraser], ["fill", PaintBucket]].map(([t, Icon]) => (
          <button key={t} className="tool" aria-pressed={tool === t} aria-label={t} onClick={() => setTool(t)}>
            <Icon size={19} />
          </button>
        ))}
        <span className="tray-rule" aria-hidden />
        {PALETTE.map((c, i) => (
          <button
            key={c}
            onClick={() => setColor(c)}
            aria-label={`color ${c}`}
            className={`well ${color === c ? "well-on" : ""}`}
            style={{ background: c, transform: `rotate(${((i % 3) - 1) * 5}deg)` }}
          />
        ))}
        <input
          type="color"
          value={color}
          onChange={(e) => setColor(e.target.value)}
          aria-label="Custom color"
          className="color-well"
        />
        <label className="brush-size">
          <input
            type="range"
            min={2}
            max={48}
            value={size}
            onChange={(e) => setSize(+e.target.value)}
            aria-label="Brush size"
            style={{ "--fill": `${((size - 2) / 46) * 100}%`, "--range-c": color }}
          />
          <span
            className="brush-preview"
            style={{ width: Math.max(5, size / 2.1), height: Math.max(5, size / 2.1), background: color }}
            aria-hidden
          />
        </label>
        <span className="tray-rule" aria-hidden />
        <button className="tool" onClick={undo} disabled={undoRef.current.length === 0} aria-label="Undo">
          <Undo2 size={18} />
        </button>
        <button className="tool" onClick={redo} disabled={redoRef.current.length === 0} aria-label="Redo">
          <Redo2 size={18} />
        </button>
        <button className="tool" onClick={clearAll} aria-label="Clear canvas">
          <Trash2 size={18} />
        </button>
      </div>

      <div className="drawing-stage">
        <div className="canvas-wrap">
          <canvas
            ref={canvasRef}
            width={SIZE}
            height={SIZE}
            className="drawing-canvas"
            onPointerDown={onPointerDown}
            onPointerMove={onPointerMove}
            onPointerUp={onPointerUp}
            onPointerLeave={onPointerUp}
            aria-label="Your canvas"
          />
        </div>
        <aside className="card opponent-card">
          <span className="eyebrow">painting beside you</span>
          <h2 className="opponent-name">{opponent.username}</h2>
          {mode === "friend" ? (
            <span className="friend-off">friendly · MMR off</span>
          ) : (
            <RankBadge rank={opponent.rank} mmr={opponent.drawerMmr} compact />
          )}
          {oppSubmitted ? (
            <p className="opponent-stat"><strong>Ta-da!</strong><br />Their canvas is ready.</p>
          ) : (
            <p className="opponent-stat">
              <span className="live-dot" aria-hidden />
              <span className="font-score tabular-nums font-bold">{oppStrokes}</span> stroke{oppStrokes === 1 ? "" : "s"}<br />and counting
            </p>
          )}
        </aside>
      </div>

      <div className="submit-block">
        <button className="btn btn-primary btn-wide" onClick={submit}>
          <Check size={19} /> {submitted ? "Update my masterpiece" : "Ta-da! Hang my painting"}
        </button>
        {submitted && !oppSubmitted && (
          <p className="submit-hint">Canvas sent. You can keep painting and resubmit while your opponent finishes.</p>
        )}
      </div>
    </main>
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
