import { z } from 'zod';

const DATE_ONLY_PATTERN = /^\d{4}-\d{2}-\d{2}$/;
const DAY_IN_MS = 24 * 60 * 60 * 1000;
const MAX_RANGE_DAYS = 366;

function isValidCivilDate(value: string): boolean {
  if (!DATE_ONLY_PATTERN.test(value)) return false;
  const parsed = new Date(`${value}T00:00:00.000Z`);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}

const civilDateSchema = z
  .string()
  .trim()
  .refine(isValidCivilDate, 'Informe uma data válida no formato AAAA-MM-DD.');

export const storeDashboardChannelSchema = z.enum(['ALL', 'ONLINE', 'MANUAL']);
export const storeDashboardModalitySchema = z.enum(['ALL', 'ENTREGA', 'RETIRADA']);
export const storeDashboardExportKindSchema = z.enum(['daily', 'products', 'orders']);

function validateDateRange(
  data: { from?: string; to?: string },
  ctx: z.RefinementCtx,
): void {
  if ((data.from && !data.to) || (!data.from && data.to)) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: data.from ? ['to'] : ['from'],
      message: 'Informe tanto a data inicial quanto a data final.',
    });
    return;
  }
  if (!data.from || !data.to) return;

  const fromMs = Date.parse(`${data.from}T00:00:00.000Z`);
  const toMs = Date.parse(`${data.to}T00:00:00.000Z`);
  if (fromMs > toMs) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ['to'],
      message: 'A data final não pode ser anterior à data inicial.',
    });
    return;
  }
  const days = Math.floor((toMs - fromMs) / DAY_IN_MS) + 1;
  if (days > MAX_RANGE_DAYS) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ['to'],
      message: `O período máximo permitido é de ${MAX_RANGE_DAYS} dias.`,
    });
  }
}

export const storeDashboardQuerySchema = z
  .object({
    from: civilDateSchema.optional(),
    to: civilDateSchema.optional(),
    channel: storeDashboardChannelSchema.default('ALL'),
    modality: storeDashboardModalitySchema.default('ALL'),
  })
  .superRefine(validateDateRange);

export const storeDashboardExportQuerySchema = z
  .object({
    from: civilDateSchema.optional(),
    to: civilDateSchema.optional(),
    channel: storeDashboardChannelSchema.default('ALL'),
    modality: storeDashboardModalitySchema.default('ALL'),
    kind: storeDashboardExportKindSchema.default('daily'),
  })
  .superRefine(validateDateRange);

export type StoreDashboardQuery = z.infer<typeof storeDashboardQuerySchema>;
export type StoreDashboardExportQuery = z.infer<typeof storeDashboardExportQuerySchema>;
