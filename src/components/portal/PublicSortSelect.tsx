'use client';

import React, { useTransition } from 'react';
import { useRouter } from 'next/navigation';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import {
  buildVagasHref,
  mergePublicJobFiltersResetPage,
  type PublicJobFilterState,
  type SortOrderSlug,
} from '@/utils/publicJobFilters';

export interface PublicSortSelectProps {
  filters: PublicJobFilterState;
}

export function PublicSortSelect({ filters }: PublicSortSelectProps) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();

  const hasQuery = filters.q.trim().length > 0;
  const activeSort: SortOrderSlug =
    hasQuery && filters.ordem === 'relevancia' ? 'relevancia' : 'recentes';

  const items: Record<SortOrderSlug, string> = {
    recentes: 'Mais recentes',
    relevancia: hasQuery ? 'Relevância' : 'Relevância (digite uma busca)',
  };

  const handleValueChange = (value: string | null) => {
    if (!value) return;
    const nextOrdem: SortOrderSlug =
      value === 'relevancia' && hasQuery ? 'relevancia' : 'recentes';
    if (nextOrdem === activeSort) return;

    const nextState = mergePublicJobFiltersResetPage(filters, {
      ordem: nextOrdem,
    });
    startTransition(() => {
      router.push(buildVagasHref(nextState), { scroll: false });
    });
  };

  return (
    <Select
      value={activeSort}
      items={items}
      disabled={isPending}
      onValueChange={handleValueChange}
    >
      <SelectTrigger
        size="sm"
        aria-label="Ordenar vagas"
        className="w-[170px] sm:w-[190px] h-8 text-xs"
      >
        <SelectValue />
      </SelectTrigger>
      <SelectContent align="end">
        <SelectItem value="recentes">Mais recentes</SelectItem>
        <SelectItem value="relevancia" disabled={!hasQuery}>
          Relevância
        </SelectItem>
      </SelectContent>
    </Select>
  );
}
