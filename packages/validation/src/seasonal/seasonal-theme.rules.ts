import type { SeasonalHolidayTheme, SeasonalThemeSetting } from '@motoboycity/types';

export const SEASONAL_HOLIDAY_THEMES = [
  'ANO_NOVO',
  'CARNAVAL',
  'PASCOA',
  'DIA_DAS_MAES',
  'DIA_DOS_NAMORADOS',
  'FESTA_JUNINA',
  'DIA_DOS_PAIS',
  'INDEPENDENCIA',
  'DIA_DAS_CRIANCAS',
  'NATAL',
] as const satisfies readonly SeasonalHolidayTheme[];

export const SEASONAL_THEME_SETTINGS = [
  'NONE',
  'AUTO',
  ...SEASONAL_HOLIDAY_THEMES,
] as const satisfies readonly SeasonalThemeSetting[];

export interface SeasonalHolidayMetadata {
  name: string;
  badge: string;
  defaultTitle: string;
  defaultMessage: string;
  shortDescription: string;
  accentHex: string;
  secondaryHex: string;
}

export const SEASONAL_HOLIDAY_METADATA: Record<SeasonalHolidayTheme, SeasonalHolidayMetadata> = {
  ANO_NOVO: {
    name: 'Ano Novo',
    badge: 'Réveillon',
    defaultTitle: 'Feliz Ano Novo!',
    defaultMessage: 'Que o novo ano traga ótimas entregas, crescimento e muitas conquistas.',
    shortDescription: 'Brilho dourado, fogos discretos e estrelas de fim de ano.',
    accentHex: '#b45309',
    secondaryHex: '#f59e0b',
  },
  CARNAVAL: {
    name: 'Carnaval',
    badge: 'Carnaval',
    defaultTitle: 'Bom Carnaval!',
    defaultMessage: 'Ritmo leve, alegria e operação a todo vapor para atender seus pedidos.',
    shortDescription: 'Serpentinas e confetes coloridos no topo da central.',
    accentHex: '#7c3aed',
    secondaryHex: '#ec4899',
  },
  PASCOA: {
    name: 'Páscoa',
    badge: 'Páscoa',
    defaultTitle: 'Feliz Páscoa!',
    defaultMessage: 'Desejamos uma Páscoa doce, leve e cheia de boas entregas.',
    shortDescription: 'Ovos pintados, fitas em tons pastel e movimento suave.',
    accentHex: '#9333ea',
    secondaryHex: '#f59e0b',
  },
  DIA_DAS_MAES: {
    name: 'Dia das Mães',
    badge: 'Dia das Mães',
    defaultTitle: 'Feliz Dia das Mães!',
    defaultMessage: 'Uma homenagem a quem move tudo com cuidado, força e carinho.',
    shortDescription: 'Guirlanda floral rosada e pétalas flutuando suavemente.',
    accentHex: '#be185d',
    secondaryHex: '#f472b6',
  },
  DIA_DOS_NAMORADOS: {
    name: 'Dia dos Namorados',
    badge: 'Dia dos Namorados',
    defaultTitle: 'Feliz Dia dos Namorados!',
    defaultMessage: 'Entregas especiais para celebrar quem faz o dia valer mais.',
    shortDescription: 'Corações delicados e paleta romântica sem pesar na tela.',
    accentHex: '#be123c',
    secondaryHex: '#fb7185',
  },
  FESTA_JUNINA: {
    name: 'Festa Junina / São João',
    badge: 'São João',
    defaultTitle: 'Viva São João!',
    defaultMessage: 'Bandeirinhas no ar e muita energia boa nas entregas de junho.',
    shortDescription: 'Bandeirinhas juninas balançando com faíscas douradas.',
    accentHex: '#c2410c',
    secondaryHex: '#facc15',
  },
  DIA_DOS_PAIS: {
    name: 'Dia dos Pais',
    badge: 'Dia dos Pais',
    defaultTitle: 'Feliz Dia dos Pais!',
    defaultMessage: 'Homenagem a todos os pais que guiam o caminho com dedicação.',
    shortDescription: 'Flâmulas azul-marinho e âmbar com detalhes elegantes.',
    accentHex: '#1d4ed8',
    secondaryHex: '#f59e0b',
  },
  INDEPENDENCIA: {
    name: '7 de Setembro — Independência',
    badge: '7 de Setembro',
    defaultTitle: 'Dia da Independência do Brasil',
    defaultMessage: 'Celebramos o Brasil com orgulho e compromisso em cada entrega.',
    shortDescription: 'Faixas e estrelas em verde, amarelo e azul.',
    accentHex: '#15803d',
    secondaryHex: '#eab308',
  },
  DIA_DAS_CRIANCAS: {
    name: 'Dia das Crianças',
    badge: '12 de Outubro',
    defaultTitle: 'Feliz Dia das Crianças!',
    defaultMessage: 'Cores vivas e alegria para celebrar o mês mais divertido do ano.',
    shortDescription: 'Balões coloridos e bandeirolas subindo suavemente.',
    accentHex: '#0284c7',
    secondaryHex: '#f97316',
  },
  NATAL: {
    name: 'Natal',
    badge: 'Natal',
    defaultTitle: 'Feliz Natal!',
    defaultMessage: 'Desejamos boas festas, união e um fim de ano de muitas alegrias.',
    shortDescription: 'Pisca-pisca natalino, azevinho e flocos de neve suaves.',
    accentHex: '#b91c1c',
    secondaryHex: '#15803d',
  },
};

