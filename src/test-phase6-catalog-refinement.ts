import assert from 'node:assert';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import Database from 'better-sqlite3';
import { NextRequest } from 'next/server';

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
    // NOTE: salario still counts (+1) until the salary filter is removed from the UI in a later plan;
    // dropping it here would regress Phase 2 SSR badge assertions.
    assert.strictEqual(
      countActivePublicFilters(normalizePublicJobFilterState({ salario: true, periodo: '7d' })),
      2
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

  console.log('\n🎉 PHASE 6 (06-01): TODOS OS TESTES PASSARAM\n');
}

runPhase6CatalogRefinementTests().catch((err) => {
  console.error('❌ FALHA:', err);
  process.exit(1);
});
