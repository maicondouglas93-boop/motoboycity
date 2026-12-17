'use client';

import { Suspense } from 'react';
import Link from 'next/link';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import type {
  CanalPedidoDashboard,
  ExportacaoDashboardTipo,
  ModalidadeDashboard,
} from '@motoboycity/types';
import { PackagePlus, Settings, ShoppingCart } from 'lucide-react';
import { CardapioEMarketing } from '@/components/loja/dashboard/cardapio-e-marketing';
import { CozinhaEClientes } from '@/components/loja/dashboard/cozinha-e-clientes';
import { FaixaKpis } from '@/components/loja/dashboard/faixa-kpis';
import {
  FiltrosDoDashboard,
  presetPeriod,
} from '@/components/loja/dashboard/filtros-do-dashboard';
import { FinanceiroEBairros } from '@/components/loja/dashboard/financeiro-e-bairros';
import { GraficoVendasEDemanda } from '@/components/loja/dashboard/grafico-vendas';
import { PulsoAgora } from '@/components/loja/dashboard/pulso-agora';
import {
  useDashboardDaLoja,
  useExportarDashboardLoja,
} from '@/components/loja/dashboard/use-dashboard-da-loja';
import { mensagemDoErro } from '@/components/loja/catalogo';
import { Button, buttonVariants } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { formatReportDate, isReportDate } from '@/lib/report-period';

function parseChannel(value: string | null): CanalPedidoDashboard {
  return value === 'ONLINE' || value === 'MANUAL' ? value : 'ALL';
}

function parseModality(value: string | null): ModalidadeDashboard {
  return value === 'ENTREGA' || value === 'RETIRADA' ? value : 'ALL';
}

function DashboardSkeleton() {
  return (
    <div className="space-y-5" aria-busy="true" aria-label="Carregando dashboard da loja">
      <Skeleton className="h-14 w-full rounded-lg" />
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
        {Array.from({ length: 6 }).map((_, i) => (
          <Skeleton key={i} className="h-32 w-full rounded-lg" />
        ))}
      </div>
      <div className="grid gap-4 xl:grid-cols-[1.45fr_1fr]">
        <Skeleton className="h-72 w-full rounded-lg" />
        <Skeleton className="h-72 w-full rounded-lg" />
      </div>
      <Skeleton className="h-64 w-full rounded-lg" />
    </div>
  );
}

function LojaDashboardContent() {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();

  const fallback = presetPeriod('7d');
  const fromParam = searchParams.get('from');
  const toParam = searchParams.get('to');
  const validRange = isReportDate(fromParam) && isReportDate(toParam) && fromParam <= toParam;

  const from = validRange ? fromParam : fallback.from;
  const to = validRange ? toParam : fallback.to;
  const channel = parseChannel(searchParams.get('channel'));
  const modality = parseModality(searchParams.get('modality'));

  const consulta = useDashboardDaLoja({ from, to, channel, modality });
  const exportar = useExportarDashboardLoja();
  const dados = consulta.data;

  function updateFilters(next: {
    from: string;
    to: string;
    channel: CanalPedidoDashboard;
    modality: ModalidadeDashboard;
  }) {
    const params = new URLSearchParams();
    params.set('from', next.from);
    params.set('to', next.to);
    if (next.channel !== 'ALL') params.set('channel', next.channel);
    if (next.modality !== 'ALL') params.set('modality', next.modality);
    router.replace(`${pathname}?${params.toString()}`, { scroll: false });
  }

  function handleExport(kind: ExportacaoDashboardTipo) {
    exportar.mutate({ from, to, channel, modality, kind });
  }

  return (
    <div className="space-y-5 pb-8">
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1>Dashboard da loja</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Vendas, cardápio, marketing e operação da loja online em tempo real.
          </p>
        </div>
        <Link href="/loja/vendas" className={buttonVariants({ variant: 'default', size: 'sm' })}>
          <ShoppingCart className="size-4" aria-hidden="true" />
          Abrir fila de vendas
        </Link>
      </header>

      <FiltrosDoDashboard
        from={from}
        to={to}
        channel={channel}
        modality={modality}
        isFetching={consulta.isFetching}
        exporting={exportar.isPending}
        onChange={updateFilters}
        onRefresh={() => void consulta.refetch()}
        onExport={handleExport}
      />

      {exportar.isError && (
        <p role="alert" className="text-xs text-destructive-text">
          {mensagemDoErro(exportar.error, 'Não foi possível exportar o arquivo CSV.')}
        </p>
      )}

      {consulta.isError && (
        <Card>
          <CardContent className="space-y-3 py-6">
            <p className="text-sm text-destructive-text">
              {mensagemDoErro(consulta.error, 'Não foi possível carregar o dashboard da loja.')}
            </p>
            <Button type="button" variant="outline" onClick={() => void consulta.refetch()}>
              Tentar novamente
            </Button>
          </CardContent>
        </Card>
      )}

      {consulta.isLoading && !dados && <DashboardSkeleton />}

      {dados && (
        <>
          {(!dados.store.configured || dados.liveNow.activeProductsCount === 0) && (
            <Card className="border-portal/30 bg-accent/40">
              <CardContent className="flex flex-wrap items-center justify-between gap-3 py-4">
                <div className="space-y-0.5">
                  <p className="text-sm font-semibold">
                    {!dados.store.configured
                      ? 'Finalize a configuração da sua loja online'
                      : 'Seu cardápio ainda não tem produtos publicados'}
                  </p>
                  <p className="text-xs text-muted-foreground">
                    Cadastre seus produtos e configure o link para começar a acompanhar vendas,
                    horários de pico e clientes por aqui.
                  </p>
                </div>
                <div className="flex flex-wrap gap-2">
                  <Link
                    href="/loja/produtos/novo"
                    className={buttonVariants({ variant: 'outline', size: 'sm' })}
                  >
                    <PackagePlus className="size-4" aria-hidden="true" />
                    Cadastrar produto
                  </Link>
                  {!dados.store.configured && (
                    <Link
                      href="/loja/configuracoes"
                      className={buttonVariants({ variant: 'outline', size: 'sm' })}
                    >
                      <Settings className="size-4" aria-hidden="true" />
                      Configurar loja
                    </Link>
                  )}
                </div>
              </CardContent>
            </Card>
          )}

          <p className="text-xs text-muted-foreground tabular-nums">
            Período: <strong>{formatReportDate(dados.period.from)}</strong> a{' '}
            <strong>{formatReportDate(dados.period.to)}</strong> ({dados.period.days}{' '}
            {dados.period.days === 1 ? 'dia' : 'dias'}) · Comparado com{' '}
            {formatReportDate(dados.period.previousFrom)} a{' '}
            {formatReportDate(dados.period.previousTo)}
            {dados.period.live ? ' (mesma altura do dia em Brasília)' : ''}.
          </p>

          <PulsoAgora liveNow={dados.liveNow} />

          <FaixaKpis kpis={dados.kpis} />

          <GraficoVendasEDemanda series={dados.series} demand={dados.demand} />

          <CardapioEMarketing catalog={dados.catalog} marketing={dados.marketing} />

          <FinanceiroEBairros
            payments={dados.payments}
            fulfillment={dados.fulfillment}
            neighborhoods={dados.neighborhoods}
          />

          <CozinhaEClientes kitchen={dados.kitchen} topCustomers={dados.topCustomers} />
        </>
      )}
    </div>
  );
}

export default function LojaDashboardPage() {
  return (
    <Suspense fallback={<DashboardSkeleton />}>
      <LojaDashboardContent />
    </Suspense>
  );
}
