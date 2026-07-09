export default function RankBadge({ rank, mmr, compact = false, progress = false }) {
  if (!rank) return null;
  const family = rank.key.split("-")[0];
  return (
    <span className={`tier-badge tier-${family} ${compact ? "tier-badge-compact" : ""}`}>
      <span className="tier-mark" aria-hidden>{rank.short}</span>
      <span className="tier-copy">
        <strong>{rank.label}</strong>
        {Number.isFinite(mmr) && <small>{mmr} MMR</small>}
        {progress && (
          <span className="tier-progress" aria-label={`${rank.progress}% toward ${rank.nextLabel ?? "rank cap"}`}>
            <i style={{ width: `${rank.progress}%` }} />
          </span>
        )}
      </span>
    </span>
  );
}
