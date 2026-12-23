import type { InputHTMLAttributes } from 'react';
import { cn } from '@/lib/utils';

export function Input({ className, ...props }: InputHTMLAttributes<HTMLInputElement>) {
  return (
    <input
      className={cn(
        'flex h-8 w-full rounded-md border border-nexus-border bg-nexus-bg px-2.5 text-xs text-nexus-text placeholder:text-nexus-dim focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-nexus-accent disabled:opacity-50',
        className,
      )}
      {...props}
    />
  );
}
