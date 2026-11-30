'use client';

import React, { useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { X } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import type { PublicJobFacets } from '@/db/publicJobRepository';
import {
  buildVagasHref,
  mergePublicJobFiltersResetPage,
  normalizePublicJobFilterState,
  PERIOD_LABELS,
  SENIORITY_LABELS,
  WORK_MODEL_LABELS,
  type PublicJobFilterState,
} from '@/utils/publicJobFilters';

export interface PublicActiveFiltersBarProps {
  filters: PublicJobFilterState;
  facets?: PublicJobFacets;
}

interface ActiveFilterChip {
  key: string;
  label: string;
  nextState: PublicJobFilterState;
}

export function PublicActiveFiltersBar({
  filters,
  facets,
}: PublicActiveFiltersBarProps) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();

  const chips: ActiveFilterChip[] = [];

  if (filters.periodo) {
    chips.push({
      key: `periodo-${filters.periodo}`,
      label: `Período: ${PERIOD_LABELS[filters.periodo]}`,
      nextState: mergePublicJobFiltersResetPage(filters, {
        periodo: undefined,
      }),
    });
  }

  if (filters.uf) {
    chips.push({
      key: `uf-${filters.uf}`,
      label: `Estado: ${filters.uf}`,
      nextState: mergePublicJobFiltersResetPage(filters, {
        uf: null,
        cidade: null,
        incluirRemoto: false,
      }),
    });
  }

  if (filters.uf && filters.cidade) {
    const resolvedCityLabel =
      facets?.cities.find((c) => c.slug === filters.cidade)?.label ??
      filters.cidade;
    chips.push({
      key: `cidade-${filters.cidade}`,
      label: `Cidade: ${resolvedCityLabel}`,
      nextState: mergePublicJobFiltersResetPage(filters, {
        cidade: null,
      }),
    });
  }

  if (filters.incluirRemoto) {
    chips.push({
      key: 'incluir-remoto',
      label: '+ 100% remotas',
      nextState: mergePublicJobFiltersResetPage(filters, {
        incluirRemoto: false,
      }),
    });
  }

  for (const modality of filters.modalidade) {
    chips.push({
      key: `modalidade-${modality}`,
      label: WORK_MODEL_LABELS[modality],
      nextState: mergePublicJobFiltersResetPage(filters, {
        modalidade: filters.modalidade.filter((item) => item !== modality),
      }),
    });
  }

  for (const seniority of filters.senioridade) {
    chips.push({
      key: `senioridade-${seniority}`,
      label: SENIORITY_LABELS[seniority],
      nextState: mergePublicJobFiltersResetPage(filters, {
        senioridade: filters.senioridade.filter((item) => item !== seniority),
      }),
    });
  }

  if (chips.length === 0) {
    return null;
  }

  const navigateTo = (nextState: PublicJobFilterState) => {
    startTransition(() => {
      router.push(buildVagasHref(nextState), { scroll: false });
    });
  };

  const handleClearAll = () => {
    navigateTo(
      normalizePublicJobFilterState({
        q: filters.q,
        page: 1,
      })
    );
  };

  return (
    <div
      className="flex flex-wrap items-center gap-1.5"
      aria-label="Filtros ativos"
    >
      {chips.map((chip) => (
        <Badge
          key={chip.key}
          variant="secondary"
          className="gap-1 rounded-full pl-2.5 pr-1 py-0.5 text-xs font-normal"
        >
          <span>{chip.label}</span>
          <button
            type="button"
            disabled={isPending}
            onClick={() => navigateTo(chip.nextState)}
            aria-label={`Remover filtro ${chip.label}`}
            title={`Remover filtro ${chip.label}`}
            className="rounded-full p-0.5 text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
          >
            <X className="h-3 w-3" />
          </button>
        </Badge>
      ))}

      <button
        type="button"
        disabled={isPending}
        onClick={handleClearAll}
        className="px-1.5 py-0.5 text-xs text-muted-foreground underline-offset-4 hover:text-foreground hover:underline rounded-sm focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
      >
        Limpar filtros
      </button>
    </div>
  );
}
