'use client';

import { useState } from 'react';
import type {
  CanalPedidoDashboard,
  ExportacaoDashboardTipo,
  ModalidadeDashboard,
} from '@motoboycity/types';
import { Calendar, Download, RefreshCw } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { isReportDate } from '@/lib/report-period';

const DAY_IN_MS = 24 * 60 * 60 * 1000;

function todayInSaoPaulo(now = new Date()): string {
  const fmt = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Sao_Paulo',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  });
  const parts = Object.fromEntries(
    fmt
      .formatToParts(now)
      .filter((p) => p.type !== 'literal')
      .map((p) => [p.type, p.value]),
  );
  return `${parts['year']}-${parts['month']}-${parts['day']}`;
}

function shiftDate(dateOnly: string, days: number): string {
  const ms = Date.parse(`${dateOnly}T00:00:00.000Z`);
  return new Date(ms + days * DAY_IN_MS).toISOString().slice(0, 10);
}

export function presetPeriod(
  preset: 'hoje' | 'ontem' | '7d' | '30d' | 'mes_atual' | 'mes_anterior',
  now = new Date(),
): { from: string; to: string } {
  const today = todayInSaoPaulo(now);
  const [y, m] = today.split('-').map(Number);

  if (preset === 'hoje') return { from: today, to: today };
  if (preset === 'ontem') {
    const yesterday = shiftDate(today, -1);
    return { from: yesterday, to: yesterday };
  }
  if (preset === '7d') return { from: shiftDate(today, -6), to: today };
  if (preset === '30d') return { from: shiftDate(today, -29), to: today };
  if (preset === 'mes_atual') {
    return { from: `${String(y).padStart(4, '0')}-${String(m).padStart(2, '0')}-01`, to: today };
  }
  // Mês anterior
  const firstOfCurrentMonth = Date.UTC(y!, m! - 1, 1);
  const lastOfPrevMonth = new Date(firstOfCurrentMonth - DAY_IN_MS);
  const py = lastOfPrevMonth.getUTCFullYear();
  const pm = lastOfPrevMonth.getUTCMonth() + 1;
  return {
    from: `${String(py).padStart(4, '0')}-${String(pm).padStart(2, '0')}-01`,
    to: lastOfPrevMonth.toISOString().slice(0, 10),
  };
}

const PRESETS: Array<{
  id: 'hoje' | 'ontem' | '7d' | '30d' | 'mes_atual' | 'mes_anterior';
  label: string;
}> = [
  { id: 'hoje', label: 'Hoje' },
  { id: 'ontem', label: 'Ontem' },
  { id: '7d', label: '7 dias' },
  { id: '30d', label: '30 dias' },
  { id: 'mes_atual', label: 'Este mês' },
  { id: 'mes_anterior', label: 'Mês anterior' },
];

const CHANNELS: Array<{ value: CanalPedidoDashboard; label: string }> = [
  { value: 'ALL', label: 'Todos os canais' },
  { value: 'ONLINE', label: 'Loja online' },
  { value: 'MANUAL', label: 'Pedido avulso' },
];

const MODALITIES: Array<{ value: ModalidadeDashboard; label: string }> = [
  { value: 'ALL', label: 'Entrega e retirada' },
  { value: 'ENTREGA', label: 'Somente entrega' },
  { value: 'RETIRADA', label: 'Somente retirada' },
];

