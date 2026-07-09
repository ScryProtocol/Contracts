export default function Leaderboard({ title, rows, cols }) {
  return (
    <section className="card p-5 pt-6">
      <h2 className="font-display font-black text-xl text-pink-600">{title}</h2>
      {rows.length === 0 ? (
        <p className="mt-3 text-ink/60 font-medium">no one on the wall yet — paint something cute!</p>
      ) : (
        <table className="sheet mt-3">
          <thead>
            <tr>
              <th className="w-9">#</th>
              <th>player</th>
              {cols.map((c) => <th key={c} className="num">{c}</th>)}
            </tr>
          </thead>
          <tbody>
            {rows.map((r, i) => (
              <tr key={r.username}>
                <td className="whitespace-nowrap font-bold">
                  {i + 1}
                  {i < 3 && <i className={`medal medal-${i + 1}`} aria-hidden />}
                </td>
                <td className="font-display font-bold text-pink-600">{r.username}</td>
                {cols.map((c) => <td key={c} className="num font-semibold">{r[c]}</td>)}
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </section>
  );
}
