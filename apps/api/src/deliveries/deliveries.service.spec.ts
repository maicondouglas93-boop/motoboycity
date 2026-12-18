import {
  ConflictException,
  ForbiddenException,
  InternalServerErrorException,
  NotFoundException,
  ServiceUnavailableException,
  UnprocessableEntityException,
} from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import type { User } from '@prisma/client';
import { AdminPlatformSettingsService } from '../admin/platform-settings/admin-platform-settings.service';
import { DispatchService } from '../dispatch/dispatch.service';
import { FinanceLedgerService } from '../finance/finance-ledger.service';
import {
  GoogleMapsApiError,
  GoogleMapsNoRouteError,
  GoogleMapsNotConfiguredError,
} from '../maps/google-maps.service';
import { GoogleMapsService } from '../maps/google-maps.service';
import { PricingService } from '../pricing/pricing.service';
import { ReturnNotSupportedError } from '../pricing/pricing-calculator';
import { PrismaService } from '../prisma/prisma.service';
import { RealtimeGateway } from '../realtime/realtime.gateway';
import { IntegrationOutboxRecorder } from '../integrations/integration-outbox-recorder.service';
import { DeliveriesService } from './deliveries.service';
import { DeliveryCompletionQuoteStore } from './delivery-completion-quote.store';

const companyUser = { id: 'user-company-1', type: 'COMPANY_MEMBER' } as User;
const otherCompanyUser = { id: 'user-company-2', type: 'COMPANY_MEMBER' } as User;
const adminUser = { id: 'user-admin-1', type: 'ADMIN' } as User;
const driverUser = { id: 'user-driver-1', type: 'DRIVER' } as User;

const driverRow = { id: 'driver-1', userId: driverUser.id };

const pickupAddress = {
  id: 'addr-1',
  companyId: 'company-1',
  street: 'Rua da Loja',
  number: '100',
  complement: null,
  city: 'Lajinha',
  state: 'MG',
  zip: '36930000',
  lat: null,
  lng: null,
  isPrimary: true,
};

const dropoffPayload = {
  street: 'Rua do Cliente',
  number: '200',
  complement: undefined,
  city: 'Lajinha',
  state: 'MG',
  zip: '36930000',
  referenceNote: undefined,
};

const idempotencySinglePayload = {
  serviceTypeId: 'st-1',
  destinationKnownAtCreation: true,
  dropoffAddress: dropoffPayload,
  requiresReturn: false,
  urgent: false,
  requiresDeliveryProof: false,
  requiresCollectionRecipient: false,
  pickupSurchargeChargedToDriver: false,
};

const idempotencyBatchPayload = {
  deliveries: [
    idempotencySinglePayload,
    { ...idempotencySinglePayload, dropoffAddress: { ...dropoffPayload, number: '201' } },
  ],
};

function fullDeliveryRow(overrides: Partial<Record<string, unknown>> = {}) {
  return {
    id: 'delivery-1',
    displayNumber: 1,
    companyId: 'company-1',
    serviceTypeId: 'st-1',
    driverId: null,
    company: { tradeName: 'Loja Teste', regionId: 'region-1' },
    serviceType: { name: 'Moto' },
    status: 'AWAITING_DRIVER',
    destinationKnownAtCreation: true,
    urgent: false,
    distanceKm: { toString: () => '5.00' },
    totalValue: { toString: () => '12.50' },
    driverValue: { toString: () => '10.00' },
    platformValue: { toString: () => '2.50' },
    requiresReturn: false,
    returnValue: null,
    cashToReturn: null,
    failedAt: null,
    failureReason: null,
    failureNote: null,
    paymentMethod: 'BILLED',
    recipientName: null,
    recipientPhone: null,
    externalOrderNumber: null,
    driverNote: null,
    customerPaymentMethod: null,
    statusChangedAt: new Date('2026-01-01T00:00:00.000Z'),
    scheduledAt: null,
    createdAt: new Date('2026-01-01T00:00:00.000Z'),
    addresses: [
      {
        type: 'PICKUP',
        street: pickupAddress.street,
        number: pickupAddress.number,
        complement: null,
        city: pickupAddress.city,
        state: pickupAddress.state,
        zip: pickupAddress.zip,
        lat: null,
        lng: null,
        referenceNote: null,
      },
      {
        type: 'DROPOFF',
        street: dropoffPayload.street,
        number: dropoffPayload.number,
        complement: null,
        city: dropoffPayload.city,
        state: dropoffPayload.state,
        zip: dropoffPayload.zip,
        lat: null,
        lng: null,
        referenceNote: null,
      },
    ],
    statusHistory: [],
    driver: null,
    invoice: null,
    ...overrides,
  };
}

