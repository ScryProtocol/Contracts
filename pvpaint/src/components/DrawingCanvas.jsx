import { useCallback, useEffect, useRef, useState } from "react";
import { Brush, Eraser, PaintBucket, Undo2, Redo2, Trash2, Check } from "lucide-react";
import Timer from "./Timer.jsx";
import { Tape, Splat, PaintBlob } from "./studio.jsx";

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
    <div className="max-w-[1080px] mx-auto grid gap-5 pt-1">
      <header className="card relative p-4 pt-6 flex flex-wrap items-center justify-between gap-x-4 gap-y-2 tilt-l drip-header">
        <Tape pos="c" />
        <div className="min-w-0">
          <div className="eyebrow flex items-center gap-2">today’s prompt <PaintBlob size={15} color="#ff6b9d" /></div>
          <div className="font-marker text-pink-600 text-[22px] leading-tight tracking-[-0.3px]">“{prompt}”</div>
        </div>
        <Timer endsAt={endsAt} onExpire={submit} />
      </header>

      {/* V2 real wooden artist palette toolbar */}
      <div className="paint-palette mx-auto w-full max-w-[820px] flex flex-wrap items-center gap-x-1 gap-y-2 px-3 shadow-[0_3px_0_#8f623c]" role="toolbar" aria-label="Painting tools">
        <div className="flex items-center gap-1 pr-1">
          {[["brush", Brush], ["eraser", Eraser], ["fill", PaintBucket]].map(([t, Icon]) => (
            <button key={t} className="tool" aria-pressed={tool === t} aria-label={t} onClick={() => setTool(t)}>
              <Icon size={19} />
            </button>
          ))}
        </div>

        <span className="tray-rule hidden sm:block" aria-hidden />

        <div className="flex flex-wrap items-center gap-1.5 pl-0.5">
          {PALETTE.map((c, i) => (
            <button
              key={c}
              onClick={() => setColor(c)}
              aria-label={`color ${c}`}
              className={`well ${color === c ? "well-on" : ""}`}
              style={{ background: c, transform: `rotate(${((i % 5) - 2) * 7}deg)` }}
            />
          ))}
          <input
            type="color"
            value={color}
            onChange={(e) => setColor(e.target.value)}
            aria-label="Custom color"
            className="color-well"
          />
        </div>

        <span className="tray-rule hidden sm:block" aria-hidden />

        <div className="flex items-center gap-2 grow max-w-[170px] pl-1">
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
            className="inline-block rounded-full shrink-0 border-[3px] border-white"
            style={{ width: Math.max(7, size / 2), height: Math.max(7, size / 2), background: color, boxShadow: "0 2px 0 #e8c9a0" }}
            aria-hidden
          />
        </div>

        <span className="tray-rule hidden sm:block" aria-hidden />

        <div className="flex items-center gap-1">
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
      </div>

      <div className="grid lg:grid-cols-[1fr_210px] gap-5 items-start">
        <div className="frame relative">
          <Tape pos="tl" />
          <Tape pos="tr" />
          <canvas
            ref={canvasRef}
            width={SIZE}
            height={SIZE}
            className="frame-art touch-none cursor-crosshair"
            onPointerDown={onPointerDown}
            onPointerMove={onPointerMove}
            onPointerUp={onPointerUp}
            onPointerLeave={onPointerUp}
            aria-label="Your canvas"
          />
          {/* cute floating studio splats */}
          <Splat size={22} color="#ff6b9d" className="absolute -top-3 -left-3 scale-75" />
          <Splat size={18} color="#ffd93d" className="absolute -bottom-2 -right-2 scale-[0.6] rotate-12" />
        </div>

        <aside className="card relative p-4 pt-6 sm:w-[210px] tilt-r">
          <Tape pos="c" />
          <div className="eyebrow">other easel</div>
          <div className="font-display font-black text-xl leading-none mt-0.5 text-pink-600">{opponent.username}</div>
          <div className="swatch mt-2.5 text-xs">elo {opponent.drawerElo}</div>
          {oppSubmitted ? (
            <p className="mt-4 font-black text-sm text-teal-600">brushes down! submitted ✨</p>
          ) : (
            <p className="mt-3.5 font-semibold text-sm flex items-center gap-2 text-pink-500">
              <span className="w-2 h-2 rounded-full animate-pulse bg-pink-500" aria-hidden />
              <span className="font-score tabular-nums font-bold">{oppStrokes}</span>
              stroke{oppStrokes === 1 ? "" : "s"} so far
            </p>
          )}
          <div className="mt-4 text-[10px] opacity-50">they can’t see your painting until time’s up</div>
        </aside>
      </div>

      <div className="grid gap-1.5 max-w-[720px] mx-auto w-full">
        <button className="btn btn-primary text-lg py-[18px]" onClick={submit}>
          <Check size={20} /> {submitted ? "Update my painting ✨" : "Submit my painting!"}
        </button>
        {submitted && !oppSubmitted && (
          <p className="text-center text-pink-500/70 font-medium text-sm">
            sent! you can keep painting and resubmit 💖
          </p>
        )}
      </div>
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