export interface CalendarDateParts {
  year: number;
  month: number;
  day: number;
}

export interface SeasonalHolidayWindow {
  theme: SeasonalHolidayTheme;
  startIso: string;
  endIso: string;
  deactivatesOn: string;
  label: string;
}

export interface ActiveSeasonalHolidayWindow {
  theme: SeasonalHolidayTheme;
  startsOn: string;
  endsOn: string;
  deactivatesOn: string;
  label: string;
}

export interface NextSeasonalHoliday {
  theme: SeasonalHolidayTheme;
  startsOn: string;
  endsOn: string;
  deactivatesOn: string;
  label: string;
}

const SAO_PAULO_DATE_FORMATTER = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'America/Sao_Paulo',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});

const SAO_PAULO_TIME_FORMATTER = new Intl.DateTimeFormat('en-US', {
  timeZone: 'America/Sao_Paulo',
  hourCycle: 'h23',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
});

function pad2(value: number): string {
  return String(value).padStart(2, '0');
}

function toIsoDate(parts: CalendarDateParts): string {
  return `${parts.year}-${pad2(parts.month)}-${pad2(parts.day)}`;
}

function toBrShortDate(parts: CalendarDateParts): string {
  return `${pad2(parts.day)}/${pad2(parts.month)}`;
}

function addDays(parts: CalendarDateParts, offset: number): CalendarDateParts {
  const date = new Date(Date.UTC(parts.year, parts.month - 1, parts.day + offset));
  return {
    year: date.getUTCFullYear(),
    month: date.getUTCMonth() + 1,
    day: date.getUTCDate(),
  };
}

function nthSundayOfMonth(year: number, month: number, nth: number): CalendarDateParts {
  const firstDay = new Date(Date.UTC(year, month - 1, 1));
  const weekday = firstDay.getUTCDay();
  const firstSunday = 1 + ((7 - weekday) % 7);
  return { year, month, day: firstSunday + (nth - 1) * 7 };
}

function formatRangeLabel(start: CalendarDateParts, end: CalendarDateParts): string {
  return `${toBrShortDate(start)} a ${toBrShortDate(end)}`;
}

/**
 * Calcula o Domingo de Páscoa no calendário gregoriano pelo algoritmo de
 * Meeus/Jones/Butcher.
 */
export function computeEasterDate(year: number): CalendarDateParts {
  const a = year % 19;
  const b = Math.floor(year / 100);
  const c = year % 100;
  const d = Math.floor(b / 4);
  const e = b % 4;
  const f = Math.floor((b + 8) / 25);
  const g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4);
  const k = c % 4;
  const l = (32 + 2 * e + 2 * i - h - k) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  const month = Math.floor((h + l - 7 * m + 114) / 31);
  const day = ((h + l - 7 * m + 114) % 31) + 1;
  return { year, month, day };
}

export function getSaoPauloDateParts(now: Date = new Date()): CalendarDateParts {
  const parts = SAO_PAULO_DATE_FORMATTER.formatToParts(now);
  const year = Number(parts.find((part) => part.type === 'year')?.value ?? now.getUTCFullYear());
  const month = Number(
    parts.find((part) => part.type === 'month')?.value ?? now.getUTCMonth() + 1,
  );
  const day = Number(parts.find((part) => part.type === 'day')?.value ?? now.getUTCDate());
  return { year, month, day };
}

export function getSaoPauloIsoDate(now: Date = new Date()): string {
  return toIsoDate(getSaoPauloDateParts(now));
}

