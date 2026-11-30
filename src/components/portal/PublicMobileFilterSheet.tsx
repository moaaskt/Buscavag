'use client';

import React, { useEffect, useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { SlidersHorizontal } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { ScrollArea } from '@/components/ui/scroll-area';
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
} from '@/components/ui/sheet';
import { PublicFacetSections } from '@/components/portal/PublicFacetSidebar';
import type { PublicJobFacets } from '@/db/publicJobRepository';
import { cn } from '@/lib/utils';
import {
  buildVagasHref,
  countActivePublicFilters,
  mergePublicJobFiltersResetPage,
  normalizePublicJobFilterState,
  type PublicJobFilterState,
  type SenioritySlug,
} from '@/utils/publicJobFilters';

export interface PublicMobileFilterSheetProps {
  filters: PublicJobFilterState;
  facets: PublicJobFacets;
}

export function PublicMobileFilterSheet({
  filters,
  facets,
}: PublicMobileFilterSheetProps) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const [open, setOpen] = useState(false);
  const [draftFilters, setDraftFilters] = useState<PublicJobFilterState>(filters);

  useEffect(() => {
    if (!open) {
      setDraftFilters(filters);
    }
  }, [filters, open]);

  const activeCount = countActivePublicFilters(filters);

  const handleOpenChange = (nextOpen: boolean) => {
    if (nextOpen) {
      setDraftFilters(filters);
    }
    setOpen(nextOpen);
  };

  const commitFilters = (next: PublicJobFilterState) => {
    startTransition(() => {
      router.push(buildVagasHref({ ...next, page: 1 }), { scroll: false });
    });
  };

  const handleClear = () => {
    const cleared = normalizePublicJobFilterState({
      q: filters.q,
      page: 1,
    });
    setDraftFilters(cleared);
    setOpen(false);
    commitFilters(cleared);
  };

  const handleApply = () => {
    setOpen(false);
    commitFilters(draftFilters);
  };

  const toggleQuickRemote = () => {
    const isActive = filters.modalidade.includes('remoto');
    const nextModalidade = isActive
      ? filters.modalidade.filter((m) => m !== 'remoto')
      : [...filters.modalidade, 'remoto' as const];
    commitFilters(
      mergePublicJobFiltersResetPage(filters, { modalidade: nextModalidade })
    );
  };

  const toggleQuickSeniority = (slug: SenioritySlug) => {
    const isActive = filters.senioridade.includes(slug);
    const nextSenioridade = isActive
      ? filters.senioridade.filter((s) => s !== slug)
      : [...filters.senioridade, slug];
    commitFilters(
      mergePublicJobFiltersResetPage(filters, { senioridade: nextSenioridade })
    );
  };

  const toggleQuickSalary = () => {
    commitFilters(
      mergePublicJobFiltersResetPage(filters, { salario: !filters.salario })
    );
  };

  const quickChips: Array<{
    key: string;
    label: string;
    isActive: boolean;
    onClick: () => void;
  }> = [
    {
      key: 'remoto',
      label: 'Remoto',
      isActive: filters.modalidade.includes('remoto'),
      onClick: toggleQuickRemote,
    },
    {
      key: 'senior',
      label: 'Sênior',
      isActive: filters.senioridade.includes('senior'),
      onClick: () => toggleQuickSeniority('senior'),
    },
    {
      key: 'pleno',
      label: 'Pleno',
      isActive: filters.senioridade.includes('pleno'),
      onClick: () => toggleQuickSeniority('pleno'),
    },
    {
      key: 'junior',
      label: 'Júnior',
      isActive: filters.senioridade.includes('junior'),
      onClick: () => toggleQuickSeniority('junior'),
    },
    {
      key: 'salario',
      label: 'Com salário',
      isActive: filters.salario,
      onClick: toggleQuickSalary,
    },
  ];

  return (
    <div
      className="flex items-center gap-2 min-w-0 lg:hidden"
      aria-label="Filtros rápidos e gaveta de filtros"
    >
      <Sheet open={open} onOpenChange={handleOpenChange}>
        <SheetTrigger
          render={
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="shrink-0 gap-1.5 h-8 rounded-md focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
              aria-label="Abrir filtros de vagas"
            />
          }
        >
          <SlidersHorizontal className="h-3.5 w-3.5" />
          <span>Filtros</span>
          {activeCount > 0 && (
            <Badge
              variant="secondary"
              className="ml-0.5 h-4 rounded-full px-1.5 font-mono text-[11px]"
            >
              {activeCount}
            </Badge>
          )}
        </SheetTrigger>

        <SheetContent
          side="left"
          className="flex w-[88vw] max-w-sm flex-col gap-0 p-0"
        >
          <SheetHeader className="border-b border-border/60 px-4 py-3 pr-10">
            <SheetTitle className="text-base">Filtrar oportunidades</SheetTitle>
            <SheetDescription className="text-xs">
              Refine por localização, modalidade, senioridade e salário.
            </SheetDescription>
          </SheetHeader>

          <ScrollArea className="flex-1 px-4 py-4">
            <PublicFacetSections
              filters={draftFilters}
              facets={facets}
              onChangeFilters={setDraftFilters}
              isPending={isPending}
              idPrefix="mobile-facet"
            />
          </ScrollArea>

          <SheetFooter className="border-t border-border/60 p-4 flex-row gap-2">
            <Button
              type="button"
              variant="outline"
              disabled={isPending}
              onClick={handleClear}
              className="flex-1 rounded-md focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
            >
              Limpar
            </Button>
            <Button
              type="button"
              variant="default"
              disabled={isPending}
              onClick={handleApply}
              className="flex-1 rounded-md focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
            >
              Aplicar filtros
            </Button>
          </SheetFooter>
        </SheetContent>
      </Sheet>

      <div className="flex items-center gap-1.5 overflow-x-auto py-0.5 min-w-0 flex-1">
        {quickChips.map((chip) => (
          <button
            key={chip.key}
            type="button"
            disabled={isPending}
            aria-pressed={chip.isActive}
            onClick={chip.onClick}
            className={cn(
              'whitespace-nowrap rounded-full border px-2.5 py-1 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring',
              chip.isActive
                ? 'bg-primary text-primary-foreground border-primary'
                : 'bg-card text-muted-foreground border-border/80 hover:text-foreground hover:bg-muted/50'
            )}
          >
            {chip.label}
          </button>
        ))}
      </div>
    </div>
  );
}
