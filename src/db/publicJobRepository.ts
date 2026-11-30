import { db, initDatabase } from './index';
import { cleanText } from '../utils/fingerprint';
import { BRAZILIAN_UFS } from '../utils/geoParser';
import {
  buildPublicJobSlug,
  formatPlatformLabel,
  formatRelativePublishedAtPtBr,
  getSafeExternalJobUrl,
  normalizeOptionalJobField,
} from '../utils/publicJobFormatters';
import {
  hasDisclosedSalary,
  mapRowSeniorityToSlug,
  mapRowWorkModelToSlug,
  normalizePublicJobFilterState,
  type PeriodSlug,
  normalizeUf,
  PublicJobFilterState,
  RemoteToggleState,
  SENIORITY_LABELS,
  SENIORITY_SLUGS,
  SenioritySlug,
  slugifyCity,
  WORK_MODEL_LABELS,
  WORK_MODEL_SLUGS,
  WorkModelSlug,
} from '../utils/publicJobFilters';

export interface PublicJobItem {
  id: string;
  slug: string;
  url: string;
  safeUrl: string | null;
  title: string;
  company: string;
  platform: string;
  platformLabel: string;
  location: string | null;
  city: string | null;
  state: string | null;
  workModel: string | null;
  requiredSeniority: string | null;
  salary: string | null;
  category: string | null;
  techStack: string[];
  publishedAt: string;
  createdAt: string;
  publishedAtLabel: string;
}

export interface PublicStateFacetItem {
  uf: string;
  name: string;
  count: number;
}

export interface PublicCityFacetItem {
  slug: string;
  label: string;
  count: number;
}

export interface PublicWorkModelFacetItem {
  slug: WorkModelSlug;
  label: string;
  count: number;
}

export interface PublicSeniorityFacetItem {
  slug: SenioritySlug;
  label: string;
  count: number;
  isUnspecified?: boolean;
}

export interface PublicJobFacets {
  states: PublicStateFacetItem[];
  cities: PublicCityFacetItem[];
  workModels: PublicWorkModelFacetItem[];
  seniorities: PublicSeniorityFacetItem[];
  hasSalaryCount: number;
  remoteAdditionCount: number;
  remoteToggleState: RemoteToggleState;
}

export type PublicJobSearchParams = Partial<PublicJobFilterState> & {
  limit?: number;
};

export interface PublicJobPagination {
  page: number;
  limit: number;
  totalPages: number;
  totalCount: number;
}

export interface PublicJobSearchResult {
  jobs: PublicJobItem[];
  pagination: PublicJobPagination;
  facets: PublicJobFacets;
  appliedFilters: PublicJobFilterState;
}

interface PublicJobRow {
  id: string;
  url: string;
  title: string;
  company: string;
  platform: string;
  location: string | null;
  city: string | null;
  state: string | null;
  work_model: string | null;
  required_seniority: string | null;
  salary: string | null;
  category: string | null;
  tech_stack: string | null;
  published_at: string;
  created_at: string;
  desc_match: number;
}

interface CityFacetAccumulator {
  count: number;
  labelCounts: Map<string, number>;
}

function parseTechStack(raw: string | null): string[] {
  if (!raw) {
    return [];
  }

  try {
    const parsed: unknown = JSON.parse(raw);
    if (Array.isArray(parsed)) {
      const seen = new Set<string>();
      const result: string[] = [];
      for (const item of parsed) {
        if (typeof item === 'string') {
          const trimmed = item.trim();
          const lower = trimmed.toLowerCase();
          if (trimmed.length > 0 && !seen.has(lower)) {
            seen.add(lower);
            result.push(trimmed);
          }
        }
      }
      return result;
    }
    return [];
  } catch {
    return [];
  }
}

