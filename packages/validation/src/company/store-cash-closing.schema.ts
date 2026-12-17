import { z } from 'zod';

const DATE_OR_DATETIME_LOCAL = /^\d{4}-\d{2}-\d{2}(T\d{2}:\d{2})?$/;

export const storeCashClosingPresetSchema = z.enum([
  'HOJE',
  'ONTEM',
  'ULTIMAS_12H',
  'PERSONALIZADO',
]);

const optionalOnlyDeliveredSchema = z
  .union([z.boolean(), z.enum(['true', 'false', '1', '0'])])
  .optional()
  .transform((value) => {
    if (value === true || value === 'true' || value === '1') return true;
    return false;
  });

function validateCashClosingWindow(
  value: { preset: string; from?: string; to?: string },
  ctx: z.RefinementCtx,
): void {
  if (value.preset !== 'PERSONALIZADO') return;
  if (!value.from || !value.to) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ['from'],
      message: 'Informe data/hora inicial e final para o período personalizado.',
    });
    return;
  }
  const fromNorm = value.from.length === 10 ? `${value.from}T00:00` : value.from;
  const toNorm = value.to.length === 10 ? `${value.to}T23:59` : value.to;
  if (fromNorm > toNorm) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ['to'],
      message: 'A data/hora final não pode ser anterior à inicial.',
    });
    return;
  }
  const startMs = Date.parse(`${fromNorm}:00Z`);
  const endMs = Date.parse(`${toNorm}:00Z`);
  if (Number.isNaN(startMs) || Number.isNaN(endMs)) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ['from'],
      message: 'Informe datas válidas no formato AAAA-MM-DD ou AAAA-MM-DDTHH:mm.',
    });
    return;
  }
  const maxSpanMs = 31 * 24 * 60 * 60 * 1000;
  if (endMs - startMs > maxSpanMs) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ['to'],
      message: 'O fechamento de caixa suporta no máximo 31 dias por vez.',
    });
  }
}

export const storeCashClosingQuerySchema = z
  .object({
    preset: storeCashClosingPresetSchema.default('HOJE'),
    from: z
      .string()
      .trim()
      .regex(DATE_OR_DATETIME_LOCAL, 'Use o formato AAAA-MM-DD ou AAAA-MM-DDTHH:mm.')
      .optional(),
    to: z
      .string()
      .trim()
      .regex(DATE_OR_DATETIME_LOCAL, 'Use o formato AAAA-MM-DD ou AAAA-MM-DDTHH:mm.')
      .optional(),
    onlyDelivered: optionalOnlyDeliveredSchema,
  })
  .strict()
  .superRefine(validateCashClosingWindow);

export const storeCashClosingPrintSchema = z
  .object({
    preset: storeCashClosingPresetSchema.default('HOJE'),
    from: z
      .string()
      .trim()
      .regex(DATE_OR_DATETIME_LOCAL, 'Use o formato AAAA-MM-DD ou AAAA-MM-DDTHH:mm.')
      .optional(),
    to: z
      .string()
      .trim()
      .regex(DATE_OR_DATETIME_LOCAL, 'Use o formato AAAA-MM-DD ou AAAA-MM-DDTHH:mm.')
      .optional(),
    onlyDelivered: optionalOnlyDeliveredSchema,
    copies: z
      .number()
      .int('A quantidade de vias deve ser inteira.')
      .min(1, 'Informe pelo menos 1 via.')
      .max(2, 'O máximo permitido para fechamento de caixa são 2 vias.')
      .optional(),
  })
  .strict()
  .superRefine(validateCashClosingWindow);

export type StoreCashClosingQuery = z.infer<typeof storeCashClosingQuerySchema>;
export type StoreCashClosingPrintPayload = z.infer<typeof storeCashClosingPrintSchema>;
