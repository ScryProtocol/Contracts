import { useSpotPositions } from '@/lib/hooks/useSpot';
import { AllowForm } from '@/components/spot/AllowForm';
import { SpotBook } from '@/components/spot/SpotBook';

export function SpotPage() {
  const { refetch } = useSpotPositions();

  return (
    <div className="space-y-8">
      <header className="mx-auto max-w-2xl text-center">
        <p className="mb-2 text-xs font-bold uppercase tracking-[0.2em] text-mint/80">Spot suite</p>
        <h1 className="text-3xl font-extrabold tracking-tight text-white sm:text-4xl">
          Spot a <span className="accent-text">friend</span>
        </h1>
        <p className="mt-3 text-base text-slate-300 sm:text-lg">
          Let friends borrow tokens from your wallet — with an optional interest rate. Simple P2P credit,
          on-chain.
        </p>
      </header>

      <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,380px)_1fr]">
        <AllowForm onDone={() => refetch()} />
        <SpotBook />
      </div>
    </div>
  );
}
