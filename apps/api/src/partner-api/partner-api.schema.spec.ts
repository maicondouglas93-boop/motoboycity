import type {
  PartnerCredentialInfo,
  PartnerDeliveryAddress,
  PartnerDeliveryDriver,
  PartnerDeliveryListItem,
  PartnerDeliveryResponse,
  PartnerDeliveryStatusHistoryItem,
  PartnerDropoffAddressInput,
  PartnerReferenceAddressInput,
} from '@motoboycity/types';
import {
  cancelPartnerDeliverySchema,
  createPartnerApiKeySchema,
  createPartnerDeliverySchema,
  listPartnerDeliveriesQuerySchema,
  partnerExternalOrderIdParamSchema,
  partnerIdempotencyKeySchema,
  revokePartnerApiKeySchema,
  rotatePartnerApiKeySchema,
} from '@motoboycity/validation';

type ForbiddenKeyAbsent<T, K extends PropertyKey> = K extends keyof T ? never : true;

describe('Partner API Zod schemas e contratos', () => {
  const validDropoffAddress = {
    street: 'Rua Dr. Adjalme Botelho',
    number: '210',
    complement: 'Apto 201',
    city: 'Lajinha',
    state: 'MG',
    zip: '36980000',
    referenceNote: 'Próximo à praça',
  };

  it('valida criacao de chave e normaliza partnerSystem e scopes duplicados', () => {
    const parsed = createPartnerApiKeySchema.parse({
      name: 'Inovafarma Loja 1',
      partnerSystem: ' inovafarma ',
      scopes: ['deliveries:create', 'deliveries:read', 'deliveries:create'],
      defaultServiceTypeId: '550e8400-e29b-41d4-a716-446655440000',
      rateLimitPerMinute: 120,
    });

    expect(parsed).toEqual({
      name: 'Inovafarma Loja 1',
      partnerSystem: 'INOVAFARMA',
      scopes: ['deliveries:create', 'deliveries:read'],
      defaultServiceTypeId: '550e8400-e29b-41d4-a716-446655440000',
      rateLimitPerMinute: 120,
    });
  });

  it('rejeita campos extras por .strict()', () => {
    const result = createPartnerApiKeySchema.safeParse({
      name: 'Chave teste',
      partnerSystem: 'INOVAFARMA',
      scopes: ['deliveries:read'],
      extraField: 'nao-permitido',
    });

    expect(result.success).toBe(false);
  });

  it('rejeita expiracao no passado e motivo curto na revogacao', () => {
    const expired = createPartnerApiKeySchema.safeParse({
      name: 'Chave expirada',
      partnerSystem: 'INOVAFARMA',
      scopes: ['deliveries:read'],
      expiresAt: '2020-01-01T00:00:00.000Z',
    });
    expect(expired.success).toBe(false);

    const shortReason = revokePartnerApiKeySchema.safeParse({ reason: 'ab' });
    expect(shortReason.success).toBe(false);
  });

  it('aceita corpo vazio opcional na rotacao', () => {
    expect(rotatePartnerApiKeySchema.parse(undefined)).toEqual({});
    expect(rotatePartnerApiKeySchema.parse({ reason: 'Troca programada' })).toEqual({
      reason: 'Troca programada',
    });
  });

  describe('createPartnerDeliverySchema', () => {
    it('aceita Modo A válido apenas com endereço textual e agendamento futuro com offset', () => {
      const futureIso = new Date(Date.now() + 60 * 60 * 1000).toISOString();
      const parsed = createPartnerDeliverySchema.parse({
        externalOrderId: ' VENDA-2026-000145 ',
        dropoffAddress: validDropoffAddress,
        recipientName: 'Maria Oliveira',
        recipientPhone: '33999112233',
        customerPaymentMethod: 'CARD',
        requiresReturn: true,
        urgent: true,
        scheduledAt: futureIso,
      });

      expect(parsed).toMatchObject({
        externalOrderId: 'VENDA-2026-000145',
        destinationKnownAtCreation: true,
        dropoffAddress: validDropoffAddress,
        customerPaymentMethod: 'CARD',
        requiresReturn: true,
        urgent: true,
        scheduledAt: futureIso,
      });
    });

    it('rejeita Modo A sem dropoffAddress, com referenceAddress, com lat/lng enviados pelo ERP ou scheduledAt inválido', () => {
      expect(
        createPartnerDeliverySchema.safeParse({
          externalOrderId: 'VENDA-1',
        }).success,
      ).toBe(false);

      expect(
        createPartnerDeliverySchema.safeParse({
          externalOrderId: 'VENDA-2',
          destinationKnownAtCreation: true,
          dropoffAddress: validDropoffAddress,
          referenceAddress: validDropoffAddress,
        }).success,
      ).toBe(false);

      expect(
        createPartnerDeliverySchema.safeParse({
          externalOrderId: 'VENDA-3',
          dropoffAddress: { ...validDropoffAddress, lat: -20.15 },
        }).success,
      ).toBe(false);

      expect(
        createPartnerDeliverySchema.safeParse({
          externalOrderId: 'VENDA-3B',
          dropoffAddress: { ...validDropoffAddress, lat: -20.1501, lng: -41.6222 },
        }).success,
      ).toBe(false);

      expect(
        createPartnerDeliverySchema.safeParse({
          externalOrderId: 'VENDA-4',
          dropoffAddress: validDropoffAddress,
          scheduledAt: 'data-inválida',
        }).success,
      ).toBe(false);

      expect(
        createPartnerDeliverySchema.safeParse({
          externalOrderId: 'VENDA-5',
          dropoffAddress: validDropoffAddress,
          scheduledAt: '2099-01-01T10:00:00',
        }).success,
      ).toBe(false);

      expect(
        createPartnerDeliverySchema.safeParse({
          externalOrderId: 'VENDA-6',
          dropoffAddress: validDropoffAddress,
          customerPaymentMethod: 'BOLETO',
        }).success,
      ).toBe(false);
    });

    it('aceita data passada com fuso no schema para permitir a consulta de replay', () => {
      expect(
        createPartnerDeliverySchema.safeParse({
          externalOrderId: 'VENDA-ANTIGA',
          dropoffAddress: validDropoffAddress,
          scheduledAt: '2020-01-01T10:00:00-03:00',
        }).success,
      ).toBe(true);
    });

    it('aceita Modo B sem endereço e com referenceAddress textual, mas rejeita dropoffAddress e lat/lng em referenceAddress', () => {
      const noAddress = createPartnerDeliverySchema.parse({
        externalOrderId: 'VENDA-MODOB-1',
        destinationKnownAtCreation: false,
      });
      expect(noAddress.destinationKnownAtCreation).toBe(false);
      expect(noAddress.requiresReturn).toBe(false);
      expect(noAddress.dropoffAddress).toBeUndefined();

      const withReference = createPartnerDeliverySchema.parse({
        externalOrderId: 'VENDA-MODOB-2',
        destinationKnownAtCreation: false,
        referenceAddress: validDropoffAddress,
        requiresReturn: true,
      });
      expect(withReference.referenceAddress?.street).toBe('Rua Dr. Adjalme Botelho');
      expect(withReference.requiresReturn).toBe(true);

      expect(
        createPartnerDeliverySchema.safeParse({
          externalOrderId: 'VENDA-MODOB-3',
          destinationKnownAtCreation: false,
          dropoffAddress: validDropoffAddress,
        }).success,
      ).toBe(false);

      const gpsInReference = createPartnerDeliverySchema.safeParse({
        externalOrderId: 'VENDA-MODOB-4',
        destinationKnownAtCreation: false,
        referenceAddress: {
          ...validDropoffAddress,
          lat: -20.15,
          lng: -41.62,
        },
      });
      expect(gpsInReference.success).toBe(false);
    });

    it('rejeita campos financeiros ou internos proibidos no payload de criação', () => {
      const forbiddenPayloads = [
        { companyId: '550e8400-e29b-41d4-a716-446655440000' },
        { integrationId: '550e8400-e29b-41d4-a716-446655440000' },
        { batchId: '550e8400-e29b-41d4-a716-446655440000' },
        { paymentMethod: 'BILLED' },
        { totalValue: 15 },
        { driverValue: 12 },
        { platformValue: 3 },
        { returnValue: 4 },
        { surchargeValue: 2 },
        { cashToReturn: 10 },
      ];

      for (const extra of forbiddenPayloads) {
        const res = createPartnerDeliverySchema.safeParse({
          externalOrderId: 'VENDA-STRICT',
          dropoffAddress: validDropoffAddress,
          ...extra,
        });
        expect(res.success).toBe(false);
      }
    });
  });

  describe('listPartnerDeliveriesQuerySchema, cancelPartnerDeliverySchema e parâmetros', () => {
    it('valida filtros e paginação na listagem e rejeita campos extras ou intervalo inválido', () => {
      const defaults = listPartnerDeliveriesQuerySchema.parse({});
      expect(defaults).toEqual({ page: 1, pageSize: 20 });

      const filtered = listPartnerDeliveriesQuerySchema.parse({
        page: '2',
        pageSize: '30',
        status: 'AWAITING_DRIVER',
        externalOrderId: ' VENDA-123 ',
        from: '2026-12-01',
        to: '2026-12-05',
      });
      expect(filtered).toEqual({
        page: 2,
        pageSize: 30,
        status: 'AWAITING_DRIVER',
        externalOrderId: 'VENDA-123',
        from: '2026-12-01',
        to: '2026-12-05',
      });

      expect(listPartnerDeliveriesQuerySchema.safeParse({ pageSize: 51 }).success).toBe(false);
      expect(listPartnerDeliveriesQuerySchema.safeParse({ page: 0 }).success).toBe(false);
      expect(
        listPartnerDeliveriesQuerySchema.safeParse({ from: '2026-02-31' }).success,
      ).toBe(false);
      expect(
        listPartnerDeliveriesQuerySchema.safeParse({
          from: '2026-12-10',
          to: '2026-12-05',
        }).success,
      ).toBe(false);
      expect(
        listPartnerDeliveriesQuerySchema.safeParse({
          companyId: '550e8400-e29b-41d4-a716-446655440000',
        }).success,
      ).toBe(false);
      expect(
        listPartnerDeliveriesQuerySchema.safeParse({
          partnerSystem: 'OUTRO_ERP',
        }).success,
      ).toBe(false);
    });

    it('valida cancelamento opcional e rejeita razão curta ou campos extras', () => {
      expect(cancelPartnerDeliverySchema.parse(undefined)).toEqual({});
      expect(cancelPartnerDeliverySchema.parse({})).toEqual({});
      expect(
        cancelPartnerDeliverySchema.parse({ reason: ' Cliente desistiu do pedido ' }),
      ).toEqual({ reason: 'Cliente desistiu do pedido' });

      expect(cancelPartnerDeliverySchema.safeParse({ reason: 'oi' }).success).toBe(false);
      expect(cancelPartnerDeliverySchema.safeParse({ extra: true }).success).toBe(false);
    });

    it('valida parâmetro externalOrderId e header Idempotency-Key', () => {
      expect(partnerExternalOrderIdParamSchema.parse(' VENDA-01 ')).toBe('VENDA-01');
      expect(partnerExternalOrderIdParamSchema.safeParse('').success).toBe(false);
      expect(partnerExternalOrderIdParamSchema.safeParse('a'.repeat(101)).success).toBe(false);

      expect(partnerIdempotencyKeySchema.parse(' idem-123 ')).toBe('idem-123');
      expect(partnerIdempotencyKeySchema.safeParse('').success).toBe(false);
      expect(partnerIdempotencyKeySchema.safeParse('k'.repeat(129)).success).toBe(false);
    });
  });

  it('assegura estaticamente que contratos compartilhados omitem campos sensíveis e internos', () => {
    const typeChecks: [
      ForbiddenKeyAbsent<PartnerDeliveryAddress, 'lat'>,
      ForbiddenKeyAbsent<PartnerDeliveryAddress, 'lng'>,
      ForbiddenKeyAbsent<PartnerDeliveryAddress, 'type'>,
      ForbiddenKeyAbsent<PartnerDeliveryDriver, 'id'>,
      ForbiddenKeyAbsent<PartnerDeliveryDriver, 'phone'>,
      ForbiddenKeyAbsent<PartnerDeliveryDriver, 'email'>,
      ForbiddenKeyAbsent<PartnerDeliveryDriver, 'cpf'>,
      ForbiddenKeyAbsent<PartnerDeliveryStatusHistoryItem, 'note'>,
      ForbiddenKeyAbsent<PartnerDeliveryStatusHistoryItem, 'changedBy'>,
      ForbiddenKeyAbsent<PartnerDeliveryListItem, 'driver'>,
      ForbiddenKeyAbsent<PartnerDeliveryListItem, 'recipientPhone'>,
      ForbiddenKeyAbsent<PartnerDeliveryListItem, 'driverNote'>,
      ForbiddenKeyAbsent<PartnerDeliveryListItem, 'pickupAddress'>,
      ForbiddenKeyAbsent<PartnerDeliveryListItem, 'driverValue'>,
      ForbiddenKeyAbsent<PartnerDeliveryListItem, 'platformValue'>,
      ForbiddenKeyAbsent<PartnerDeliveryListItem, 'integrationId'>,
      ForbiddenKeyAbsent<PartnerDeliveryListItem, 'batchId'>,
      ForbiddenKeyAbsent<PartnerDeliveryResponse, 'driverValue'>,
      ForbiddenKeyAbsent<PartnerDeliveryResponse, 'platformValue'>,
      ForbiddenKeyAbsent<PartnerDeliveryResponse, 'integrationId'>,
      ForbiddenKeyAbsent<PartnerDeliveryResponse, 'batchId'>,
      ForbiddenKeyAbsent<PartnerCredentialInfo, 'apiKey'>,
      ForbiddenKeyAbsent<PartnerCredentialInfo, 'keyHash'>,
      ForbiddenKeyAbsent<PartnerCredentialInfo, 'companyRegionId'>,
      ForbiddenKeyAbsent<PartnerDropoffAddressInput, 'lat'>,
      ForbiddenKeyAbsent<PartnerDropoffAddressInput, 'lng'>,
      ForbiddenKeyAbsent<PartnerReferenceAddressInput, 'lat'>,
      ForbiddenKeyAbsent<PartnerReferenceAddressInput, 'lng'>,
    ] = [
      true,
      true,
      true,
      true,
      true,
      true,
      true,
      true,
      true,
      true,
      true,
      true,
      true,
      true,
      true,
      true,
      true,
      true,
      true,
      true,
      true,
      true,
      true,
      true,
      true,
      true,
      true,
      true,
    ];

    expect(typeChecks.every(Boolean)).toBe(true);
  });
});
