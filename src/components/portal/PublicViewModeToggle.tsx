'use client';

import React from 'react';
import { LayoutGrid, LayoutList } from 'lucide-react';
import { useViewMode, type ViewMode } from '@/hooks/useViewMode';
import { cn } from '@/lib/utils';

const OPTIONS: Array<{ value: ViewMode; label: string; Icon: typeof LayoutList }> = [
  { value: 'list', label: 'Visualização em lista', Icon: LayoutList },
  { value: 'grid', label: 'Visualização em grade', Icon: LayoutGrid },
];

export interface PublicViewModeToggleProps {
  className?: string;
}

export function PublicViewModeToggle({ className }: PublicViewModeToggleProps = {}) {
  const { viewMode, setViewMode } = useViewMode();

  return (
    <div
      role="group"
      aria-label="Modo de visualização do catálogo"
      className={cn(
        'hidden lg:inline-flex h-8 items-center rounded-lg border border-border/70 bg-muted/40 p-0.5 text-muted-foreground shadow-2xs',
        className
      )}
    >
      {OPTIONS.map(({ value, label, Icon }) => {
        const active = viewMode === value;
        return (
          <button
            key={value}
            type="button"
            aria-pressed={active}
            aria-label={label}
            title={label}
            onClick={() => setViewMode(value)}
            className={cn(
              'inline-flex h-full items-center justify-center rounded-md px-2 transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring',
              active
                ? 'bg-background text-foreground shadow-xs'
                : 'hover:text-foreground hover:bg-background/50'
            )}
          >
            <Icon className="h-3.5 w-3.5" />
          </button>
        );
      })}
    </div>
  );
}
