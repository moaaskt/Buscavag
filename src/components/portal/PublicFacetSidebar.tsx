'use client';

import React, { useEffect, useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { ChevronDown, ChevronUp, RotateCcw } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from '@/components/ui/collapsible';
import { Label } from '@/components/ui/label';
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Separator } from '@/components/ui/separator';
import { Switch } from '@/components/ui/switch';
import type { PublicJobFacets } from '@/db/publicJobRepository';
import { cn } from '@/lib/utils';
import { BRAZILIAN_UFS } from '@/utils/geoParser';
import {
  buildVagasHref,
  computeRemoteToggleState,
  countActivePublicFilters,
  mergePublicJobFiltersResetPage,
  normalizePublicJobFilterState,
  type PeriodSlug,
  type PublicJobFilterState,
  type SenioritySlug,
  type WorkModelSlug,
} from '@/utils/publicJobFilters';

const ALL_STATES_VALUE = '__ALL_BR__';
const ALL_CITIES_VALUE = '__ALL_CITIES__';

export interface PublicFacetSectionsProps {
  filters: PublicJobFilterState;
  facets: PublicJobFacets;
  onChangeFilters: (next: PublicJobFilterState) => void;
  isPending?: boolean;
  idPrefix?: string;
}

export function PublicFacetSections({
  filters,
  facets,
  onChangeFilters,
  isPending = false,
  idPrefix = 'desktop-facet',
}: PublicFacetSectionsProps) {
  const [isLocationOpen, setIsLocationOpen] = useState(Boolean(filters.uf));

  useEffect(() => {
    if (filters.uf) {
      setIsLocationOpen(true);
    }
  }, [filters.uf]);

  const stateOptions = facets.states.map((state) => ({
    value: state.uf,
    label: `${state.uf} — ${state.name} (${state.count})`,
  }));

  if (
    filters.uf &&
    !facets.states.some((state) => state.uf === filters.uf)
  ) {
    const fallbackName = BRAZILIAN_UFS[filters.uf] ?? filters.uf;
    stateOptions.push({
      value: filters.uf,
      label: `${filters.uf} — ${fallbackName} (0)`,
    });
  }

  const stateItemsMap: Record<string, string> = {
    [ALL_STATES_VALUE]: 'Todo o Brasil',
  };
  for (const option of stateOptions) {
    stateItemsMap[option.value] = option.label;
  }

  const allCitiesLabel = filters.uf
    ? `Todas as cidades de ${filters.uf}`
    : 'Todas as cidades';

  const cityOptions = facets.cities.map((city) => ({
    value: city.slug,
    label: `${city.label} (${city.count})`,
  }));

  if (
    filters.uf &&
    filters.cidade &&
    !facets.cities.some((city) => city.slug === filters.cidade)
  ) {
    cityOptions.push({
      value: filters.cidade,
      label: `${filters.cidade} (0)`,
    });
  }

  const cityItemsMap: Record<string, string> = {
    [ALL_CITIES_VALUE]: allCitiesLabel,
  };
  for (const option of cityOptions) {
    cityItemsMap[option.value] = option.label;
  }

  const remoteToggleState = computeRemoteToggleState(
    filters.uf,
    filters.modalidade
  );
  const isRemoteToggleEnabled = remoteToggleState === 'enabled';
  const isRemoteToggleChecked =
    isRemoteToggleEnabled && filters.incluirRemoto;

  const canonicalSeniorities = facets.seniorities.filter(
    (item) => !item.isUnspecified && item.slug !== 'nao-informada'
  );
  const unspecifiedSeniority = facets.seniorities.find(
    (item) => item.isUnspecified || item.slug === 'nao-informada'
  );

  const handleToggleWorkModel = (slug: WorkModelSlug, checked: boolean) => {
    const nextModalidade = checked
      ? [...filters.modalidade, slug]
      : filters.modalidade.filter((item) => item !== slug);
    onChangeFilters(
      mergePublicJobFiltersResetPage(filters, { modalidade: nextModalidade })
    );
  };

  const handleToggleSeniority = (slug: SenioritySlug, checked: boolean) => {
    const nextSenioridade = checked
      ? [...filters.senioridade, slug]
      : filters.senioridade.filter((item) => item !== slug);
    onChangeFilters(
      mergePublicJobFiltersResetPage(filters, { senioridade: nextSenioridade })
    );
  };

  return (
    <div className="space-y-4">
      {/* Seção 1: Período de Publicação (Aberto) */}
      <section aria-labelledby={`${idPrefix}-period-heading`} className="space-y-2.5">
        <h3
          id={`${idPrefix}-period-heading`}
          className="text-xs font-semibold uppercase tracking-wider text-muted-foreground"
        >
          Período de Publicação
        </h3>

        <RadioGroup
          value={filters.periodo ?? 'todos'}
          disabled={isPending}
          onValueChange={(val) => {
            const nextPeriodo = val === 'todos' ? undefined : (val as PeriodSlug);
            onChangeFilters(
              mergePublicJobFiltersResetPage(filters, { periodo: nextPeriodo })
            );
          }}
        >
          <div className="flex items-center gap-2">
            <RadioGroupItem value="todos" id={`${idPrefix}-period-todos`} />
            <Label
              htmlFor={`${idPrefix}-period-todos`}
              className="text-sm font-normal text-foreground cursor-pointer"
            >
              Qualquer período
            </Label>
          </div>
          <div className="flex items-center gap-2">
            <RadioGroupItem value="24h" id={`${idPrefix}-period-24h`} />
            <Label
              htmlFor={`${idPrefix}-period-24h`}
              className="text-sm font-normal text-foreground cursor-pointer"
            >
              Últimas 24 horas
            </Label>
          </div>
          <div className="flex items-center gap-2">
            <RadioGroupItem value="3d" id={`${idPrefix}-period-3d`} />
            <Label
              htmlFor={`${idPrefix}-period-3d`}
              className="text-sm font-normal text-foreground cursor-pointer"
            >
              Últimos 3 dias
            </Label>
          </div>
          <div className="flex items-center gap-2">
            <RadioGroupItem value="7d" id={`${idPrefix}-period-7d`} />
            <Label
              htmlFor={`${idPrefix}-period-7d`}
              className="text-sm font-normal text-foreground cursor-pointer"
            >
              Últimos 7 dias
            </Label>
          </div>
        </RadioGroup>
      </section>

      <Separator className="h-px bg-border/60" />

      {/* Seção 2: Modalidade de Trabalho (Aberto) */}
      <section aria-labelledby={`${idPrefix}-work-model-heading`} className="space-y-2.5">
        <h3
          id={`${idPrefix}-work-model-heading`}
          className="text-xs font-semibold uppercase tracking-wider text-muted-foreground"
        >
          Modalidade de Trabalho
        </h3>

        <div className="space-y-2">
          {facets.workModels.map((item) => {
            const checkboxId = `${idPrefix}-work-model-${item.slug}`;
            const isChecked = filters.modalidade.includes(item.slug);
            return (
              <div
                key={item.slug}
                className="flex items-center justify-between gap-2"
              >
                <div className="flex items-center gap-2 min-w-0">
                  <Checkbox
                    id={checkboxId}
                    checked={isChecked}
                    disabled={isPending}
                    onCheckedChange={(checked) =>
                      handleToggleWorkModel(item.slug, checked)
                    }
                  />
                  <Label
                    htmlFor={checkboxId}
                    className="text-sm font-normal text-foreground cursor-pointer truncate"
                  >
                    {item.label}
                  </Label>
                </div>
                <span className="font-mono text-xs text-muted-foreground shrink-0">
                  ({item.count})
                </span>
              </div>
            );
          })}
        </div>
      </section>

      <Separator className="h-px bg-border/60" />

      {/* Seção 3: Senioridade (Aberto) */}
      <section aria-labelledby={`${idPrefix}-seniority-heading`} className="space-y-2.5">
        <h3
          id={`${idPrefix}-seniority-heading`}
          className="text-xs font-semibold uppercase tracking-wider text-muted-foreground"
        >
          Senioridade
        </h3>

        <div className="space-y-2">
          {canonicalSeniorities.map((item) => {
            const checkboxId = `${idPrefix}-seniority-${item.slug}`;
            const isChecked = filters.senioridade.includes(item.slug);
            return (
              <div
                key={item.slug}
                className="flex items-center justify-between gap-2"
              >
                <div className="flex items-center gap-2 min-w-0">
                  <Checkbox
                    id={checkboxId}
                    checked={isChecked}
                    disabled={isPending}
                    onCheckedChange={(checked) =>
                      handleToggleSeniority(item.slug, checked)
                    }
                  />
                  <Label
                    htmlFor={checkboxId}
                    className="text-sm font-normal text-foreground cursor-pointer truncate"
                  >
                    {item.label}
                  </Label>
                </div>
                <span className="font-mono text-xs text-muted-foreground shrink-0">
                  ({item.count})
                </span>
              </div>
            );
          })}
        </div>

        {unspecifiedSeniority && (
          <div className="pt-2 mt-2 border-t border-dashed border-border/70 space-y-1.5">
            <p className="text-[11px] text-muted-foreground">
              Sem senioridade explícita no anúncio
            </p>
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <Checkbox
                  id={`${idPrefix}-seniority-${unspecifiedSeniority.slug}`}
                  checked={filters.senioridade.includes(
                    unspecifiedSeniority.slug
                  )}
                  disabled={isPending}
                  onCheckedChange={(checked) =>
                    handleToggleSeniority(unspecifiedSeniority.slug, checked)
                  }
                />
                <Label
                  htmlFor={`${idPrefix}-seniority-${unspecifiedSeniority.slug}`}
                  className="text-sm font-normal text-muted-foreground cursor-pointer truncate"
                >
                  {unspecifiedSeniority.label}
                </Label>
              </div>
              <span className="font-mono text-xs text-muted-foreground shrink-0">
                ({unspecifiedSeniority.count})
              </span>
            </div>
          </div>
        )}
      </section>

      <Separator className="h-px bg-border/60" />

      {/* Seção 4: Localização (Colapsável com Chevron) */}
      <section aria-labelledby={`${idPrefix}-location-heading`} className="space-y-2">
        <Collapsible open={isLocationOpen} onOpenChange={setIsLocationOpen}>
          <CollapsibleTrigger
            id={`${idPrefix}-location-heading`}
            className="flex w-full items-center justify-between py-1 text-xs font-semibold uppercase tracking-wider text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring rounded-sm"
          >
            <span>Localização</span>
            {isLocationOpen ? (
              <ChevronUp className="h-4 w-4" />
            ) : (
              <ChevronDown className="h-4 w-4" />
            )}
          </CollapsibleTrigger>

          <CollapsibleContent className="space-y-3 pt-2">
            <div className="space-y-1.5">
              <Label
                htmlFor={`${idPrefix}-uf`}
                className="text-xs font-medium text-muted-foreground"
              >
                Estado (UF)
              </Label>
              <Select
                value={filters.uf ?? ALL_STATES_VALUE}
                items={stateItemsMap}
                disabled={isPending}
                onValueChange={(value) => {
                  const nextUf =
                    !value || value === ALL_STATES_VALUE ? null : value;
                  onChangeFilters(
                    mergePublicJobFiltersResetPage(filters, {
                      uf: nextUf,
                      cidade: null,
                    })
                  );
                }}
              >
                <SelectTrigger
                  id={`${idPrefix}-uf`}
                  size="sm"
                  aria-label="Selecionar estado (UF)"
                  className="w-full"
                >
                  <SelectValue />
                </SelectTrigger>
                <SelectContent align="start">
                  <SelectItem value={ALL_STATES_VALUE}>Todo o Brasil</SelectItem>
                  {stateOptions.map((option) => (
                    <SelectItem key={option.value} value={option.value}>
                      {option.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            {filters.uf !== null && (
              <div className="space-y-1.5">
                <Label
                  htmlFor={`${idPrefix}-city`}
                  className="text-xs font-medium text-muted-foreground"
                >
                  Cidade
                </Label>
                <Select
                  value={filters.cidade ?? ALL_CITIES_VALUE}
                  items={cityItemsMap}
                  disabled={isPending}
                  onValueChange={(value) => {
                    const nextCity =
                      !value || value === ALL_CITIES_VALUE ? null : value;
                    onChangeFilters(
                      mergePublicJobFiltersResetPage(filters, {
                        cidade: nextCity,
                      })
                    );
                  }}
                >
                  <SelectTrigger
                    id={`${idPrefix}-city`}
                    size="sm"
                    aria-label="Selecionar cidade"
                    className="w-full"
                  >
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent align="start">
                    <SelectItem value={ALL_CITIES_VALUE}>{allCitiesLabel}</SelectItem>
                    {cityOptions.map((option) => (
                      <SelectItem key={option.value} value={option.value}>
                        {option.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            )}

            {filters.uf !== null && (
              <div className="rounded-lg border border-border/60 bg-muted/40 p-2.5 space-y-1.5">
                <div className="flex items-start justify-between gap-2">
                  <Label
                    htmlFor={`${idPrefix}-include-remote`}
                    className={cn(
                      'flex-1 text-xs font-medium leading-snug',
                      isRemoteToggleEnabled
                        ? 'cursor-pointer text-foreground'
                        : 'cursor-not-allowed text-muted-foreground opacity-70'
                    )}
                  >
                    <span>
                      Incluir vagas 100% remotas
                      {isRemoteToggleEnabled && (
                        <span className="ml-1 font-mono text-xs text-muted-foreground">
                          (+{facets.remoteAdditionCount})
                        </span>
                      )}
                    </span>
                  </Label>
                  <Switch
                    id={`${idPrefix}-include-remote`}
                    size="sm"
                    checked={isRemoteToggleChecked}
                    disabled={isPending || !isRemoteToggleEnabled}
                    onCheckedChange={(checked) => {
                      if (!isRemoteToggleEnabled) return;
                      onChangeFilters(
                        mergePublicJobFiltersResetPage(filters, {
                          incluirRemoto: checked,
                        })
                      );
                    }}
                    aria-label="Incluir vagas 100% remotas"
                  />
                </div>

                {remoteToggleState === 'disabled_contradictory' && (
                  <p className="text-[11px] leading-snug text-muted-foreground">
                    Indisponível com modalidade presencial ou híbrida selecionada.
                  </p>
                )}
                {remoteToggleState === 'disabled_redundant' && (
                  <p className="text-[11px] leading-snug text-muted-foreground">
                    Já contemplado pelo filtro de modalidade Remoto.
                  </p>
                )}
              </div>
            )}
          </CollapsibleContent>
        </Collapsible>
      </section>
    </div>
  );
}

export interface PublicFacetSidebarProps {
  filters: PublicJobFilterState;
  facets: PublicJobFacets;
}

export function PublicFacetSidebar({
  filters,
  facets,
}: PublicFacetSidebarProps) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();

  const activeCount = countActivePublicFilters(filters);

  const handleChangeFilters = (next: PublicJobFilterState) => {
    startTransition(() => {
      router.push(buildVagasHref(next), { scroll: false });
    });
  };

  const handleClearFacets = () => {
    const cleared = normalizePublicJobFilterState({
      q: filters.q,
      page: 1,
    });
    startTransition(() => {
      router.push(buildVagasHref(cleared), { scroll: false });
    });
  };

  return (
    <div className="rounded-xl border border-border/80 bg-card p-4 space-y-5 max-h-[calc(100vh-6rem)] overflow-y-auto">
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-sm font-semibold text-foreground">Filtros</h2>
        {activeCount > 0 && (
          <Button
            type="button"
            variant="ghost"
            size="xs"
            disabled={isPending}
            onClick={handleClearFacets}
            className="h-7 px-2 text-xs text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
          >
            <RotateCcw className="h-3 w-3" />
            <span>Limpar</span>
          </Button>
        )}
      </div>

      <PublicFacetSections
        filters={filters}
        facets={facets}
        onChangeFilters={handleChangeFilters}
        isPending={isPending}
        idPrefix="desktop-facet"
      />
    </div>
  );
}
