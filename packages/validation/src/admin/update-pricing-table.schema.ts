import { z } from 'zod';

/**
 * Atualização parcial in-place dos valores de uma tabela de preços existente.
 * O escopo (`regionId`, `serviceTypeId`, `companyId`) e o status (`active`)
 * não mudam aqui; `null` em `minimumFee`/`returnFee` remove o valor opcional.
 */
export const updatePricingTableSchema = z
  .object({
    baseFee: z.number().nonnegative('baseFee não pode ser negativo.').optional(),
    includedDistanceKm: z
      .number()
      .nonnegative('includedDistanceKm não pode ser negativo.')
      .optional(),
    perKmFee: z.number().nonnegative('perKmFee não pode ser negativo.').optional(),
    minimumFee: z.number().nonnegative('minimumFee não pode ser negativo.').nullable().optional(),
    returnFee: z.number().nonnegative('returnFee não pode ser negativo.').nullable().optional(),
    driverCommissionPercentage: z
      .number()
      .min(0, 'O percentual do entregador não pode ser menor que 0%.')
      .max(100, 'O percentual do entregador não pode ser maior que 100%.')
      .multipleOf(0.01, 'Use no máximo duas casas decimais no percentual do entregador.')
      .optional(),
  })
  .refine(
    (payload) =>
      payload.baseFee !== undefined ||
      payload.includedDistanceKm !== undefined ||
      payload.perKmFee !== undefined ||
      payload.minimumFee !== undefined ||
      payload.returnFee !== undefined ||
      payload.driverCommissionPercentage !== undefined,
    {
      message: 'Informe ao menos um campo para atualizar a tabela de preços.',
    },
  );

export type UpdatePricingTablePayload = z.infer<typeof updatePricingTableSchema>;