export function getMsUntilNextSaoPauloMidnight(now: Date = new Date()): number {
  const parts = SAO_PAULO_TIME_FORMATTER.formatToParts(now);
  const rawHour = Number(parts.find((part) => part.type === 'hour')?.value ?? 0);
  const hour = rawHour === 24 ? 0 : rawHour;
  const minute = Number(parts.find((part) => part.type === 'minute')?.value ?? 0);
  const second = Number(parts.find((part) => part.type === 'second')?.value ?? 0);
  const elapsedSec = hour * 3600 + minute * 60 + second;
  return Math.min(
    86_405_000,
    Math.max(1_500, (86_400 - elapsedSec) * 1000 - now.getUTCMilliseconds() + 1_500),
  );
}

export function getSeasonalHolidayWindows(year: number): SeasonalHolidayWindow[] {
  const easter = computeEasterDate(year);
  const carnivalStart = addDays(easter, -51);
  const carnivalEnd = addDays(easter, -46);
  const easterStart = addDays(easter, -6);
  const mothersDay = nthSundayOfMonth(year, 5, 2);
  const mothersStart = addDays(mothersDay, -4);
  const fathersDay = nthSundayOfMonth(year, 8, 2);
  const fathersStart = addDays(fathersDay, -4);

  const newYearEarlyStart: CalendarDateParts = { year, month: 1, day: 1 };
  const newYearEarlyEnd: CalendarDateParts = { year, month: 1, day: 3 };
  const newYearLateStart: CalendarDateParts = { year, month: 12, day: 30 };
  const newYearLateEnd: CalendarDateParts = { year, month: 12, day: 31 };

  const valentinesStart: CalendarDateParts = { year, month: 6, day: 9 };
  const valentinesEnd: CalendarDateParts = { year, month: 6, day: 12 };
  const juneStart: CalendarDateParts = { year, month: 6, day: 15 };
  const juneEnd: CalendarDateParts = { year, month: 6, day: 30 };
  const independenceStart: CalendarDateParts = { year, month: 9, day: 5 };
  const independenceEnd: CalendarDateParts = { year, month: 9, day: 7 };
  const kidsStart: CalendarDateParts = { year, month: 10, day: 9 };
  const kidsEnd: CalendarDateParts = { year, month: 10, day: 12 };
  const christmasStart: CalendarDateParts = { year, month: 12, day: 15 };
  const christmasEnd: CalendarDateParts = { year, month: 12, day: 26 };

  return [
    {
      theme: 'ANO_NOVO',
      startIso: toIsoDate(newYearEarlyStart),
      endIso: toIsoDate(newYearEarlyEnd),
      deactivatesOn: toIsoDate(addDays(newYearEarlyEnd, 1)),
      label: '30/12 a 03/01',
    },
    {
      theme: 'CARNAVAL',
      startIso: toIsoDate(carnivalStart),
      endIso: toIsoDate(carnivalEnd),
      deactivatesOn: toIsoDate(addDays(carnivalEnd, 1)),
      label: formatRangeLabel(carnivalStart, carnivalEnd),
    },
    {
      theme: 'PASCOA',
      startIso: toIsoDate(easterStart),
      endIso: toIsoDate(easter),
      deactivatesOn: toIsoDate(addDays(easter, 1)),
      label: formatRangeLabel(easterStart, easter),
    },
    {
      theme: 'DIA_DAS_MAES',
      startIso: toIsoDate(mothersStart),
      endIso: toIsoDate(mothersDay),
      deactivatesOn: toIsoDate(addDays(mothersDay, 1)),
      label: formatRangeLabel(mothersStart, mothersDay),
    },
    {
      theme: 'DIA_DOS_NAMORADOS',
      startIso: toIsoDate(valentinesStart),
      endIso: toIsoDate(valentinesEnd),
      deactivatesOn: toIsoDate(addDays(valentinesEnd, 1)),
      label: formatRangeLabel(valentinesStart, valentinesEnd),
    },
    {
      theme: 'FESTA_JUNINA',
      startIso: toIsoDate(juneStart),
      endIso: toIsoDate(juneEnd),
      deactivatesOn: toIsoDate(addDays(juneEnd, 1)),
      label: formatRangeLabel(juneStart, juneEnd),
    },
    {
      theme: 'DIA_DOS_PAIS',
      startIso: toIsoDate(fathersStart),
      endIso: toIsoDate(fathersDay),
      deactivatesOn: toIsoDate(addDays(fathersDay, 1)),
      label: formatRangeLabel(fathersStart, fathersDay),
    },
    {
      theme: 'INDEPENDENCIA',
      startIso: toIsoDate(independenceStart),
      endIso: toIsoDate(independenceEnd),
      deactivatesOn: toIsoDate(addDays(independenceEnd, 1)),
      label: formatRangeLabel(independenceStart, independenceEnd),
    },
    {
      theme: 'DIA_DAS_CRIANCAS',
      startIso: toIsoDate(kidsStart),
      endIso: toIsoDate(kidsEnd),
      deactivatesOn: toIsoDate(addDays(kidsEnd, 1)),
      label: formatRangeLabel(kidsStart, kidsEnd),
    },
    {
      theme: 'NATAL',
      startIso: toIsoDate(christmasStart),
      endIso: toIsoDate(christmasEnd),
      deactivatesOn: toIsoDate(addDays(christmasEnd, 1)),
      label: formatRangeLabel(christmasStart, christmasEnd),
    },
    {
      theme: 'ANO_NOVO',
      startIso: toIsoDate(newYearLateStart),
      endIso: toIsoDate(newYearLateEnd),
      deactivatesOn: toIsoDate({ year: year + 1, month: 1, day: 4 }),
      label: '30/12 a 03/01',
    },
  ];
}

