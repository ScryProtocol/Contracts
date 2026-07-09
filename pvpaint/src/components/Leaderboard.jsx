import { Crown, Star } from "lucide-react";
import RankBadge from "./RankBadge.jsx";

export default function Leaderboard({ title, rows, cols, tone = "yellow" }) {
  return (
    <section className={`card board-card board-card-${tone}`}>
      <div className="board-head">
        <div>
          <span className="eyebrow">community pinboard</span>
          <h2>{title}</h2>
        </div>
        <span className="board-icon" aria-hidden>{tone === "blue" ? <Star size={17} /> : <Crown size={17} />}</span>
      </div>
      {rows.length === 0 ? (
        <p className="board-empty">No names on the wall yet. There is plenty of room at the top.</p>
      ) : (
        <table className="sheet">
          <thead>
            <tr>
              <th className="w-9">rank</th>
              <th>artist</th>
              {cols.map((c) => <th key={c} className="num">{c}</th>)}
            </tr>
          </thead>
          <tbody>
            {rows.map((row, i) => (
              <tr key={row.username}>
                <td><span className={`rank rank-${i + 1}`}>{i + 1}</span></td>
                <td className="player-name">{row.username}</td>
                {cols.map((col) => (
                  <td key={col} className="num font-semibold">
                    {col === "tier" ? <RankBadge rank={row.rank} compact /> : row[col]}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </section>
  );
}
