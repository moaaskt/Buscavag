import React, { Suspense } from 'react';
import type { Metadata } from 'next';
import { PublicJobRepository } from '@/db/publicJobRepository';
import { PublicJobCard } from '@/components/portal/PublicJobCard';
import { PublicSearchBar } from '@/components/portal/PublicSearchBar';
import { PublicEmptyState } from '@/components/portal/PublicEmptyState';
import { PublicPagination } from '@/components/portal/PublicPagination';
import { PublicFacetSidebar } from '@/components/portal/PublicFacetSidebar';
import { PublicMobileFilterSheet } from '@/components/portal/PublicMobileFilterSheet';
import { PublicActiveFiltersBar } from '@/components/portal/PublicActiveFiltersBar';
import { PublicSortSelect } from '@/components/portal/PublicSortSelect';
import { Badge } from '@/components/ui/badge';
import { Skeleton } from '@/components/ui/skeleton';
import {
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

  return (
    <div className="mx-auto w-full max-w-6xl px-4 sm:px-6 py-6 sm:py-8 space-y-6">
      <header className="space-y-2">
        <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-foreground">
          Vagas de Tecnologia e Programação
        </h1>
        <p className="text-sm text-muted-foreground">
          Catálogo público aberto, sem cadastro obrigatório ou paywall, com oportunidades deduplicadas e curadoria anti-ruído.
        </p>
      </header>

      <div className="grid grid-cols-1 lg:grid-cols-[264px_minmax(0,1fr)] gap-6 items-start">
        <aside
          aria-label="Filtros de vagas"
          className="hidden lg:block lg:sticky lg:top-20"
        >
          <PublicFacetSidebar
            filters={result.appliedFilters}
            facets={result.facets}
          />
        </aside>

        <div className="min-w-0 space-y-4">
          <Suspense fallback={<Skeleton className="h-10 w-full rounded-md" />}>
            <PublicSearchBar initialQuery={result.appliedFilters.q} />
          </Suspense>

          <PublicMobileFilterSheet
            filters={result.appliedFilters}
            facets={result.facets}
          />

          <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
            <div className="flex flex-wrap items-center gap-2 font-mono text-xs text-muted-foreground">
              <span>
                {result.pagination.totalCount} oportunidade
                {result.pagination.totalCount === 1 ? '' : 's'} ativa
                {result.pagination.totalCount === 1 ? '' : 's'}
              </span>
              {result.appliedFilters.q.length > 0 && (
                <Badge variant="secondary" className="font-mono text-xs">
                  Filtro: &ldquo;{result.appliedFilters.q}&rdquo;
                </Badge>
              )}
            </div>

            <PublicSortSelect filters={result.appliedFilters} />
          </div>

          <PublicActiveFiltersBar
            filters={result.appliedFilters}
            facets={result.facets}
          />

          {result.jobs.length === 0 ? (
            <PublicEmptyState
              filters={result.appliedFilters}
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
              filters={result.appliedFilters}
            />
          )}
        </div>
      </div>
    </div>
  );
}
