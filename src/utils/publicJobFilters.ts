import { z } from 'zod';
import { BRAZILIAN_UFS } from './geoParser';
import { normalizeOptionalJobField } from './publicJobFormatters';

export const WORK_MODEL_SLUGS = ['remoto', 'hibrido', 'presencial'] as const;
export type WorkModelSlug = (typeof WORK_MODEL_SLUGS)[number];

export const WORK_MODEL_LABELS: Record<WorkModelSlug, 'Remoto' | 'Híbrido' | 'Presencial'> = {
  remoto: 'Remoto',
  hibrido: 'Híbrido',
  presencial: 'Presencial',
};

export const CANONICAL_SENIORITY_SLUGS = [
  'estagio',
  'junior',
  'pleno',
  'senior',
  'lideranca',
] as const;

export const SENIORITY_SLUGS = [...CANONICAL_SENIORITY_SLUGS, 'nao-informada'] as const;
export type SenioritySlug = (typeof SENIORITY_SLUGS)[number];

export const SENIORITY_LABELS: Record<SenioritySlug, string> = {
  estagio: 'Estágio',
  junior: 'Júnior',
  pleno: 'Pleno',
  senior: 'Sênior',
  lideranca: 'Especialista / Tech Lead',
  'nao-informada': 'Não informada',
};

export const SORT_ORDER_SLUGS = ['recentes', 'relevancia'] as const;
export type SortOrderSlug = (typeof SORT_ORDER_SLUGS)[number];

export const PERIOD_SLUGS = ['24h', '3d', '7d'] as const;
export type PeriodSlug = (typeof PERIOD_SLUGS)[number];

export const PERIOD_LABELS: Record<PeriodSlug, string> = {
  '24h': 'Últimas 24 horas',
  '3d': 'Últimos 3 dias',
  '7d': 'Últimos 7 dias',
};

const PERIOD_SET = new Set<string>(PERIOD_SLUGS);

export function normalizePeriod(raw?: string | null): PeriodSlug | undefined {
  if (!raw) return undefined;
  const token = raw.trim().toLowerCase();
  return PERIOD_SET.has(token) ? (token as PeriodSlug) : undefined;
}

export type RemoteToggleState =
  | 'hidden_no_uf'
  | 'disabled_contradictory'
  | 'disabled_redundant'
  | 'enabled';

export interface PublicJobFilterState {
  q: string;
  uf: string | null;
  cidade: string | null;
  incluirRemoto: boolean;
  remoteToggleState: RemoteToggleState;
  modalidade: WorkModelSlug[];
  senioridade: SenioritySlug[];
  salario: boolean;
  periodo?: PeriodSlug;
  ordem: SortOrderSlug;
  page: number;
}

const MAX_PUBLIC_PAGE = 10_000;
const WORK_MODEL_SET = new Set<string>(WORK_MODEL_SLUGS);
const SENIORITY_SET = new Set<string>(SENIORITY_SLUGS);

const EXTRA_SALARY_SENTINELS = new Set([
  'a combinar',
  'à combinar',
  'confidencial',
  'sob consulta',
  'compatível com o mercado',
  'compativel com o mercado',
]);

export function normalizeUf(raw?: string | null): string | null {
  if (!raw) return null;
  const candidate = raw.trim().toUpperCase();
  if (!candidate) return null;
  return Object.prototype.hasOwnProperty.call(BRAZILIAN_UFS, candidate) ? candidate : null;
}

export function slugifyCity(raw?: string | null): string | null {
  if (!raw) return null;
  const slug = raw
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 80)
    .replace(/^-+|-+$/g, '');
  return slug.length > 0 ? slug : null;
}

export function hasDisclosedSalary(raw?: string | null): boolean {
  const normalized = normalizeOptionalJobField(raw);
  if (!normalized) return false;
  return !EXTRA_SALARY_SENTINELS.has(normalized.toLowerCase());
}

export function mapRowWorkModelToSlug(raw?: string | null): WorkModelSlug | null {
  const trimmed = raw?.trim();
  if (trimmed === 'Remoto') return 'remoto';
  if (trimmed === 'Híbrido') return 'hibrido';
  if (trimmed === 'Presencial') return 'presencial';
  return null;
}

export function mapRowSeniorityToSlug(raw?: string | null): SenioritySlug {
  const trimmed = raw?.trim();
  if (trimmed === 'Estágio') return 'estagio';
  if (trimmed === 'Júnior') return 'junior';
  if (trimmed === 'Pleno') return 'pleno';
  if (trimmed === 'Sênior') return 'senior';
  if (trimmed === 'Especialista / Tech Lead') return 'lideranca';
  return 'nao-informada';
}

