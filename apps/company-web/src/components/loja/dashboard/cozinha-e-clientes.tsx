'use client';

import type { DashboardDaLoja } from '@motoboycity/types';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { formatarData, formatarDinheiro, formatarNumero } from '@/lib/dinheiro';

function formatarMinutos(val: number | null): string {
  if (val === null) return '—';
  return `${val.toLocaleString('pt-BR', { maximumFractionDigits: 1 })} min`;
}

export function CozinhaEClientes({
  kitchen,
  topCustomers,
}: {
  kitchen: DashboardDaLoja['kitchen'];
  topCustomers: DashboardDaLoja['topCustomers'];
}) {
  return (
    <section className="grid gap-4 lg:grid-cols-2">
      <Card>
        <CardHeader>
          <CardTitle className="text-base">Eficiência da cozinha e prazos</CardTitle>
          <p className="text-xs text-muted-foreground">
            Mediana (tempo típico) e média real calculados do histórico de etapas dos pedidos.
          </p>
        </CardHeader>
        <CardContent>
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="rounded-md border p-3">
              <p className="text-xs font-medium text-muted-foreground">Tempo de aceite manual</p>
              <p className="mt-1 font-heading text-xl font-bold tabular-nums">
                {formatarMinutos(kitchen.acceptMedianMinutes)}
              </p>
              <p className="mt-0.5 text-xs text-muted-foreground tabular-nums">
                Média {formatarMinutos(kitchen.acceptAvgMinutes)} · {kitchen.acceptSampleCount}{' '}
                amostra(s)
              </p>
            </div>

            <div className="rounded-md border p-3">
              <p className="text-xs font-medium text-muted-foreground">Tempo de preparo</p>
              <div className="mt-1 flex items-baseline gap-2">
                <p className="font-heading text-xl font-bold tabular-nums">
                  {formatarMinutos(kitchen.prepMedianMinutes)}
                </p>
                {kitchen.prepOnTimePercent !== null && (
                  <Badge
                    className={
                      kitchen.prepOnTimePercent >= 80
                        ? 'bg-success-soft text-success'
                        : 'bg-warning-soft text-warning'
                    }
                  >
                    {kitchen.prepOnTimePercent.toLocaleString('pt-BR')}% no prazo
                  </Badge>
                )}
              </div>
              <p className="mt-0.5 text-xs text-muted-foreground tabular-nums">
                Média {formatarMinutos(kitchen.prepAvgMinutes)} · {kitchen.prepSampleCount}{' '}
                amostra(s)
              </p>
            </div>

            <div className="rounded-md border p-3">
              <p className="text-xs font-medium text-muted-foreground">Ciclo total · Entrega</p>
              <p className="mt-1 font-heading text-xl font-bold tabular-nums">
                {formatarMinutos(kitchen.totalDeliveryMedianMinutes)}
              </p>
              <p className="mt-0.5 text-xs text-muted-foreground tabular-nums">
                Média {formatarMinutos(kitchen.totalDeliveryAvgMinutes)} ·{' '}
                {kitchen.totalDeliverySampleCount} concluído(s)
              </p>
            </div>

            <div className="rounded-md border p-3">
              <p className="text-xs font-medium text-muted-foreground">Ciclo total · Retirada</p>
              <p className="mt-1 font-heading text-xl font-bold tabular-nums">
                {formatarMinutos(kitchen.totalPickupMedianMinutes)}
              </p>
              <p className="mt-0.5 text-xs text-muted-foreground tabular-nums">
                Média {formatarMinutos(kitchen.totalPickupAvgMinutes)} ·{' '}
                {kitchen.totalPickupSampleCount} concluído(s)
              </p>
            </div>
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Principais clientes da loja</CardTitle>
          <p className="text-xs text-muted-foreground">
            Compradores com maior volume financeiro no período selecionado.
          </p>
        </CardHeader>
        <CardContent>
          {topCustomers.length === 0 ? (
            <p className="rounded-md border border-dashed py-8 text-center text-xs text-muted-foreground">
              Nenhum cliente com pedidos válidos neste período.
            </p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs tabular-nums">
                <thead>
                  <tr className="border-b text-muted-foreground">
                    <th className="pb-2 pr-2 font-medium">Cliente</th>
                    <th className="pb-2 pr-2 text-right font-medium">Ped.</th>
                    <th className="pb-2 pr-2 text-right font-medium">Total</th>
                    <th className="pb-2 text-right font-medium">Último</th>
                  </tr>
                </thead>
                <tbody className="divide-y">
                  {topCustomers.map((c) => (
                    <tr key={c.key}>
                      <td className="py-2 pr-2">
                        <div className="flex items-center gap-1.5 font-medium text-foreground">
                          <span className="truncate max-w-[160px]">{c.name}</span>
                          {c.channel === 'MANUAL' && (
                            <Badge className="bg-muted text-muted-foreground">Avulso</Badge>
                          )}
                        </div>
                        <span className="text-muted-foreground">{c.phone}</span>
                      </td>
                      <td className="py-2 pr-2 text-right font-medium">
                        {formatarNumero(c.orders)}
                      </td>
                      <td className="py-2 pr-2 text-right font-semibold">
                        {formatarDinheiro(c.totalSpent)}
                      </td>
                      <td className="py-2 text-right text-muted-foreground">
                        {formatarData(c.lastOrderAt)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </CardContent>
      </Card>
    </section>
  );
}
