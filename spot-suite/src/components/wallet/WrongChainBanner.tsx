import { useAccount, useSwitchChain } from 'wagmi';
import { isSupportedChain, chainLabel, SUPPORTED_CHAIN_IDS } from '@/lib/chains';
import { Button } from '@/components/ui/Button';

export function WrongChainBanner() {
  const { chainId, isConnected } = useAccount();
  const { switchChain, isPending } = useSwitchChain();

  if (!isConnected || isSupportedChain(chainId)) return null;

  return (
    <div className="glass-strong mx-auto mb-4 flex max-w-5xl flex-col gap-3 rounded-2xl border border-amber-300/25 bg-amber-400/10 px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
      <p className="text-sm text-amber-100">
        Unsupported network. Switch to Ethereum, Optimism, or Base to use Spot.
      </p>
      <div className="flex flex-wrap gap-2">
        {SUPPORTED_CHAIN_IDS.map((id) => (
          <Button
            key={id}
            variant="ghost"
            className="!py-1.5 !text-xs"
            loading={isPending}
            onClick={() => switchChain?.({ chainId: id })}
          >
            {chainLabel[id]}
          </Button>
        ))}
      </div>
    </div>
  );
}
