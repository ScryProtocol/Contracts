const POUR_DRIPS = [
  ["4%", 13, 34, "#ff6f91", 0.02],
  ["13%", 8, 20, "#ff6f91", 0.18],
  ["24%", 12, 43, "#ffd35c", 0.08],
  ["38%", 9, 27, "#55d6c2", 0.28],
  ["51%", 14, 39, "#7477f7", 0.12],
  ["65%", 8, 22, "#7477f7", 0.36],
  ["76%", 12, 42, "#b47aea", 0.17],
  ["89%", 9, 28, "#ff9b6a", 0.25],
  ["97%", 12, 36, "#ff6f91", 0.06],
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
    <span className={`wordmark ${big ? "wordmark-big" : ""} ${light ? "wordmark-light" : ""}`} aria-label="PV Paint">
      <span className="wordmark-blob">pv</span>
      <span className="wordmark-paint">paint!</span>
      <svg className="wordmark-brush" viewBox="0 0 44 44" aria-hidden>
        <path d="M29 4 40 14 21 33l-11 3 3-11Z" fill="#ffd35c" stroke="currentColor" strokeWidth="2.6" strokeLinejoin="round" />
        <path d="m10 36-6 4 3-7 6-8 8 8Z" fill="#ff6f91" stroke="currentColor" strokeWidth="2.6" strokeLinejoin="round" />
        <path d="m28 9 7 7" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" />
      </svg>
    </span>
  );
}

export function StudioScene() {
  return (
    <div className="studio-scene" aria-label="A cheerful illustrated art studio with two easels">
      <div className="scene-window" aria-hidden>
        <span className="scene-sun" />
        <span className="scene-cloud scene-cloud-one" />
        <span className="scene-cloud scene-cloud-two" />
      </div>
      <div className="scene-garland" aria-hidden><i /><i /><i /><i /><i /></div>
      <div className="scene-shelf" aria-hidden>
        <span className="scene-jar jar-one"><i /><i /><i /></span>
        <span className="scene-jar jar-two"><i /><i /></span>
        <span className="scene-pot"><i /></span>
      </div>
      <div className="scene-easel easel-left" aria-hidden>
        <span className="easel-paper"><i className="paper-rainbow" /><i className="paper-star">★</i></span>
        <span className="easel-leg leg-a" /><span className="easel-leg leg-b" />
      </div>
      <div className="scene-easel easel-right" aria-hidden>
        <span className="easel-paper"><i className="paper-flower">✿</i><i className="paper-wave" /></span>
        <span className="easel-leg leg-a" /><span className="easel-leg leg-b" />
      </div>
      <div className="scene-stool" aria-hidden><span /></div>
      <div className="scene-paint-puddle puddle-one" aria-hidden />
      <div className="scene-paint-puddle puddle-two" aria-hidden />
      <span className="scene-spark spark-one" aria-hidden>✦</span>
      <span className="scene-spark spark-two" aria-hidden>✦</span>
    </div>
  );
}

export function Rosette() {
  return (
    <svg className="rosette" viewBox="0 0 86 112" width="86" height="112" role="img" aria-label="Winner">
      <path d="M29 57 24 107 43 92l19 15-6-50Z" fill="#7477f7" stroke="#332c4b" strokeWidth="3" strokeLinejoin="round" />
      <path d="m43 4 9 9 12-2 4 12 12 5-6 11 6 11-12 5-4 12-12-2-9 9-9-9-12 2-4-12-12-5 6-11-6-11 12-5 4-12 12 2Z" fill="#ffd35c" stroke="#332c4b" strokeWidth="3" strokeLinejoin="round" />
      <circle cx="43" cy="39" r="21" fill="#fffdf8" stroke="#332c4b" strokeWidth="3" />
      <text x="43" y="47" textAnchor="middle" fontSize="24" fontWeight="700" fill="#ff6f91" fontFamily="Fredoka, sans-serif">1</text>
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

export function Splat({ className = "", color = "#ff6f91", size = 42 }) {
  return (
    <svg className={`paint-splat ${className}`} width={size} height={size} viewBox="0 0 52 52" aria-hidden>
      <path fill={color} d="M27 1c4 1 3 8 7 9 4 2 8-5 11-1 3 3-3 7-1 10 2 4 9 1 8 6-1 4-8 3-9 7-1 3 6 7 2 10-3 2-7-4-10-2-4 2 0 9-5 10-5 0-4-8-8-8-4 0-5 7-10 5-5-3 1-8-1-12-2-4-9 0-10-5 0-5 8-4 9-8 0-4-7-5-6-10 1-5 8-1 9-5 2-4-5-7-2-11 2-4 7 2 10 0 4-2 1-9 5-10Z" />
    </svg>
  );
}

export function StudioStamp({ children }) {
  return <span className="studio-stamp">{children}</span>;
}
