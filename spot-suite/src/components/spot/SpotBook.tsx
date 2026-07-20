import { useState } from 'react';
import { useAccount } from 'wagmi';
import { useSpotPositions } from '@/lib/hooks/useSpot';
import { Tabs } from '@/components/ui/Tabs';
import { EmptyState } from '@/components/ui/EmptyState';
import { Skeleton } from '@/components/ui/Skeleton';
import { PositionCard } from './PositionCard';

export function SpotBook() {
  const { isConnected } = useAccount();
  const { lending, borrowing, isLoading, refetch } = useSpotPositions();
  const [tab, setTab] = useState<'lending' | 'borrowing'>('lending');

  if (!isConnected) {
    return (
      <EmptyState
        title="Connect to see your book"
        body="Lending and borrowing lines show up here once your wallet is connected."
      />
    );
  }

  if (isLoading) {
    return (
      <div className="grid gap-3 sm:grid-cols-2">
        <Skeleton className="h-48" />
        <Skeleton className="h-48" />
      </div>
    );
  }

  const list = tab === 'lending' ? lending : borrowing;

  return (
    <div>
      <div className="mb-4 flex items-center justify-between gap-3">
        <h2 className="text-lg font-bold text-white">Your book</h2>
        <Tabs
          tabs={[
            { id: 'lending', label: `Lending (${lending.length})` },
            { id: 'borrowing', label: `Borrowing (${borrowing.length})` },
          ]}
          value={tab}
          onChange={setTab}
        />
      </div>

      {list.length === 0 ? (
        <EmptyState
          title={tab === 'lending' ? 'No open lines yet' : 'Nobody has spotted you'}
          body={
            tab === 'lending'
              ? 'Allow a friend on the left to open a credit line from your wallet.'
              : 'When a friend spots you, their line will land here so you can borrow and repay.'
          }
        />
      ) : (
        <div className="grid gap-3 sm:grid-cols-2">
          {list.map((p) => (
            <PositionCard key={p.hash} position={p} mode={tab} onDone={() => refetch()} />
          ))}
        </div>
      )}
    </div>
  );
}
