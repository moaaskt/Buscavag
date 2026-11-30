import { NextRequest, NextResponse } from 'next/server';
import { PublicJobRepository } from '@/db/publicJobRepository';
import { PublicJobsApiQuerySchema } from '@/utils/publicJobFilters';

export const dynamic = 'force-dynamic';

export async function GET(request: NextRequest) {
  try {
    const { searchParams } = new URL(request.url);
    const modalidadeAll = searchParams.getAll('modalidade');
    const senioridadeAll = searchParams.getAll('senioridade');

    const parsed = PublicJobsApiQuerySchema.safeParse({
      q: searchParams.get('q') ?? undefined,
      page: searchParams.get('page') ?? undefined,
      limit: searchParams.get('limit') ?? undefined,
      uf: searchParams.get('uf') ?? undefined,
      cidade: searchParams.get('cidade') ?? undefined,
      incluir_remoto: searchParams.get('incluir_remoto') ?? undefined,
      modalidade: modalidadeAll.length > 0 ? modalidadeAll.join(',') : undefined,
      senioridade: senioridadeAll.length > 0 ? senioridadeAll.join(',') : undefined,
      salario: searchParams.get('salario') ?? undefined,
      ordem: searchParams.get('ordem') ?? undefined,
      periodo: searchParams.get('periodo') ?? undefined,
    });

    if (!parsed.success) {
      return NextResponse.json(
        {
          success: false,
          error: parsed.error.issues[0]?.message || 'Parâmetros de busca inválidos',
        },
        { status: 400 }
      );
    }

    const repo = new PublicJobRepository();
    const result = repo.searchPublicJobs(parsed.data);

    return NextResponse.json({
      success: true,
      data: result.jobs,
      pagination: result.pagination,
      facets: result.facets,
      appliedFilters: result.appliedFilters,
    });
  } catch (error) {
    console.error('[API /api/public/jobs GET error]:', error);
    return NextResponse.json(
      {
        success: false,
        error: 'Erro ao consultar catálogo público de vagas',
      },
      { status: 500 }
    );
  }
}
