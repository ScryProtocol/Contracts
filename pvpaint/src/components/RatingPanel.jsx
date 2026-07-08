export default function RatingPanel({ reveal, progress, onRate }) {
  return (
    <div className="card p-8 max-w-md mx-auto">
      <p className="font-black">“{reveal.prompt}”</p>
      <div className="flex gap-4 mt-4">
        {["A", "B"].map((s) => reveal.images[s]
          ? <img key={s} src={reveal.images[s]} alt={`Drawing ${s}`} className="w-40 h-40 border-2 bg-white" />
          : <div key={s} className="w-40 h-40 border-2 grid place-items-center">😴</div>)}
      </div>
      <p className="mt-2 font-semibold">{progress.count}/{progress.needed} critics have rated</p>
      {reveal.role === "critic" && !reveal.alreadyRated && (
        <button className="btn mt-3" onClick={() => onRate({ scoreA: 7, scoreB: 5 })}>
          Quick-rate 7 / 5 (placeholder)
        </button>
      )}
    </div>
  );
}
