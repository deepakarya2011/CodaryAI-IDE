import type { ReactNode } from 'react';
import { cn } from '@/lib/utils';

export function Badge({
  children,
  tone = 'neutral',
  className,
}: {
  children: ReactNode;
  tone?: 'neutral' | 'success' | 'warn' | 'danger' | 'accent';
  className?: string;
}) {
  const tones = {
    neutral: 'bg-nexus-elevated text-nexus-muted border-nexus-border',
    success: 'bg-emerald-500/10 text-emerald-400 border-emerald-500/25',
    warn: 'bg-amber-500/10 text-amber-400 border-amber-500/25',
    danger: 'bg-red-500/10 text-red-400 border-red-500/25',
    accent: 'bg-blue-500/10 text-blue-400 border-blue-500/25',
  };
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1 rounded border px-1.5 py-0.5 text-[10px] font-medium tracking-wide',
        tones[tone],
        className,
      )}
    >
      {children}
    </span>
  );
}
