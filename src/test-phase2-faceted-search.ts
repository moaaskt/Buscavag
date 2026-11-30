import assert from 'node:assert';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import Database from 'better-sqlite3';
import { NextRequest } from 'next/server';
import {
  AppRouterContext,
  type AppRouterInstance,
} from 'next/dist/shared/lib/app-router-context.shared-runtime';
import type { PublicJobFacets } from './db/publicJobRepository';
import { generateJobFingerprint } from './utils/fingerprint';
import {
  buildVagasHref,
  computeRemoteToggleState,
  countActivePublicFilters,
  hasDisclosedSalary,
  mergePublicJobFiltersResetPage,
  normalizePublicJobFilterState,
  parsePublicJobFiltersFromRecord,
  parsePublicJobFiltersFromSearchParams,
  slugifyCity,
} from './utils/publicJobFilters';

function sha256File(filePath: string): string {
  return crypto.createHash('sha256').update(fs.readFileSync(filePath)).digest('hex');
}

async function runPhase2FacetedSearchTests() {
  console.log('\n======================================================');
  console.log('  BUSCAVAG - TESTES PHASE 2: BUSCA FACETADA TECH');
  console.log('======================================================\n');

  const realDbPath = path.resolve(process.cwd(), 'buscavag.db');
  const realDbExists = fs.existsSync(realDbPath);
  const preRealHash = realDbExists ? sha256File(realDbPath) : null;
  let preRealCount: number | null = null;

  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'buscavag-phase2-test-'));
  const tempDbPath = path.join(tempDir, 'test-buscavag-phase2.db');

  let dbModule: typeof import('./db/index') | null = null;

  try {
    if (realDbExists) {
      const realRoDb = new Database(realDbPath, { readonly: true, fileMustExist: true });
      try {
        const countRow = realRoDb.prepare('SELECT COUNT(*) AS cnt FROM jobs').get() as { cnt: number };
        preRealCount = Number(countRow.cnt);
        await realRoDb.backup(tempDbPath);
      } finally {
        realRoDb.close();
      }
      console.log(
        `  ✅ [SETUP] Clone isolado criado em os.tmpdir() (${preRealCount} vagas copiadas via backup somente leitura)`
      );
    } else {
      console.log('  ✅ [SETUP] buscavag.db ausente; utilizando banco temporário novo em os.tmpdir()');
    }

    process.env.DATABASE_PATH = tempDbPath;

    dbModule = await import('./db/index');
    const { db, initDatabase } = dbModule;
    initDatabase();

    const dbList = db.pragma('database_list') as Array<{ name: string; file: string }>;
    assert.strictEqual(
      path.resolve(dbList[0].file),
      path.resolve(tempDbPath),
      'Singleton db DEVE apontar estritamente para a cópia temporária isolada'
    );

    const { PublicJobRepository } = await import('./db/publicJobRepository');
    const { GET: getPublicJobs } = await import('./app/api/public/jobs/route');
    const { generateMetadata: generateVagasMetadata } = await import('./app/(portal)/vagas/page');

    // =========================================================================
    // SEÇÃO 1: Canonical URL, Cascade Rules & Parsers (D-04, D-06, D-07, D-12, D-15, D-16)
    // =========================================================================
    console.log('\n--- 1. Canonical URL & Cascade Rules (D-04, D-06, D-07, D-12, D-15, D-16) ---');

    assert.strictEqual(buildVagasHref({}), '/vagas');
    assert.strictEqual(
      buildVagasHref({ q: '', page: 1, ordem: 'recentes', salario: false, incluirRemoto: false }),
      '/vagas',
      'Defaults devem ser omitidos da URL canônica'
    );
    assert.strictEqual(
      buildVagasHref({ modalidade: ['remoto', 'hibrido', 'remoto'] }),
      '/vagas?modalidade=hibrido%2Cremoto',
      'Modalidade deve deduplicar e ordenar CSV alfabeticamente'
    );
    assert.strictEqual(
      buildVagasHref({ senioridade: ['senior', 'estagio', 'pleno', 'senior'] }),
      '/vagas?senioridade=estagio%2Cpleno%2Csenior',
      'Senioridade deve deduplicar e ordenar CSV alfabeticamente'
    );
    assert.strictEqual(
      buildVagasHref({ uf: null, cidade: 'sao-paulo', incluirRemoto: true }),
      '/vagas',
      'Sem uf, cidade e incluir_remoto devem ser omitidos (D-04 / D-07.5)'
    );
    assert.strictEqual(
      buildVagasHref({ uf: 'sp', cidade: 'São Paulo', incluirRemoto: true }),
      '/vagas?uf=SP&cidade=sao-paulo&incluir_remoto=1',
      'uf válido habilita cidade slugificada e incluir_remoto=1 sem modalidade restritiva'
    );
    assert.strictEqual(
      buildVagasHref({ uf: 'SP', modalidade: ['presencial'], incluirRemoto: true }),
      '/vagas?uf=SP&modalidade=presencial',
      'Modalidade presencial desabilita e omite incluir_remoto (D-07.1 / D-07.5)'
    );
    assert.strictEqual(
      buildVagasHref({ uf: 'SP', modalidade: ['hibrido'], incluirRemoto: true }),
      '/vagas?uf=SP&modalidade=hibrido',
      'Modalidade híbrida desabilita e omite incluir_remoto (D-07.1 / D-07.5)'
    );
    assert.strictEqual(
      buildVagasHref({ uf: 'SP', modalidade: ['remoto'], incluirRemoto: true }),
      '/vagas?uf=SP&modalidade=remoto',
      'Modalidade remota torna incluir_remoto redundante e o omite (D-07.3 / D-07.5)'
    );
    assert.strictEqual(
      buildVagasHref({ q: '', ordem: 'relevancia' }),
      '/vagas',
      'ordem=relevancia sem q deve fazer fallback para recentes e omitir ordem (D-15)'
    );
    assert.strictEqual(
      buildVagasHref({ q: 'react', ordem: 'relevancia', salario: true }),
      '/vagas?q=react&salario=1&ordem=relevancia',
      'ordem=relevancia com q ativo e salario=1 deve serializar em ordem fixa'
    );

    assert.strictEqual(computeRemoteToggleState(null, []), 'hidden_no_uf');
    assert.strictEqual(computeRemoteToggleState('SP', ['presencial']), 'disabled_contradictory');
    assert.strictEqual(computeRemoteToggleState('SP', ['hibrido']), 'disabled_contradictory');
    assert.strictEqual(computeRemoteToggleState('SP', ['remoto']), 'disabled_redundant');
    assert.strictEqual(
      computeRemoteToggleState('SP', ['hibrido', 'remoto']),
      'disabled_redundant'
    );
    assert.strictEqual(computeRemoteToggleState('SP', []), 'enabled');

    const parsedSalaryAlias = parsePublicJobFiltersFromRecord({
      uf: 'sc',
      cidade: 'Florianópolis',
      salario: 'divulgado',
      ordem: 'relevancia',
      page: '3',
    });
    assert.strictEqual(parsedSalaryAlias.uf, 'SC');
    assert.strictEqual(parsedSalaryAlias.cidade, 'florianopolis');
    assert.strictEqual(parsedSalaryAlias.salario, true);
    assert.strictEqual(
      parsedSalaryAlias.ordem,
      'recentes',
      'Parser SSR deve fazer fallback de relevancia para recentes quando q está vazio'
    );
    assert.strictEqual(parsedSalaryAlias.page, 3);
    assert.strictEqual(countActivePublicFilters(parsedSalaryAlias), 2);

    const mergedUfSwitch = mergePublicJobFiltersResetPage(parsedSalaryAlias, { uf: 'SP' });
    assert.strictEqual(mergedUfSwitch.uf, 'SP');
    assert.strictEqual(mergedUfSwitch.cidade, null, 'Trocar uf deve limpar cidade automaticamente (D-04)');
    assert.strictEqual(mergedUfSwitch.page, 1, 'Mudar filtro deve resetar page para 1 (D-16)');

    const parsedFromSp = parsePublicJobFiltersFromSearchParams(
      new URLSearchParams('uf=SP&modalidade=remoto,hibrido&incluir_remoto=1')
    );
    assert.deepStrictEqual(parsedFromSp.modalidade, ['hibrido', 'remoto']);
    assert.strictEqual(parsedFromSp.remoteToggleState, 'disabled_redundant');
    assert.strictEqual(parsedFromSp.incluirRemoto, false);

    assert.strictEqual(slugifyCity('São Paulo'), 'sao-paulo');
    assert.strictEqual(slugifyCity('Florianópolis'), 'florianopolis');
    assert.strictEqual(hasDisclosedSalary('R$ 8.500'), true);
    assert.strictEqual(hasDisclosedSalary('Não informado'), false);
    assert.strictEqual(hasDisclosedSalary('A combinar'), false);
    assert.strictEqual(hasDisclosedSalary('À combinar'), false);
    assert.strictEqual(hasDisclosedSalary('Confidencial'), false);
    assert.strictEqual(hasDisclosedSalary('Sob consulta'), false);
    assert.strictEqual(hasDisclosedSalary('N/A'), false);
    assert.strictEqual(hasDisclosedSalary(''), false);
    assert.strictEqual(hasDisclosedSalary(null), false);

    console.log('  ✅ [PASS] Seção 1: URL canônica, cascata D-04/D-07/D-15/D-16 e sanitização aprovados');

    // =========================================================================
    // SEMEADURA DE FIXTURES CONTROLADAS NA CÓPIA TEMPORÁRIA ISOLADA
    // =========================================================================
    const ts = Date.now();
    const marker = `p2iso_${ts}`;
    const insertJob = db.prepare(`
      INSERT INTO jobs (
        id, url, title, company, platform, description, published_at, created_at,
        location, city, state, work_model, required_seniority, salary, tech_stack,
        is_tech_software, is_junior_fullstack, overall_score, status, fingerprint
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);

    const seedJob = (opts: {
      id: string;
      title: string;
      company?: string;
      description?: string;
      publishedAt: string;
      city?: string | null;
      state?: string | null;
      location?: string | null;
      workModel?: string | null;
      seniority?: string | null;
      salary?: string | null;
      techStack?: string[];
      fingerprint?: string;
    }) => {
      const company = opts.company ?? `Buscavag ${marker}`;
      const loc =
        opts.location !== undefined
          ? opts.location
          : opts.city && opts.state
            ? `${opts.city}, ${opts.state}`
            : opts.state ?? 'Remoto';
      const fp = opts.fingerprint ?? generateJobFingerprint(opts.title, company, `${opts.id}_${loc ?? ''}`);
      insertJob.run(
        opts.id,
        `https://example.com/vagas/${opts.id}`,
        opts.title,
        company,
        'gupy',
        opts.description ?? `Vaga tech ${marker} ${opts.title}`,
        opts.publishedAt,
        opts.publishedAt,
        loc,
        opts.city === undefined ? null : opts.city,
        opts.state === undefined ? null : opts.state,
        opts.workModel === undefined ? 'Presencial' : opts.workModel,
        opts.seniority === undefined ? 'Pleno' : opts.seniority,
        opts.salary === undefined ? 'Não informado' : opts.salary,
        JSON.stringify(opts.techStack ?? ['TypeScript']),
        1,
        0,
        85,
        'active',
        fp
      );
    };

    // Geo & City accent & Remote matrix fixtures (with marker)
    seedJob({
      id: `${marker}_ac_state_only`,
      title: `Backend Developer ${marker} AC State Only`,
      state: 'AC',
      city: null,
      workModel: 'Presencial',
      seniority: 'Sênior',
      salary: 'R$ 12.000',
      publishedAt: '2099-04-10T10:00:00.000Z',
    });
    seedJob({
      id: `${marker}_ac_rio_branco`,
      title: `Frontend Developer ${marker} Rio Branco`,
      state: 'AC',
      city: 'Rio Branco',
      workModel: 'Híbrido',
      seniority: 'Pleno',
      salary: 'A combinar',
      publishedAt: '2099-04-09T10:00:00.000Z',
    });
    seedJob({
      id: `${marker}_sp_aracatuba_acc1`,
      title: `Fullstack Dev ${marker} Aracatuba 1`,
      state: 'SP',
      city: 'Araçatuba',
      workModel: 'Presencial',
      seniority: 'Júnior',
      salary: 'Confidencial',
      publishedAt: '2099-04-08T10:00:00.000Z',
    });
    seedJob({
      id: `${marker}_sp_aracatuba_acc2`,
      title: `Fullstack Dev ${marker} Aracatuba 2`,
      state: 'SP',
      city: 'Araçatuba',
      workModel: 'Presencial',
      seniority: 'Estágio',
      salary: 'Não informado',
      publishedAt: '2099-04-07T10:00:00.000Z',
    });
    seedJob({
      id: `${marker}_sp_aracatuba_plain`,
      title: `Fullstack Dev ${marker} Aracatuba Plain`,
      state: 'SP',
      city: 'Aracatuba',
      workModel: 'Remoto',
      seniority: 'Especialista / Tech Lead',
      salary: 'R$ 18.000',
      publishedAt: '2099-04-06T10:00:00.000Z',
    });
    seedJob({
      id: `${marker}_rj_remoto`,
      title: `Platform Eng ${marker} RJ Remoto`,
      state: 'RJ',
      city: 'Rio de Janeiro',
      workModel: 'Remoto',
      seniority: 'Sênior',
      salary: 'R$ 15.000',
      publishedAt: '2099-04-05T10:00:00.000Z',
    });
    seedJob({
      id: `${marker}_null_state_remoto`,
      title: `Cloud Eng ${marker} Brasil Remoto`,
      state: null,
      city: null,
      workModel: 'Remoto',
      seniority: 'Não especificado',
      salary: 'Sob consulta',
      publishedAt: '2099-04-04T10:00:00.000Z',
    });
    seedJob({
      id: `${marker}_rj_hibrido`,
      title: `QA Eng ${marker} RJ Hibrido`,
      state: 'RJ',
      city: 'Niterói',
      workModel: 'Híbrido',
      seniority: '',
      salary: '',
      publishedAt: '2099-04-03T10:00:00.000Z',
    });
    seedJob({
      id: `${marker}_mg_null_workmodel`,
      title: `Data Eng ${marker} MG Unknown Modality`,
      state: 'MG',
      city: 'Belo Horizonte',
      workModel: null,
      seniority: null,
      salary: null,
      publishedAt: '2099-04-02T10:00:00.000Z',
    });

    // Duplicate fingerprint fixture: rn=1 (SP / Sênior) vs rn=2 (RJ / Júnior)
    const dupFp = `fp_p2_dup_${ts}`;
    seedJob({
      id: `${marker}_dup_older_rn2`,
      title: `Dev Dedup Facet ${marker}`,
      state: 'RJ',
      city: 'Rio de Janeiro',
      workModel: 'Presencial',
      seniority: 'Júnior',
      publishedAt: '2099-03-01T10:00:00.000Z',
      fingerprint: dupFp,
    });
    seedJob({
      id: `${marker}_dup_newer_rn1`,
      title: `Dev Dedup Facet ${marker}`,
      state: 'SP',
      city: 'Campinas',
      workModel: 'Remoto',
      seniority: 'Sênior',
      publishedAt: '2099-04-01T10:00:00.000Z',
      fingerprint: dupFp,
    });

    // Deterministic relevance fixtures for q=go (distinct from marker)
    const relPrefix = `p2rel_${ts}`;
    const goTieNewerId = `${relPrefix}_go_tie_newer`;
    const goTieOlderId = `${relPrefix}_go_tie_older`;
    const goTitleWordId = `${relPrefix}_go_title_word`;
    const goStackExactId = `${relPrefix}_go_stack_exact`;
    const goCompanyOnlyId = `${relPrefix}_go_company_only`;
    const goDescOnlyId = `${relPrefix}_go_desc_only`;

    seedJob({
      id: goDescOnlyId,
      title: 'Engenheiro Software Backend Java',
      company: 'Acme Corp',
      state: 'AP',
      city: 'Macapá',
      techStack: ['Java'],
      description: 'Experiência prévia com Go será um diferencial',
      seniority: 'Pleno',
      publishedAt: '2099-05-06T10:00:00.000Z',
    });
    seedJob({
      id: goCompanyOnlyId,
      title: 'Engenheiro Software Backend Java',
      company: 'Go Cloud Systems',
      state: 'AP',
      city: 'Macapá',
      techStack: ['Java'],
      description: 'Sistemas distribuídos de alta escala',
      seniority: 'Pleno',
      publishedAt: '2099-05-05T10:00:00.000Z',
    });
    seedJob({
      id: goStackExactId,
      title: 'Engenheiro Software Backend Distribuído',
      company: 'Acme Corp',
      state: 'AP',
      city: 'Macapá',
      techStack: ['Go', 'PostgreSQL'],
      description: 'Microserviços críticos',
      seniority: 'Pleno',
      publishedAt: '2099-05-04T10:00:00.000Z',
    });
    seedJob({
      id: goTitleWordId,
      title: 'Desenvolvedor Go Sênior',
      company: 'Acme Corp',
      state: 'AP',
      city: 'Macapá',
      techStack: ['Go', 'Docker'],
      description: 'APIs REST',
      seniority: 'Sênior',
      publishedAt: '2099-05-03T10:00:00.000Z',
    });
    seedJob({
      id: goTieOlderId,
      title: 'Go',
      company: 'Acme Corp',
      state: 'AP',
      city: 'Macapá',
      techStack: ['Go'],
      description: 'Vaga backend',
      seniority: 'Sênior',
      publishedAt: '2099-05-02T10:00:00.000Z',
    });
    seedJob({
      id: goTieNewerId,
      title: 'Go',
      company: 'Acme Corp',
      state: 'AP',
      city: 'Macapá',
      techStack: ['Go'],
      description: 'Vaga backend',
      seniority: 'Sênior',
      publishedAt: '2099-05-07T10:00:00.000Z',
    });

    const repo = new PublicJobRepository();

    // =========================================================================
    // SEÇÃO 2: National Geo Hierarchy & 100% Remote Matrix (SEARCH-04, D-03..D-08)
    // =========================================================================
    console.log('\n--- 2. Hierarquia Geo Nacional & Matriz 100% Remoto (SEARCH-04, D-03..D-08) ---');

    const nationalAll = repo.searchPublicJobs({ limit: 30 });
    assert.ok(nationalAll.facets.states.length >= 3, 'Catálogo nacional deve listar múltiplos estados ativos');
    for (let i = 1; i < nationalAll.facets.states.length; i++) {
      const prev = nationalAll.facets.states[i - 1];
      const curr = nationalAll.facets.states[i];
      assert.ok(
        prev.count > curr.count || (prev.count === curr.count && prev.uf.localeCompare(curr.uf) <= 0),
        `facets.states deve ordenar por count DESC, uf ASC (sem favoritismo SC): ${prev.uf}(${prev.count}) vs ${curr.uf}(${curr.count})`
      );
    }
    assert.deepStrictEqual(
      nationalAll.facets.cities,
      [],
      'facets.cities deve ser vazio quando nenhum uf está selecionado (D-04)'
    );

    const markerAll = repo.searchPublicJobs({ q: marker, limit: 30 });
    // 9 single + 1 deduplicated rn=1 survivor = 10 active jobs for marker
    assert.strictEqual(
      markerAll.pagination.totalCount,
      10,
      'CTE WHERE rn=1 deve colapsar duplicata antes da contagem facetada'
    );
    assert.strictEqual(
      markerAll.jobs.some((j) => j.id === `${marker}_dup_older_rn2`),
      false,
      'Clone rn=2 nunca pode vazar para resultados públicos'
    );

    // D-05: uf=AC inclui city IS NULL, enquanto uf=AC&cidade=rio-branco exclui city IS NULL
    const acOnly = repo.searchPublicJobs({ q: marker, uf: 'AC', limit: 30 });
    assert.strictEqual(acOnly.pagination.totalCount, 2, 'uf=AC deve incluir vaga estadual com city IS NULL');
    assert.strictEqual(acOnly.facets.cities.length, 1);
    assert.strictEqual(acOnly.facets.cities[0].slug, 'rio-branco');
    assert.strictEqual(acOnly.facets.cities[0].count, 1);

    const acRioBranco = repo.searchPublicJobs({
      q: marker,
      uf: 'AC',
      cidade: 'rio-branco',
      limit: 30,
    });
    assert.strictEqual(
      acRioBranco.pagination.totalCount,
      1,
      'uf=AC&cidade=rio-branco deve excluir estritamente row city IS NULL (D-05)'
    );
    assert.strictEqual(acRioBranco.jobs[0].id, `${marker}_ac_rio_branco`);

    // D-08: slugifyCity NFD + rótulo acentuado mais frequente
    const spMarker = repo.searchPublicJobs({ q: marker, uf: 'SP', limit: 30 });
    const aracatubaFacet = spMarker.facets.cities.find((c) => c.slug === 'aracatuba');
    assert.ok(aracatubaFacet, 'Cidade Araçatuba deve aparecer sob slug ASCII "aracatuba"');
    assert.strictEqual(aracatubaFacet?.count, 3, 'Deve agrupar "Araçatuba" (2) + "Aracatuba" (1)');
    assert.strictEqual(
      aracatubaFacet?.label,
      'Araçatuba',
      'Deve preservar rótulo acentuado mais frequente sem mutar buscavag.db (D-08)'
    );

    // D-06 & D-07: incluir_remoto=1 soma exatamente remoteAdditionCount e exclui híbrido/presencial/null
    const spWithRemote = repo.searchPublicJobs({
      q: marker,
      uf: 'SP',
      incluirRemoto: true,
      limit: 30,
    });
    assert.strictEqual(
      spMarker.facets.remoteAdditionCount,
      2,
      'Fora de SP com marker existem exatamente 2 vagas 100% Remoto (RJ remoto + Brasil null-state remoto)'
    );
    assert.strictEqual(
      spWithRemote.pagination.totalCount,
      spMarker.pagination.totalCount + spMarker.facets.remoteAdditionCount,
      'incluir_remoto=1 deve somar exatamente remoteAdditionCount ao totalCount estrito'
    );
    const spStrictIds = new Set(spMarker.jobs.map((j) => j.id));
    const addedRemoteJobs = spWithRemote.jobs.filter((j) => !spStrictIds.has(j.id));
    assert.strictEqual(addedRemoteJobs.length, 2);
    for (const added of addedRemoteJobs) {
      assert.strictEqual(
        added.workModel,
        'Remoto',
        'Expansão incluir_remoto=1 nunca pode incluir Híbrido, Presencial ou modalidade desconhecida (D-06/D-07.4)'
      );
    }
    assert.strictEqual(
      spWithRemote.jobs.some((j) => j.id === `${marker}_rj_hibrido` || j.id === `${marker}_mg_null_workmodel`),
      false
    );

    console.log('  ✅ [PASS] Seção 2: Hierarquia UF/Cidade, rótulo acentuado e matriz 100% Remoto aprovados');

    // =========================================================================
    // SEÇÃO 3: Seniority 5+1, Work Model & Salary (SEARCH-02, SEARCH-03, SEARCH-05, D-09..D-12)
    // =========================================================================
    console.log('\n--- 3. Senioridade 5+1, Modalidade & Salário Divulgado (SEARCH-02/03/05, D-09..D-12) ---');

    const senPlenoSenior = repo.searchPublicJobs({
      q: marker,
      senioridade: ['pleno', 'senior'],
      limit: 30,
    });
    assert.strictEqual(
      senPlenoSenior.pagination.totalCount,
      4,
      'senioridade=pleno,senior deve retornar exatamente os 4 registros Pleno/Sênior e excluir Não informada (D-10)'
    );
    assert.strictEqual(
      senPlenoSenior.jobs.some(
        (j) =>
          j.id === `${marker}_null_state_remoto` ||
          j.id === `${marker}_rj_hibrido` ||
          j.id === `${marker}_mg_null_workmodel`
      ),
      false
    );

    const senWithUnspecified = repo.searchPublicJobs({
      q: marker,
      senioridade: ['pleno', 'nao-informada'],
      limit: 30,
    });
    assert.strictEqual(
      senWithUnspecified.pagination.totalCount,
      4,
      'Marcar nao-informada explicitamente deve incluir Não especificado, vazio e null (D-09/D-10)'
    );

    const modOr = repo.searchPublicJobs({
      q: marker,
      modalidade: ['hibrido', 'remoto'],
      limit: 30,
    });
    assert.strictEqual(modOr.pagination.totalCount, 6, 'OR interno em modalidade deve combinar Híbrido + Remoto');
    assert.strictEqual(
      modOr.jobs.some((j) => j.id === `${marker}_mg_null_workmodel`),
      false,
      'Modalidade desconhecida não deve casar com filtro ativo de modalidade'
    );

    // D-07.5: workModels counts under uf=SP&incluir_remoto=1 must match exact post-click count
    const spRemoteCountsCheck = repo.searchPublicJobs({
      uf: 'SP',
      incluirRemoto: true,
      limit: 30,
    });
    const spDisplayedRemotoCount =
      spRemoteCountsCheck.facets.workModels.find((w) => w.slug === 'remoto')?.count ?? -1;
    const spClickedRemoto = repo.searchPublicJobs({
      uf: 'SP',
      modalidade: ['remoto'],
      incluirRemoto: true,
      limit: 30,
    });
    assert.strictEqual(spClickedRemoto.appliedFilters.incluirRemoto, false);
    assert.strictEqual(
      spDisplayedRemotoCount,
      spClickedRemoto.pagination.totalCount,
      'Contador exibido em Modalidade sob uf=SP&incluir_remoto=1 deve bater exatamente com o resultado pós-clique (D-07.5)'
    );

    // D-12: salario=1 exclui sentinelas e preserva apenas salários divulgados
    const salaryOnly = repo.searchPublicJobs({ q: marker, salario: true, limit: 30 });
    assert.strictEqual(salaryOnly.pagination.totalCount, 3, 'Apenas 3 vagas do marker têm salário divulgado');
    for (const j of salaryOnly.jobs) {
      assert.ok(hasDisclosedSalary(j.salary), `Vaga ${j.id} deve possuir salário divulgado real`);
    }

    console.log('  ✅ [PASS] Seção 3: Senioridade 5+1, Modalidade OR/AND, consistência D-07.5 e Salário aprovados');

    // =========================================================================
    // SEÇÃO 4: Disjunctive Self-Excluding Counts & Relevance (SEARCH-06, D-13..D-15)
    // =========================================================================
    console.log('\n--- 4. Disjunctive Counts (D-13) & Relevância Determinística (SEARCH-06, D-15) ---');

    const senSelected = repo.searchPublicJobs({
      q: marker,
      senioridade: ['senior'],
      limit: 30,
    });
    const plenoSiblingCount =
      senSelected.facets.seniorities.find((s) => s.slug === 'pleno')?.count ?? 0;
    const juniorSiblingCount =
      senSelected.facets.seniorities.find((s) => s.slug === 'junior')?.count ?? 0;
    const naoInfSiblingCount =
      senSelected.facets.seniorities.find((s) => s.slug === 'nao-informada')?.count ?? 0;

    assert.strictEqual(plenoSiblingCount, 1, 'Selecionar senior não pode zerar opção irmã pleno (D-13)');
    assert.strictEqual(juniorSiblingCount, 1, 'Selecionar senior não pode zerar opção irmã junior (D-13)');
    assert.strictEqual(
      naoInfSiblingCount,
      3,
      'Selecionar senior não pode zerar opção irmã nao-informada (D-13)'
    );

    const goGlobalRelevance = repo.searchPublicJobs({
      q: 'go',
      ordem: 'relevancia',
      limit: 30,
    });
    assert.strictEqual(goGlobalRelevance.appliedFilters.ordem, 'relevancia');
    const globalGoIds = goGlobalRelevance.jobs.map((j) => j.id);
    assert.ok(
      globalGoIds.indexOf(goTieNewerId) !== -1 &&
        globalGoIds.indexOf(goTieOlderId) !== -1 &&
        globalGoIds.indexOf(goTitleWordId) !== -1 &&
        globalGoIds.indexOf(goTieNewerId) < globalGoIds.indexOf(goTieOlderId) &&
        globalGoIds.indexOf(goTieOlderId) < globalGoIds.indexOf(goTitleWordId),
      'Busca global ?q=go&ordem=relevancia deve colocar matches exatos e de palavra no título no topo da página 1'
    );

    const goRelevance = repo.searchPublicJobs({
      q: 'go',
      uf: 'AP',
      ordem: 'relevancia',
      limit: 30,
    });
    assert.strictEqual(goRelevance.appliedFilters.ordem, 'relevancia');
    const goIds = goRelevance.jobs.map((j) => j.id);
    const idxTieNewer = goIds.indexOf(goTieNewerId);
    const idxTieOlder = goIds.indexOf(goTieOlderId);
    const idxTitleWord = goIds.indexOf(goTitleWordId);
    const idxStackExact = goIds.indexOf(goStackExactId);
    const idxCompanyOnly = goIds.indexOf(goCompanyOnlyId);
    const idxDescOnly = goIds.indexOf(goDescOnlyId);

    assert.ok(
      idxTieNewer !== -1 &&
        idxTieOlder !== -1 &&
        idxTitleWord !== -1 &&
        idxStackExact !== -1 &&
        idxCompanyOnly !== -1 &&
        idxDescOnly !== -1,
      'Todas as 6 fixtures de relevância q=go (AP) devem aparecer'
    );
    assert.ok(idxTieNewer < idxTieOlder, 'Empate de score em relevância deve desempatar por recência');
    assert.ok(idxTieOlder < idxTitleWord, 'Match exato de título deve superar match por palavra no título');
    assert.ok(idxTitleWord < idxStackExact, 'Match em título deve superar match exclusivo em tech_stack');
    assert.ok(idxStackExact < idxCompanyOnly, 'Match em tech_stack deve superar match em company');
    assert.ok(idxCompanyOnly < idxDescOnly, 'Match em company deve superar match apenas em description');

    const emptyQRelevance = repo.searchPublicJobs({
      q: '',
      ordem: 'relevancia',
      limit: 10,
    });
    assert.strictEqual(
      emptyQRelevance.appliedFilters.ordem,
      'recentes',
      'Repositório deve fazer fallback seguro para recentes quando q é vazio (D-15)'
    );

    console.log('  ✅ [PASS] Seção 4: Contadores disjuntivos D-13 e ranking de relevância D-15 aprovados');

    // =========================================================================
    // SEÇÃO 5: API Zod V4/V5, generateMetadata D-17 Truth Table & Real DB SHA-256
    // =========================================================================
    console.log('\n--- 5. GET /api/public/jobs Zod V4/V5 & generateMetadata D-17 ---');

    const invalidRequests = [
      'http://localhost:3000/api/public/jobs?uf=XX',
      'http://localhost:3000/api/public/jobs?modalidade=freelance',
      'http://localhost:3000/api/public/jobs?senioridade=master',
      'http://localhost:3000/api/public/jobs?ordem=random',
      'http://localhost:3000/api/public/jobs?limit=99',
      `http://localhost:3000/api/public/jobs?q=${'x'.repeat(121)}`,
    ];

    for (const url of invalidRequests) {
      const res = await getPublicJobs(new NextRequest(url));
      assert.strictEqual(res.status, 400, `Requisição inválida deve retornar HTTP 400: ${url}`);
      const body = await res.json();
      assert.strictEqual(body.success, false);
    }

    const validApiRes = await getPublicJobs(
      new NextRequest(
        'http://localhost:3000/api/public/jobs?uf=sp&modalidade=remoto,hibrido&senioridade=senior&salario=1'
      )
    );
    assert.strictEqual(validApiRes.status, 200);
    const validApiJson = await validApiRes.json();
    assert.strictEqual(validApiJson.success, true);
    assert.ok(Array.isArray(validApiJson.data));
    assert.ok(validApiJson.facets && Array.isArray(validApiJson.facets.states));
    assert.strictEqual(validApiJson.appliedFilters.uf, 'SP');
    assert.deepStrictEqual(validApiJson.appliedFilters.modalidade, ['hibrido', 'remoto']);
    assert.deepStrictEqual(validApiJson.appliedFilters.senioridade, ['senior']);
    assert.strictEqual(validApiJson.appliedFilters.salario, true);

    const forbiddenKeys = [
      'aiReasoning',
      'ai_reasoning',
      'gaps',
      'resumeTips',
      'resume_tips',
      'overallScore',
      'overall_score',
      'directContact',
      'direct_contact',
    ];
    for (const item of validApiJson.data) {
      for (const key of forbiddenKeys) {
        assert.strictEqual(
          Object.prototype.hasOwnProperty.call(item, key),
          false,
          `Payload API não deve expor coluna privada "${key}"`
        );
      }
    }

    // D-17 generateMetadata truth table
    const indexableCases: Array<{ label: string; params: Record<string, string>; expectedCanonicalSuffix: string }> = [
      { label: '/vagas limpo', params: {}, expectedCanonicalSuffix: '/vagas' },
      { label: '/vagas?uf=SP', params: { uf: 'SP' }, expectedCanonicalSuffix: '/vagas?uf=SP' },
      {
        label: '/vagas?modalidade=remoto',
        params: { modalidade: 'remoto' },
        expectedCanonicalSuffix: '/vagas?modalidade=remoto',
      },
      {
        label: '/vagas?senioridade=senior',
        params: { senioridade: 'senior' },
        expectedCanonicalSuffix: '/vagas?senioridade=senior',
      },
    ];

    for (const testCase of indexableCases) {
      const meta = await generateVagasMetadata({ searchParams: Promise.resolve(testCase.params) });
      assert.deepStrictEqual(
        meta.robots,
        { index: true, follow: true },
        `${testCase.label} deve emitir index: true, follow: true`
      );
      assert.ok(
        typeof meta.alternates?.canonical === 'string' &&
          meta.alternates.canonical.endsWith(testCase.expectedCanonicalSuffix),
        `${testCase.label} deve emitir canonical terminando em ${testCase.expectedCanonicalSuffix}`
      );
    }

    const noindexCases: Array<{ label: string; params: Record<string, string> }> = [
      { label: '?q=react', params: { q: 'react' } },
      { label: '?uf=SP&modalidade=remoto', params: { uf: 'SP', modalidade: 'remoto' } },
      { label: '?uf=SP&cidade=sao-paulo', params: { uf: 'SP', cidade: 'sao-paulo' } },
      { label: '?uf=SP&incluir_remoto=1', params: { uf: 'SP', incluir_remoto: '1' } },
      { label: '?senioridade=pleno,senior', params: { senioridade: 'pleno,senior' } },
      { label: '?senioridade=nao-informada', params: { senioridade: 'nao-informada' } },
      { label: '?salario=1', params: { salario: '1' } },
      { label: '?q=react&ordem=relevancia', params: { q: 'react', ordem: 'relevancia' } },
      { label: '?page=2', params: { page: '2' } },
    ];

    for (const testCase of noindexCases) {
      const meta = await generateVagasMetadata({ searchParams: Promise.resolve(testCase.params) });
      assert.deepStrictEqual(
        meta.robots,
        { index: false, follow: true },
        `${testCase.label} deve emitir index: false, follow: true (D-17)`
      );
      assert.strictEqual(
        meta.alternates?.canonical,
        undefined,
        `${testCase.label} noindex não deve emitir canonical conflitante`
      );
    }

    console.log('  ✅ [PASS] Seção 5: Zod 400/200, zero vazamento V4 e tabela SEO D-17 aprovados');

    // =========================================================================
    // SEÇÃO 6: SSR Markup & Component Behavioral Contracts (D-01..D-16)
    // =========================================================================
    console.log('\n--- 6. SSR Component Markup & Behavioral Contracts (D-01..D-16) ---');

    const { PublicFacetSections } = await import('./components/portal/PublicFacetSidebar');
    const { PublicMobileFilterSheet } = await import('./components/portal/PublicMobileFilterSheet');
    const { PublicActiveFiltersBar } = await import('./components/portal/PublicActiveFiltersBar');
    const { PublicSortSelect } = await import('./components/portal/PublicSortSelect');
    const { PublicPagination } = await import('./components/portal/PublicPagination');
    const { PublicEmptyState } = await import('./components/portal/PublicEmptyState');

    const mockRouter: AppRouterInstance = {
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
        React.createElement(AppRouterContext.Provider, { value: mockRouter }, element)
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

    // 6a. uf === null omits City selector and remote toggle, renders 5+1 seniorities & salary toggle
    const htmlNoUf = renderToStaticMarkup(
      React.createElement(PublicFacetSections, {
        filters: normalizePublicJobFilterState({}),
        facets: sampleFacets,
        onChangeFilters: () => {},
      })
    );
    assert.strictEqual(
      htmlNoUf.includes('Selecionar cidade'),
      false,
      'Sem uf selecionado, seletor de Cidade deve ficar oculto (D-04)'
    );
    assert.strictEqual(
      htmlNoUf.includes('Incluir vagas 100% remotas'),
      false,
      'Sem uf selecionado, toggle Incluir vagas 100% remotas deve ficar oculto (D-06)'
    );
    for (const label of [
      'Estágio',
      'Júnior',
      'Pleno',
      'Sênior',
      'Especialista / Tech Lead',
      'Não informada',
      'Sem senioridade explícita no anúncio',
    ]) {
      assert.ok(htmlNoUf.includes(label), `PublicFacetSections deve renderizar "${label}" (D-09/D-10)`);
    }
    assert.strictEqual(
      htmlNoUf.includes('Apenas vagas com salário divulgado'),
      false,
      'Filtro de remuneração/salário deve estar completamente ausente de PublicFacetSections (D-13)'
    );
    assert.ok(
      htmlNoUf.includes('border-dashed'),
      'Opção Não informada deve aparecer visualmente separada por divisor tracejado (D-10)'
    );

    // 6b. uf === 'SP' & modalidade === [] shows City selector and enabled remote toggle with (+19)
    const htmlSpEnabled = renderToStaticMarkup(
      React.createElement(PublicFacetSections, {
        filters: normalizePublicJobFilterState({ uf: 'SP', cidade: 'sao-paulo' }),
        facets: sampleFacets,
        onChangeFilters: () => {},
      })
    );
    assert.ok(htmlSpEnabled.includes('Selecionar cidade'), 'Com uf=SP, seletor de Cidade deve aparecer (D-04)');
    assert.ok(
      htmlSpEnabled.includes('São Paulo (25)'),
      'Com uf=SP&cidade=sao-paulo, trigger de Cidade deve exibir rótulo São Paulo (25)'
    );
    assert.ok(
      htmlSpEnabled.includes('Incluir vagas 100% remotas') && htmlSpEnabled.includes('(+19)'),
      'Com uf=SP sem modalidade, toggle 100% remotas deve exibir contador (+19) (D-06/D-07.2)'
    );
    const remoteSwitchTagSp = htmlSpEnabled.match(/<[^>]*aria-label="Incluir vagas 100% remotas"[^>]*>/i)?.[0] ?? '';
    assert.ok(remoteSwitchTagSp.length > 0, 'Switch de incluir vagas 100% remotas deve existir');
    assert.strictEqual(
      /\bdisabled(?:=|\s|>)/i.test(remoteSwitchTagSp) || remoteSwitchTagSp.includes('aria-disabled="true"'),
      false,
      'Com uf=SP sem modalidade restritiva, switch 100% remotas deve estar habilitado (D-07.2)'
    );

    // 6c. uf === 'SP' & modalidade === ['presencial'] disables toggle with contradictory helper text
    const htmlSpPresencial = renderToStaticMarkup(
      React.createElement(PublicFacetSections, {
        filters: normalizePublicJobFilterState({ uf: 'SP', modalidade: ['presencial'] }),
        facets: sampleFacets,
        onChangeFilters: () => {},
      })
    );
    const remoteSwitchPresencial =
      htmlSpPresencial.match(/<[^>]*aria-label="Incluir vagas 100% remotas"[^>]*>/i)?.[0] ?? '';
    assert.ok(
      remoteSwitchPresencial.includes('data-disabled') ||
        remoteSwitchPresencial.includes('aria-disabled="true"') ||
        /\bdisabled(?:=|\s|>)/i.test(remoteSwitchPresencial),
      'Com uf=SP e modalidade=presencial, switch 100% remotas deve estar desabilitado (D-07.1)'
    );
    assert.ok(
      htmlSpPresencial.includes('Indisponível com modalidade presencial ou híbrida selecionada.'),
      'Com uf=SP e modalidade=presencial, deve exibir explicação contraditória (D-07.1)'
    );

    // 6d. uf === 'SP' & modalidade === ['remoto'] disables toggle with redundant helper text
    const htmlSpRemoto = renderToStaticMarkup(
      React.createElement(PublicFacetSections, {
        filters: normalizePublicJobFilterState({ uf: 'SP', modalidade: ['remoto'] }),
        facets: sampleFacets,
        onChangeFilters: () => {},
      })
    );
    const remoteSwitchRemoto =
      htmlSpRemoto.match(/<[^>]*aria-label="Incluir vagas 100% remotas"[^>]*>/i)?.[0] ?? '';
    assert.ok(
      remoteSwitchRemoto.includes('data-disabled') ||
        remoteSwitchRemoto.includes('aria-disabled="true"') ||
        /\bdisabled(?:=|\s|>)/i.test(remoteSwitchRemoto),
      'Com uf=SP e modalidade=remoto, switch 100% remotas deve estar desabilitado (D-07.3)'
    );
    assert.ok(
      htmlSpRemoto.includes('Já contemplado pelo filtro de modalidade Remoto.'),
      'Com uf=SP e modalidade=remoto, deve exibir explicação de redundância (D-07.3)'
    );

    // 6e. PublicMobileFilterSheet renders trigger with activeCount badge & neutral quick chips without salary (D-02, D-13)
    const htmlMobileSheet = renderWithRouter(
      React.createElement(PublicMobileFilterSheet, {
        filters: normalizePublicJobFilterState({
          uf: 'SP',
          modalidade: ['remoto'],
          salario: true,
        }),
        facets: sampleFacets,
      })
    );
    assert.ok(htmlMobileSheet.includes('Filtros'), 'Mobile sheet deve renderizar botão Filtros (D-02)');
    assert.ok(
      htmlMobileSheet.includes('>2<'),
      'Mobile sheet deve exibir badge numérica com contagem de 2 filtros ativos (uf + modalidade; salario ignorado D-13)'
    );
    for (const quickChip of ['Remoto', 'Sênior', 'Pleno', 'Júnior']) {
      assert.ok(
        htmlMobileSheet.includes(`>${quickChip}<`),
        `Mobile sheet deve renderizar quick chip neutro "${quickChip}" (D-02)`
      );
    }
    assert.strictEqual(
      htmlMobileSheet.includes('>Com salário<'),
      false,
      'Mobile sheet não deve conter quick chip de salário (D-13)'
    );
    assert.strictEqual(
      htmlMobileSheet.includes('Santa Catarina') ||
        htmlMobileSheet.includes('Florianópolis') ||
        htmlMobileSheet.includes('Vagas SC'),
      false,
      'Mobile quick chips não podem conter viés regional SC (D-03)'
    );

    // 6f. PublicActiveFiltersBar renders removable chips with aria-label and Limpar filtros
    const htmlActiveBar = renderWithRouter(
      React.createElement(PublicActiveFiltersBar, {
        filters: normalizePublicJobFilterState({
          uf: 'SP',
          cidade: 'sao-paulo',
          modalidade: ['remoto'],
          senioridade: ['senior'],
          salario: true,
        }),
        facets: sampleFacets,
      })
    );
    for (const expectedAria of [
      'Remover filtro Estado: SP',
      'Remover filtro Cidade: São Paulo',
      'Remover filtro Remoto',
      'Remover filtro Sênior',
    ]) {
      assert.ok(
        htmlActiveBar.includes(`aria-label="${expectedAria}"`),
        `PublicActiveFiltersBar deve renderizar botão "${expectedAria}" (D-16)`
      );
    }
    assert.strictEqual(
      htmlActiveBar.includes('aria-label="Remover filtro Com salário"'),
      false,
      'PublicActiveFiltersBar não deve renderizar chip de salário (D-13)'
    );
    assert.ok(htmlActiveBar.includes('Limpar filtros'), 'PublicActiveFiltersBar deve renderizar Limpar filtros');

    // 6g. PublicSortSelect renders Mais recentes by default and Relevância when q is present
    const htmlSortDefault = renderWithRouter(
      React.createElement(PublicSortSelect, {
        filters: normalizePublicJobFilterState({ q: '', ordem: 'relevancia' }),
      })
    );
    assert.ok(
      htmlSortDefault.includes('Mais recentes'),
      'PublicSortSelect sem q deve renderizar Mais recentes como ativo (D-15)'
    );
    assert.strictEqual(
      htmlSortDefault.includes('>Relevância<'),
      false,
      'PublicSortSelect sem q nunca deve renderizar Relevância como ativo (D-15)'
    );
    const htmlSortRelevance = renderWithRouter(
      React.createElement(PublicSortSelect, {
        filters: normalizePublicJobFilterState({ q: 'react', ordem: 'relevancia' }),
      })
    );
    assert.ok(
      htmlSortRelevance.includes('Relevância'),
      'PublicSortSelect com q ativo e ordem=relevancia deve renderizar Relevância (D-15)'
    );

    // 6h. PublicPagination & PublicEmptyState preserve full filter state (D-16)
    const facetedPageFilters = normalizePublicJobFilterState({
      uf: 'SP',
      modalidade: ['remoto'],
      page: 1,
    });
    const htmlPagination = renderToStaticMarkup(
      React.createElement(PublicPagination, {
        page: 1,
        totalPages: 3,
        totalCount: 60,
        filters: facetedPageFilters,
      })
    );
    assert.ok(
      htmlPagination.includes('href="/vagas?uf=SP&amp;modalidade=remoto&amp;page=2"'),
      `PublicPagination deve preservar uf=SP&modalidade=remoto no link page=2: ${htmlPagination}`
    );

    const htmlEmptyFaceted = renderToStaticMarkup(
      React.createElement(PublicEmptyState, {
        filters: normalizePublicJobFilterState({
          q: 'rust',
          uf: 'SP',
          modalidade: ['remoto'],
          page: 3,
        }),
        page: 3,
        totalPages: 1,
      })
    );
    assert.ok(
      htmlEmptyFaceted.includes('href="/vagas?q=rust&amp;uf=SP&amp;modalidade=remoto"') &&
        htmlEmptyFaceted.includes('Voltar para a página 1'),
      'PublicEmptyState deve preservar filtros ativos ao voltar para a página 1 (D-16)'
    );
    assert.ok(
      htmlEmptyFaceted.includes('href="/vagas?q=rust"') &&
        htmlEmptyFaceted.includes('Limpar filtros'),
      'PublicEmptyState deve renderizar CTA Limpar filtros preservando q (D-16)'
    );

    console.log('  ✅ [PASS] Seção 6: Contratos SSR de todos os componentes Phase 2 aprovados');

    // =========================================================================
    // SEÇÃO 7: Tailwind v3.4.19 & Design System Static Hygiene Audit
    // =========================================================================
    console.log('\n--- 7. Auditoria Estática Tailwind v3.4.19, @base-ui/react & Design System ---');

    const auditedUiAndPortalFiles = [
      'src/components/ui/checkbox.tsx',
      'src/components/ui/switch.tsx',
      'src/components/ui/select.tsx',
      'src/components/ui/scroll-area.tsx',
      'src/components/ui/label.tsx',
      'src/components/portal/PublicFacetSidebar.tsx',
      'src/components/portal/PublicMobileFilterSheet.tsx',
      'src/components/portal/PublicActiveFiltersBar.tsx',
      'src/components/portal/PublicSortSelect.tsx',
      'src/components/portal/PublicSearchBar.tsx',
      'src/components/portal/PublicPagination.tsx',
      'src/components/portal/PublicEmptyState.tsx',
      'src/components/portal/PublicHeader.tsx',
      'src/components/portal/PublicFooter.tsx',
    ];

    const v4DataShorthandRegex = /\bdata-(?!slot=|size=|align-|orientation=|\[)[a-z-]+:/;
    const v4VarShorthandRegex = /\b(?:w|h|min-w|max-w|min-h|max-h|origin)-\(--/;
    const v4UtilityRegex = /\b(?:outline-hidden|shadow-2xs)\b/;
    const radixAsChildRegex = /\basChild\b/;
    const hardcodedColorRegex =
      /\b(?:bg-white|text-black|bg-black|text-white|bg-slate-|bg-gray-|bg-zinc-|text-slate-|text-gray-|text-zinc-|border-slate-|border-gray-)\b/;

    for (const relPath of auditedUiAndPortalFiles) {
      const absPath = path.resolve(process.cwd(), relPath);
      const source = fs.readFileSync(absPath, 'utf8');
      assert.strictEqual(
        v4DataShorthandRegex.test(source),
        false,
        `${relPath} não pode usar data-* sem colchetes (sintaxe Tailwind v4 incompatível com v3.4.19)`
      );
      assert.strictEqual(
        v4VarShorthandRegex.test(source),
        false,
        `${relPath} não pode usar shorthand de CSS var sem colchetes (ex: max-h-(--...))`
      );
      assert.strictEqual(
        v4UtilityRegex.test(source),
        false,
        `${relPath} não pode usar utilitários exclusivos Tailwind v4 (outline-hidden / shadow-2xs)`
      );
      assert.strictEqual(
        radixAsChildRegex.test(source),
        false,
        `${relPath} não pode usar prop asChild (usar render={} ou buttonVariants com @base-ui/react)`
      );
      assert.strictEqual(
        hardcodedColorRegex.test(source),
        false,
        `${relPath} não pode usar cores absolutas/hardcoded; usar tokens semânticos HSL`
      );
    }

    for (const alignedFile of [
      'src/components/portal/PublicHeader.tsx',
      'src/components/portal/PublicFooter.tsx',
      'src/app/(portal)/vagas/loading.tsx',
      'src/app/(portal)/vagas/page.tsx',
    ]) {
      const content = fs.readFileSync(path.resolve(process.cwd(), alignedFile), 'utf8');
      assert.ok(content.includes('max-w-6xl'), `${alignedFile} deve alinhar container para max-w-6xl (D-01)`);
    }

    const portalLayoutContent = fs.readFileSync(
      path.resolve(process.cwd(), 'src/app/(portal)/layout.tsx'),
      'utf8'
    );
    assert.ok(
      portalLayoutContent.includes('overflow-x-clip'),
      'src/app/(portal)/layout.tsx deve preservar overflow-x-clip para manter sticky header e sidebar (D-01/D-02)'
    );
    assert.strictEqual(
      portalLayoutContent.includes('overflow-x-hidden'),
      false,
      'src/app/(portal)/layout.tsx não pode trocar overflow-x-clip por overflow-x-hidden'
    );
    assert.ok(
      portalLayoutContent.includes('metadataBase'),
      'src/app/(portal)/layout.tsx deve exportar metadataBase'
    );

    const vagasPageContent = fs.readFileSync(
      path.resolve(process.cwd(), 'src/app/(portal)/vagas/page.tsx'),
      'utf8'
    );
    assert.ok(
      vagasPageContent.includes("export const dynamic = 'force-dynamic'"),
      'vagas/page.tsx deve manter force-dynamic (T-02-08)'
    );
    assert.ok(
      vagasPageContent.includes('<Suspense') && vagasPageContent.includes('<PublicSearchBar'),
      'vagas/page.tsx deve manter PublicSearchBar envolto em <Suspense>'
    );

    const sortSelectContent = fs.readFileSync(
      path.resolve(process.cwd(), 'src/components/portal/PublicSortSelect.tsx'),
      'utf8'
    );
    assert.ok(
      sortSelectContent.includes('disabled={!hasQuery}'),
      'PublicSortSelect deve desabilitar a opção Relevância quando q estiver vazio (D-15)'
    );

    console.log('  ✅ [PASS] Seção 7: Auditoria estática Tailwind v3, @base-ui/react e Design System aprovada');
  } finally {
    try {
      dbModule?.db.close();
    } catch {
      // ignora erro se conexão já estiver fechada
    }
    fs.rmSync(tempDir, { recursive: true, force: true });
  }

  if (realDbExists && preRealHash !== null) {
    const postRealHash = sha256File(realDbPath);
    const realRoAfter = new Database(realDbPath, { readonly: true, fileMustExist: true });
    let postRealCount = -1;
    try {
      const row = realRoAfter.prepare('SELECT COUNT(*) AS cnt FROM jobs').get() as { cnt: number };
      postRealCount = Number(row.cnt);
    } finally {
      realRoAfter.close();
    }

    assert.strictEqual(
      postRealHash,
      preRealHash,
      `FATAL: Hash SHA-256 do buscavag.db real foi alterado! pré=${preRealHash} pós=${postRealHash}`
    );
    assert.strictEqual(
      postRealCount,
      preRealCount,
      `FATAL: Contagem de jobs do buscavag.db real mudou! pré=${preRealCount} pós=${postRealCount}`
    );
    console.log(
      `\n  ✅ [PASS] buscavag.db real 100% intocado (SHA-256: ${postRealHash}, jobs: ${postRealCount})`
    );
  }

  console.log('\n======================================================');
  console.log('🎉 TODOS OS TESTES DA PHASE 2 (BUSCA FACETADA) PASSARAM!');
  console.log('======================================================\n');
}

runPhase2FacetedSearchTests().catch((err) => {
  console.error('\n❌ Erro fatal na suíte Phase 2 Busca Facetada:', err);
  process.exit(1);
});