describe('DeliveriesService', () => {
  let service: DeliveriesService;
  let prisma: {
    company: { findUnique: jest.Mock };
    companyTeamMember: { findFirst: jest.Mock };
    companyAddress: { findFirst: jest.Mock };
    companyCustomer: { findUnique: jest.Mock; findMany: jest.Mock };
    serviceType: { findFirst: jest.Mock };
    deliveryAddress: { findFirst: jest.Mock; updateMany: jest.Mock };
    businessHour: { findMany: jest.Mock };
    delivery: {
      aggregate: jest.Mock;
      count: jest.Mock;
      findMany: jest.Mock;
      findFirst: jest.Mock;
      findUnique: jest.Mock;
      update: jest.Mock;
      groupBy: jest.Mock;
    };
    driver: { findUnique: jest.Mock };
    walletTransaction: { findUnique: jest.Mock };
    $transaction: jest.Mock;
  };
  let pricingService: { quote: jest.Mock; assertPriceable: jest.Mock };
  let googleMapsService: {
    getDistance: jest.Mock;
    geocode: jest.Mock;
    confirmPartnerAddress: jest.Mock;
    localizar: jest.Mock;
    reverseGeocode: jest.Mock;
  };
  let dispatchService: {
    assertConfigured: jest.Mock;
    dispatchDelivery: jest.Mock;
    scheduleActivation: jest.Mock;
    cancelPendingOfferForDelivery: jest.Mock;
    expirePendingOfferForDelivery: jest.Mock;
    cancelOfferTimeout: jest.Mock;
    notifyCancelledOffer: jest.Mock;
    cancelScheduledActivation: jest.Mock;
    releaseScheduledNow: jest.Mock;
  };
  let platformSettingsService: { get: jest.Mock };
  let completionQuotes: { reserve: jest.Mock; find: jest.Mock; discard: jest.Mock };
  let financeLedgerService: { creditDriverRepasse: jest.Mock };
  let realtimeGateway: {
    emitToDriver: jest.Mock;
    emitDeliveryUpdated: jest.Mock;
    emitAdminActivity: jest.Mock;
  };
  let tx: {
    delivery: { create: jest.Mock; update: jest.Mock; updateMany: jest.Mock };
    deliveryOffer: { findFirst: jest.Mock };
    deliveryAddress: {
      createMany: jest.Mock;
      create: jest.Mock;
      deleteMany: jest.Mock;
      updateMany: jest.Mock;
    };
    deliveryStatusHistory: { create: jest.Mock };
    partnerDeliveryLink: { create: jest.Mock };
  };

  beforeEach(async () => {
    tx = {
      delivery: {
        create: jest.fn(),
        update: jest.fn(),
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
      },
      deliveryOffer: { findFirst: jest.fn().mockResolvedValue(null) },
      deliveryAddress: {
        createMany: jest.fn(),
        create: jest.fn(),
        deleteMany: jest.fn(),
        // Sem endereço de referência para atualizar: o ponto capturado nasce num registro novo.
        updateMany: jest.fn().mockResolvedValue({ count: 0 }),
      },
      deliveryStatusHistory: { create: jest.fn() },
      partnerDeliveryLink: { create: jest.fn() },
    };
    prisma = {
      company: { findUnique: jest.fn() },
      companyTeamMember: { findFirst: jest.fn() },
      companyAddress: { findFirst: jest.fn() },
      companyCustomer: {
        findUnique: jest.fn().mockResolvedValue(null),
        findMany: jest.fn().mockResolvedValue([]),
      },
      serviceType: {
        findFirst: jest.fn().mockResolvedValue({ id: 'st-1', name: 'Moto' }),
      },
      /** Enderecos antigos podem nao ter coordenada; a operacao deve tolerar. */
      deliveryAddress: {
        findFirst: jest.fn().mockResolvedValue(null),
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
      },
      // Sem horario configurado: a operacao esta sempre aberta, que e o estado
      // padrao de quem nunca mexeu nisso.
      businessHour: { findMany: jest.fn().mockResolvedValue([]) },
      delivery: {
        aggregate: jest.fn(),
        count: jest.fn(),
        findMany: jest.fn(),
        findFirst: jest.fn(),
        findUnique: jest.fn(),
        update: jest.fn(),
        groupBy: jest.fn().mockResolvedValue([]),
      },
      driver: { findUnique: jest.fn() },
      // O repasse do entregador, que o detalhe do admin consulta para dizer se o
      // pedido concluído ainda aceita ajuste financeiro.
      walletTransaction: { findUnique: jest.fn().mockResolvedValue(null) },
      $transaction: jest.fn().mockImplementation(async (cb: (tx: unknown) => unknown) => cb(tx)),
    };
    pricingService = {
      quote: jest.fn(),
      assertPriceable: jest.fn().mockResolvedValue(undefined),
    };
    googleMapsService = {
      getDistance: jest.fn(),
      geocode: jest.fn().mockResolvedValue(null),
      confirmPartnerAddress: jest.fn().mockResolvedValue(null),
      localizar: jest.fn().mockResolvedValue(null),
      reverseGeocode: jest.fn().mockResolvedValue(null),
    };
    dispatchService = {
      assertConfigured: jest.fn().mockResolvedValue(undefined),
      dispatchDelivery: jest.fn().mockResolvedValue(undefined),
      scheduleActivation: jest.fn().mockResolvedValue(undefined),
      cancelPendingOfferForDelivery: jest.fn().mockResolvedValue(undefined),
      expirePendingOfferForDelivery: jest.fn().mockResolvedValue(null),
      cancelOfferTimeout: jest.fn().mockResolvedValue(undefined),
      notifyCancelledOffer: jest.fn().mockResolvedValue(undefined),
      cancelScheduledActivation: jest.fn().mockResolvedValue(undefined),
      releaseScheduledNow: jest.fn().mockResolvedValue(true),
    };
    platformSettingsService = { get: jest.fn() };
    // Padrao do ambiente: bloqueio de horario desligado. Os testes que precisam
    // de outro valor sobrescrevem, e os que nao precisam nao deviam quebrar por
    // causa dele.
    platformSettingsService.get.mockResolvedValue({ businessHoursEnabled: false });
    financeLedgerService = { creditDriverRepasse: jest.fn().mockResolvedValue(undefined) };
    // Padrao: nenhum valor reservado. Os testes antigos da confirmacao seguem
    // exercitando o calculo normal; os da reserva sobrescrevem `find`.
    completionQuotes = {
      reserve: jest.fn().mockResolvedValue(undefined),
      find: jest.fn().mockResolvedValue(null),
      discard: jest.fn().mockResolvedValue(undefined),
    };
    realtimeGateway = {
      emitToDriver: jest.fn(),
      emitDeliveryUpdated: jest.fn(),
      emitAdminActivity: jest.fn(),
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        DeliveriesService,
        { provide: PrismaService, useValue: prisma },
        { provide: PricingService, useValue: pricingService },
        { provide: GoogleMapsService, useValue: googleMapsService },
        { provide: DispatchService, useValue: dispatchService },
        { provide: FinanceLedgerService, useValue: financeLedgerService },
        { provide: AdminPlatformSettingsService, useValue: platformSettingsService },
        { provide: RealtimeGateway, useValue: realtimeGateway },
        { provide: IntegrationOutboxRecorder, useValue: { record: jest.fn() } },
        { provide: DeliveryCompletionQuoteStore, useValue: completionQuotes },
      ],
    }).compile();

    service = module.get(DeliveriesService);
  });

  function mockCompanyMembership(userId: string, companyId: string, status = 'ACTIVE') {
    prisma.companyTeamMember.findFirst.mockImplementation(
      ({ where }: { where: { userId: string } }) =>
        where.userId === userId
          ? { company: { id: companyId, status, regionId: 'region-1' } }
          : null,
    );
  }

  describe('create', () => {
    const payload = {
      serviceTypeId: 'st-1',
      destinationKnownAtCreation: true,
      dropoffAddress: dropoffPayload,
      requiresReturn: false,
      urgent: false,
      requiresDeliveryProof: false,
      requiresCollectionRecipient: false,
      pickupSurchargeChargedToDriver: false,
    };

    beforeEach(() => {
      mockCompanyMembership(companyUser.id, 'company-1');
      prisma.companyAddress.findFirst.mockResolvedValue(pickupAddress);
      googleMapsService.getDistance.mockResolvedValue({ distanceKm: 5, durationMinutes: 20 });
      pricingService.quote.mockResolvedValue({
        distanceFee: 7.5,
        subtotal: 12.5,
        returnValue: 0,
        totalValue: 12.5,
        driverValue: 10,
        platformValue: 2.5,
      });
      tx.delivery.create.mockResolvedValue({ id: 'delivery-1' });
      prisma.delivery.findUnique.mockResolvedValue(fullDeliveryRow());
    });

    it('cria o pedido com valores calculados e status AWAITING_DRIVER quando não agendado', async () => {
      const result = await service.create(companyUser, payload);

      expect(googleMapsService.getDistance).toHaveBeenCalledWith({
        origin: { address: expect.stringContaining('Rua da Loja') },
        destination: { address: expect.stringContaining('Rua do Cliente') },
      });
      expect(pricingService.quote).toHaveBeenCalledWith({
        companyId: 'company-1',
        regionId: 'region-1',
        serviceTypeId: 'st-1',
        distanceKm: 5,
        requiresReturn: false,
      });
      expect(tx.delivery.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            status: 'AWAITING_DRIVER',
            paymentMethod: 'BILLED',
            totalValue: 12.5,
            driverValue: 10,
            platformValue: 2.5,
          }),
        }),
      );
      expect(tx.deliveryAddress.createMany).toHaveBeenCalled();
      expect(tx.deliveryStatusHistory.create).toHaveBeenCalledWith({
        data: {
          deliveryId: 'delivery-1',
          fromStatus: null,
          toStatus: 'AWAITING_DRIVER',
          changedByUserId: companyUser.id,
        },
      });
      expect(result.id).toBe('delivery-1');
      expect(dispatchService.assertConfigured).toHaveBeenCalled();
      expect(dispatchService.dispatchDelivery).toHaveBeenCalledWith('delivery-1');
      expect(dispatchService.scheduleActivation).not.toHaveBeenCalled();
    });

    it('usa status SCHEDULED quando scheduledAt é informado e agenda a ativação em vez de despachar', async () => {
      await service.create(companyUser, { ...payload, scheduledAt: '2026-12-01T10:00:00.000Z' });

      expect(tx.delivery.create).toHaveBeenCalledWith(
        expect.objectContaining({ data: expect.objectContaining({ status: 'SCHEDULED' }) }),
      );
      expect(dispatchService.assertConfigured).not.toHaveBeenCalled();
      expect(dispatchService.dispatchDelivery).not.toHaveBeenCalled();
      expect(dispatchService.scheduleActivation).toHaveBeenCalledWith(
        'delivery-1',
        new Date('2026-12-01T10:00:00.000Z'),
      );
    });

    it('vincula a entrega ao cliente cadastrado pelo telefone normalizado', async () => {
      prisma.companyCustomer.findUnique.mockResolvedValue({ id: 'customer-1' });

      await service.create(companyUser, {
        ...payload,
        recipientPhone: '+55 (33) 99999-9991',
      });

      expect(prisma.companyCustomer.findUnique).toHaveBeenCalledWith({
        where: { companyId_phone: { companyId: 'company-1', phone: '33999999991' } },
        select: { id: true },
      });
      expect(tx.delivery.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({ companyCustomerId: 'customer-1' }),
        }),
      );
    });

    it('congela returnValue quando requiresReturn e a cotação retorna valor de retorno', async () => {
      pricingService.quote.mockResolvedValue({
        distanceFee: 7.5,
        subtotal: 12.5,
        returnValue: 3,
        totalValue: 15.5,
        driverValue: 13,
        platformValue: 2.5,
      });

      await service.create(companyUser, { ...payload, requiresReturn: true });

      expect(tx.delivery.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({ requiresReturn: true, returnValue: 3 }),
        }),
      );
    });

    it('rejeita quando o usuário não está vinculado a uma empresa', async () => {
      mockCompanyMembership('outro-user', 'company-x');

      await expect(service.create(companyUser, payload)).rejects.toBeInstanceOf(ForbiddenException);
    });

    it('rejeita quando a empresa não está ACTIVE', async () => {
      mockCompanyMembership(companyUser.id, 'company-1', 'PENDING_APPROVAL');

      await expect(service.create(companyUser, payload)).rejects.toBeInstanceOf(ForbiddenException);
    });

    it('mantém a trava de criação quando a empresa está suspensa', async () => {
      mockCompanyMembership(companyUser.id, 'company-1', 'SUSPENDED');

      await expect(service.create(companyUser, payload)).rejects.toThrow(
        'empresa está suspensa e não pode chamar motoboy ou lançar pedidos',
      );
      expect(tx.delivery.create).not.toHaveBeenCalled();
    });

    it('rejeita quando a empresa não tem endereço de coleta cadastrado', async () => {
      prisma.companyAddress.findFirst.mockResolvedValue(null);

      await expect(service.create(companyUser, payload)).rejects.toBeInstanceOf(ConflictException);
    });

    it('traduz GoogleMapsNotConfiguredError em InternalServerErrorException', async () => {
      googleMapsService.getDistance.mockRejectedValue(new GoogleMapsNotConfiguredError());

      await expect(service.create(companyUser, payload)).rejects.toBeInstanceOf(
        InternalServerErrorException,
      );
    });

    it('traduz outros erros do Maps em ServiceUnavailableException', async () => {
      googleMapsService.getDistance.mockRejectedValue(new GoogleMapsApiError('falhou'));

      await expect(service.create(companyUser, payload)).rejects.toBeInstanceOf(
        ServiceUnavailableException,
      );
    });

    it('propaga o erro quando o despacho ainda não está configurado', async () => {
      dispatchService.assertConfigured.mockRejectedValue(new ConflictException('não configurado'));

      await expect(service.create(companyUser, payload)).rejects.toBeInstanceOf(ConflictException);
      expect(tx.delivery.create).not.toHaveBeenCalled();
    });

    it('sem destino conhecido: não calcula distância/preço e cria só o endereço PICKUP', async () => {
      const noAddressPayload = {
        serviceTypeId: 'st-1',
        destinationKnownAtCreation: false,
        requiresReturn: false,
        urgent: false,
        requiresDeliveryProof: false,
        requiresCollectionRecipient: false,
        pickupSurchargeChargedToDriver: false,
      };

      await service.create(companyUser, noAddressPayload);

      expect(googleMapsService.getDistance).not.toHaveBeenCalled();
      expect(pricingService.quote).not.toHaveBeenCalled();
      expect(tx.delivery.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            destinationKnownAtCreation: false,
            distanceKm: null,
            totalValue: null,
            driverValue: null,
            platformValue: null,
            returnValue: null,
          }),
        }),
      );
      expect(tx.deliveryAddress.createMany).toHaveBeenCalledWith({
        data: [expect.objectContaining({ type: 'PICKUP' })],
      });
    });

    it('create() converte ReturnNotSupportedError em UnprocessableEntityException (RETURN_NOT_SUPPORTED) preservando regra legada', async () => {
      pricingService.quote.mockRejectedValueOnce(new ReturnNotSupportedError());

      await expect(service.create(companyUser, { ...payload, requiresReturn: true })).rejects.toThrow(
        UnprocessableEntityException,
      );
      expect(tx.delivery.create).not.toHaveBeenCalled();
    });
  });

  describe('createFromIntegration e ReturnNotSupportedError nos fluxos legados (regressão Etapa 3.4D)', () => {
    const baseIntegrationPayload = {
      serviceTypeId: 'st-1',
      destinationKnownAtCreation: true as const,
      dropoffAddress: dropoffPayload,
      requiresReturn: true,
      urgent: false,
      requiresDeliveryProof: false,
      requiresCollectionRecipient: false,
      pickupSurchargeChargedToDriver: false,
    };

    beforeEach(() => {
      prisma.company.findUnique.mockResolvedValue({
        id: 'company-1',
        status: 'ACTIVE',
        regionId: 'region-1',
      });
      prisma.companyTeamMember.findFirst.mockResolvedValue({
        user: companyUser,
        company: { id: 'company-1', status: 'ACTIVE', regionId: 'region-1' },
      });
      prisma.companyAddress.findFirst.mockResolvedValue(pickupAddress);
      googleMapsService.getDistance.mockResolvedValue({ distanceKm: 4, durationMinutes: 15 });
      pricingService.quote.mockResolvedValue({
        distanceFee: 6,
        subtotal: 11,
        returnValue: 3,
        totalValue: 14,
        driverValue: 11.2,
        platformValue: 2.8,
        surchargeLabel: null,
        surchargeValue: 0,
      });
      tx.delivery.create.mockResolvedValue({ id: 'delivery-int-1' });
      prisma.delivery.findUnique.mockResolvedValue(null);
    });

    it('createFromIntegration() cria entrega com sucesso gravando integrationId, externalOrderId, changedByUserId=null e idempotencyKey determinístico', async () => {
      prisma.delivery.findUnique
        .mockResolvedValueOnce(null)
        .mockResolvedValueOnce(fullDeliveryRow({ id: 'delivery-int-1', companyId: 'company-1' }));

      const detail = await service.createFromIntegration(
        'company-1',
        'int-aiqfome-1',
        'order-7788',
        baseIntegrationPayload,
      );

      expect(detail.id).toBe('delivery-int-1');
      expect(tx.delivery.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            id: expect.stringMatching(/^[0-9a-f-]{36}$/),
            companyId: 'company-1',
            integrationId: 'int-aiqfome-1',
            externalOrderId: 'order-7788',
          }),
        }),
      );
      expect(tx.deliveryStatusHistory.create).toHaveBeenCalledWith({
        data: expect.objectContaining({
          deliveryId: 'delivery-int-1',
          toStatus: 'AWAITING_DRIVER',
          changedByUserId: null,
          note: 'Pedido importado automaticamente do aiqfome.',
        }),
      });
      expect(dispatchService.dispatchDelivery).toHaveBeenCalledWith('delivery-int-1');
    });

    it('createForCompany(), createFromIntegration() e createFromStoreOrder() convertem ReturnNotSupportedError em UnprocessableEntityException', async () => {
      prisma.delivery.findUnique.mockResolvedValue(null);
      googleMapsService.localizar.mockResolvedValueOnce({
        lat: -20.15,
        lng: -41.74,
        precisao: 'ROOFTOP',
      });
      pricingService.quote.mockRejectedValue(new ReturnNotSupportedError());

      await expect(
        service.createForCompany(adminUser, 'company-1', baseIntegrationPayload),
      ).rejects.toThrow(UnprocessableEntityException);

      await expect(
        service.createFromIntegration('company-1', 'int-1', 'ext-1', baseIntegrationPayload),
      ).rejects.toThrow(UnprocessableEntityException);

      await expect(
        service.createFromStoreOrder('company-1', 'store-1:0', baseIntegrationPayload, 'Pedido #9.'),
      ).rejects.toThrow(UnprocessableEntityException);

      expect(tx.delivery.create).not.toHaveBeenCalled();
    });
  });

  /**
   * O pedido da loja online digita o endereço à mão. O Google precisa ter ACHADO a
   * rua para o valor sair dele; senão a entrega nasce avulsa, com o endereço só
   * como referência, e o valor sai do GPS do motoboy.
   */
  describe('createFromStoreOrder — endereço que o Google não acha', () => {
    const pedidoDaLoja = {
      serviceTypeId: 'st-1',
      destinationKnownAtCreation: true,
      dropoffAddress: dropoffPayload,
      driverNote: 'Pagamento na entrega: dinheiro.',
      customerPaymentMethod: 'CASH' as const,
      requiresReturn: true,
      urgent: false,
      requiresDeliveryProof: false,
      requiresCollectionRecipient: false,
      pickupSurchargeChargedToDriver: false,
    };
    const criar = () =>
      service.createFromStoreOrder('company-1', 'pedido-1:0', pedidoDaLoja, 'Pedido #42.');
    const enderecosGravados = () =>
      (tx.deliveryAddress.createMany.mock.calls[0]![0] as { data: Array<Record<string, unknown>> })
        .data;

    beforeEach(() => {
      prisma.company.findUnique.mockResolvedValue({
        id: 'company-1',
        status: 'ACTIVE',
        regionId: 'region-1',
      });
      // O responsável que cria em nome da empresa (`user`) e, na leitura do
      // detalhe que fecha a criação, a empresa do usuário (`company`).
      prisma.companyTeamMember.findFirst.mockResolvedValue({
        user: companyUser,
        company: { id: 'company-1', status: 'ACTIVE', regionId: 'region-1' },
      });
      prisma.companyAddress.findFirst.mockResolvedValue(pickupAddress);
      googleMapsService.getDistance.mockResolvedValue({ distanceKm: 5, durationMinutes: 20 });
      pricingService.quote.mockResolvedValue({
        distanceFee: 7.5,
        subtotal: 12.5,
        returnValue: 3,
        totalValue: 15.5,
        driverValue: 13,
        platformValue: 2.5,
      });
      tx.delivery.create.mockResolvedValue({ id: 'delivery-1' });
      // Este caminho sempre tem chave de idempotência: antes de a entrega ser
      // criada, procurá-la não acha nada (senão o teste "retomaria" uma entrega
      // que não existe); depois, é o detalhe que fecha a criação.
      prisma.delivery.findUnique.mockImplementation(() =>
        Promise.resolve(tx.delivery.create.mock.calls.length > 0 ? fullDeliveryRow() : null),
      );
    });

    it('imóvel achado: cobra pelo endereço e guarda a coordenada, sem consultar de novo', async () => {
      googleMapsService.localizar.mockResolvedValue({
        lat: -20.1,
        lng: -41.7,
        precisao: 'ROOFTOP',
      });

      await criar();

      expect(googleMapsService.getDistance).toHaveBeenCalled();
      expect(pricingService.quote).toHaveBeenCalled();
      expect(googleMapsService.geocode).not.toHaveBeenCalled();
      expect(enderecosGravados()[1]).toMatchObject({ type: 'DROPOFF', lat: -20.1, lng: -41.7 });
      expect(tx.delivery.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({ destinationKnownAtCreation: true, totalValue: 15.5 }),
        }),
      );
      // Nada de aviso de endereço perdido: a criação de sempre só avisa que criou.
      expect(realtimeGateway.emitAdminActivity).not.toHaveBeenCalledWith(
        expect.stringContaining('endereço não localizado'),
      );
    });

    it('rua achada sem o número: cobra pelo endereço, sem coordenada de imóvel', async () => {
      googleMapsService.localizar.mockResolvedValue({
        lat: -20.1,
        lng: -41.7,
        precisao: 'GEOMETRIC_CENTER',
      });

      await criar();

      expect(pricingService.quote).toHaveBeenCalled();
      // O centro da rua não prova presença: a conferência de proximidade não a usa.
      expect(enderecosGravados()[1]).toMatchObject({ type: 'DROPOFF', lat: null, lng: null });
      expect(tx.delivery.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({ destinationKnownAtCreation: true }),
        }),
      );
    });

    it.each([
      ['o Google não achou o endereço', null],
      ['o Google só achou a região do endereço', { lat: -20, lng: -41, precisao: 'APPROXIMATE' }],
    ])('%s: nasce avulsa, com o endereço como referência e sem preço', async (motivo, ponto) => {
      googleMapsService.localizar.mockResolvedValue(ponto);

      const criada = await criar();

      expect(criada.id).toBe('delivery-1');
      expect(googleMapsService.getDistance).not.toHaveBeenCalled();
      expect(pricingService.quote).not.toHaveBeenCalled();
      expect(tx.delivery.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            destinationKnownAtCreation: false,
            distanceKm: null,
            totalValue: null,
            driverValue: null,
            requiresReturn: true,
            // O motoboy é avisado, e a observação da loja segue depois do aviso.
            driverNote: expect.stringMatching(
              /^ENDEREÇO NÃO LOCALIZADO NO MAPA.*Pagamento na entrega: dinheiro\.$/,
            ),
          }),
        }),
      );
      // O texto digitado fica na entrega, sem coordenada: é referência, não preço.
      expect(enderecosGravados()[1]).toMatchObject({
        type: 'DROPOFF',
        street: dropoffPayload.street,
        number: dropoffPayload.number,
        lat: null,
        lng: null,
      });
      expect(tx.deliveryStatusHistory.create).toHaveBeenCalledWith({
        data: expect.objectContaining({
          note: expect.stringContaining(`Endereço não localizado (${motivo})`),
        }),
      });
      expect(realtimeGateway.emitAdminActivity).toHaveBeenCalledWith(
        expect.stringContaining('endereço não localizado'),
      );
    });

    it('achou o endereço mas não o caminho: refaz como avulsa, sem cobrar', async () => {
      googleMapsService.localizar.mockResolvedValue({
        lat: -20.1,
        lng: -41.7,
        precisao: 'ROOFTOP',
      });
      googleMapsService.getDistance.mockRejectedValue(new GoogleMapsNoRouteError());

      await criar();

      expect(pricingService.quote).not.toHaveBeenCalled();
      expect(tx.delivery.create).toHaveBeenCalledTimes(1);
      expect(tx.delivery.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({ destinationKnownAtCreation: false, totalValue: null }),
        }),
      );
      expect(enderecosGravados()[1]).toMatchObject({ street: dropoffPayload.street, lat: null });
    });

    it('falha do Google não diz nada do endereço: não muda o modo, e devolve o aviso de sempre', async () => {
      googleMapsService.localizar.mockRejectedValue(new GoogleMapsApiError('rede'));
      googleMapsService.getDistance.mockRejectedValue(new GoogleMapsApiError('rede'));

      await expect(criar()).rejects.toBeInstanceOf(ServiceUnavailableException);
      expect(tx.delivery.create).not.toHaveBeenCalled();
    });

    it('a chave não configurada continua sendo erro do sistema, e não do endereço', async () => {
      googleMapsService.localizar.mockRejectedValue(new GoogleMapsNotConfiguredError());
      googleMapsService.getDistance.mockRejectedValue(new GoogleMapsNotConfiguredError());

      await expect(criar()).rejects.toBeInstanceOf(InternalServerErrorException);
    });

    it('pedido que já é avulso não consulta o Google para localizar', async () => {
      await service.createFromStoreOrder(
        'company-1',
        'pedido-2:0',
        { ...pedidoDaLoja, destinationKnownAtCreation: false, dropoffAddress: undefined },
        'Pedido #43.',
      );

      expect(googleMapsService.localizar).not.toHaveBeenCalled();
      expect(googleMapsService.getDistance).not.toHaveBeenCalled();
    });
  });

  it('repetir a mesma chave retoma o despacho sem criar outro pedido', async () => {
    mockCompanyMembership(companyUser.id, 'company-1');
    prisma.companyAddress.findFirst.mockResolvedValue(pickupAddress);
    googleMapsService.getDistance.mockResolvedValue({ distanceKm: 5, durationMinutes: 20 });
    pricingService.quote.mockResolvedValue({
      distanceFee: 7.5,
      subtotal: 12.5,
      returnValue: 0,
      totalValue: 12.5,
      driverValue: 10,
      platformValue: 2.5,
    });
    const keyedPayload = {
      ...idempotencySinglePayload,
      idempotencyKey: '22222222-2222-4222-8222-222222222222',
    };
    let createdId: string | null = null;
    tx.delivery.create.mockImplementation(({ data }: { data: { id: string } }) => {
      createdId = data.id;
      return Promise.resolve({ id: data.id });
    });
    prisma.delivery.findUnique.mockImplementation(
      ({ where, select }: { where: { id: string }; select?: unknown }) => {
        if (select && !createdId) return Promise.resolve(null);
        if (select) {
          return Promise.resolve({
            id: where.id,
            companyId: 'company-1',
            status: 'AWAITING_DRIVER',
            scheduledAt: null,
          });
        }
        return Promise.resolve(fullDeliveryRow({ id: where.id }));
      },
    );
    dispatchService.dispatchDelivery
      .mockRejectedValueOnce(new Error('resposta perdida depois do commit'))
      .mockResolvedValueOnce(undefined);

    await expect(service.create(companyUser, keyedPayload)).rejects.toThrow(
      'resposta perdida depois do commit',
    );
    const retried = await service.create(companyUser, keyedPayload);

    expect(createdId).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-8[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/,
    );
    expect(retried.id).toBe(createdId);
    expect(prisma.$transaction).toHaveBeenCalledTimes(1);
    expect(tx.delivery.create).toHaveBeenCalledTimes(1);
    expect(googleMapsService.getDistance).toHaveBeenCalledTimes(1);
    expect(tx.deliveryStatusHistory.create).toHaveBeenCalledTimes(1);
    expect(dispatchService.dispatchDelivery).toHaveBeenCalledTimes(2);
  });

  it('repeticao de pedido agendado recoloca o mesmo job sem recriar o pedido', async () => {
    mockCompanyMembership(companyUser.id, 'company-1');
    const scheduledAt = new Date('2026-12-01T10:00:00.000Z');
    prisma.delivery.findUnique.mockImplementation(
      ({ where, select }: { where: { id: string }; select?: unknown }) =>
        Promise.resolve(
          select
            ? {
                id: where.id,
                companyId: 'company-1',
                status: 'SCHEDULED',
                scheduledAt,
              }
            : fullDeliveryRow({ id: where.id, status: 'SCHEDULED', scheduledAt }),
        ),
    );

    await service.create(companyUser, {
      ...idempotencySinglePayload,
      scheduledAt: scheduledAt.toISOString(),
      idempotencyKey: '33333333-3333-4333-8333-333333333333',
    });

    expect(prisma.$transaction).not.toHaveBeenCalled();
    expect(googleMapsService.getDistance).not.toHaveBeenCalled();
    expect(dispatchService.scheduleActivation).toHaveBeenCalledWith(
      expect.any(String),
      scheduledAt,
    );
  });

  it('uma colisao concorrente devolve o pedido vencedor em vez de falhar', async () => {
    mockCompanyMembership(companyUser.id, 'company-1');
    prisma.companyAddress.findFirst.mockResolvedValue(pickupAddress);
    googleMapsService.getDistance.mockResolvedValue({ distanceKm: 5, durationMinutes: 20 });
    pricingService.quote.mockResolvedValue({
      distanceFee: 7.5,
      subtotal: 12.5,
      returnValue: 0,
      totalValue: 12.5,
      driverValue: 10,
      platformValue: 2.5,
    });
    let winnerId: string | null = null;
    tx.delivery.create.mockImplementation(({ data }: { data: { id: string } }) => {
      winnerId = data.id;
      return Promise.resolve({ id: data.id });
    });
    prisma.$transaction.mockImplementation(async (callback: (tx: unknown) => unknown) => {
      await callback(tx);
      throw { code: 'P2002' };
    });
    prisma.delivery.findUnique.mockImplementation(
      ({ where, select }: { where: { id: string }; select?: unknown }) => {
        if (select && !winnerId) return Promise.resolve(null);
        return Promise.resolve(
          select
            ? {
                id: where.id,
                companyId: 'company-1',
                status: 'AWAITING_DRIVER',
                scheduledAt: null,
              }
            : fullDeliveryRow({ id: where.id }),
        );
      },
    );

    const result = await service.create(companyUser, {
      ...idempotencySinglePayload,
      idempotencyKey: '55555555-5555-4555-8555-555555555555',
    });

    expect(result.id).toBe(winnerId);
    expect(dispatchService.dispatchDelivery).toHaveBeenCalledTimes(1);
    expect(realtimeGateway.emitDeliveryUpdated).not.toHaveBeenCalled();
  });

  describe('createForCompany', () => {
    const payload = {
      serviceTypeId: 'st-1',
      destinationKnownAtCreation: true,
      dropoffAddress: dropoffPayload,
      requiresReturn: false,
      urgent: false,
      requiresDeliveryProof: false,
      requiresCollectionRecipient: false,
      pickupSurchargeChargedToDriver: false,
    };

    beforeEach(() => {
      prisma.company.findUnique.mockResolvedValue({
        id: 'company-2',
        status: 'ACTIVE',
        regionId: 'region-2',
      });
      prisma.companyAddress.findFirst.mockResolvedValue({
        ...pickupAddress,
        id: 'addr-2',
        companyId: 'company-2',
      });
      googleMapsService.getDistance.mockResolvedValue({ distanceKm: 5, durationMinutes: 20 });
      pricingService.quote.mockResolvedValue({
        distanceFee: 7.5,
        subtotal: 12.5,
        returnValue: 0,
        totalValue: 12.5,
        driverValue: 10,
        platformValue: 2.5,
      });
      tx.delivery.create.mockResolvedValue({ id: 'delivery-1' });
      prisma.delivery.findUnique.mockResolvedValue(
        fullDeliveryRow({
          companyId: 'company-2',
          company: { tradeName: 'Empresa Escolhida', regionId: 'region-2' },
        }),
      );
    });

    it('usa a empresa selecionada no preco, no pedido e no historico do admin', async () => {
      await service.createForCompany(adminUser, 'company-2', payload);

      expect(prisma.company.findUnique).toHaveBeenCalledWith({
        where: { id: 'company-2' },
        select: { id: true, status: true, regionId: true },
      });
      expect(pricingService.quote).toHaveBeenCalledWith(
        expect.objectContaining({ companyId: 'company-2', regionId: 'region-2' }),
      );
      expect(tx.delivery.create).toHaveBeenCalledWith(
        expect.objectContaining({ data: expect.objectContaining({ companyId: 'company-2' }) }),
      );
      expect(tx.deliveryStatusHistory.create).toHaveBeenCalledWith({
        data: {
          deliveryId: 'delivery-1',
          fromStatus: null,
          toStatus: 'AWAITING_DRIVER',
          changedByUserId: adminUser.id,
        },
      });
      expect(prisma.companyTeamMember.findFirst).not.toHaveBeenCalled();
    });

    it('recusa empresa inexistente ou nao ativa', async () => {
      prisma.company.findUnique.mockResolvedValueOnce(null).mockResolvedValueOnce({
        id: 'company-2',
        status: 'SUSPENDED',
        regionId: 'region-2',
      });

      await expect(
        service.createForCompany(adminUser, 'company-2', payload),
      ).rejects.toBeInstanceOf(NotFoundException);
      await expect(
        service.createForCompany(adminUser, 'company-2', payload),
      ).rejects.toBeInstanceOf(ForbiddenException);
      expect(tx.delivery.create).not.toHaveBeenCalled();
    });

    it('recusa usuario que nao seja administrador', async () => {
      await expect(
        service.createForCompany(companyUser, 'company-2', payload),
      ).rejects.toBeInstanceOf(ForbiddenException);
      expect(prisma.company.findUnique).not.toHaveBeenCalled();
    });
  });

  describe('updateBeforeAcceptance', () => {
    const payload = {
      serviceTypeId: 'st-2',
      destinationKnownAtCreation: true,
      dropoffAddress: { ...dropoffPayload, number: '250' },
      requiresReturn: true,
      urgent: false,
      requiresDeliveryProof: true,
      requiresCollectionRecipient: false,
      pickupSurchargeChargedToDriver: false,
    };

    it('recalcula rota e preco, preservando autor e trilha antes do aceite', async () => {
      prisma.delivery.findUnique
        .mockResolvedValueOnce({
          id: 'delivery-1',
          batchId: null,
          status: 'SCHEDULED',
          company: { id: 'company-1', status: 'ACTIVE', regionId: 'region-1' },
          addresses: [{ ...pickupAddress, type: 'PICKUP' }],
          offers: [],
        })
        .mockResolvedValueOnce(
          fullDeliveryRow({
            serviceType: { id: 'st-2', name: 'Moto expressa' },
            requiresReturn: true,
            requiresDeliveryProof: true,
            requiresCollectionRecipient: false,
            pickupSurchargeChargedToDriver: false,
          }),
        );
      googleMapsService.getDistance.mockResolvedValue({ distanceKm: 7, durationMinutes: 25 });
      pricingService.quote.mockResolvedValue({
        distanceFee: 10,
        subtotal: 16,
        returnValue: 4,
        totalValue: 20,
        driverValue: 16,
        platformValue: 4,
        surchargeLabel: null,
        surchargeValue: 0,
      });

      await service.updateBeforeAcceptance(adminUser, 'delivery-1', payload);

      expect(dispatchService.cancelScheduledActivation).toHaveBeenCalledWith('delivery-1');
      expect(tx.delivery.updateMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: {
            id: 'delivery-1',
            status: 'SCHEDULED',
            offers: { none: { response: 'PENDING' } },
          },
          data: expect.objectContaining({
            serviceTypeId: 'st-2',
            status: 'AWAITING_DRIVER',
            distanceKm: 7,
            totalValue: 20,
            requiresReturn: true,
          }),
        }),
      );
      expect(tx.deliveryAddress.deleteMany).toHaveBeenCalledWith({
        where: { deliveryId: 'delivery-1', type: 'DROPOFF' },
      });
      expect(tx.deliveryStatusHistory.create).toHaveBeenCalledWith({
        data: expect.objectContaining({
          deliveryId: 'delivery-1',
          fromStatus: 'SCHEDULED',
          toStatus: 'AWAITING_DRIVER',
          changedByUserId: adminUser.id,
        }),
      });
      expect(dispatchService.dispatchDelivery).toHaveBeenCalledWith('delivery-1');
    });

    it('bloqueia lote e oferta que ja esta aguardando resposta', async () => {
      prisma.delivery.findUnique
        .mockResolvedValueOnce({
          id: 'delivery-1',
          batchId: 'batch-1',
          status: 'SCHEDULED',
          company: { id: 'company-1', status: 'ACTIVE', regionId: 'region-1' },
          addresses: [],
          offers: [],
        })
        .mockResolvedValueOnce({
          id: 'delivery-1',
          batchId: null,
          status: 'AWAITING_DRIVER',
          company: { id: 'company-1', status: 'ACTIVE', regionId: 'region-1' },
          addresses: [],
          offers: [{ id: 'offer-1' }],
        });

      await expect(
        service.updateBeforeAcceptance(adminUser, 'delivery-1', payload),
      ).rejects.toBeInstanceOf(ConflictException);
      await expect(
        service.updateBeforeAcceptance(adminUser, 'delivery-1', payload),
      ).rejects.toBeInstanceOf(ConflictException);
      expect(tx.delivery.update).not.toHaveBeenCalled();
    });

    it('interrompe a edicao se o pedido mudar ou receber oferta durante o calculo', async () => {
      prisma.delivery.findUnique.mockResolvedValueOnce({
        id: 'delivery-1',
        batchId: null,
        status: 'AWAITING_DRIVER',
        company: { id: 'company-1', status: 'ACTIVE', regionId: 'region-1' },
        addresses: [{ ...pickupAddress, type: 'PICKUP' }],
        offers: [],
      });
      googleMapsService.getDistance.mockResolvedValue({ distanceKm: 7, durationMinutes: 25 });
      pricingService.quote.mockResolvedValue({
        distanceFee: 10,
        subtotal: 16,
        returnValue: 4,
        totalValue: 20,
        driverValue: 16,
        platformValue: 4,
        surchargeLabel: null,
        surchargeValue: 0,
      });
      tx.delivery.updateMany.mockResolvedValueOnce({ count: 0 });

      await expect(
        service.updateBeforeAcceptance(adminUser, 'delivery-1', payload),
      ).rejects.toBeInstanceOf(ConflictException);

      expect(tx.deliveryAddress.deleteMany).not.toHaveBeenCalled();
      expect(dispatchService.dispatchDelivery).not.toHaveBeenCalled();
    });
  });

  describe('createBatch', () => {
    const payload = {
      deliveries: [
        {
          serviceTypeId: 'st-1',
          destinationKnownAtCreation: true,
          dropoffAddress: dropoffPayload,
          requiresReturn: false,
          urgent: false,
          requiresDeliveryProof: false,
          requiresCollectionRecipient: false,
          pickupSurchargeChargedToDriver: false,
        },
        {
          serviceTypeId: 'st-1',
          destinationKnownAtCreation: true,
          dropoffAddress: { ...dropoffPayload, number: '201' },
          requiresReturn: true,
          urgent: false,
          requiresDeliveryProof: false,
          requiresCollectionRecipient: false,
          pickupSurchargeChargedToDriver: false,
        },
      ],
    };

    beforeEach(() => {
      mockCompanyMembership(companyUser.id, 'company-1');
      prisma.companyAddress.findFirst.mockResolvedValue(pickupAddress);
      googleMapsService.getDistance.mockResolvedValue({ distanceKm: 5, durationMinutes: 20 });
      pricingService.quote.mockResolvedValue({
        distanceFee: 7.5,
        subtotal: 12.5,
        returnValue: 0,
        totalValue: 12.5,
        driverValue: 10,
        platformValue: 2.5,
      });
      tx.delivery.create
        .mockResolvedValueOnce({ id: 'delivery-1' })
        .mockResolvedValueOnce({ id: 'delivery-2' });
      prisma.delivery.findUnique.mockImplementation(({ where }: { where: { id: string } }) =>
        Promise.resolve(fullDeliveryRow({ id: where.id, batchId: 'batch-id' })),
      );
    });

    it('mantém a trava de lote quando a empresa está suspensa', async () => {
      mockCompanyMembership(companyUser.id, 'company-1', 'SUSPENDED');

      await expect(service.createBatch(companyUser, payload)).rejects.toThrow(
        'empresa está suspensa e não pode chamar motoboy ou lançar pedidos',
      );
      expect(tx.delivery.create).not.toHaveBeenCalled();
    });

    it('recusa o lote quando o admin desligou o lançamento em lote', async () => {
      // 1 significa "um pedido por vez". A mensagem precisa dizer isso, senao a
      // loja fica tentando adivinhar quantos cabem.
      platformSettingsService.get.mockResolvedValue({
        businessHoursEnabled: false,
        maxDeliveriesPerBatch: 1,
      });

      await expect(service.createBatch(companyUser, payload)).rejects.toMatchObject({
        message: 'O lançamento em lote está desativado. Lance um pedido por vez.',
      });
      expect(tx.delivery.create).not.toHaveBeenCalled();
    });

    it('recusa o lote maior que o teto configurado, dizendo o limite', async () => {
      platformSettingsService.get.mockResolvedValue({
        businessHoursEnabled: false,
        maxDeliveriesPerBatch: 1,
      });

      await expect(service.createBatch(companyUser, payload)).rejects.toBeInstanceOf(
        ConflictException,
      );
    });

    it('aceita o lote quando cabe no teto configurado', async () => {
      platformSettingsService.get.mockResolvedValue({
        businessHoursEnabled: false,
        maxDeliveriesPerBatch: 2,
      });

      const result = await service.createBatch(companyUser, payload);

      expect(result.deliveries).toHaveLength(2);
    });

    it('cria todas as entregas no mesmo batchId e dispara uma única chamada de despacho', async () => {
      const result = await service.createBatch(companyUser, payload);

      expect(result.deliveries).toHaveLength(2);
      expect(result.batchId).toEqual(expect.any(String));
      expect(tx.delivery.create).toHaveBeenCalledTimes(2);
      const firstBatchId = tx.delivery.create.mock.calls[0][0].data.batchId;
      const secondBatchId = tx.delivery.create.mock.calls[1][0].data.batchId;
      expect(firstBatchId).toBe(result.batchId);
      expect(secondBatchId).toBe(result.batchId);
      expect(dispatchService.dispatchDelivery).toHaveBeenCalledTimes(1);
      expect(dispatchService.dispatchDelivery).toHaveBeenCalledWith('delivery-1');
    });

    it('sem destino conhecido: nenhum item calcula distância/preço na criação', async () => {
      const noAddressItem = {
        serviceTypeId: 'st-1',
        destinationKnownAtCreation: false,
        requiresReturn: false,
        urgent: false,
        requiresDeliveryProof: false,
        requiresCollectionRecipient: false,
        pickupSurchargeChargedToDriver: false,
      };
      const noAddressPayload = { deliveries: [noAddressItem, noAddressItem] };

      await service.createBatch(companyUser, noAddressPayload);

      expect(googleMapsService.getDistance).not.toHaveBeenCalled();
      expect(pricingService.quote).not.toHaveBeenCalled();
      expect(tx.delivery.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            destinationKnownAtCreation: false,
            distanceKm: null,
            totalValue: null,
            driverValue: null,
            platformValue: null,
          }),
        }),
      );
    });
  });

  it('repetir a mesma chave retoma o lote sem duplicar nenhum item', async () => {
    mockCompanyMembership(companyUser.id, 'company-1');
    prisma.companyAddress.findFirst.mockResolvedValue(pickupAddress);
    googleMapsService.getDistance.mockResolvedValue({ distanceKm: 5, durationMinutes: 20 });
    pricingService.quote.mockResolvedValue({
      distanceFee: 7.5,
      subtotal: 12.5,
      returnValue: 0,
      totalValue: 12.5,
      driverValue: 10,
      platformValue: 2.5,
    });
    const keyedPayload = {
      ...idempotencyBatchPayload,
      idempotencyKey: '44444444-4444-4444-8444-444444444444',
    };
    const persisted: Array<{
      id: string;
      companyId: string;
      batchId: string;
      status: string;
    }> = [];
    tx.delivery.create.mockImplementation(
      ({ data }: { data: { id: string; companyId: string; batchId: string; status: string } }) => {
        persisted.push({
          id: data.id,
          companyId: data.companyId,
          batchId: data.batchId,
          status: data.status,
        });
        return Promise.resolve({ id: data.id });
      },
    );
    prisma.delivery.findMany.mockImplementation(() => Promise.resolve(persisted));
    prisma.delivery.findUnique.mockImplementation(({ where }: { where: { id: string } }) =>
      Promise.resolve(fullDeliveryRow({ id: where.id, batchId: persisted[0]?.batchId })),
    );
    dispatchService.dispatchDelivery
      .mockRejectedValueOnce(new Error('resposta perdida depois do lote'))
      .mockResolvedValueOnce(undefined);

    await expect(service.createBatch(companyUser, keyedPayload)).rejects.toThrow(
      'resposta perdida depois do lote',
    );
    const retried = await service.createBatch(companyUser, keyedPayload);

    expect(retried.deliveries.map((delivery) => delivery.id)).toEqual(
      persisted.map((delivery) => delivery.id),
    );
    expect(retried.batchId).toBe(persisted[0]?.batchId);
    expect(prisma.$transaction).toHaveBeenCalledTimes(1);
    expect(tx.delivery.create).toHaveBeenCalledTimes(2);
    expect(googleMapsService.getDistance).toHaveBeenCalledTimes(2);
    expect(tx.deliveryStatusHistory.create).toHaveBeenCalledTimes(2);
    expect(dispatchService.dispatchDelivery).toHaveBeenCalledTimes(2);
  });

  it('uma colisao concorrente devolve o lote vencedor completo', async () => {
    mockCompanyMembership(companyUser.id, 'company-1');
    prisma.companyAddress.findFirst.mockResolvedValue(pickupAddress);
    googleMapsService.getDistance.mockResolvedValue({ distanceKm: 5, durationMinutes: 20 });
    pricingService.quote.mockResolvedValue({
      distanceFee: 7.5,
      subtotal: 12.5,
      returnValue: 0,
      totalValue: 12.5,
      driverValue: 10,
      platformValue: 2.5,
    });
    const winner: Array<{
      id: string;
      companyId: string;
      batchId: string;
      status: string;
    }> = [];
    tx.delivery.create.mockImplementation(
      ({ data }: { data: { id: string; companyId: string; batchId: string; status: string } }) => {
        winner.push({
          id: data.id,
          companyId: data.companyId,
          batchId: data.batchId,
          status: data.status,
        });
        return Promise.resolve({ id: data.id });
      },
    );
    prisma.$transaction.mockImplementation(async (callback: (tx: unknown) => unknown) => {
      await callback(tx);
      throw { code: 'P2002' };
    });
    prisma.delivery.findMany.mockImplementation(() => Promise.resolve(winner));
    prisma.delivery.findUnique.mockImplementation(({ where }: { where: { id: string } }) =>
      Promise.resolve(fullDeliveryRow({ id: where.id, batchId: winner[0]?.batchId })),
    );

    const result = await service.createBatch(companyUser, {
      ...idempotencyBatchPayload,
      idempotencyKey: '66666666-6666-4666-8666-666666666666',
    });

    expect(result.deliveries.map((delivery) => delivery.id)).toEqual(
      winner.map((delivery) => delivery.id),
    );
    expect(dispatchService.dispatchDelivery).toHaveBeenCalledTimes(1);
    expect(realtimeGateway.emitDeliveryUpdated).not.toHaveBeenCalled();
  });

  describe('list', () => {
    it('admin vê todos os pedidos, sem filtro de companyId', async () => {
      prisma.delivery.findMany.mockResolvedValue([fullDeliveryRow()]);

      await service.list(adminUser, {});

      expect(prisma.delivery.findMany).toHaveBeenCalledWith(expect.objectContaining({ where: {} }));
    });

    it('empresa só vê os próprios pedidos (companyId no filtro)', async () => {
      mockCompanyMembership(companyUser.id, 'company-1');
      prisma.delivery.findMany.mockResolvedValue([]);

      await service.list(companyUser, {});

      expect(prisma.delivery.findMany).toHaveBeenCalledWith(
        expect.objectContaining({ where: { companyId: 'company-1' } }),
      );
    });

    it('motoboy vê apenas os pedidos atribuídos a ele', async () => {
      prisma.driver.findUnique.mockResolvedValue(driverRow);
      prisma.delivery.findMany.mockResolvedValue([]);

      await service.list(driverUser, {});

      expect(prisma.delivery.findMany).toHaveBeenCalledWith(
        expect.objectContaining({ where: { driverId: driverRow.id } }),
      );
    });

    it('repassa o filtro de status', async () => {
      mockCompanyMembership(companyUser.id, 'company-1');
      prisma.delivery.findMany.mockResolvedValue([]);

      await service.list(companyUser, { status: 'CANCELLED' });

      expect(prisma.delivery.findMany).toHaveBeenCalledWith(
        expect.objectContaining({ where: { companyId: 'company-1', status: 'CANCELLED' } }),
      );
    });
  });

  describe('adminOrderReport', () => {
    beforeEach(() => {
      prisma.$transaction.mockImplementation(async (input: unknown[]) => Promise.all(input));
      prisma.delivery.findMany.mockResolvedValue([]);
      prisma.delivery.aggregate.mockResolvedValue({
        _count: { _all: 0, totalValue: 0 },
        _sum: { totalValue: null },
      });
    });

    it.each([companyUser, driverUser])(
      'recusa perfil $type antes de consultar o banco',
      async (user) => {
        await expect(
          service.adminOrderReport(user, {
            page: 1,
            pageSize: 25,
            financialStatus: 'ALL',
            dateField: 'CREATED',
          }),
        ).rejects.toBeInstanceOf(ForbiddenException);
        expect(prisma.delivery.aggregate).not.toHaveBeenCalled();
        expect(prisma.delivery.findMany).not.toHaveBeenCalled();
      },
    );

    it('soma todas as páginas no banco e usa o MESMO where e snapshot para valores e lista', async () => {
      prisma.delivery.aggregate.mockResolvedValue({
        _count: { _all: 51, totalValue: 49 },
        _sum: { totalValue: { toString: () => '1234.56' } },
      });
      prisma.delivery.findMany.mockResolvedValue([
        fullDeliveryRow({ status: 'COMPLETED', invoice: null }),
      ]);
      const result = await service.adminOrderReport(adminUser, {
        page: 2,
        pageSize: 25,
        financialStatus: 'OPEN',
        dateField: 'CREATED',
        companyId: 'company-1',
        q: '12',
        from: '2026-09-01',
        to: '2026-09-06',
      });
      const where = prisma.delivery.aggregate.mock.calls[0][0].where;
      expect(where.AND[0]).toMatchObject({
        companyId: 'company-1',
        createdAt: {
          gte: new Date('2026-09-01T03:00:00Z'),
          lte: new Date('2026-09-07T02:59:59.999Z'),
        },
        OR: expect.any(Array),
      });
      expect(where.AND[1]).toMatchObject({
        status: 'COMPLETED',
        paymentMethod: 'BILLED',
        OR: expect.any(Array),
      });
      expect(prisma.delivery.findMany.mock.calls[0][0]).toMatchObject({
        where,
        skip: 25,
        take: 25,
      });
      expect(prisma.$transaction).toHaveBeenCalledWith(expect.any(Array), {
        isolationLevel: 'RepeatableRead',
      });
      expect(result.total).toBe(51);
      expect(result.summary).toEqual({ totalValue: 1234.56, unpricedCount: 2 });
      expect(result.items).toHaveLength(1);
      expect(result.items[0]).toMatchObject({
        financialStatus: 'UNBILLED',
        invoice: null,
        completedAt: '2026-01-01T00:00:00.000Z',
      });
    });

    it('conclusão usa statusChangedAt e não sobrescreve status incompatível escolhido', async () => {
      await service.adminOrderReport(adminUser, {
        page: 1,
        pageSize: 25,
        financialStatus: 'OPEN',
        dateField: 'COMPLETED',
        status: 'CANCELLED',
        from: '2026-09-01',
        to: '2026-09-01',
      });
      const where = prisma.delivery.aggregate.mock.calls[0][0].where;
      expect(where.AND[0]).toEqual({ status: 'CANCELLED' });
      expect(where.AND[2]).toEqual({
        status: 'COMPLETED',
        statusChangedAt: {
          gte: new Date('2026-09-01T03:00:00Z'),
          lte: new Date('2026-09-02T02:59:59.999Z'),
        },
      });
    });

    it('todos preserva a consulta operacional e lista vazia tem total zero explícito', async () => {
      const result = await service.adminOrderReport(adminUser, {
        page: 1,
        pageSize: 25,
        financialStatus: 'ALL',
        dateField: 'CREATED',
      });
      expect(prisma.delivery.aggregate.mock.calls[0][0].where).toEqual({ AND: [{}, {}] });
      expect(result).toEqual({
        items: [],
        total: 0,
        page: 1,
        pageSize: 25,
        summary: { totalValue: 0, unpricedCount: 0 },
      });
    });
  });

  describe('summary', () => {
    beforeEach(() => {
      prisma.$transaction.mockImplementation(async (input: unknown) =>
        Array.isArray(input)
          ? Promise.all(input)
          : (input as (transaction: typeof tx) => unknown)(tx),
      );
    });

    it('agrega contagens e valores no escopo administrativo informado', async () => {
      prisma.delivery.groupBy.mockResolvedValue([
        { status: 'COMPLETED', _count: { _all: 4 } },
        { status: 'CANCELLED', _count: { _all: 2 } },
      ]);
      prisma.delivery.aggregate
        .mockResolvedValueOnce({
          _count: { _all: 8 },
          _sum: { totalValue: { toString: () => '123.45' } },
        })
        .mockResolvedValueOnce({
          _sum: {
            totalValue: { toString: () => '80.00' },
            driverValue: { toString: () => '60.00' },
            platformValue: { toString: () => '20.00' },
          },
        });

      const result = await service.summary(adminUser, { companyId: 'company-1' });

      expect(prisma.delivery.groupBy).toHaveBeenCalledWith(
        expect.objectContaining({ where: { companyId: 'company-1' } }),
      );
      expect(prisma.delivery.aggregate).toHaveBeenLastCalledWith(
        expect.objectContaining({ where: { companyId: 'company-1', status: 'COMPLETED' } }),
      );
      expect(result).toEqual({
        totalCount: 8,
        counts: { COMPLETED: 4, CANCELLED: 2 },
        totalValue: 123.45,
        completedTotalValue: 80,
        completedDriverValue: 60,
        completedPlatformValue: 20,
      });
    });

    it('mantem empresa no proprio escopo quando nao ha filtro administrativo', async () => {
      mockCompanyMembership(companyUser.id, 'company-1');
      prisma.delivery.groupBy.mockResolvedValue([]);
      prisma.delivery.aggregate
        .mockResolvedValueOnce({ _count: { _all: 0 }, _sum: { totalValue: null } })
        .mockResolvedValueOnce({
          _sum: { totalValue: null, driverValue: null, platformValue: null },
        });

      await expect(service.summary(companyUser, {})).resolves.toEqual({
        totalCount: 0,
        counts: {},
        totalValue: 0,
        completedTotalValue: 0,
        completedDriverValue: 0,
        completedPlatformValue: 0,
      });
      expect(prisma.delivery.groupBy).toHaveBeenCalledWith(
        expect.objectContaining({ where: { companyId: 'company-1' } }),
      );
    });

    it('recusa filtro explicito de empresa fora do perfil administrativo', async () => {
      await expect(service.summary(companyUser, { companyId: 'company-1' })).rejects.toBeInstanceOf(
        ForbiddenException,
      );
      expect(prisma.delivery.groupBy).not.toHaveBeenCalled();
    });
  });

  describe('operations', () => {
    beforeEach(() => {
      prisma.delivery.findMany.mockResolvedValue([]);
      prisma.$transaction.mockImplementation(async (input: unknown) =>
        Array.isArray(input)
          ? Promise.all(input)
          : (input as (transaction: typeof tx) => unknown)(tx),
      );
    });

    it('entrega a foto do motoboy junto da posicao dele', async () => {
      /**
       * E o que o mapa da loja desenha no marcador: a loja ve o rosto de quem
       * esta com o pedido dela. Sem o campo, o marcador cai para as iniciais —
       * entao ele precisa chegar, mesmo nulo.
       */
      prisma.delivery.findMany.mockResolvedValue([
        {
          id: 'pedido-1',
          displayNumber: 1,
          companyId: 'empresa-1',
          company: { tradeName: 'Loja' },
          serviceType: { name: 'motoboy' },
          status: 'COLLECTED',
          statusChangedAt: new Date('2026-08-23T15:00:00.000Z'),
          createdAt: new Date('2026-08-23T14:00:00.000Z'),
          scheduledAt: null,
          distanceKm: null,
          totalValue: null,
          driverValue: null,
          platformValue: null,
          returnValue: null,
          surchargeLabel: null,
          surchargeValue: null,
          paymentMethod: 'BILLED',
          customerPaymentMethod: null,
          requiresReturn: false,
          urgent: false,
          requiresDeliveryProof: false,
          requiresCollectionRecipient: false,
          destinationKnownAtCreation: true,
          externalOrderNumber: null,
          recipientName: null,
          recipientPhone: null,
          driverNote: null,
          failureReason: null,
          failureNote: null,
          failedAt: null,
          batchId: null,
          invoiceId: null,
          pickupSurchargeChargedToDriver: false,
          addresses: [],
          trackingPoints: [],
          driver: {
            id: 'motoboy-1',
            user: {
              name: 'Franklim Melo',
              phone: '33999887766',
              avatarUrl: 'https://ik.imagekit.io/exemplo/foto.jpg',
            },
          },
        },
      ]);

      const resultado = await service.operations(adminUser, {});

      const pedido = [...resultado.active, ...resultado.recent][0];
      expect(pedido?.driver).toEqual(
        expect.objectContaining({ avatarUrl: 'https://ik.imagekit.io/exemplo/foto.jpg' }),
      );
    });

    it('preserva por padrao os 20 concluidos ou cancelados mais recentes', async () => {
      await service.operations(adminUser, {});

      expect(prisma.delivery.findMany).toHaveBeenNthCalledWith(
        2,
        expect.objectContaining({
          where: expect.objectContaining({ status: { in: ['COMPLETED', 'CANCELLED'] } }),
          orderBy: { statusChangedAt: 'desc' },
          take: 20,
        }),
      );
    });

    it('mantem todos os terminais quando a empresa acompanha um lote especifico', async () => {
      const batchId = '22222222-2222-4222-8222-222222222222';
      mockCompanyMembership(companyUser.id, 'company-1');

      await service.operations(companyUser, { batchId });

      expect(prisma.delivery.findMany).toHaveBeenNthCalledWith(
        1,
        expect.objectContaining({
          where: expect.objectContaining({ companyId: 'company-1', batchId }),
        }),
      );
      const recentQuery = prisma.delivery.findMany.mock.calls[1]?.[0];
      expect(recentQuery).toEqual(
        expect.objectContaining({
          where: expect.objectContaining({ companyId: 'company-1', batchId }),
          orderBy: { statusChangedAt: 'desc' },
        }),
      );
      expect(recentQuery).not.toHaveProperty('take');
      expect(prisma.delivery.groupBy).toHaveBeenCalledWith({
        by: ['status'],
        where: { companyId: 'company-1', batchId },
        _count: { _all: true },
      });
    });

    it('agrega as contagens por status no banco sem carregar todo o historico', async () => {
      prisma.delivery.groupBy.mockResolvedValue([
        { status: 'AWAITING_DRIVER', _count: { _all: 3 } },
        { status: 'COMPLETED', _count: { _all: 12 } },
      ]);

      const result = await service.operations(adminUser, {});

      expect(prisma.delivery.groupBy).toHaveBeenCalledWith({
        by: ['status'],
        where: {},
        _count: { _all: true },
      });
      expect(result.counts).toEqual({ AWAITING_DRIVER: 3, COMPLETED: 12 });
    });

    it('aceita uma janela terminal sem limite por quantidade para o admin', async () => {
      const changedSince = new Date('2026-08-23T15:45:00.000Z');

      await service.operations(
        adminUser,
        {},
        {
          statuses: ['CANCELLED'],
          changedSince,
          limit: null,
        },
      );

      const recentQuery = prisma.delivery.findMany.mock.calls[1]?.[0];
      expect(recentQuery).toEqual(
        expect.objectContaining({
          where: expect.objectContaining({
            status: { in: ['CANCELLED'] },
            statusChangedAt: { gte: changedSince },
          }),
          orderBy: { statusChangedAt: 'desc' },
        }),
      );
      expect(recentQuery).not.toHaveProperty('take');
    });
  });

  describe('stageTimes', () => {
    it('le os historicos em paginas limitadas', async () => {
      prisma.delivery.findMany.mockResolvedValue([]);

      await service.stageTimes(adminUser, {
        from: '2026-01-01',
        to: '2026-12-31',
        excludeRetroactive: false,
      });

      expect(prisma.delivery.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          orderBy: { id: 'asc' },
          take: 500,
          select: expect.objectContaining({ id: true }),
        }),
      );
    });
  });

  describe('detail', () => {
    it('retorna 404 quando o pedido não existe', async () => {
      prisma.delivery.findUnique.mockResolvedValue(null);

      await expect(service.detail(companyUser, 'inexistente')).rejects.toBeInstanceOf(
        NotFoundException,
      );
    });

    it('empresa dona do pedido consegue ver', async () => {
      mockCompanyMembership(companyUser.id, 'company-1');
      prisma.delivery.findUnique.mockResolvedValue(fullDeliveryRow());

      const result = await service.detail(companyUser, 'delivery-1');

      expect(result.id).toBe('delivery-1');
      expect(result.addresses).toHaveLength(2);
    });

    it('empresa que não é dona do pedido é bloqueada', async () => {
      mockCompanyMembership(otherCompanyUser.id, 'company-2');
      prisma.delivery.findUnique.mockResolvedValue(fullDeliveryRow({ companyId: 'company-1' }));

      await expect(service.detail(otherCompanyUser, 'delivery-1')).rejects.toBeInstanceOf(
        ForbiddenException,
      );
    });

    it('admin consegue ver qualquer pedido', async () => {
      prisma.delivery.findUnique.mockResolvedValue(fullDeliveryRow());

      const result = await service.detail(adminUser, 'delivery-1');

      expect(result.id).toBe('delivery-1');
    });

    it.each([
      ['não concluído', 'ACCEPTED', null, 'PENDING', false, 'DELIVERY_NOT_COMPLETED'],
      ['faturado', 'COMPLETED', 'invoice-1', 'PENDING', false, 'INVOICED'],
      ['repasse já processado', 'COMPLETED', null, 'COMPLETED', false, 'DRIVER_REPASSE_NOT_PENDING'],
      ['sem repasse', 'COMPLETED', null, null, false, 'DRIVER_REPASSE_NOT_PENDING'],
      ['concluído, sem fatura e com repasse pendente', 'COMPLETED', null, 'PENDING', true, null],
    ])(
      'admin: ajuste financeiro de pedido %s',
      async (_caso, status, invoiceId, repasse, allowed, blockedReason) => {
        prisma.delivery.findUnique.mockResolvedValue(fullDeliveryRow({ status, invoiceId }));
        prisma.walletTransaction.findUnique.mockResolvedValue(
          repasse === null ? null : { status: repasse },
        );

        const result = await service.detail(adminUser, 'delivery-1');

        expect(result.financialAdjustment).toEqual({ allowed, blockedReason });
      },
    );

    it('a empresa não recebe a informação de ajuste financeiro', async () => {
      mockCompanyMembership(companyUser.id, 'company-1');
      prisma.delivery.findUnique.mockResolvedValue(fullDeliveryRow({ status: 'COMPLETED' }));

      const result = await service.detail(companyUser, 'delivery-1');

      expect(result.financialAdjustment).toBeUndefined();
      expect(prisma.walletTransaction.findUnique).not.toHaveBeenCalled();
    });

    it.each([
      ['admin', adminUser],
      ['empresa dona', companyUser],
    ])('%s identifica e salva a rua de um destino capturado por GPS', async (_label, user) => {
      if (user.type === 'COMPANY_MEMBER') {
        mockCompanyMembership(user.id, 'company-1');
      }
      prisma.delivery.findUnique.mockResolvedValue(
        fullDeliveryRow({
          destinationKnownAtCreation: false,
          status: 'COMPLETED',
          addresses: [
            {
              id: 'dropoff-gps-1',
              type: 'DROPOFF',
              street: null,
              number: null,
              complement: null,
              city: null,
              state: null,
              zip: null,
              lat: -20.1509698,
              lng: -41.6146408,
              referenceNote: null,
            },
          ],
        }),
      );
      googleMapsService.reverseGeocode.mockResolvedValue({
        street: 'Avenida Antonio Florencio Alvim',
        number: '205',
        city: 'Lajinha',
        state: 'MG',
        zip: '36980-000',
      });

      const result = await service.detail(user, 'delivery-1');

      expect(googleMapsService.reverseGeocode).toHaveBeenCalledWith({
        lat: -20.1509698,
        lng: -41.6146408,
      });
      expect(prisma.deliveryAddress.updateMany).toHaveBeenCalledWith({
        where: { id: 'dropoff-gps-1', street: null },
        data: {
          street: 'Avenida Antonio Florencio Alvim',
          number: '205',
          city: 'Lajinha',
          state: 'MG',
          zip: '36980-000',
        },
      });
      expect(result.addresses[0]).toMatchObject({
        street: 'Avenida Antonio Florencio Alvim',
        number: '205',
        city: 'Lajinha',
        state: 'MG',
        zip: '36980-000',
        lat: -20.1509698,
        lng: -41.6146408,
      });
    });

    it('mantem as coordenadas quando o Google nao consegue identificar a rua', async () => {
      prisma.delivery.findUnique.mockResolvedValue(
        fullDeliveryRow({
          destinationKnownAtCreation: false,
          status: 'COMPLETED',
          addresses: [
            {
              id: 'dropoff-gps-1',
              type: 'DROPOFF',
              street: null,
              number: null,
              complement: null,
              city: null,
              state: null,
              zip: null,
              lat: -20.1509698,
              lng: -41.6146408,
              referenceNote: null,
            },
          ],
        }),
      );
      googleMapsService.reverseGeocode.mockRejectedValue(new Error('Google indisponivel'));

      const result = await service.detail(adminUser, 'delivery-1');

      expect(result.addresses[0]).toMatchObject({
        street: null,
        lat: -20.1509698,
        lng: -41.6146408,
      });
      expect(prisma.deliveryAddress.updateMany).not.toHaveBeenCalled();
    });
  });

  describe('redispatch', () => {
    it('retorna 404 quando o pedido não existe', async () => {
      prisma.delivery.findUnique.mockResolvedValue(null);

      await expect(service.redispatch(companyUser, 'inexistente')).rejects.toBeInstanceOf(
        NotFoundException,
      );
    });

    it('recusa quem não é da empresa dona do pedido', async () => {
      mockCompanyMembership(otherCompanyUser.id, 'company-2');
      prisma.delivery.findUnique.mockResolvedValue(fullDeliveryRow({ status: 'AWAITING_DRIVER' }));

      await expect(service.redispatch(otherCompanyUser, 'delivery-1')).rejects.toBeInstanceOf(
        ForbiddenException,
      );
      expect(dispatchService.dispatchDelivery).not.toHaveBeenCalled();
    });

    it.each(['ACCEPTED', 'COLLECTED', 'DELIVERED', 'COMPLETED', 'CANCELLED'] as const)(
      'recusa reenviar um pedido em %s',
      async (status) => {
        mockCompanyMembership(companyUser.id, 'company-1');
        prisma.delivery.findUnique.mockResolvedValue(fullDeliveryRow({ status }));

        await expect(service.redispatch(companyUser, 'delivery-1')).rejects.toBeInstanceOf(
          ConflictException,
        );
        // O que importa aqui: um pedido ja aceito NAO pode ser reofertado, ou
        // dois motoboys apareceriam para a mesma entrega.
        expect(dispatchService.dispatchDelivery).not.toHaveBeenCalled();
      },
    );

    it('reenvia um pedido AWAITING_DRIVER ao despacho', async () => {
      mockCompanyMembership(companyUser.id, 'company-1');
      prisma.delivery.findUnique.mockResolvedValue(fullDeliveryRow({ status: 'AWAITING_DRIVER' }));

      await service.redispatch(companyUser, 'delivery-1');

      expect(dispatchService.dispatchDelivery).toHaveBeenCalledWith('delivery-1');
    });
  });

  /**
   * Antecipar um agendado. O pedido ja tem preco e destino desde a criacao;
   * o que esta em jogo e QUEM pode antecipar, QUANDO, e que tocar duas vezes
   * nao vire erro.
   */
  describe('releaseScheduled', () => {
    const agendado = (extra: Record<string, unknown> = {}) =>
      fullDeliveryRow({
        status: 'SCHEDULED',
        scheduledAt: new Date('2026-09-23T22:30:00.000Z'), // 19:30 em São Paulo
        company: { tradeName: 'Loja Teste', regionId: 'region-1', status: 'ACTIVE' },
        ...extra,
      });

    it('a loja dona libera, e o histórico diz quem e qual era a hora marcada', async () => {
      mockCompanyMembership(companyUser.id, 'company-1');
      prisma.delivery.findUnique.mockResolvedValue(agendado());

      await service.releaseScheduled(companyUser, 'delivery-1');

      expect(dispatchService.releaseScheduledNow).toHaveBeenCalledWith('delivery-1', {
        userId: companyUser.id,
        note: 'Liberado pela empresa antes do horário agendado (19:30).',
      });
    });

    it('o admin libera o pedido de qualquer loja', async () => {
      prisma.delivery.findUnique.mockResolvedValue(agendado());

      await service.releaseScheduled(adminUser, 'delivery-1');

      expect(dispatchService.releaseScheduledNow).toHaveBeenCalledWith(
        'delivery-1',
        expect.objectContaining({ note: expect.stringContaining('pela administração') }),
      );
    });

    it('recusa loja que não é dona do pedido', async () => {
      mockCompanyMembership(otherCompanyUser.id, 'company-2');
      prisma.delivery.findUnique.mockResolvedValue(agendado());

      await expect(service.releaseScheduled(otherCompanyUser, 'delivery-1')).rejects.toBeInstanceOf(
        ForbiddenException,
      );
      expect(dispatchService.releaseScheduledNow).not.toHaveBeenCalled();
    });

    it('recusa o motoboy', async () => {
      await expect(service.releaseScheduled(driverUser, 'delivery-1')).rejects.toBeInstanceOf(
        ForbiddenException,
      );
      expect(prisma.delivery.findUnique).not.toHaveBeenCalled();
    });

    /** Duplo toque, ou a hora marcada chegando junto: o pedido já está buscando. */
    it('pedido que já saiu para a busca responde o próprio pedido, sem erro', async () => {
      mockCompanyMembership(companyUser.id, 'company-1');
      prisma.delivery.findUnique.mockResolvedValue(agendado({ status: 'AWAITING_DRIVER' }));

      await expect(service.releaseScheduled(companyUser, 'delivery-1')).resolves.toBeDefined();
      expect(dispatchService.releaseScheduledNow).not.toHaveBeenCalled();
    });

    it.each(['ACCEPTED', 'COLLECTED', 'COMPLETED', 'CANCELLED'] as const)(
      'recusa liberar um pedido em %s',
      async (status) => {
        mockCompanyMembership(companyUser.id, 'company-1');
        prisma.delivery.findUnique.mockResolvedValue(agendado({ status }));

        await expect(service.releaseScheduled(companyUser, 'delivery-1')).rejects.toBeInstanceOf(
          ConflictException,
        );
        expect(dispatchService.releaseScheduledNow).not.toHaveBeenCalled();
      },
    );

    /**
     * Liberar agora e lancar agora: fora do expediente a loja e recusada como
     * seria ao criar. O admin passa por cima, como nas outras intervencoes.
     */
    it('fora do horário, recusa a loja e deixa o admin passar', async () => {
      platformSettingsService.get.mockResolvedValue({ businessHoursEnabled: true });
      // Faixa de largura zero: `rangeCoversMinute` nunca a considera aberta,
      // entao o teste nao depende do dia nem da hora em que roda.
      prisma.businessHour.findMany.mockResolvedValue([
        { weekday: 0, startMinute: 600, endMinute: 600 },
      ]);
      mockCompanyMembership(companyUser.id, 'company-1');
      prisma.delivery.findUnique.mockResolvedValue(agendado());

      await expect(service.releaseScheduled(companyUser, 'delivery-1')).rejects.toBeInstanceOf(
        ConflictException,
      );
      expect(dispatchService.releaseScheduledNow).not.toHaveBeenCalled();

      await service.releaseScheduled(adminUser, 'delivery-1');
      expect(dispatchService.releaseScheduledNow).toHaveBeenCalledTimes(1);
    });

    /**
     * O job da hora marcada ganhou a corrida entre a leitura e a escrita. Se o
     * pedido esta buscando, deu certo do mesmo jeito; se foi cancelado, a
     * resposta tem que dizer que nao esta mais agendado.
     */
    it('perdendo a corrida, relê o estado real para responder', async () => {
      mockCompanyMembership(companyUser.id, 'company-1');
      dispatchService.releaseScheduledNow.mockResolvedValue(false);
      prisma.delivery.findUnique
        .mockResolvedValueOnce(agendado())
        .mockResolvedValueOnce({ status: 'CANCELLED' });

      await expect(service.releaseScheduled(companyUser, 'delivery-1')).rejects.toThrow(
        'já não está mais agendado',
      );
    });
  });

  /**
   * A loja online e o aiqfome cancelam a corrida do pedido que a loja cancelou.
   * O que importa aqui: a corrida agendada SAI dos agendados e o job da hora
   * marcada é removido, para nenhum motoboy ser chamado por um pedido morto.
   */
  describe('cancelamento pela loja (loja online e aiqfome)', () => {
    it('a corrida agendada é cancelada, e o job da hora marcada sai da fila', async () => {
      prisma.delivery.findFirst.mockResolvedValue(fullDeliveryRow({ status: 'SCHEDULED' }));

      const resultado = await service.cancelFromStoreOrder(
        'company-1',
        'delivery-1',
        'Pedido #42 da loja online cancelado pela loja: Item em falta',
      );

      expect(resultado).toBe('CANCELLED');
      expect(prisma.delivery.findFirst).toHaveBeenCalledWith(
        expect.objectContaining({ where: { id: 'delivery-1', companyId: 'company-1' } }),
      );
      expect(tx.delivery.updateMany).toHaveBeenCalledWith({
        where: { id: 'delivery-1', status: 'SCHEDULED' },
        data: { status: 'CANCELLED', statusChangedAt: expect.any(Date) },
      });
      expect(tx.deliveryStatusHistory.create).toHaveBeenCalledWith({
        data: {
          deliveryId: 'delivery-1',
          fromStatus: 'SCHEDULED',
          toStatus: 'CANCELLED',
          changedByUserId: null,
          note: 'Pedido #42 da loja online cancelado pela loja: Item em falta',
        },
      });
      expect(dispatchService.cancelScheduledActivation).toHaveBeenCalledWith('delivery-1');
      expect(dispatchService.cancelPendingOfferForDelivery).not.toHaveBeenCalled();
      expect(realtimeGateway.emitDeliveryUpdated).toHaveBeenCalledWith(
        'company-1',
        expect.objectContaining({ deliveryId: 'delivery-1', status: 'CANCELLED' }),
      );
    });

    it('com o motoboy já a caminho, nada muda: é com a central', async () => {
      prisma.delivery.findFirst.mockResolvedValue(fullDeliveryRow({ status: 'ACCEPTED' }));

      await expect(service.cancelFromStoreOrder('company-1', 'delivery-1', 'x')).resolves.toBe(
        'REVIEW',
      );

      expect(tx.delivery.updateMany).not.toHaveBeenCalled();
      expect(dispatchService.cancelScheduledActivation).not.toHaveBeenCalled();
    });

    it('corrida já cancelada ou concluída não é mexida', async () => {
      prisma.delivery.findFirst.mockResolvedValueOnce(fullDeliveryRow({ status: 'CANCELLED' }));
      await expect(service.cancelFromStoreOrder('company-1', 'delivery-1', 'x')).resolves.toBe(
        'TERMINAL',
      );

      prisma.delivery.findFirst.mockResolvedValueOnce(null);
      await expect(service.cancelFromStoreOrder('company-1', 'delivery-1', 'x')).resolves.toBe(
        'NOT_FOUND',
      );
      expect(tx.delivery.updateMany).not.toHaveBeenCalled();
    });

    it('se a hora marcada chega no meio do cancelamento, relê e cancela a que já busca motoboy', async () => {
      // Lida como agendada; quando a escrita chega, o job da hora já a passou
      // para "buscando motoboy" — ainda sem motoboy, e portanto cancelável.
      prisma.delivery.findFirst
        .mockResolvedValueOnce(fullDeliveryRow({ status: 'SCHEDULED' }))
        .mockResolvedValueOnce(fullDeliveryRow({ status: 'AWAITING_DRIVER' }));
      tx.delivery.updateMany.mockResolvedValueOnce({ count: 0 });

      const resultado = await service.cancelFromStoreOrder('company-1', 'delivery-1', 'x');

      expect(resultado).toBe('CANCELLED');
      expect(tx.delivery.updateMany).toHaveBeenNthCalledWith(2, {
        where: { id: 'delivery-1', status: 'AWAITING_DRIVER' },
        data: { status: 'CANCELLED', statusChangedAt: expect.any(Date) },
      });
      // A oferta que já tinha saído para um motoboy deixa de valer.
      expect(dispatchService.cancelPendingOfferForDelivery).toHaveBeenCalledWith('delivery-1');
    });

    it('se um motoboy aceita no meio do cancelamento, devolve REVIEW e não cancela', async () => {
      prisma.delivery.findFirst
        .mockResolvedValueOnce(fullDeliveryRow({ status: 'AWAITING_DRIVER' }))
        .mockResolvedValueOnce(fullDeliveryRow({ status: 'ACCEPTED' }));
      tx.delivery.updateMany.mockResolvedValueOnce({ count: 0 });

      await expect(service.cancelFromStoreOrder('company-1', 'delivery-1', 'x')).resolves.toBe(
        'REVIEW',
      );

      expect(tx.deliveryStatusHistory.create).not.toHaveBeenCalled();
    });

    it('o cancelamento no aiqfome também tira o agendado, com a frase padrão sem motivo', async () => {
      prisma.delivery.findUnique.mockResolvedValue(fullDeliveryRow({ status: 'SCHEDULED' }));

      const resultado = await service.cancelFromIntegration('integracao-1', '68670787');

      expect(resultado).toBe('CANCELLED');
      expect(prisma.delivery.findUnique).toHaveBeenCalledWith(
        expect.objectContaining({
          where: {
            integrationId_externalOrderId: {
              integrationId: 'integracao-1',
              externalOrderId: '68670787',
            },
          },
        }),
      );
      expect(tx.deliveryStatusHistory.create).toHaveBeenCalledWith({
        data: expect.objectContaining({ toStatus: 'CANCELLED', note: 'Cancelado no aiqfome.' }),
      });
      expect(dispatchService.cancelScheduledActivation).toHaveBeenCalledWith('delivery-1');
    });
  });

  describe('cancel', () => {
    it('retorna 404 quando o pedido não existe', async () => {
      prisma.delivery.findUnique.mockResolvedValue(null);

      await expect(service.cancel(companyUser, 'inexistente')).rejects.toBeInstanceOf(
        NotFoundException,
      );
    });

    it('rejeita cancelar um pedido já CANCELLED', async () => {
      mockCompanyMembership(companyUser.id, 'company-1');
      prisma.delivery.findUnique.mockResolvedValue(fullDeliveryRow({ status: 'CANCELLED' }));

      await expect(service.cancel(companyUser, 'delivery-1')).rejects.toBeInstanceOf(
        ConflictException,
      );
    });

    it('rejeita cancelar um pedido já COMPLETED', async () => {
      mockCompanyMembership(companyUser.id, 'company-1');
      prisma.delivery.findUnique.mockResolvedValue(fullDeliveryRow({ status: 'COMPLETED' }));

      await expect(service.cancel(companyUser, 'delivery-1')).rejects.toBeInstanceOf(
        ConflictException,
      );
    });

    it('empresa cancela um pedido AWAITING_DRIVER com sucesso', async () => {
      mockCompanyMembership(companyUser.id, 'company-1');
      prisma.delivery.findUnique
        .mockResolvedValueOnce(fullDeliveryRow({ status: 'AWAITING_DRIVER' }))
        .mockResolvedValueOnce(fullDeliveryRow({ status: 'CANCELLED' }));

      const result = await service.cancel(companyUser, 'delivery-1');

      expect(tx.delivery.updateMany).toHaveBeenCalledWith({
        where: { id: 'delivery-1', status: 'AWAITING_DRIVER' },
        data: { status: 'CANCELLED', statusChangedAt: expect.any(Date) },
      });
      expect(tx.deliveryStatusHistory.create).toHaveBeenCalledWith({
        data: {
          deliveryId: 'delivery-1',
          fromStatus: 'AWAITING_DRIVER',
          toStatus: 'CANCELLED',
          changedByUserId: companyUser.id,
          // A loja cancela sem motivo pelo aplicativo, e isso continua valendo:
          // o campo existe e fica nulo. Quem exige texto e a tela do admin.
          note: null,
        },
      });
      expect(result.status).toBe('CANCELLED');
      expect(dispatchService.cancelPendingOfferForDelivery).toHaveBeenCalledWith('delivery-1');
      expect(dispatchService.cancelScheduledActivation).not.toHaveBeenCalled();
    });

    it('cancelar um pedido SCHEDULED cancela a ativação agendada em vez da oferta', async () => {
      mockCompanyMembership(companyUser.id, 'company-1');
      prisma.delivery.findUnique
        .mockResolvedValueOnce(fullDeliveryRow({ status: 'SCHEDULED' }))
        .mockResolvedValueOnce(fullDeliveryRow({ status: 'CANCELLED' }));

      await service.cancel(companyUser, 'delivery-1');

      expect(dispatchService.cancelScheduledActivation).toHaveBeenCalledWith('delivery-1');
      expect(dispatchService.cancelPendingOfferForDelivery).not.toHaveBeenCalled();
    });

    it('empresa não pode cancelar um pedido já ACCEPTED', async () => {
      mockCompanyMembership(companyUser.id, 'company-1');
      prisma.delivery.findUnique.mockResolvedValue(fullDeliveryRow({ status: 'ACCEPTED' }));

      await expect(service.cancel(companyUser, 'delivery-1')).rejects.toBeInstanceOf(
        ConflictException,
      );
    });

    it('falha fechado se o pedido muda enquanto o cancelamento e confirmado', async () => {
      mockCompanyMembership(companyUser.id, 'company-1');
      prisma.delivery.findUnique.mockResolvedValue(fullDeliveryRow({ status: 'AWAITING_DRIVER' }));
      tx.delivery.updateMany.mockResolvedValueOnce({ count: 0 });

      await expect(service.cancel(companyUser, 'delivery-1')).rejects.toBeInstanceOf(
        ConflictException,
      );

      expect(tx.deliveryStatusHistory.create).not.toHaveBeenCalled();
      expect(dispatchService.cancelPendingOfferForDelivery).not.toHaveBeenCalled();
    });

    it('admin pode cancelar um pedido ACCEPTED', async () => {
      prisma.delivery.findUnique
        .mockResolvedValueOnce(fullDeliveryRow({ status: 'ACCEPTED', driverId: 'driver-1' }))
        .mockResolvedValueOnce(fullDeliveryRow({ status: 'CANCELLED' }));

      const result = await service.cancel(adminUser, 'delivery-1');

      expect(result.status).toBe('CANCELLED');
      expect(realtimeGateway.emitToDriver).toHaveBeenCalledWith('driver-1', 'delivery:cancelled', {
        deliveryIds: ['delivery-1'],
      });
    });

    it.each(['ACCEPTED', 'COLLECTED', 'DELIVERED', 'FAILED'] as const)(
      'motoboy pode cancelar o próprio pedido em %s',
      async (status) => {
        prisma.driver.findUnique.mockResolvedValue(driverRow);
        prisma.delivery.findUnique
          .mockResolvedValueOnce(fullDeliveryRow({ status, driverId: 'driver-1' }))
          .mockResolvedValueOnce(fullDeliveryRow({ status: 'CANCELLED', driverId: 'driver-1' }));

        await expect(
          service.cancel(driverUser, 'delivery-1', 'Cancelado pelo motoboy.'),
        ).resolves.toMatchObject({ status: 'CANCELLED' });

        expect(tx.deliveryStatusHistory.create).toHaveBeenCalledWith({
          data: expect.objectContaining({
            deliveryId: 'delivery-1',
            fromStatus: status,
            toStatus: 'CANCELLED',
            changedByUserId: driverUser.id,
            note: 'Cancelado pelo motoboy.',
          }),
        });
      },
    );

    it('motoboy não pode cancelar pedido atribuído a outro entregador', async () => {
      prisma.driver.findUnique.mockResolvedValue(driverRow);
      prisma.delivery.findUnique.mockResolvedValue(
        fullDeliveryRow({ status: 'COLLECTED', driverId: 'driver-2' }),
      );

      await expect(service.cancel(driverUser, 'delivery-1')).rejects.toBeInstanceOf(
        ForbiddenException,
      );
      expect(tx.delivery.update).not.toHaveBeenCalled();
    });

    it('empresa não pode cancelar pedido de outra empresa', async () => {
      mockCompanyMembership(otherCompanyUser.id, 'company-2');
      prisma.delivery.findUnique.mockResolvedValue(fullDeliveryRow({ companyId: 'company-1' }));

      await expect(service.cancel(otherCompanyUser, 'delivery-1')).rejects.toBeInstanceOf(
        ForbiddenException,
      );
    });

    it('cancelar um pedido de lote cancela todos os pedidos e suas ofertas', async () => {
      mockCompanyMembership(companyUser.id, 'company-1');
      prisma.delivery.findUnique
        .mockResolvedValueOnce(fullDeliveryRow({ id: 'delivery-1', batchId: 'batch-1' }))
        .mockResolvedValueOnce(
          fullDeliveryRow({ id: 'delivery-1', batchId: 'batch-1', status: 'CANCELLED' }),
        );
      prisma.delivery.findMany.mockResolvedValue([
        fullDeliveryRow({ id: 'delivery-1', batchId: 'batch-1' }),
        fullDeliveryRow({ id: 'delivery-2', batchId: 'batch-1' }),
      ]);

      await service.cancel(companyUser, 'delivery-1');

      expect(tx.delivery.updateMany).toHaveBeenCalledTimes(2);
      expect(tx.delivery.updateMany).toHaveBeenCalledWith(
        expect.objectContaining({ where: { id: 'delivery-2', status: 'AWAITING_DRIVER' } }),
      );
      expect(dispatchService.cancelPendingOfferForDelivery).toHaveBeenCalledWith('delivery-1');
      expect(dispatchService.cancelPendingOfferForDelivery).toHaveBeenCalledWith('delivery-2');
    });

    it('lote com um item já COMPLETED: cancela só os itens ainda ativos, sem travar o lote inteiro', async () => {
      mockCompanyMembership(companyUser.id, 'company-1');
      prisma.delivery.findUnique
        .mockResolvedValueOnce(
          fullDeliveryRow({ id: 'delivery-2', batchId: 'batch-1', status: 'AWAITING_DRIVER' }),
        )
        .mockResolvedValueOnce(
          fullDeliveryRow({ id: 'delivery-2', batchId: 'batch-1', status: 'CANCELLED' }),
        );
      prisma.delivery.findMany.mockResolvedValue([
        fullDeliveryRow({ id: 'delivery-1', batchId: 'batch-1', status: 'COMPLETED' }),
        fullDeliveryRow({ id: 'delivery-2', batchId: 'batch-1', status: 'AWAITING_DRIVER' }),
      ]);

      await service.cancel(companyUser, 'delivery-2');

      expect(tx.delivery.updateMany).toHaveBeenCalledTimes(1);
      expect(tx.delivery.updateMany).toHaveBeenCalledWith(
        expect.objectContaining({ where: { id: 'delivery-2', status: 'AWAITING_DRIVER' } }),
      );
      expect(dispatchService.cancelPendingOfferForDelivery).toHaveBeenCalledWith('delivery-2');
      expect(dispatchService.cancelPendingOfferForDelivery).not.toHaveBeenCalledWith('delivery-1');
    });

    it('lote onde todos os itens já estão CANCELLED/COMPLETED: rejeita (nada pra cancelar)', async () => {
      mockCompanyMembership(companyUser.id, 'company-1');
      prisma.delivery.findUnique.mockResolvedValue(
        fullDeliveryRow({ id: 'delivery-1', batchId: 'batch-1', status: 'COMPLETED' }),
      );
      prisma.delivery.findMany.mockResolvedValue([
        fullDeliveryRow({ id: 'delivery-1', batchId: 'batch-1', status: 'COMPLETED' }),
        fullDeliveryRow({ id: 'delivery-2', batchId: 'batch-1', status: 'CANCELLED' }),
      ]);

      await expect(service.cancel(companyUser, 'delivery-1')).rejects.toBeInstanceOf(
        ConflictException,
      );
      expect(tx.delivery.update).not.toHaveBeenCalled();
    });
  });

  describe('collect', () => {
    it('rejeita quem não é motoboy', async () => {
      await expect(service.collect(companyUser, 'delivery-1')).rejects.toBeInstanceOf(
        ForbiddenException,
      );
    });

    it('retorna 404 quando o pedido não existe', async () => {
      prisma.driver.findUnique.mockResolvedValue(driverRow);
      prisma.delivery.findUnique.mockResolvedValue(null);

      await expect(service.collect(driverUser, 'delivery-1')).rejects.toBeInstanceOf(
        NotFoundException,
      );
    });

    it('rejeita quando o pedido não está atribuído a este motoboy', async () => {
      prisma.driver.findUnique.mockResolvedValue(driverRow);
      prisma.delivery.findUnique.mockResolvedValue(fullDeliveryRow({ driverId: 'outro-driver' }));

      await expect(service.collect(driverUser, 'delivery-1')).rejects.toBeInstanceOf(
        ForbiddenException,
      );
    });

    it('rejeita se algum item do lote ainda não está ACCEPTED', async () => {
      prisma.driver.findUnique.mockResolvedValue(driverRow);
      prisma.delivery.findUnique.mockResolvedValue(
        fullDeliveryRow({ driverId: 'driver-1', batchId: 'batch-1', status: 'ACCEPTED' }),
      );
      prisma.delivery.findMany.mockResolvedValue([
        fullDeliveryRow({
          id: 'delivery-1',
          driverId: 'driver-1',
          batchId: 'batch-1',
          status: 'ACCEPTED',
        }),
        fullDeliveryRow({
          id: 'delivery-2',
          driverId: 'driver-1',
          batchId: 'batch-1',
          status: 'AWAITING_DRIVER',
        }),
      ]);

      await expect(service.collect(driverUser, 'delivery-1')).rejects.toBeInstanceOf(
        ConflictException,
      );
    });

    it('transição atômica ACCEPTED -> COLLECTED pra todos os itens do lote', async () => {
      prisma.driver.findUnique.mockResolvedValue(driverRow);
      prisma.delivery.findUnique.mockImplementation(({ where }: { where: { id: string } }) =>
        Promise.resolve(
          fullDeliveryRow({
            id: where.id,
            driverId: 'driver-1',
            batchId: 'batch-1',
            status: 'COLLECTED',
          }),
        ),
      );
      prisma.delivery.findMany.mockResolvedValue([
        fullDeliveryRow({
          id: 'delivery-1',
          driverId: 'driver-1',
          batchId: 'batch-1',
          status: 'ACCEPTED',
        }),
        fullDeliveryRow({
          id: 'delivery-2',
          driverId: 'driver-1',
          batchId: 'batch-1',
          status: 'ACCEPTED',
        }),
      ]);

      const result = await service.collect(driverUser, 'delivery-1');

      expect(tx.delivery.updateMany).toHaveBeenCalledTimes(2);
      expect(tx.delivery.updateMany).toHaveBeenCalledWith({
        where: { id: 'delivery-1', status: 'ACCEPTED', driverId: 'driver-1' },
        data: { status: 'COLLECTED', statusChangedAt: expect.any(Date) },
      });
      expect(tx.deliveryStatusHistory.create).toHaveBeenCalledWith({
        data: {
          deliveryId: 'delivery-1',
          fromStatus: 'ACCEPTED',
          toStatus: 'COLLECTED',
          changedByUserId: driverUser.id,
        },
      });
      expect(result.deliveries).toHaveLength(2);
    });

    it('rejeita coleta fora do raio configurado', async () => {
      prisma.driver.findUnique.mockResolvedValue(driverRow);
      prisma.delivery.findUnique.mockResolvedValue(
        fullDeliveryRow({ driverId: 'driver-1', status: 'ACCEPTED' }),
      );
      platformSettingsService.get.mockResolvedValue({
        businessHoursEnabled: false,
        collectionProximityRadiusMeters: 200,
      });
      prisma.companyAddress.findFirst.mockResolvedValue({
        ...pickupAddress,
        lat: -20.15,
        lng: -41.74,
      });

      await expect(
        service.collect(driverUser, 'delivery-1', { lat: -21, lng: -42, accuracy: 10 }),
      ).rejects.toBeInstanceOf(ConflictException);
      expect(tx.delivery.updateMany).not.toHaveBeenCalled();
    });

    it('registra a distância quando a coleta está dentro do raio configurado', async () => {
      prisma.driver.findUnique.mockResolvedValue(driverRow);
      const accepted = fullDeliveryRow({ driverId: 'driver-1', status: 'ACCEPTED' });
      const collected = fullDeliveryRow({ driverId: 'driver-1', status: 'COLLECTED' });
      prisma.delivery.findUnique.mockResolvedValueOnce(accepted).mockResolvedValue(collected);
      platformSettingsService.get.mockResolvedValue({
        businessHoursEnabled: false,
        collectionProximityRadiusMeters: 200,
      });
      prisma.companyAddress.findFirst.mockResolvedValue({
        ...pickupAddress,
        lat: -20.15,
        lng: -41.74,
      });

      await service.collect(driverUser, 'delivery-1', {
        lat: -20.15,
        lng: -41.74,
        accuracy: 10,
      });

      expect(tx.deliveryStatusHistory.create).toHaveBeenCalledWith({
        data: expect.objectContaining({
          deliveryId: 'delivery-1',
          note: expect.stringContaining('Coleta validada a 0m'),
        }),
      });
    });

    it('devolve o estado coletado sem criar outro histórico quando a resposta se perdeu', async () => {
      prisma.driver.findUnique.mockResolvedValue(driverRow);
      const collected = fullDeliveryRow({
        driverId: 'driver-1',
        status: 'COLLECTED',
        batchId: null,
      });
      prisma.delivery.findUnique.mockResolvedValue(collected);

      await expect(service.collect(driverUser, 'delivery-1')).resolves.toMatchObject({
        deliveries: [expect.objectContaining({ id: 'delivery-1', status: 'COLLECTED' })],
      });
      expect(tx.delivery.updateMany).not.toHaveBeenCalled();
      expect(tx.deliveryStatusHistory.create).not.toHaveBeenCalled();
    });
  });

  /**
   * Era o unico estado sem saida do ciclo: pedido de preco diferido em
   * COLLECTED cujo insucesso o motoboy nao conseguia registrar — porque
   * dependia de GPS e de uma rota do Google — e o painel tambem nao.
   */
  describe('markFailedByAdmin', () => {
    const base = {
      reason: 'motoboy sem sinal; confirmado por telefone',
      failureReason: 'RECIPIENT_ABSENT' as const,
    };

    it('registra o insucesso de preço diferido com a distância informada', async () => {
      prisma.delivery.findUnique.mockResolvedValue(
        fullDeliveryRow({
          driverId: 'driver-1',
          status: 'COLLECTED',
          destinationKnownAtCreation: false,
          driverValue: null,
          distanceKm: null,
        }),
      );
      pricingService.quote.mockResolvedValue({
        totalValue: 15,
        driverValue: 12,
        platformValue: 3,
        returnValue: 3,
        surchargeLabel: null,
        surchargeValue: 0,
      });

      await service.markFailedByAdmin(adminUser, 'delivery-1', { ...base, distanceKm: 4.5 });

      // O preco sai da tabela; o admin so informa a distancia.
      expect(pricingService.quote).toHaveBeenCalledWith(
        expect.objectContaining({ distanceKm: 4.5, requiresReturn: true }),
      );
      expect(tx.delivery.updateMany).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            status: 'FAILED',
            requiresReturn: true,
            distanceKm: 4.5,
            driverValue: 12,
          }),
        }),
      );
      expect(tx.deliveryStatusHistory.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            changedByUserId: 'user-admin-1',
            note: expect.stringContaining('Distância informada pelo administrador: 4.5 km'),
          }),
        }),
      );
    });

    it('recusa o preço diferido sem distância', async () => {
      prisma.delivery.findUnique.mockResolvedValue(
        fullDeliveryRow({
          driverId: 'driver-1',
          status: 'COLLECTED',
          destinationKnownAtCreation: false,
          driverValue: null,
        }),
      );

      await expect(service.markFailedByAdmin(adminUser, 'delivery-1', base)).rejects.toThrow(
        'Informe a distância',
      );
      expect(prisma.$transaction).not.toHaveBeenCalled();
    });

    it('recusa distância num pedido que já tem valor', async () => {
      prisma.delivery.findUnique.mockResolvedValue(
        fullDeliveryRow({ driverId: 'driver-1', status: 'COLLECTED' }),
      );

      await expect(
        service.markFailedByAdmin(adminUser, 'delivery-1', { ...base, distanceKm: 5 }),
      ).rejects.toThrow('já tem valor calculado');
    });

    it('exige coleta antes do insucesso', async () => {
      prisma.delivery.findUnique.mockResolvedValue(
        fullDeliveryRow({ driverId: 'driver-1', status: 'ACCEPTED' }),
      );

      await expect(service.markFailedByAdmin(adminUser, 'delivery-1', base)).rejects.toBeInstanceOf(
        ConflictException,
      );
    });

    it('é idempotente quando o insucesso já foi registrado', async () => {
      prisma.delivery.findUnique.mockResolvedValue(
        fullDeliveryRow({ driverId: 'driver-1', status: 'FAILED', failedAt: new Date() }),
      );

      await expect(service.markFailedByAdmin(adminUser, 'delivery-1', base)).resolves.toBeDefined();
      expect(prisma.$transaction).not.toHaveBeenCalled();
    });

    it('recusa quem não é administrador', async () => {
      await expect(
        service.markFailedByAdmin(driverUser, 'delivery-1', base),
      ).rejects.toBeInstanceOf(ForbiddenException);
    });
  });

  describe('markFailed', () => {
    const failurePayload = {
      reason: 'RECIPIENT_ABSENT' as const,
      lat: -20.15,
      lng: -41.74,
      accuracy: 10,
    };

    it('cobra o retorno no insucesso, repassa 100% ao motoboy e mantém a plataforma', async () => {
      prisma.driver.findUnique.mockResolvedValue(driverRow);
      prisma.delivery.findUnique.mockResolvedValue(
        fullDeliveryRow({ driverId: 'driver-1', status: 'COLLECTED' }),
      );
      pricingService.quote.mockResolvedValue({ returnValue: 3 });

      await service.markFailed(driverUser, 'delivery-1', failurePayload);

      expect(pricingService.quote).toHaveBeenCalledWith({
        companyId: 'company-1',
        regionId: 'region-1',
        serviceTypeId: 'st-1',
        distanceKm: 5,
        requiresReturn: true,
        at: expect.any(Date),
      });
      expect(tx.delivery.updateMany).toHaveBeenCalledWith({
        where: { id: 'delivery-1', status: 'COLLECTED', driverId: 'driver-1' },
        data: expect.objectContaining({
          status: 'FAILED',
          failureReason: 'RECIPIENT_ABSENT',
          requiresReturn: true,
          returnValue: 3,
          totalValue: 15.5,
          driverValue: 13,
          platformValue: 2.5,
        }),
      });
      expect(tx.deliveryStatusHistory.create).toHaveBeenCalledTimes(1);
      expect(financeLedgerService.creditDriverRepasse).not.toHaveBeenCalled();
    });

    it('calcula destino e valor já com retorno quando o destino é definido no insucesso', async () => {
      prisma.driver.findUnique.mockResolvedValue(driverRow);
      const collected = fullDeliveryRow({
        driverId: 'driver-1',
        serviceTypeId: 'st-1',
        status: 'COLLECTED',
        destinationKnownAtCreation: false,
        distanceKm: null,
        totalValue: null,
        driverValue: null,
        platformValue: null,
        addresses: [fullDeliveryRow().addresses[0]],
      });
      const failed = fullDeliveryRow({
        ...collected,
        status: 'FAILED',
        failedAt: new Date('2026-08-25T16:00:00.000Z'),
        distanceKm: { toString: () => '8.00' },
        totalValue: { toString: () => '17.00' },
        driverValue: { toString: () => '14.00' },
        platformValue: { toString: () => '3.00' },
      });
      prisma.delivery.findUnique.mockResolvedValueOnce(collected).mockResolvedValue(failed);
      prisma.companyAddress.findFirst.mockResolvedValue(pickupAddress);
      googleMapsService.getDistance.mockResolvedValue({ distanceKm: 8, durationMinutes: 25 });
      pricingService.quote.mockResolvedValue({
        chargeableDistanceKm: 8,
        distanceFee: 12,
        subtotal: 17,
        returnValue: 3,
        surchargeLabel: null,
        surchargeValue: 0,
        totalValue: 20,
        driverValue: 17,
        platformValue: 3,
      });

      await service.markFailed(driverUser, 'delivery-1', failurePayload);

      expect(googleMapsService.getDistance).toHaveBeenCalledWith({
        origin: { address: expect.stringContaining('Rua da Loja') },
        destination: { lat: failurePayload.lat, lng: failurePayload.lng },
      });
      expect(pricingService.quote).toHaveBeenCalledWith({
        companyId: 'company-1',
        regionId: 'region-1',
        serviceTypeId: 'st-1',
        distanceKm: 8,
        requiresReturn: true,
        at: expect.any(Date),
      });
      expect(tx.delivery.updateMany).toHaveBeenCalledWith({
        where: { id: 'delivery-1', status: 'COLLECTED', driverId: 'driver-1' },
        data: expect.objectContaining({
          status: 'FAILED',
          requiresReturn: true,
          distanceKm: 8,
          totalValue: 20,
          driverValue: 17,
          platformValue: 3,
          returnValue: 3,
        }),
      });
      expect(tx.deliveryAddress.create).toHaveBeenCalledWith({
        data: expect.objectContaining({
          deliveryId: 'delivery-1',
          type: 'DROPOFF',
          lat: failurePayload.lat,
          lng: failurePayload.lng,
        }),
      });
      expect(financeLedgerService.creditDriverRepasse).not.toHaveBeenCalled();
    });

    it('não duplica a taxa quando o pedido já nasceu com retorno', async () => {
      prisma.driver.findUnique.mockResolvedValue(driverRow);
      prisma.delivery.findUnique.mockResolvedValue(
        fullDeliveryRow({
          driverId: 'driver-1',
          status: 'COLLECTED',
          requiresReturn: true,
          returnValue: { toString: () => '3.00' },
          totalValue: { toString: () => '15.50' },
          driverValue: { toString: () => '13.00' },
        }),
      );

      await service.markFailed(driverUser, 'delivery-1', failurePayload);

      expect(pricingService.quote).not.toHaveBeenCalled();
      const updateData = tx.delivery.updateMany.mock.calls[0]?.[0].data;
      expect(updateData).toEqual(
        expect.objectContaining({ status: 'FAILED', requiresReturn: true }),
      );
      expect(updateData).not.toHaveProperty('totalValue');
      expect(updateData).not.toHaveProperty('driverValue');
      expect(updateData).not.toHaveProperty('platformValue');
      expect(updateData).not.toHaveProperty('returnValue');
    });

    it('não registra o insucesso quando não existe taxa de retorno configurada', async () => {
      prisma.driver.findUnique.mockResolvedValue(driverRow);
      prisma.delivery.findUnique.mockResolvedValue(
        fullDeliveryRow({ driverId: 'driver-1', status: 'COLLECTED' }),
      );
      pricingService.quote.mockRejectedValue(new ReturnNotSupportedError());

      await expect(
        service.markFailed(driverUser, 'delivery-1', failurePayload),
      ).rejects.toBeInstanceOf(ConflictException);

      expect(tx.delivery.updateMany).not.toHaveBeenCalled();
      expect(tx.deliveryStatusHistory.create).not.toHaveBeenCalled();
    });

    it('converge para o insucesso vencedor quando outra chamada cobra primeiro', async () => {
      prisma.driver.findUnique.mockResolvedValue(driverRow);
      const collected = fullDeliveryRow({ driverId: 'driver-1', status: 'COLLECTED' });
      const failed = fullDeliveryRow({
        driverId: 'driver-1',
        status: 'FAILED',
        failedAt: new Date('2026-08-28T15:00:00.000Z'),
        requiresReturn: true,
        returnValue: { toString: () => '3.00' },
        totalValue: { toString: () => '15.50' },
        driverValue: { toString: () => '13.00' },
      });
      prisma.delivery.findUnique.mockResolvedValueOnce(collected).mockResolvedValue(failed);
      pricingService.quote.mockResolvedValue({ returnValue: 3 });
      tx.delivery.updateMany.mockResolvedValueOnce({ count: 0 });

      await expect(
        service.markFailed(driverUser, 'delivery-1', failurePayload),
      ).resolves.toMatchObject({ status: 'FAILED', requiresReturn: true, returnValue: 3 });

      expect(pricingService.quote).toHaveBeenCalledTimes(1);
      expect(tx.deliveryStatusHistory.create).not.toHaveBeenCalled();
      expect(financeLedgerService.creditDriverRepasse).not.toHaveBeenCalled();
    });

    it('não registra insucesso sem GPS quando ele é necessário para calcular o valor', async () => {
      prisma.driver.findUnique.mockResolvedValue(driverRow);
      prisma.delivery.findUnique.mockResolvedValue(
        fullDeliveryRow({
          driverId: 'driver-1',
          serviceTypeId: 'st-1',
          status: 'COLLECTED',
          destinationKnownAtCreation: false,
          distanceKm: null,
          totalValue: null,
          driverValue: null,
          platformValue: null,
        }),
      );

      await expect(
        service.markFailed(driverUser, 'delivery-1', {
          reason: 'OTHER',
          note: 'Problema informado pelo motoboy.',
        }),
      ).rejects.toBeInstanceOf(ConflictException);

      expect(tx.delivery.updateMany).not.toHaveBeenCalled();
      expect(tx.deliveryStatusHistory.create).not.toHaveBeenCalled();
      expect(pricingService.quote).not.toHaveBeenCalled();
      expect(financeLedgerService.creditDriverRepasse).not.toHaveBeenCalled();
    });

    it('devolve o insucesso existente sem criar outro histórico no retry', async () => {
      prisma.driver.findUnique.mockResolvedValue(driverRow);
      prisma.delivery.findUnique.mockResolvedValue(
        fullDeliveryRow({
          driverId: 'driver-1',
          status: 'FAILED',
          failedAt: new Date('2026-08-24T12:00:00.000Z'),
        }),
      );

      await expect(
        service.markFailed(driverUser, 'delivery-1', failurePayload),
      ).resolves.toBeDefined();
      expect(tx.delivery.updateMany).not.toHaveBeenCalled();
      expect(tx.deliveryStatusHistory.create).not.toHaveBeenCalled();
      expect(pricingService.quote).not.toHaveBeenCalled();
    });
  });

  describe('destinationPreview', () => {
    function pedidoSemEnderecoColetado(extra: Record<string, unknown> = {}) {
      prisma.driver.findUnique.mockResolvedValue(driverRow);
      prisma.delivery.findUnique.mockResolvedValue(
        fullDeliveryRow({
          driverId: 'driver-1',
          status: 'COLLECTED',
          destinationKnownAtCreation: false,
          requiresReturn: false,
          ...extra,
        }),
      );
      prisma.companyAddress.findFirst.mockResolvedValue(pickupAddress);
      googleMapsService.getDistance.mockResolvedValue({ distanceKm: 3, durationMinutes: 12 });
      pricingService.quote.mockResolvedValue({
        totalValue: 10,
        driverValue: 8,
        platformValue: 2,
        returnValue: 0,
        surchargeLabel: null,
        surchargeValue: 0,
      });
    }

    it('identifica a rua e o valor, e reserva o valor para a confirmação', async () => {
      pedidoSemEnderecoColetado();
      googleMapsService.reverseGeocode.mockResolvedValue({
        street: 'Rua Macanaiba',
        number: '14',
        city: 'Lajinha',
        state: 'MG',
        zip: '36980-000',
      });

      await expect(
        service.destinationPreview(driverUser, 'delivery-1', { lat: -20.13, lng: -41.6 }),
      ).resolves.toEqual({
        street: 'Rua Macanaiba',
        number: '14',
        city: 'Lajinha',
        state: 'MG',
        zip: '36980-000',
        quote: { distanceKm: 3, driverValue: 8, returnValue: null },
        quoteUnavailableReason: null,
      });
      expect(googleMapsService.reverseGeocode).toHaveBeenCalledWith({ lat: -20.13, lng: -41.6 });
      // A reserva guarda o PONTO junto: e ele que amarra o valor a confirmacao.
      expect(completionQuotes.reserve).toHaveBeenCalledWith('delivery-1', {
        lat: -20.13,
        lng: -41.6,
        distanceKm: 3,
        totalValue: 10,
        driverValue: 8,
        platformValue: 2,
        returnValue: 0,
        surchargeLabel: null,
        surchargeValue: 0,
      });
      // Conferir nao e fechar: nada do pedido e gravado.
      expect(tx.delivery.updateMany).not.toHaveBeenCalled();
      expect(prisma.deliveryAddress.updateMany).not.toHaveBeenCalled();
    });

    // A conferencia e um conforto; a entrega e o trabalho. Google fora do ar
    // nao pode prender mercadoria na mao do motoboy.
    it('devolve a rua vazia quando o Google falha, em vez de estourar', async () => {
      pedidoSemEnderecoColetado();
      googleMapsService.reverseGeocode.mockRejectedValue(new Error('Google indisponivel'));

      await expect(
        service.destinationPreview(driverUser, 'delivery-1', { lat: -20.13, lng: -41.6 }),
      ).resolves.toMatchObject({ street: null, number: null, city: null, state: null, zip: null });
    });

    /**
     * Rua e valor sao independentes: a falha de um nao pode apagar o outro.
     * Sem valor, a confirmacao calcula sozinha como sempre calculou.
     */
    it('sem conseguir calcular o valor, mantém a rua e diz que o valor ficou indisponível', async () => {
      pedidoSemEnderecoColetado();
      googleMapsService.reverseGeocode.mockResolvedValue({
        street: 'Rua Macanaiba',
        number: '14',
        city: 'Lajinha',
        state: 'MG',
        zip: '36980-000',
      });
      googleMapsService.getDistance.mockRejectedValue(new Error('Routes indisponivel'));

      await expect(
        service.destinationPreview(driverUser, 'delivery-1', { lat: -20.13, lng: -41.6 }),
      ).resolves.toMatchObject({
        street: 'Rua Macanaiba',
        quote: null,
        quoteUnavailableReason: 'UNAVAILABLE',
      });
      expect(completionQuotes.reserve).not.toHaveBeenCalled();
    });

    /**
     * A confirmacao com um ponto impreciso SERA recusada. Mostrar um valor
     * para ela seria prometer uma corrida que nao fecha — melhor o modal
     * pedir o GPS de novo antes do toque. E nem chega a gastar a rota paga.
     */
    it('com GPS impreciso não calcula nem reserva, e diz o motivo', async () => {
      pedidoSemEnderecoColetado();
      platformSettingsService.get.mockResolvedValue({
        businessHoursEnabled: false,
        deferredDestinationMaxAccuracyMeters: 100,
      });

      await expect(
        service.destinationPreview(driverUser, 'delivery-1', {
          lat: -20.13,
          lng: -41.6,
          accuracy: 250,
        }),
      ).resolves.toMatchObject({ quote: null, quoteUnavailableReason: 'IMPRECISE_LOCATION' });
      expect(googleMapsService.getDistance).not.toHaveBeenCalled();
      expect(completionQuotes.reserve).not.toHaveBeenCalled();
    });

    /** O valor do motoboy ja inclui o retorno; a parte do retorno vem separada. */
    it('no pedido com retorno, mostra quanto do valor é retorno', async () => {
      pedidoSemEnderecoColetado({ requiresReturn: true });
      pricingService.quote.mockResolvedValue({
        totalValue: 14,
        driverValue: 11,
        platformValue: 3,
        returnValue: 3,
        surchargeLabel: null,
        surchargeValue: 0,
      });

      await expect(
        service.destinationPreview(driverUser, 'delivery-1', { lat: -20.13, lng: -41.6 }),
      ).resolves.toMatchObject({ quote: { distanceKm: 3, driverValue: 11, returnValue: 3 } });
      expect(pricingService.quote).toHaveBeenCalledWith(
        expect.objectContaining({ requiresReturn: true }),
      );
    });

    it('recusa pedido de outro motoboy', async () => {
      prisma.driver.findUnique.mockResolvedValue(driverRow);
      prisma.delivery.findUnique.mockResolvedValue(
        fullDeliveryRow({
          driverId: 'driver-2',
          status: 'COLLECTED',
          destinationKnownAtCreation: false,
        }),
      );

      await expect(
        service.destinationPreview(driverUser, 'delivery-1', { lat: -20.13, lng: -41.6 }),
      ).rejects.toBeInstanceOf(ForbiddenException);
      expect(googleMapsService.reverseGeocode).not.toHaveBeenCalled();
    });

    // Sem esta trava a rota viraria geocodificacao livre para qualquer motoboy
    // autenticado, paga pela chave do Google do projeto.
    it('recusa pedido que ja tem endereco cadastrado', async () => {
      prisma.driver.findUnique.mockResolvedValue(driverRow);
      prisma.delivery.findUnique.mockResolvedValue(
        fullDeliveryRow({
          driverId: 'driver-1',
          status: 'COLLECTED',
          destinationKnownAtCreation: true,
        }),
      );

      await expect(
        service.destinationPreview(driverUser, 'delivery-1', { lat: -20.13, lng: -41.6 }),
      ).rejects.toBeInstanceOf(ConflictException);
      expect(googleMapsService.reverseGeocode).not.toHaveBeenCalled();
    });

    it('recusa antes da coleta', async () => {
      prisma.driver.findUnique.mockResolvedValue(driverRow);
      prisma.delivery.findUnique.mockResolvedValue(
        fullDeliveryRow({
          driverId: 'driver-1',
          status: 'ACCEPTED',
          destinationKnownAtCreation: false,
        }),
      );

      await expect(
        service.destinationPreview(driverUser, 'delivery-1', { lat: -20.13, lng: -41.6 }),
      ).rejects.toBeInstanceOf(ConflictException);
    });
  });

  describe('markDelivered', () => {
    it('devolve a entrega já concluída sem cobrar ou gravar novamente', async () => {
      prisma.driver.findUnique.mockResolvedValue(driverRow);
      prisma.delivery.findUnique.mockResolvedValue(
        fullDeliveryRow({ driverId: 'driver-1', status: 'COMPLETED', failedAt: null }),
      );

      await expect(service.markDelivered(driverUser, 'delivery-1', {})).resolves.toMatchObject({
        id: 'delivery-1',
        status: 'COMPLETED',
      });
      expect(tx.delivery.updateMany).not.toHaveBeenCalled();
      expect(financeLedgerService.creditDriverRepasse).not.toHaveBeenCalled();
    });

    /**
     * O limite que separa "GPS travado" de "triangulacao de antena" quando a
     * posicao VIRA o destino. Era constante de codigo; o administrador nao
     * conseguia nem ver, nem ajustar — e a mensagem nao explicava por que ele e
     * mais rigido que o raio configurado na mesma tela.
     */
    /**
     * O valor que o motoboy leu no modal e o que ele recebe. Pedido do cliente
     * em 23/09/2026: antes, ele so via o valor na carteira, depois de fechar.
     */
    describe('valor reservado no preview', () => {
      const reservado = {
        lat: -20.15,
        lng: -41.74,
        distanceKm: 3,
        totalValue: 10,
        driverValue: 8,
        platformValue: 2,
        returnValue: 0,
        surchargeLabel: null,
        surchargeValue: 0,
      };

      function pedidoDiferidoColetado() {
        prisma.driver.findUnique.mockResolvedValue(driverRow);
        prisma.delivery.findUnique.mockResolvedValue(
          fullDeliveryRow({
            driverId: 'driver-1',
            status: 'COLLECTED',
            destinationKnownAtCreation: false,
            requiresReturn: false,
            distanceKm: null,
            driverValue: null,
          }),
        );
        prisma.companyAddress.findFirst.mockResolvedValue(pickupAddress);
        googleMapsService.getDistance.mockResolvedValue({ distanceKm: 3, durationMinutes: 12 });
      }

      /**
       * O caso que justifica a reserva: entre o motoboy ler e tocar, uma taxa
       * adicional ligou e a tabela passaria a dar R$ 11. Ele leu R$ 8, e e
       * R$ 8 que ele recebe — sem recalcular, sem chamar o Google de novo.
       */
      it('confirmando o mesmo ponto, cobra o que o motoboy leu mesmo se o preço mudou', async () => {
        pedidoDiferidoColetado();
        completionQuotes.find.mockResolvedValue(reservado);
        pricingService.quote.mockResolvedValue({
          totalValue: 14,
          driverValue: 11,
          platformValue: 3,
          returnValue: 0,
          surchargeLabel: 'Chuva',
          surchargeValue: 4,
        });

        await service.markDelivered(driverUser, 'delivery-1', { lat: -20.15, lng: -41.74 });

        expect(completionQuotes.find).toHaveBeenCalledWith('delivery-1', -20.15, -41.74);
        expect(pricingService.quote).not.toHaveBeenCalled();
        expect(googleMapsService.getDistance).not.toHaveBeenCalled();
        expect(tx.delivery.updateMany).toHaveBeenCalledWith(
          expect.objectContaining({
            data: expect.objectContaining({ driverValue: 8, totalValue: 10, distanceKm: 3 }),
          }),
        );
        expect(tx.deliveryStatusHistory.create).toHaveBeenCalledWith(
          expect.objectContaining({
            data: expect.objectContaining({
              note: expect.stringContaining('Valor conferido pelo motoboy'),
            }),
          }),
        );
        expect(completionQuotes.discard).toHaveBeenCalledWith('delivery-1');
      });

      /**
       * Sem reserva — expirou, Redis fora, aplicativo antigo que nao mostra
       * valor, ponto diferente — a confirmacao calcula como sempre calculou.
       * A reserva nunca e condicao para fechar a entrega.
       */
      it('sem reserva para o ponto, calcula como antes e fecha normalmente', async () => {
        pedidoDiferidoColetado();
        pricingService.quote.mockResolvedValue({
          totalValue: 10,
          driverValue: 8,
          platformValue: 2,
          returnValue: 0,
          surchargeLabel: null,
          surchargeValue: 0,
        });

        await service.markDelivered(driverUser, 'delivery-1', { lat: -20.15, lng: -41.74 });

        expect(pricingService.quote).toHaveBeenCalled();
        expect(tx.deliveryStatusHistory.create).toHaveBeenCalledWith(
          expect.objectContaining({
            data: expect.not.objectContaining({
              note: expect.stringContaining('Valor conferido pelo motoboy'),
            }),
          }),
        );
      });
    });

    describe('precisão exigida quando a posição define o destino', () => {
      function pedidoDiferidoColetado() {
        prisma.driver.findUnique.mockResolvedValue(driverRow);
        prisma.delivery.findUnique.mockResolvedValue(
          fullDeliveryRow({
            driverId: 'driver-1',
            status: 'COLLECTED',
            destinationKnownAtCreation: false,
            requiresReturn: false,
            distanceKm: null,
            driverValue: null,
          }),
        );
        prisma.companyAddress.findFirst.mockResolvedValue(pickupAddress);
        googleMapsService.getDistance.mockResolvedValue({ distanceKm: 3, durationMinutes: 12 });
        pricingService.quote.mockResolvedValue({
          totalValue: 10,
          driverValue: 8,
          platformValue: 2,
          returnValue: 0,
          surchargeLabel: null,
          surchargeValue: 0,
        });
      }

      it('usa o padrão de 100 m quando o admin não configurou nada', async () => {
        pedidoDiferidoColetado();
        platformSettingsService.get.mockResolvedValue({
          businessHoursEnabled: false,
          deferredDestinationMaxAccuracyMeters: null,
        });

        await expect(
          service.markDelivered(driverUser, 'delivery-1', {
            lat: -20.15,
            lng: -41.74,
            accuracy: 150,
          }),
        ).rejects.toThrow('exige 100m ou melhor');
      });

      it('respeita o limite configurado pelo admin', async () => {
        pedidoDiferidoColetado();
        platformSettingsService.get.mockResolvedValue({
          businessHoursEnabled: false,
          deferredDestinationMaxAccuracyMeters: 300,
        });

        // 150 m seria recusado pelo padrao e passa com o limite ampliado.
        await expect(
          service.markDelivered(driverUser, 'delivery-1', {
            lat: -20.15,
            lng: -41.74,
            accuracy: 150,
          }),
        ).resolves.toBeDefined();
      });

      it('explica por que o limite é mais rígido que o raio', async () => {
        pedidoDiferidoColetado();
        platformSettingsService.get.mockResolvedValue({
          businessHoursEnabled: false,
          deferredDestinationMaxAccuracyMeters: 100,
        });

        await expect(
          service.markDelivered(driverUser, 'delivery-1', {
            lat: -20.15,
            lng: -41.74,
            accuracy: 800,
          }),
        ).rejects.toThrow('vira o endereço e o valor');
      });

      it('identifica a precisao insuficiente para o app recapturar o GPS', async () => {
        pedidoDiferidoColetado();
        platformSettingsService.get.mockResolvedValue({
          businessHoursEnabled: false,
          deferredDestinationMaxAccuracyMeters: 100,
        });

        await expect(
          service.markDelivered(driverUser, 'delivery-1', {
            lat: -20.15,
            lng: -41.74,
            accuracy: 208,
          }),
        ).rejects.toMatchObject({
          response: expect.objectContaining({
            code: 'DEFERRED_DESTINATION_GPS_ACCURACY_TOO_LOW',
          }),
        });
      });
    });

    it('rejeita se o pedido não está COLLECTED', async () => {
      prisma.driver.findUnique.mockResolvedValue(driverRow);
      prisma.delivery.findUnique.mockResolvedValue(
        fullDeliveryRow({ driverId: 'driver-1', status: 'ACCEPTED' }),
      );

      await expect(service.markDelivered(driverUser, 'delivery-1', {})).rejects.toBeInstanceOf(
        ConflictException,
      );
    });

    /**
     * Regressao de producao: a entrega marcada em cima do ponto de coleta.
     *
     * A rota de 0 m chega do Google sem `distanceMeters`, e isso derrubava a
     * conclusao com "sem rota válida" — nenhum raio adiantava, porque a recusa
     * vinha antes de qualquer conta de distancia. Agora zero e um numero, o
     * preco sai da taxa base da tabela, e o historico diz o que aconteceu para
     * a cobranca nao aparecer sem explicacao na fatura.
     */
    it('conclui a entrega de 0 km pela taxa base e registra o motivo', async () => {
      prisma.driver.findUnique.mockResolvedValue(driverRow);
      prisma.delivery.findUnique.mockResolvedValue(
        fullDeliveryRow({
          driverId: 'driver-1',
          status: 'COLLECTED',
          destinationKnownAtCreation: false,
          requiresReturn: false,
          distanceKm: null,
          driverValue: null,
        }),
      );
      prisma.companyAddress.findFirst.mockResolvedValue(pickupAddress);
      googleMapsService.getDistance.mockResolvedValue({ distanceKm: 0, durationMinutes: 0 });
      pricingService.quote.mockResolvedValue({
        totalValue: 8,
        driverValue: 6.4,
        platformValue: 1.6,
        returnValue: 0,
        surchargeLabel: null,
        surchargeValue: 0,
      });

      await expect(
        service.markDelivered(driverUser, 'delivery-1', {
          lat: -20.1501,
          lng: -41.7401,
          accuracy: 10,
        }),
      ).resolves.toBeDefined();

      expect(pricingService.quote).toHaveBeenCalledWith(expect.objectContaining({ distanceKm: 0 }));
      expect(tx.deliveryStatusHistory.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            note: expect.stringContaining('mesmo ponto da coleta'),
          }),
        }),
      );
    });

    describe('autonomia com endereço informado', () => {
      // Lajinha, centro. O segundo ponto fica ~1,5 km ao norte.
      const DESTINO = { lat: -20.1389, lng: -41.6069 };
      const LONGE = { lat: -20.1255, lng: -41.6069 };

      function pedidoComDestinoConhecido() {
        prisma.driver.findUnique.mockResolvedValue(driverRow);
        prisma.delivery.findUnique.mockResolvedValue(
          fullDeliveryRow({
            driverId: 'driver-1',
            status: 'COLLECTED',
            destinationKnownAtCreation: true,
            requiresReturn: false,
          }),
        );
        prisma.deliveryAddress.findFirst.mockResolvedValue({
          lat: DESTINO.lat,
          lng: DESTINO.lng,
          street: 'Rua Sucupira',
          number: '11',
        });
        platformSettingsService.get.mockResolvedValue({
          businessHoursEnabled: false,
          deliveryProximityRadiusMeters: 200,
        });
      }

      it('rejeita a confirmação quando o GPS está longe', async () => {
        pedidoComDestinoConhecido();

        await expect(
          service.markDelivered(driverUser, 'delivery-1', { ...LONGE, accuracy: 10 }),
        ).rejects.toBeInstanceOf(ConflictException);
        expect(tx.delivery.updateMany).not.toHaveBeenCalled();
      });

      it('aceita quando está dentro do raio', async () => {
        pedidoComDestinoConhecido();

        await expect(
          service.markDelivered(driverUser, 'delivery-1', { ...DESTINO, accuracy: 10 }),
        ).resolves.toBeDefined();
      });

      it('rejeita a confirmação com GPS mais impreciso que o raio', async () => {
        pedidoComDestinoConhecido();

        await expect(
          service.markDelivered(driverUser, 'delivery-1', { ...DESTINO, accuracy: 900 }),
        ).rejects.toBeInstanceOf(ConflictException);
      });

      it('também confere proximidade na marcação retroativa', async () => {
        pedidoComDestinoConhecido();

        await expect(
          service.markDelivered(driverUser, 'delivery-1', {
            ...LONGE,
            accuracy: 10,
            occurredAt: new Date(Date.now() - 20 * 60_000).toISOString(),
          }),
        ).rejects.toBeInstanceOf(ConflictException);
      });

      /**
       * O endereco que o Google nao encontrou na criacao nao pode virar um
       * pedido impossivel de fechar. Ele fecha marcado, e quem tem como
       * corrigir o cadastro fica sabendo.
       */
      it('entrega sem validar, e registra o motivo, quando o destino não tem coordenada', async () => {
        pedidoComDestinoConhecido();
        prisma.deliveryAddress.findFirst.mockResolvedValue({
          lat: null,
          lng: null,
          street: 'Rua Inexistente',
          number: '1',
        });

        await expect(
          service.markDelivered(driverUser, 'delivery-1', { ...LONGE, accuracy: 10 }),
        ).resolves.toBeDefined();

        expect(tx.deliveryStatusHistory.create).toHaveBeenCalledWith(
          expect.objectContaining({
            data: expect.objectContaining({
              note: expect.stringContaining('SEM validação de proximidade'),
            }),
          }),
        );
        expect(realtimeGateway.emitAdminActivity).toHaveBeenCalledWith(
          expect.stringContaining('SEM validar proximidade'),
        );
      });

      it('rejeita quando o app não envia posição', async () => {
        pedidoComDestinoConhecido();

        await expect(service.markDelivered(driverUser, 'delivery-1', {})).rejects.toBeInstanceOf(
          ConflictException,
        );
      });

      it('respeita o raio ampliado pelo admin', async () => {
        pedidoComDestinoConhecido();
        platformSettingsService.get.mockResolvedValue({
          businessHoursEnabled: false,
          deliveryProximityRadiusMeters: 3000,
        });

        await expect(
          service.markDelivered(driverUser, 'delivery-1', { ...LONGE, accuracy: 10 }),
        ).resolves.toBeDefined();
        expect(platformSettingsService.get).toHaveBeenCalledTimes(1);
      });
    });

    it('destino conhecido, sem retorno: fecha sozinho (COMPLETED) e registra as duas transições', async () => {
      prisma.driver.findUnique.mockResolvedValue(driverRow);
      prisma.delivery.findUnique.mockResolvedValue(
        fullDeliveryRow({
          driverId: 'driver-1',
          status: 'COLLECTED',
          destinationKnownAtCreation: true,
          requiresReturn: false,
        }),
      );

      await service.markDelivered(driverUser, 'delivery-1', {});

      expect(googleMapsService.getDistance).not.toHaveBeenCalled();
      expect(tx.deliveryAddress.create).not.toHaveBeenCalled();
      expect(tx.delivery.updateMany).toHaveBeenCalledWith({
        where: { id: 'delivery-1', status: 'COLLECTED', driverId: 'driver-1' },
        data: expect.objectContaining({ status: 'COMPLETED' }),
      });
      expect(tx.deliveryStatusHistory.create).toHaveBeenCalledWith({
        data: {
          deliveryId: 'delivery-1',
          fromStatus: 'COLLECTED',
          toStatus: 'DELIVERED',
          changedByUserId: driverUser.id,
        },
      });
      expect(tx.deliveryStatusHistory.create).toHaveBeenCalledWith({
        data: {
          deliveryId: 'delivery-1',
          fromStatus: 'DELIVERED',
          toStatus: 'COMPLETED',
          changedByUserId: driverUser.id,
        },
      });
      expect(financeLedgerService.creditDriverRepasse).toHaveBeenCalledWith(
        tx,
        expect.objectContaining({ id: 'delivery-1', driverId: 'driver-1', driverValue: 10 }),
      );
    });

    it('destino conhecido, com retorno: fica em DELIVERED, só uma transição', async () => {
      prisma.driver.findUnique.mockResolvedValue(driverRow);
      prisma.delivery.findUnique.mockResolvedValue(
        fullDeliveryRow({
          driverId: 'driver-1',
          status: 'COLLECTED',
          destinationKnownAtCreation: true,
          requiresReturn: true,
        }),
      );

      await service.markDelivered(driverUser, 'delivery-1', {});

      expect(tx.delivery.updateMany).toHaveBeenCalledWith({
        where: { id: 'delivery-1', status: 'COLLECTED', driverId: 'driver-1' },
        data: expect.objectContaining({ status: 'DELIVERED' }),
      });
      expect(tx.deliveryStatusHistory.create).toHaveBeenCalledTimes(1);
    });

    /**
     * O dinheiro que o motoboy leva de volta à loja. Pedido do cliente em
     * 19/10/2026: "pra segurança que ele vai lembrar de devolver o dinheiro".
     */
    describe('dinheiro a devolver à loja', () => {
      function entregaColetada(requiresReturn: boolean) {
        prisma.driver.findUnique.mockResolvedValue(driverRow);
        prisma.delivery.findUnique.mockResolvedValue(
          fullDeliveryRow({
            driverId: 'driver-1',
            status: 'COLLECTED',
            destinationKnownAtCreation: true,
            requiresReturn,
          }),
        );
      }

      function notaDaEntrega(): unknown {
        const chamada = tx.deliveryStatusHistory.create.mock.calls.find(
          ([argumento]: [{ data: { toStatus: string } }]) => argumento.data.toStatus === 'DELIVERED',
        );
        return chamada?.[0].data.note;
      }

      it('com retorno, grava o valor e registra no histórico', async () => {
        entregaColetada(true);

        await service.markDelivered(driverUser, 'delivery-1', { cashToReturn: 85.5 });

        expect(tx.delivery.updateMany).toHaveBeenCalledWith(
          expect.objectContaining({
            data: expect.objectContaining({ status: 'DELIVERED', cashToReturn: 85.5 }),
          }),
        );
        expect(notaDaEntrega()).toMatch(
          /Motoboy informou R\$\s85,50 em dinheiro para devolver à loja\./,
        );
      });

      it('com retorno e sem dinheiro, grava zero e registra que não recebeu', async () => {
        entregaColetada(true);

        await service.markDelivered(driverUser, 'delivery-1', { cashToReturn: 0 });

        expect(tx.delivery.updateMany).toHaveBeenCalledWith(
          expect.objectContaining({ data: expect.objectContaining({ cashToReturn: 0 }) }),
        );
        expect(notaDaEntrega()).toBe('Motoboy informou que não recebeu dinheiro do cliente.');
      });

      it('aplicativo antigo, que não pergunta, deixa "não informado" — e não zero', async () => {
        entregaColetada(true);

        await service.markDelivered(driverUser, 'delivery-1', {});

        expect(tx.delivery.updateMany).toHaveBeenCalledWith(
          expect.objectContaining({ data: expect.objectContaining({ cashToReturn: null }) }),
        );
        expect(notaDaEntrega()).toBeUndefined();
      });

      it('sem retorno, ignora o valor: ele não volta à loja para entregar dinheiro', async () => {
        entregaColetada(false);

        await service.markDelivered(driverUser, 'delivery-1', { cashToReturn: 50 });

        expect(tx.delivery.updateMany).toHaveBeenCalledWith(
          expect.objectContaining({
            data: expect.objectContaining({ status: 'COMPLETED', cashToReturn: null }),
          }),
        );
        expect(notaDaEntrega()).toBeUndefined();
      });
    });

    it('sem destino conhecido: exige lat/lng no corpo', async () => {
      prisma.driver.findUnique.mockResolvedValue(driverRow);
      prisma.delivery.findUnique.mockResolvedValue(
        fullDeliveryRow({
          driverId: 'driver-1',
          status: 'COLLECTED',
          destinationKnownAtCreation: false,
        }),
      );

      await expect(service.markDelivered(driverUser, 'delivery-1', {})).rejects.toBeInstanceOf(
        ConflictException,
      );
    });

    it('sem destino conhecido: calcula distância/preço a partir do lat/lng informado e cria o DROPOFF', async () => {
      prisma.driver.findUnique.mockResolvedValue(driverRow);
      prisma.delivery.findUnique.mockResolvedValue(
        fullDeliveryRow({
          driverId: 'driver-1',
          status: 'COLLECTED',
          destinationKnownAtCreation: false,
          requiresReturn: false,
          serviceType: { name: 'Moto' },
        }),
      );
      prisma.companyAddress.findFirst.mockResolvedValue(pickupAddress);
      googleMapsService.getDistance.mockResolvedValue({ distanceKm: 8, durationMinutes: 25 });
      pricingService.quote.mockResolvedValue({
        distanceFee: 12,
        subtotal: 17,
        returnValue: 0,
        totalValue: 17,
        driverValue: 14,
        platformValue: 3,
      });

      await service.markDelivered(driverUser, 'delivery-1', { lat: -20.15, lng: -41.74 });

      expect(googleMapsService.getDistance).toHaveBeenCalledWith({
        origin: { address: expect.stringContaining('Rua da Loja') },
        destination: { lat: -20.15, lng: -41.74 },
      });
      expect(tx.deliveryAddress.create).toHaveBeenCalledWith({
        data: expect.objectContaining({
          type: 'DROPOFF',
          street: null,
          city: null,
          lat: -20.15,
          lng: -41.74,
        }),
      });
      expect(tx.delivery.updateMany).toHaveBeenCalledWith({
        where: { id: 'delivery-1', status: 'COLLECTED', driverId: 'driver-1' },
        data: expect.objectContaining({
          distanceKm: 8,
          totalValue: 17,
          driverValue: 14,
          platformValue: 3,
        }),
      });
    });

    it('com endereço de referência: o ponto do GPS entra nele, e o texto digitado fica', async () => {
      prisma.driver.findUnique.mockResolvedValue(driverRow);
      prisma.delivery.findUnique.mockResolvedValue(
        fullDeliveryRow({
          driverId: 'driver-1',
          status: 'COLLECTED',
          destinationKnownAtCreation: false,
          requiresReturn: false,
          serviceType: { name: 'Moto' },
        }),
      );
      prisma.companyAddress.findFirst.mockResolvedValue(pickupAddress);
      googleMapsService.getDistance.mockResolvedValue({ distanceKm: 8, durationMinutes: 25 });
      pricingService.quote.mockResolvedValue({
        distanceFee: 12,
        subtotal: 17,
        returnValue: 0,
        totalValue: 17,
        driverValue: 14,
        platformValue: 3,
      });
      // A entrega já tem o registro do endereço digitado.
      tx.deliveryAddress.updateMany.mockResolvedValue({ count: 1 });

      await service.markDelivered(driverUser, 'delivery-1', { lat: -20.15, lng: -41.74 });

      expect(tx.deliveryAddress.updateMany).toHaveBeenCalledWith({
        where: { deliveryId: 'delivery-1', type: 'DROPOFF' },
        data: { lat: -20.15, lng: -41.74 },
      });
      // Um segundo DROPOFF faria a tela escolher entre o texto e o ponto.
      expect(tx.deliveryAddress.create).not.toHaveBeenCalled();
    });

    it('repete a rota com a origem geocodificada quando o endereco de origem nao gera rota', async () => {
      prisma.driver.findUnique.mockResolvedValue(driverRow);
      prisma.delivery.findUnique.mockResolvedValue(
        fullDeliveryRow({
          driverId: 'driver-1',
          status: 'COLLECTED',
          destinationKnownAtCreation: false,
          requiresReturn: false,
          serviceType: { name: 'Moto' },
        }),
      );
      prisma.companyAddress.findFirst.mockResolvedValue(pickupAddress);
      googleMapsService.getDistance
        .mockRejectedValueOnce(new GoogleMapsApiError('Resposta da API sem rota válida.'))
        .mockResolvedValueOnce({ distanceKm: 8, durationMinutes: 25 });
      googleMapsService.geocode.mockResolvedValue({ lat: -20.151, lng: -41.615 });
      pricingService.quote.mockResolvedValue({
        distanceFee: 12,
        subtotal: 17,
        returnValue: 0,
        totalValue: 17,
        driverValue: 14,
        platformValue: 3,
      });

      await service.markDelivered(driverUser, 'delivery-1', { lat: -20.15, lng: -41.74 });

      expect(googleMapsService.getDistance).toHaveBeenNthCalledWith(2, {
        origin: { lat: -20.151, lng: -41.615 },
        destination: { lat: -20.15, lng: -41.74 },
      });
      expect(googleMapsService.reverseGeocode).not.toHaveBeenCalled();
      expect(tx.delivery.updateMany).toHaveBeenCalledWith(
        expect.objectContaining({ data: expect.objectContaining({ distanceKm: 8 }) }),
      );
    });

    it('prioriza a coordenada cadastrada da empresa no retry da rota', async () => {
      prisma.driver.findUnique.mockResolvedValue(driverRow);
      prisma.delivery.findUnique.mockResolvedValue(
        fullDeliveryRow({
          driverId: 'driver-1',
          status: 'COLLECTED',
          destinationKnownAtCreation: false,
          requiresReturn: false,
          serviceType: { name: 'Moto' },
        }),
      );
      prisma.companyAddress.findFirst.mockResolvedValue({
        ...pickupAddress,
        lat: -20.1574643,
        lng: -41.6207115,
      });
      googleMapsService.getDistance
        .mockRejectedValueOnce(new GoogleMapsApiError('Resposta da API sem rota válida.'))
        .mockResolvedValueOnce({ distanceKm: 1.2, durationMinutes: 5 });
      pricingService.quote.mockResolvedValue({
        distanceFee: 5,
        subtotal: 10,
        returnValue: 0,
        totalValue: 10,
        driverValue: 8,
        platformValue: 2,
      });

      await service.markDelivered(driverUser, 'delivery-1', { lat: -20.153, lng: -41.621 });

      expect(googleMapsService.geocode).not.toHaveBeenCalled();
      expect(googleMapsService.getDistance).toHaveBeenNthCalledWith(2, {
        origin: { lat: -20.1574643, lng: -41.6207115 },
        destination: { lat: -20.153, lng: -41.621 },
      });
      expect(tx.delivery.updateMany).toHaveBeenCalledWith(
        expect.objectContaining({ data: expect.objectContaining({ distanceKm: 1.2 }) }),
      );
    });

    it('repete a rota pelo endereco identificado pelo Google quando o GPS nao gera rota', async () => {
      prisma.driver.findUnique.mockResolvedValue(driverRow);
      prisma.delivery.findUnique.mockResolvedValue(
        fullDeliveryRow({
          driverId: 'driver-1',
          status: 'COLLECTED',
          destinationKnownAtCreation: false,
          requiresReturn: false,
          serviceType: { name: 'Moto' },
        }),
      );
      prisma.companyAddress.findFirst.mockResolvedValue(pickupAddress);
      googleMapsService.getDistance
        .mockRejectedValueOnce(new GoogleMapsApiError('Resposta da API sem rota válida.'))
        .mockResolvedValueOnce({ distanceKm: 8, durationMinutes: 25 });
      googleMapsService.reverseGeocode.mockResolvedValue({
        street: 'Rua do Destino',
        number: '55',
        city: 'Lajinha',
        state: 'MG',
        zip: '36980-000',
      });
      pricingService.quote.mockResolvedValue({
        distanceFee: 12,
        subtotal: 17,
        returnValue: 0,
        totalValue: 17,
        driverValue: 14,
        platformValue: 3,
      });

      await service.markDelivered(driverUser, 'delivery-1', { lat: -20.15, lng: -41.74 });

      expect(googleMapsService.reverseGeocode).toHaveBeenCalledWith({
        lat: -20.15,
        lng: -41.74,
      });
      expect(googleMapsService.getDistance).toHaveBeenNthCalledWith(2, {
        origin: { address: expect.stringContaining('Rua da Loja') },
        destination: { address: expect.stringContaining('Rua do Destino, 55') },
      });
      expect(tx.delivery.updateMany).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({ distanceKm: 8, totalValue: 17 }),
        }),
      );
    });

    it('classifica destino sem rota como revisao do pedido, nao indisponibilidade geral', async () => {
      prisma.driver.findUnique.mockResolvedValue(driverRow);
      prisma.delivery.findUnique.mockResolvedValue(
        fullDeliveryRow({
          driverId: 'driver-1',
          status: 'COLLECTED',
          destinationKnownAtCreation: false,
          requiresReturn: false,
        }),
      );
      prisma.companyAddress.findFirst.mockResolvedValue(pickupAddress);
      googleMapsService.getDistance.mockRejectedValue(
        new GoogleMapsApiError('Resposta da API sem rota válida.'),
      );

      await expect(
        service.markDelivered(driverUser, 'delivery-1', { lat: -20.15, lng: -41.74 }),
      ).rejects.toBeInstanceOf(UnprocessableEntityException);
    });

    it('explica quando o retorno nao tem valor configurado no preco calculado na entrega', async () => {
      prisma.driver.findUnique.mockResolvedValue(driverRow);
      prisma.delivery.findUnique.mockResolvedValue(
        fullDeliveryRow({
          driverId: 'driver-1',
          status: 'COLLECTED',
          destinationKnownAtCreation: false,
          requiresReturn: true,
        }),
      );
      prisma.companyAddress.findFirst.mockResolvedValue(pickupAddress);
      googleMapsService.getDistance.mockResolvedValue({ distanceKm: 8, durationMinutes: 25 });
      pricingService.quote.mockRejectedValue(new ReturnNotSupportedError());

      await expect(
        service.markDelivered(driverUser, 'delivery-1', { lat: -20.15, lng: -41.74 }),
      ).rejects.toThrow(
        'O valor de retorno não está configurado para esta empresa e modalidade. Contate o suporte.',
      );
      expect(tx.delivery.updateMany).not.toHaveBeenCalled();
    });
  });

  describe('completeReturn', () => {
    const nearPickup = { lat: -20.15, lng: -41.74, accuracy: 10 };

    it('devolve o retorno já concluído sem exigir outro fix de GPS', async () => {
      prisma.driver.findUnique.mockResolvedValue(driverRow);
      prisma.delivery.findUnique.mockResolvedValue(
        fullDeliveryRow({
          driverId: 'driver-1',
          status: 'COMPLETED',
          requiresReturn: true,
          batchId: null,
        }),
      );

      await expect(
        service.completeReturn(driverUser, 'delivery-1', nearPickup),
      ).resolves.toMatchObject({
        deliveries: [expect.objectContaining({ id: 'delivery-1', status: 'COMPLETED' })],
      });
      expect(platformSettingsService.get).not.toHaveBeenCalled();
      expect(tx.delivery.updateMany).not.toHaveBeenCalled();
    });

    it('conclui sem exigir raio de retorno configurado', async () => {
      prisma.driver.findUnique.mockResolvedValue(driverRow);
      prisma.delivery.findUnique.mockResolvedValue(
        fullDeliveryRow({
          driverId: 'driver-1',
          status: 'DELIVERED',
          requiresReturn: true,
        }),
      );
      platformSettingsService.get.mockResolvedValue({
        returnProximityRadiusMeters: null,
        businessHoursEnabled: false,
      });

      await expect(service.completeReturn(driverUser, 'delivery-1', {})).resolves.toBeDefined();
      expect(platformSettingsService.get).toHaveBeenCalledTimes(1);
      expect(prisma.companyAddress.findFirst).not.toHaveBeenCalled();
    });

    /**
     * O motoboy nao paga por um cadastro incompleto.
     *
     * Antes isto era uma recusa, e a recusa acontecia ANTES de qualquer conta
     * de distancia — entao aumentar o raio nao adiantava e o pedido ficava
     * impossivel de fechar pelo aplicativo, mesmo com o motoboy na porta da
     * loja. Agora a etapa passa marcada: o historico diz que nao houve
     * validacao, guarda a posicao enviada, e o painel recebe o aviso.
     */
    it('conclui sem validar, e registra o motivo, quando a empresa não tem coordenadas', async () => {
      prisma.driver.findUnique.mockResolvedValue(driverRow);
      prisma.delivery.findUnique.mockResolvedValue(
        fullDeliveryRow({
          driverId: 'driver-1',
          status: 'DELIVERED',
          requiresReturn: true,
        }),
      );
      platformSettingsService.get.mockResolvedValue({
        returnProximityRadiusMeters: 200,
        businessHoursEnabled: false,
      });
      prisma.companyAddress.findFirst.mockResolvedValue({ ...pickupAddress, lat: null, lng: null });

      await expect(
        service.completeReturn(driverUser, 'delivery-1', nearPickup),
      ).resolves.toBeDefined();

      expect(tx.deliveryStatusHistory.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            note: expect.stringContaining('SEM validação de proximidade'),
          }),
        }),
      );
      // A posicao entra na nota: sem ela a etapa nao validada nao deixaria
      // evidencia nenhuma de onde o motoboy estava.
      expect(tx.deliveryStatusHistory.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({ note: expect.stringContaining('posição registrada') }),
        }),
      );
      expect(realtimeGateway.emitAdminActivity).toHaveBeenCalledWith(
        expect.stringContaining('SEM validar proximidade'),
      );
    });

    it('rejeita quando a posição informada está longe', async () => {
      prisma.driver.findUnique.mockResolvedValue(driverRow);
      prisma.delivery.findUnique.mockResolvedValue(
        fullDeliveryRow({
          driverId: 'driver-1',
          status: 'DELIVERED',
          requiresReturn: true,
        }),
      );
      platformSettingsService.get.mockResolvedValue({
        returnProximityRadiusMeters: 200,
        businessHoursEnabled: false,
      });
      prisma.companyAddress.findFirst.mockResolvedValue({
        ...pickupAddress,
        lat: -20.15,
        lng: -41.74,
      });

      await expect(
        service.completeReturn(driverUser, 'delivery-1', { lat: -21, lng: -42, accuracy: 10 }),
      ).rejects.toBeInstanceOf(ConflictException);
    });

    it('rejeita quando não há entregas aguardando retorno', async () => {
      prisma.driver.findUnique.mockResolvedValue(driverRow);
      prisma.delivery.findUnique.mockResolvedValue(
        fullDeliveryRow({
          driverId: 'driver-1',
          batchId: 'batch-1',
          status: 'DELIVERED',
          requiresReturn: false,
        }),
      );
      platformSettingsService.get.mockResolvedValue({
        returnProximityRadiusMeters: 200,
        businessHoursEnabled: false,
      });
      prisma.companyAddress.findFirst.mockResolvedValue({
        ...pickupAddress,
        lat: -20.15,
        lng: -41.74,
      });
      prisma.delivery.findMany.mockResolvedValue([
        fullDeliveryRow({
          id: 'delivery-1',
          driverId: 'driver-1',
          batchId: 'batch-1',
          status: 'DELIVERED',
          requiresReturn: false,
        }),
      ]);

      await expect(
        service.completeReturn(driverUser, 'delivery-1', { lat: -20.15, lng: -41.74 }),
      ).rejects.toBeInstanceOf(ConflictException);
    });

    it('fecha só os itens DELIVERED+requiresReturn, sem mexer nos demais', async () => {
      prisma.driver.findUnique.mockResolvedValue(driverRow);
      prisma.delivery.findUnique.mockResolvedValue(
        fullDeliveryRow({ id: 'delivery-1', driverId: 'driver-1', batchId: 'batch-1' }),
      );
      platformSettingsService.get.mockResolvedValue({
        returnProximityRadiusMeters: 200,
        businessHoursEnabled: false,
      });
      prisma.companyAddress.findFirst.mockResolvedValue({
        ...pickupAddress,
        lat: -20.15,
        lng: -41.74,
      });
      prisma.delivery.findMany.mockResolvedValue([
        fullDeliveryRow({
          id: 'delivery-1',
          driverId: 'driver-1',
          batchId: 'batch-1',
          status: 'DELIVERED',
          requiresReturn: true,
        }),
        fullDeliveryRow({
          id: 'delivery-2',
          batchId: 'batch-1',
          status: 'DELIVERED',
          requiresReturn: false,
        }),
        fullDeliveryRow({
          id: 'delivery-3',
          batchId: 'batch-1',
          status: 'COMPLETED',
          requiresReturn: true,
        }),
      ]);

      const result = await service.completeReturn(driverUser, 'delivery-1', {
        lat: -20.15,
        lng: -41.74,
        accuracy: 10,
      });

      expect(tx.delivery.updateMany).toHaveBeenCalledTimes(1);
      expect(tx.delivery.updateMany).toHaveBeenCalledWith({
        where: { id: 'delivery-1', status: 'DELIVERED', driverId: 'driver-1' },
        data: { status: 'COMPLETED', statusChangedAt: expect.any(Date) },
      });
      expect(tx.deliveryStatusHistory.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({ deliveryId: 'delivery-1', toStatus: 'COMPLETED' }),
        }),
      );
      expect(financeLedgerService.creditDriverRepasse).toHaveBeenCalledWith(
        tx,
        expect.objectContaining({ id: 'delivery-1', driverId: 'driver-1' }),
      );
      expect(result.deliveries).toHaveLength(1);
    });

    it('fecha o insucesso com o mesmo motoboy e credita uma única vez o valor com retorno', async () => {
      prisma.driver.findUnique.mockResolvedValue(driverRow);
      const failed = fullDeliveryRow({
        driverId: 'driver-1',
        status: 'FAILED',
        failedAt: new Date('2026-08-25T16:00:00.000Z'),
        requiresReturn: true,
        returnValue: { toString: () => '3.00' },
        driverValue: { toString: () => '17.00' },
      });
      const completed = fullDeliveryRow({
        ...failed,
        status: 'COMPLETED',
      });
      prisma.delivery.findUnique.mockResolvedValueOnce(failed).mockResolvedValue(completed);

      const result = await service.completeReturn(driverUser, 'delivery-1', {});

      expect(tx.delivery.updateMany).toHaveBeenCalledWith({
        where: { id: 'delivery-1', status: 'FAILED', driverId: 'driver-1' },
        data: { status: 'COMPLETED', statusChangedAt: expect.any(Date) },
      });
      expect(tx.deliveryStatusHistory.create).toHaveBeenCalledWith({
        data: {
          deliveryId: 'delivery-1',
          fromStatus: 'FAILED',
          toStatus: 'COMPLETED',
          changedByUserId: driverUser.id,
          note: 'Retorno confirmado pelo motoboy.',
        },
      });
      expect(financeLedgerService.creditDriverRepasse).toHaveBeenCalledTimes(1);
      expect(financeLedgerService.creditDriverRepasse).toHaveBeenCalledWith(tx, {
        id: 'delivery-1',
        driverId: 'driver-1',
        driverValue: failed.driverValue,
      });
      expect(result.deliveries).toEqual([
        expect.objectContaining({ id: 'delivery-1', status: 'COMPLETED' }),
      ]);
    });
  });

  describe('controle manual de abertura e encerramento dos atendimentos', () => {
    const basePayload = {
      serviceTypeId: 'st-1',
      destinationKnownAtCreation: true,
      dropoffAddress: dropoffPayload,
      requiresReturn: false,
      urgent: false,
      requiresDeliveryProof: false,
      requiresCollectionRecipient: false,
      pickupSurchargeChargedToDriver: false,
    };

    beforeEach(() => {
      platformSettingsService.get.mockResolvedValue({
        acceptingOrders: false,
        businessHoursEnabled: false,
      });
      mockCompanyMembership(companyUser.id, 'company-1');
      prisma.company.findUnique.mockResolvedValue({
        id: 'company-1',
        status: 'ACTIVE',
        regionId: 'region-1',
      });
      prisma.companyAddress.findFirst.mockResolvedValue(pickupAddress);
    });

    it('bloqueia novo pedido avulso imediato e agendado pela loja quando os atendimentos estão encerrados', async () => {
      await expect(service.create(companyUser, basePayload)).rejects.toThrow(
        'Os atendimentos estão encerrados no momento. Nenhum novo pedido pode ser lançado.',
      );
      await expect(
        service.create(companyUser, {
          ...basePayload,
          scheduledAt: '2026-11-01T14:00:00.000Z',
        }),
      ).rejects.toBeInstanceOf(ConflictException);
      expect(tx.delivery.create).not.toHaveBeenCalled();
    });

    it('bloqueia lançamento em lote, lançamento pelo ADM, loja online e integração aiqfome quando encerrado', async () => {
      await expect(
        service.createBatch(companyUser, { deliveries: [basePayload, basePayload] }),
      ).rejects.toBeInstanceOf(ConflictException);

      await expect(
        service.createForCompany(adminUser, 'company-1', basePayload),
      ).rejects.toBeInstanceOf(ConflictException);

      prisma.companyTeamMember.findFirst.mockResolvedValue({ user: companyUser });
      await expect(
        service.createFromIntegration('company-1', 'int-1', 'ext-1', basePayload),
      ).rejects.toBeInstanceOf(ConflictException);

      await expect(
        service.createFromStoreOrder('company-1', 'store-1:0', basePayload, 'Pedido #1.'),
      ).rejects.toBeInstanceOf(ConflictException);

      expect(tx.delivery.create).not.toHaveBeenCalled();
    });

    it('impede a loja de antecipar pedido agendado quando encerrado, mas mantém gestão do ADM e edição de pedidos já lançados', async () => {
      const scheduledRow = fullDeliveryRow({
        status: 'SCHEDULED',
        scheduledAt: new Date('2026-11-01T14:00:00.000Z'),
        company: { tradeName: 'Loja Teste', regionId: 'region-1', status: 'ACTIVE' },
      });
      prisma.delivery.findUnique.mockResolvedValue(scheduledRow);

      await expect(service.releaseScheduled(companyUser, 'delivery-1')).rejects.toBeInstanceOf(
        ConflictException,
      );
      expect(dispatchService.releaseScheduledNow).not.toHaveBeenCalled();

      await service.releaseScheduled(adminUser, 'delivery-1');
      expect(dispatchService.releaseScheduledNow).toHaveBeenCalledTimes(1);

      prisma.delivery.findUnique
        .mockResolvedValueOnce({
          id: 'delivery-1',
          batchId: null,
          status: 'AWAITING_DRIVER',
          destinationKnownAtCreation: true,
          company: { id: 'company-1', status: 'ACTIVE', regionId: 'region-1' },
          addresses: [{ ...pickupAddress, type: 'PICKUP' }],
          offers: [],
        })
        .mockResolvedValueOnce(fullDeliveryRow());
      googleMapsService.getDistance.mockResolvedValue({ distanceKm: 5, durationMinutes: 20 });
      pricingService.quote.mockResolvedValue({
        distanceFee: 7.5,
        subtotal: 12.5,
        returnValue: 0,
        totalValue: 12.5,
        driverValue: 10,
        platformValue: 2.5,
        surchargeLabel: null,
        surchargeValue: 0,
      });

      await expect(
        service.updateBeforeAcceptance(adminUser, 'delivery-1', basePayload),
      ).resolves.toMatchObject({ id: 'delivery-1' });
    });
  });

  describe('Partner API domain methods (Etapa 3.4B)', () => {
    const basePartnerInput = {
      companyId: 'company-1',
      partnerApiKeyId: 'partner-key-1',
      partnerSystem: 'INOVAFARMA',
      keyPrefix: 'mbc_live_a1b2c3d4',
      externalOrderId: 'VENDA-1001',
      idempotencyKey: 'idem-1001',
      requestHash: 'a'.repeat(64),
      serviceTypeId: 'st-1',
      destinationKnownAtCreation: true,
      dropoffAddress: dropoffPayload,
      recipientName: 'Maria Oliveira',
      recipientPhone: '33999112233',
      driverNote: 'Entregar na portaria',
      customerPaymentMethod: 'CARD' as const,
      requiresReturn: false,
      urgent: false,
    };

    describe('createFromPartner', () => {
      it('cria entrega no Modo A reutilizando Maps, PricingService, Dispatch, geocodificação e vínculo transacional sem integrationId/externalOrderId na entrega', async () => {
        prisma.company.findUnique.mockResolvedValue({
          id: 'company-1',
          status: 'ACTIVE',
          regionId: 'region-1',
        });
        prisma.companyAddress.findFirst.mockResolvedValue(pickupAddress);
        googleMapsService.getDistance.mockResolvedValue({ distanceKm: 4.2, durationMinutes: 15 });
        googleMapsService.confirmPartnerAddress.mockResolvedValue({
          routeDestination: { lat: -20.155, lng: -41.621 },
          dropoffCoordinate: { lat: -20.155, lng: -41.621 },
          precisao: 'ROOFTOP',
        });
        pricingService.quote.mockResolvedValue({
          distanceFee: 6.3,
          subtotal: 11.3,
          returnValue: 4,
          totalValue: 15.3,
          driverValue: 13.04,
          platformValue: 2.26,
          surchargeLabel: null,
          surchargeValue: 0,
        });
        tx.delivery.create.mockResolvedValue({ id: 'delivery-partner-1', status: 'AWAITING_DRIVER' });
        prisma.delivery.findFirst.mockResolvedValue(
          fullDeliveryRow({
            id: 'delivery-partner-1',
            displayNumber: 901,
            totalValue: { toString: () => '15.30' },
            returnValue: { toString: () => '4.00' },
          }),
        );

        const result = await service.createFromPartner({
          ...basePartnerInput,
          requiresReturn: true,
          dropoffAddress: {
            ...dropoffPayload,
            lat: -99.9,
            lng: 99.9,
          } as unknown as typeof dropoffPayload,
        });

        expect(pricingService.assertPriceable).toHaveBeenCalledWith({
          companyId: 'company-1',
          regionId: 'region-1',
          serviceTypeId: 'st-1',
          requiresReturn: true,
        });
        expect(googleMapsService.getDistance).toHaveBeenCalledTimes(1);
        expect(googleMapsService.getDistance).toHaveBeenCalledWith({
          origin: { address: expect.any(String) },
          destination: { lat: -20.155, lng: -41.621 },
        });
        expect(pricingService.quote).toHaveBeenCalledWith({
          companyId: 'company-1',
          regionId: 'region-1',
          serviceTypeId: 'st-1',
          distanceKm: 4.2,
          requiresReturn: true,
        });
        expect(dispatchService.assertConfigured).toHaveBeenCalledTimes(1);
        expect(googleMapsService.confirmPartnerAddress).toHaveBeenCalledTimes(1);
        expect(googleMapsService.confirmPartnerAddress).toHaveBeenCalledWith(
          expect.objectContaining({
            street: dropoffPayload.street,
            number: dropoffPayload.number,
            city: dropoffPayload.city,
            state: dropoffPayload.state,
            zip: dropoffPayload.zip,
          }),
        );
        expect(googleMapsService.geocode).not.toHaveBeenCalled();

        const createdData = tx.delivery.create.mock.calls[0]?.[0]?.data as Record<string, unknown>;
        expect(createdData['id']).toBeUndefined();
        expect(createdData['integrationId']).toBeUndefined();
        expect(createdData['externalOrderId']).toBeUndefined();
        expect(createdData['externalOrderNumber']).toBe('VENDA-1001');

        const createdAddresses = tx.deliveryAddress.createMany.mock.calls[0]?.[0]?.data as Array<
          Record<string, unknown>
        >;
        const dropoffSaved = createdAddresses.find((addr) => addr['type'] === 'DROPOFF');
        expect(dropoffSaved).toMatchObject({ lat: -20.155, lng: -41.621 });

        expect(tx.deliveryStatusHistory.create).toHaveBeenCalledWith({
          data: expect.objectContaining({
            deliveryId: 'delivery-partner-1',
            fromStatus: null,
            toStatus: 'AWAITING_DRIVER',
            changedByUserId: null,
            note: 'Pedido criado via Partner API (INOVAFARMA, chave mbc_live_a1b2c3d4).',
          }),
        });
        expect(tx.partnerDeliveryLink.create).toHaveBeenCalledWith({
          data: {
            companyId: 'company-1',
            partnerApiKeyId: 'partner-key-1',
            deliveryId: 'delivery-partner-1',
            partnerSystem: 'INOVAFARMA',
            externalOrderId: 'VENDA-1001',
            idempotencyKey: 'idem-1001',
            requestHash: 'a'.repeat(64),
          },
        });
        expect(dispatchService.dispatchDelivery).toHaveBeenCalledWith('delivery-partner-1');
        expect(googleMapsService.reverseGeocode).not.toHaveBeenCalled();
        expect(realtimeGateway.emitDeliveryUpdated).toHaveBeenCalledTimes(1);
        expect(result).toMatchObject({
          id: 'delivery-partner-1',
          displayNumber: 901,
          failureReason: null,
        });
      });

      it('exige destino confirmado no Modo A antes de calcular valores ou gravar a entrega', async () => {
        prisma.company.findUnique.mockResolvedValue({
          id: 'company-1',
          status: 'ACTIVE',
          regionId: 'region-1',
        });
        prisma.companyAddress.findFirst.mockResolvedValue(pickupAddress);
        googleMapsService.confirmPartnerAddress.mockResolvedValue(null);

        await expect(service.createFromPartner(basePartnerInput)).rejects.toMatchObject({
          response: expect.objectContaining({ code: 'UNROUTABLE_ADDRESS' }),
        });

        expect(googleMapsService.getDistance).not.toHaveBeenCalled();
        expect(pricingService.quote).not.toHaveBeenCalled();
        expect(prisma.$transaction).not.toHaveBeenCalled();
        expect(dispatchService.dispatchDelivery).not.toHaveBeenCalled();
      });

      it('aceita confirmação de rua (GEOMETRIC_CENTER) no Modo A para rota/preço e grava DROPOFF sem coordenadas', async () => {
        prisma.company.findUnique.mockResolvedValue({
          id: 'company-1',
          status: 'ACTIVE',
          regionId: 'region-1',
        });
        prisma.companyAddress.findFirst.mockResolvedValue(pickupAddress);
        googleMapsService.confirmPartnerAddress.mockResolvedValue({
          routeDestination: { lat: -20.1544, lng: -41.6255 },
          dropoffCoordinate: null,
          precisao: 'GEOMETRIC_CENTER',
        });
        googleMapsService.getDistance.mockResolvedValue({ distanceKm: 3.1, durationMinutes: 10 });
        pricingService.quote.mockResolvedValue({
          distanceFee: 4.5,
          subtotal: 9.5,
          returnValue: 0,
          totalValue: 9.5,
          driverValue: 7.6,
          platformValue: 1.9,
          surchargeLabel: null,
          surchargeValue: 0,
        });
        tx.delivery.create.mockResolvedValue({ id: 'delivery-partner-street', status: 'AWAITING_DRIVER' });
        prisma.delivery.findFirst.mockResolvedValue(
          fullDeliveryRow({
            id: 'delivery-partner-street',
            displayNumber: 902,
            totalValue: { toString: () => '9.50' },
          }),
        );

        await service.createFromPartner({
          ...basePartnerInput,
          dropoffAddress: {
            street: 'Avenida Antônio Florêncio Alvim',
            number: '900',
            city: 'LAJINHA',
            state: 'MG',
            zip: '36980000',
          },
        });

        expect(googleMapsService.getDistance).toHaveBeenCalledWith({
          origin: { address: expect.any(String) },
          destination: { lat: -20.1544, lng: -41.6255 },
        });
        expect(googleMapsService.geocode).not.toHaveBeenCalled();

        const createdAddresses = tx.deliveryAddress.createMany.mock.calls[0]?.[0]?.data as Array<
          Record<string, unknown>
        >;
        expect(createdAddresses.find((addr) => addr['type'] === 'DROPOFF')).toMatchObject({
          street: 'Avenida Antônio Florêncio Alvim',
          number: '900',
          lat: null,
          lng: null,
        });
        expect(realtimeGateway.emitAdminActivity).toHaveBeenCalledWith(
          expect.stringContaining('sem coordenadas'),
        );
      });

      it('quoteFromPartner e createFromPartner preservam dropoffCoordinate=null e fazem fallback para tokens legados', async () => {
        prisma.company.findUnique.mockResolvedValue({
          id: 'company-1',
          status: 'ACTIVE',
          regionId: 'region-1',
        });
        prisma.companyAddress.findFirst.mockResolvedValue(pickupAddress);
        googleMapsService.confirmPartnerAddress.mockResolvedValue({
          routeDestination: { lat: -20.1544, lng: -41.6255 },
          dropoffCoordinate: null,
          precisao: 'GEOMETRIC_CENTER',
        });
        googleMapsService.getDistance.mockResolvedValue({ distanceKm: 3.1, durationMinutes: 10 });
        pricingService.quote.mockResolvedValue({
          distanceFee: 4.5,
          subtotal: 9.5,
          returnValue: 0,
          totalValue: 9.5,
          driverValue: 7.6,
          platformValue: 1.9,
          surchargeLabel: null,
          surchargeValue: 0,
        });

        const quote = await service.quoteFromPartner({
          companyId: 'company-1',
          serviceTypeId: 'st-1',
          requiresReturn: false,
          dropoffAddress: {
            street: 'Avenida Antônio Florêncio Alvim',
            number: '900',
            city: 'LAJINHA',
            state: 'MG',
            zip: '36980000',
          },
        });
        expect(quote.destination).toEqual({ lat: -20.1544, lng: -41.6255 });
        expect(quote.dropoffCoordinate).toBeNull();

        tx.delivery.create
          .mockResolvedValueOnce({ id: 'delivery-quote-street', status: 'AWAITING_DRIVER' })
          .mockResolvedValueOnce({ id: 'delivery-quote-legacy', status: 'AWAITING_DRIVER' });
        prisma.delivery.findFirst
          .mockResolvedValueOnce(fullDeliveryRow({ id: 'delivery-quote-street' }))
          .mockResolvedValueOnce(fullDeliveryRow({ id: 'delivery-quote-legacy' }));

        await service.createFromPartner({
          ...basePartnerInput,
          quote,
        });
        const streetAddresses = tx.deliveryAddress.createMany.mock.calls[0]?.[0]?.data as Array<
          Record<string, unknown>
        >;
        expect(streetAddresses.find((addr) => addr['type'] === 'DROPOFF')).toMatchObject({
          lat: null,
          lng: null,
        });

        // Token legado emitido antes da mudança não possui dropoffCoordinate
        const legacyQuote = { ...quote };
        delete legacyQuote.dropoffCoordinate;
        await service.createFromPartner({
          ...basePartnerInput,
          quote: legacyQuote,
        });
        const legacyAddresses = tx.deliveryAddress.createMany.mock.calls[1]?.[0]?.data as Array<
          Record<string, unknown>
        >;
        expect(legacyAddresses.find((addr) => addr['type'] === 'DROPOFF')).toMatchObject({
          lat: -20.1544,
          lng: -41.6255,
        });
      });

      it('cria entrega no Modo B (destino desconhecido) com e sem referenceAddress, sem chamar Maps nem pricingService.quote', async () => {
        prisma.company.findUnique.mockResolvedValue({
          id: 'company-1',
          status: 'ACTIVE',
          regionId: 'region-1',
        });
        prisma.companyAddress.findFirst.mockResolvedValue(pickupAddress);
        tx.delivery.create.mockResolvedValue({ id: 'delivery-modob-1', status: 'AWAITING_DRIVER' });
        prisma.delivery.findFirst.mockResolvedValue(
          fullDeliveryRow({
            id: 'delivery-modob-1',
            destinationKnownAtCreation: false,
            distanceKm: null,
            totalValue: null,
            driverValue: null,
            platformValue: null,
            returnValue: null,
          }),
        );

        const result = await service.createFromPartner({
          ...basePartnerInput,
          destinationKnownAtCreation: false,
          dropoffAddress: undefined,
          referenceAddress: {
            street: 'Córrego do Café',
            number: 'S/N',
            city: 'Lajinha',
            state: 'MG',
            zip: '36980000',
            referenceNote: 'Casa azul após a ponte',
          },
          requiresReturn: true,
        });

        expect(pricingService.assertPriceable).toHaveBeenCalledWith({
          companyId: 'company-1',
          regionId: 'region-1',
          serviceTypeId: 'st-1',
          requiresReturn: true,
        });
        expect(googleMapsService.getDistance).not.toHaveBeenCalled();
        expect(pricingService.quote).not.toHaveBeenCalled();
        expect(googleMapsService.geocode).not.toHaveBeenCalled();

        const createdAddresses = tx.deliveryAddress.createMany.mock.calls[0]?.[0]?.data as Array<
          Record<string, unknown>
        >;
        expect(createdAddresses.find((addr) => addr['type'] === 'DROPOFF')).toMatchObject({
          street: 'Córrego do Café',
          lat: null,
          lng: null,
        });
        expect(tx.partnerDeliveryLink.create).toHaveBeenCalledTimes(1);
        expect(dispatchService.dispatchDelivery).toHaveBeenCalledWith('delivery-modob-1');
        expect(result.destinationKnownAtCreation).toBe(false);
      });

      it('gera UUIDs distintos para integrações diferentes usando a mesma Idempotency-Key', async () => {
        prisma.company.findUnique.mockResolvedValue({
          id: 'company-1',
          status: 'ACTIVE',
          regionId: 'region-1',
        });
        prisma.companyAddress.findFirst.mockResolvedValue(pickupAddress);

        tx.delivery.create
          .mockResolvedValueOnce({ id: 'uuid-aleatorio-1', status: 'AWAITING_DRIVER' })
          .mockResolvedValueOnce({ id: 'uuid-aleatorio-2', status: 'AWAITING_DRIVER' });
        prisma.delivery.findFirst
          .mockResolvedValueOnce(fullDeliveryRow({ id: 'uuid-aleatorio-1' }))
          .mockResolvedValueOnce(fullDeliveryRow({ id: 'uuid-aleatorio-2' }));

        const first = await service.createFromPartner({
          ...basePartnerInput,
          destinationKnownAtCreation: false,
          dropoffAddress: undefined,
          partnerSystem: 'INOVAFARMA',
          idempotencyKey: 'shared-idem-key',
        });
        const second = await service.createFromPartner({
          ...basePartnerInput,
          destinationKnownAtCreation: false,
          dropoffAddress: undefined,
          partnerSystem: 'OUTRO_ERP',
          partnerApiKeyId: 'partner-key-2',
          idempotencyKey: 'shared-idem-key',
        });

        expect(first.id).not.toBe(second.id);
        expect(
          (tx.delivery.create.mock.calls[0]?.[0]?.data as Record<string, unknown>)['id'],
        ).toBeUndefined();
        expect(
          (tx.delivery.create.mock.calls[1]?.[0]?.data as Record<string, unknown>)['id'],
        ).toBeUndefined();
        expect(tx.partnerDeliveryLink.create).toHaveBeenNthCalledWith(
          1,
          expect.objectContaining({
            data: expect.objectContaining({
              deliveryId: 'uuid-aleatorio-1',
              partnerSystem: 'INOVAFARMA',
              idempotencyKey: 'shared-idem-key',
            }),
          }),
        );
        expect(tx.partnerDeliveryLink.create).toHaveBeenNthCalledWith(
          2,
          expect.objectContaining({
            data: expect.objectContaining({
              deliveryId: 'uuid-aleatorio-2',
              partnerSystem: 'OUTRO_ERP',
              idempotencyKey: 'shared-idem-key',
            }),
          }),
        );
      });

      it('faz rollback transacional e não deixa Delivery órfã nem dispara despacho se a criação de PartnerDeliveryLink falhar', async () => {
        prisma.company.findUnique.mockResolvedValue({
          id: 'company-1',
          status: 'ACTIVE',
          regionId: 'region-1',
        });
        prisma.companyAddress.findFirst.mockResolvedValue(pickupAddress);

        const committedDeliveries: string[] = [];
        tx.delivery.create.mockResolvedValue({ id: 'delivery-rolled-back', status: 'AWAITING_DRIVER' });
        tx.partnerDeliveryLink.create.mockRejectedValue(new Error('link unique failure'));
        prisma.$transaction.mockImplementationOnce(async (cb: (client: unknown) => Promise<unknown>) => {
          const staged: string[] = [];
          const txRollback = {
            ...tx,
            delivery: {
              ...tx.delivery,
              create: async (args: unknown) => {
                const row = (await tx.delivery.create(args)) as { id: string };
                staged.push(row.id);
                return row;
              },
            },
          };
          const out = await cb(txRollback);
          committedDeliveries.push(...staged);
          return out;
        });

        await expect(
          service.createFromPartner({
            ...basePartnerInput,
            destinationKnownAtCreation: false,
            dropoffAddress: undefined,
          }),
        ).rejects.toThrow('link unique failure');

        expect(committedDeliveries).toEqual([]);
        expect(dispatchService.dispatchDelivery).not.toHaveBeenCalled();
        expect(dispatchService.scheduleActivation).not.toHaveBeenCalled();
        expect(realtimeGateway.emitDeliveryUpdated).not.toHaveBeenCalled();
        expect(realtimeGateway.emitAdminActivity).not.toHaveBeenCalled();
      });

      it('converte ReturnNotSupportedError em UnprocessableEntityException no Modo A e no Modo B', async () => {
        prisma.company.findUnique.mockResolvedValue({
          id: 'company-1',
          status: 'ACTIVE',
          regionId: 'region-1',
        });
        pricingService.assertPriceable.mockRejectedValueOnce(new ReturnNotSupportedError());

        await expect(
          service.createFromPartner({
            ...basePartnerInput,
            destinationKnownAtCreation: false,
            dropoffAddress: undefined,
            requiresReturn: true,
          }),
        ).rejects.toMatchObject({
          status: 422,
        });

        prisma.companyAddress.findFirst.mockResolvedValue(pickupAddress);
        googleMapsService.getDistance.mockResolvedValue({ distanceKm: 3, durationMinutes: 10 });
        pricingService.quote.mockRejectedValueOnce(new ReturnNotSupportedError());

        await expect(
          service.createFromPartner({
            ...basePartnerInput,
            requiresReturn: true,
          }),
        ).rejects.toBeInstanceOf(UnprocessableEntityException);
        expect(tx.delivery.create).not.toHaveBeenCalled();
      });
    });

    describe('detailForCompany', () => {
      it('retorna detalhe escopado à empresa estritamente em modo somente leitura, sem reverse geocoding nem escrita', async () => {
        prisma.delivery.findFirst.mockResolvedValue(
          fullDeliveryRow({
            id: 'delivery-ro-1',
            companyId: 'company-1',
            failureReason: 'RECIPIENT_ABSENT',
            addresses: [
              {
                type: 'DROPOFF',
                street: null,
                number: null,
                complement: null,
                city: null,
                state: null,
                zip: null,
                lat: { toString: () => '-20.15' },
                lng: { toString: () => '-41.62' },
                referenceNote: null,
              },
            ],
          }),
        );

        const detail = await service.detailForCompany('company-1', 'delivery-ro-1');

        expect(prisma.delivery.findFirst).toHaveBeenCalledWith(
          expect.objectContaining({
            where: { id: 'delivery-ro-1', companyId: 'company-1' },
          }),
        );
        expect(detail.id).toBe('delivery-ro-1');
        expect(detail.failureReason).toBe('RECIPIENT_ABSENT');
        expect(detail.financialAdjustment).toBeUndefined();
        expect(googleMapsService.reverseGeocode).not.toHaveBeenCalled();
        expect(prisma.deliveryAddress.updateMany).not.toHaveBeenCalled();
        expect(prisma.walletTransaction.findUnique).not.toHaveBeenCalled();
        expect(prisma.$transaction).not.toHaveBeenCalled();
      });

      it('lança NotFoundException quando entrega não existe ou pertence a outra empresa', async () => {
        prisma.delivery.findFirst.mockResolvedValueOnce(null);
        await expect(service.detailForCompany('company-1', 'delivery-x')).rejects.toBeInstanceOf(
          NotFoundException,
        );

        prisma.delivery.findFirst.mockResolvedValueOnce(
          fullDeliveryRow({ id: 'delivery-other', companyId: 'company-2' }),
        );
        await expect(
          service.detailForCompany('company-1', 'delivery-other'),
        ).rejects.toBeInstanceOf(NotFoundException);
      });
    });

    describe('cancelFromPartner', () => {
      const partnerDeliveryRow = (overrides: Partial<Record<string, unknown>> = {}) =>
        fullDeliveryRow({
          companyId: 'company-1',
          integrationId: null,
          batchId: null,
          status: 'AWAITING_DRIVER',
          partnerDeliveryLink: { companyId: 'company-1', partnerSystem: 'INOVAFARMA' },
          ...overrides,
        });

      it('cancela entrega SCHEDULED e AWAITING_DRIVER com vínculo válido, reafirmando empresa e limites no banco', async () => {
        prisma.delivery.findFirst.mockResolvedValueOnce(
          partnerDeliveryRow({ status: 'SCHEDULED' }),
        );

        await expect(
          service.cancelFromPartner({
            companyId: 'company-1',
            partnerSystem: 'INOVAFARMA',
            deliveryId: 'delivery-1',
            note: 'Cancelado pela Inovafarma',
          }),
        ).resolves.toBe('CANCELLED');

        expect(prisma.delivery.findFirst).toHaveBeenCalledWith(
          expect.objectContaining({
            where: {
              id: 'delivery-1',
              companyId: 'company-1',
              integrationId: null,
              partnerDeliveryLink: {
                is: {
                  companyId: 'company-1',
                  partnerSystem: 'INOVAFARMA',
                },
              },
            },
          }),
        );
        expect(tx.delivery.updateMany).toHaveBeenCalledWith({
          where: {
            id: 'delivery-1',
            status: 'SCHEDULED',
            companyId: 'company-1',
            integrationId: null,
            batchId: null,
          },
          data: { status: 'CANCELLED', statusChangedAt: expect.any(Date) },
        });
        expect(tx.deliveryStatusHistory.create).toHaveBeenCalledWith({
          data: expect.objectContaining({
            deliveryId: 'delivery-1',
            fromStatus: 'SCHEDULED',
            toStatus: 'CANCELLED',
            changedByUserId: null,
            note: 'Cancelado pela Inovafarma',
          }),
        });
        expect(dispatchService.cancelScheduledActivation).toHaveBeenCalledWith('delivery-1');
        expect(realtimeGateway.emitDeliveryUpdated).toHaveBeenCalledTimes(1);

        prisma.delivery.findFirst.mockResolvedValueOnce(
          partnerDeliveryRow({ status: 'AWAITING_DRIVER' }),
        );
        await expect(
          service.cancelFromPartner({
            companyId: 'company-1',
            partnerSystem: 'INOVAFARMA',
            deliveryId: 'delivery-1',
            note: 'Cancelado pela Inovafarma',
          }),
        ).resolves.toBe('CANCELLED');
        expect(dispatchService.expirePendingOfferForDelivery).toHaveBeenCalledWith('delivery-1', tx);
      });

      it('retorna ALREADY_CANCELLED e ALREADY_COMPLETED sem alterar o banco', async () => {
        prisma.delivery.findFirst.mockResolvedValueOnce(
          partnerDeliveryRow({ status: 'CANCELLED' }),
        );
        await expect(
          service.cancelFromPartner({
            companyId: 'company-1',
            partnerSystem: 'INOVAFARMA',
            deliveryId: 'delivery-1',
            note: 'x',
          }),
        ).resolves.toBe('ALREADY_CANCELLED');

        prisma.delivery.findFirst.mockResolvedValueOnce(
          partnerDeliveryRow({ status: 'COMPLETED' }),
        );
        await expect(
          service.cancelFromPartner({
            companyId: 'company-1',
            partnerSystem: 'INOVAFARMA',
            deliveryId: 'delivery-1',
            note: 'x',
          }),
        ).resolves.toBe('ALREADY_COMPLETED');

        expect(tx.delivery.updateMany).not.toHaveBeenCalled();
      });

      it('retorna NOT_FOUND para outra empresa, entrega manual, outro partnerSystem ou Aiqfome', async () => {
        prisma.delivery.findFirst.mockResolvedValueOnce(null);
        await expect(
          service.cancelFromPartner({
            companyId: 'company-2',
            partnerSystem: 'INOVAFARMA',
            deliveryId: 'delivery-1',
            note: 'outra empresa',
          }),
        ).resolves.toBe('NOT_FOUND');

        prisma.delivery.findFirst.mockResolvedValueOnce(
          partnerDeliveryRow({ partnerDeliveryLink: null }),
        );
        await expect(
          service.cancelFromPartner({
            companyId: 'company-1',
            partnerSystem: 'INOVAFARMA',
            deliveryId: 'delivery-1',
            note: 'manual sem vínculo',
          }),
        ).resolves.toBe('NOT_FOUND');

        prisma.delivery.findFirst.mockResolvedValueOnce(
          partnerDeliveryRow({
            partnerDeliveryLink: { companyId: 'company-1', partnerSystem: 'OUTRO_ERP' },
          }),
        );
        await expect(
          service.cancelFromPartner({
            companyId: 'company-1',
            partnerSystem: 'INOVAFARMA',
            deliveryId: 'delivery-1',
            note: 'outro partnerSystem',
          }),
        ).resolves.toBe('NOT_FOUND');

        prisma.delivery.findFirst.mockResolvedValueOnce(
          partnerDeliveryRow({ integrationId: 'aiqfome-int-1' }),
        );
        await expect(
          service.cancelFromPartner({
            companyId: 'company-1',
            partnerSystem: 'INOVAFARMA',
            deliveryId: 'delivery-1',
            note: 'aiqfome',
          }),
        ).resolves.toBe('NOT_FOUND');

        expect(tx.delivery.updateMany).not.toHaveBeenCalled();
      });

      it('retorna NOT_CANCELLABLE para entrega em lote ou já aceita por motoboy', async () => {
        prisma.delivery.findFirst.mockResolvedValueOnce(
          partnerDeliveryRow({ batchId: 'batch-1', status: 'AWAITING_DRIVER' }),
        );
        await expect(
          service.cancelFromPartner({
            companyId: 'company-1',
            partnerSystem: 'INOVAFARMA',
            deliveryId: 'delivery-1',
            note: 'lote',
          }),
        ).resolves.toBe('NOT_CANCELLABLE');

        prisma.delivery.findFirst.mockResolvedValueOnce(
          partnerDeliveryRow({ status: 'ACCEPTED' }),
        );
        await expect(
          service.cancelFromPartner({
            companyId: 'company-1',
            partnerSystem: 'INOVAFARMA',
            deliveryId: 'delivery-1',
            note: 'já aceito',
          }),
        ).resolves.toBe('NOT_CANCELLABLE');

        expect(tx.delivery.updateMany).not.toHaveBeenCalled();
      });

      it('trata concorrência entre mudança de status e cancelamento de forma atômica', async () => {
        // Caso 1: SCHEDULED passa para AWAITING_DRIVER durante o cancelamento -> relê e cancela.
        prisma.delivery.findFirst
          .mockResolvedValueOnce(partnerDeliveryRow({ status: 'SCHEDULED' }))
          .mockResolvedValueOnce(partnerDeliveryRow({ status: 'AWAITING_DRIVER' }));
        tx.delivery.updateMany.mockResolvedValueOnce({ count: 0 }).mockResolvedValueOnce({ count: 1 });

        await expect(
          service.cancelFromPartner({
            companyId: 'company-1',
            partnerSystem: 'INOVAFARMA',
            deliveryId: 'delivery-1',
            note: 'corrida agendada',
          }),
        ).resolves.toBe('CANCELLED');
        expect(dispatchService.expirePendingOfferForDelivery).toHaveBeenCalledWith('delivery-1', tx);

        // Caso 2: motoboy aceita entre leitura e escrita -> devolve NOT_CANCELLABLE sem histórico.
        tx.deliveryStatusHistory.create.mockClear();
        prisma.delivery.findFirst
          .mockResolvedValueOnce(partnerDeliveryRow({ status: 'AWAITING_DRIVER' }))
          .mockResolvedValueOnce(partnerDeliveryRow({ status: 'ACCEPTED' }));
        tx.delivery.updateMany.mockResolvedValueOnce({ count: 0 });

        await expect(
          service.cancelFromPartner({
            companyId: 'company-1',
            partnerSystem: 'INOVAFARMA',
            deliveryId: 'delivery-1',
            note: 'corrida aceite',
          }),
        ).resolves.toBe('NOT_CANCELLABLE');
        expect(tx.deliveryStatusHistory.create).not.toHaveBeenCalled();

        // Caso 3: outro cancelamento concorrente conclui antes -> devolve ALREADY_CANCELLED sem histórico duplicado.
        prisma.delivery.findFirst
          .mockResolvedValueOnce(partnerDeliveryRow({ status: 'AWAITING_DRIVER' }))
          .mockResolvedValueOnce(partnerDeliveryRow({ status: 'CANCELLED' }));
        tx.delivery.updateMany.mockResolvedValueOnce({ count: 0 });

        await expect(
          service.cancelFromPartner({
            companyId: 'company-1',
            partnerSystem: 'INOVAFARMA',
            deliveryId: 'delivery-1',
            note: 'corrida cancelamento duplo',
          }),
        ).resolves.toBe('ALREADY_CANCELLED');
        expect(tx.deliveryStatusHistory.create).not.toHaveBeenCalled();
      });
    });

    describe('proteção dos filtros de cancelBySystem', () => {
      it('preserva id e status em cancelFromStoreOrder/cancelFromIntegration (sem extraWhere) e em cancelFromPartner (com extraWhere)', async () => {
        prisma.delivery.findFirst.mockResolvedValueOnce(
          fullDeliveryRow({ id: 'delivery-store-1', status: 'AWAITING_DRIVER' }),
        );
        await service.cancelFromStoreOrder('company-1', 'delivery-store-1', 'Cancelado na loja');
        expect(tx.delivery.updateMany).toHaveBeenNthCalledWith(1, {
          where: { id: 'delivery-store-1', status: 'AWAITING_DRIVER' },
          data: { status: 'CANCELLED', statusChangedAt: expect.any(Date) },
        });

        prisma.delivery.findUnique.mockResolvedValueOnce(
          fullDeliveryRow({ id: 'delivery-aiq-1', status: 'SCHEDULED' }),
        );
        await service.cancelFromIntegration('integracao-1', 'aiq-order-1');
        expect(tx.delivery.updateMany).toHaveBeenNthCalledWith(2, {
          where: { id: 'delivery-aiq-1', status: 'SCHEDULED' },
          data: { status: 'CANCELLED', statusChangedAt: expect.any(Date) },
        });

        prisma.delivery.findFirst.mockResolvedValueOnce(
          fullDeliveryRow({
            id: 'delivery-partner-1',
            companyId: 'company-1',
            integrationId: null,
            batchId: null,
            status: 'AWAITING_DRIVER',
            partnerDeliveryLink: { companyId: 'company-1', partnerSystem: 'INOVAFARMA' },
          }),
        );
        await service.cancelFromPartner({
          companyId: 'company-1',
          partnerSystem: 'INOVAFARMA',
          deliveryId: 'delivery-partner-1',
          note: 'Cancelado pela Partner API',
        });
        expect(tx.delivery.updateMany).toHaveBeenNthCalledWith(3, {
          where: {
            id: 'delivery-partner-1',
            status: 'AWAITING_DRIVER',
            companyId: 'company-1',
            integrationId: null,
            batchId: null,
          },
          data: { status: 'CANCELLED', statusChangedAt: expect.any(Date) },
        });
      });
    });
  });

  describe('quoteForCompany', () => {
    beforeEach(() => {
      prisma.companyTeamMember.findFirst.mockResolvedValue({
        company: { id: 'company-1', status: 'ACTIVE', regionId: 'region-1' },
      });
      prisma.companyAddress.findFirst.mockResolvedValue(pickupAddress);
      prisma.serviceType.findFirst.mockResolvedValue({ id: 'st-1', name: 'Moto' });
      googleMapsService.getDistance.mockResolvedValue({ distanceKm: 4.5, durationMinutes: 14 });
      pricingService.quote.mockResolvedValue({
        chargeableDistanceKm: 1.5,
        distanceFee: 3,
        subtotal: 12,
        returnValue: 5,
        surchargeLabel: 'Chuva',
        surchargeValue: 2,
        totalValue: 19,
        driverValue: 15,
        platformValue: 4,
      });
    });

    it('calcula cotação com endereço estruturado, retorno e taxa adicional sem expor divisão interna nem criar pedido', async () => {
      const result = await service.quoteForCompany(companyUser, {
        serviceTypeId: 'st-1',
        requiresReturn: true,
        dropoffAddress: {
          street: 'Avenida Antônio Florêncio Alvim',
          number: '900',
          city: 'Lajinha',
          state: 'MG',
          zip: '36980000',
        },
      });

      expect(googleMapsService.getDistance).toHaveBeenCalledWith({
        origin: { address: 'Rua da Loja, 100, Lajinha - MG, 36930000' },
        destination: { address: 'Avenida Antônio Florêncio Alvim, 900, Lajinha - MG, 36980000' },
      });
      expect(pricingService.quote).toHaveBeenCalledWith({
        companyId: 'company-1',
        regionId: 'region-1',
        serviceTypeId: 'st-1',
        distanceKm: 4.5,
        requiresReturn: true,
        at: expect.any(Date),
      });
      expect(result).toEqual({
        serviceTypeId: 'st-1',
        serviceTypeName: 'Moto',
        pickupAddress: 'Rua da Loja, 100, Lajinha - MG, 36930000',
        destinationAddress: 'Avenida Antônio Florêncio Alvim, 900, Lajinha - MG, 36980000',
        distanceKm: 4.5,
        durationMinutes: 14,
        chargeableDistanceKm: 1.5,
        distanceFee: 3,
        subtotal: 12,
        requiresReturn: true,
        returnValue: 5,
        surchargeLabel: 'Chuva',
        surchargeValue: 2,
        totalValue: 19,
        quotedAt: expect.any(String),
      });
      expect(result).not.toHaveProperty('driverValue');
      expect(result).not.toHaveProperty('platformValue');
      expect(tx.delivery.create).not.toHaveBeenCalled();
      expect(dispatchService.dispatchDelivery).not.toHaveBeenCalled();
      expect(dispatchService.assertConfigured).not.toHaveBeenCalled();
    });

    it('aceita endereço estruturado sem número (nível de rua)', async () => {
      await service.quoteForCompany(companyUser, {
        serviceTypeId: 'st-1',
        requiresReturn: false,
        dropoffAddress: {
          street: 'Avenida Antônio Florêncio Alvim',
          city: 'Lajinha',
          state: 'MG',
        },
      });

      expect(googleMapsService.getDistance).toHaveBeenCalledWith({
        origin: { address: 'Rua da Loja, 100, Lajinha - MG, 36930000' },
        destination: { address: 'Avenida Antônio Florêncio Alvim, Lajinha - MG' },
      });
    });

    it('usa coordenadas quando não há endereço estruturado', async () => {
      const result = await service.quoteForCompany(companyUser, {
        serviceTypeId: 'st-1',
        requiresReturn: false,
        dropoffAddress: {
          formattedAddress: 'Centro, Lajinha - MG',
          lat: -20.151,
          lng: -41.621,
        },
      });

      expect(googleMapsService.getDistance).toHaveBeenCalledWith({
        origin: { address: 'Rua da Loja, 100, Lajinha - MG, 36930000' },
        destination: { lat: -20.151, lng: -41.621 },
      });
      expect(result.destinationAddress).toBe('Centro, Lajinha - MG');
    });

    it('converte ReturnNotSupportedError em 422', async () => {
      pricingService.quote.mockRejectedValueOnce(new ReturnNotSupportedError());

      await expect(
        service.quoteForCompany(companyUser, {
          serviceTypeId: 'st-1',
          requiresReturn: true,
          dropoffAddress: {
            street: 'Rua B',
            number: '10',
            city: 'Lajinha',
            state: 'MG',
          },
        }),
      ).rejects.toThrow(UnprocessableEntityException);
    });

    it('rejeita modalidade inativa ou inexistente com 422', async () => {
      prisma.serviceType.findFirst.mockResolvedValueOnce(null);

      await expect(
        service.quoteForCompany(companyUser, {
          serviceTypeId: 'st-inativa',
          requiresReturn: false,
          dropoffAddress: { street: 'Rua B', city: 'Lajinha', state: 'MG' },
        }),
      ).rejects.toThrow(UnprocessableEntityException);
      expect(googleMapsService.getDistance).not.toHaveBeenCalled();
    });

    it('rejeita empresa sem endereço de coleta com 409', async () => {
      prisma.companyAddress.findFirst.mockResolvedValueOnce(null);

      await expect(
        service.quoteForCompany(companyUser, {
          serviceTypeId: 'st-1',
          requiresReturn: false,
          dropoffAddress: { street: 'Rua B', city: 'Lajinha', state: 'MG' },
        }),
      ).rejects.toThrow(ConflictException);
    });

    it('rejeita empresa suspensa ou pendente com 403', async () => {
      prisma.companyTeamMember.findFirst.mockResolvedValueOnce({
        company: { id: 'company-1', status: 'SUSPENDED', regionId: 'region-1' },
      });
      await expect(
        service.quoteForCompany(companyUser, {
          serviceTypeId: 'st-1',
          requiresReturn: false,
          dropoffAddress: { street: 'Rua B', city: 'Lajinha', state: 'MG' },
        }),
      ).rejects.toThrow(ForbiddenException);

      prisma.companyTeamMember.findFirst.mockResolvedValueOnce({
        company: { id: 'company-1', status: 'PENDING', regionId: 'region-1' },
      });
      await expect(
        service.quoteForCompany(companyUser, {
          serviceTypeId: 'st-1',
          requiresReturn: false,
          dropoffAddress: { street: 'Rua B', city: 'Lajinha', state: 'MG' },
        }),
      ).rejects.toThrow(ForbiddenException);
    });

    it('propaga falha de rota do Google Maps como 503', async () => {
      googleMapsService.getDistance.mockRejectedValueOnce(new GoogleMapsNoRouteError());

      await expect(
        service.quoteForCompany(companyUser, {
          serviceTypeId: 'st-1',
          requiresReturn: false,
          dropoffAddress: { street: 'Rua B', city: 'Lajinha', state: 'MG' },
        }),
      ).rejects.toThrow(ServiceUnavailableException);
    });
  });
});
