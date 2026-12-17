import { z } from 'zod';

export const storePrintTriggerSchema = z.enum(['AO_CHEGAR', 'AO_ACEITAR']);

export const storePrinterModeSchema = z.enum(['WINDOWS_RAW', 'NETWORK_TCP', 'WINDOWS_DRIVER']);

export const storePrintConfigSchema = z
  .object({
    enabled: z.boolean(),
    trigger: storePrintTriggerSchema,
    copies: z
      .number()
      .int('A quantidade de vias deve ser um número inteiro.')
      .min(1, 'Informe pelo menos 1 via.')
      .max(3, 'O máximo permitido são 3 vias por pedido.'),
    autoCut: z.boolean(),
    beepOnPrint: z.boolean(),
  })
  .strict();

export const createStorePrintAgentSchema = z
  .object({
    name: z
      .string()
      .trim()
      .min(2, 'Informe um nome com pelo menos 2 caracteres.')
      .max(80, 'O nome do computador pode ter no máximo 80 caracteres.')
      .optional(),
  })
  .strict()
  .optional()
  .transform((value) => ({
    name: value?.name ?? 'Caixa principal',
  }));

export const printAgentHeartbeatSchema = z
  .object({
    printerName: z.string().trim().max(160).nullable().optional(),
    printerMode: storePrinterModeSchema.nullable().optional(),
    appVersion: z.string().trim().max(40).nullable().optional(),
  })
  .strict();

export const printAgentFailJobSchema = z
  .object({
    error: z
      .string()
      .trim()
      .min(1, 'Descreva o erro retornado pela impressora.')
      .max(300, 'A mensagem de erro pode ter no máximo 300 caracteres.'),
  })
  .strict();

export const storeManualPrintSchema = z
  .object({
    copies: z
      .number()
      .int('A quantidade de vias deve ser um número inteiro.')
      .min(1, 'Informe pelo menos 1 via.')
      .max(3, 'O máximo permitido são 3 vias por pedido.')
      .optional(),
  })
  .strict()
  .optional()
  .transform((value) => ({
    copies: value?.copies,
  }));

export type StorePrintConfigPayload = z.infer<typeof storePrintConfigSchema>;
export type CreateStorePrintAgentPayload = z.infer<typeof createStorePrintAgentSchema>;
export type PrintAgentHeartbeatPayload = z.infer<typeof printAgentHeartbeatSchema>;
export type PrintAgentFailJobPayload = z.infer<typeof printAgentFailJobSchema>;
export type StoreManualPrintPayload = z.infer<typeof storeManualPrintSchema>;
