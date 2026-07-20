import { useState } from 'react';
import { useAccount } from 'wagmi';
import toast from 'react-hot-toast';
import { GlassCard } from '@/components/ui/GlassCard';
import { Button } from '@/components/ui/Button';
import { Field, TextInput } from '@/components/ui/Field';
import { EmptyState } from '@/components/ui/EmptyState';
import { useSubFronts } from '@/lib/hooks/useSub';
import { shortAddress } from '@/lib/format';
import { useStreamActions, useStreamPositions } from '@/lib/hooks/useStream';
import { getSubStreamAddress } from '@/lib/contracts/addresses';

export function FrontList() {
  const { address, chainId, isConnected } = useAccount();
  const { fronts, addFront, removeFront } = useSubFronts();
  const subStream = getSubStreamAddress(chainId);
  const { incoming, refetch } = useStreamPositions(subStream);
  const { batchClaim, isPending } = useStreamActions(subStream);

  const [name, setName] = useState('');
  const [addr, setAddr] = useState('');

  const myFronts = fronts;

  return (
    <div className="space-y-4">
      <GlassCard className="p-5">
        <h2 className="text-lg font-bold">Your fronts</h2>
        <p className="mt-1 text-sm text-slate-400">
          A front is an address people subscribe to. Brand metadata lives in this browser for v1.
        </p>
        <form
          className="mt-4 space-y-3"
          onSubmit={(e) => {
            e.preventDefault();
            try {
              addFront(addr || address || '', name);
              setName('');
              setAddr('');
              toast.success('Front saved');
            } catch (err) {
              toast.error(err instanceof Error ? err.message : 'Failed');
            }
          }}
        >
          <Field label="Display name">
            <TextInput value={name} onChange={(e) => setName(e.target.value)} placeholder="Studio" required />
          </Field>
          <Field label="Front address" hint="Defaults to your connected wallet if empty">
            <TextInput
              value={addr}
              onChange={(e) => setAddr(e.target.value)}
              placeholder={address || '0x…'}
            />
          </Field>
          <Button type="submit" disabled={!isConnected && !addr}>
            Add front
          </Button>
        </form>
      </GlassCard>

      {myFronts.length === 0 ? (
        <EmptyState title="No fronts yet" body="Add a front to share a subscribe link." />
      ) : (
        <div className="grid gap-3 sm:grid-cols-2">
          {myFronts.map((f) => {
            const hashes = incoming
              .filter((p) => p.recipient.toLowerCase() === f.address.toLowerCase() && p.claimable > 0n)
              .map((p) => p.hash);
            return (
              <GlassCard key={f.address} className="p-4">
                <p className="font-bold text-white">{f.name}</p>
                <p className="mt-1 text-xs text-slate-400">{shortAddress(f.address, 8, 6)}</p>
                <div className="mt-3 flex flex-wrap gap-2">
                  <Button
                    variant="ghost"
                    className="!py-1.5 !text-xs"
                    onClick={() => {
                      const url = new URL(window.location.href);
                      url.searchParams.set('front', f.address);
                      navigator.clipboard.writeText(url.toString());
                      toast.success('Subscribe link copied');
                    }}
                  >
                    Copy link
                  </Button>
                  {hashes.length > 0 && (
                    <Button
                      className="!py-1.5 !text-xs"
                      loading={isPending}
                      onClick={async () => {
                        await batchClaim(hashes);
                        refetch();
                      }}
                    >
                      Claim
                    </Button>
                  )}
                  <Button
                    variant="danger"
                    className="!py-1.5 !text-xs"
                    onClick={() => removeFront(f.address)}
                  >
                    Remove
                  </Button>
                </div>
              </GlassCard>
            );
          })}
        </div>
      )}
    </div>
  );
}
