'use client';

import { useQuery } from '@tanstack/react-query';
import { AlertTriangle, ChevronDown, Clock, PowerOff } from 'lucide-react';
import { companyBusinessHoursApi } from '@/lib/api-client';

/**
 * O aviso de que a operação está fechada agora.
 *
 * Sem ele, a loja descobre o horário do pior jeito possível: digita o pedido
 * inteiro, clica em enviar e leva uma recusa. O aviso troca esse erro por uma
 * informação dada antes — e diz **quando abre**, que é a única coisa que
 * transforma "não dá" em "volto às oito".
 *
 * Quem decide é a API (`GET /company/business-hours`), com a mesma regra que
 * bloqueia a criação. Recalcular o horário aqui no navegador criaria uma
 * segunda cópia dessa regra, e a primeira divergência apareceria como a tela
 * dizendo "aberto" numa hora em que o envio volta erro.
 */
export function useServiceHours(token: string | null) {
  return useQuery({
    queryKey: ['company', 'business-hours'],
    queryFn: () => companyBusinessHoursApi.status(token as string),
    enabled: Boolean(token),
    /**
     * Um minuto. O horário vira na marca do minuto, e um aviso que só some
     * quando a pessoa recarrega a página faria a loja achar que continua
     * fechado depois de abrir.
     */
    refetchInterval: 60_000,
    refetchOnWindowFocus: true,
  });
}

function faixaLegivel(minuto: number): string {
  const hora = String(Math.floor(minuto / 60) % 24).padStart(2, '0');
  return `${hora}:${String(minuto % 60).padStart(2, '0')}`;
}

const DAYS = [
  { weekday: 1, label: 'Segunda-feira' },
  { weekday: 2, label: 'Terça-feira' },
  { weekday: 3, label: 'Quarta-feira' },
  { weekday: 4, label: 'Quinta-feira' },
  { weekday: 5, label: 'Sexta-feira' },
  { weekday: 6, label: 'Sábado' },
  { weekday: 0, label: 'Domingo' },
];

export function ServiceHoursCard({ token }: { token: string }) {
  const { data } = useServiceHours(token);
  if (!data?.schedule) return null;

  const { enabled, todayClosingLabel, windows } = data.schedule;

  return (
    <details className="group overflow-hidden rounded-xl border border-portal/15 bg-card text-sm">
      <summary className="flex cursor-pointer list-none items-center gap-3 px-4 py-3 hover:bg-portal-soft/40 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring [&::-webkit-details-marker]:hidden">
        <Clock className="size-4 shrink-0 text-portal-deep" aria-hidden="true" />
        <span className="flex min-w-0 flex-1 flex-wrap items-baseline gap-x-3 gap-y-0.5">
          <span className="font-semibold">Horários da semana</span>
          {!data.manuallyClosed && (
            <span className="text-muted-foreground">{todayClosingLabel}</span>
          )}
        </span>
        <ChevronDown
          className="size-4 shrink-0 text-muted-foreground transition-transform group-open:rotate-180"
          aria-hidden="true"
        />
      </summary>
      <div className="border-t border-portal/10 px-4 py-3">
        {windows.length === 0 ? (
          <p className="text-muted-foreground">Nenhum horário semanal cadastrado.</p>
        ) : (
          <>
            <p className="mb-2 text-xs text-muted-foreground">
              {enabled
                ? 'Horário de Brasília'
                : 'Horários cadastrados. O fechamento por horário está desativado.'}
            </p>
            <dl className="divide-y divide-border/70">
              {DAYS.map(({ weekday, label }) => {
                const shifts = windows.filter((window) => window.weekday === weekday);
                const times = shifts.map(({ startMinute, endMinute }) => {
                  const nextDay = endMinute <= startMinute || endMinute === 24 * 60;
                  return `${faixaLegivel(startMinute)}–${faixaLegivel(endMinute)}${nextDay ? ' (dia seguinte)' : ''}`;
                });
                return (
                  <div key={weekday} className="flex flex-wrap justify-between gap-x-4 gap-y-1 py-2">
                    <dt className="font-medium">{label}</dt>
                    <dd className="text-muted-foreground tabular-nums">
                      {times.length > 0 ? times.join(' · ') : 'Sem horário'}
                    </dd>
                  </div>
                );
              })}
            </dl>
          </>
        )}
      </div>
    </details>
  );
}

export function ServiceClosedNotice({
  token,
  className,
}: {
  token: string | null;
  className?: string;
}) {
  const { data } = useServiceHours(token);

  // Enquanto não sabe, não afirma nada: um aviso de "fechado" que pisca na
  // carga da página assusta à toa.
  if (!data || data.accepting) return null;

  return (
    <div
      role="status"
      className={`flex flex-wrap items-center gap-x-3.5 gap-y-2 rounded-xl border-2 border-destructive bg-destructive-soft px-4 py-3.5 text-sm text-destructive-text shadow-sm ${className ?? ''}`}
    >
      <span className="grid size-10 shrink-0 place-items-center rounded-lg bg-destructive text-white shadow-xs">
        {data.manuallyClosed ? (
          <PowerOff className="size-5" aria-hidden="true" />
        ) : (
          <AlertTriangle className="size-5" aria-hidden="true" />
        )}
      </span>
      <div className="min-w-0 flex-1 space-y-0.5">
        <span className="block text-base font-bold tracking-tight text-destructive-text">
          {data.manuallyClosed ? 'Atendimentos encerrados no momento.' : 'Atendimento fechado agora.'}
        </span>
        <span className="block text-sm font-medium text-destructive-text">
          {data.manuallyClosed
            ? 'Novos pedidos estão bloqueados até a central reabrir os atendimentos.'
            : data.nextOpeningLabel
              ? `Reabre ${data.nextOpeningLabel}.`
              : 'Nenhum horário de reabertura configurado.'}
        </span>
      </div>
      {!data.manuallyClosed && data.todayWindows.length > 0 && (
        <span className="inline-flex items-center gap-1.5 rounded-md border border-destructive/30 bg-white/80 px-2.5 py-1 text-xs font-semibold text-destructive-text">
          <Clock className="size-3.5" aria-hidden="true" />
          Hoje:{' '}
          {data.todayWindows
            .map(
              (janela) => `${faixaLegivel(janela.startMinute)}–${faixaLegivel(janela.endMinute)}`,
            )
            .join(', ')}
        </span>
      )}
    </div>
  );
}
