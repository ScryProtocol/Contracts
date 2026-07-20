import { useState } from 'react';
import type { SpotPosition } from '@/lib/hooks/useSpot';
import { useSpotActions } from '@/lib/hooks/useSpot';
import { GlassCard } from '@/components/ui/GlassCard';
import { Button } from '@/components/ui/Button';
import { TextInput } from '@/components/ui/Field';
import { AmountChips } from '@/components/ui/AmountChips';
import { formatInterestRate, formatUnitsDisplay, shortAddress } from '@/lib/format';
import { formatUnits } from 'viem';

export function PositionCard({
  position,
  mode,
  onDone,
}: {
  position: SpotPosition;
  mode: 'lending' | 'borrowing';
  onDone?: () => void;
}) {
  const { allowBorrow, borrow, repay, isPending } = useSpotActions();
  const [amount, setAmount] = useState('');
  const [interest, setInterest] = useState(String(Number(position.interestRate)));

  const counterparty = mode === 'lending' ? position.friend : position.lender;
  const usedPct =
    position.allowable > 0n
      ? Math.min(100, Number((position.outstanding * 10000n) / position.allowable) / 100)
      : 0;

  const applyChip = (pct: number | 'max') => {
    const cap =
      mode === 'borrowing'
        ? position.available
        : position.allowable;
    if (pct === 'max') {
      setAmount(formatUnits(cap, position.decimals));
      return;
    }
    const v = (cap * BigInt(Math.round(pct * 1000))) / 1000n;
    setAmount(formatUnits(v, position.decimals));
  };

  return (
    <GlassCard className="p-4 sm:p-5">
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <span className="rounded-full bg-gradient-to-r from-pink-500/80 to-fuchsia-500/80 px-2.5 py-0.5 text-xs font-bold text-white">
          {shortAddress(counterparty)}
        </span>
        <span className="rounded-full bg-cyan-500/30 px-2.5 py-0.5 text-xs font-bold text-cyan-100">
          {position.symbol}
        </span>
        {position.interestRate > 0n && (
          <span className="rounded-full bg-white/10 px-2.5 py-0.5 text-xs font-semibold text-slate-200">
            {formatInterestRate(position.interestRate)}
          </span>
        )}
      </div>

      <div className="grid grid-cols-2 gap-3 text-sm">
        <Stat label="Limit" value={formatUnitsDisplay(position.allowable, position.decimals)} />
        <Stat
          label="Owed"
          value={formatUnitsDisplay(position.updatedTotalOwed, position.decimals)}
        />
        <Stat label="Borrowed" value={formatUnitsDisplay(position.totalBorrowed, position.decimals)} />
        <Stat label="Available" value={formatUnitsDisplay(position.available, position.decimals)} />
      </div>

      <div className="mt-3 h-2 overflow-hidden rounded-full bg-white/10">
        <div
          className="h-full rounded-full bg-gradient-to-r from-mint to-lilac transition-all"
          style={{ width: `${usedPct}%` }}
        />
      </div>

      <div className="mt-4 space-y-2">
        <TextInput
          type="number"
          min="0"
          step="any"
          placeholder="Amount"
          value={amount}
          onChange={(e) => setAmount(e.target.value)}
        />
        <AmountChips onSelect={applyChip} />

        {mode === 'lending' ? (
          <>
            <TextInput
              type="number"
              min="0"
              placeholder="Interest (50=5%)"
              value={interest}
              onChange={(e) => setInterest(e.target.value)}
            />
            <Button
              className="w-full"
              loading={isPending}
              onClick={async () => {
                await allowBorrow({
                  token: position.token,
                  friend: position.friend,
                  amount: amount || formatUnits(position.allowable, position.decimals),
                  interestRate: interest,
                });
                onDone?.();
              }}
            >
              Update allowance
            </Button>
          </>
        ) : (
          <div className="flex gap-2">
            <Button
              className="flex-1"
              loading={isPending}
              onClick={async () => {
                await borrow(position.token, position.lender, amount, position.decimals);
                setAmount('');
                onDone?.();
              }}
            >
              Borrow
            </Button>
            <Button
              className="flex-1"
              variant="ghost"
              loading={isPending}
              onClick={async () => {
                await repay(position.token, position.lender, amount, position.decimals);
                setAmount('');
                onDone?.();
              }}
            >
              Repay
            </Button>
          </div>
        )}
      </div>
    </GlassCard>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <p className="text-xs text-slate-400">{label}</p>
      <p className="tabular text-base font-bold text-white">{value}</p>
    </div>
  );
}
