import 'reflect-metadata';
import { HttpStatus, UseFilters, UseGuards } from '@nestjs/common';
import { PATH_METADATA } from '@nestjs/common/constants';
import type { Response } from 'express';
import { PartnerApiKeyGuard } from './guards/partner-api-key.guard';
import { PartnerRateLimitGuard } from './guards/partner-rate-limit.guard';
import { PartnerScopesGuard } from './guards/partner-scopes.guard';
import { PARTNER_SCOPES_METADATA_KEY } from './partner-api.constants';
import { PartnerExceptionFilter } from './partner-api.exception';
import type { AuthenticatedPartnerContext } from './partner-api.types';
import { PartnerDeliveriesController } from './partner-deliveries.controller';
import type { PartnerDeliveriesService } from './partner-deliveries.service';

describe('PartnerDeliveriesController', () => {
  const partner: AuthenticatedPartnerContext = {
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

  let controller: PartnerDeliveriesController;
  let service: {
    create: jest.Mock;
    list: jest.Mock;
    getByExternalOrderId: jest.Mock;
    getById: jest.Mock;
    cancel: jest.Mock;
  };

  beforeEach(() => {
    service = {
      create: jest.fn(),
      list: jest.fn(),
      getByExternalOrderId: jest.fn(),
      getById: jest.fn(),
      cancel: jest.fn(),
    };
    controller = new PartnerDeliveriesController(
      service as unknown as PartnerDeliveriesService,
    );
  });

  it('configura guards na ordem correta, PartnerExceptionFilter e rota by-external-id antes de :id', () => {
    const guards = Reflect.getMetadata('__guards__', PartnerDeliveriesController);
    expect(guards).toEqual([PartnerApiKeyGuard, PartnerRateLimitGuard, PartnerScopesGuard]);
    expect(UseGuards).toBeDefined();

    const filters = Reflect.getMetadata('__exceptionFilters__', PartnerDeliveriesController);
    expect(filters).toEqual([PartnerExceptionFilter]);
    expect(UseFilters).toBeDefined();

    const controllerPath = Reflect.getMetadata(PATH_METADATA, PartnerDeliveriesController);
    expect(controllerPath).toBe('partner/v1/deliveries');

    const methodNames = Object.getOwnPropertyNames(PartnerDeliveriesController.prototype);
    expect(methodNames.indexOf('getByExternalId')).toBeGreaterThan(-1);
    expect(methodNames.indexOf('getById')).toBeGreaterThan(-1);
    expect(methodNames.indexOf('getByExternalId')).toBeLessThan(methodNames.indexOf('getById'));

    expect(
      Reflect.getMetadata(PARTNER_SCOPES_METADATA_KEY, PartnerDeliveriesController.prototype.create),
    ).toEqual(['deliveries:create']);
    expect(
      Reflect.getMetadata(PARTNER_SCOPES_METADATA_KEY, PartnerDeliveriesController.prototype.list),
    ).toEqual(['deliveries:read']);
    expect(
      Reflect.getMetadata(
        PARTNER_SCOPES_METADATA_KEY,
        PartnerDeliveriesController.prototype.getByExternalId,
      ),
    ).toEqual(['deliveries:read']);
    expect(
      Reflect.getMetadata(PARTNER_SCOPES_METADATA_KEY, PartnerDeliveriesController.prototype.getById),
    ).toEqual(['deliveries:read']);
    expect(
      Reflect.getMetadata(PARTNER_SCOPES_METADATA_KEY, PartnerDeliveriesController.prototype.cancel),
    ).toEqual(['deliveries:cancel']);
  });

  it('define status 201 + X-Idempotency-Replayed=false na criação e 200 + X-Idempotency-Replayed=true no replay', async () => {
    const response = {
      setHeader: jest.fn(),
      status: jest.fn(),
    } as unknown as Response;

    service.create.mockResolvedValueOnce({
      delivery: { id: 'del-1' },
      replayed: false,
    });
    const created = await controller.create(
      partner,
      {
        externalOrderId: 'VENDA-1',
        destinationKnownAtCreation: false,
        requiresReturn: false,
        urgent: false,
      },
      'idem-1',
      response,
    );
    expect(created).toEqual({ id: 'del-1' });
    expect(response.setHeader).toHaveBeenCalledWith('X-Idempotency-Replayed', 'false');
    expect(response.status).toHaveBeenCalledWith(HttpStatus.CREATED);

    service.create.mockResolvedValueOnce({
      delivery: { id: 'del-1' },
      replayed: true,
    });
    await controller.create(
      partner,
      {
        externalOrderId: 'VENDA-1',
        destinationKnownAtCreation: false,
        requiresReturn: false,
        urgent: false,
      },
      'idem-1',
      response,
    );
    expect(response.setHeader).toHaveBeenCalledWith('X-Idempotency-Replayed', 'true');
    expect(response.status).toHaveBeenCalledWith(HttpStatus.OK);
  });

  it('delega list, getByExternalId, getById e cancel para PartnerDeliveriesService com contexto autenticado', async () => {
    service.list.mockResolvedValue({ items: [], page: 1, pageSize: 20, total: 0 });
    service.getByExternalOrderId.mockResolvedValue({ id: 'del-1', externalOrderId: 'EXT-1' });
    service.getById.mockResolvedValue({ id: 'del-1' });
    service.cancel.mockResolvedValue({ id: 'del-1', status: 'CANCELLED' });

    await controller.list(partner, { page: 1, pageSize: 20 });
    expect(service.list).toHaveBeenCalledWith(partner, { page: 1, pageSize: 20 });

    await controller.getByExternalId(partner, 'EXT-1');
    expect(service.getByExternalOrderId).toHaveBeenCalledWith(partner, 'EXT-1');

    await controller.getById(partner, '550e8400-e29b-41d4-a716-446655440000');
    expect(service.getById).toHaveBeenCalledWith(partner, '550e8400-e29b-41d4-a716-446655440000');

    await controller.cancel(partner, '550e8400-e29b-41d4-a716-446655440000', {
      reason: 'Cliente cancelou',
    });
    expect(service.cancel).toHaveBeenCalledWith(
      partner,
      '550e8400-e29b-41d4-a716-446655440000',
      { reason: 'Cliente cancelou' },
    );
  });
});
