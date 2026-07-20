import { useAccount, useConnect, useDisconnect, useSwitchChain } from 'wagmi';
import { shortAddress } from '@/lib/format';
import { chainLabel, isSupportedChain, SUPPORTED_CHAIN_IDS } from '@/lib/chains';
import { Button } from '@/components/ui/Button';

export function ConnectButton() {
  const { address, isConnected, chainId } = useAccount();
  const { connect, connectors, isPending } = useConnect();
  const { disconnect } = useDisconnect();
  const { switchChain } = useSwitchChain();

  if (!isConnected || !address) {
    return (
      <Button
        loading={isPending}
        onClick={() => {
          const c = connectors[0];
          if (c) connect({ connector: c });
        }}
      >
        Connect wallet
      </Button>
    );
  }

  return (
    <div className="flex items-center gap-2">
      {isSupportedChain(chainId) ? (
        <select
          className="field-input !w-auto !py-1.5 !text-xs"
          value={chainId}
          onChange={(e) => switchChain?.({ chainId: Number(e.target.value) })}
        >
          {SUPPORTED_CHAIN_IDS.map((id) => (
            <option key={id} value={id}>
              {chainLabel[id]}
            </option>
          ))}
        </select>
      ) : (
        <span className="rounded-lg border border-amber-400/30 bg-amber-400/10 px-2 py-1 text-xs text-amber-100">
          Wrong chain
        </span>
      )}
      <Button variant="ghost" className="!py-1.5 !text-xs" onClick={() => disconnect()}>
        {shortAddress(address)}
      </Button>
    </div>
  );
}
