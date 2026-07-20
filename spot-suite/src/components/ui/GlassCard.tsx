import type { ReactNode } from 'react';

export function GlassCard({
  children,
  className = '',
  strong = false,
}: {
  children: ReactNode;
  className?: string;
  strong?: boolean;
}) {
  return (
    <div className={`${strong ? 'glass-strong' : 'glass'} transition duration-300 hover:shadow-lift ${className}`}>
      {children}
    </div>
  );
}
