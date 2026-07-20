import { NavLink, Outlet } from 'react-router-dom';
import { ConnectButton } from '@/components/wallet/ConnectButton';
import { AuroraBg } from '@/components/ui/AuroraBg';
import { WrongChainBanner } from '@/components/wallet/WrongChainBanner';

const links = [
  { to: '/', label: 'Spot', end: true },
  { to: '/stream', label: 'Stream' },
  { to: '/sub', label: 'Sub' },
];

function NavPills({ className = '' }: { className?: string }) {
  return (
    <nav className={`flex items-center gap-1 rounded-2xl border border-white/10 bg-black/25 p-1 ${className}`}>
      {links.map((l) => (
        <NavLink
          key={l.to}
          to={l.to}
          end={l.end}
          className={({ isActive }) =>
            `rounded-xl px-3.5 py-1.5 text-sm font-semibold transition ${
              isActive
                ? 'bg-gradient-to-r from-mint to-lilac text-ink-950 shadow'
                : 'text-slate-300 hover:text-white'
            }`
          }
        >
          {l.label}
        </NavLink>
      ))}
    </nav>
  );
}

export function AppLayout() {
  return (
    <div className="relative min-h-screen">
      <AuroraBg />

      <div className="relative z-10 mx-auto flex min-h-screen max-w-6xl flex-col px-4 pb-24 pt-5 sm:px-6 sm:pb-10">
        <header className="mb-6 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-gradient-to-br from-mint to-lilac shadow-lg shadow-mint/20">
              <span className="text-lg font-black text-ink-950">S</span>
            </div>
            <div className="hidden sm:block">
              <p className="text-sm font-bold tracking-tight text-white">Spot</p>
              <p className="text-[11px] text-slate-400">lend · stream · sub</p>
            </div>
            <NavPills className="hidden md:flex" />
          </div>
          <ConnectButton />
        </header>

        <WrongChainBanner />

        <main className="flex-1">
          <Outlet />
        </main>

        <footer className="mt-12 hidden border-t border-white/5 pt-6 text-center text-xs text-slate-500 sm:block">
          Spot suite · existing Scry contracts · Ethereum · Optimism · Base
        </footer>
      </div>

      {/* Mobile bottom nav */}
      <div className="fixed inset-x-0 bottom-0 z-20 border-t border-white/10 bg-ink-950/85 px-3 py-2 backdrop-blur-xl md:hidden">
        <NavPills className="mx-auto w-full justify-center" />
      </div>
    </div>
  );
}
