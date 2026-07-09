/* PvPaint V2 — SUPER CUTE PAINTY ART STUDIO
   Thick drips, juicy splats, wooden easels, real painter vibes. */

const STRIPES = [
  ["#ff6b9d", "14%"],
  ["#ffd93d", "13%"],
  ["#6bcb77", "12%"],
  ["#4d96ff", "14%"],
  ["#c77dff", "13%"],
  ["#ff9f43", "13%"],
  ["#ff7f6b", "11%"],
  ["#5ce1e6", "10%"],
];

// [left, width, height, color, delay] — way more drippy for V2
const POUR_DRIPS = [
  ["2%", 8, 34, "#ff6b9d", 0.02],
  ["7%", 5, 21, "#ff6b9d", 0.38],
  ["12%", 9, 42, "#ffd93d", 0.07],
  ["19%", 4, 17, "#ffd93d", 0.51],
  ["25%", 7, 29, "#6bcb77", 0.15],
  ["31%", 5, 36, "#6bcb77", 0.49],
  ["38%", 8, 23, "#4d96ff", 0.04],
  ["46%", 4, 31, "#4d96ff", 0.58],
  ["52%", 6, 39, "#c77dff", 0.11],
  ["59%", 5, 16, "#c77dff", 0.46],
  ["66%", 9, 33, "#ff9f43", 0.22],
  ["74%", 4, 20, "#ff9f43", 0.37],
  ["80%", 7, 27, "#ff7f6b", 0.09],
  ["87%", 5, 35, "#ff7f6b", 0.62],
  ["93%", 6, 19, "#5ce1e6", 0.28],
];

export function Drip({ x, w, h, c, d = 0 }) {
  return (
    <span
      aria-hidden
      className="drip"
      style={{ left: x, width: w, height: h, background: c, "--w": `${w}px`, "--d": `${d}s` }}
    />
  );
}

export function Pour() {
  return (
    <div className="pour" aria-hidden>
      {STRIPES.map(([c, w], i) => (
        <i key={i} style={{ background: c, width: w }} />
      ))}
      {POUR_DRIPS.map(([x, w, h, c, d], i) => (
        <Drip key={i} x={x} w={w} h={h} c={c} d={d} />
      ))}
    </div>
  );
}

export function Smear({ tone = "pink", drips = [], className = "", children }) {
  return (
    <span className={`smear cute-smear smear-${tone} ${className}`}>
      {children}
      {drips.map(([x, w, h, d], i) => (
        <span
          key={i}
          aria-hidden
          className="drip"
          style={{ left: x, width: w, height: h, "--w": `${w}px`, "--d": `${d}s` }}
        />
      ))}
    </span>
  );
}

export function Tape({ pos = "c" }) {
  return <span aria-hidden className={`tape tape-${pos}`} />;
}

export function Wordmark({ big = false }) {
  if (big) {
    return (
      <div className="relative inline-flex items-center">
        <Splat size={34} color="#ffd93d" className="-left-6 -top-4 scale-[0.85] rotate-[-12deg]" aria-hidden />
        <Smear
          tone="pink"
          drips={[["9%", 7, 30, 0.1], ["33%", 9, 46, 0.03], ["61%", 6, 22, 0.45], ["79%", 8, 37, 0.18]]}
        >
          <span className="font-display font-black tracking-[-2px] text-[58px] sm:text-7xl drop-shadow-sm">PvPaint</span>
        </Smear>
        <Splat size={29} color="#6bcb77" className="-right-5 -bottom-3 scale-[0.72] rotate-[17deg]" aria-hidden />
      </div>
    );
  }
  return (
    <span className="inline-flex items-center gap-1.5 leading-none">
      <span className="font-display font-black tracking-[-1.5px] text-[29px] text-ink">PvPaint</span>
      <span aria-hidden className="text-3xl">🎨</span>
    </span>
  );
}

// V2 cute paint blob mascot
export function PaintBlob({ size = 28, color = "#ff6b9d", className = "" }) {
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" className={className} aria-hidden>
      <path
        fill={color}
        d="M16 3c3.8 0 6.6 1.6 8.2 4.2 1.6 2.6 1.5 5.7 3.5 7.6 1.8 1.7 5.3.8 5.3 4.4 0 3-3.1 4.1-5 5.2-1.9 1.1-2.8 3.6-5.4 4.1-3 .6-5.4-1.4-8.1-1.2-2.7.2-4.9 2.9-7.4 1.8-2.6-1.1-1.9-4.7-3.5-6.9C1.4 20 2.8 17 5 15.6 7.1 14.2 9 12 11 10 13 8 12.2 3 16 3z"
      />
      <circle cx="11" cy="12" r="1.6" fill="#fff" opacity="0.7" />
      <circle cx="20" cy="15" r="2.1" fill="#fff" opacity="0.55" />
    </svg>
  );
}