function escapeSqlLikeTerm(term: string): string {
  return term
    .replace(/\\/g, '\\\\')
    .replace(/%/g, '\\%')
    .replace(/_/g, '\\_');
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function computeRelevanceScore(
  row: PublicJobRow,
  qNorm: string,
  wordBoundaryRegex: RegExp | null
): number {
  if (!qNorm) return 0;

  let score = 0;

  const titleNorm = cleanText(row.title);
  if (titleNorm === qNorm) {
    score += 1600;
  } else if (titleNorm.startsWith(qNorm)) {
    score += 1300;
  } else if (wordBoundaryRegex && wordBoundaryRegex.test(titleNorm)) {
    score += 1150;
  } else if (titleNorm.includes(qNorm)) {
    score += 1000;
  }

  const stackItems = parseTechStack(row.tech_stack);
  let hasExactStack = false;
  let hasSubstringStack = false;
  for (const item of stackItems) {
    const itemNorm = cleanText(item);
    if (!itemNorm) continue;
    if (itemNorm === qNorm) {
      hasExactStack = true;
      break;
    }
    if (itemNorm.includes(qNorm)) {
      hasSubstringStack = true;
    }
  }
  if (hasExactStack) {
    score += 650;
  } else if (hasSubstringStack) {
    score += 500;
  }

  const companyNorm = cleanText(row.company);
  const seniorityNorm = cleanText(row.required_seniority ?? '');
  if (companyNorm.includes(qNorm) || seniorityNorm.includes(qNorm)) {
    score += 200;
  }

  if (row.desc_match === 1) {
    score += 50;
  }

  return score;
}

function pickMostFrequentLabel(labelCounts: Map<string, number>): string {
  let bestLabel = '';
  let bestCount = -1;
  for (const [label, count] of labelCounts.entries()) {
    if (
      count > bestCount ||
      (count === bestCount && label.localeCompare(bestLabel, 'pt-BR') < 0)
    ) {
      bestLabel = label;
      bestCount = count;
    }
  }
  return bestLabel;
}

const PERIOD_SQL_MODIFIERS: Record<PeriodSlug, string> = {
  '24h': '-1 day',
  '3d': '-3 days',
  '7d': '-7 days',
};

export class PublicJobRepository {
  constructor() {
    initDatabase();
  }

  public searchPublicJobs(
    params: PublicJobSearchParams = {},
    options?: { now?: string }
  ): PublicJobSearchResult {
    const appliedFilters = normalizePublicJobFilterState(params);
    const limit = Math.min(30, Math.max(1, Math.trunc(Number(params.limit) || 24)));
    const page = appliedFilters.page;
    const offset = (page - 1) * limit;
    const q = appliedFilters.q;

    const whereClauses: string[] = [
      "(status IS NULL OR status = 'active')",
      'is_tech_software = 1',
      "LOWER(TRIM(platform)) NOT LIKE '%bebee%'",
      "LOWER(company) NOT LIKE '%bebee%'",
      "LOWER(url) NOT LIKE '%bebee.com%'",
    ];
    const queryParams: Array<string | number> = [];

    let descSelect = '0 AS desc_match';
    if (q.length > 0) {
      const escapedQ = escapeSqlLikeTerm(q);
      const pattern = `%${escapedQ}%`;
      descSelect =
        "CASE WHEN LOWER(description) LIKE LOWER(?) ESCAPE '\\' THEN 1 ELSE 0 END AS desc_match";
      queryParams.push(pattern);

      whereClauses.push(
        "(title LIKE ? ESCAPE '\\' OR company LIKE ? ESCAPE '\\' OR tech_stack LIKE ? ESCAPE '\\' OR description LIKE ? ESCAPE '\\' OR location LIKE ? ESCAPE '\\' OR city LIKE ? ESCAPE '\\' OR state LIKE ? ESCAPE '\\' OR work_model LIKE ? ESCAPE '\\' OR required_seniority LIKE ? ESCAPE '\\')"
      );
      queryParams.push(
        pattern,
        pattern,
        pattern,
        pattern,
        pattern,
        pattern,
        pattern,
        pattern,
        pattern
      );
    }

    if (appliedFilters.periodo) {
      const periodModifier = PERIOD_SQL_MODIFIERS[appliedFilters.periodo];
      const nowRef = options?.now ?? 'now';
      whereClauses.push(
        "published_at IS NOT NULL AND TRIM(published_at) != '' AND datetime(published_at) >= datetime(?, ?)"
      );
      queryParams.push(nowRef, periodModifier);
    }

    const whereSql = whereClauses.join(' AND ');
    const deduplicatedRows = db
      .prepare(
        `
        WITH eligible AS (
          SELECT
            id, url, title, company, platform, location, city, state,
            work_model, required_seniority, salary, category, tech_stack,
            published_at, created_at,
            ${descSelect},
            ROW_NUMBER() OVER (
              PARTITION BY COALESCE(NULLIF(TRIM(fingerprint), ''), id)
              ORDER BY published_at DESC, created_at DESC, id ASC
            ) AS rn
          FROM jobs
          WHERE ${whereSql}
        )
        SELECT
          id, url, title, company, platform, location, city, state,
          work_model, required_seniority, salary, category, tech_stack,
          published_at, created_at, desc_match
        FROM eligible
        WHERE rn = 1
        ORDER BY published_at DESC, created_at DESC, id ASC
      `
      )
      .all(...queryParams) as PublicJobRow[];

    const stateCounts = new Map<string, number>();
    const cityBuckets = new Map<string, CityFacetAccumulator>();
    const workModelCounts: Record<WorkModelSlug, number> = {
      remoto: 0,
      hibrido: 0,
      presencial: 0,
    };
    const seniorityCounts: Record<SenioritySlug, number> = {
      estagio: 0,
      junior: 0,
      pleno: 0,
      senior: 0,
      lideranca: 0,
      'nao-informada': 0,
    };
    let hasSalaryCount = 0;
    let remoteAdditionCount = 0;

    const matchedRows: Array<{ row: PublicJobRow; recencyIndex: number }> = [];

    const activeUf = appliedFilters.uf;
    const activeCidade = appliedFilters.cidade;
    const activeIncluirRemoto = appliedFilters.incluirRemoto;
    const activeModalidade = appliedFilters.modalidade;
    const activeSenioridade = appliedFilters.senioridade;
    const activeSalario = appliedFilters.salario;
    const canIncludeRemote = appliedFilters.remoteToggleState === 'enabled';

    for (let index = 0; index < deduplicatedRows.length; index++) {
      const row = deduplicatedRows[index];

      const rowUf = normalizeUf(row.state);
      const rowCityLabel = rowUf ? normalizeOptionalJobField(row.city) : null;
      const rowCitySlug = rowCityLabel ? slugifyCity(rowCityLabel) : null;
      const rowWorkModel = mapRowWorkModelToSlug(row.work_model);
      const rowSeniority = mapRowSeniorityToSlug(row.required_seniority);
      const rowHasSalary = hasDisclosedSalary(row.salary);

      const strictGeoMatch =
        activeUf === null
          ? true
          : rowUf === activeUf && (activeCidade === null ? true : rowCitySlug === activeCidade);

      const geoMatch = activeIncluirRemoto
        ? strictGeoMatch || rowWorkModel === 'remoto'
        : strictGeoMatch;

      const modalidadeMatch =
        activeModalidade.length === 0
          ? true
          : rowWorkModel !== null && activeModalidade.includes(rowWorkModel);

      const senioridadeMatch =
        activeSenioridade.length === 0 ? true : activeSenioridade.includes(rowSeniority);

      const salarioMatch = !activeSalario ? true : rowHasSalary;

      if (geoMatch && modalidadeMatch && senioridadeMatch && salarioMatch) {
        matchedRows.push({ row, recencyIndex: index });
      }

      if (modalidadeMatch && senioridadeMatch && salarioMatch && rowUf !== null) {
        stateCounts.set(rowUf, (stateCounts.get(rowUf) ?? 0) + 1);
      }

      if (
        activeUf !== null &&
        rowUf === activeUf &&
        rowCitySlug !== null &&
        rowCityLabel !== null &&
        modalidadeMatch &&
        senioridadeMatch &&
        salarioMatch
      ) {
        let bucket = cityBuckets.get(rowCitySlug);
        if (!bucket) {
          bucket = { count: 0, labelCounts: new Map<string, number>() };
          cityBuckets.set(rowCitySlug, bucket);
        }
        bucket.count += 1;
        bucket.labelCounts.set(rowCityLabel, (bucket.labelCounts.get(rowCityLabel) ?? 0) + 1);
      }

      if (
        canIncludeRemote &&
        senioridadeMatch &&
        salarioMatch &&
        rowWorkModel === 'remoto' &&
        !strictGeoMatch
      ) {
        remoteAdditionCount += 1;
      }

      if (strictGeoMatch && senioridadeMatch && salarioMatch && rowWorkModel !== null) {
        workModelCounts[rowWorkModel] += 1;
      }

      if (geoMatch && modalidadeMatch && salarioMatch) {
        seniorityCounts[rowSeniority] += 1;
      }

      if (geoMatch && modalidadeMatch && senioridadeMatch && rowHasSalary) {
        hasSalaryCount += 1;
      }
    }

    if (appliedFilters.ordem === 'relevancia' && q.length > 0 && matchedRows.length > 1) {
      const qNorm = cleanText(q);
      const wordBoundaryRegex =
        qNorm.length > 0
          ? new RegExp(`(?:^|[^a-z0-9#+.])(${escapeRegExp(qNorm)})(?:$|[^a-z0-9#+.])`)
          : null;

      const scored = matchedRows.map((entry) => ({
        ...entry,
        score: computeRelevanceScore(entry.row, qNorm, wordBoundaryRegex),
      }));
      scored.sort((a, b) => b.score - a.score || a.recencyIndex - b.recencyIndex);
      for (let i = 0; i < scored.length; i++) {
        matchedRows[i] = scored[i];
      }
    }

    const totalCount = matchedRows.length;
    const totalPages = totalCount === 0 ? 0 : Math.ceil(totalCount / limit);

    const pagedRows =
      totalCount === 0 || offset >= totalCount
        ? []
        : matchedRows.slice(offset, offset + limit).map((entry) => entry.row);

    const jobs: PublicJobItem[] = pagedRows.map((row) => {
      const safeUrl = getSafeExternalJobUrl(row.url);

      return {
        id: row.id,
        slug: buildPublicJobSlug(row.title, row.id),
        url: safeUrl ? row.url : '',
        safeUrl,
        title: row.title,
        company: row.company,
        platform: row.platform,
        platformLabel: formatPlatformLabel(row.platform),
        location: normalizeOptionalJobField(row.location),
        city: normalizeOptionalJobField(row.city),
        state: normalizeOptionalJobField(row.state),
        workModel: normalizeOptionalJobField(row.work_model),
        requiredSeniority: normalizeOptionalJobField(row.required_seniority),
        salary: normalizeOptionalJobField(row.salary),
        category: normalizeOptionalJobField(row.category),
        techStack: parseTechStack(row.tech_stack),
        publishedAt: row.published_at,
        createdAt: row.created_at,
        publishedAtLabel: formatRelativePublishedAtPtBr(row.published_at, row.created_at),
      };
    });

    const states: PublicStateFacetItem[] = Array.from(stateCounts.entries())
      .map(([uf, count]) => ({
        uf,
        name: BRAZILIAN_UFS[uf] ?? uf,
        count,
      }))
      .sort((a, b) => b.count - a.count || a.uf.localeCompare(b.uf));

    const cities: PublicCityFacetItem[] =
      activeUf === null
        ? []
        : Array.from(cityBuckets.entries())
            .map(([slug, bucket]) => ({
              slug,
              label: pickMostFrequentLabel(bucket.labelCounts),
              count: bucket.count,
            }))
            .sort((a, b) => b.count - a.count || a.label.localeCompare(b.label, 'pt-BR'));

    const workModels: PublicWorkModelFacetItem[] = WORK_MODEL_SLUGS.map((slug) => ({
      slug,
      label: WORK_MODEL_LABELS[slug],
      count: workModelCounts[slug],
    }));

    const seniorities: PublicSeniorityFacetItem[] = SENIORITY_SLUGS.map((slug) => ({
      slug,
      label: SENIORITY_LABELS[slug],
      count: seniorityCounts[slug],
      ...(slug === 'nao-informada' ? { isUnspecified: true } : {}),
    }));

    return {
      jobs,
      pagination: {
        page,
        limit,
        totalPages,
        totalCount,
      },
      facets: {
        states,
        cities,
        workModels,
        seniorities,
        hasSalaryCount,
        remoteAdditionCount,
        remoteToggleState: appliedFilters.remoteToggleState,
      },
      appliedFilters,
    };
  }
}
