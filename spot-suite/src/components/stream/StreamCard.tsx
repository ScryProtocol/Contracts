import type { StreamPosition } from '@/lib/hooks/useStream';
import { useStreamActions } from '@/lib/hooks/useStream';
import { GlassCard } from '@/components/ui/GlassCard';
import { Button } from '@/components/ui/Button';
import { formatUnitsDisplay, shortAddress } from '@/lib/format';
import type { Address } from 'viem';

export function StreamCard({
  position,
  mode,
  contractAddress,
  onDone,
}: {
  position: StreamPosition;
  mode: 'outgoing' | 'incoming';
  contractAddress?: Address;
  onDone?: () => void;
}) {
  const { claim, cancelStream, isPending } = useStreamActions(contractAddress);
  const other = mode === 'outgoing' ? position.recipient : position.streamer;

  return (
    <GlassCard className="p-4 sm:p-5">
      <div className="mb-3 flex flex-wrap gap-2">
        <span className="rounded-full bg-white/10 px-2.5 py-0.5 text-xs font-bold">
          {shortAddress(other)}
        </span>
        <span className="rounded-full bg-cyan-500/25 px-2.5 py-0.5 text-xs font-bold text-cyan-100">
          {position.symbol}
        </span>
        {position.once && (
          <span className="rounded-full bg-lilac/20 px-2.5 py-0.5 text-xs font-semibold text-lilac">
            once
          </span>
        )}
      </div>

      <div className="grid grid-cols-2 gap-3 text-sm">
        <div>
          <p className="text-xs text-slate-400">Allowable</p>
          <p className="tabular font-bold">
            {formatUnitsDisplay(position.allowable, position.decimals)}
          </p>
        </div>
        <div>
          <p className="text-xs text-slate-400">Claimable</p>
          <p className="tabular font-bold text-mint">
            {formatUnitsDisplay(position.claimable, position.decimals)}
          </p>
        </div>
        <div>
          <p className="text-xs text-slate-400">Streamed</p>
          <p className="tabular font-semibold">
            {formatUnitsDisplay(position.totalStreamed, position.decimals)}
          </p>
        </div>
        <div>
          <p className="text-xs text-slate-400">Window</p>
          <p className="tabular font-semibold">{formatWindow(Number(position.window))}</p>
        </div>
      </div>

      <div className="mt-4 flex gap-2">
        {mode === 'incoming' ? (
          <Button
            className="w-full"
            loading={isPending}
            disabled={position.claimable === 0n}
            onClick={async () => {
              await claim(position.token, position.streamer, position.recipient);
              onDone?.();
            }}
          >
            Claim
          </Button>
        ) : (
          <Button
            className="w-full"
            variant="danger"
            loading={isPending}
            onClick={async () => {
              await cancelStream(position.token, position.recipient);
              onDone?.();
            }}
          >
            Cancel stream
          </Button>
        )}
      </div>
    </GlassCard>
  );
}

function formatWindow(sec: number): string {
  if (sec >= 86400) return `${Math.round(sec / 86400)}d`;
  if (sec >= 3600) return `${Math.round(sec / 3600)}h`;
  if (sec >= 60) return `${Math.round(sec / 60)}m`;
  return `${sec}s`;
}
