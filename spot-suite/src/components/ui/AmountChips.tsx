export function AmountChips({ onSelect }: { onSelect: (pct: number | 'max') => void }) {
  const chips: { label: string; value: number | 'max' }[] = [
    { label: '25%', value: 0.25 },
    { label: '50%', value: 0.5 },
    { label: 'Max', value: 'max' },
  ];
  return (
    <div className="flex flex-wrap gap-2">
      {chips.map((c) => (
        <button
          key={c.label}
          type="button"
          onClick={() => onSelect(c.value)}
          className="rounded-lg border border-white/12 bg-white/5 px-2.5 py-1 text-xs font-semibold text-slate-200 transition hover:border-mint/40 hover:text-white"
        >
          {c.label}
        </button>
      ))}
    </div>
  );
}
