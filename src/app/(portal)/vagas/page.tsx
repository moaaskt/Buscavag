import React, { Suspense } from 'react';
import type { Metadata } from 'next';
import { PublicJobRepository } from '@/db/publicJobRepository';
import { PublicJobCard } from '@/components/portal/PublicJobCard';
import { PublicSearchBar } from '@/components/portal/PublicSearchBar';
import { PublicEmptyState } from '@/components/portal/PublicEmptyState';
import { PublicPagination } from '@/components/portal/PublicPagination';
import { Badge } from '@/components/ui/badge';
import { Skeleton } from '@/components/ui/skeleton';
import {
  countActivePublicFilters,
  evaluateVagasSeoPolicy,
  parsePublicJobFiltersFromRecord,
} from '@/utils/publicJobFilters';

export const dynamic = 'force-dynamic';

interface VagasPageProps {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}

export async function generateMetadata({ searchParams }: VagasPageProps): Promise<Metadata> {
  const resolved = await searchParams;
  const filters = parsePublicJobFiltersFromRecord(resolved);
  const seo = evaluateVagasSeoPolicy(filters);

  return {
    title: seo.title,
    description: seo.description,
    robots: {
      index: seo.shouldIndex,
      follow: true,
    },
    ...(seo.canonicalUrl ? { alternates: { canonical: seo.canonicalUrl } } : {}),
  };
}

export default async function VagasPage({ searchParams }: VagasPageProps) {
  const resolved = await searchParams;
  const filters = parsePublicJobFiltersFromRecord(resolved);

  const repo = new PublicJobRepository();
  const result = repo.searchPublicJobs({ ...filters, limit: 24 });
  const activeFilterCount = countActivePublicFilters(result.appliedFilters);

  return (
    <div className="mx-auto w-full max-w-5xl px-4 sm:px-6 py-6 sm:py-8 space-y-6">
      <header className="space-y-2">
        <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-foreground">
          Vagas de Tecnologia e Programação
        </h1>
        <p className="text-sm text-muted-foreground">
          Catálogo público aberto, sem cadastro obrigatório ou paywall, com oportunidades deduplicadas e curadoria anti-ruído.
        </p>
      </header>

      <Suspense fallback={<Skeleton className="h-10 w-full rounded-md" />}>
        <PublicSearchBar initialQuery={result.appliedFilters.q} />
      </Suspense>

      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground font-mono">
        <span>
          {result.pagination.totalCount} oportunidade
          {result.pagination.totalCount === 1 ? '' : 's'} ativa
          {result.pagination.totalCount === 1 ? '' : 's'}
        </span>
        <div className="flex flex-wrap items-center gap-2">
          {result.appliedFilters.q.length > 0 && (
            <Badge variant="secondary" className="font-mono text-xs">
              Filtro: &ldquo;{result.appliedFilters.q}&rdquo;
            </Badge>
          )}
          {activeFilterCount > 0 && (
            <Badge variant="outline" className="font-mono text-xs">
              {activeFilterCount} filtro{activeFilterCount === 1 ? '' : 's'} ativo
              {activeFilterCount === 1 ? '' : 's'}
            </Badge>
          )}
        </div>
      </div>

      {result.jobs.length === 0 ? (
        <PublicEmptyState
          query={result.appliedFilters.q}
          page={result.pagination.page}
          totalPages={result.pagination.totalPages}
        />
      ) : (
        <section aria-label="Lista de vagas">
          <div className="flex flex-col gap-3">
            {result.jobs.map((job) => (
              <PublicJobCard key={job.id} job={job} />
            ))}
          </div>
        </section>
      )}

      {result.jobs.length > 0 && result.pagination.totalCount > 0 && (
        <PublicPagination
          page={result.pagination.page}
          totalPages={result.pagination.totalPages}
          totalCount={result.pagination.totalCount}
          q={result.appliedFilters.q}
        />
      )}
    </div>
  );
}
