import { saoPauloDateParts } from '../common/sao-paulo-time';
import {
  effectiveWeekday,
  rangeCoversMinute,
  rangeCrossesMidnight,
  type MinuteRange,
} from '../common/time-window';

/**
 * Horário de funcionamento da operação.
 *
 * Uma faixa por intervalo: um dia com pausa de almoço tem duas, e é assim que
 * se fecha o meio do dia sem inventar um campo de "intervalo". A avaliação é no
 * relógio de Lajinha — em UTC, "fecha às 22h" cairia às 19h para quem opera.
 */
export interface BusinessHourWindow extends MinuteRange {
  /** 0 = domingo .. 6 = sábado. */
  weekday: number;
}

export interface BusinessHoursCheck {
  open: boolean;
  /** Próximo instante em que abre, quando fechado. `null` se nunca abre. */
  nextOpeningLabel: string | null;
}

const WEEKDAY_LABEL = [
  'domingo',
  'segunda-feira',
  'terça-feira',
  'quarta-feira',
  'quinta-feira',
  'sexta-feira',
  'sábado',
];

function formatMinute(minute: number): string {
  const normalized = minute % (24 * 60);
  return `${String(Math.floor(normalized / 60)).padStart(2, '0')}:${String(normalized % 60).padStart(2, '0')}`;
}

/**
 * A operação está aberta neste instante?
 *
 * Lista vazia significa **aberta**, não fechada. Quem ainda não configurou
 * horário não pode ter os pedidos recusados por omissão — quem liga o bloqueio
 * é o interruptor em PlatformSettings, e ele existe justamente para essa
 * decisão ser explícita.
 */
export function isOpenAt(windows: BusinessHourWindow[], at: Date): boolean {
  if (windows.length === 0) return true;

  const parts = saoPauloDateParts(at);
  const minuteOfDay = parts.hour * 60 + parts.minute;

  return windows.some((window) => {
    if (!rangeCoversMinute(window, minuteOfDay)) return false;
    return window.weekday === effectiveWeekday(window, parts.weekday, minuteOfDay);
  });
}

/**
 * Quando abre de novo, em texto.
 *
 * Uma recusa que diz só "estamos fechados" deixa a loja adivinhando; dizer
 * "abre segunda-feira às 08:00" transforma o erro em instrução. Varre os sete
 * dias a partir de hoje e devolve a primeira abertura à frente.
 */
export function describeNextOpening(windows: BusinessHourWindow[], at: Date): string | null {
  if (windows.length === 0) return null;

  const parts = saoPauloDateParts(at);
  const minuteOfDay = parts.hour * 60 + parts.minute;

  for (let offset = 0; offset < 7; offset += 1) {
    const weekday = (parts.weekday + offset) % 7;
    const candidatas = windows
      .filter((window) => window.weekday === weekday)
      // Hoje só interessa o que ainda está por vir; nos outros dias, tudo.
      .filter((window) => offset > 0 || window.startMinute > minuteOfDay)
      .sort((left, right) => left.startMinute - right.startMinute);

    const proxima = candidatas[0];
    if (!proxima) continue;

    const quando = offset === 0 ? 'hoje' : offset === 1 ? 'amanhã' : WEEKDAY_LABEL[weekday];
    return `${quando} às ${formatMinute(proxima.startMinute)}`;
  }
  return null;
}

export function checkBusinessHours(windows: BusinessHourWindow[], at: Date): BusinessHoursCheck {
  const open = isOpenAt(windows, at);
  return {
    open,
    nextOpeningLabel: open ? null : describeNextOpening(windows, at),
  };
}

/** Último fechamento da grade que atende o dia, incluindo as faixas da madrugada. */
export function describeBusinessDayClosing(windows: BusinessHourWindow[], weekday: number): string {
  const minutesPerDay = 24 * 60;
  const intervals: MinuteRange[] = [];
  // Ontem pode continuar de madrugada. Uma semana completa à frente detecta atendimento contínuo.
  for (let offset = -1; offset <= 7; offset += 1) {
    const day = (weekday + offset + 7) % 7;
    for (const window of windows) {
      if (window.weekday !== day || window.startMinute === window.endMinute) continue;
      const startMinute = offset * minutesPerDay + window.startMinute;
      const endMinute =
        offset * minutesPerDay +
        window.endMinute +
        (rangeCrossesMidnight(window) ? minutesPerDay : 0);
      if (endMinute > 0) intervals.push({ startMinute, endMinute });
    }
  }

  const today = intervals.filter(({ startMinute }) => startMinute < minutesPerDay);
  if (today.length === 0) return 'Sem atendimento hoje';

  let closing = Math.max(...today.map(({ endMinute }) => endMinute));
  for (const interval of intervals.sort((a, b) => a.startMinute - b.startMinute)) {
    if (interval.startMinute > closing) break;
    closing = Math.max(closing, interval.endMinute);
  }

  const days = Math.floor(closing / minutesPerDay);
  if (days >= 8) return 'Sem fechamento automático';
  const time = formatMinute(closing);
  if (days === 0) return `Fecha hoje às ${time}`;
  if (days === 1) return `Fecha amanhã às ${time}`;
  return `Fecha às ${time} de ${WEEKDAY_LABEL[(weekday + days) % 7]}`;
}
