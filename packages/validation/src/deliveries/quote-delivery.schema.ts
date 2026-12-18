import { z } from 'zod';

/**
 * Endereço de destino para simulação de preço (apenas consulta).
 *
 * Aceita endereço estruturado (rua, cidade e UF — com número opcional para
 * ruas sem numeração mapeada), coordenadas (`lat`/`lng`) ou endereço formatado.
 */
export const quoteDeliveryDestinationSchema = z
  .object({
    formattedAddress: z.string().trim().min(3).max(300).optional(),
    street: z.string().trim().min(1).max(200).optional(),
    number: z.string().trim().min(1).max(30).optional(),
    complement: z.string().trim().min(1).max(120).optional(),
    city: z.string().trim().min(1).max(100).optional(),
    state: z.string().trim().length(2, 'UF deve ter 2 letras.').optional(),
    zip: z.string().trim().min(1).max(20).optional(),
    lat: z.number().min(-90).max(90).optional(),
    lng: z.number().min(-180).max(180).optional(),
  })
  .superRefine((address, context) => {
    const hasLat = address.lat !== undefined;
    const hasLng = address.lng !== undefined;
    if (hasLat !== hasLng) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        path: hasLat ? ['lng'] : ['lat'],
        message: 'Latitude e longitude devem ser informadas juntas.',
      });
    }

    const hasStructuredAddress = Boolean(address.street && address.city && address.state);
    const hasCoordinates = hasLat && hasLng;
    const hasFormattedAddress = Boolean(address.formattedAddress);

    if (!hasStructuredAddress && !hasCoordinates && !hasFormattedAddress) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['dropoffAddress'],
        message:
          'Informe o endereço completo (rua, cidade e UF), um endereço formatado ou coordenadas.',
      });
    }
  });

export const quoteDeliverySchema = z.object({
  serviceTypeId: z.uuid('serviceTypeId deve ser um UUID válido.'),
  requiresReturn: z.boolean().optional().default(false),
  dropoffAddress: quoteDeliveryDestinationSchema,
});

export type QuoteDeliveryDestinationInput = z.infer<typeof quoteDeliveryDestinationSchema>;
export type QuoteDeliveryPayload = z.infer<typeof quoteDeliverySchema>;
