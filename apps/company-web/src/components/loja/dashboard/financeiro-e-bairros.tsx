'use client';

import type { DashboardDaLoja } from '@motoboycity/types';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { formatarDinheiro, formatarNumero } from '@/lib/dinheiro';

export function FinanceiroEBairros({
  payments,
  fulfillment,
  neighborhoods,
}: {
  payments: DashboardDaLoja['payments'];
  fulfillment: DashboardDaLoja['fulfillment'];
  neighborhoods: DashboardDaLoja['neighborhoods'];
}) {
  const totalFulfillmentOrders =
    fulfillment.scheduledOrdersCount + fulfillment.immediateOrdersCount;

  return (
    <section className="grid gap-4 lg:grid-cols-3">
      <Card>
        <CardHeader>
          <CardTitle className="text-base">Formas de pagamento</CardTitle>
          <p className="text-xs text-muted-foreground">Distribuição do faturamento por meio.</p>
        </CardHeader>
        <CardContent className="space-y-3">
          {payments.items.length === 0 ? (
            <p className="rounded-md border border-dashed py-6 text-center text-xs text-muted-foreground">
              Sem pagamentos no período.
            </p>
          ) : (
            <div className="space-y-2.5">
              {payments.items.map((item) => (
                <div key={item.method} className="space-y-1 text-xs tabular-nums">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-medium text-foreground">{item.label}</span>
                    <span className="font-semibold">
                      {formatarDinheiro(item.revenue)} ({item.sharePercent.toLocaleString('pt-BR')}%)
                    </span>
                  </div>
                  <div className="h-1.5 overflow-hidden rounded-full bg-muted">
                    <div
                      className="h-full bg-portal"
                      style={{ width: `${Math.max(2, item.sharePercent)}%` }}
                    />
                  </div>
                  <p className="text-muted-foreground">{formatarNumero(item.orders)} pedido(s)</p>
                </div>
              ))}
            </div>
          )}

          {payments.cashOrdersCount > 0 && (
            <p className="border-t pt-2.5 text-xs text-muted-foreground tabular-nums">
              Dinheiro: {formatarNumero(payments.cashOrdersWithChangeCount)} de{' '}
              {formatarNumero(payments.cashOrdersCount)} pedido(s) precisaram de troco.
            </p>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Entrega, retirada e agenda</CardTitle>
          <p className="text-xs text-muted-foreground">Como os pedidos saem da loja.</p>
        </CardHeader>
        <CardContent className="space-y-3">
          {totalFulfillmentOrders === 0 ? (
            <p className="rounded-md border border-dashed py-6 text-center text-xs text-muted-foreground">
              Sem pedidos no período.
            </p>
          ) : (
            <div className="space-y-2.5">
              {fulfillment.items.map((item) => (
                <div key={item.key} className="space-y-1 text-xs tabular-nums">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-medium text-foreground">{item.label}</span>
                    <span className="font-semibold">
                      {formatarNumero(item.orders)} ({item.sharePercent.toLocaleString('pt-BR')}%)
                    </span>
                  </div>
                  <div className="h-1.5 overflow-hidden rounded-full bg-muted">
                    <div
                      className="h-full bg-portal"
                      style={{ width: `${Math.max(item.orders > 0 ? 3 : 0, item.sharePercent)}%` }}
                    />
                  </div>
                  <p className="text-muted-foreground">
                    {formatarDinheiro(item.revenue)}
                    {item.key !== 'RETIRADA' && item.orders > 0
                      ? ` · Taxa média ${formatarDinheiro(item.averageDeliveryFee)}`
                      : ''}
                  </p>
                </div>
              ))}

              <div className="flex items-center justify-between border-t pt-2.5 text-xs text-muted-foreground tabular-nums">
                <span>Imediatos: {formatarNumero(fulfillment.immediateOrdersCount)}</span>
                <span>Agendados: {formatarNumero(fulfillment.scheduledOrdersCount)}</span>
              </div>
            </div>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Principais bairros</CardTitle>
          <p className="text-xs text-muted-foreground">
            Onde está a maior demanda de entrega da loja.
          </p>
        </CardHeader>
        <CardContent>
          {neighborhoods.length === 0 ? (
            <p className="rounded-md border border-dashed py-6 text-center text-xs text-muted-foreground">
              Sem entregas com bairro informado neste período.
            </p>
          ) : (
            <div className="divide-y text-xs tabular-nums">
              {neighborhoods.slice(0, 8).map((nb) => (
                <div key={nb.neighborhood} className="flex items-center justify-between gap-2 py-2">
                  <div className="min-w-0">
                    <p className="truncate font-medium text-foreground">{nb.neighborhood}</p>
                    <p className="text-muted-foreground">
                      {formatarNumero(nb.orders)} ped. · Ticket {formatarDinheiro(nb.averageTicket)}
                    </p>
                  </div>
                  <div className="shrink-0 text-right">
                    <p className="font-semibold">{formatarDinheiro(nb.revenue)}</p>
                    <p className="text-muted-foreground">
                      {nb.sharePercent.toLocaleString('pt-BR')}%
                    </p>
                  </div>
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>
    </section>
  );
}
