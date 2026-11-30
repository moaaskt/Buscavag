import assert from 'node:assert';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import Database from 'better-sqlite3';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { NextRequest } from 'next/server';
import type { PublicJobFacets } from './db/publicJobRepository';
import type { PublicJobFilterState } from './utils/publicJobFilters';

function sha256File(filePath: string): string {
  return crypto.createHash('sha256').update(fs.readFileSync(filePath)).digest('hex');
}

const REF = '2026-06-15 12:00:00';
const REF_MS = Date.UTC(2026, 5, 15, 12, 0, 0);
const SEC = 1000;
const HOUR = 3600 * SEC;
const DAY = 24 * HOUR;

function isoAt(offsetMs: number): string {
  return new Date(REF_MS - offsetMs).toISOString();
}

async function runPhase6CatalogRefinementTests() {
  console.log('\n======================================================');
  console.log('  BUSCAVAG - TESTES PHASE 6: REFINAMENTO DO CATÁLOGO');
  console.log('======================================================\n');

  const realDbPath = path.resolve(process.cwd(), 'buscavag.db');
  const realDbExists = fs.existsSync(realDbPath);
  const preRealHash = realDbExists ? sha256File(realDbPath) : null;

  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'buscavag-phase6-test-'));
  const tempDbPath = path.join(tempDir, 'test-buscavag-phase6.db');
  let dbModule: typeof import('./db/index') | null = null;

  try {
    if (realDbExists) {
      const realRoDb = new Database(realDbPath, { readonly: true, fileMustExist: true });
      try {
        await realRoDb.backup(tempDbPath);
      } finally {
        realRoDb.close();
      }
      console.log('  ✅ [SETUP] Clone isolado criado em os.tmpdir() via backup somente leitura');
    } else {
      console.log('  ✅ [SETUP] buscavag.db ausente; utilizando banco temporário novo');
    }

    process.env.DATABASE_PATH = tempDbPath;
    dbModule = await import('./db/index');
    const { db, initDatabase } = dbModule;
    initDatabase();

    const dbList = db.pragma('database_list') as Array<{ name: string; file: string }>;
    assert.strictEqual(path.resolve(dbList[0].file), path.resolve(tempDbPath));

    const filters = await import('./utils/publicJobFilters');
    const { PublicJobRepository } = await import('./db/publicJobRepository');
    const { GET: getPublicJobs } = await import('./app/api/public/jobs/route');
    const {
      PublicJobsApiQuerySchema,
      normalizePeriod,
      buildVagasHref,
      mergePublicJobFiltersResetPage,
      countActivePublicFilters,
      normalizePublicJobFilterState,
      parsePublicJobFiltersFromSearchParams,
      PERIOD_LABELS,
    } = filters;

    // ---------------------------------------------------------------------
    // Block 1: Zod, URL serialization & active count
    // ---------------------------------------------------------------------
    console.log('\n--- 1. Zod, URL & contagem de filtros ativos ---');
    for (const slug of ['24h', '3d', '7d'] as const) {
      const r = PublicJobsApiQuerySchema.safeParse({ periodo: slug });
      assert.ok(r.success, `periodo=${slug} deve ser aceito`);
      assert.strictEqual(r.success && r.data.periodo, slug);
      assert.strictEqual(buildVagasHref({ periodo: slug }), `/vagas?periodo=${slug}`);
      assert.ok(PERIOD_LABELS[slug].length > 0);
    }
    for (const bad of ['10d', '1m', 'hoje']) {
      assert.strictEqual(PublicJobsApiQuerySchema.safeParse({ periodo: bad }).success, false);
    }
    assert.strictEqual(normalizePeriod(' 3D '), '3d');
    assert.strictEqual(normalizePeriod('hoje'), undefined);
    assert.strictEqual(normalizePeriod(''), undefined);
    assert.strictEqual(normalizePeriod(null), undefined);
    assert.strictEqual(buildVagasHref({}), '/vagas');
    assert.strictEqual(buildVagasHref({ periodo: undefined }), '/vagas');
    assert.strictEqual(
      buildVagasHref({ senioridade: ['pleno'], periodo: '7d', salario: true }),
      '/vagas?senioridade=pleno&periodo=7d&salario=1'
    );
    assert.strictEqual(
      parsePublicJobFiltersFromSearchParams(new URLSearchParams('periodo=24h')).periodo,
      '24h'
    );
    const base = normalizePublicJobFilterState({ page: 5 });
    const merged = mergePublicJobFiltersResetPage(base, { periodo: '3d' });
    assert.strictEqual(merged.periodo, '3d');
    assert.strictEqual(merged.page, 1);
    assert.strictEqual(countActivePublicFilters(normalizePublicJobFilterState({ periodo: '24h' })), 1);
    // Plan 06-03: salario is removed from countActivePublicFilters (D-13, D-15), only periodo counts (+1)
    assert.strictEqual(
      countActivePublicFilters(normalizePublicJobFilterState({ salario: true, periodo: '7d' })),
      1
    );
    console.log('  ✅ [PASS] Bloco 1');

    // ---------------------------------------------------------------------
    // Block 2: Temporal SQL filtering with isolated fixtures
    // ---------------------------------------------------------------------
    console.log('\n--- 2. Filtro temporal SQLite (fixtures isoladas, relógio injetado) ---');
    const runToken = 'p6fx' + crypto.randomBytes(4).toString('hex');
    const company = `P6 Fixture ${runToken}`;
    const insertJob = db.prepare(`
      INSERT INTO jobs (
        id, url, title, company, platform, description, published_at, created_at,
        location, city, state, work_model, required_seniority, salary, tech_stack,
        is_tech_software, is_junior_fullstack, overall_score, status, fingerprint
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);

    type Fixture = {
      name: string;
      publishedAt: string | null;
      state: 'SP' | 'RJ';
      workModel: 'Presencial' | 'Híbrido' | 'Remoto';
      seniority: 'Pleno' | 'Júnior' | 'Sênior';
    };
    const fixtures: Fixture[] = [
      { name: 'h6', publishedAt: isoAt(6 * HOUR), state: 'SP', workModel: 'Presencial', seniority: 'Pleno' },
      { name: 'd2', publishedAt: isoAt(2 * DAY), state: 'RJ', workModel: 'Híbrido', seniority: 'Júnior' },
      { name: 'd5', publishedAt: isoAt(5 * DAY), state: 'SP', workModel: 'Remoto', seniority: 'Sênior' },
      { name: 'd12', publishedAt: isoAt(12 * DAY), state: 'RJ', workModel: 'Presencial', seniority: 'Pleno' },
      // NOTE: jobs.published_at is NOT NULL in the schema, so a literal NULL cannot be seeded
      // without a schema change (forbidden, D-05). The NULL branch of the SQL clause is covered by
      // a whitespace-only value, which is the closest representable "missing date".
      { name: 'nullDate', publishedAt: '   ', state: 'SP', workModel: 'Presencial', seniority: 'Pleno' },
      { name: 'emptyDate', publishedAt: '', state: 'SP', workModel: 'Híbrido', seniority: 'Pleno' },
      { name: 'invalidDate', publishedAt: 'data-invalida', state: 'RJ', workModel: 'Presencial', seniority: 'Júnior' },
      { name: 'b24Exact', publishedAt: isoAt(DAY), state: 'RJ', workModel: 'Presencial', seniority: 'Júnior' },
      { name: 'b24Before', publishedAt: isoAt(DAY + SEC), state: 'SP', workModel: 'Híbrido', seniority: 'Pleno' },
      { name: 'b24After', publishedAt: isoAt(DAY - SEC), state: 'SP', workModel: 'Híbrido', seniority: 'Sênior' },
      { name: 'b3Exact', publishedAt: isoAt(3 * DAY), state: 'SP', workModel: 'Presencial', seniority: 'Pleno' },
      { name: 'b3Before', publishedAt: isoAt(3 * DAY + SEC), state: 'RJ', workModel: 'Híbrido', seniority: 'Sênior' },
      { name: 'b3After', publishedAt: isoAt(3 * DAY - SEC), state: 'RJ', workModel: 'Presencial', seniority: 'Júnior' },
      { name: 'b7Exact', publishedAt: isoAt(7 * DAY), state: 'SP', workModel: 'Híbrido', seniority: 'Júnior' },
      { name: 'b7Before', publishedAt: isoAt(7 * DAY + SEC), state: 'RJ', workModel: 'Presencial', seniority: 'Pleno' },
      { name: 'b7After', publishedAt: isoAt(7 * DAY - SEC), state: 'SP', workModel: 'Presencial', seniority: 'Sênior' },
    ];
    const FIXTURE_COUNT = fixtures.length;
    const fid = (name: string) => `p6fx-${runToken}-${name}`;

    for (const f of fixtures) {
      const id = fid(f.name);
      const city = f.state === 'SP' ? 'São Paulo' : 'Rio de Janeiro';
      insertJob.run(
        id,
        `https://example.com/vagas/${id}`,
        `Engenheiro ${runToken} ${f.name}`,
        company,
        'gupy',
        `Vaga sintética ${runToken}`,
        f.publishedAt,
        isoAt(0),
        `${city}, ${f.state}`,
        city,
        f.state,
        f.workModel,
        f.seniority,
        'Não informado',
        JSON.stringify(['TypeScript']),
        1,
        0,
        80,
        'active',
        `fp-${id}`
      );
    }

    const repo = new PublicJobRepository();
    const search = (periodo?: '24h' | '3d' | '7d') =>
      repo.searchPublicJobs({ q: runToken, limit: 30, periodo }, { now: REF });
    const ids = (r: ReturnType<typeof search>) => r.jobs.map((j) => j.id).sort();
    const expected = (names: string[]) => names.map(fid).sort();

    // Isolation guard
    const all = search(undefined);
    assert.strictEqual(all.jobs.length, FIXTURE_COUNT, 'Guarda de isolamento: apenas fixtures');
    assert.ok(all.jobs.every((j) => j.id.startsWith(`p6fx-${runToken}-`)));
    assert.deepStrictEqual(ids(all), expected(fixtures.map((f) => f.name)));

    const windows: Record<'24h' | '3d' | '7d', string[]> = {
      '24h': ['h6', 'b24Exact', 'b24After'],
      '3d': ['h6', 'b24Exact', 'b24After', 'b24Before', 'd2', 'b3Exact', 'b3After'],
      '7d': [
        'h6', 'b24Exact', 'b24After', 'b24Before', 'd2', 'b3Exact', 'b3After', 'b3Before',
        'd5', 'b7Exact', 'b7After',
      ],
    };

    for (const [periodo, names] of Object.entries(windows) as Array<['24h' | '3d' | '7d', string[]]>) {
      const r = search(periodo);
      assert.deepStrictEqual(ids(r), expected(names), `Conjunto de fixtures para ${periodo}`);
      assert.strictEqual(r.appliedFilters.periodo, periodo);
      for (const bad of ['nullDate', 'emptyDate', 'invalidDate', 'd12']) {
        assert.ok(!ids(r).includes(fid(bad)), `${bad} deve ser omitido em ${periodo} (D-08)`);
      }
      const prefix = periodo === '24h' ? 'b24' : periodo === '3d' ? 'b3' : 'b7';
      assert.ok(ids(r).includes(fid(`${prefix}Exact`)), `${prefix}Exact incluído (>=)`);
      assert.ok(!ids(r).includes(fid(`${prefix}Before`)), `${prefix}Before excluído`);
      assert.ok(ids(r).includes(fid(`${prefix}After`)), `${prefix}After incluído`);

      // Ordering preserved (published_at DESC)
      const pubs = r.jobs.map((j) => j.publishedAt as string);
      assert.deepStrictEqual(pubs, [...pubs].sort().reverse(), 'Ordem published_at DESC preservada');

      // Facet coherence scoped to fixtures in window
      const inWindow = fixtures.filter((f) => names.includes(f.name));
      const stateExp = (uf: string) => inWindow.filter((f) => f.state === uf).length;
      for (const uf of ['SP', 'RJ']) {
        const got = r.facets.states.find((s) => s.uf === uf)?.count ?? 0;
        assert.strictEqual(got, stateExp(uf), `Faceta estado ${uf} em ${periodo}`);
      }
      const wmMap = { presencial: 'Presencial', hibrido: 'Híbrido', remoto: 'Remoto' } as const;
      for (const wm of r.facets.workModels) {
        const exp = inWindow.filter((f) => f.workModel === wmMap[wm.slug]).length;
        assert.strictEqual(wm.count, exp, `Faceta modalidade ${wm.slug} em ${periodo}`);
      }
      const senMap: Record<string, string> = { pleno: 'Pleno', junior: 'Júnior', senior: 'Sênior' };
      for (const sen of r.facets.seniorities) {
        const exp = senMap[sen.slug] ? inWindow.filter((f) => f.seniority === senMap[sen.slug]).length : 0;
        assert.strictEqual(sen.count, exp, `Faceta senioridade ${sen.slug} em ${periodo}`);
      }
    }
    console.log('  ✅ [PASS] Bloco 2: janelas 24h/3d/7d, fronteiras exatas ±1s, D-08 e facetas coerentes');

    // ---------------------------------------------------------------------
    // Block 3: List vs. Grid View Mode & SSR Hydration Guard (SEARCH-09, D-09..D-12)
    // ---------------------------------------------------------------------
    console.log('\n--- 3. List vs. Grid View Mode & SSR Hydration Guard ---');

    // SCOPE LIMIT (explicit): renderToStaticMarkup only proves the SERVER snapshot
    // is 'list' (server/first-client-frame parity, i.e. absence of hydration MISMATCH).
    // It does NOT prove absence of FLICKER nor persistence after reload; those are
    // covered by the mandatory browser verification in Task 3.

    const {
      getViewModeSnapshot,
      getViewModeServerSnapshot,
      isDesktopViewport,
      getStoredViewMode,
      VIEW_MODE_STORAGE_KEY,
      DESKTOP_MIN_WIDTH,
      DESKTOP_MEDIA_QUERY,
    } = await import('./hooks/useViewMode');
    const { PublicJobsContainer } = await import('./components/portal/PublicJobsContainer');
    const { PublicJobCard } = await import('./components/portal/PublicJobCard');
    const { PublicViewModeToggle } = await import('./components/portal/PublicViewModeToggle');
    type PublicJobItemType = import('./db/publicJobRepository').PublicJobItem;

    // 3.1 Unit test getSnapshot / getServerSnapshot in isolation (stub localStorage)
    console.log('  Testing getSnapshot / getServerSnapshot in isolation...');
    assert.strictEqual(
      getViewModeServerSnapshot(),
      'list',
      'getServerSnapshot MUST unconditionally return "list"'
    );

    const originalLocalStorage = globalThis.localStorage;
    try {
      // 1. 'grid' -> 'grid'
      (globalThis as any).localStorage = {
        getItem: (k: string) => (k === VIEW_MODE_STORAGE_KEY ? 'grid' : null),
      };
      assert.strictEqual(getViewModeSnapshot(), 'grid', 'getSnapshot returns "grid" when stored value is grid');

      // 2. 'list' -> 'list'
      (globalThis as any).localStorage = {
        getItem: (k: string) => (k === VIEW_MODE_STORAGE_KEY ? 'list' : null),
      };
      assert.strictEqual(getViewModeSnapshot(), 'list', 'getSnapshot returns "list" when stored value is list');

      // 3. null -> 'list'
      (globalThis as any).localStorage = {
        getItem: () => null,
      };
      assert.strictEqual(getViewModeSnapshot(), 'list', 'getSnapshot returns "list" when stored value is null');

      // 4. garbage -> 'list'
      (globalThis as any).localStorage = {
        getItem: () => 'invalid_mode_xyz',
      };
      assert.strictEqual(getViewModeSnapshot(), 'list', 'getSnapshot returns "list" when stored value is invalid/garbage');

      // 5. throwing storage -> 'list'
      (globalThis as any).localStorage = {
        getItem: () => {
          throw new Error('Access denied (restricted private browsing)');
        },
      };
      assert.strictEqual(getViewModeSnapshot(), 'list', 'getSnapshot returns "list" when storage throws (privacy mode)');
    } finally {
      (globalThis as any).localStorage = originalLocalStorage;
    }

    // 3.2 SSR Markup tests
    const sampleJobWithSalary: PublicJobItemType = {
      id: 'job-sample-1',
      slug: 'desenvolvedor-frontend-senior-job-sample-1',
      url: 'https://example.com/vagas/job-sample-1',
      safeUrl: 'https://example.com/vagas/job-sample-1',
      title: 'Desenvolvedor Frontend Sênior',
      company: 'TechCorp Brasil',
      platform: 'gupy',
      platformLabel: 'Gupy',
      location: 'São Paulo, SP',
      city: 'São Paulo',
      state: 'SP',
      workModel: 'Híbrido',
      requiredSeniority: 'Sênior',
      salary: 'R$ 15.000',
      category: 'Frontend',
      techStack: ['React', 'TypeScript', 'Next.js', 'Tailwind'],
      publishedAt: '2026-06-15T10:00:00.000Z',
      createdAt: '2026-06-15T10:00:00.000Z',
      publishedAtLabel: 'há 2 horas',
    };

    const sampleJobWithoutSalary: PublicJobItemType = {
      id: 'job-sample-2',
      slug: 'engenheiro-de-dados-junior-job-sample-2',
      url: 'https://example.com/vagas/job-sample-2',
      safeUrl: 'https://example.com/vagas/job-sample-2',
      title: 'Engenheiro de Dados Júnior',
      company: 'DataSolutions',
      platform: 'greenhouse',
      platformLabel: 'Greenhouse',
      location: 'Remoto',
      city: null,
      state: null,
      workModel: 'Remoto',
      requiredSeniority: 'Júnior',
      salary: null,
      category: 'Data',
      techStack: ['Python', 'SQL'],
      publishedAt: '2026-06-15T11:00:00.000Z',
      createdAt: '2026-06-15T11:00:00.000Z',
      publishedAtLabel: 'há 1 hora',
    };

    // PublicJobsContainer SSR: renders default 'list' layout with flex flex-col gap-3
    const containerHtml = renderToStaticMarkup(
      React.createElement(PublicJobsContainer, {
        jobs: [sampleJobWithSalary, sampleJobWithoutSalary],
      })
    );
    assert.ok(
      containerHtml.includes('flex flex-col gap-3'),
      'PublicJobsContainer DEVE renderizar com "flex flex-col gap-3" no SSR (snapshot de servidor list)'
    );
    assert.ok(
      !containerHtml.includes('grid-cols-1 md:grid-cols-2') && !containerHtml.includes('lg:grid-cols-2'),
      'PublicJobsContainer no SSR NÃO deve conter classes de grid para prevenir hydration mismatch'
    );
    assert.ok(containerHtml.includes('Desenvolvedor Frontend Sênior'));
    assert.ok(containerHtml.includes('Engenheiro de Dados Júnior'));

    // PublicJobCard in List Mode:
    const listHtml = renderToStaticMarkup(
      React.createElement(PublicJobCard, { job: sampleJobWithSalary, layout: 'list' })
    );
    assert.ok(
      listHtml.includes('flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between'),
      'PublicJobCard layout="list" deve renderizar layout horizontal'
    );
    assert.ok(
      !listHtml.includes('line-clamp-2 min-h-[2.75rem]'),
      'PublicJobCard layout="list" não deve aplicar line-clamp de grid'
    );

    // Essential fields in List Mode:
    assert.ok(listHtml.includes('TechCorp Brasil'), 'Empresa presente em list mode');
    assert.ok(listHtml.includes('Desenvolvedor Frontend Sênior'), 'Título presente em list mode');
    assert.ok(listHtml.includes('Híbrido'), 'Modalidade presente em list mode');
    assert.ok(listHtml.includes('Sênior'), 'Senioridade presente em list mode');
    assert.ok(listHtml.includes('R$ 15.000'), 'Salário presente em list mode');
    assert.ok(listHtml.includes('Gupy'), 'Plataforma presente em list mode');
    assert.ok(listHtml.includes('https://example.com/vagas/job-sample-1'), 'URL da vaga presente em list mode');
    assert.ok(listHtml.includes('rel="noopener noreferrer"'), 'rel noopener presente em list mode');

    // PublicJobCard in Grid Mode:
    const gridHtml = renderToStaticMarkup(
      React.createElement(PublicJobCard, { job: sampleJobWithSalary, layout: 'grid' })
    );
    assert.ok(
      gridHtml.includes('flex flex-col justify-between h-full'),
      'PublicJobCard layout="grid" deve ter "flex flex-col justify-between h-full" no article'
    );
    assert.ok(
      gridHtml.includes('line-clamp-2 min-h-[2.75rem]'),
      'PublicJobCard layout="grid" deve ter "line-clamp-2 min-h-[2.75rem]" no título h2'
    );
    assert.ok(
      gridHtml.includes('pt-3 mt-auto border-t border-border/50'),
      'PublicJobCard layout="grid" deve ter container de CTA com mt-auto e border-t'
    );
    assert.ok(
      gridHtml.includes('w-full'),
      'PublicJobCard layout="grid" deve ter botão CTA ocupando largura total (w-full)'
    );

    // Essential fields in Grid Mode (zero data loss):
    assert.ok(gridHtml.includes('TechCorp Brasil'), 'Empresa presente em grid mode');
    assert.ok(gridHtml.includes('Desenvolvedor Frontend Sênior'), 'Título presente em grid mode');
    assert.ok(gridHtml.includes('Híbrido'), 'Modalidade presente em grid mode');
    assert.ok(gridHtml.includes('Sênior'), 'Senioridade presente em grid mode');
    assert.ok(gridHtml.includes('R$ 15.000'), 'Salário presente em grid mode');
    assert.ok(
      gridHtml.includes('text-emerald-700'),
      'Salário com badge semântico destacado (text-emerald-700)'
    );
    assert.ok(gridHtml.includes('Gupy'), 'Plataforma presente em grid mode');
    assert.ok(gridHtml.includes('https://example.com/vagas/job-sample-1'), 'URL da vaga presente em grid mode');
    assert.ok(gridHtml.includes('rel="noopener noreferrer"'), 'rel noopener presente em grid mode');

    // Tech tags slicing: list mode slices up to 3, grid mode slices up to 2
    assert.ok(listHtml.includes('Next.js'), 'List mode deve incluir até 3 tags (Next.js presente)');
    assert.ok(!gridHtml.includes('Next.js'), 'Grid mode deve limitar a 2 tags (Next.js omitido)');
    assert.ok(gridHtml.includes('React') && gridHtml.includes('TypeScript'), 'Grid mode preserva as 2 primeiras tags');

    // PublicViewModeToggle in SSR
    const toggleHtml = renderToStaticMarkup(React.createElement(PublicViewModeToggle));
    assert.ok(
      toggleHtml.includes('aria-label="Modo de visualização do catálogo"'),
      'PublicViewModeToggle deve ter container acessível com aria-label'
    );
    assert.ok(
      toggleHtml.includes('Visualização em lista'),
      'PublicViewModeToggle deve conter botão de lista acessível'
    );
    assert.ok(
      toggleHtml.includes('Visualização em grade'),
      'PublicViewModeToggle deve conter botão de grade acessível'
    );
    assert.ok(
      toggleHtml.includes('aria-pressed="true"'),
      'Botão lista deve ter aria-pressed="true" no SSR por padrão'
    );
    assert.ok(
      toggleHtml.includes('aria-pressed="false"'),
      'Botão grade deve ter aria-pressed="false" no SSR por padrão'
    );
    assert.ok(
      toggleHtml.includes('hidden lg:inline-flex'),
      'PublicViewModeToggle DEVE conter "hidden lg:inline-flex" para ocultar em mobile/tablet (<1024px) e exibir em desktop (D-17)'
    );

    // 3.3 Breakpoint & Desktop/Mobile Isolation Tests (SEARCH-09, D-17)
    console.log('  Testing breakpoint isolation and desktop/mobile viewMode enforcement (D-17)...');
    assert.strictEqual(DESKTOP_MIN_WIDTH, 1024, 'DESKTOP_MIN_WIDTH deve ser 1024px');
    assert.strictEqual(DESKTOP_MEDIA_QUERY, '(min-width: 1024px)', 'DESKTOP_MEDIA_QUERY deve ser (min-width: 1024px)');

    const originalWindow = (globalThis as any).window;
    try {
      // Setup stored preference as 'grid'
      (globalThis as any).localStorage = {
        getItem: (k: string) => (k === VIEW_MODE_STORAGE_KEY ? 'grid' : null),
        setItem: () => {
          throw new Error('localStorage.setItem NÃO pode ser invocado durante inspeção responsiva');
        },
      };

      // Helper to mock window with given width and matchMedia
      const setMockWindow = (width: number) => {
        (globalThis as any).window = {
          innerWidth: width,
          matchMedia: (query: string) => {
            const minWidthMatch = query.match(/min-width:\s*(\d+)px/);
            const minWidth = minWidthMatch ? parseInt(minWidthMatch[1], 10) : 1024;
            return {
              matches: width >= minWidth,
              addEventListener: () => {},
              removeEventListener: () => {},
            };
          },
          addEventListener: () => {},
          removeEventListener: () => {},
          dispatchEvent: () => true,
        };
      };

      // Mobile (390px): Must force 'list', preserve 'grid' in localStorage
      setMockWindow(390);
      assert.strictEqual(isDesktopViewport(), false, '390px (mobile) NÃO é desktop');
      assert.strictEqual(getViewModeSnapshot(), 'list', 'Mobile (390px) DEVE forçar layout "list" mesmo com "grid" em localStorage');
      assert.strictEqual(getStoredViewMode(), 'grid', 'Preferência "grid" em localStorage NÃO deve ser apagada no mobile');

      // Tablet (768px): Must force 'list', preserve 'grid' in localStorage
      setMockWindow(768);
      assert.strictEqual(isDesktopViewport(), false, '768px (tablet) NÃO é desktop');
      assert.strictEqual(getViewModeSnapshot(), 'list', 'Tablet (768px) DEVE forçar layout "list" mesmo com "grid" em localStorage');
      assert.strictEqual(getStoredViewMode(), 'grid', 'Preferência "grid" em localStorage NÃO deve ser apagada no tablet');

      // Tablet boundary (1023px): Must force 'list'
      setMockWindow(1023);
      assert.strictEqual(isDesktopViewport(), false, '1023px (limite tablet) NÃO é desktop');
      assert.strictEqual(getViewModeSnapshot(), 'list', 'Limite tablet (1023px) DEVE forçar layout "list"');
      assert.strictEqual(getStoredViewMode(), 'grid', 'Preferência "grid" em localStorage permanece intacta no limite de 1023px');

      // Desktop boundary (1024px): Must restore 'grid'
      setMockWindow(1024);
      assert.strictEqual(isDesktopViewport(), true, '1024px (limite desktop) É desktop');
      assert.strictEqual(getViewModeSnapshot(), 'grid', 'Desktop (1024px) DEVE restaurar a preferência "grid" salva');

      // Desktop standard (1280px): Must keep 'grid'
      setMockWindow(1280);
      assert.strictEqual(isDesktopViewport(), true, '1280px (desktop) É desktop');
      assert.strictEqual(getViewModeSnapshot(), 'grid', 'Desktop (1280px) DEVE manter "grid"');

      // Dynamic resize simulation: Desktop (1280) -> Mobile (390) -> Desktop (1024)
      setMockWindow(1280);
      assert.strictEqual(getViewModeSnapshot(), 'grid', 'Inicia em desktop com grid');
      setMockWindow(390);
      assert.strictEqual(getViewModeSnapshot(), 'list', 'Ao redimensionar para mobile vira list sem mutação no storage');
      setMockWindow(1024);
      assert.strictEqual(getViewModeSnapshot(), 'grid', 'Ao retornar para desktop restaura grid automaticamente');

    } finally {
      (globalThis as any).window = originalWindow;
      (globalThis as any).localStorage = originalLocalStorage;
    }

    console.log('  ✅ [PASS] Bloco 3: Alternância Lista vs Grade, salvaguarda SSR anti-mismatch, contratos semânticos e responsividade 1024px (D-17)');

    // ---------------------------------------------------------------------
    // Block 4: Sidebar hierarchy, collapsible location, salary removal & mobile staging
    // ---------------------------------------------------------------------
    console.log('\n--- 4. Sidebar Hierarchy, Collapsible Location, Salary Removal & Mobile Staging ---');

    const { PublicFacetSidebar } = await import('./components/portal/PublicFacetSidebar');
    const { PublicMobileFilterSheet } = await import('./components/portal/PublicMobileFilterSheet');
    const { PublicActiveFiltersBar } = await import('./components/portal/PublicActiveFiltersBar');
    const { AppRouterContext } = await import('next/dist/shared/lib/app-router-context.shared-runtime');

    const mockRouterInstance = {
      back: () => {},
      forward: () => {},
      refresh: () => {},
      push: () => {},
      replace: () => {},
      prefetch: () => {},
      bfcacheId: 'test-bfcache-id',
    };

    const renderWithRouter = (element: React.ReactElement): string =>
      renderToStaticMarkup(
        React.createElement(AppRouterContext.Provider, { value: mockRouterInstance }, element)
      );

    const sampleFacets: PublicJobFacets = {
      states: [
        { uf: 'SP', name: 'São Paulo', count: 42 },
        { uf: 'SC', name: 'Santa Catarina', count: 12 },
        { uf: 'RJ', name: 'Rio de Janeiro', count: 8 },
      ],
      cities: [
        { slug: 'sao-paulo', label: 'São Paulo', count: 25 },
        { slug: 'campinas', label: 'Campinas', count: 7 },
      ],
      workModels: [
        { slug: 'remoto', label: 'Remoto', count: 30 },
        { slug: 'hibrido', label: 'Híbrido', count: 14 },
        { slug: 'presencial', label: 'Presencial', count: 10 },
      ],
      seniorities: [
        { slug: 'estagio', label: 'Estágio', count: 2 },
        { slug: 'junior', label: 'Júnior', count: 10 },
        { slug: 'pleno', label: 'Pleno', count: 20 },
        { slug: 'senior', label: 'Sênior', count: 15 },
        { slug: 'lideranca', label: 'Especialista / Tech Lead', count: 4 },
        { slug: 'nao-informada', label: 'Não informada', count: 6, isUnspecified: true },
      ],
      hasSalaryCount: 18,
      remoteAdditionCount: 19,
      remoteToggleState: 'hidden_no_uf',
    };

    // 4.1 PublicFacetSidebar Static Markup Audit
    const sidebarHtml = renderWithRouter(
      React.createElement(PublicFacetSidebar, {
        filters: normalizePublicJobFilterState({}),
        facets: sampleFacets,
      })
    );

    // Assert open section: Período de Publicação RadioGroup
    assert.ok(sidebarHtml.includes('Período de Publicação'), 'Sidebar deve renderizar título "Período de Publicação"');
    assert.ok(sidebarHtml.includes('Qualquer período'), 'Sidebar deve renderizar opção "Qualquer período"');
    assert.ok(sidebarHtml.includes('Últimas 24 horas'), 'Sidebar deve renderizar opção "Últimas 24 horas"');
    assert.ok(sidebarHtml.includes('Últimos 3 dias'), 'Sidebar deve renderizar opção "Últimos 3 dias"');
    assert.ok(sidebarHtml.includes('Últimos 7 dias'), 'Sidebar deve renderizar opção "Últimos 7 dias"');
    assert.ok(sidebarHtml.includes('data-slot="radio-group"'), 'Sidebar deve conter RadioGroup data-slot');

    // Assert open primary sections: Modalidade de Trabalho and Senioridade
    assert.ok(sidebarHtml.includes('Modalidade de Trabalho'), 'Sidebar deve conter seção aberta "Modalidade de Trabalho"');
    assert.ok(sidebarHtml.includes('Senioridade'), 'Sidebar deve conter seção aberta "Senioridade"');

    // Assert collapsible Localização section with Chevron trigger
    assert.ok(sidebarHtml.includes('Localização'), 'Sidebar deve conter cabeçalho/trigger "Localização"');
    assert.ok(sidebarHtml.includes('data-slot="collapsible"'), 'Sidebar deve conter container de Collapsible');
    assert.ok(sidebarHtml.includes('data-slot="collapsible-trigger"'), 'Sidebar deve conter CollapsibleTrigger');
    assert.ok(
      sidebarHtml.includes('lucide-chevron-down') || sidebarHtml.includes('lucide-chevron-up'),
      'Sidebar deve renderizar ícone Chevron no trigger de Localização'
    );

    // Assert complete salary removal (D-13)
    assert.strictEqual(
      /aria-labelledby="[^"]*salary-heading"/i.test(sidebarHtml),
      false,
      'Sidebar NÃO deve conter seção aria-labelledby=".*salary-heading" (D-13)'
    );
    assert.strictEqual(
      sidebarHtml.includes('Apenas vagas com salário divulgado'),
      false,
      'Sidebar NÃO deve conter texto "Apenas vagas com salário divulgado" (D-13)'
    );
    assert.strictEqual(
      sidebarHtml.includes('Remuneração'),
      false,
      'Sidebar NÃO deve conter cabeçalho "Remuneração" (D-13)'
    );

    // 4.2 PublicMobileFilterSheet Static Markup Audit
    const mobileSheetHtml = renderWithRouter(
      React.createElement(PublicMobileFilterSheet, {
        filters: normalizePublicJobFilterState({ uf: 'SP', modalidade: ['remoto'] }),
        facets: sampleFacets,
      })
    );

    // Assert neutral quick chips
    for (const quickChip of ['Remoto', 'Sênior', 'Pleno', 'Júnior']) {
      assert.ok(
        mobileSheetHtml.includes(`>${quickChip}<`),
        `Mobile sheet deve conter quick chip neutro "${quickChip}"`
      );
    }
    // Assert zero matches for salary quick chip
    assert.strictEqual(
      mobileSheetHtml.includes('Com salário'),
      false,
      'Mobile sheet NÃO deve conter quick chip "Com salário" (D-13)'
    );

    // 4.3 PublicActiveFiltersBar Static Markup Audit
    const activeBarWithPeriodHtml = renderWithRouter(
      React.createElement(PublicActiveFiltersBar, {
        filters: normalizePublicJobFilterState({
          periodo: '24h',
          salario: true,
        }),
        facets: sampleFacets,
      })
    );

    assert.ok(
      activeBarWithPeriodHtml.includes('Período: Últimas 24 horas'),
      'PublicActiveFiltersBar DEVE renderizar chip "Período: Últimas 24 horas" quando periodo="24h" (D-15)'
    );
    assert.ok(
      activeBarWithPeriodHtml.includes('aria-label="Remover filtro Período: Últimas 24 horas"'),
      'Chip de período deve possuir botão acessível de remoção'
    );
    assert.strictEqual(
      activeBarWithPeriodHtml.includes('Com salário'),
      false,
      'PublicActiveFiltersBar NÃO deve renderizar chip de salário mesmo se filters.salario for true (D-13, D-15)'
    );

    // 4.4 Mobile Sheet Transactional State Pure Helpers Audit
    // LIMITATION (explicit): renderToStaticMarkup and simulated functions only prove static markup
    // and pure helpers; they do NOT prove real transactional behavior and MUST NOT be reported as
    // evidence of D-16. Real evidence is Task 4 (mandatory interaction checklist). They stay as cheap regression guards.
    const openDraft = (currentFilters: PublicJobFilterState): PublicJobFilterState => ({
      ...currentFilters,
    });
    const clearDraft = (currentFilters: PublicJobFilterState): PublicJobFilterState =>
      normalizePublicJobFilterState({
        q: currentFilters.q,
        page: 1,
      });
    const discardDraft = (
      originalFilters: PublicJobFilterState,
      _unappliedDraft: PublicJobFilterState
    ): PublicJobFilterState => ({
      ...originalFilters,
    });

    const initialAppliedFilters = normalizePublicJobFilterState({
      q: 'typescript',
      uf: 'SP',
      modalidade: ['remoto'],
      senioridade: ['senior'],
      periodo: '3d',
      page: 2,
    });

    // Test open draft snapshot
    const draftAtOpen = openDraft(initialAppliedFilters);
    assert.deepStrictEqual(draftAtOpen, initialAppliedFilters, 'openDraft cria snapshot idêntico ao estado aplicado');

    // Test edit in draft
    const editedDraft = mergePublicJobFiltersResetPage(draftAtOpen, {
      periodo: '24h',
      modalidade: ['remoto', 'hibrido'],
    });
    assert.strictEqual(editedDraft.periodo, '24h');
    assert.strictEqual(initialAppliedFilters.periodo, '3d', 'Edição em draft NÃO afeta os filtros aplicados');

    // Test clear draft
    const clearedDraft = clearDraft(editedDraft);
    assert.strictEqual(clearedDraft.q, 'typescript', 'clearDraft preserva a query q');
    assert.strictEqual(clearedDraft.page, 1, 'clearDraft reseta a página para 1');
    assert.strictEqual(clearedDraft.uf, null, 'clearDraft limpa uf');
    assert.strictEqual(clearedDraft.modalidade.length, 0, 'clearDraft limpa modalidade');
    assert.strictEqual(clearedDraft.senioridade.length, 0, 'clearDraft limpa senioridade');
    assert.strictEqual(clearedDraft.periodo, undefined, 'clearDraft limpa periodo');

    // Test discard draft on cancel / close without apply
    const discardedResult = discardDraft(initialAppliedFilters, editedDraft);
    assert.deepStrictEqual(
      discardedResult,
      initialAppliedFilters,
      'discardDraft restaura deterministicamente os filtros aplicados originais'
    );

    console.log('  ✅ [PASS] Bloco 4: Hierarquia da Sidebar, colapsabilidade, remoção de salário e lógica transacional mobile');

    // ---------------------------------------------------------------------
    // Block 5: API route
    // ---------------------------------------------------------------------
    console.log('\n--- 5. GET /api/public/jobs ---');
    const okRes = await getPublicJobs(
      new NextRequest(`http://localhost:3000/api/public/jobs?periodo=24h&q=${runToken}`)
    );
    assert.strictEqual(okRes.status, 200);
    const okBody = await okRes.json();
    assert.strictEqual(okBody.success, true);
    assert.strictEqual(okBody.appliedFilters.periodo, '24h');
    assert.ok(Array.isArray(okBody.data));

    const badRes = await getPublicJobs(
      new NextRequest('http://localhost:3000/api/public/jobs?periodo=invalido')
    );
    assert.strictEqual(badRes.status, 400);
    const badBody = await badRes.json();
    assert.strictEqual(badBody.success, false);
    assert.match(String(badBody.error), /periodo/);
    console.log('  ✅ [PASS] Bloco 5: HTTP 200 / 400');
  } finally {
    try {
      dbModule?.db.close();
    } catch {
      // ignore
    }
    fs.rmSync(tempDir, { recursive: true, force: true });
    if (realDbExists && preRealHash) {
      const postRealHash = sha256File(realDbPath);
      assert.strictEqual(postRealHash, preRealHash, 'buscavag.db real DEVE permanecer intacto (SHA-256)');
      console.log('  ✅ [GUARD] SHA-256 do buscavag.db real inalterado');
    }
  }

  console.log('\n🎉 PHASE 6 (06-03): TODOS OS 5 BLOCOS PASSARAM COM SUCESSO\n');
}

runPhase6CatalogRefinementTests().catch((err) => {
  console.error('❌ FALHA:', err);
  process.exit(1);
});
