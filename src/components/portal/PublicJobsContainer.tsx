'use client';

import React from 'react';
import type { PublicJobItem } from '@/db/publicJobRepository';
import { PublicJobCard } from './PublicJobCard';
import { useViewMode } from '@/hooks/useViewMode';
import { cn } from '@/lib/utils';

export interface PublicJobsContainerProps {
  jobs: PublicJobItem[];
}

export function PublicJobsContainer({ jobs }: PublicJobsContainerProps) {
  const { viewMode } = useViewMode();

  return (
    <section aria-label="Lista de vagas">
      <div
        className={cn(
          viewMode === 'grid'
            ? 'grid grid-cols-1 md:grid-cols-2 gap-4'
            : 'flex flex-col gap-3'
        )}
      >
        {jobs.map((job) => (
          <PublicJobCard key={job.id} job={job} layout={viewMode} />
        ))}
      </div>
    </section>
  );
}
