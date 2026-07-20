import type { ReactNode } from 'react';

export function EmptyState({ title, body, action }: { title: string; body?: string; action?: ReactNode }) {
  return (
    <div className="flex flex-col items-center justify-center gap-3 rounded-2xl border border-dashed border-white/15 bg-white/[0.03] px-6 py-12 text-center">
      <p className="text-base font-semibold text-white">{title}</p>
      {body && <p className="max-w-sm text-sm text-slate-400">{body}</p>}
      {action}
    </div>
  );
}
