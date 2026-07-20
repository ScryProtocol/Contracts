import { useState } from 'react';
import { useAccount } from 'wagmi';
import { useStreamPositions } from '@/lib/hooks/useStream';
import { StreamForm } from '@/components/stream/StreamForm';
import { StreamCard } from '@/components/stream/StreamCard';
import { Tabs } from '@/components/ui/Tabs';
import { EmptyState } from '@/components/ui/EmptyState';
import { Skeleton } from '@/components/ui/Skeleton';
import { Button } from '@/components/ui/Button';
import { useStreamActions } from '@/lib/hooks/useStream';

export function StreamPage() {
  const { isConnected } = useAccount();
  const { outgoing, incoming, isLoading, refetch } = useStreamPositions();
  const { batchClaim, isPending } = useStreamActions();
  const [tab, setTab] = useState<'outgoing' | 'incoming'>('outgoing');

  const list = tab === 'outgoing' ? outgoing : incoming;
  const claimableHashes = incoming.filter((p) => p.claimable > 0n).map((p) => p.hash);

  return (
    <div className="space-y-8">
      <header className="mx-auto max-w-2xl text-center">
        <p className="mb-2 text-xs font-bold uppercase tracking-[0.2em] text-mint/80">Stream</p>
        <h1 className="text-3xl font-extrabold text-white sm:text-4xl">
          Money that <span className="accent-text">moves</span>
        </h1>
        <p className="mt-3 text-slate-300">
          Continuous or windowed payment streams. Recipients claim what has vested.
        </p>
      </header>

      <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,380px)_1fr]">
        <StreamForm onDone={() => refetch()} />

        <div>
          <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
            <h2 className="text-lg font-bold">Your streams</h2>
            <div className="flex flex-wrap items-center gap-2">
              {tab === 'incoming' && claimableHashes.length > 0 && (
                <Button
                  variant="ghost"
                  className="!py-1.5 !text-xs"
                  loading={isPending}
                  onClick={async () => {
                    await batchClaim(claimableHashes);
                    refetch();
                  }}
                >
                  Claim all
                </Button>
              )}
              <Tabs
                tabs={[
                  { id: 'outgoing', label: `Out (${outgoing.length})` },
                  { id: 'incoming', label: `In (${incoming.length})` },
                ]}
                value={tab}
                onChange={setTab}
              />
            </div>
          </div>

          {!isConnected ? (
            <EmptyState title="Connect wallet" body="See outgoing and incoming streams." />
          ) : isLoading ? (
            <div className="grid gap-3 sm:grid-cols-2">
              <Skeleton className="h-40" />
              <Skeleton className="h-40" />
            </div>
          ) : list.length === 0 ? (
            <EmptyState
              title={tab === 'outgoing' ? 'No outgoing streams' : 'No incoming streams'}
              body="Open a stream on the left, or wait for someone to stream to you."
            />
          ) : (
            <div className="grid gap-3 sm:grid-cols-2">
              {list.map((p) => (
                <StreamCard key={p.hash} position={p} mode={tab} onDone={() => refetch()} />
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