export function computeRemoteToggleState(
  uf: string | null,
  modalidade: readonly WorkModelSlug[]
): RemoteToggleState {
  if (!uf) return 'hidden_no_uf';
  if (modalidade.includes('remoto')) return 'disabled_redundant';
  if (modalidade.length > 0) return 'disabled_contradictory';
  return 'enabled';
}

function normalizeWorkModelArray(values?: readonly string[] | null): WorkModelSlug[] {
  if (!values || values.length === 0) return [];
  const seen = new Set<WorkModelSlug>();
  for (const item of values) {
    const token = item.trim().toLowerCase();
    if (WORK_MODEL_SET.has(token)) {
      seen.add(token as WorkModelSlug);
    }
  }
  return Array.from(seen).sort();
}

function normalizeSeniorityArray(values?: readonly string[] | null): SenioritySlug[] {
  if (!values || values.length === 0) return [];
  const seen = new Set<SenioritySlug>();
  for (const item of values) {
    const token = item.trim().toLowerCase();
    if (SENIORITY_SET.has(token)) {
      seen.add(token as SenioritySlug);
    }
  }
  return Array.from(seen).sort();
}

function clampPage(rawPage?: number | string | null): number {
  if (typeof rawPage === 'number') {
    if (!Number.isFinite(rawPage)) return 1;
    return Math.min(MAX_PUBLIC_PAGE, Math.max(1, Math.trunc(rawPage)));
  }
  if (typeof rawPage === 'string') {
    const parsed = Number.parseInt(rawPage, 10);
    if (!Number.isFinite(parsed)) return 1;
    return Math.min(MAX_PUBLIC_PAGE, Math.max(1, parsed));
  }
  return 1;
}

export function normalizePublicJobFilterState(
  input: Partial<PublicJobFilterState> = {}
): PublicJobFilterState {
  const q = (input.q ?? '').trim().slice(0, 120);
  const uf = normalizeUf(input.uf);
  const cidade = uf !== null ? slugifyCity(input.cidade) : null;
  const modalidade = normalizeWorkModelArray(input.modalidade);
  const senioridade = normalizeSeniorityArray(input.senioridade);
  const remoteToggleState = computeRemoteToggleState(uf, modalidade);
  const incluirRemoto = remoteToggleState === 'enabled' && Boolean(input.incluirRemoto);
  const salario = Boolean(input.salario);
  const ordem: SortOrderSlug =
    q.length > 0 && input.ordem === 'relevancia' ? 'relevancia' : 'recentes';
  const page = clampPage(input.page);
  const periodo = normalizePeriod(input.periodo);

  return {
    q,
    uf,
    cidade,
    incluirRemoto,
    remoteToggleState,
    modalidade,
    senioridade,
    salario,
    ...(periodo ? { periodo } : {}),
    ordem,
    page,
  };
}

function firstParamValue(value: string | string[] | undefined): string | undefined {
  if (Array.isArray(value)) return value[0];
  return value;
}

function csvParamTokens(value: string | string[] | undefined): string[] {
  if (value === undefined) return [];
  const rawList = Array.isArray(value) ? value : [value];
  const tokens: string[] = [];
  for (const entry of rawList) {
    for (const part of entry.split(',')) {
      const trimmed = part.trim();
      if (trimmed.length > 0) {
        tokens.push(trimmed);
      }
    }
  }
  return tokens;
}

function isTruthyFlag(raw?: string | null): boolean {
  if (!raw) return false;
  const normalized = raw.trim().toLowerCase();
  return normalized === '1' || normalized === 'true';
}

function isTruthySalaryFlag(raw?: string | null): boolean {
  if (!raw) return false;
  const normalized = raw.trim().toLowerCase();
  return normalized === '1' || normalized === 'true' || normalized === 'divulgado';
}

export function parsePublicJobFiltersFromRecord(
  record: Record<string, string | string[] | undefined>
): PublicJobFilterState {
  const rawQ = firstParamValue(record.q);
  const rawUf = firstParamValue(record.uf);
  const rawCidade = firstParamValue(record.cidade);
  const rawIncluirRemoto = firstParamValue(record.incluir_remoto);
  const rawModalidade = csvParamTokens(record.modalidade);
  const rawSenioridade = csvParamTokens(record.senioridade);
  const rawSalario = firstParamValue(record.salario);
  const rawOrdem = firstParamValue(record.ordem)?.trim().toLowerCase();
  const rawPage = firstParamValue(record.page);
  const rawPeriodo = firstParamValue(record.periodo);

  return normalizePublicJobFilterState({
    q: rawQ ?? '',
    uf: rawUf ?? null,
    cidade: rawCidade ?? null,
    incluirRemoto: isTruthyFlag(rawIncluirRemoto),
    modalidade: rawModalidade as WorkModelSlug[],
    senioridade: rawSenioridade as SenioritySlug[],
    salario: isTruthySalaryFlag(rawSalario),
    periodo: normalizePeriod(rawPeriodo),
    ordem: rawOrdem === 'relevancia' ? 'relevancia' : 'recentes',
    page: clampPage(rawPage),
  });
}

