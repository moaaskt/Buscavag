import Link from 'next/link';
import { SearchX } from 'lucide-react';
import { buttonVariants } from '@/components/ui/button';
import {
  buildVagasHref,
  countActivePublicFilters,
  type PublicJobFilterState,
} from '@/utils/publicJobFilters';

export const POPULAR_TECH_TERMS = ['React', 'Node.js', 'Python', 'Java'] as const;

export interface PublicEmptyStateProps {
  filters?: PublicJobFilterState;
  query?: string;
  page?: number;
  totalPages?: number;
}

export function PublicEmptyState({
  filters,
  query,
  page,
  totalPages,
}: PublicEmptyStateProps) {
  const activeFacetCount = filters ? countActivePublicFilters(filters) : 0;
  const effectiveQuery = (filters?.q ?? query ?? '').trim();
  const currentPage = page ?? filters?.page ?? 1;
  const isOutOfBoundsPage =
    currentPage > 1 &&
    (totalPages === undefined || totalPages === 0 || currentPage > totalPages);

  const heading = isOutOfBoundsPage
    ? 'Nenhuma vaga disponível nesta página'
    : activeFacetCount > 0
      ? effectiveQuery
        ? `Nenhuma vaga encontrada para "${effectiveQuery}" com os filtros atuais`
        : 'Nenhuma vaga encontrada para a combinação de filtros selecionada'
      : effectiveQuery
        ? `Nenhuma vaga encontrada para "${effectiveQuery}"`
        : 'Nenhuma oportunidade ativa encontrada no momento';

  const helperText = isOutOfBoundsPage
    ? 'A página solicitada está além do limite atual de resultados. Volte para a página 1 ou escolha uma tecnologia popular abaixo.'
    : activeFacetCount > 0
      ? 'Remova ou ajuste os filtros ativos para ampliar o recorte, ou limpe os filtros para ver todas as oportunidades compatíveis.'
      : effectiveQuery
        ? 'Tente buscar por outro termo, tecnologia ou empresa, ou explore uma das stacks populares abaixo.'
        : 'Experimente buscar por uma das stacks populares abaixo para explorar oportunidades de tecnologia.';

  return (
    <div className="rounded-xl border border-border/80 bg-card/50 px-6 py-12 text-center space-y-4">
      <SearchX className="mx-auto h-10 w-10 text-muted-foreground" />

      <div className="space-y-1.5 max-w-md mx-auto">
        <h2 className="text-base font-semibold tracking-tight text-foreground">
          {heading}
        </h2>
        <p className="text-xs text-muted-foreground leading-relaxed">
          {helperText}
        </p>
      </div>

      {(currentPage > 1 || activeFacetCount > 0 || effectiveQuery.length > 0) && (
        <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
          {currentPage > 1 && (
            <Link
              href={buildVagasHref({ ...(filters ?? { q: effectiveQuery }), page: 1 })}
              className={buttonVariants({ variant: 'default', size: 'sm' })}
            >
              Voltar para a página 1
            </Link>
          )}
          {activeFacetCount > 0 && (
            <Link
              href={buildVagasHref({ q: effectiveQuery, page: 1 })}
              className={buttonVariants({
                variant: currentPage > 1 ? 'outline' : 'default',
                size: 'sm',
              })}
            >
              Limpar filtros
            </Link>
          )}
          {effectiveQuery.length > 0 && (
            <Link
              href="/vagas"
              className={buttonVariants({ variant: 'outline', size: 'sm' })}
            >
              Ver todas as vagas
            </Link>
          )}
        </div>
      )}

      <div className="space-y-2 pt-2">
        <p className="font-mono text-[11px] uppercase tracking-wider text-muted-foreground">
          Sugestões populares
        </p>
        <div className="flex flex-wrap items-center justify-center gap-2">
          {POPULAR_TECH_TERMS.map((term) => (
            <Link
              key={term}
              href={buildVagasHref({ q: term, page: 1 })}
              className={buttonVariants({ variant: 'secondary', size: 'sm' })}
            >
              {term}
            </Link>
          ))}
        </div>
      </div>
    </div>
  );
}
