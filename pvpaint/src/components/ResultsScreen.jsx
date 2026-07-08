export default function ResultsScreen({ results, onLobby }) {
  return (
    <div className="card p-8 max-w-md mx-auto">
      <h1 className="text-2xl font-black">Results: {results.winner}</h1>
      <pre className="mt-2 text-xs overflow-auto max-h-64">
        {JSON.stringify({ ...results, images: "…omitted…" }, null, 2)}
      </pre>
      <button className="btn mt-3" onClick={onLobby}>Back to lobby</button>
    </div>
  );
}