export function parsePublicJobFiltersFromSearchParams(sp: {
  get(name: string): string | null;
  getAll?(name: string): string[];
}): PublicJobFilterState {
  const readMulti = (name: string): string | string[] | undefined => {
    if (typeof sp.getAll === 'function') {
      const all = sp.getAll(name);
      return all.length > 0 ? all : undefined;
    }
    return sp.get(name) ?? undefined;
  };

  return parsePublicJobFiltersFromRecord({
    q: sp.get('q') ?? undefined,
    uf: sp.get('uf') ?? undefined,
    cidade: sp.get('cidade') ?? undefined,
    incluir_remoto: sp.get('incluir_remoto') ?? undefined,
    modalidade: readMulti('modalidade'),
    senioridade: readMulti('senioridade'),
    salario: sp.get('salario') ?? undefined,
    periodo: sp.get('periodo') ?? undefined,
    ordem: sp.get('ordem') ?? undefined,
    page: sp.get('page') ?? undefined,
  });
}

export function countActivePublicFilters(
  state: Pick<
    PublicJobFilterState,
    'uf' | 'cidade' | 'incluirRemoto' | 'modalidade' | 'senioridade'
  > &
    Partial<Pick<PublicJobFilterState, 'salario' | 'periodo'>>
): number {
  return (
    (state.uf ? 1 : 0) +
    (state.cidade ? 1 : 0) +
    (state.incluirRemoto ? 1 : 0) +
    state.modalidade.length +
    state.senioridade.length +
    (state.salario ? 1 : 0) +
    (state.periodo ? 1 : 0)
  );
}

export function mergePublicJobFiltersResetPage(
  current: PublicJobFilterState,
  patch: Partial<PublicJobFilterState>
): PublicJobFilterState {
  const nextUf = 'uf' in patch ? normalizeUf(patch.uf) : current.uf;
  const ufChanged = nextUf !== current.uf;

  let nextCidade: string | null;
  if (ufChanged) {
    nextCidade = 'cidade' in patch && nextUf !== null ? (patch.cidade ?? null) : null;
  } else {
    nextCidade = 'cidade' in patch ? (patch.cidade ?? null) : current.cidade;
  }

  return normalizePublicJobFilterState({
    q: 'q' in patch ? patch.q : current.q,
    uf: nextUf,
    cidade: nextCidade,
    incluirRemoto: 'incluirRemoto' in patch ? patch.incluirRemoto : current.incluirRemoto,
    modalidade: 'modalidade' in patch ? patch.modalidade : current.modalidade,
    senioridade: 'senioridade' in patch ? patch.senioridade : current.senioridade,
    salario: 'salario' in patch ? patch.salario : current.salario,
    periodo: 'periodo' in patch ? patch.periodo : current.periodo,
    ordem: 'ordem' in patch ? patch.ordem : current.ordem,
    page: 1,
  });
}

export function buildVagasHref(input: Partial<PublicJobFilterState> = {}): string {
  const normalized = normalizePublicJobFilterState(input);
  const search = new URLSearchParams();

  if (normalized.q) {
    search.set('q', normalized.q);
  }
  if (normalized.uf) {
    search.set('uf', normalized.uf);
    if (normalized.cidade) {
      search.set('cidade', normalized.cidade);
    }
  }
  if (normalized.remoteToggleState === 'enabled' && normalized.incluirRemoto) {
    search.set('incluir_remoto', '1');
  }
  if (normalized.modalidade.length > 0) {
    search.set('modalidade', normalized.modalidade.join(','));
  }
  if (normalized.senioridade.length > 0) {
    search.set('senioridade', normalized.senioridade.join(','));
  }
  if (normalized.periodo) {
    search.set('periodo', normalized.periodo);
  }
  if (normalized.salario) {
    search.set('salario', '1');
  }
  if (normalized.q.length > 0 && normalized.ordem === 'relevancia') {
    search.set('ordem', 'relevancia');
  }
  if (normalized.page > 1) {
    search.set('page', String(normalized.page));
  }

  const qs = search.toString();
  return qs ? `/vagas?${qs}` : '/vagas';
}

