import { UnauthorizedException, UnprocessableEntityException } from '@nestjs/common';
import { createHash } from 'node:crypto';
import type { Queue } from 'bullmq';
import type { ConfigService } from '@nestjs/config';
import { PrismaService } from '../../prisma/prisma.service';
import { DeliveriesService } from '../../deliveries/deliveries.service';
import { AiqfomeClient } from './aiqfome-client';
import { AiqfomeTokenService } from './aiqfome-token.service';
import { AiqfomeWebhookService } from './aiqfome-webhook.service';

describe('AiqfomeWebhookService', () => {
  const secret = 'segredo-webhook-de-teste';
  const publicId = '11111111-1111-4111-8111-111111111111';
  const integrationId = '22222222-2222-4222-8222-222222222222';
  const webhookConfig = {
    version: 2,
    dispatchTrigger: 'NEW_ORDER_DELAYED',
    acceptedPayment: 'PREPAID_AND_ON_DELIVERY',
    store: { id: '54044', name: 'Loja', status: 'OPEN', document: '123', address: null },
    scopes: ['aqf:store:read', 'aqf:store:create', 'aqf:order:read', 'aqf:order:create'],
    serviceTypeId: '33333333-3333-4333-8333-333333333333',
    dispatchDelayMinutes: 10,
    webhook: {
      status: 'ACTIVE',
      secretDigest: createHash('sha256').update(secret).digest('hex'),
      registrations: [{ id: '1', event: 'new-order' }],
      updatedAt: '2026-08-28T12:00:00.000Z',
    },
    errorCode: null,
  };
  const envelope = {
    event: 'new-order' as const,
    store_id: '54044',
    data: { order_id: '68670787', created_at: '2026-08-28 09:00:00', user_name: 'Nao persistir' },
  };

  function subject() {
    const prisma = {
      integration: {
        findFirst: jest.fn().mockResolvedValue({ id: integrationId, config: webhookConfig }),
        update: jest.fn().mockResolvedValue({ id: integrationId }),
      },
      integrationInboundEvent: {
        create: jest.fn().mockResolvedValue({ id: 'event-1', status: 'RECEIVED', attempts: 0 }),
        findUniqueOrThrow: jest.fn(),
        findUnique: jest.fn(),
        updateMany: jest.fn().mockResolvedValue({ count: 0 }),
        update: jest.fn().mockResolvedValue({ id: 'event-1' }),
        findMany: jest.fn().mockResolvedValue([]),
      },
      platformSettings: {
        findUnique: jest.fn().mockResolvedValue({ aiqfomeDispatchDelayMinutes: 10 }),
      },
      $transaction: jest.fn().mockResolvedValue([]),
    };
    const tokenService = {
      executeWithAccessToken: jest.fn(),
    };
    const client = {
      getOrder: jest.fn(),
    };
    const deliveriesService = {
      createFromIntegration: jest.fn(),
      cancelFromIntegration: jest.fn(),
    };
    const queue = { add: jest.fn().mockResolvedValue(undefined) };
    return {
      service: new AiqfomeWebhookService(
        prisma as unknown as PrismaService,
        {} as ConfigService,
        client as unknown as AiqfomeClient,
        tokenService as unknown as AiqfomeTokenService,
        deliveriesService as unknown as DeliveriesService,
        queue as unknown as Queue,
      ),
      prisma,
      tokenService,
      client,
      deliveriesService,
      queue,
    };
  }

  it('autentica, persiste somente o envelope normalizado e enfileira', async () => {
    const { service, prisma, queue } = subject();

    await expect(service.receive(publicId, secret, envelope)).resolves.toEqual({
      accepted: true,
      duplicate: false,
    });

    const data = prisma.integrationInboundEvent.create.mock.calls[0]?.[0]?.data;
    expect(data).toMatchObject({
      integrationId,
      eventType: 'new-order',
      externalOrderId: '68670787',
      storeId: '54044',
      payload: { timestamp: '2026-08-28 09:00:00' },
    });
    expect(JSON.stringify(data)).not.toContain('Nao persistir');
    expect(queue.add).toHaveBeenCalledWith(
      'process-aiqfome-inbound',
      { eventId: 'event-1' },
      expect.objectContaining({ attempts: 8 }),
    );
  });

  it('rejeita segredo incorreto antes de persistir qualquer evento', async () => {
    const { service, prisma, queue } = subject();

    await expect(service.receive(publicId, 'segredo-incorreto', envelope)).rejects.toBeInstanceOf(
      UnauthorizedException,
    );
    expect(prisma.integrationInboundEvent.create).not.toHaveBeenCalled();
    expect(queue.add).not.toHaveBeenCalled();
  });

  it('recupera eventos persistidos quando o enfileiramento inicial falhou', async () => {
    const { service, prisma, queue } = subject();
    prisma.integrationInboundEvent.findMany.mockResolvedValue([
      { id: 'event-pendente', attempts: 3 },
    ]);

    await service.enqueuePending();

    expect(prisma.integrationInboundEvent.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ status: 'PROCESSING' }),
        data: { status: 'FAILED', errorCode: 'STALE_PROCESSING_RECOVERED' },
      }),
    );
    expect(queue.add).toHaveBeenCalledWith(
      'process-aiqfome-inbound',
      { eventId: 'event-pendente' },
      expect.objectContaining({ jobId: 'aiqfome-inbound-event-pendente-3' }),
    );
  });

  describe('process() inbound (regressão Etapa 3.4B)', () => {
    const aiqfomeOrder = {
      data: {
        id: '68670787',
        is_cancelled: false,
        is_delivered: false,
        is_pickup: false,
        is_aiqentrega_delivery: false,
        is_scheduled: false,
        store: { id: '54044' },
        payment_method: { name: 'Dinheiro', pre_paid: false, change: 50 },
        order_observations: 'Sem cebola',
        user: {
          name: 'João',
          surname: 'Silva',
          mobile_phone: '33999112233',
          address: {
            street_name: 'Rua Central',
            number: '150',
            complement: 'Casa',
            city_name: 'Lajinha',
            state_uf: 'MG',
            zip_code: '36980000',
            reference: 'Esquina',
            latitude: -20.15,
            longitude: -41.62,
          },
        },
      },
    };

    it('processa new-order chamando createFromIntegration(), vinculando entrega e finalizando em PROCESSED', async () => {
      const { service, prisma, tokenService, client, deliveriesService } = subject();
      prisma.integrationInboundEvent.updateMany.mockResolvedValue({ count: 1 });
      prisma.integrationInboundEvent.findUnique.mockResolvedValue({
        id: 'event-1',
        integrationId,
        eventType: 'new-order',
        externalOrderId: '68670787',
        storeId: '54044',
        receivedAt: new Date('2026-08-28T12:00:00.000Z'),
        payload: { timestamp: '2026-08-28 09:00:00' },
        integration: { id: integrationId, companyId: 'company-1', config: webhookConfig },
      });
      tokenService.executeWithAccessToken.mockImplementation(
        async (_id: string, cb: (tok: string) => unknown) => cb('access-token'),
      );
      client.getOrder.mockResolvedValue(aiqfomeOrder);
      deliveriesService.createFromIntegration.mockResolvedValue({ id: 'del-aiq-1' });

      await expect(service.process('event-1')).resolves.toBeUndefined();

      expect(deliveriesService.createFromIntegration).toHaveBeenCalledWith(
        'company-1',
        integrationId,
        '68670787',
        expect.objectContaining({
          serviceTypeId: webhookConfig.serviceTypeId,
          requiresReturn: true,
        }),
      );
      expect(prisma.integrationInboundEvent.update).toHaveBeenLastCalledWith({
        where: { id: 'event-1' },
        data: {
          status: 'PROCESSED',
          errorCode: null,
          processedAt: expect.any(Date),
        },
      });
    });

    it('classifica evento como REVIEW sem retry quando createFromIntegration() lança UnprocessableEntityException de ReturnNotSupportedError', async () => {
      const { service, prisma, tokenService, client, deliveriesService } = subject();
      prisma.integrationInboundEvent.updateMany.mockResolvedValue({ count: 1 });
      prisma.integrationInboundEvent.findUnique.mockResolvedValue({
        id: 'event-2',
        integrationId,
        eventType: 'new-order',
        externalOrderId: '68670787',
        storeId: '54044',
        receivedAt: new Date('2026-08-28T12:00:00.000Z'),
        payload: { timestamp: '2026-08-28 09:00:00' },
        integration: { id: integrationId, companyId: 'company-1', config: webhookConfig },
      });
      tokenService.executeWithAccessToken.mockImplementation(
        async (_id: string, cb: (tok: string) => unknown) => cb('access-token'),
      );
      client.getOrder.mockResolvedValue(aiqfomeOrder);
      deliveriesService.createFromIntegration.mockRejectedValue(
        new UnprocessableEntityException({
          message: 'Retorno não suportado pela tabela.',
          code: 'RETURN_NOT_SUPPORTED',
        }),
      );

      await expect(service.process('event-2')).resolves.toBeUndefined();

      expect(prisma.integrationInboundEvent.update).toHaveBeenLastCalledWith({
        where: { id: 'event-2' },
        data: {
          status: 'REVIEW',
          errorCode: 'UnprocessableEntityException',
          processedAt: expect.any(Date),
        },
      });
    });

    it('processa cancel-order encaminhando REVIEW quando cancelFromIntegration() retorna REVIEW', async () => {
      const { service, prisma, deliveriesService } = subject();
      prisma.integrationInboundEvent.updateMany.mockResolvedValue({ count: 1 });
      prisma.integrationInboundEvent.findUnique.mockResolvedValue({
        id: 'event-3',
        integrationId,
        eventType: 'cancel-order',
        externalOrderId: '68670787',
        storeId: '54044',
        receivedAt: new Date('2026-08-28T12:00:00.000Z'),
        payload: { reason: 'Cancelado apos aceite' },
        integration: { id: integrationId, companyId: 'company-1', config: webhookConfig },
      });
      deliveriesService.cancelFromIntegration.mockResolvedValue('REVIEW');

      await expect(service.process('event-3')).resolves.toBeUndefined();

      expect(deliveriesService.cancelFromIntegration).toHaveBeenCalledWith(
        integrationId,
        '68670787',
        'Cancelado apos aceite',
      );
      expect(prisma.integrationInboundEvent.update).toHaveBeenLastCalledWith({
        where: { id: 'event-3' },
        data: {
          status: 'REVIEW',
          errorCode: 'CANCEL_AFTER_ACCEPTANCE',
          processedAt: expect.any(Date),
        },
      });
    });
  });
});
