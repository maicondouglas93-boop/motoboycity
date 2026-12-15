import {
  ConflictException,
  ForbiddenException,
  HttpStatus,
  NotFoundException,
  ServiceUnavailableException,
  UnprocessableEntityException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PartnerApiException } from './partner-api.exception';
import { canonicalJsonStringify, computePartnerCreateRequestHash } from './partner-api-request-hash';
import { createPartnerDeliverySchema } from '@motoboycity/validation';
import type { AuthenticatedPartnerContext } from './partner-api.types';
import { PartnerDeliveriesService } from './partner-deliveries.service';
import { PartnerQuoteTokenService } from './partner-quote-token.service';
import type { CompanyDeliveryDetail, DeliveriesService } from '../deliveries/deliveries.service';
import type { PrismaService } from '../prisma/prisma.service';

describe('PartnerApiRequestHash e PartnerDeliveriesService', () => {
  const basePartner: AuthenticatedPartnerContext = {
    apiKeyId: 'key-1',
    keyPrefix: 'mbc_live_11223344',
    companyId: 'company-1',
    companyTradeName: 'Farmacia Exemplo Ltda',
    companyRegionId: 'region-1',
    partnerSystem: 'INOVAFARMA',
    scopes: ['deliveries:create', 'deliveries:read', 'deliveries:cancel'],
    defaultServiceTypeId: '550e8400-e29b-41d4-a716-446655440000',
    rateLimitPerMinute: 60,
  };

  const anotherKeySameSystem: AuthenticatedPartnerContext = {
    ...basePartner,
    apiKeyId: 'key-2',
    keyPrefix: 'mbc_live_55667788',
  };

  const validAddress = {
    street: 'Rua Dr. Adjalme Botelho',
    number: '210',
    complement: 'Apto 201',
    city: 'Lajinha',
    state: 'MG',
    zip: '36980000',
    referenceNote: 'Próximo à praça',
  };

  function makeCompanyDetail(
    overrides: Partial<CompanyDeliveryDetail> = {},
  ): CompanyDeliveryDetail {
    return {
      id: 'del-1',
      displayNumber: 1042,
      companyId: 'company-1',
      companyName: 'Farmacia Exemplo Ltda',
      batchId: 'batch-interno-oculto',
      serviceTypeId: '550e8400-e29b-41d4-a716-446655440000',
      serviceTypeName: 'Motoboy',
      status: 'AWAITING_DRIVER',
      destinationKnownAtCreation: true,
      distanceKm: 2.45,
      totalValue: 14.5,
      driverValue: 11.6,
      platformValue: 2.9,
      requiresReturn: true,
      returnValue: 4,
      cashToReturn: null,
      paymentMethod: 'BILLED',
      recipientName: 'Maria Oliveira',
      recipientPhone: '33999112233',
      externalOrderNumber: 'VENDA-1',
      driverNote: 'Levar maquininha',
      customerPaymentMethod: 'CARD',
      urgent: false,
      requiresDeliveryProof: false,
      requiresCollectionRecipient: false,
      pickupSurchargeChargedToDriver: false,
      surchargeLabel: null,
      surchargeValue: null,
      statusChangedAt: '2026-12-05T14:20:00.000Z',
      pickupDeadlineAt: '2026-12-05T14:35:00.000Z',
      scheduledAt: null,
      createdAt: '2026-12-05T14:20:00.000Z',
      failureReason: null,
      addresses: [
        {
          type: 'PICKUP',
          street: 'Av. Presidente Vargas',
          number: '100',
          complement: 'Loja 1',
          city: 'Lajinha',
          state: 'MG',
          zip: '36980000',
          lat: -20.1501,
          lng: -41.6222,
          referenceNote: null,
        },
        {
          type: 'DROPOFF',
          street: validAddress.street,
          number: validAddress.number,
          complement: validAddress.complement,
          city: validAddress.city,
          state: validAddress.state,
          zip: validAddress.zip,
          lat: -20.1555,
          lng: -41.6333,
          referenceNote: validAddress.referenceNote,
        },
      ],
      driver: {
        id: 'driver-internal-id',
        name: 'Carlos Entregador',
        email: 'carlos@motoboy.local',
        phone: '33988776655',
      },
      invoice: {
        id: 'inv-1',
        number: 'FAT-01',
        status: 'PENDING',
      },
      statusHistory: [
        {
          fromStatus: null,
          toStatus: 'AWAITING_DRIVER',
          changedAt: '2026-12-05T14:20:00.000Z',
          changedBy: { id: 'admin-1', name: 'Operador Interno' },
          note: 'GPS -20.155500,-41.633300 nota interna confidencial',
        },
      ],
      ...overrides,
    };
  }

  let service: PartnerDeliveriesService;
  let prisma: {
    partnerDeliveryLink: { findMany: jest.Mock; findFirst: jest.Mock };
    delivery: { findMany: jest.Mock; count: jest.Mock };
  };
  let deliveriesService: {
    createFromPartner: jest.Mock;
    detailForCompany: jest.Mock;
    cancelFromPartner: jest.Mock;
  };

  beforeEach(() => {
    prisma = {
      partnerDeliveryLink: {
        findMany: jest.fn().mockResolvedValue([]),
        findFirst: jest.fn(),
      },
      delivery: {
        findMany: jest.fn().mockResolvedValue([]),
        count: jest.fn().mockResolvedValue(0),
      },
    };
    deliveriesService = {
      createFromPartner: jest.fn(),
      detailForCompany: jest.fn(),
      cancelFromPartner: jest.fn(),
    };

    service = new PartnerDeliveriesService(
      prisma as unknown as PrismaService,
      deliveriesService as unknown as DeliveriesService,
      new PartnerQuoteTokenService(new ConfigService({ JWT_SECRET: 'quote-unit-test-secret' })),
    );
  });

  describe('computePartnerCreateRequestHash', () => {
    it('gera hash SHA-256 determinístico independente da ordem das propriedades, fuso equivalente ou ausência vs null', () => {
      const hashA = computePartnerCreateRequestHash({
        externalOrderId: 'VENDA-100',
        serviceTypeId: '550e8400-e29b-41d4-a716-446655440000',
        destinationKnownAtCreation: true,
        dropoffAddress: {
          street: 'Rua A',
          number: '10',
          city: 'Lajinha',
          state: 'MG',
          zip: '36980000',
        },
        requiresReturn: false,
        urgent: false,
        scheduledAt: '2026-12-06T12:00:00.000Z',
      });

      const hashB = computePartnerCreateRequestHash({
        urgent: false,
        requiresReturn: false,
        scheduledAt: '2026-12-06T09:00:00-03:00',
        recipientName: undefined,
        recipientPhone: null,
        driverNote: '   ',
        dropoffAddress: {
          zip: '36980000',
          state: 'MG',
          city: 'Lajinha',
          complement: undefined,
          number: '10',
          street: 'Rua A',
        },
        destinationKnownAtCreation: true,
        serviceTypeId: '550e8400-e29b-41d4-a716-446655440000',
        externalOrderId: ' VENDA-100 ',
      });

      expect(hashA).toMatch(/^[0-9a-f]{64}$/);
      expect(hashA).toBe(hashB);
    });

    it('ignora propriedades extras lat/lng mesmo se injetadas em runtime', () => {
      const clean = computePartnerCreateRequestHash({
        externalOrderId: 'VENDA-101',
        serviceTypeId: 'st-1',
        destinationKnownAtCreation: true,
        dropoffAddress: { ...validAddress },
        requiresReturn: false,
        urgent: false,
      });
      const withExtraCoords = computePartnerCreateRequestHash({
        externalOrderId: 'VENDA-101',
        serviceTypeId: 'st-1',
        destinationKnownAtCreation: true,
        dropoffAddress: {
          ...validAddress,
          lat: -20.1,
          lng: -41.6,
        } as unknown as typeof validAddress,
        requiresReturn: false,
        urgent: false,
      });

      expect(clean).toBe(withExtraCoords);
    });

    it('reflete a semântica do Zod/serviço: diferencia true vs false, numéricos rejeitados no DTO, empty string vs preenchido em complement/referenceNote e externalOrderNumber omitido vs explícito', () => {
      const futureA = new Date(Date.now() + 2 * 60 * 60 * 1000).toISOString();
      const dt = new Date(futureA);
      const offsetTime = new Date(dt.getTime() - 3 * 60 * 60 * 1000)
        .toISOString()
        .replace('Z', '-03:00');

      // Mesmo instante em fusos diferentes gera mesmo hash após canonicalização UTC.
      const base = {
        externalOrderId: 'VENDA-33',
        serviceTypeId: '550e8400-e29b-41d4-a716-446655440000',
        destinationKnownAtCreation: true,
        dropoffAddress: { ...validAddress },
        requiresReturn: false,
        urgent: false,
        scheduledAt: futureA,
      };
      expect(computePartnerCreateRequestHash(base)).toBe(
        computePartnerCreateRequestHash({ ...base, scheduledAt: offsetTime }),
      );

      // Booleanos distintos produzem hashes distintos.
      expect(computePartnerCreateRequestHash({ ...base, urgent: false })).not.toBe(
        computePartnerCreateRequestHash({ ...base, urgent: true }),
      );
      expect(computePartnerCreateRequestHash({ ...base, requiresReturn: false })).not.toBe(
        computePartnerCreateRequestHash({ ...base, requiresReturn: true }),
      );

      // externalOrderNumber omitido não é igual a explicitamente igual ao externalOrderId (conservador: não mescla requisições distintas).
      expect(computePartnerCreateRequestHash(base)).not.toBe(
        computePartnerCreateRequestHash({ ...base, externalOrderNumber: 'VENDA-33' }),
      );

      // Strings vazias em complement/referenceNote normalizam para null (semelhante a omitido),
      // enquanto em campos com min(1) ou null em opcionais são bloqueadas na fronteira Zod (HTTP 400).
      const hashEmptyComplement = computePartnerCreateRequestHash({
        ...base,
        dropoffAddress: { ...validAddress, complement: '   ', referenceNote: '' },
      });
      const hashOmittedComplement = computePartnerCreateRequestHash({
        ...base,
        dropoffAddress: {
          street: validAddress.street,
          number: validAddress.number,
          city: validAddress.city,
          state: validAddress.state,
          zip: validAddress.zip,
        },
      });
      expect(hashEmptyComplement).toBe(hashOmittedComplement);

      // Valida coerência com createPartnerDeliverySchema: null, strings vazias em campos nomeados e numéricos proibidos não passam pelo DTO HTTP.
      expect(
        createPartnerDeliverySchema.safeParse({
          ...base,
          recipientName: null,
        }).success,
      ).toBe(false);
      expect(
        createPartnerDeliverySchema.safeParse({
          ...base,
          recipientName: '',
        }).success,
      ).toBe(false);
      expect(
        createPartnerDeliverySchema.safeParse({
          ...base,
          driverNote: null,
        }).success,
      ).toBe(false);
      expect(
        createPartnerDeliverySchema.safeParse({
          ...base,
          recipientName: 12345,
        }).success,
      ).toBe(false);
      expect(
        createPartnerDeliverySchema.safeParse({
          ...base,
          dropoffAddress: { ...validAddress, number: 210 },
        }).success,
      ).toBe(false);

      // Valores numéricos/booleanos preservam tipo distinto no canonicalJsonStringify (não confundir 1 com "1" ou true).
      expect(canonicalJsonStringify({ b: 1, a: true })).toBe('{"a":true,"b":1}');
      expect(canonicalJsonStringify({ a: true, b: '1' })).not.toBe(
        canonicalJsonStringify({ a: true, b: 1 }),
      );
    });
  });

  describe('create', () => {
    const modeAPayload = {
      externalOrderId: 'VENDA-1',
      destinationKnownAtCreation: true,
      dropoffAddress: validAddress,
      recipientName: 'Maria Oliveira',
      recipientPhone: '33999112233',
      customerPaymentMethod: 'CARD' as const,
      requiresReturn: true,
      urgent: false,
    };

    it('cria entrega no Modo A usando defaultServiceTypeId quando omitido e projeta resposta sanitizada', async () => {
      deliveriesService.createFromPartner.mockResolvedValue(makeCompanyDetail());

      const res = await service.create(basePartner, modeAPayload, 'idem-1');

      expect(res.replayed).toBe(false);
      expect(deliveriesService.createFromPartner).toHaveBeenCalledWith(
        expect.objectContaining({
          companyId: 'company-1',
          partnerApiKeyId: 'key-1',
          partnerSystem: 'INOVAFARMA',
          externalOrderId: 'VENDA-1',
          idempotencyKey: 'idem-1',
          serviceTypeId: basePartner.defaultServiceTypeId,
          destinationKnownAtCreation: true,
        }),
      );

      expect(res.delivery.pricingStatus).toBe('CALCULATED');
      expect(res.delivery.driver).toEqual({ name: 'Carlos Entregador' });
      expect(res.delivery.statusHistory).toEqual([
        {
          fromStatus: null,
          toStatus: 'AWAITING_DRIVER',
          changedAt: '2026-12-05T14:20:00.000Z',
        },
      ]);

      const raw = res.delivery as unknown as Record<string, unknown>;
      expect(raw['driverValue']).toBeUndefined();
      expect(raw['platformValue']).toBeUndefined();
      expect(raw['batchId']).toBeUndefined();
      expect(raw['integrationId']).toBeUndefined();
      expect(raw['financialAdjustment']).toBeUndefined();
      expect(raw['invoice']).toBeUndefined();
      expect(
        (res.delivery.driver as unknown as Record<string, unknown>)['id'],
      ).toBeUndefined();
      expect(
        (res.delivery.driver as unknown as Record<string, unknown>)['phone'],
      ).toBeUndefined();
      expect(
        (res.delivery.driver as unknown as Record<string, unknown>)['email'],
      ).toBeUndefined();
      expect(
        (res.delivery.pickupAddress as unknown as Record<string, unknown>)['lat'],
      ).toBeUndefined();
      expect(
        (res.delivery.dropoffAddress as unknown as Record<string, unknown>)['lng'],
      ).toBeUndefined();
      expect(
        (res.delivery.statusHistory[0] as unknown as Record<string, unknown>)['note'],
      ).toBeUndefined();
      expect(
        (res.delivery.statusHistory[0] as unknown as Record<string, unknown>)['changedBy'],
      ).toBeUndefined();
    });

    it('cria entrega no Modo B sem Idempotency-Key com pricingStatus PENDING_DELIVERY', async () => {
      deliveriesService.createFromPartner.mockResolvedValue(
        makeCompanyDetail({
          destinationKnownAtCreation: false,
          distanceKm: null,
          totalValue: null,
          driverValue: null,
          platformValue: null,
          returnValue: null,
          driver: null,
        }),
      );

      const res = await service.create(
        basePartner,
        {
          externalOrderId: 'VENDA-MODOB',
          destinationKnownAtCreation: false,
          requiresReturn: false,
          urgent: false,
        },
        undefined,
      );

      expect(res.replayed).toBe(false);
      expect(res.delivery.pricingStatus).toBe('PENDING_DELIVERY');
      expect(deliveriesService.createFromPartner).toHaveBeenCalledWith(
        expect.objectContaining({ idempotencyKey: null }),
      );
    });

    it('executa replay idempotente com mesmo hash mesmo usando outra chave do mesmo partnerSystem sem recriar nem redisparar', async () => {
      const expectedHash = computePartnerCreateRequestHash({
        ...modeAPayload,
        serviceTypeId: basePartner.defaultServiceTypeId!,
      });

      prisma.partnerDeliveryLink.findMany.mockResolvedValue([
        {
          deliveryId: 'del-existing',
          partnerSystem: 'INOVAFARMA',
          externalOrderId: 'VENDA-1',
          idempotencyKey: 'idem-1',
          requestHash: expectedHash,
        },
      ]);
      deliveriesService.detailForCompany.mockResolvedValue(
        makeCompanyDetail({ id: 'del-existing' }),
      );

      const res = await service.create(anotherKeySameSystem, modeAPayload, 'idem-1');

      expect(res.replayed).toBe(true);
      expect(res.delivery.id).toBe('del-existing');
      expect(deliveriesService.createFromPartner).not.toHaveBeenCalled();
      expect(prisma.partnerDeliveryLink.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: {
            companyId: 'company-1',
            partnerSystem: 'INOVAFARMA',
            OR: [{ externalOrderId: 'VENDA-1' }, { idempotencyKey: 'idem-1' }],
          },
        }),
      );
    });

    it('rejeita mesmo externalOrderId com conteúdo diferente (inclusive após cancelamento) e Idempotency-Key reutilizada com 409', async () => {
      prisma.partnerDeliveryLink.findMany.mockResolvedValueOnce([
        {
          deliveryId: 'del-cancelled',
          partnerSystem: 'INOVAFARMA',
          externalOrderId: 'VENDA-1',
          idempotencyKey: 'idem-1',
          requestHash: 'hash-diferente',
        },
      ]);

      await expect(service.create(basePartner, modeAPayload, 'idem-novo')).rejects.toMatchObject({
        code: 'EXTERNAL_ORDER_CONFLICT',
        status: HttpStatus.CONFLICT,
      });

      prisma.partnerDeliveryLink.findMany.mockResolvedValueOnce([
        {
          deliveryId: 'del-outra',
          partnerSystem: 'INOVAFARMA',
          externalOrderId: 'OUTRO-PEDIDO',
          idempotencyKey: 'idem-reutilizada',
          requestHash: 'hash-outra',
        },
      ]);

      await expect(
        service.create(basePartner, modeAPayload, 'idem-reutilizada'),
      ).rejects.toMatchObject({
        code: 'IDEMPOTENCY_KEY_REUSED',
        status: HttpStatus.CONFLICT,
      });
      expect(deliveriesService.createFromPartner).not.toHaveBeenCalled();
    });

    it('recupera corrida P2002 filtrando obrigatoriamente por companyId e partnerSystem sem duplicar entrega', async () => {
      const expectedHash = computePartnerCreateRequestHash({
        ...modeAPayload,
        serviceTypeId: basePartner.defaultServiceTypeId!,
      });

      prisma.partnerDeliveryLink.findMany
        .mockResolvedValueOnce([])
        .mockResolvedValueOnce([
          {
            deliveryId: 'del-winner',
            partnerSystem: 'INOVAFARMA',
            externalOrderId: 'VENDA-1',
            idempotencyKey: 'idem-race',
            requestHash: expectedHash,
          },
        ]);
      deliveriesService.createFromPartner.mockRejectedValueOnce({ code: 'P2002' });
      deliveriesService.detailForCompany.mockResolvedValueOnce(
        makeCompanyDetail({ id: 'del-winner' }),
      );

      const res = await service.create(basePartner, modeAPayload, 'idem-race');

      expect(res.replayed).toBe(true);
      expect(res.delivery.id).toBe('del-winner');
      expect(prisma.partnerDeliveryLink.findMany).toHaveBeenNthCalledWith(
        2,
        expect.objectContaining({
          where: {
            companyId: 'company-1',
            partnerSystem: 'INOVAFARMA',
            OR: [{ externalOrderId: 'VENDA-1' }, { idempotencyKey: 'idem-race' }],
          },
        }),
      );

      prisma.partnerDeliveryLink.findMany
        .mockResolvedValueOnce([])
        .mockResolvedValueOnce([
          {
            deliveryId: 'del-winner',
            partnerSystem: 'INOVAFARMA',
            externalOrderId: 'VENDA-1',
            idempotencyKey: 'idem-race',
            requestHash: 'outro-hash',
          },
        ]);
      deliveriesService.createFromPartner.mockRejectedValueOnce({ code: 'P2002' });

      await expect(service.create(basePartner, modeAPayload, 'idem-race')).rejects.toMatchObject({
        code: 'IDEMPOTENCY_KEY_REUSED',
        status: HttpStatus.CONFLICT,
      });
    });

    it('rejeita ausência de serviceTypeId, header Idempotency-Key inválido e traduz erros de domínio e internos com segurança', async () => {
      await expect(
        service.create({ ...basePartner, defaultServiceTypeId: null }, modeAPayload, undefined),
      ).rejects.toMatchObject({
        code: 'SERVICE_TYPE_UNAVAILABLE',
        status: HttpStatus.UNPROCESSABLE_ENTITY,
      });

      await expect(service.create(basePartner, modeAPayload, '   ')).rejects.toMatchObject({
        code: 'VALIDATION_ERROR',
        status: HttpStatus.BAD_REQUEST,
      });

      const mappedCases: Array<{
        err: unknown;
        code: string;
        status: number;
      }> = [
        {
          err: new UnprocessableEntityException('A modalidade de entrega selecionada não existe ou está inativa.'),
          code: 'SERVICE_TYPE_UNAVAILABLE',
          status: 422,
        },
        {
          err: new UnprocessableEntityException({ message: 'Sem retorno', code: 'RETURN_NOT_SUPPORTED' }),
          code: 'RETURN_NOT_SUPPORTED',
          status: 422,
        },
        {
          err: new NotFoundException('Nenhuma tabela de preços ativa para esta empresa ou para sua região.'),
          code: 'PRICING_NOT_CONFIGURED',
          status: 422,
        },
        {
          err: new ConflictException('A empresa ainda não tem um endereço de coleta cadastrado.'),
          code: 'PICKUP_ADDRESS_NOT_CONFIGURED',
          status: 422,
        },
        {
          err: new ConflictException('O tempo de resposta do despacho ainda não foi configurado pelo admin.'),
          code: 'DISPATCH_NOT_CONFIGURED',
          status: 422,
        },
        {
          err: new ServiceUnavailableException({ message: 'Sem rota', code: 'DELIVERY_ROUTE_NOT_FOUND' }),
          code: 'UNROUTABLE_ADDRESS',
          status: 422,
        },
        {
          err: new ConflictException('Os atendimentos estão encerrados no momento.'),
          code: 'SERVICE_CLOSED',
          status: 409,
        },
        {
          err: new ServiceUnavailableException('Não foi possível calcular a distância deste pedido agora.'),
          code: 'MAPS_UNAVAILABLE',
          status: 503,
        },
        {
          err: new ForbiddenException('A empresa está suspensa.'),
          code: 'COMPANY_NOT_ACTIVE',
          status: 403,
        },
      ];

      for (const testCase of mappedCases) {
        deliveriesService.createFromPartner.mockRejectedValueOnce(testCase.err);
        await expect(service.create(basePartner, modeAPayload, undefined)).rejects.toMatchObject({
          code: testCase.code,
        });
      }

      deliveriesService.createFromPartner.mockRejectedValueOnce(
        new Error('SELECT * FROM secret_table failed'),
      );
      try {
        await service.create(basePartner, modeAPayload, undefined);
        fail('Deveria lançar PartnerApiException 500');
      } catch (err) {
        expect(err).toBeInstanceOf(PartnerApiException);
        expect((err as PartnerApiException).code).toBe('INTERNAL_ERROR');
        expect((err as PartnerApiException).getStatus()).toBe(500);
        expect((err as PartnerApiException).message).not.toContain('secret_table');
      }
    });
  });

  describe('consultas e isolamento', () => {
    it('lista entregas diretamente no banco respeitando companyId, partnerSystem, filtros, paginação e sanitização', async () => {
      prisma.delivery.findMany.mockResolvedValue([
        {
          id: 'del-list-1',
          displayNumber: 55,
          externalOrderNumber: 'PED-55',
          status: 'AWAITING_DRIVER',
          serviceTypeId: 'st-1',
          serviceType: { id: 'st-1', name: 'Motoboy' },
          destinationKnownAtCreation: true,
          distanceKm: { toString: () => '3.20' },
          totalValue: { toString: () => '11.50' },
          returnValue: null,
          surchargeLabel: null,
          surchargeValue: null,
          paymentMethod: 'BILLED',
          requiresReturn: false,
          urgent: true,
          recipientName: 'João',
          customerPaymentMethod: 'PIX',
          scheduledAt: null,
          statusChangedAt: new Date('2026-12-05T12:00:00.000Z'),
          createdAt: new Date('2026-12-05T12:00:00.000Z'),
          partnerDeliveryLink: {
            externalOrderId: 'EXT-55',
            partnerSystem: 'INOVAFARMA',
          },
        },
      ]);
      prisma.delivery.count.mockResolvedValue(1);

      const list = await service.list(anotherKeySameSystem, {
        page: 2,
        pageSize: 10,
        status: 'AWAITING_DRIVER',
        externalOrderId: 'EXT-55',
        from: '2026-12-01',
        to: '2026-12-05',
      });

      expect(prisma.delivery.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: {
            companyId: 'company-1',
            integrationId: null,
            partnerDeliveryLink: {
              is: {
                companyId: 'company-1',
                partnerSystem: 'INOVAFARMA',
                externalOrderId: 'EXT-55',
              },
            },
            status: 'AWAITING_DRIVER',
            createdAt: {
              gte: expect.any(Date),
              lte: expect.any(Date),
            },
          },
          skip: 10,
          take: 10,
        }),
      );

      expect(list.total).toBe(1);
      expect(list.items[0]?.pricingStatus).toBe('CALCULATED');
      const rawItem = list.items[0] as unknown as Record<string, unknown>;
      expect(rawItem['driver']).toBeUndefined();
      expect(rawItem['recipientPhone']).toBeUndefined();
      expect(rawItem['driverNote']).toBeUndefined();
      expect(rawItem['pickupAddress']).toBeUndefined();
      expect(rawItem['driverValue']).toBeUndefined();
      expect(rawItem['platformValue']).toBeUndefined();
      expect(rawItem['batchId']).toBeUndefined();
    });

    it('retorna 404 uniforme quando entrega pertence a outra empresa, outro partnerSystem, pedido manual ou Aiqfome', async () => {
      prisma.partnerDeliveryLink.findFirst.mockResolvedValue(null);

      await expect(service.getById(basePartner, 'del-manual-ou-outro-erp')).rejects.toMatchObject({
        code: 'DELIVERY_NOT_FOUND',
        status: HttpStatus.NOT_FOUND,
      });
      expect(deliveriesService.detailForCompany).not.toHaveBeenCalled();

      await expect(
        service.getByExternalOrderId(basePartner, 'VENDA-OUTRO-SISTEMA'),
      ).rejects.toMatchObject({
        code: 'DELIVERY_NOT_FOUND',
        status: HttpStatus.NOT_FOUND,
      });
    });

    it('consulta por ID e por externalOrderId exigindo vínculo em PartnerDeliveryLink com duas chaves do mesmo partnerSystem', async () => {
      prisma.partnerDeliveryLink.findFirst.mockResolvedValue({
        deliveryId: 'del-1',
        partnerSystem: 'INOVAFARMA',
        externalOrderId: 'VENDA-1',
      });
      deliveriesService.detailForCompany.mockResolvedValue(makeCompanyDetail());

      const byId = await service.getById(anotherKeySameSystem, 'del-1');
      const byExt = await service.getByExternalOrderId(anotherKeySameSystem, 'VENDA-1');

      expect(byId.externalOrderId).toBe('VENDA-1');
      expect(byExt.id).toBe('del-1');
      expect(prisma.partnerDeliveryLink.findFirst).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({
            companyId: 'company-1',
            partnerSystem: 'INOVAFARMA',
            delivery: { is: { companyId: 'company-1', integrationId: null } },
          }),
        }),
      );
    });
  });

  describe('cancel', () => {
    it('cancela via DeliveriesService.cancelFromPartner e retorna detalhe sanitizado atualizado', async () => {
      deliveriesService.cancelFromPartner.mockResolvedValue('CANCELLED');
      prisma.partnerDeliveryLink.findFirst.mockResolvedValue({
        deliveryId: 'del-1',
        partnerSystem: 'INOVAFARMA',
        externalOrderId: 'VENDA-1',
      });
      deliveriesService.detailForCompany.mockResolvedValue(
        makeCompanyDetail({ status: 'CANCELLED' }),
      );

      const res = await service.cancel(basePartner, 'del-1', { reason: 'Cliente desistiu' });

      expect(deliveriesService.cancelFromPartner).toHaveBeenCalledWith({
        companyId: 'company-1',
        partnerSystem: 'INOVAFARMA',
        deliveryId: 'del-1',
        note: 'Cancelado via Partner API (INOVAFARMA, chave mbc_live_11223344): Cliente desistiu',
      });
      expect(res.status).toBe('CANCELLED');
    });

    it('trata ALREADY_CANCELLED idempotente, ALREADY_COMPLETED (409), NOT_CANCELLABLE (409) e NOT_FOUND (404)', async () => {
      deliveriesService.cancelFromPartner.mockResolvedValueOnce('ALREADY_CANCELLED');
      prisma.partnerDeliveryLink.findFirst.mockResolvedValueOnce({
        deliveryId: 'del-1',
        partnerSystem: 'INOVAFARMA',
        externalOrderId: 'VENDA-1',
      });
      deliveriesService.detailForCompany.mockResolvedValueOnce(
        makeCompanyDetail({ status: 'CANCELLED' }),
      );
      await expect(service.cancel(basePartner, 'del-1', {})).resolves.toMatchObject({
        status: 'CANCELLED',
      });

      deliveriesService.cancelFromPartner.mockResolvedValueOnce('ALREADY_COMPLETED');
      await expect(service.cancel(basePartner, 'del-1', {})).rejects.toMatchObject({
        code: 'DELIVERY_ALREADY_COMPLETED',
        status: HttpStatus.CONFLICT,
      });

      deliveriesService.cancelFromPartner.mockResolvedValueOnce('NOT_CANCELLABLE');
      await expect(service.cancel(basePartner, 'del-1', {})).rejects.toMatchObject({
        code: 'DELIVERY_NOT_CANCELLABLE',
        status: HttpStatus.CONFLICT,
      });

      deliveriesService.cancelFromPartner.mockResolvedValueOnce('NOT_FOUND');
      await expect(service.cancel(basePartner, 'del-1', {})).rejects.toMatchObject({
        code: 'DELIVERY_NOT_FOUND',
        status: HttpStatus.NOT_FOUND,
      });
    });
  });
});