const CITY_SLUG_PATTERN = /^[a-z0-9-]+$/i;

export const PublicJobsApiQuerySchema = z
  .object({
    q: z
      .string()
      .trim()
      .max(120, 'Termo de busca deve ter no máximo 120 caracteres')
      .optional()
      .default(''),
    page: z.coerce
      .number()
      .int('Página deve ser um número inteiro')
      .min(1, 'Página deve ser maior ou igual a 1')
      .max(MAX_PUBLIC_PAGE, 'Página máxima permitida é 10000')
      .optional()
      .default(1),
    limit: z.coerce
      .number()
      .int('Limite deve ser um número inteiro')
      .min(1, 'Limite deve ser maior ou igual a 1')
      .max(30, 'Limite máximo permitido é 30 vagas por página')
      .optional()
      .default(24),
    uf: z
      .string()
      .trim()
      .optional()
      .transform((val, ctx) => {
        if (!val) return null;
        const normalized = normalizeUf(val);
        if (!normalized) {
          ctx.addIssue({
            code: 'custom',
            message: 'UF inválida; utilize uma sigla estadual brasileira válida (ex: SP, SC, RJ)',
          });
          return z.NEVER;
        }
        return normalized;
      }),
    cidade: z
      .string()
      .trim()
      .max(80, 'Slug de cidade deve ter no máximo 80 caracteres')
      .optional()
      .transform((val, ctx) => {
        if (!val) return null;
        if (!CITY_SLUG_PATTERN.test(val)) {
          ctx.addIssue({
            code: 'custom',
            message: 'Slug de cidade inválido; utilize apenas caracteres alfanuméricos e hífens',
          });
          return z.NEVER;
        }
        return slugifyCity(val);
      }),
    incluir_remoto: z
      .enum(['0', '1', 'true', 'false'], {
        error: 'Parâmetro incluir_remoto deve ser 0, 1, true ou false',
      })
      .optional(),
    modalidade: z
      .string()
      .trim()
      .optional()
      .transform((val, ctx) => {
        if (!val) return [] as WorkModelSlug[];
        const rawTokens = val.split(',').map((t) => t.trim().toLowerCase());
        if (rawTokens.some((t) => t.length === 0 || !WORK_MODEL_SET.has(t))) {
          ctx.addIssue({
            code: 'custom',
            message: 'Modalidade inválida; valores aceitos: remoto, hibrido, presencial',
          });
          return z.NEVER;
        }
        return normalizeWorkModelArray(rawTokens);
      }),
    senioridade: z
      .string()
      .trim()
      .optional()
      .transform((val, ctx) => {
        if (!val) return [] as SenioritySlug[];
        const rawTokens = val.split(',').map((t) => t.trim().toLowerCase());
        if (rawTokens.some((t) => t.length === 0 || !SENIORITY_SET.has(t))) {
          ctx.addIssue({
            code: 'custom',
            message:
              'Senioridade inválida; valores aceitos: estagio, junior, pleno, senior, lideranca, nao-informada',
          });
          return z.NEVER;
        }
        return normalizeSeniorityArray(rawTokens);
      }),
    salario: z
      .enum(['0', '1', 'true', 'false', 'divulgado'], {
        error: 'Parâmetro salario deve ser 0, 1, true, false ou divulgado',
      })
      .optional(),
    ordem: z
      .enum(SORT_ORDER_SLUGS, {
        error: 'Ordenação inválida; valores aceitos: recentes, relevancia',
      })
      .optional()
      .default('recentes'),
    periodo: z
      .enum(PERIOD_SLUGS, {
        error: 'Parâmetro periodo inválido; valores aceitos: 24h, 3d, 7d',
      })
      .optional(),
  })
  .transform((parsed) => {
    const normalized = normalizePublicJobFilterState({
      q: parsed.q,
      uf: parsed.uf,
      cidade: parsed.cidade,
      incluirRemoto: isTruthyFlag(parsed.incluir_remoto),
      modalidade: parsed.modalidade,
      senioridade: parsed.senioridade,
      salario: isTruthySalaryFlag(parsed.salario),
      periodo: parsed.periodo,
      ordem: parsed.ordem,
      page: parsed.page,
    });

    return {
      ...normalized,
      limit: parsed.limit,
    };
  });

export function resolvePublicBaseUrl(): URL {
  const raw =
    process.env.NEXT_PUBLIC_APP_URL?.trim() ||
    process.env.APP_URL?.trim() ||
    'http://localhost:3000';
  try {
    return new URL(raw);
  } catch {
    return new URL('http://localhost:3000');
  }
}

