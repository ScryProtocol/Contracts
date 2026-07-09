const POUR_DRIPS = [
  ["3%", 8, 28, "#ff5d67", 0.05],
  ["11%", 5, 16, "#ff5d67", 0.22],
  ["22%", 9, 38, "#ffc928", 0.08],
  ["34%", 6, 22, "#43c59e", 0.3],
  ["48%", 8, 31, "#5577ff", 0.12],
  ["62%", 5, 18, "#5577ff", 0.4],
  ["73%", 9, 36, "#9a70ff", 0.18],
  ["86%", 6, 24, "#ff8f3d", 0.28],
  ["95%", 7, 31, "#ff5d67", 0.1],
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
    <div className="paint-canopy" aria-hidden>
      <span className="paint-band band-coral" />
      <span className="paint-band band-yellow" />
      <span className="paint-band band-mint" />
      <span className="paint-band band-blue" />
      <span className="paint-band band-violet" />
      <span className="paint-band band-orange" />
      {POUR_DRIPS.map(([x, w, h, c, d], i) => <Drip key={i} x={x} w={w} h={h} c={c} d={d} />)}
    </div>
  );
}

export function Smear({ tone = "coral", drips = [], className = "", children }) {
  return (
    <span className={`paint-smear paint-smear-${tone} ${className}`}>
      {children}
      {drips.map(([x, w, h, d], i) => (
        <span key={i} aria-hidden className="drip" style={{ left: x, width: w, height: h, "--w": `${w}px`, "--d": `${d}s` }} />
      ))}
    </span>
  );
}

export function Tape({ pos = "c", tone = "yellow" }) {
  return <span aria-hidden className={`tape tape-${pos} tape-${tone}`} />;
}

export function Wordmark({ big = false, light = false }) {
  return (
    <span className={`wordmark ${big ? "wordmark-big" : ""} ${light ? "wordmark-light" : ""}`}>
      <span className="wordmark-pv">Pv</span>
      <span className="wordmark-paint">Paint</span>
      <span className="wordmark-dot" aria-hidden />
    </span>
  );
}

export function Rosette() {
  return (
    <svg className="rosette" viewBox="0 0 80 105" width="86" height="112" role="img" aria-label="Winner">
      <path d="M28 55 23 101 40 88 57 101 52 55Z" fill="#5577ff" stroke="#2e2344" strokeWidth="3" />
      <path d="m40 4 8 9 12-2 3 12 11 5-5 11 5 11-11 5-3 12-12-2-8 9-8-9-12 2-3-12-11-5 5-11-5-11 11-5 3-12 12 2Z" fill="#ffc928" stroke="#2e2344" strokeWidth="3" strokeLinejoin="round" />
      <circle cx="40" cy="39" r="20" fill="#fff8ec" stroke="#2e2344" strokeWidth="3" />
      <text x="40" y="46" textAnchor="middle" fontSize="22" fontWeight="900" fill="#ff5d67" fontFamily="Bricolage Grotesque, sans-serif">1</text>
    </svg>
  );
}

export function CanvasFrame({ src, alt, plaque, tag, winner = false, tilt, className = "" }) {
  return (
    <figure className={`art-frame ${tilt ? `tilt-${tilt}` : ""} ${className}`}>
      <Tape pos="tl" tone={tilt === "r" ? "blue" : "coral"} />
      <Tape pos="tr" tone={tilt === "r" ? "mint" : "yellow"} />
      {winner && <Rosette />}
      <div className="art-mat">
        {src ? (
          <img className="frame-art" src={src} alt={alt} />
        ) : (
          <div className="frame-art frame-blank"><span>still drying…</span></div>
        )}
      </div>
      <figcaption className="frame-foot">
        <span className="plaque">{plaque}</span>
        {tag && <span className="marker-tag">{tag}</span>}
      </figcaption>
    </figure>
  );
}

export function Splat({ className = "", color = "#ff5d67", size = 42 }) {
  return (
    <svg className={`paint-splat ${className}`} width={size} height={size} viewBox="0 0 52 52" aria-hidden>
      <path fill={color} d="M27 1c4 1 3 8 7 9 4 2 8-5 11-1 3 3-3 7-1 10 2 4 9 1 8 6-1 4-8 3-9 7-1 3 6 7 2 10-3 2-7-4-10-2-4 2 0 9-5 10-5 0-4-8-8-8-4 0-5 7-10 5-5-3 1-8-1-12-2-4-9 0-10-5 0-5 8-4 9-8 0-4-7-5-6-10 1-5 8-1 9-5 2-4-5-7-2-11 2-4 7 2 10 0 4-2 1-9 5-10Z" />
    </svg>
  );
}

export function StudioStamp({ children }) {
  return <span className="studio-stamp">{children}</span>;
}
