export default function Leaderboard({ title, rows, cols }) {
  return (
    <section className="card p-5">
      <h2 className="font-black text-lg">{title}</h2>
      {rows.length === 0 ? (
        <p className="opacity-60 mt-2 font-semibold">Nobody ranked yet.</p>
      ) : (
        <table className="w-full mt-2 text-sm">
          <thead>
            <tr className="text-left opacity-60">
              <th>#</th><th>player</th>
              {cols.map((c) => <th key={c} className="text-right">{c}</th>)}
            </tr>
          </thead>
          <tbody>
            {rows.map((r, i) => (
              <tr key={r.username} className="font-semibold">
                <td>{i + 1}</td>
                <td>{r.username}</td>
                {cols.map((c) => <td key={c} className="text-right tabular-nums">{r[c]}</td>)}
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </section>
  );
}
