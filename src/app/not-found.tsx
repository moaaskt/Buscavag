import Link from 'next/link';
import { ArrowLeft, FileQuestion } from 'lucide-react';
import { PublicHeader } from '@/components/portal/PublicHeader';
import { PublicFooter } from '@/components/portal/PublicFooter';
import { buttonVariants } from '@/components/ui/button';
import { cn } from '@/lib/utils';

export default function NotFound() {
  return (
    <div className="min-h-screen flex flex-col bg-background text-foreground antialiased overflow-x-hidden">
      <PublicHeader />

      <main className="flex-1 w-full flex items-center justify-center px-4 sm:px-6 py-12 sm:py-16">
        <div className="w-full max-w-lg rounded-xl border border-border/80 bg-card p-6 sm:p-8 text-center shadow-xs space-y-5">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-lg border border-border/80 bg-muted/40 text-muted-foreground">
            <FileQuestion className="h-6 w-6" aria-hidden="true" />
          </div>

          <div className="space-y-2">
            <p className="font-mono text-xs uppercase tracking-wider text-muted-foreground">
              Erro 404 • Página não encontrada
            </p>
            <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-foreground">
              Não encontramos este endereço
            </h1>
            <p className="text-sm text-muted-foreground leading-relaxed">
              O endereço informado pode ter sido digitado incorretamente, movido ou ainda não está disponível. Explore as oportunidades ativas de tecnologia no catálogo aberto do Buscavag.
            </p>
          </div>

          <div className="flex flex-wrap items-center justify-center gap-2.5 pt-1">
            <Link
              href="/vagas"
              className={cn(buttonVariants({ variant: 'default', size: 'sm' }), 'gap-1.5')}
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              <span>Voltar para o catálogo de vagas</span>
            </Link>
            <Link
              href="/sobre"
              className={buttonVariants({ variant: 'outline', size: 'sm' })}
            >
              Conhecer o Buscavag
            </Link>
          </div>
        </div>
      </main>

      <PublicFooter />
    </div>
  );
}
