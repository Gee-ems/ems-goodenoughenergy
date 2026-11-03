import type { ReactNode } from 'react';

export function Badge({ children, className = '' }: { children: ReactNode, className?: string }) {
  return (
    <span className={`px-3 py-1 bg-white border border-brand-light/50 text-text-secondary text-xs rounded-full font-medium ${className}`}>
      {children}
    </span>
  );
}
