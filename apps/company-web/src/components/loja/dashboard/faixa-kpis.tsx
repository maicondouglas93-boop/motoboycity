'use client';

import type { KpiComparadoDashboard, KpisDashboardLoja } from '@motoboycity/types';
import { ArrowDownRight, ArrowUpRight } from 'lucide-react';
import { Card, CardContent } from '@/components/ui/card';
import { formatarDinheiro, formatarNumero } from '@/lib/dinheiro';

function formatarPct(valor: number): string {
  return `${valor.toLocaleString('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 1 })}%`;
}

function Variacao({
  metric,
  invertGood = false,
}: {
  metric: KpiComparadoDashboard;
  /** Quando true (ex.: taxa de cancelamento), cair é positivo e subir é negativo. */
  invertGood?: boolean;
}) {
  if (metric.deltaPercent === null) {
    return (
      <span className="text-xs text-muted-foreground">
        {metric.previous === 0 ? 'Sem base no período anterior' : 'Sem variação'}
      </span>
    );
  }
  if (Math.abs(metric.deltaPercent) < 0.1) {
    return <span className="text-xs text-muted-foreground">Estável contra o período anterior</span>;
  }

  const up = metric.deltaPercent > 0;
  const good = invertGood ? !up : up;
  const Icon = up ? ArrowUpRight : ArrowDownRight;

  return (
    <span
      className={`inline-flex items-center gap-0.5 text-xs font-medium tabular-nums ${
        good ? 'text-success' : 'text-destructive-text'
      }`}
    >
      <Icon className="size-3.5 shrink-0" aria-hidden="true" />
      {up ? '+' : ''}
      {formatarPct(metric.deltaPercent)} vs. anterior
    </span>
  );
}

export function FaixaKpis({ kpis }: { kpis: KpisDashboardLoja }) {
  return (
    <section aria-label="Indicadores principais da loja" className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
      <Card>
        <CardContent className="flex h-full flex-col gap-2 py-4">
          <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
            Faturamento líquido
          </p>
          <p className="font-heading text-2xl font-bold tracking-tight tabular-nums">
            {formatarDinheiro(kpis.revenue.current)}
          </p>
          <p className="text-xs text-muted-foreground tabular-nums">
            Itens {formatarDinheiro(kpis.itemsSubtotal)} · Taxas {formatarDinheiro(kpis.deliveryFees)}
          </p>
          <div className="mt-auto pt-1">
            <Variacao metric={kpis.revenue} />
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardContent className="flex h-full flex-col gap-2 py-4">
          <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
            Pedidos válidos
          </p>
          <p className="font-heading text-2xl font-bold tracking-tight tabular-nums">
            {formatarNumero(kpis.validOrders.current)}
          </p>
          <p className="text-xs text-muted-foreground tabular-nums">
            {formatarNumero(kpis.onlineOrdersCount)} online · {formatarNumero(kpis.manualOrdersCount)}{' '}
            avulso · {kpis.averageOrdersPerDay.toLocaleString('pt-BR')}/dia
          </p>
          <div className="mt-auto pt-1">
            <Variacao metric={kpis.validOrders} />
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardContent className="flex h-full flex-col gap-2 py-4">
          <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
            Ticket médio
          </p>
          <p className="font-heading text-2xl font-bold tracking-tight tabular-nums">
            {formatarDinheiro(kpis.averageTicket.current)}
          </p>
          <p className="text-xs text-muted-foreground tabular-nums">
            Média de {kpis.averageItemsPerOrder.toLocaleString('pt-BR')} item(ns) por pedido
          </p>
          <div className="mt-auto pt-1">
            <Variacao metric={kpis.averageTicket} />
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardContent className="flex h-full flex-col gap-2 py-4">
          <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
            Cancelamentos
          </p>
          <p className="font-heading text-2xl font-bold tracking-tight tabular-nums">
            {formatarPct(kpis.cancellationRate.current)}
          </p>
          <p className="text-xs text-muted-foreground tabular-nums">
            {formatarNumero(kpis.cancelledOrdersCount)} pedido(s) ·{' '}
            {formatarDinheiro(kpis.cancelledValue)} (loja {kpis.cancelledByStore} · cliente{' '}
            {kpis.cancelledByCustomer} · prazo {kpis.cancelledBySystem})
          </p>
          <div className="mt-auto pt-1">
            <Variacao metric={kpis.cancellationRate} invertGood />
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardContent className="flex h-full flex-col gap-2 py-4">
          <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
            Descontos concedidos
          </p>
          <p className="font-heading text-2xl font-bold tracking-tight tabular-nums">
            {formatarDinheiro(kpis.totalDiscounts)}
          </p>
          <p className="text-xs text-muted-foreground tabular-nums">
            Cupons {formatarDinheiro(kpis.couponDiscounts)} · Promoções{' '}
            {formatarDinheiro(kpis.promoDiscounts)}
          </p>
          <div className="mt-auto pt-1">
            <span className="text-xs text-muted-foreground tabular-nums">
              {formatarPct(kpis.discountRatePercent)} sobre o valor bruto dos itens
            </span>
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardContent className="flex h-full flex-col gap-2 py-4">
          <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
            Clientes e recompra
          </p>
          <p className="font-heading text-2xl font-bold tracking-tight tabular-nums">
            {formatarNumero(kpis.uniqueCustomers.current)}
          </p>
          <p className="text-xs text-muted-foreground tabular-nums">
            {formatarNumero(kpis.newCustomersCount)} novos ·{' '}
            {formatarNumero(kpis.returningCustomersCount)} recorrentes (
            {formatarPct(kpis.repeatRatePercent)})
          </p>
          <div className="mt-auto pt-1">
            <Variacao metric={kpis.uniqueCustomers} />
          </div>
        </CardContent>
      </Card>
    </section>
  );
}
