import { z } from 'zod';
import { deliveryStatusValues } from '../deliveries/list-deliveries-query.schema';

export const partnerApiScopeValues = [
  'deliveries:create',
  'deliveries:read',
  'deliveries:cancel',
  'quotes:read',
] as const;

export const partnerApiScopeSchema = z.enum(partnerApiScopeValues, {
  message: 'Escopo da Partner API inválido.',
});

export const partnerSystemSchema = z
  .string()
  .trim()
  .toUpperCase()
  .regex(
    /^[A-Z0-9_]{2,40}$/,
    'Sistema parceiro deve ter entre 2 e 40 caracteres (A-Z, 0-9 e _).',
  );

function createFutureIsoDateTimeSchema(formatMessage: string, futureMessage: string) {
  return z
    .string()
    .datetime({ offset: true, message: formatMessage })
    .refine((value) => Date.parse(value) > Date.now(), futureMessage);
}

const futureExpirationSchema = createFutureIsoDateTimeSchema(
  'Data de expiração deve estar em ISO 8601 com fuso/UTC.',
  'A data de expiração deve estar no futuro.',
);

const partnerScheduledAtSchema = z.string().datetime({
  offset: true,
  message: 'scheduledAt deve estar em ISO 8601 com fuso/UTC.',
});

export const createPartnerApiKeySchema = z
  .object({
    name: z
      .string()
      .trim()
      .min(2, 'Informe um nome para identificar a chave.')
      .max(100, 'O nome da chave deve ter no máximo 100 caracteres.'),
    partnerSystem: partnerSystemSchema,
    scopes: z
      .array(partnerApiScopeSchema)
      .min(1, 'Selecione ao menos um escopo.')
      .max(partnerApiScopeValues.length, 'Quantidade de escopos inválida.')
      .transform((items) => [...new Set(items)]),
    defaultServiceTypeId: z.uuid('Modalidade padrão inválida.').nullable().optional(),
    rateLimitPerMinute: z
      .number()
      .int('O limite por minuto deve ser um número inteiro.')
      .min(1, 'O limite mínimo é 1 requisição por minuto.')
      .max(1000, 'O limite máximo é 1000 requisições por minuto.')
      .nullable()
      .optional(),
    expiresAt: futureExpirationSchema.nullable().optional(),
  })
  .strict();

export const revokePartnerApiKeySchema = z
  .object({
    reason: z
      .string()
      .trim()
      .min(3, 'Informe o motivo da revogação.')
      .max(300, 'O motivo deve ter no máximo 300 caracteres.'),
  })
  .strict();

export const rotatePartnerApiKeySchema = z
  .object({
    reason: z
      .string()
      .trim()
      .min(3, 'Informe o motivo da rotação.')
      .max(300, 'O motivo deve ter no máximo 300 caracteres.')
      .optional(),
    expiresAt: futureExpirationSchema.nullable().optional(),
  })
  .strict()
  .optional()
  .default({});

export const partnerExternalOrderIdParamSchema = z
  .string()
  .trim()
  .min(1, 'Informe o identificador externo do pedido.')
  .max(100, 'O identificador externo do pedido deve ter no máximo 100 caracteres.');

export const partnerIdempotencyKeySchema = z
  .string()
  .trim()
  .min(1, 'Idempotency-Key não pode ser vazia.')
  .max(128, 'Idempotency-Key deve ter no máximo 128 caracteres.');

export const partnerCustomerPaymentMethodValues = [
  'PREPAID',
  'CARD',
  'CASH',
  'PIX',
] as const;

export const partnerCustomerPaymentMethodSchema = z.enum(
  partnerCustomerPaymentMethodValues,
  { message: 'Forma de pagamento do destinatário inválida.' },
);

const partnerAddressBaseShape = {
  street: z.string().trim().min(1, 'Rua é obrigatória.'),
  number: z.string().trim().min(1, 'Número é obrigatório.'),
  complement: z
    .string()
    .trim()
    .max(120, 'Complemento deve ter no máximo 120 caracteres.')
    .optional(),
  city: z.string().trim().min(1, 'Cidade é obrigatória.'),
  state: z.string().trim().length(2, 'UF deve ter 2 letras.'),
  zip: z.string().trim().min(8, 'CEP inválido.').max(9, 'CEP inválido.'),
  referenceNote: z
    .string()
    .trim()
    .max(300, 'Ponto de referência deve ter no máximo 300 caracteres.')
    .optional(),
};

export const partnerReferenceAddressSchema = z
  .object(partnerAddressBaseShape)
  .strict();

/**
 * Endereço de entrega aceito pela Partner API no Modo A (`destinationKnownAtCreation: true`).
 * Rejeita estritamente `lat` e `lng`: o domínio utiliza apenas o endereço textual
 * enviado pelo parceiro e realiza a geocodificação pelo fluxo existente do Google Maps.
 */
export const partnerDropoffAddressSchema = z
  .object(partnerAddressBaseShape)
  .strict();

const partnerServiceTypeIdSchema = z.uuid('serviceTypeId deve ser um UUID válido.');

export const quotePartnerDeliverySchema = z.strictObject({
  externalOrderId: partnerExternalOrderIdParamSchema,
  serviceTypeId: partnerServiceTypeIdSchema.optional(),
  destinationKnownAtCreation: z.literal(true).optional(),
  dropoffAddress: partnerDropoffAddressSchema,
  requiresReturn: z.boolean().default(false),
  scheduledAt: partnerScheduledAtSchema.optional(),
});

