'use client';

import { useState } from 'react';
import type { DashboardDaLoja, FaixaHorariaDashboard } from '@motoboycity/types';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { formatarDinheiro, formatarNumero } from '@/lib/dinheiro';

const WEEKDAYS_SHORT = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'] as const;
const WEEKDAYS_FULL = [
  'Domingo',
  'Segunda-feira',
  'Terça-feira',
  'Quarta-feira',
  'Quinta-feira',
  'Sexta-feira',
  'Sábado',
] as const;

const BAND_META: Array<{ key: FaixaHorariaDashboard; label: string; range: string }> = [
  { key: 'MADRUGADA', label: 'Madrugada', range: '00h–05h' },
  { key: 'MANHA', label: 'Manhã', range: '06h–11h' },
  { key: 'TARDE', label: 'Tarde', range: '12h–17h' },
  { key: 'NOITE', label: 'Noite', range: '18h–23h' },
];

export function GraficoVendasEDemanda({
  series,
  demand,
}: {
  series: DashboardDaLoja['series'];
  demand: DashboardDaLoja['demand'];
}) {
  const [metric, setMetric] = useState<'revenue' | 'orders'>('revenue');
  const [activeIndex, setActiveIndex] = useState<number | null>(null);

  const points = series.points;
  const maxCurrent = Math.max(
    ...points.map((p) => (metric === 'revenue' ? p.revenue : p.orders)),
    0,
  );
  const maxPrevious = Math.max(
    ...points.map((p) => (metric === 'revenue' ? p.previousRevenue : p.previousOrders)),
    0,
  );
  const maxVal = Math.max(maxCurrent, maxPrevious, 1);

  const svgWidth = 640;
  const svgHeight = 220;
  const padLeft = 10;
  const padRight = 10;
  const padTop = 14;
  const padBottom = 28;
  const plotW = svgWidth - padLeft - padRight;
  const plotH = svgHeight - padTop - padBottom;
  const step = points.length > 0 ? plotW / points.length : plotW;
  const barW = Math.max(4, Math.min(28, step * 0.62));

  const prevLinePath = points
    .map((pt, idx) => {
      const val = metric === 'revenue' ? pt.previousRevenue : pt.previousOrders;
      const x = padLeft + idx * step + step / 2;
      const y = padTop + plotH - (val / maxVal) * plotH;
      return `${idx === 0 ? 'M' : 'L'}${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(' ');

  const hovered = activeIndex !== null ? points[activeIndex] ?? null : null;
  const labelInterval = points.length > 20 ? 4 : points.length > 10 ? 2 : 1;

  // Demanda semanal x faixa horária
  const maxCellOrders = Math.max(...demand.matrix.map((c) => c.orders), 1);
  const cellMap = new Map(demand.matrix.map((c) => [`${c.weekday}:${c.band}`, c]));

  return (
    <section className="grid gap-4 xl:grid-cols-[minmax(0,1.45fr)_minmax(0,1fr)]">
      <Card>
        <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2 space-y-0">
          <div>
            <CardTitle className="text-base">Evolução das vendas</CardTitle>
            <p className="text-xs text-muted-foreground">
              {series.granularity === 'HOUR'
                ? 'Distribuição hora a hora (Brasília)'
                : series.granularity === 'WEEK'
                  ? 'Agrupado por semana'
                  : 'Evolução diária'}{' '}
              · linha tracejada indica o período anterior
            </p>
          </div>
          <div className="flex rounded-md border p-0.5 text-xs" role="group" aria-label="Métrica do gráfico">
            <button
              type="button"
              onClick={() => setMetric('revenue')}
              className={`rounded-sm px-2.5 py-1 font-medium transition-colors ${
                metric === 'revenue'
                  ? 'bg-accent text-accent-foreground'
                  : 'text-muted-foreground hover:text-foreground'
              }`}
            >
              Faturamento
            </button>
            <button
              type="button"
              onClick={() => setMetric('orders')}
              className={`rounded-sm px-2.5 py-1 font-medium transition-colors ${
                metric === 'orders'
                  ? 'bg-accent text-accent-foreground'
                  : 'text-muted-foreground hover:text-foreground'
              }`}
            >
              Pedidos
            </button>
          </div>
        </CardHeader>

        <CardContent className="space-y-3">
          {maxCurrent === 0 && maxPrevious === 0 ? (
            <p className="rounded-md border border-dashed px-4 py-12 text-center text-xs text-muted-foreground">
              Sem vendas registradas neste período para montar o gráfico.
            </p>
          ) : (
            <>
              <div className="flex min-h-6 flex-wrap items-center justify-between gap-2 rounded-md bg-muted/50 px-3 py-1.5 text-xs tabular-nums">
                {hovered ? (
                  <>
                    <span className="font-semibold">{hovered.label}</span>
                    <span>
                      Atual: <strong>{formatarDinheiro(hovered.revenue)}</strong> (
                      {formatarNumero(hovered.orders)} ped.) · Anterior:{' '}
                      {formatarDinheiro(hovered.previousRevenue)} (
                      {formatarNumero(hovered.previousOrders)} ped.)
                      {hovered.cancelled > 0 ? ` · ${hovered.cancelled} canc.` : ''}
                    </span>
                  </>
                ) : (
                  <span className="text-muted-foreground">
                    Passe o mouse ou toque em uma barra para comparar com o período anterior.
                  </span>
                )}
              </div>

              <div className="w-full overflow-x-auto">
                <svg
                  viewBox={`0 0 ${svgWidth} ${svgHeight}`}
                  className="h-56 w-full min-w-[460px]"
                  role="img"
                  aria-label="Gráfico de evolução de vendas da loja online"
                >
                  {[0.25, 0.5, 0.75, 1].map((ratio) => {
                    const y = padTop + plotH - ratio * plotH;
                    return (
                      <line
                        key={ratio}
                        x1={padLeft}
                        x2={svgWidth - padRight}
                        y1={y}
                        y2={y}
                        stroke="currentColor"
                        className="text-border"
                        strokeWidth={1}
                      />
                    );
                  })}

                  {points.map((pt, idx) => {
                    const val = metric === 'revenue' ? pt.revenue : pt.orders;
                    const barH = (val / maxVal) * plotH;
                    const x = padLeft + idx * step + (step - barW) / 2;
                    const y = padTop + plotH - barH;
                    const isActive = activeIndex === idx;
                    return (
                      <g
                        key={pt.key}
                        onMouseEnter={() => setActiveIndex(idx)}
                        onMouseLeave={() => setActiveIndex(null)}
                        onClick={() => setActiveIndex(isActive ? null : idx)}
                        className="cursor-pointer"
                      >
                        <rect
                          x={padLeft + idx * step}
                          y={padTop}
                          width={step}
                          height={plotH}
                          fill="transparent"
                        />
                        <rect
                          x={x}
                          y={y}
                          width={barW}
                          height={Math.max(val > 0 ? 2 : 0, barH)}
                          rx={3}
                          className={isActive ? 'fill-primary' : 'fill-portal'}
                        />
                        {(idx % labelInterval === 0 || idx === points.length - 1) && (
                          <text
                            x={padLeft + idx * step + step / 2}
                            y={svgHeight - 8}
                            textAnchor="middle"
                            className="fill-muted-foreground text-[10px]"
                          >
                            {pt.label}
                          </text>
                        )}
                      </g>
                    );
                  })}

                  {maxPrevious > 0 && points.length > 1 && (
                    <path
                      d={prevLinePath}
                      fill="none"
                      stroke="currentColor"
                      className="text-muted-foreground"
                      strokeWidth={1.75}
                      strokeDasharray="4 4"
                      pointerEvents="none"
                    />
                  )}
                </svg>
              </div>
            </>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Horários e dias de pico</CardTitle>
          <p className="text-xs text-muted-foreground">
            Concentração de pedidos por dia da semana e turno (Brasília).
          </p>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-xs tabular-nums">
              <thead>
                <tr className="text-muted-foreground">
                  <th className="pb-2 text-left font-medium">Turno</th>
                  {WEEKDAYS_SHORT.map((wd) => (
                    <th key={wd} className="pb-2 text-center font-medium">
                      {wd}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {BAND_META.map((band) => (
                  <tr key={band.key}>
                    <td className="py-1 pr-2 whitespace-nowrap">
                      <span className="font-medium text-foreground">{band.label}</span>
                      <span className="block text-[10px] text-muted-foreground">{band.range}</span>
                    </td>
                    {WEEKDAYS_SHORT.map((_, weekday) => {
                      const cell = cellMap.get(`${weekday}:${band.key}`);
                      const orders = cell?.orders ?? 0;
                      const intensity = orders > 0 ? Math.max(0.15, orders / maxCellOrders) : 0;
                      return (
                        <td key={weekday} className="p-0.5 text-center">
                          <div
                            title={`${WEEKDAYS_FULL[weekday]} · ${band.label}: ${orders} pedido(s) (${formatarDinheiro(cell?.revenue ?? 0)})`}
                            className="flex h-8 items-center justify-center rounded-sm border border-border/60 text-[11px] font-medium"
                            style={
                              intensity > 0
                                ? {
                                    backgroundColor: `rgba(15, 107, 112, ${intensity.toFixed(2)})`,
                                    color: intensity >= 0.55 ? '#ffffff' : '#10252f',
                                  }
                                : undefined
                            }
                          >
                            {orders > 0 ? orders : '—'}
                          </div>
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="space-y-2 border-t pt-3 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-1">
              <span className="text-muted-foreground">Dia mais forte:</span>
              <span className="font-semibold tabular-nums">
                {demand.peakWeekday
                  ? `${WEEKDAYS_FULL[demand.peakWeekday.weekday]} (${formatarNumero(demand.peakWeekday.orders)} ped. · ${formatarDinheiro(demand.peakWeekday.revenue)})`
                  : 'Sem movimento'}
              </span>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-1">
              <span className="text-muted-foreground">Horários de pico:</span>
              <span className="font-semibold tabular-nums">
                {demand.topHours.length > 0
                  ? demand.topHours
                      .map((h) => `${String(h.hour).padStart(2, '0')}h (${h.orders})`)
                      .join(' · ')
                  : 'Sem movimento'}
              </span>
            </div>
          </div>
        </CardContent>
      </Card>
    </section>
  );
}