export function Rosette() {
  const petals = Array.from({ length: 10 }, (_, i) => {
    const a = (i / 10) * Math.PI * 2;
    return (
      <circle
        key={i}
        cx={(32 + Math.cos(a) * 16).toFixed(2)}
        cy={(32 + Math.sin(a) * 16).toFixed(2)}
        r="10"
      />
    );
  });
  return (
    <svg className="rosette" viewBox="0 0 64 90" width="78" height="98" role="img" aria-label="Winner!">
      <g fill="#ff85a1">
        {petals}
      </g>
      <circle cx="32" cy="32" r="20" fill="#ffd93d" />
      <circle cx="32" cy="32" r="14" fill="#fff" />
      <text
        x="32"
        y="36"
        textAnchor="middle"
        fontSize="13"
        fontWeight="900"
        fill="#ff6b9d"
        fontFamily="'Bricolage Grotesque', system-ui"
      >
        1
      </text>
      <path d="M26 48 L32 82 L38 48" fill="none" stroke="#ff6b9d" strokeWidth="5" strokeLinecap="round" />
      <circle cx="32" cy="82" r="5" fill="#ff6b9d" />
    </svg>
  );
}

// V2 — bigger juicier splat with more personality
export function Splat({ className = "", color = "#ff6b9d", size = 42 }) {
  return (
    <svg
      className={`paint-splat ${className}`}
      width={size}
      height={size}
      viewBox="0 0 48 48"
      aria-hidden
    >
      <path
        fill={color}
        d="M24 2c4.8 0 8.3 2.4 10.6 5.8 2 3 5.2 3.6 7.3 2.3 3.2-1.9 7.4 1.4 6 5.8-1 3.3 1.8 6.2 5.6 5.1 3.8-1 5.6 4 3 7.1-2.4 2.8-1 6 2.3 7.6 3.3 1.6 2.4 6-1.2 7-3.5 1-4.8 4.5-2.7 7.8 2 3-1 6.8-5.3 5.6-3.3-1-6.3 2-5.9 5.7.3 3.8-5 4.8-7.8 1.7-2.5-2.8-6.2-1.3-7 3-1 4.5-6.3 2.5-6-3.2.3-4.8-4.7-4.9-8.3-1.4-3.5-4.5-1.4-7.2-5.6-5.8-3.6 1.3-7.3-2.2-5-5.9 1.8-2.9-1-6.8 3.5-6.4 3.4.3 5.7-2.5 6.8-5.6 1-3 5.5-3.2 7.5-.2z"
      />
    </svg>
  );
}

// V2 real artist wooden palette
export function PaintPalette({ className = "" }) {
  return (
    <svg className={className} width="82" height="58" viewBox="0 0 82 58" aria-hidden>
      <path d="M8 12 Q8 4 18 4 L66 4 Q78 6 78 22 Q78 48 52 52 Q18 54 8 34 Z" fill="#d4a373" stroke="#8f623c" strokeWidth="5"/>
      <circle cx="21" cy="20" r="6.5" fill="#ff6b9d"/>
      <circle cx="38" cy="17" r="6.5" fill="#ffd93d"/>
      <circle cx="54" cy="21" r="6.5" fill="#6bcb77"/>
      <circle cx="29" cy="34" r="6" fill="#4d96ff"/>
      <circle cx="47" cy="35" r="6" fill="#c77dff"/>
      <circle cx="64" cy="32" r="5.5" fill="#ff9f43"/>
      <ellipse cx="62" cy="11" rx="7" ry="4" fill="#8f623c"/>
    </svg>
  );
}

// Cute brush stroke accent
export function BrushStroke({ className = "", color = "#ff6b9d" }) {
  return (
    <svg className={className} width="64" height="18" viewBox="0 0 64 18" aria-hidden>
      <path d="M3 9 Q14 3 26 8 Q40 13 52 6 Q59 4 61 9" fill="none" stroke={color} strokeWidth="5" strokeLinecap="round" opacity="0.9"/>
    </svg>
  );
}

export function CanvasFrame({ src, alt, plaque, tag, winner = false, tilt, className = "" }) {
  return (
    <figure className={`frame cute-frame ${tilt ? `tilt-${tilt}` : ""} ${className} canvas-easel`}>
      <Tape pos="tl" />
      <Tape pos="tr" />
      {winner && <Rosette />}
      {src ? (
        <img className="frame-art" src={src} alt={alt} />
      ) : (
        <div className="frame-art frame-blank">
          <span className="font-marker text-pink-500 text-xl -rotate-2">blank canvas ✨</span>
        </div>
      )}
      <figcaption className="frame-foot">
        <span className="plaque">{plaque}</span>
        {tag && <span className="marker-tag cute-tag">{tag}</span>}
      </figcaption>
      {/* V2 little paint drip accents on frame */}
      <span className="drip" style={{ left: "16%", width: "5px", height: "14px", background: "#ff6b9d", top: "100%", "--d": "0.1s" }} />
      <span className="drip" style={{ left: "82%", width: "4px", height: "11px", background: "#ffd93d", top: "100%", "--d": "0.55s" }} />
    </figure>
  );
}