export function isSeasonalThemeSetting(value: unknown): value is SeasonalThemeSetting {
  return (
    typeof value === 'string' &&
    (SEASONAL_THEME_SETTINGS as readonly string[]).includes(value)
  );
}

export function normalizeSeasonalThemeSetting(value: unknown): SeasonalThemeSetting {
  return isSeasonalThemeSetting(value) ? value : 'AUTO';
}

export function getActiveSeasonalHolidayWindow(
  now: Date = new Date(),
): ActiveSeasonalHolidayWindow | null {
  const todayParts = getSaoPauloDateParts(now);
  const todayIso = toIsoDate(todayParts);
  const match = getSeasonalHolidayWindows(todayParts.year).find(
    (window) => todayIso >= window.startIso && todayIso <= window.endIso,
  );
  if (!match) return null;

  if (match.theme === 'ANO_NOVO' && todayParts.month === 12) {
    return {
      theme: 'ANO_NOVO',
      startsOn: `${todayParts.year}-12-30`,
      endsOn: `${todayParts.year + 1}-01-03`,
      deactivatesOn: `${todayParts.year + 1}-01-04`,
      label: '30/12 a 03/01',
    };
  }

  if (match.theme === 'ANO_NOVO' && todayParts.month === 1) {
    return {
      theme: 'ANO_NOVO',
      startsOn: `${todayParts.year - 1}-12-30`,
      endsOn: `${todayParts.year}-01-03`,
      deactivatesOn: `${todayParts.year}-01-04`,
      label: '30/12 a 03/01',
    };
  }

  return {
    theme: match.theme,
    startsOn: match.startIso,
    endsOn: match.endIso,
    deactivatesOn: match.deactivatesOn,
    label: match.label,
  };
}

export function resolveActiveSeasonalHoliday(
  setting: SeasonalThemeSetting,
  now: Date = new Date(),
): SeasonalHolidayTheme | null {
  if (setting === 'NONE') return null;
  if (setting !== 'AUTO') return setting;
  return getActiveSeasonalHolidayWindow(now)?.theme ?? null;
}

export function getNextSeasonalHoliday(now: Date = new Date()): NextSeasonalHoliday | null {
  const todayParts = getSaoPauloDateParts(now);
  const todayIso = toIsoDate(todayParts);
  const candidates = [
    ...getSeasonalHolidayWindows(todayParts.year),
    ...getSeasonalHolidayWindows(todayParts.year + 1),
  ];
  const next = candidates.find((window) => window.startIso > todayIso);
  if (!next) return null;

  if (next.theme === 'ANO_NOVO' && next.startIso.endsWith('-12-30')) {
    const nextYear = Number(next.startIso.slice(0, 4)) + 1;
    return {
      theme: next.theme,
      startsOn: next.startIso,
      endsOn: `${nextYear}-01-03`,
      deactivatesOn: `${nextYear}-01-04`,
      label: next.label,
    };
  }

  return {
    theme: next.theme,
    startsOn: next.startIso,
    endsOn: next.endIso,
    deactivatesOn: next.deactivatesOn,
    label: next.label,
  };
}
