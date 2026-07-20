import type { ButtonHTMLAttributes, ReactNode } from 'react';

type Variant = 'primary' | 'ghost' | 'danger';

export function Button({
  children,
  variant = 'primary',
  loading,
  className = '',
  disabled,
  ...rest
}: ButtonHTMLAttributes<HTMLButtonElement> & {
  children: ReactNode;
  variant?: Variant;
  loading?: boolean;
}) {
  const base =
    variant === 'primary'
      ? 'btn-primary'
      : variant === 'danger'
        ? 'btn-ghost border-rose-400/40 text-rose-200 hover:bg-rose-500/10'
        : 'btn-ghost';

  return (
    <button className={`${base} ${className}`} disabled={disabled || loading} {...rest}>
      {loading && (
        <span className="inline-block h-4 w-4 animate-spin rounded-full border-2 border-current border-r-transparent" />
      )}
      {children}
    </button>
  );
}
