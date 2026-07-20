import { FrontList } from '@/components/sub/FrontList';
import { SubscribePanel } from '@/components/sub/SubscribePanel';

export function SubPage() {
  return (
    <div className="space-y-8">
      <header className="mx-auto max-w-2xl text-center">
        <p className="mb-2 text-xs font-bold uppercase tracking-[0.2em] text-mint/80">Sub</p>
        <h1 className="text-3xl font-extrabold text-white sm:text-4xl">
          Simple <span className="accent-text">subscriptions</span>
        </h1>
        <p className="mt-3 text-slate-300">
          Brand fronts, share a link, collect streams. Built on the same streaming rails.
        </p>
      </header>

      <div className="grid items-start gap-6 lg:grid-cols-2">
        <SubscribePanel />
        <FrontList />
      </div>
    </div>
  );
}