export function evaluateVagasSeoPolicy(filters: PublicJobFilterState): {
  shouldIndex: boolean;
  title: string;
  description: string;
  canonicalUrl?: string;
} {
  const hasQ = filters.q.length > 0;
  const hasUf = filters.uf !== null;
  const hasCidade = filters.cidade !== null;
  const hasIncluirRemoto = filters.incluirRemoto;
  const modCount = filters.modalidade.length;
  const senCount = filters.senioridade.length;
  const isSingleCanonicalSeniority =
    senCount === 1 && filters.senioridade[0] !== 'nao-informada';
  const hasSalario = filters.salario;
  const isDefaultSort = filters.ordem === 'recentes';
  const isFirstPage = filters.page === 1;

  const isCleanRoot =
    isFirstPage &&
    !hasQ &&
    !hasUf &&
    !hasCidade &&
    !hasIncluirRemoto &&
    modCount === 0 &&
    senCount === 0 &&
    !hasSalario &&
    isDefaultSort;

  const isSingleUfOnly =
    isFirstPage &&
    !hasQ &&
    hasUf &&
    !hasCidade &&
    !hasIncluirRemoto &&
    modCount === 0 &&
    senCount === 0 &&
    !hasSalario &&
    isDefaultSort;

  const isSingleModalityOnly =
    isFirstPage &&
    !hasQ &&
    !hasUf &&
    !hasCidade &&
    !hasIncluirRemoto &&
    modCount === 1 &&
    senCount === 0 &&
    !hasSalario &&
    isDefaultSort;

  const isSingleSeniorityOnly =
    isFirstPage &&
    !hasQ &&
    !hasUf &&
    !hasCidade &&
    !hasIncluirRemoto &&
    modCount === 0 &&
    isSingleCanonicalSeniority &&
    !hasSalario &&
    isDefaultSort;

  const shouldIndex =
    isCleanRoot || isSingleUfOnly || isSingleModalityOnly || isSingleSeniorityOnly;

  let title = 'Vagas de Tecnologia e Programação | Buscavag';
  let description =
    'Catálogo público e gratuito de vagas de desenvolvimento de software, engenharia e tecnologia no Brasil.';

  if (isSingleUfOnly && filters.uf) {
    const stateName = BRAZILIAN_UFS[filters.uf];
    title = `Vagas de Tecnologia em ${stateName} (${filters.uf}) | Buscavag`;
    description = `Oportunidades abertas de desenvolvimento de software e programação em ${stateName} (${filters.uf}), sem cadastro ou paywall.`;
  } else if (isSingleModalityOnly) {
    const modLabel = WORK_MODEL_LABELS[filters.modalidade[0]];
    title = `Vagas de Tecnologia — ${modLabel} | Buscavag`;
    description = `Encontre vagas de programação e engenharia de software no modelo ${modLabel.toLowerCase()} em todo o Brasil.`;
  } else if (isSingleSeniorityOnly) {
    const senLabel = SENIORITY_LABELS[filters.senioridade[0]];
    title = `Vagas de Tecnologia ${senLabel} | Buscavag`;
    description = `Oportunidades ativas de desenvolvimento de software nível ${senLabel} com candidatura direta na fonte.`;
  } else if (!isCleanRoot) {
    const parts: string[] = [];
    if (hasQ) parts.push(`"${filters.q}"`);
    if (filters.uf) {
      parts.push(filters.cidade ? `${filters.cidade} (${filters.uf})` : `${BRAZILIAN_UFS[filters.uf]} (${filters.uf})`);
    }
    if (modCount > 0) {
      parts.push(filters.modalidade.map((m) => WORK_MODEL_LABELS[m]).join(', '));
    }
    if (senCount > 0) {
      parts.push(filters.senioridade.map((s) => SENIORITY_LABELS[s]).join(', '));
    }
    if (hasSalario) {
      parts.push('Com salário divulgado');
    }
    if (filters.page > 1) {
      parts.push(`Página ${filters.page}`);
    }
    if (parts.length > 0) {
      title = `Vagas de Tecnologia (${parts.join(' • ')}) | Buscavag`;
    }
  }

  if (!shouldIndex) {
    return {
      shouldIndex: false,
      title,
      description,
    };
  }

  const baseUrl = resolvePublicBaseUrl();
  const canonicalUrl = new URL(buildVagasHref(filters), baseUrl).toString();

  return {
    shouldIndex: true,
    title,
    description,
    canonicalUrl,
  };
}
