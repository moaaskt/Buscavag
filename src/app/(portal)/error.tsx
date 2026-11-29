'use client';

import { useEffect } from 'react';
import Link from 'next/link';
import { AlertTriangle, RotateCcw } from 'lucide-react';
import { Button, buttonVariants } from '@/components/ui/button';
import { cn } from '@/lib/utils';

export default function PortalError({
  error,
  reset,
  retry,
}: {
  error: Error & { digest?: string };
  reset: () => void;
  retry?: () => void;
}) {
  useEffect(() => {
    console.error('[PortalError]', error);
  }, [error]);

  return (
    <div className="mx-auto w-full max-w-lg px-4 sm:px-6 py-12 sm:py-16">
      <div className="rounded-xl border border-border/80 bg-card p-6 sm:p-8 text-center shadow-xs space-y-5">
        <AlertTriangle className="mx-auto h-10 w-10 text-muted-foreground" aria-hidden="true" />

        <div className="space-y-2">
          <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-foreground">
            Não foi possível carregar esta página
          </h1>
          <p className="text-sm text-muted-foreground leading-relaxed">
            Ocorreu uma instabilidade temporária ao carregar o portal público. Tente recarregar este conteúdo ou retorne diretamente para o catálogo aberto de vagas.
          </p>
          {error?.digest && (
            <p className="font-mono text-[11px] text-muted-foreground">
              Código: {error.digest}
            </p>
          )}
        </div>

        <div className="flex flex-wrap items-center justify-center gap-2.5 pt-1">
          <Button
            type="button"
            variant="default"
            size="sm"
            className="gap-1.5"
            onClick={() => (typeof retry === 'function' ? retry() : reset())}
          >
            <RotateCcw className="h-3.5 w-3.5" />
            <span>Tentar novamente</span>
          </Button>
          <Link
            href="/vagas"
            className={cn(buttonVariants({ variant: 'outline', size: 'sm' }))}
          >
            Voltar para o catálogo de vagas
          </Link>
        </div>
      </div>
    </div>
  );
}
