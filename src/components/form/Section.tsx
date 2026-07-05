/**
 * Section container (ARCHITECTURE.md §9.5).
 *
 * Editorial section header: tracked uppercase mono title underlined with a
 * strong border. Children laid out in a 2-col grid by default.
 */

import type { ReactNode } from 'react';

interface SectionProps {
  title: string;
  children: ReactNode;
  /** Grid columns for the field layout. Defaults to 2. */
  columns?: 1 | 2;
}

export function Section({ title, children, columns = 2 }: SectionProps) {
  const gridClass =
    columns === 1 ? 'grid grid-cols-1 gap-3' : 'grid grid-cols-2 gap-3';
  return (
    <section className="border-b border-border-strong">
      <div className="flex items-center gap-3 border-b border-border bg-surface px-5 py-2">
        <h2 className="font-mono text-[10px] uppercase tracking-[0.4em] text-chalk-dim">
          {title}
        </h2>
        <div className="h-px flex-1 bg-border" />
      </div>
      <div className={`px-5 py-4 ${gridClass}`}>{children}</div>
    </section>
  );
}