export const createPartnerDeliverySchema = z
  .object({
    externalOrderId: partnerExternalOrderIdParamSchema,
    serviceTypeId: partnerServiceTypeIdSchema.optional(),
    quoteToken: z
      .string()
      .max(4096)
      .regex(/^q1\.[A-Za-z0-9_-]+$/, 'Cotação inválida.')
      .optional(),
    destinationKnownAtCreation: z.boolean().optional().default(true),
    dropoffAddress: partnerDropoffAddressSchema.optional(),
    referenceAddress: partnerReferenceAddressSchema.optional(),
    recipientName: z
      .string()
      .trim()
      .min(1, 'Nome do destinatário inválido.')
      .max(120, 'Nome do destinatário deve ter no máximo 120 caracteres.')
      .optional(),
    recipientPhone: z
      .string()
      .trim()
      .min(8, 'Telefone do destinatário deve ter no mínimo 8 caracteres.')
      .max(20, 'Telefone do destinatário deve ter no máximo 20 caracteres.')
      .optional(),
    externalOrderNumber: z
      .string()
      .trim()
      .min(1, 'Número externo do pedido inválido.')
      .max(80, 'Número externo do pedido deve ter no máximo 80 caracteres.')
      .optional(),
    driverNote: z
      .string()
      .trim()
      .min(1, 'Observação para o entregador inválida.')
      .max(500, 'Observação para o entregador deve ter no máximo 500 caracteres.')
      .optional(),
    customerPaymentMethod: partnerCustomerPaymentMethodSchema.optional(),
    requiresReturn: z.boolean().optional().default(false),
    urgent: z.boolean().optional().default(false),
    scheduledAt: partnerScheduledAtSchema.optional(),
  })
  .strict()
  .superRefine((data, context) => {
    if (data.quoteToken && !data.destinationKnownAtCreation) {
      context.addIssue({
        code: 'custom',
        path: ['quoteToken'],
        message: 'A cotação só pode ser confirmada no Modo A.',
      });
    }
    if (data.destinationKnownAtCreation && !data.dropoffAddress) {
      context.addIssue({
        code: 'custom',
        path: ['dropoffAddress'],
        message: 'Endereço de entrega é obrigatório quando o destino é conhecido na criação.',
      });
    }
    if (!data.destinationKnownAtCreation && data.dropoffAddress) {
      context.addIssue({
        code: 'custom',
        path: ['dropoffAddress'],
        message: 'Não informe endereço de entrega quando o destino é desconhecido na criação.',
      });
    }
    if (data.destinationKnownAtCreation && data.referenceAddress) {
      context.addIssue({
        code: 'custom',
        path: ['referenceAddress'],
        message: 'O endereço de referência só existe quando o destino é desconhecido na criação.',
      });
    }
  });

export const listPartnerDeliveriesQuerySchema = z
  .object({
    page: z.coerce
      .number()
      .int('A página deve ser um número inteiro.')
      .min(1, 'A página mínima é 1.')
      .default(1),
    pageSize: z.coerce
      .number()
      .int('O tamanho da página deve ser um número inteiro.')
      .min(1, 'O tamanho mínimo da página é 1.')
      .max(50, 'O tamanho máximo da página é 50.')
      .default(20),
    status: z
      .enum(deliveryStatusValues, {
        message: 'Status de entrega inválido.',
      })
      .optional(),
    externalOrderId: partnerExternalOrderIdParamSchema.optional(),
    from: z.iso
      .date({ message: 'Informe a data inicial no formato AAAA-MM-DD.' })
      .optional(),
    to: z.iso
      .date({ message: 'Informe a data final no formato AAAA-MM-DD.' })
      .optional(),
  })
  .strict()
  .refine((data) => !data.from || !data.to || data.from <= data.to, {
    message: 'A data inicial não pode ser posterior à data final.',
    path: ['from'],
  });

export const cancelPartnerDeliverySchema = z
  .object({
    reason: z
      .string()
      .trim()
      .min(3, 'O motivo do cancelamento deve ter no mínimo 3 caracteres.')
      .max(300, 'O motivo do cancelamento deve ter no máximo 300 caracteres.')
      .optional(),
  })
  .strict()
  .optional()
  .default({});

export type CreatePartnerApiKeyPayload = z.infer<typeof createPartnerApiKeySchema>;
export type RevokePartnerApiKeyPayload = z.infer<typeof revokePartnerApiKeySchema>;
export type RotatePartnerApiKeyPayload = z.infer<typeof rotatePartnerApiKeySchema>;
export type PartnerDropoffAddressPayload = z.infer<typeof partnerDropoffAddressSchema>;
export type PartnerReferenceAddressPayload = z.infer<typeof partnerReferenceAddressSchema>;
export type CreatePartnerDeliveryPayload = z.infer<typeof createPartnerDeliverySchema>;
export type QuotePartnerDeliveryPayload = z.infer<typeof quotePartnerDeliverySchema>;
export type ListPartnerDeliveriesQuery = z.infer<typeof listPartnerDeliveriesQuerySchema>;
export type CancelPartnerDeliveryPayload = z.infer<typeof cancelPartnerDeliverySchema>;