export function FiltrosDoDashboard({
  from,
  to,
  channel,
  modality,
  isFetching,
  exporting,
  onChange,
  onRefresh,
  onExport,
}: {
  from: string;
  to: string;
  channel: CanalPedidoDashboard;
  modality: ModalidadeDashboard;
  isFetching: boolean;
  exporting: boolean;
  onChange: (next: {
    from: string;
    to: string;
    channel: CanalPedidoDashboard;
    modality: ModalidadeDashboard;
  }) => void;
  onRefresh: () => void;
  onExport: (kind: ExportacaoDashboardTipo) => void;
}) {
  const [draftFrom, setDraftFrom] = useState(from);
  const [draftTo, setDraftTo] = useState(to);
  const [dateError, setDateError] = useState<string | null>(null);
  const [exportOpen, setExportOpen] = useState(false);

  // Sincroniza quando o usuário clica em um preset
  const [lastSynced, setLastSynced] = useState(`${from}:${to}`);
  if (`${from}:${to}` !== lastSynced) {
    setLastSynced(`${from}:${to}`);
    setDraftFrom(from);
    setDraftTo(to);
    setDateError(null);
  }

  function applyCustomDates() {
    if (!isReportDate(draftFrom) || !isReportDate(draftTo)) {
      setDateError('Informe datas válidas.');
      return;
    }
    const diffDays =
      Math.floor(
        (Date.parse(`${draftTo}T00:00:00.000Z`) - Date.parse(`${draftFrom}T00:00:00.000Z`)) /
          DAY_IN_MS,
      ) + 1;
    if (diffDays < 1) {
      setDateError('A data final não pode ser anterior à inicial.');
      return;
    }
    if (diffDays > 366) {
      setDateError('O período máximo é de 366 dias.');
      return;
    }
    setDateError(null);
    onChange({ from: draftFrom, to: draftTo, channel, modality });
  }

  return (
    <Card>
      <CardContent className="space-y-3 py-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Atalhos de período">
            {PRESETS.map((p) => {
              const range = presetPeriod(p.id);
              const active = range.from === from && range.to === to;
              return (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => onChange({ ...range, channel, modality })}
                  className={`rounded-md border px-2.5 py-1.5 text-xs font-medium transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                    active
                      ? 'border-portal bg-accent font-semibold text-accent-foreground'
                      : 'border-border bg-card text-muted-foreground hover:bg-muted hover:text-foreground'
                  }`}
                >
                  {p.label}
                </button>
              );
            })}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={onRefresh}
              disabled={isFetching}
            >
              <RefreshCw
                className={`size-3.5 ${isFetching ? 'animate-spin' : ''}`}
                aria-hidden="true"
              />
              Atualizar
            </Button>

            <div className="relative">
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={exporting}
                aria-expanded={exportOpen}
                onClick={() => setExportOpen((cur) => !cur)}
              >
                <Download className="size-3.5" aria-hidden="true" />
                {exporting ? 'Exportando...' : 'Exportar CSV'}
              </Button>
              {exportOpen && (
                <div
                  role="menu"
                  className="absolute right-0 z-20 mt-1 w-48 rounded-lg border bg-card p-1 shadow-md"
                >
                  {(
                    [
                      { kind: 'daily', label: 'Faturamento por período' },
                      { kind: 'products', label: 'Ranking de produtos' },
                      { kind: 'orders', label: 'Lista detalhada de pedidos' },
                    ] as const
                  ).map((item) => (
                    <button
                      key={item.kind}
                      type="button"
                      role="menuitem"
                      className="flex w-full rounded-md px-2.5 py-2 text-left text-xs hover:bg-muted"
                      onClick={() => {
                        setExportOpen(false);
                        onExport(item.kind);
                      }}
                    >
                      {item.label}
                    </button>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-end gap-3 border-t pt-3">
          <div className="flex flex-wrap items-end gap-2">
            <label className="space-y-1 text-xs font-medium text-muted-foreground">
              <span className="flex items-center gap-1">
                <Calendar className="size-3.5" aria-hidden="true" /> De
              </span>
              <Input
                type="date"
                aria-label="Data inicial"
                value={draftFrom}
                onChange={(e) => setDraftFrom(e.target.value)}
                className="h-8 w-36 text-xs"
              />
            </label>
            <label className="space-y-1 text-xs font-medium text-muted-foreground">
              <span>Até</span>
              <Input
                type="date"
                aria-label="Data final"
                value={draftTo}
                onChange={(e) => setDraftTo(e.target.value)}
                className="h-8 w-36 text-xs"
              />
            </label>
            <Button type="button" variant="outline" size="sm" onClick={applyCustomDates}>
              Aplicar
            </Button>
          </div>

          <div className="flex flex-wrap items-end gap-2 sm:ml-auto">
            <label className="space-y-1 text-xs font-medium text-muted-foreground">
              <span>Canal</span>
              <select
                aria-label="Filtrar por canal"
                value={channel}
                onChange={(e) =>
                  onChange({
                    from,
                    to,
                    channel: e.target.value as CanalPedidoDashboard,
                    modality,
                  })
                }
                className="h-8 rounded-md border border-input bg-card px-2.5 text-xs text-foreground"
              >
                {CHANNELS.map((c) => (
                  <option key={c.value} value={c.value}>
                    {c.label}
                  </option>
                ))}
              </select>
            </label>

            <label className="space-y-1 text-xs font-medium text-muted-foreground">
              <span>Modalidade</span>
              <select
                aria-label="Filtrar por modalidade"
                value={modality}
                onChange={(e) =>
                  onChange({
                    from,
                    to,
                    channel,
                    modality: e.target.value as ModalidadeDashboard,
                  })
                }
                className="h-8 rounded-md border border-input bg-card px-2.5 text-xs text-foreground"
              >
                {MODALITIES.map((m) => (
                  <option key={m.value} value={m.value}>
                    {m.label}
                  </option>
                ))}
              </select>
            </label>
          </div>
        </div>

        {dateError && (
          <p role="alert" className="text-xs text-destructive-text">
            {dateError}
          </p>
        )}
      </CardContent>
    </Card>
  );
}
