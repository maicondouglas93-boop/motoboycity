import { getQueueToken } from '@nestjs/bullmq';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { Test, type TestingModule } from '@nestjs/testing';
import { QueueEvents, type Queue } from 'bullmq';
import { createHash } from 'node:crypto';
import type Redis from 'ioredis';
import request from 'supertest';
import { AppModule } from './../src/app.module';
import { buildRedisConnectionOptions } from './../src/common/redis-connection';
import { DeliveriesService } from './../src/deliveries/deliveries.service';
import {
  DISPATCH_QUEUE,
  DispatchService,
  SWEEP_DISPATCH_JOB,
} from './../src/dispatch/dispatch.service';
import {
  GoogleMapsApiError,
  GoogleMapsNoRouteError,
  GoogleMapsService,
  GoogleMapsTimeoutError,
  type ConfirmedPartnerAddress,
  type Coordinate,
} from './../src/maps/google-maps.service';
import { PARTNER_API_REDIS } from './../src/partner-api/partner-api.constants';
import { PrismaService } from './../src/prisma/prisma.service';
import { RealtimeGateway } from './../src/realtime/realtime.gateway';
import { desligarTaxasAdicionais } from './isolar-taxas';

const uniqueSuffix = Date.now();
const password = 'senhaSegura123';

const companyAEmail = `partner.deliv.a.${uniqueSuffix}@example.com`;
const companyBEmail = `partner.deliv.b.${uniqueSuffix}@example.com`;
const companyADocument = `3100100${String(uniqueSuffix).slice(-4)}`;
const companyBDocument = `3200200${String(uniqueSuffix).slice(-4)}`;

const driverEmail = `partner.deliv.driver.${uniqueSuffix}@example.com`;
const driverCpf = `771${String(uniqueSuffix).slice(-8)}`;
const driverPhone = '33988112233';
const serviceTypeCode = `PARTNER_E2E_${uniqueSuffix}`;

const adminEmail = process.env['ADMIN_SEED_EMAIL'] ?? 'admin@motoboycity.local';
const adminPassword = process.env['ADMIN_SEED_PASSWORD'] ?? 'admin_dev_only_change_me';

const pickupLat = -20.15;
const pickupLng = -41.74;
const defaultDropoffCoord = { lat: -20.155, lng: -41.745 };
const defaultDistance = { distanceKm: 5, durationMinutes: 15 };

const defaultConfirmedDropoff: ConfirmedPartnerAddress = {
  routeDestination: defaultDropoffCoord,
  dropoffCoordinate: defaultDropoffCoord,
  precisao: 'ROOFTOP',
};

const mapsStub = {
  getDistance: jest.fn(async () => defaultDistance),
  geocode: jest.fn(async (): Promise<Coordinate | null> => defaultDropoffCoord),
  confirmPartnerAddress: jest.fn(
    async (): Promise<ConfirmedPartnerAddress | null> => defaultConfirmedDropoff,
  ),
  localizar: jest.fn(async () => null),
  reverseGeocode: jest.fn(async () => null),
};

function restaurarMaps(): void {
  mapsStub.getDistance.mockReset().mockResolvedValue(defaultDistance);
  mapsStub.geocode.mockReset().mockResolvedValue(defaultDropoffCoord);
  mapsStub.confirmPartnerAddress.mockReset().mockResolvedValue(defaultConfirmedDropoff);
  mapsStub.localizar.mockReset().mockResolvedValue(null);
  mapsStub.reverseGeocode.mockReset().mockResolvedValue(null);
}

const realtimeMock = {
  emitToDriver: jest.fn(),
  emitAdminActivity: jest.fn(),
  emitDeliveryUpdated: jest.fn(),
  emitDriverPresence: jest.fn(),
  emitDriverLocation: jest.fn(),
  emitDeliveryLocation: jest.fn(),
};

function clearRealtimeMocks(): void {
  realtimeMock.emitToDriver.mockClear();
  realtimeMock.emitAdminActivity.mockClear();
  realtimeMock.emitDeliveryUpdated.mockClear();
  realtimeMock.emitDriverPresence.mockClear();
  realtimeMock.emitDriverLocation.mockClear();
  realtimeMock.emitDeliveryLocation.mockClear();
}

function makeDropoff(n: number) {
  return {
    street: `Rua Parceiro ${n}`,
    number: String(100 + n),
    complement: `Loja ${n}`,
    city: 'Lajinha',
    state: 'MG',
    zip: '36980000',
    referenceNote: `Ref ${n}`,
  };
}

function createDistanceBarrier(expectedArrivals: number): {
  waitAtMaps: () => Promise<typeof defaultDistance>;
} {
  let arrived = 0;
  let releaseAll: (() => void) | null = null;
  const gate = new Promise<void>((resolve) => {
    releaseAll = resolve;
  });

  return {
    waitAtMaps: async () => {
      arrived += 1;
      if (arrived >= expectedArrivals && releaseAll) {
        releaseAll();
      }
      await gate;
      return defaultDistance;
    },
  };
}

const FORBIDDEN_RESPONSE_KEYS = new Set([
  'cpf',
  'driverValue',
  'platformValue',
  'financialAdjustment',
  'companyCustomerId',
  'integrationId',
  'batchId',
  'changedBy',
  'changedByUserId',
  'note',
  'lat',
  'lng',
  'latitude',
  'longitude',
  'keyHash',
  'apiKey',
  'invoice',
  'invoiceId',
  'driverId',
  'pixKey',
  'passwordHash',
]);

function collectKeysAndValues(
  node: unknown,
  path = '$',
): Array<{ path: string; key?: string; value: unknown }> {
  if (Array.isArray(node)) {
    return node.flatMap((item, index) => collectKeysAndValues(item, `${path}[${index}]`));
  }
  if (node !== null && typeof node === 'object') {
    const entries: Array<{ path: string; key?: string; value: unknown }> = [];
    for (const [key, value] of Object.entries(node as Record<string, unknown>)) {
      const nextPath = `${path}.${key}`;
      entries.push({ path: nextPath, key, value });
      entries.push(...collectKeysAndValues(value, nextPath));
    }
    return entries;
  }
  return [{ path, value: node }];
}

function assertSanitizedPayload(payload: unknown, sensitiveStrings: string[]): void {
  const nodes = collectKeysAndValues(payload);
  for (const node of nodes) {
    if (node.key) {
      expect(FORBIDDEN_RESPONSE_KEYS.has(node.key)).toBe(false);
    }
    if (typeof node.value === 'string') {
      for (const secret of sensitiveStrings) {
        if (secret) {
          expect(node.value).not.toContain(secret);
        }
      }
    }
  }
}

describe('Partner API Deliveries, Concurrency, Isolation & Failure Modes (e2e)', () => {
  let app: NestExpressApplication;
  let prisma: PrismaService;
  let dispatchService: DispatchService;
  let dispatchQueue: Queue;
  let deliveriesService: DeliveriesService;
  let partnerRedis: Redis;
  let religarTaxas: () => Promise<void> = async () => undefined;
  let restaurarPlatformSettings: () => Promise<void> = async () => undefined;

  let adminToken: string;
  let companyAToken: string;
  let companyAId: string;
  let companyBId: string;
  let driverId: string;
  let driverToken: string;
  let serviceTypeId: string;

  let inovaCompanyAKeyId: string;
  let inovaCompanyAKey: string;
  let outroCompanyAKey: string;
  let inovaCompanyBKey: string;

  let manualDeliveryId: string;
  let legacyIntegrationId: string;
  let legacyAiqfomeDeliveryId: string;
  const legacyAiqfomeExternalId = `AIQ-${uniqueSuffix}`;

  async function setDriverAvailability(availability: 'AVAILABLE' | 'UNAVAILABLE'): Promise<void> {
    await request(app.getHttpServer())
      .put('/driver/presence')
      .set('Authorization', `Bearer ${driverToken}`)
      .send(
        availability === 'AVAILABLE'
          ? {
              availability,
              location: { lat: -20.153, lng: -41.622, accuracy: 8 },
              appVersion: 'partner-e2e',
              trackingCapability: 'BACKGROUND_V1',
            }
          : { availability },
      )
      .expect(200);
  }

  async function releaseDelivery(deliveryId: string): Promise<void> {
    const row = await prisma.delivery.findUnique({ where: { id: deliveryId } });
    if (row && row.status !== 'CANCELLED' && row.status !== 'COMPLETED') {
      await request(app.getHttpServer())
        .patch(`/deliveries/${deliveryId}/cancel`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ reason: 'Limpeza de teste E2E' })
        .expect(200);
    }
  }

  async function issuePartnerKey(params: {
    companyId: string;
    name: string;
    partnerSystem: string;
    scopes?: string[];
    rateLimitPerMinute?: number;
    defaultServiceTypeId?: string | null;
  }): Promise<{ keyId: string; apiKey: string }> {
    const res = await request(app.getHttpServer())
      .post(`/admin/companies/${params.companyId}/partner-keys`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        name: params.name,
        partnerSystem: params.partnerSystem,
        scopes: params.scopes ?? ['deliveries:create', 'deliveries:read', 'deliveries:cancel'],
        defaultServiceTypeId:
          params.defaultServiceTypeId === undefined ? serviceTypeId : params.defaultServiceTypeId,
        rateLimitPerMinute: params.rateLimitPerMinute ?? 300,
      })
      .expect(201);

    const keyId = res.body.key.id as string;
    return { keyId, apiKey: res.body.apiKey as string };
  }

  beforeAll(async () => {
    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    })
      .overrideProvider(GoogleMapsService)
      .useValue(mapsStub)
      .overrideProvider(RealtimeGateway)
      .useValue(realtimeMock)
      .compile();

    app = moduleFixture.createNestApplication<NestExpressApplication>();
    prisma = moduleFixture.get(PrismaService);
    dispatchService = moduleFixture.get(DispatchService);
    dispatchQueue = moduleFixture.get<Queue>(getQueueToken(DISPATCH_QUEUE));
    deliveriesService = moduleFixture.get(DeliveriesService);
    partnerRedis = moduleFixture.get<Redis>(PARTNER_API_REDIS);
    await app.init();

    religarTaxas = await desligarTaxasAdicionais(prisma);

    const server = app.getHttpServer();

    const adminLogin = await request(server)
      .post('/auth/login')
      .send({ email: adminEmail, password: adminPassword })
      .expect(200);
    adminToken = adminLogin.body.accessToken as string;

    const regA = await request(server)
      .post('/auth/register/company')
      .send({
        name: 'Dono Farmacia Exemplo Ltda E2E',
        email: companyAEmail,
        phone: '33999000101',
        document: companyADocument,
        legalName: 'Farmacia Exemplo Ltda E2E',
        tradeName: 'Farmacia Exemplo Ltda',
        password,
      })
      .expect(201);
    companyAId = regA.body.companyId as string;

    await request(server)
      .patch(`/admin/companies/${companyAId}/approve`)
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(200);

    const loginA = await request(server)
      .post('/auth/login')
      .send({ email: companyAEmail, password })
      .expect(200);
    companyAToken = loginA.body.accessToken as string;

    await request(server)
      .put('/company/address')
      .set('Authorization', `Bearer ${companyAToken}`)
      .send({
        street: 'Av. Presidente Vargas',
        number: '100',
        complement: 'Loja 1',
        city: 'Lajinha',
        state: 'MG',
        zip: '36980000',
        lat: pickupLat,
        lng: pickupLng,
      })
      .expect(200);

    const regB = await request(server)
      .post('/auth/register/company')
      .send({
        name: 'Dono Empresa B E2E',
        email: companyBEmail,
        phone: '33999000202',
        document: companyBDocument,
        legalName: 'Empresa B E2E LTDA',
        tradeName: 'Empresa B',
        password,
      })
      .expect(201);
    companyBId = regB.body.companyId as string;

    await request(server)
      .patch(`/admin/companies/${companyBId}/approve`)
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(200);

    const loginB = await request(server)
      .post('/auth/login')
      .send({ email: companyBEmail, password })
      .expect(200);
    const companyBToken = loginB.body.accessToken as string;

    await request(server)
      .put('/company/address')
      .set('Authorization', `Bearer ${companyBToken}`)
      .send({
        street: 'Rua Empresa B',
        number: '200',
        city: 'Lajinha',
        state: 'MG',
        zip: '36980000',
        lat: -20.151,
        lng: -41.741,
      })
      .expect(200);

    const driverRegister = await request(server)
      .post('/auth/register/driver')
      .send({
        name: 'Motoboy Partner E2E',
        email: driverEmail,
        phone: driverPhone,
        cpf: driverCpf,
        birthDate: '1991-04-12',
        pixKey: `pix-${driverEmail}`,
        pixKeyType: 'EMAIL',
        hasCnpj: false,
        password,
      })
      .expect(201);
    driverId = driverRegister.body.driverId as string;

    await request(server)
      .patch(`/admin/drivers/${driverId}/approve`)
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(200);

    const driverLogin = await request(server)
      .post('/auth/login')
      .send({ email: driverEmail, password })
      .expect(200);
    driverToken = driverLogin.body.accessToken as string;

    const stRes = await request(server)
      .post('/admin/service-types')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ code: serviceTypeCode, name: 'Motoboy Partner E2E' })
      .expect(201);
    serviceTypeId = stRes.body.id as string;

    await request(server)
      .post('/admin/pricing-tables')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ serviceTypeId, baseFee: 5, perKmFee: 1.5, returnFee: 3 })
      .expect(201);

    const previousPlatformSettings = await prisma.platformSettings.findUnique({
      where: { id: 'global' },
    });
    restaurarPlatformSettings = async () => {
      if (!previousPlatformSettings) {
        await prisma.platformSettings.deleteMany({ where: { id: 'global' } });
        return;
      }
      const snapshot = Object.fromEntries(
        Object.entries(previousPlatformSettings).filter(
          ([key]) => key !== 'id' && key !== 'updatedAt',
        ),
      );
      await prisma.platformSettings.upsert({
        where: { id: 'global' },
        update: snapshot,
        create: { id: 'global', ...snapshot },
      });
    };

    await request(server)
      .patch('/admin/platform-settings')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        driverCommissionPercentage: 80,
        dispatchOfferTimeoutSeconds: 120,
        collectionProximityRadiusMeters: null,
        deliveryProximityRadiusMeters: null,
        returnProximityRadiusMeters: 100,
        businessHoursEnabled: false,
      })
      .expect(200);

    await request(server)
      .put(`/admin/drivers/${driverId}/service-types`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ serviceTypeIds: [serviceTypeId] })
      .expect(200);

    await setDriverAvailability('UNAVAILABLE');

    const k1 = await issuePartnerKey({
      companyId: companyAId,
      name: 'Inovafarma Loja 1',
      partnerSystem: 'INOVAFARMA',
    });
    inovaCompanyAKeyId = k1.keyId;
    inovaCompanyAKey = k1.apiKey;

    const k2 = await issuePartnerKey({
      companyId: companyAId,
      name: 'Outro ERP Loja 1',
      partnerSystem: 'OUTRO_ERP',
    });
    outroCompanyAKey = k2.apiKey;

    const k3 = await issuePartnerKey({
      companyId: companyBId,
      name: 'Inovafarma Empresa B',
      partnerSystem: 'INOVAFARMA',
    });
    inovaCompanyBKey = k3.apiKey;

    const futureIso = '2099-01-01T15:00:00.000Z';

    // Entrega manual da Empresa A (agendada para nunca entrar na fila de oferta do driver).
    const manualRes = await request(server)
      .post('/deliveries')
      .set('Authorization', `Bearer ${companyAToken}`)
      .send({
        serviceTypeId,
        destinationKnownAtCreation: true,
        dropoffAddress: makeDropoff(900),
        externalOrderNumber: `MANUAL-${uniqueSuffix}`,
        scheduledAt: futureIso,
      })
      .expect(201);
    manualDeliveryId = manualRes.body.id as string;

    // Cliente recorrente cadastrado para popular Delivery.companyCustomerId no banco e provar sanitização.
    await prisma.companyCustomer.create({
      data: {
        companyId: companyAId,
        name: 'Beatriz Modo B',
        normalizedName: 'beatriz modo b',
        phone: '33999118877',
        street: 'Rua Parceiro 71',
        number: '171',
        city: 'Lajinha',
        state: 'MG',
        zip: '36980000',
      },
    });

    // Integração legada Aiqfome + entrega legada na Empresa A.
    const integration = await prisma.integration.create({
      data: {
        companyId: companyAId,
        provider: 'AIQFOME',
        status: 'CONNECTED',
      },
      select: { id: true },
    });
    legacyIntegrationId = integration.id;

    const legacyDetail = await deliveriesService.createFromIntegration(
      companyAId,
      legacyIntegrationId,
      legacyAiqfomeExternalId,
      {
        serviceTypeId,
        destinationKnownAtCreation: true,
        dropoffAddress: makeDropoff(901),
        requiresReturn: false,
        urgent: false,
        requiresDeliveryProof: false,
        requiresCollectionRecipient: false,
        pickupSurchargeChargedToDriver: false,
        scheduledAt: futureIso,
      },
    );
    legacyAiqfomeDeliveryId = legacyDetail.id;
  });

  afterAll(async () => {
    try {
      try {
        await religarTaxas();
        const companyIds = [companyAId, companyBId].filter(Boolean);
        if (companyIds.length > 0) {
          await prisma.partnerDeliveryLink.deleteMany({ where: { companyId: { in: companyIds } } });
          await prisma.deliveryOffer.deleteMany({
            where: { delivery: { companyId: { in: companyIds } } },
          });
          await prisma.deliveryStatusHistory.deleteMany({
            where: { delivery: { companyId: { in: companyIds } } },
          });
          await prisma.deliveryAddress.deleteMany({
            where: { delivery: { companyId: { in: companyIds } } },
          });
          await prisma.integrationOutboundEvent.deleteMany({
            where: { delivery: { companyId: { in: companyIds } } },
          });
          await prisma.delivery.deleteMany({ where: { companyId: { in: companyIds } } });
          await prisma.companyCustomer.deleteMany({ where: { companyId: { in: companyIds } } });
          await prisma.integration.deleteMany({ where: { companyId: { in: companyIds } } });
          await prisma.partnerApiKey.deleteMany({ where: { companyId: { in: companyIds } } });
          await prisma.administrativeAudit.deleteMany({
            where: { entityType: 'COMPANY', entityId: { in: companyIds } },
          });
        }

        await prisma.withdrawalRequestStatusHistory.deleteMany({
          where: { withdrawalRequest: { wallet: { driver: { user: { email: driverEmail } } } } },
        });
        await prisma.withdrawalRequest.deleteMany({
          where: { wallet: { driver: { user: { email: driverEmail } } } },
        });
        await prisma.walletTransaction.deleteMany({
          where: { wallet: { driver: { user: { email: driverEmail } } } },
        });
        await prisma.wallet.deleteMany({ where: { driver: { user: { email: driverEmail } } } });

        if (serviceTypeId) {
          await prisma.pricingTable.deleteMany({ where: { serviceTypeId } });
          await prisma.driverServiceType.deleteMany({ where: { serviceTypeId } });
          await prisma.serviceType.deleteMany({ where: { id: serviceTypeId } });
        }

        if (companyIds.length > 0) {
          await prisma.companyAddress.deleteMany({ where: { companyId: { in: companyIds } } });
          await prisma.companyStatusHistory.deleteMany({ where: { companyId: { in: companyIds } } });
          await prisma.companyTeamMember.deleteMany({ where: { companyId: { in: companyIds } } });
          await prisma.company.deleteMany({ where: { id: { in: companyIds } } });
        }

        await prisma.driverServiceType.deleteMany({
          where: { driver: { user: { email: driverEmail } } },
        });
        await prisma.driverPresenceLog.deleteMany({
          where: { driver: { user: { email: driverEmail } } },
        });
        await prisma.driver.deleteMany({ where: { user: { email: driverEmail } } });
        await prisma.user.deleteMany({
          where: { email: { in: [companyAEmail, companyBEmail, driverEmail] } },
        });
      } finally {
        await restaurarPlatformSettings().catch(() => undefined);
        if (partnerRedis) {
          const hashIp = (ip: string) =>
            `motoboycity:partner:auth-fail:${createHash('sha256').update(ip, 'utf8').digest('hex')}`;
          await partnerRedis.del(hashIp('127.0.0.1'), hashIp('::1')).catch(() => undefined);
        }
      }
    } finally {
      await app?.close();
    }
  });

  beforeEach(() => {
    restaurarMaps();
    clearRealtimeMocks();
  });

  afterEach(async () => {
    jest.restoreAllMocks();
    // Isola os testes: nenhuma entrega ativa criada por um teste (inclusive um que falhou
    // antes da própria limpeza) pode ficar órfã e ser ofertada ao motoboy no teste seguinte.
    const companyIds = [companyAId, companyBId].filter(Boolean);
    const ativos = await prisma.delivery.findMany({
      where: {
        companyId: { in: companyIds },
        status: { in: ['AWAITING_DRIVER', 'ACCEPTED', 'COLLECTED', 'DELIVERED'] },
      },
      select: { id: true },
    });
    for (const { id } of ativos) {
      await releaseDelivery(id);
    }
    if (driverToken) {
      await setDriverAvailability('UNAVAILABLE');
    }
  });

  describe('3.1 Criação de entrega e atomicidade transacional', () => {
    it('cria entrega válida na Partner API persistindo PartnerDeliveryLink na mesma transação e mantendo Delivery.integrationId/externalOrderId nulos', async () => {
      const extId = `VENDA-31-${uniqueSuffix}`;
      const idemKey = `idem-31-${uniqueSuffix}`;

      const res = await request(app.getHttpServer())
        .post('/partner/v1/deliveries')
        .set('Authorization', `Bearer ${inovaCompanyAKey}`)
        .set('Idempotency-Key', idemKey)
        .send({
          externalOrderId: extId,
          destinationKnownAtCreation: true,
          dropoffAddress: makeDropoff(1),
          recipientName: 'Maria Oliveira',
          recipientPhone: '33999110001',
          driverNote: 'Entregar na portaria',
          customerPaymentMethod: 'CARD',
          requiresReturn: true,
          urgent: false,
        })
        .expect(201);

      expect(res.headers['x-idempotency-replayed']).toBe('false');
      const deliveryId = res.body.id as string;

      expect(res.body).toMatchObject({
        id: deliveryId,
        externalOrderId: extId,
        externalOrderNumber: extId,
        partnerSystem: 'INOVAFARMA',
        status: 'AWAITING_DRIVER',
        serviceTypeId,
        destinationKnownAtCreation: true,
        pricingStatus: 'CALCULATED',
        distanceKm: 5,
        // 5 + 1,5 × 5 km = 12,50 + taxa de retorno 3,00 (requiresReturn: true)
        totalValue: 15.5,
        returnValue: 3,
        paymentMethod: 'BILLED',
        requiresReturn: true,
        urgent: false,
        recipientName: 'Maria Oliveira',
        recipientPhone: '33999110001',
        driverNote: 'Entregar na portaria',
        customerPaymentMethod: 'CARD',
        driver: null,
        pickupAddress: {
          street: 'Av. Presidente Vargas',
          number: '100',
          city: 'Lajinha',
          state: 'MG',
          zip: '36980000',
        },
        dropoffAddress: makeDropoff(1),
      });

      const dbDelivery = await prisma.delivery.findUniqueOrThrow({
        where: { id: deliveryId },
        include: { addresses: true, statusHistory: true, partnerDeliveryLink: true },
      });
      expect(dbDelivery.companyId).toBe(companyAId);
      expect(dbDelivery.integrationId).toBeNull();
      expect(dbDelivery.externalOrderId).toBeNull();
      expect(dbDelivery.totalValue?.toString()).toBe('15.5');
      expect(dbDelivery.returnValue?.toString()).toBe('3');
      expect(dbDelivery.partnerDeliveryLink).toMatchObject({
        companyId: companyAId,
        partnerApiKeyId: inovaCompanyAKeyId,
        deliveryId,
        partnerSystem: 'INOVAFARMA',
        externalOrderId: extId,
        idempotencyKey: idemKey,
      });
      expect(dbDelivery.partnerDeliveryLink?.requestHash).toMatch(/^[0-9a-f]{64}$/);
      expect(dbDelivery.statusHistory).toHaveLength(1);
      expect(dbDelivery.statusHistory[0]?.changedByUserId).toBeNull();

      await releaseDelivery(deliveryId);
    });

    it('faz rollback atômico de Delivery e PartnerDeliveryLink sem disparar despacho ou eventos quando a transação falha', async () => {
      const extId = `VENDA-ROLLBACK-${uniqueSuffix}`;
      const dispatchSpy = jest.spyOn(dispatchService, 'dispatchDelivery');
      const realTx = prisma.$transaction.bind(prisma);
      jest
        .spyOn(prisma, '$transaction')
        .mockImplementationOnce(async (fn: unknown, options?: unknown) => {
          return realTx(
            async (tx) => {
              if (typeof fn === 'function') {
                await fn(tx);
              }
              throw new Error('SIMULATED_DB_TX_FAILURE');
            },
            options as never,
          );
        });

      const errRes = await request(app.getHttpServer())
        .post('/partner/v1/deliveries')
        .set('Authorization', `Bearer ${inovaCompanyAKey}`)
        .set('Idempotency-Key', `idem-rollback-${uniqueSuffix}`)
        .send({
          externalOrderId: extId,
          destinationKnownAtCreation: true,
          dropoffAddress: makeDropoff(2),
        })
        .expect(500);

      expect(errRes.body.error.code).toBe('INTERNAL_ERROR');
      expect(JSON.stringify(errRes.body)).not.toContain('SIMULATED_DB_TX_FAILURE');

      const orphanLink = await prisma.partnerDeliveryLink.findFirst({
        where: { companyId: companyAId, partnerSystem: 'INOVAFARMA', externalOrderId: extId },
      });
      expect(orphanLink).toBeNull();
      const orphanDeliveries = await prisma.delivery.findMany({
        where: { companyId: companyAId, externalOrderNumber: extId },
      });
      expect(orphanDeliveries).toHaveLength(0);
      expect(dispatchSpy).not.toHaveBeenCalled();
      expect(realtimeMock.emitDeliveryUpdated).not.toHaveBeenCalled();
      expect(realtimeMock.emitAdminActivity).not.toHaveBeenCalled();
    });
  });

  it('exige tarifa de devolução na tabela efetiva nos Modos A e B e preserva a criação Company', async () => {
    const general = await prisma.pricingTable.findFirstOrThrow({
      where: { serviceTypeId, companyId: null, active: true },
    });
    expect(general.returnFee).not.toBeNull();
    const effective = await prisma.pricingTable.create({
      data: {
        companyId: companyAId,
        regionId: general.regionId,
        serviceTypeId,
        baseFee: general.baseFee,
        perKmFee: general.perKmFee,
        returnFee: null,
      },
    });

    try {
      for (const destinationKnownAtCreation of [true, false]) {
        const externalOrderId = `SEM-RETORNO-${destinationKnownAtCreation}-${uniqueSuffix}`;
        const rejected = await request(app.getHttpServer())
          .post('/partner/v1/deliveries')
          .set('Authorization', `Bearer ${inovaCompanyAKey}`)
          .send({
            externalOrderId,
            destinationKnownAtCreation,
            dropoffAddress: destinationKnownAtCreation ? makeDropoff(5) : undefined,
            requiresReturn: false,
          })
          .expect(422);
        expect(rejected.body.error).toMatchObject({ code: 'RETURN_NOT_SUPPORTED', retryable: false });
        expect(await prisma.delivery.count({ where: { companyId: companyAId, externalOrderNumber: externalOrderId } })).toBe(0);
        expect(await prisma.partnerDeliveryLink.count({ where: { companyId: companyAId, externalOrderId } })).toBe(0);
      }
      expect(mapsStub.getDistance).not.toHaveBeenCalled();
      expect(realtimeMock.emitDeliveryUpdated).not.toHaveBeenCalled();

      const manual = await request(app.getHttpServer())
        .post('/deliveries')
        .set('Authorization', `Bearer ${companyAToken}`)
        .send({ serviceTypeId, dropoffAddress: makeDropoff(6), requiresReturn: false })
        .expect(201);
      expect(manual.body).toMatchObject({ requiresReturn: false, returnValue: null });
    } finally {
      await prisma.pricingTable.delete({ where: { id: effective.id } });
    }
  });

  describe('Efeitos da fila após a persistência', () => {
    function createPartnerOrder(externalOrderId: string, scheduledAt?: string) {
      return request(app.getHttpServer())
        .post('/partner/v1/deliveries')
        .set('Authorization', `Bearer ${inovaCompanyAKey}`)
        .set('Idempotency-Key', `idem-${externalOrderId}`)
        .send({ externalOrderId, destinationKnownAtCreation: false, scheduledAt });
    }

    function cancelPartnerOrder(deliveryId: string) {
      return request(app.getHttpServer())
        .post(`/partner/v1/deliveries/${deliveryId}/cancel`)
        .set('Authorization', `Bearer ${inovaCompanyAKey}`)
        .send({});
    }

    async function withoutDispatchRedis<T>(test: () => Promise<T>): Promise<T> {
      // Desconecta só o produtor da fila usado pela API. O Redis descartável,
      // o worker e a conexão usada pela presença continuam reais.
      const client = await dispatchQueue.client;
      const disconnected = new Promise<void>((resolve) => {
        client.once('end', () => resolve());
      });
      client.disconnect();
      await disconnected;
      try {
        return await test();
      } finally {
        await client.connect();
      }
    }

    async function withDispatchEvents(test: (events: QueueEvents) => Promise<void>) {
      const events = new QueueEvents(DISPATCH_QUEUE, {
        connection: { ...buildRedisConnectionOptions(), maxRetriesPerRequest: null },
      });
      try {
        await events.waitUntilReady();
        await test(events);
      } finally {
        await events.close();
      }
    }

    it('persiste apesar da falha de despacho e recupera uma única oferta pelo worker após reconexão', async () => {
      await setDriverAvailability('AVAILABLE');
      const externalOrderId = `FILA-IMEDIATA-${uniqueSuffix}`;
      const deliveryId = await withoutDispatchRedis(async () => {
        const created = await createPartnerOrder(externalOrderId).expect(201);
        const id = created.body.id as string;
        expect(created.body.status).toBe('AWAITING_DRIVER');
        expect(await prisma.deliveryOffer.count({ where: { deliveryId: id } })).toBe(0);
        expect(realtimeMock.emitToDriver).not.toHaveBeenCalledWith(
          driverId,
          'delivery:offer',
          expect.objectContaining({ deliveryId: id }),
        );
        const replay = await createPartnerOrder(externalOrderId).expect(200);
        expect(replay.headers['x-idempotency-replayed']).toBe('true');
        expect(replay.body.id).toBe(id);
        return id;
      });

      await withDispatchEvents(async (events) => {
        expect(await dispatchQueue.getJobScheduler('dispatch-sweep-every-minute')).toBeDefined();
        const sweep = await dispatchQueue.add(SWEEP_DISPATCH_JOB, {});
        await sweep.waitUntilFinished(events, 10_000);
        const secondSweep = await dispatchQueue.add(SWEEP_DISPATCH_JOB, {});
        await secondSweep.waitUntilFinished(events, 10_000);
      });
      const offers = await prisma.deliveryOffer.findMany({ where: { deliveryId } });
      expect(offers).toHaveLength(1);
      expect(offers[0]).toMatchObject({ driverId, response: 'PENDING' });
      expect(
        realtimeMock.emitToDriver.mock.calls.filter(
          ([, event, payload]) => event === 'delivery:offer' && payload?.deliveryId === deliveryId,
        ),
      ).toHaveLength(1);
    });

    it('persiste apesar da falha de agendamento e a varredura recupera o job na fila real', async () => {
      const scheduledAt = new Date(Date.now() + 8_000).toISOString();
      const externalOrderId = `FILA-AGENDADA-${uniqueSuffix}`;
      const deliveryId = await withoutDispatchRedis(async () => {
        const created = await createPartnerOrder(externalOrderId, scheduledAt).expect(201);
        expect(created.body.status).toBe('SCHEDULED');
        return created.body.id as string;
      });
      expect(await dispatchQueue.getJob(`activate-${deliveryId}`)).toBeUndefined();

      await withDispatchEvents(async (events) => {
        const sweep = await dispatchQueue.add(SWEEP_DISPATCH_JOB, {});
        await sweep.waitUntilFinished(events, 10_000);
        const activation = await dispatchQueue.getJob(`activate-${deliveryId}`);
        expect(activation).toBeDefined();
        expect(await prisma.delivery.findUniqueOrThrow({ where: { id: deliveryId } })).toMatchObject({
          status: 'SCHEDULED',
        });
        expect(await prisma.deliveryOffer.count({ where: { deliveryId } })).toBe(0);
        await activation!.waitUntilFinished(events, 12_000);
        const processed = await dispatchQueue.getJob(`activate-${deliveryId}`);
        expect(processed?.processedOn).toBeGreaterThanOrEqual(Date.parse(scheduledAt));
      });
      expect(await prisma.delivery.findUniqueOrThrow({ where: { id: deliveryId } })).toMatchObject({
        status: 'AWAITING_DRIVER',
      });
      expect(
        await prisma.deliveryStatusHistory.count({
          where: { deliveryId, toStatus: 'AWAITING_DRIVER' },
        }),
      ).toBe(1);
    }, 25_000);

    it('expira e notifica uma oferta cancelada mesmo quando falha a remoção do timeout', async () => {
      await setDriverAvailability('AVAILABLE');
      const created = await createPartnerOrder(`FILA-CANCEL-OFERTA-${uniqueSuffix}`).expect(201);
      const deliveryId = created.body.id as string;
      const offer = await prisma.deliveryOffer.findFirstOrThrow({
        where: { deliveryId, response: 'PENDING' },
      });
      await withoutDispatchRedis(async () => {
        const cancelled = await cancelPartnerOrder(deliveryId).expect(200);
        expect(cancelled.body.status).toBe('CANCELLED');
        expect(
          await prisma.deliveryOffer.findUniqueOrThrow({ where: { id: offer.id } }),
        ).toMatchObject({ response: 'EXPIRED' });
        expect(realtimeMock.emitToDriver).toHaveBeenCalledWith(driverId, 'delivery:offer-cancelled', {
          offerId: offer.id,
        });
      });
      expect(await dispatchQueue.getJob(`expire-${offer.id}`)).toBeDefined();
      const replay = await cancelPartnerOrder(deliveryId).expect(200);
      expect(replay.body.status).toBe('CANCELLED');
      expect(
        await prisma.deliveryStatusHistory.count({ where: { deliveryId, toStatus: 'CANCELLED' } }),
      ).toBe(1);
    });

    it('retorna o cancelamento persistido e o job de ativação remanescente não reabre a entrega', async () => {
      const scheduledAt = new Date(Date.now() + 6_000).toISOString();
      const created = await createPartnerOrder(`FILA-CANCEL-JOB-${uniqueSuffix}`, scheduledAt).expect(
        201,
      );
      const deliveryId = created.body.id as string;
      const jobId = `activate-${deliveryId}`;
      expect(await dispatchQueue.getJob(jobId)).toBeDefined();
      await withoutDispatchRedis(async () => {
        const cancelled = await cancelPartnerOrder(deliveryId).expect(200);
        expect(cancelled.body.status).toBe('CANCELLED');
      });
      await withDispatchEvents(async (events) => {
        const remainingJob = await dispatchQueue.getJob(jobId);
        expect(remainingJob).toBeDefined();
        await remainingJob!.waitUntilFinished(events, 12_000);
      });
      const delivery = await prisma.delivery.findUniqueOrThrow({
        where: { id: deliveryId },
        include: { statusHistory: { orderBy: { changedAt: 'asc' } } },
      });
      expect(delivery.status).toBe('CANCELLED');
      expect(delivery.statusHistory.map((event) => event.toStatus)).toEqual([
        'SCHEDULED',
        'CANCELLED',
      ]);
      expect(await prisma.deliveryOffer.count({ where: { deliveryId } })).toBe(0);
    }, 25_000);

    it('faz rollback do cancelamento quando a expiração da oferta falha dentro da transação', async () => {
      await setDriverAvailability('AVAILABLE');
      const created = await createPartnerOrder(`FILA-CANCEL-ROLLBACK-${uniqueSuffix}`).expect(201);
      const deliveryId = created.body.id as string;
      const expire = dispatchService.expirePendingOfferForDelivery.bind(dispatchService);
      jest.spyOn(dispatchService, 'expirePendingOfferForDelivery')
        .mockImplementationOnce(async (id, tx) => {
          expect(await expire(id, tx)).not.toBeNull();
          throw new Error('SIMULATED_DB_TX_FAILURE');
        });
      await cancelPartnerOrder(deliveryId).expect(500);
      expect(await prisma.delivery.findUniqueOrThrow({ where: { id: deliveryId } })).toMatchObject({
        status: 'AWAITING_DRIVER',
      });
      expect(
        await prisma.deliveryStatusHistory.count({ where: { deliveryId, toStatus: 'CANCELLED' } }),
      ).toBe(0);
      expect(await prisma.deliveryOffer.count({ where: { deliveryId, response: 'PENDING' } })).toBe(
        1,
      );
      expect(realtimeMock.emitToDriver).not.toHaveBeenCalledWith(
        driverId,
        'delivery:offer-cancelled',
        expect.anything(),
      );
    });

    it('repete o cancelamento se o despacho gravar uma oferta durante a primeira tentativa', async () => {
      const created = await createPartnerOrder(`FILA-CANCEL-NOVA-OFERTA-${uniqueSuffix}`).expect(201);
      const deliveryId = created.body.id as string;
      const expire = dispatchService.expirePendingOfferForDelivery.bind(dispatchService);
      const expiry = jest.spyOn(dispatchService, 'expirePendingOfferForDelivery')
        .mockImplementationOnce(async (id, tx) => {
          const offer = await expire(id, tx);
          expect(offer).toBeNull();
          await setDriverAvailability('AVAILABLE');
          expect(await prisma.deliveryOffer.count({ where: { deliveryId, response: 'PENDING' } }))
            .toBe(1);
          return offer;
        });

      const cancelled = await cancelPartnerOrder(deliveryId).expect(200);
      expect(cancelled.body.status).toBe('CANCELLED');
      expect(expiry).toHaveBeenCalledTimes(2);
      expect(await prisma.deliveryOffer.findMany({ where: { deliveryId } }))
        .toEqual([expect.objectContaining({ response: 'EXPIRED' })]);
      expect(await prisma.deliveryStatusHistory.count({ where: { deliveryId, toStatus: 'CANCELLED' } }))
        .toBe(1);
    });

    it('preserva a resposta existente do Company quando o despacho falha após a gravação', async () => {
      const externalOrderNumber = `COMPANY-FILA-${uniqueSuffix}`;
      jest
        .spyOn(dispatchService, 'dispatchDelivery')
        .mockRejectedValueOnce(new Error('Redis de teste'));
      await request(app.getHttpServer())
        .post('/deliveries')
        .set('Authorization', `Bearer ${companyAToken}`)
        .send({ serviceTypeId, externalOrderNumber, destinationKnownAtCreation: false })
        .expect(500);
      const delivery = await prisma.delivery.findFirstOrThrow({
        where: { companyId: companyAId, externalOrderNumber },
        include: { partnerDeliveryLink: true },
      });
      expect(delivery.status).toBe('AWAITING_DRIVER');
      expect(delivery.partnerDeliveryLink).toBeNull();
    });
  });

  describe('Agendamento e replay depois do horário', () => {
    it.each([
      ['data passada', '2000-01-01T12:00:00.000Z'],
      ['data malformada', 'hora inválida'],
    ])('rejeita novo agendamento com %s sem gravar a entrega', async (scenario, scheduledAt) => {
      const externalOrderId = `SCHEDULE-INVALIDO-${scenario}-${uniqueSuffix}`;
      const result = await request(app.getHttpServer())
        .post('/partner/v1/deliveries')
        .set('Authorization', `Bearer ${inovaCompanyAKey}`)
        .send({ externalOrderId, destinationKnownAtCreation: false, scheduledAt })
        .expect(400);
      expect(result.body.error).toMatchObject({
        code: 'VALIDATION_ERROR',
        details: [expect.objectContaining({ field: 'scheduledAt' })],
      });
      expect(
        await prisma.partnerDeliveryLink.count({ where: { companyId: companyAId, externalOrderId } }),
      ).toBe(0);
    });

    it('reproduz a entrega original após o horário e mantém conflitos sem gerar novos jobs', async () => {
      const scheduledAt = new Date(Date.now() + 3_600_000).toISOString();
      const externalOrderId = `SCHEDULE-REPLAY-${uniqueSuffix}`;
      const payload = { externalOrderId, destinationKnownAtCreation: false, scheduledAt };
      const key = `idem-${externalOrderId}`;
      const send = (body: typeof payload & { urgent?: boolean }, idempotencyKey?: string) => {
        const req = request(app.getHttpServer())
          .post('/partner/v1/deliveries')
          .set('Authorization', `Bearer ${inovaCompanyAKey}`);
        if (idempotencyKey) req.set('Idempotency-Key', idempotencyKey);
        return req.send(body);
      };
      const schedule = jest.spyOn(dispatchService, 'scheduleActivation');
      const original = await send(payload, key).expect(201);
      const deliveryId = original.body.id as string;
      const clock = jest.spyOn(Date, 'now').mockReturnValue(Date.parse(scheduledAt) + 1);
      try {
        const replay = await send(payload, key).expect(200);
        expect(replay.headers['x-idempotency-replayed']).toBe('true');
        expect(replay.body.id).toBe(deliveryId);
        const conflictByKey = await send({ ...payload, urgent: true }, key).expect(409);
        expect(conflictByKey.body.error.code).toBe('IDEMPOTENCY_KEY_REUSED');
        const conflictByExternalId = await send({ ...payload, urgent: true }).expect(409);
        expect(conflictByExternalId.body.error.code).toBe('EXTERNAL_ORDER_CONFLICT');
      } finally {
        clock.mockRestore();
      }
      expect(schedule).toHaveBeenCalledTimes(1);
      expect(await prisma.deliveryOffer.count({ where: { deliveryId } })).toBe(0);
      expect(
        await prisma.partnerDeliveryLink.count({ where: { companyId: companyAId, externalOrderId } }),
      ).toBe(1);
      expect(await dispatchQueue.getJob(`activate-${deliveryId}`)).toBeDefined();
      await releaseDelivery(deliveryId);
    });
  });

  describe('3.2 Idempotência', () => {
    it('reproduz entrega original sem duplicar registro, despacho ou eventos em repetições equivalentes e rejeita conflitos com 409', async () => {
      const extId = `VENDA-IDEM-${uniqueSuffix}`;
      const idemKey = `idem-32-${uniqueSuffix}`;
      const scheduledUtc = '2099-02-01T15:00:00.000Z';
      const scheduledBr = '2099-02-01T12:00:00-03:00';

      const dispatchSpy = jest.spyOn(dispatchService, 'dispatchDelivery');
      const scheduleSpy = jest.spyOn(dispatchService, 'scheduleActivation');

      const basePayload = {
        externalOrderId: extId,
        destinationKnownAtCreation: true,
        dropoffAddress: makeDropoff(10),
        recipientName: 'Carlos Silva',
        customerPaymentMethod: 'PIX',
        requiresReturn: false,
        urgent: false,
      };

      const first = await request(app.getHttpServer())
        .post('/partner/v1/deliveries')
        .set('Authorization', `Bearer ${inovaCompanyAKey}`)
        .set('Idempotency-Key', idemKey)
        .send(basePayload)
        .expect(201);
      const deliveryId = first.body.id as string;
      expect(first.headers['x-idempotency-replayed']).toBe('false');
      expect(dispatchSpy).toHaveBeenCalledTimes(1);
      expect(realtimeMock.emitDeliveryUpdated).toHaveBeenCalledTimes(1);

      // Repetição com mesmo externalOrderId sem Idempotency-Key e payload reordenado/trim.
      const replayByExternal = await request(app.getHttpServer())
        .post('/partner/v1/deliveries')
        .set('Authorization', `Bearer ${inovaCompanyAKey}`)
        .send({
          urgent: false,
          requiresReturn: false,
          customerPaymentMethod: 'PIX',
          recipientName: '  Carlos Silva  ',
          dropoffAddress: {
            zip: '36980000',
            state: 'MG',
            city: 'Lajinha',
            number: '110',
            street: ' Rua Parceiro 10 ',
            complement: 'Loja 10',
            referenceNote: 'Ref 10',
          },
          destinationKnownAtCreation: true,
          externalOrderId: ` ${extId} `,
        })
        .expect(200);
      expect(replayByExternal.headers['x-idempotency-replayed']).toBe('true');
      expect(replayByExternal.body.id).toBe(deliveryId);

      // Repetição com mesma Idempotency-Key.
      const replayByKey = await request(app.getHttpServer())
        .post('/partner/v1/deliveries')
        .set('Authorization', `Bearer ${inovaCompanyAKey}`)
        .set('Idempotency-Key', idemKey)
        .send(basePayload)
        .expect(200);
      expect(replayByKey.headers['x-idempotency-replayed']).toBe('true');
      expect(replayByKey.body.id).toBe(deliveryId);
      expect(dispatchSpy).toHaveBeenCalledTimes(1);
      expect(realtimeMock.emitDeliveryUpdated).toHaveBeenCalledTimes(1);

      // Payload diferente para o mesmo externalOrderId -> 409 EXTERNAL_ORDER_CONFLICT.
      const conflictExternal = await request(app.getHttpServer())
        .post('/partner/v1/deliveries')
        .set('Authorization', `Bearer ${inovaCompanyAKey}`)
        .send({ ...basePayload, urgent: true })
        .expect(409);
      expect(conflictExternal.body.error.code).toBe('EXTERNAL_ORDER_CONFLICT');

      // Reutilização de Idempotency-Key com outro pedido -> 409 IDEMPOTENCY_KEY_REUSED.
      const conflictKey = await request(app.getHttpServer())
        .post('/partner/v1/deliveries')
        .set('Authorization', `Bearer ${inovaCompanyAKey}`)
        .set('Idempotency-Key', idemKey)
        .send({ ...basePayload, externalOrderId: `${extId}-OUTRO` })
        .expect(409);
      expect(conflictKey.body.error.code).toBe('IDEMPOTENCY_KEY_REUSED');

      // Agendado equivalente com fuso horário diferente não redispara scheduleActivation.
      const extSched = `VENDA-SCHED-${uniqueSuffix}`;
      const schedFirst = await request(app.getHttpServer())
        .post('/partner/v1/deliveries')
        .set('Authorization', `Bearer ${inovaCompanyAKey}`)
        .send({
          ...basePayload,
          externalOrderId: extSched,
          scheduledAt: scheduledUtc,
        })
        .expect(201);
      expect(scheduleSpy).toHaveBeenCalledTimes(1);

      const schedReplay = await request(app.getHttpServer())
        .post('/partner/v1/deliveries')
        .set('Authorization', `Bearer ${inovaCompanyAKey}`)
        .send({
          ...basePayload,
          externalOrderId: extSched,
          scheduledAt: scheduledBr,
        })
        .expect(200);
      expect(schedReplay.body.id).toBe(schedFirst.body.id);
      expect(scheduleSpy).toHaveBeenCalledTimes(1);

      // Reutilização de externalOrderId após cancelamento.
      await request(app.getHttpServer())
        .post(`/partner/v1/deliveries/${deliveryId}/cancel`)
        .set('Authorization', `Bearer ${inovaCompanyAKey}`)
        .send({ reason: 'Pedido cancelado no ERP' })
        .expect(200);

      const reuseDiffAfterCancel = await request(app.getHttpServer())
        .post('/partner/v1/deliveries')
        .set('Authorization', `Bearer ${inovaCompanyAKey}`)
        .send({ ...basePayload, driverNote: 'Tentativa pós cancelamento' })
        .expect(409);
      expect(reuseDiffAfterCancel.body.error.code).toBe('EXTERNAL_ORDER_CONFLICT');

      const reuseSameAfterCancel = await request(app.getHttpServer())
        .post('/partner/v1/deliveries')
        .set('Authorization', `Bearer ${inovaCompanyAKey}`)
        .send(basePayload)
        .expect(200);
      expect(reuseSameAfterCancel.headers['x-idempotency-replayed']).toBe('true');
      expect(reuseSameAfterCancel.body.id).toBe(deliveryId);
      expect(reuseSameAfterCancel.body.status).toBe('CANCELLED');

      const linkCount = await prisma.partnerDeliveryLink.count({
        where: { companyId: companyAId, partnerSystem: 'INOVAFARMA', externalOrderId: extId },
      });
      expect(linkCount).toBe(1);

      await releaseDelivery(schedFirst.body.id as string);
    });
  });

  describe('3.4 Concorrência real e recuperação P2002 (Promise.allSettled)', () => {
    it('duas criações simultâneas com mesmo externalOrderId convergem para uma entrega, sem erro 25P02 nem despacho duplicado', async () => {
      const extId = `RACE-EXT-${uniqueSuffix}`;
      const dispatchSpy = jest.spyOn(dispatchService, 'dispatchDelivery');
      const barrier = createDistanceBarrier(2);
      mapsStub.getDistance.mockImplementation(() => barrier.waitAtMaps());

      const payload = {
        externalOrderId: extId,
        destinationKnownAtCreation: true,
        dropoffAddress: makeDropoff(20),
      };

      const settled = await Promise.allSettled([
        request(app.getHttpServer())
          .post('/partner/v1/deliveries')
          .set('Authorization', `Bearer ${inovaCompanyAKey}`)
          .send(payload),
        request(app.getHttpServer())
          .post('/partner/v1/deliveries')
          .set('Authorization', `Bearer ${inovaCompanyAKey}`)
          .send(payload),
      ]);

      expect(settled.every((item) => item.status === 'fulfilled')).toBe(true);
      const responses = settled.map((item) => (item as PromiseFulfilledResult<request.Response>).value);
      const statuses = responses.map((res) => res.status).sort((a, b) => a - b);
      expect(statuses).toEqual([200, 201]);

      const replayHeaders = responses.map((res) => res.headers['x-idempotency-replayed']).sort();
      expect(replayHeaders).toEqual(['false', 'true']);

      const ids = new Set(responses.map((res) => res.body.id as string));
      expect(ids.size).toBe(1);
      const winningId = [...ids][0]!;

      expect(dispatchSpy).toHaveBeenCalledTimes(1);
      expect(realtimeMock.emitDeliveryUpdated).toHaveBeenCalledTimes(1);
      expect(realtimeMock.emitAdminActivity).toHaveBeenCalledTimes(1);

      const links = await prisma.partnerDeliveryLink.findMany({
        where: { companyId: companyAId, partnerSystem: 'INOVAFARMA', externalOrderId: extId },
      });
      expect(links).toHaveLength(1);
      expect(links[0]?.deliveryId).toBe(winningId);

      await releaseDelivery(winningId);
    });

    it('duas criações simultâneas com mesma Idempotency-Key (igual e conflitante) e três criações simultâneas sob recuperação P2002', async () => {
      // Caso A: mesma Idempotency-Key + mesmo payload
      const extSameKey = `RACE-KEY-OK-${uniqueSuffix}`;
      const idemSameKey = `idem-race-ok-${uniqueSuffix}`;
      const dispatchSpy = jest.spyOn(dispatchService, 'dispatchDelivery');
      const barrierA = createDistanceBarrier(2);
      mapsStub.getDistance.mockImplementation(() => barrierA.waitAtMaps());

      const samePayload = {
        externalOrderId: extSameKey,
        destinationKnownAtCreation: true,
        dropoffAddress: makeDropoff(21),
      };

      const settledA = await Promise.allSettled([
        request(app.getHttpServer())
          .post('/partner/v1/deliveries')
          .set('Authorization', `Bearer ${inovaCompanyAKey}`)
          .set('Idempotency-Key', idemSameKey)
          .send(samePayload),
        request(app.getHttpServer())
          .post('/partner/v1/deliveries')
          .set('Authorization', `Bearer ${inovaCompanyAKey}`)
          .set('Idempotency-Key', idemSameKey)
          .send(samePayload),
      ]);
      const resA = settledA.map((s) => (s as PromiseFulfilledResult<request.Response>).value);
      expect(resA.map((r) => r.status).sort((a, b) => a - b)).toEqual([200, 201]);
      expect(new Set(resA.map((r) => r.body.id as string)).size).toBe(1);
      const idA = resA[0]!.body.id as string;
      expect(dispatchSpy).toHaveBeenCalledTimes(1);
      await releaseDelivery(idA);

      // Caso B: mesma Idempotency-Key + externalOrderIds diferentes -> [201, 409 IDEMPOTENCY_KEY_REUSED]
      dispatchSpy.mockClear();
      const idemDiff = `idem-race-diff-${uniqueSuffix}`;
      const barrierB = createDistanceBarrier(2);
      mapsStub.getDistance.mockImplementation(() => barrierB.waitAtMaps());

      const settledB = await Promise.allSettled([
        request(app.getHttpServer())
          .post('/partner/v1/deliveries')
          .set('Authorization', `Bearer ${inovaCompanyAKey}`)
          .set('Idempotency-Key', idemDiff)
          .send({
            externalOrderId: `RACE-KD-1-${uniqueSuffix}`,
            destinationKnownAtCreation: true,
            dropoffAddress: makeDropoff(22),
          }),
        request(app.getHttpServer())
          .post('/partner/v1/deliveries')
          .set('Authorization', `Bearer ${inovaCompanyAKey}`)
          .set('Idempotency-Key', idemDiff)
          .send({
            externalOrderId: `RACE-KD-2-${uniqueSuffix}`,
            destinationKnownAtCreation: true,
            dropoffAddress: makeDropoff(22),
          }),
      ]);
      const resB = settledB.map((s) => (s as PromiseFulfilledResult<request.Response>).value);
      expect(resB.map((r) => r.status).sort((a, b) => a - b)).toEqual([201, 409]);
      const winnerB = resB.find((r) => r.status === 201)!;
      const loserB = resB.find((r) => r.status === 409)!;
      expect(loserB.body.error.code).toBe('IDEMPOTENCY_KEY_REUSED');
      expect(dispatchSpy).toHaveBeenCalledTimes(1);
      await releaseDelivery(winnerB.body.id as string);

      // Caso C: 3 requisições simultâneas idênticas (repetição durante recuperação de conflito P2002)
      dispatchSpy.mockClear();
      const extTriple = `RACE-TRIPLE-${uniqueSuffix}`;
      const barrierC = createDistanceBarrier(3);
      mapsStub.getDistance.mockImplementation(() => barrierC.waitAtMaps());

      const triplePayload = {
        externalOrderId: extTriple,
        destinationKnownAtCreation: true,
        dropoffAddress: makeDropoff(23),
      };
      const settledC = await Promise.allSettled([
        request(app.getHttpServer())
          .post('/partner/v1/deliveries')
          .set('Authorization', `Bearer ${inovaCompanyAKey}`)
          .send(triplePayload),
        request(app.getHttpServer())
          .post('/partner/v1/deliveries')
          .set('Authorization', `Bearer ${inovaCompanyAKey}`)
          .send(triplePayload),
        request(app.getHttpServer())
          .post('/partner/v1/deliveries')
          .set('Authorization', `Bearer ${inovaCompanyAKey}`)
          .send(triplePayload),
      ]);
      const resC = settledC.map((s) => (s as PromiseFulfilledResult<request.Response>).value);
      expect(resC.map((r) => r.status).sort((a, b) => a - b)).toEqual([200, 200, 201]);
      expect(new Set(resC.map((r) => r.body.id as string)).size).toBe(1);
      expect(dispatchSpy).toHaveBeenCalledTimes(1);
      const tripleId = resC[0]!.body.id as string;
      await releaseDelivery(tripleId);
    });

    it('duas criações simultâneas com IDs distintos e dois parceiros simultâneos com o mesmo externalOrderId criam entregas independentes', async () => {
      const barrier = createDistanceBarrier(4);
      mapsStub.getDistance.mockImplementation(() => barrier.waitAtMaps());

      const sharedExtId = `RACE-SHARED-${uniqueSuffix}`;
      const sharedIdemKey = `idem-shared-${uniqueSuffix}`;

      const settled = await Promise.allSettled([
        request(app.getHttpServer())
          .post('/partner/v1/deliveries')
          .set('Authorization', `Bearer ${inovaCompanyAKey}`)
          .send({
            externalOrderId: `RACE-DIST-1-${uniqueSuffix}`,
            destinationKnownAtCreation: true,
            dropoffAddress: makeDropoff(24),
          }),
        request(app.getHttpServer())
          .post('/partner/v1/deliveries')
          .set('Authorization', `Bearer ${inovaCompanyAKey}`)
          .send({
            externalOrderId: `RACE-DIST-2-${uniqueSuffix}`,
            destinationKnownAtCreation: true,
            dropoffAddress: makeDropoff(25),
          }),
        request(app.getHttpServer())
          .post('/partner/v1/deliveries')
          .set('Authorization', `Bearer ${inovaCompanyAKey}`)
          .set('Idempotency-Key', sharedIdemKey)
          .send({
            externalOrderId: sharedExtId,
            destinationKnownAtCreation: true,
            dropoffAddress: makeDropoff(26),
          }),
        request(app.getHttpServer())
          .post('/partner/v1/deliveries')
          .set('Authorization', `Bearer ${outroCompanyAKey}`)
          .set('Idempotency-Key', sharedIdemKey)
          .send({
            externalOrderId: sharedExtId,
            destinationKnownAtCreation: true,
            dropoffAddress: makeDropoff(27),
          }),
      ]);

      const responses = settled.map((s) => (s as PromiseFulfilledResult<request.Response>).value);
      expect(responses.map((r) => r.status)).toEqual([201, 201, 201, 201]);

      const createdIds = responses.map((r) => r.body.id as string);
      expect(new Set(createdIds).size).toBe(4);
      expect(responses[2]?.body.partnerSystem).toBe('INOVAFARMA');
      expect(responses[3]?.body.partnerSystem).toBe('OUTRO_ERP');

      for (const id of createdIds) {
        await releaseDelivery(id);
      }
    });
  });

  describe('4. Isolamento entre parceiros, multi-tenant e rotação de chaves', () => {
    it('isola entregas por (companyId, partnerSystem), bloqueia manual/Aiqfome com 404 uniforme e mantém acesso após rotação de chave', async () => {
      const commonExtId = `ISO-COMMON-${uniqueSuffix}`;
      const onlyOutroExtId = `ISO-OUTRO-ONLY-${uniqueSuffix}`;
      const sharedIdem = `idem-iso-${uniqueSuffix}`;

      const inovaA = await request(app.getHttpServer())
        .post('/partner/v1/deliveries')
        .set('Authorization', `Bearer ${inovaCompanyAKey}`)
        .set('Idempotency-Key', sharedIdem)
        .send({
          externalOrderId: commonExtId,
          destinationKnownAtCreation: true,
          dropoffAddress: makeDropoff(30),
        })
        .expect(201);
      const inovaADeliveryId = inovaA.body.id as string;

      const outroA = await request(app.getHttpServer())
        .post('/partner/v1/deliveries')
        .set('Authorization', `Bearer ${outroCompanyAKey}`)
        .set('Idempotency-Key', sharedIdem)
        .send({
          externalOrderId: commonExtId,
          destinationKnownAtCreation: true,
          dropoffAddress: makeDropoff(31),
        })
        .expect(201);
      const outroADeliveryId = outroA.body.id as string;

      const outroOnly = await request(app.getHttpServer())
        .post('/partner/v1/deliveries')
        .set('Authorization', `Bearer ${outroCompanyAKey}`)
        .send({
          externalOrderId: onlyOutroExtId,
          destinationKnownAtCreation: true,
          dropoffAddress: makeDropoff(32),
        })
        .expect(201);
      const outroOnlyId = outroOnly.body.id as string;

      const inovaB = await request(app.getHttpServer())
        .post('/partner/v1/deliveries')
        .set('Authorization', `Bearer ${inovaCompanyBKey}`)
        .set('Idempotency-Key', sharedIdem)
        .send({
          externalOrderId: commonExtId,
          destinationKnownAtCreation: true,
          dropoffAddress: makeDropoff(33),
        })
        .expect(201);
      const inovaBDeliveryId = inovaB.body.id as string;

      // GET by-external-id resolve somente o próprio vínculo.
      const getByExtInovaA = await request(app.getHttpServer())
        .get(`/partner/v1/deliveries/by-external-id/${commonExtId}`)
        .set('Authorization', `Bearer ${inovaCompanyAKey}`)
        .expect(200);
      expect(getByExtInovaA.body.id).toBe(inovaADeliveryId);

      const getByExtOutroA = await request(app.getHttpServer())
        .get(`/partner/v1/deliveries/by-external-id/${commonExtId}`)
        .set('Authorization', `Bearer ${outroCompanyAKey}`)
        .expect(200);
      expect(getByExtOutroA.body.id).toBe(outroADeliveryId);

      // Tentativas cruzadas, manuais e Aiqfome retornam 404 DELIVERY_NOT_FOUND uniforme.
      const forbiddenGetUrls = [
        `/partner/v1/deliveries/${outroADeliveryId}`,
        `/partner/v1/deliveries/${inovaBDeliveryId}`,
        `/partner/v1/deliveries/${manualDeliveryId}`,
        `/partner/v1/deliveries/${legacyAiqfomeDeliveryId}`,
        `/partner/v1/deliveries/by-external-id/${onlyOutroExtId}`,
        `/partner/v1/deliveries/by-external-id/${legacyAiqfomeExternalId}`,
      ];
      for (const url of forbiddenGetUrls) {
        const res = await request(app.getHttpServer())
          .get(url)
          .set('Authorization', `Bearer ${inovaCompanyAKey}`)
          .expect(404);
        expect(res.body.error.code).toBe('DELIVERY_NOT_FOUND');
        expect(res.body.error.message).toBe('Entrega não encontrada.');
      }

      // Tentativas cruzadas de cancelamento também retornam 404 DELIVERY_NOT_FOUND sem alterar o banco.
      for (const targetId of [
        outroADeliveryId,
        inovaBDeliveryId,
        manualDeliveryId,
        legacyAiqfomeDeliveryId,
      ]) {
        const res = await request(app.getHttpServer())
          .post(`/partner/v1/deliveries/${targetId}/cancel`)
          .set('Authorization', `Bearer ${inovaCompanyAKey}`)
          .send({ reason: 'Tentativa cruzada' })
          .expect(404);
        expect(res.body.error.code).toBe('DELIVERY_NOT_FOUND');
      }

      // Listagem com filtros nunca retorna OUTRO_ERP, Empresa B, manual ou Aiqfome.
      const listInovaA = await request(app.getHttpServer())
        .get('/partner/v1/deliveries')
        .query({ page: 1, pageSize: 50, externalOrderId: commonExtId })
        .set('Authorization', `Bearer ${inovaCompanyAKey}`)
        .expect(200);
      expect(listInovaA.body.total).toBe(1);
      expect(listInovaA.body.items[0]?.id).toBe(inovaADeliveryId);

      const listNoMatch = await request(app.getHttpServer())
        .get('/partner/v1/deliveries')
        .query({ externalOrderId: onlyOutroExtId })
        .set('Authorization', `Bearer ${inovaCompanyAKey}`)
        .expect(200);
      expect(listNoMatch.body.total).toBe(0);
      expect(listNoMatch.body.items).toEqual([]);

      // Rotação de chave: chave nova do mesmo (companyId, partnerSystem) continua acessando vínculos antigos.
      const rotateRes = await request(app.getHttpServer())
        .post(`/admin/companies/${companyAId}/partner-keys/${inovaCompanyAKeyId}/rotate`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ reason: 'Rotação programada E2E' })
        .expect(200);

      const newKeyId = rotateRes.body.key.id as string;
      const newApiKey = rotateRes.body.apiKey as string;

      await request(app.getHttpServer())
        .get(`/partner/v1/deliveries/${inovaADeliveryId}`)
        .set('Authorization', `Bearer ${inovaCompanyAKey}`)
        .expect(401);

      inovaCompanyAKeyId = newKeyId;
      inovaCompanyAKey = newApiKey;

      const afterRotateGet = await request(app.getHttpServer())
        .get(`/partner/v1/deliveries/${inovaADeliveryId}`)
        .set('Authorization', `Bearer ${inovaCompanyAKey}`)
        .expect(200);
      expect(afterRotateGet.body.id).toBe(inovaADeliveryId);

      await request(app.getHttpServer())
        .get(`/partner/v1/deliveries/${outroADeliveryId}`)
        .set('Authorization', `Bearer ${inovaCompanyAKey}`)
        .expect(404);

      await request(app.getHttpServer())
        .post(`/partner/v1/deliveries/${inovaADeliveryId}/cancel`)
        .set('Authorization', `Bearer ${inovaCompanyAKey}`)
        .send({ reason: 'Cancelado pela chave rotacionada' })
        .expect(200);

      await releaseDelivery(outroADeliveryId);
      await releaseDelivery(outroOnlyId);
      await releaseDelivery(inovaBDeliveryId);
    });
  });

  describe('5. Cancelamento e corrida real entre cancelamento e aceite', () => {
    it('permite cancelamento elegível e repetido, bloqueia em andamento (409) e concluída (409) preservando estado no banco', async () => {
      // 1. Elegível (SCHEDULED) + repetição idempotente
      const schedRes = await request(app.getHttpServer())
        .post('/partner/v1/deliveries')
        .set('Authorization', `Bearer ${inovaCompanyAKey}`)
        .send({
          externalOrderId: `CANC-SCHED-${uniqueSuffix}`,
          destinationKnownAtCreation: true,
          dropoffAddress: makeDropoff(40),
          scheduledAt: '2099-03-01T15:00:00.000Z',
        })
        .expect(201);
      const schedId = schedRes.body.id as string;

      const firstCancel = await request(app.getHttpServer())
        .post(`/partner/v1/deliveries/${schedId}/cancel`)
        .set('Authorization', `Bearer ${inovaCompanyAKey}`)
        .send({ reason: 'Cliente cancelou na loja' })
        .expect(200);
      expect(firstCancel.body.status).toBe('CANCELLED');

      const repeatCancel = await request(app.getHttpServer())
        .post(`/partner/v1/deliveries/${schedId}/cancel`)
        .set('Authorization', `Bearer ${inovaCompanyAKey}`)
        .send({})
        .expect(200);
      expect(repeatCancel.body.status).toBe('CANCELLED');

      // 2. Em andamento (ACCEPTED e COLLECTED) -> 409 DELIVERY_NOT_CANCELLABLE, e concluída -> 409 DELIVERY_ALREADY_COMPLETED
      await setDriverAvailability('AVAILABLE');
      const liveRes = await request(app.getHttpServer())
        .post('/partner/v1/deliveries')
        .set('Authorization', `Bearer ${inovaCompanyAKey}`)
        .send({
          externalOrderId: `CANC-LIVE-${uniqueSuffix}`,
          destinationKnownAtCreation: true,
          dropoffAddress: makeDropoff(41),
        })
        .expect(201);
      const liveId = liveRes.body.id as string;

      const offer = await prisma.deliveryOffer.findFirstOrThrow({
        where: { deliveryId: liveId, response: 'PENDING' },
      });
      await request(app.getHttpServer())
        .patch(`/delivery-offers/${offer.id}/accept`)
        .set('Authorization', `Bearer ${driverToken}`)
        .expect(200);

      const cancelAccepted = await request(app.getHttpServer())
        .post(`/partner/v1/deliveries/${liveId}/cancel`)
        .set('Authorization', `Bearer ${inovaCompanyAKey}`)
        .send({ reason: 'Tarde demais' })
        .expect(409);
      expect(cancelAccepted.body.error.code).toBe('DELIVERY_NOT_CANCELLABLE');

      await request(app.getHttpServer())
        .patch(`/deliveries/${liveId}/collect`)
        .set('Authorization', `Bearer ${driverToken}`)
        .expect(200);

      const cancelCollected = await request(app.getHttpServer())
        .post(`/partner/v1/deliveries/${liveId}/cancel`)
        .set('Authorization', `Bearer ${inovaCompanyAKey}`)
        .send({})
        .expect(409);
      expect(cancelCollected.body.error.code).toBe('DELIVERY_NOT_CANCELLABLE');

      await request(app.getHttpServer())
        .patch(`/deliveries/${liveId}/deliver`)
        .set('Authorization', `Bearer ${driverToken}`)
        .send({})
        .expect(200);

      const cancelCompleted = await request(app.getHttpServer())
        .post(`/partner/v1/deliveries/${liveId}/cancel`)
        .set('Authorization', `Bearer ${inovaCompanyAKey}`)
        .send({})
        .expect(409);
      expect(cancelCompleted.body.error.code).toBe('DELIVERY_ALREADY_COMPLETED');

      const dbFinal = await prisma.delivery.findUniqueOrThrow({ where: { id: liveId } });
      expect(dbFinal.status).toBe('COMPLETED');

      await setDriverAvailability('UNAVAILABLE');
    });

    it('corrida real Promise.allSettled entre cancelamento pelo parceiro e aceite pelo motoboy impede estado inconsistente', async () => {
      for (let round = 1; round <= 3; round += 1) {
        await setDriverAvailability('AVAILABLE');
        const created = await request(app.getHttpServer())
          .post('/partner/v1/deliveries')
          .set('Authorization', `Bearer ${inovaCompanyAKey}`)
          .send({
            externalOrderId: `RACE-CA-${round}-${uniqueSuffix}`,
            destinationKnownAtCreation: true,
            dropoffAddress: makeDropoff(50 + round),
          })
          .expect(201);
        const deliveryId = created.body.id as string;

        const offer = await prisma.deliveryOffer.findFirstOrThrow({
          where: { deliveryId, response: 'PENDING' },
        });

        const [cancelSettled, acceptSettled] = await Promise.allSettled([
          request(app.getHttpServer())
            .post(`/partner/v1/deliveries/${deliveryId}/cancel`)
            .set('Authorization', `Bearer ${inovaCompanyAKey}`)
            .send({ reason: 'Corrida cancel x accept' }),
          request(app.getHttpServer())
            .patch(`/delivery-offers/${offer.id}/accept`)
            .set('Authorization', `Bearer ${driverToken}`),
        ]);

        expect(cancelSettled.status).toBe('fulfilled');
        expect(acceptSettled.status).toBe('fulfilled');
        const cancelRes = (cancelSettled as PromiseFulfilledResult<request.Response>).value;
        const acceptRes = (acceptSettled as PromiseFulfilledResult<request.Response>).value;

        const dbDelivery = await prisma.delivery.findUniqueOrThrow({
          where: { id: deliveryId },
          include: { statusHistory: { orderBy: { changedAt: 'asc' } }, offers: true },
        });

        if (cancelRes.status === 200) {
          expect(acceptRes.status).not.toBe(200);
          expect(acceptRes.status).toBeGreaterThanOrEqual(400);
          expect(acceptRes.status).toBeLessThan(500);
          expect(dbDelivery.status).toBe('CANCELLED');
          expect(dbDelivery.driverId).toBeNull();
          expect(dbDelivery.statusHistory.map((h) => h.toStatus)).toEqual([
            'AWAITING_DRIVER',
            'CANCELLED',
          ]);
        } else {
          expect(cancelRes.status).toBe(409);
          expect(cancelRes.body.error.code).toBe('DELIVERY_NOT_CANCELLABLE');
          expect(acceptRes.status).toBe(200);
          expect(dbDelivery.status).toBe('ACCEPTED');
          expect(dbDelivery.driverId).toBe(driverId);
          expect(dbDelivery.statusHistory.map((h) => h.toStatus)).toEqual([
            'AWAITING_DRIVER',
            'ACCEPTED',
          ]);
        }

        await releaseDelivery(deliveryId);
        await setDriverAvailability('UNAVAILABLE');
      }
    });
  });

  describe('6. Modo A e Modo B + 7. Segurança e Sanitização', () => {
    it('Modo A: geocodificação textual, rota, PricingService, despacho e rejeição estrita de coordenadas na entrada', async () => {
      // Rejeita coordenadas no payload de entrada.
      const rejectedCoords = await request(app.getHttpServer())
        .post('/partner/v1/deliveries')
        .set('Authorization', `Bearer ${inovaCompanyAKey}`)
        .send({
          externalOrderId: `MODOA-COORDS-${uniqueSuffix}`,
          destinationKnownAtCreation: true,
          dropoffAddress: { ...makeDropoff(60), lat: -20.15, lng: -41.74 },
        })
        .expect(400);
      expect(rejectedCoords.body.error.code).toBe('VALIDATION_ERROR');

      await setDriverAvailability('AVAILABLE');
      const created = await request(app.getHttpServer())
        .post('/partner/v1/deliveries')
        .set('Authorization', `Bearer ${inovaCompanyAKey}`)
        .send({
          externalOrderId: `MODOA-OK-${uniqueSuffix}`,
          destinationKnownAtCreation: true,
          dropoffAddress: makeDropoff(61),
          recipientName: 'Ana Modo A',
        })
        .expect(201);
      const deliveryId = created.body.id as string;

      expect(mapsStub.getDistance).toHaveBeenCalledWith({
        origin: { address: expect.stringContaining('Av. Presidente Vargas') },
        destination: defaultDropoffCoord,
      });
      expect(mapsStub.confirmPartnerAddress).toHaveBeenCalledWith(
        expect.objectContaining({
          street: expect.stringContaining('Rua Parceiro 61'),
        }),
      );
      expect(mapsStub.geocode).not.toHaveBeenCalled();
      expect(created.body.pricingStatus).toBe('CALCULATED');
      expect(created.body.totalValue).toBe(12.5);

      const offer = await prisma.deliveryOffer.findFirst({
        where: { deliveryId, response: 'PENDING' },
      });
      expect(offer).not.toBeNull();

      const detail = await request(app.getHttpServer())
        .get(`/partner/v1/deliveries/${deliveryId}`)
        .set('Authorization', `Bearer ${inovaCompanyAKey}`)
        .expect(200);
      expect(detail.body.dropoffAddress).toEqual(makeDropoff(61));
      expect(detail.body.totalValue).toBe(12.5);

      await releaseDelivery(deliveryId);
      await setDriverAvailability('UNAVAILABLE');
    });

    it('Modo B: nasce PENDING_DELIVERY sem chamar Maps, calcula valor pelo GPS na entrega do motoboy e expõe resposta sanitizada em todos os endpoints', async () => {
      // Rejeita coordenadas no referenceAddress e rejeita dropoffAddress com destinationKnownAtCreation=false.
      await request(app.getHttpServer())
        .post('/partner/v1/deliveries')
        .set('Authorization', `Bearer ${inovaCompanyAKey}`)
        .send({
          externalOrderId: `MODOB-COORDS-${uniqueSuffix}`,
          destinationKnownAtCreation: false,
          referenceAddress: { ...makeDropoff(70), lat: -20.15, lng: -41.74 },
        })
        .expect(400);

      await request(app.getHttpServer())
        .post('/partner/v1/deliveries')
        .set('Authorization', `Bearer ${inovaCompanyAKey}`)
        .send({
          externalOrderId: `MODOB-DROPOFF-${uniqueSuffix}`,
          destinationKnownAtCreation: false,
          dropoffAddress: makeDropoff(70),
        })
        .expect(400);

      await setDriverAvailability('AVAILABLE');
      const extId = `MODOB-OK-${uniqueSuffix}`;
      const referenceAddress = makeDropoff(71);

      const created = await request(app.getHttpServer())
        .post('/partner/v1/deliveries')
        .set('Authorization', `Bearer ${inovaCompanyAKey}`)
        .send({
          externalOrderId: extId,
          destinationKnownAtCreation: false,
          referenceAddress,
          recipientName: 'Beatriz Modo B',
          recipientPhone: '33999118877',
          driverNote: 'Confirmar endereço com cliente na chegada',
          requiresReturn: false,
        })
        .expect(201);
      const deliveryId = created.body.id as string;

      // Na criação Modo B, Maps NÃO é consultado e não há preço definitivo.
      expect(mapsStub.getDistance).not.toHaveBeenCalled();
      expect(mapsStub.geocode).not.toHaveBeenCalled();
      expect(created.body.pricingStatus).toBe('PENDING_DELIVERY');
      expect(created.body.distanceKm).toBeNull();
      expect(created.body.totalValue).toBeNull();
      expect(created.body.returnValue).toBeNull();
      expect(created.body.surchargeValue).toBeNull();
      expect(created.body.dropoffAddress).toEqual(referenceAddress);

      const dbBeforeDeliver = await prisma.deliveryAddress.findFirstOrThrow({
        where: { deliveryId, type: 'DROPOFF' },
      });
      expect(dbBeforeDeliver.street).toBe(referenceAddress.street);
      expect(dbBeforeDeliver.lat).toBeNull();
      expect(dbBeforeDeliver.lng).toBeNull();

      // Fluxo normal do aplicativo do motoboy sem qualquer modificação: accept -> collect -> deliver com GPS.
      const offer = await prisma.deliveryOffer.findFirstOrThrow({
        where: { deliveryId, response: 'PENDING' },
      });
      await request(app.getHttpServer())
        .patch(`/delivery-offers/${offer.id}/accept`)
        .set('Authorization', `Bearer ${driverToken}`)
        .expect(200);
      await request(app.getHttpServer())
        .patch(`/deliveries/${deliveryId}/collect`)
        .set('Authorization', `Bearer ${driverToken}`)
        .expect(200);

      mapsStub.getDistance.mockResolvedValueOnce({ distanceKm: 6, durationMinutes: 18 });
      const delivered = await request(app.getHttpServer())
        .patch(`/deliveries/${deliveryId}/deliver`)
        .set('Authorization', `Bearer ${driverToken}`)
        .send({ lat: -20.16, lng: -41.75, accuracy: 10 })
        .expect(200);
      expect(delivered.body.status).toBe('COMPLETED');
      expect(mapsStub.getDistance).toHaveBeenCalledWith({
        origin: { address: expect.stringContaining('Av. Presidente Vargas') },
        destination: { lat: -20.16, lng: -41.75 },
      });

      // Confirma que banco possui dados internos sensíveis (companyCustomerId, repasse e notas) antes de validar sanitização.
      const dbAfterDeliver = await prisma.delivery.findUniqueOrThrow({
        where: { id: deliveryId },
        include: { statusHistory: true },
      });
      expect(dbAfterDeliver.companyCustomerId).toEqual(expect.any(String));
      expect(dbAfterDeliver.totalValue?.toString()).toBe('14');
      expect(dbAfterDeliver.driverValue?.toString()).toBe('11.2');
      expect(dbAfterDeliver.platformValue?.toString()).toBe('2.8');
      expect(
        dbAfterDeliver.statusHistory.some((h) => h.note?.includes('Pedido criado via Partner API')),
      ).toBe(true);

      // Consulta posterior pela Partner API reflete preço calculado por GPS e preserva endereço textual.
      const meRes = await request(app.getHttpServer())
        .get('/partner/v1/me')
        .set('Authorization', `Bearer ${inovaCompanyAKey}`)
        .expect(200);
      const listRes = await request(app.getHttpServer())
        .get('/partner/v1/deliveries')
        .query({ externalOrderId: extId })
        .set('Authorization', `Bearer ${inovaCompanyAKey}`)
        .expect(200);
      const detailByIdRes = await request(app.getHttpServer())
        .get(`/partner/v1/deliveries/${deliveryId}`)
        .set('Authorization', `Bearer ${inovaCompanyAKey}`)
        .expect(200);
      const detailByExtRes = await request(app.getHttpServer())
        .get(`/partner/v1/deliveries/by-external-id/${extId}`)
        .set('Authorization', `Bearer ${inovaCompanyAKey}`)
        .expect(200);

      for (const detailRes of [detailByIdRes, detailByExtRes]) {
        expect(detailRes.body).toMatchObject({
          id: deliveryId,
          externalOrderId: extId,
          status: 'COMPLETED',
          destinationKnownAtCreation: false,
          pricingStatus: 'CALCULATED',
          distanceKm: 6,
          totalValue: 14,
          dropoffAddress: referenceAddress,
          driver: { name: 'Motoboy Partner E2E' },
        });
        expect(Object.keys(detailRes.body.driver)).toEqual(['name']);
        expect(
          detailRes.body.statusHistory.map((h: { toStatus: string }) => h.toStatus),
        ).toContain('COMPLETED');
        for (const h of detailRes.body.statusHistory as Array<Record<string, unknown>>) {
          expect(Object.keys(h).sort()).toEqual(['changedAt', 'fromStatus', 'toStatus']);
        }
      }

      expect(listRes.body.items[0]).toMatchObject({
        id: deliveryId,
        pricingStatus: 'CALCULATED',
        distanceKm: 6,
        totalValue: 14,
      });

      const sensitiveValues = [
        driverCpf,
        driverEmail,
        driverPhone,
        driverId,
        inovaCompanyAKey,
        '-20.16',
        '-41.75',
        String(pickupLat),
        String(pickupLng),
        'Pedido criado via Partner API',
      ];
      assertSanitizedPayload(meRes.body, sensitiveValues);
      assertSanitizedPayload(listRes.body, sensitiveValues);
      assertSanitizedPayload(detailByIdRes.body, sensitiveValues);
      assertSanitizedPayload(detailByExtRes.body, sensitiveValues);

      await setDriverAvailability('UNAVAILABLE');
    });
  });

  describe('8. Falhas controladas de Google Maps e Redis', () => {
    it('Google Maps: retorna 422 para rota inválida e 503 para indisponibilidade ou timeout', async () => {
      // 1. Endereço não roteável -> 422 UNROUTABLE_ADDRESS
      const extNoRoute = `MAPS-NOROUTE-${uniqueSuffix}`;
      mapsStub.getDistance.mockRejectedValueOnce(new GoogleMapsNoRouteError());
      const noRouteRes = await request(app.getHttpServer())
        .post('/partner/v1/deliveries')
        .set('Authorization', `Bearer ${inovaCompanyAKey}`)
        .send({
          externalOrderId: extNoRoute,
          destinationKnownAtCreation: true,
          dropoffAddress: makeDropoff(80),
        })
        .expect(422);
      expect(noRouteRes.body.error.code).toBe('UNROUTABLE_ADDRESS');
      expect(
        await prisma.partnerDeliveryLink.findFirst({
          where: { companyId: companyAId, partnerSystem: 'INOVAFARMA', externalOrderId: extNoRoute },
        }),
      ).toBeNull();

      // 2. Serviço Google Maps indisponível -> 503 MAPS_UNAVAILABLE (retryable: true)
      const extApiErr = `MAPS-503-${uniqueSuffix}`;
      mapsStub.getDistance.mockRejectedValueOnce(new GoogleMapsApiError('HTTP 500'));
      const apiErrRes = await request(app.getHttpServer())
        .post('/partner/v1/deliveries')
        .set('Authorization', `Bearer ${inovaCompanyAKey}`)
        .send({
          externalOrderId: extApiErr,
          destinationKnownAtCreation: true,
          dropoffAddress: makeDropoff(81),
        })
        .expect(503);
      expect(apiErrRes.body.error.code).toBe('MAPS_UNAVAILABLE');
      expect(apiErrRes.body.error.retryable).toBe(true);
      expect(
        await prisma.partnerDeliveryLink.findFirst({
          where: { companyId: companyAId, partnerSystem: 'INOVAFARMA', externalOrderId: extApiErr },
        }),
      ).toBeNull();

      // 3. Timeout do Google Maps -> 503 MAPS_UNAVAILABLE
      const extTimeout = `MAPS-TIMEOUT-${uniqueSuffix}`;
      mapsStub.getDistance.mockRejectedValueOnce(new GoogleMapsTimeoutError());
      const timeoutRes = await request(app.getHttpServer())
        .post('/partner/v1/deliveries')
        .set('Authorization', `Bearer ${inovaCompanyAKey}`)
        .send({
          externalOrderId: extTimeout,
          destinationKnownAtCreation: true,
          dropoffAddress: makeDropoff(82),
        })
        .expect(503);
      expect(timeoutRes.body.error.code).toBe('MAPS_UNAVAILABLE');
      expect(timeoutRes.body.error.retryable).toBe(true);
      expect(
        await prisma.delivery.findMany({
          where: { companyId: companyAId, externalOrderNumber: { in: [extNoRoute, extApiErr, extTimeout] } },
        }),
      ).toHaveLength(0);
    });

    it('Modo A: confirma rua sem número mapeado (Av. Antônio Florêncio Alvim, 900) em quotes e deliveries gravando DROPOFF sem coordenadas', async () => {
      const externalOrderId = `MODOA-STREET-${uniqueSuffix}`;
      const streetAddress = {
        street: 'Avenida Antônio Florêncio Alvim',
        number: '900',
        city: 'LAJINHA',
        state: 'MG',
        zip: '36980000',
      };
      const streetPoint = { lat: -20.1544, lng: -41.6255 };
      mapsStub.confirmPartnerAddress.mockResolvedValueOnce({
        routeDestination: streetPoint,
        dropoffCoordinate: null,
        precisao: 'GEOMETRIC_CENTER',
      });

      const created = await request(app.getHttpServer())
        .post('/partner/v1/deliveries')
        .set('Authorization', `Bearer ${inovaCompanyAKey}`)
        .send({
          externalOrderId,
          destinationKnownAtCreation: true,
          dropoffAddress: streetAddress,
          recipientName: 'Cliente Trecho Novo',
        })
        .expect(201);

      const deliveryId = created.body.id as string;
      expect(created.body.pricingStatus).toBe('CALCULATED');
      expect(created.body.totalValue).toBe(12.5);
      expect(mapsStub.getDistance).toHaveBeenCalledWith({
        origin: { address: expect.stringContaining('Av. Presidente Vargas') },
        destination: streetPoint,
      });
      const savedDropoff = await prisma.deliveryAddress.findFirstOrThrow({
        where: { deliveryId, type: 'DROPOFF' },
      });
      expect(savedDropoff.street).toBe('Avenida Antônio Florêncio Alvim');
      expect(savedDropoff.number).toBe('900');
      expect(savedDropoff.lat).toBeNull();
      expect(savedDropoff.lng).toBeNull();

      await releaseDelivery(deliveryId);
    });

    it('Modo A: rejeita endereço não confirmado e aceita o pedido após correção', async () => {
      const externalOrderId = `MAPS-UNCONFIRMED-${uniqueSuffix}`;
      const idempotencyKey = `idem-${externalOrderId}`;
      mapsStub.confirmPartnerAddress.mockResolvedValueOnce(null);

      const rejected = await request(app.getHttpServer())
        .post('/partner/v1/deliveries')
        .set('Authorization', `Bearer ${inovaCompanyAKey}`)
        .set('Idempotency-Key', idempotencyKey)
        .send({ externalOrderId, dropoffAddress: makeDropoff(83) })
        .expect(422);
      expect(rejected.body.error).toMatchObject({
        code: 'UNROUTABLE_ADDRESS',
        message: expect.stringContaining('Confira rua, número, cidade, UF e CEP'),
        retryable: false,
      });
      expect(mapsStub.getDistance).not.toHaveBeenCalled();
      expect(
        await prisma.delivery.count({
          where: { companyId: companyAId, externalOrderNumber: externalOrderId },
        }),
      ).toBe(0);
      expect(
        await prisma.partnerDeliveryLink.count({ where: { companyId: companyAId, externalOrderId } }),
      ).toBe(0);

      const created = await request(app.getHttpServer())
        .post('/partner/v1/deliveries')
        .set('Authorization', `Bearer ${inovaCompanyAKey}`)
        .set('Idempotency-Key', idempotencyKey)
        .send({ externalOrderId, dropoffAddress: makeDropoff(84) })
        .expect(201);
      expect(created.headers['x-idempotency-replayed']).toBe('false');
      expect(created.body.pricingStatus).toBe('CALCULATED');
      expect(mapsStub.getDistance).toHaveBeenCalledTimes(1);
      await releaseDelivery(created.body.id as string);
    });

    it('Modo A: timeout na localização retorna 503 sem chamar cálculo da rota', async () => {
      const extGeocodeFail = `MAPS-GEOCODE-${uniqueSuffix}`;
      mapsStub.confirmPartnerAddress.mockRejectedValueOnce(new GoogleMapsTimeoutError());
      const geocodeFailRes = await request(app.getHttpServer())
        .post('/partner/v1/deliveries')
        .set('Authorization', `Bearer ${inovaCompanyAKey}`)
        .send({
          externalOrderId: extGeocodeFail,
          destinationKnownAtCreation: true,
          dropoffAddress: makeDropoff(83),
        })
        .expect(503);
      expect(geocodeFailRes.body.error).toMatchObject({ code: 'MAPS_UNAVAILABLE', retryable: true });
      expect(mapsStub.getDistance).not.toHaveBeenCalled();
      expect(
        await prisma.delivery.count({
          where: { companyId: companyAId, externalOrderNumber: extGeocodeFail },
        }),
      ).toBe(0);
    });

    it('Redis: valida cota com Redis ativo, fallback em memória na indisponibilidade, fail-closed (503) e recuperação posterior', async () => {
      const rlKey = await issuePartnerKey({
        companyId: companyAId,
        name: 'Chave Rate Limit Redis Failure E2E',
        partnerSystem: 'INOVAFARMA',
        scopes: ['deliveries:read'],
        rateLimitPerMinute: 2,
      });

      const previousMode = process.env['PARTNER_RATE_LIMIT_FAILURE_MODE'];
      try {
        // 1. Redis disponível -> respeita cota de 2 req/min no Redis.
        const r1 = await request(app.getHttpServer())
          .get('/partner/v1/me')
          .set('Authorization', `Bearer ${rlKey.apiKey}`)
          .expect(200);
        expect(r1.headers['x-ratelimit-limit']).toBe('2');
        expect(r1.headers['x-ratelimit-remaining']).toBe('1');

        const r2 = await request(app.getHttpServer())
          .get('/partner/v1/me')
          .set('Authorization', `Bearer ${rlKey.apiKey}`)
          .expect(200);
        expect(r2.headers['x-ratelimit-remaining']).toBe('0');

        const r3 = await request(app.getHttpServer())
          .get('/partner/v1/me')
          .set('Authorization', `Bearer ${rlKey.apiKey}`)
          .expect(429);
        expect(r3.body.error.code).toBe('RATE_LIMIT_EXCEEDED');

        // 2. Redis indisponível em modo fallback -> aplica limite em memória com chave nova.
        const fallbackKey = await issuePartnerKey({
          companyId: companyAId,
          name: 'Chave Fallback E2E',
          partnerSystem: 'INOVAFARMA',
          scopes: ['deliveries:read'],
          rateLimitPerMinute: 2,
        });
        process.env['PARTNER_RATE_LIMIT_FAILURE_MODE'] = 'fallback';
        const evalSpy = jest
          .spyOn(partnerRedis, 'eval')
          .mockRejectedValue(new Error('ECONNREFUSED'));
        const getSpy = jest
          .spyOn(partnerRedis, 'get')
          .mockRejectedValue(new Error('ECONNREFUSED'));

        const f1 = await request(app.getHttpServer())
          .get('/partner/v1/me')
          .set('Authorization', `Bearer ${fallbackKey.apiKey}`)
          .expect(200);
        expect(f1.headers['x-ratelimit-remaining']).toBe('1');

        const f2 = await request(app.getHttpServer())
          .get('/partner/v1/me')
          .set('Authorization', `Bearer ${fallbackKey.apiKey}`)
          .expect(200);
        expect(f2.headers['x-ratelimit-remaining']).toBe('0');

        const f3 = await request(app.getHttpServer())
          .get('/partner/v1/me')
          .set('Authorization', `Bearer ${fallbackKey.apiKey}`)
          .expect(429);
        expect(f3.body.error.code).toBe('RATE_LIMIT_EXCEEDED');

        // 3. Redis indisponível em modo fail-closed -> HTTP 503 SERVICE_UNAVAILABLE (retryable: true).
        process.env['PARTNER_RATE_LIMIT_FAILURE_MODE'] = 'fail-closed';
        const failClosedRes = await request(app.getHttpServer())
          .get('/partner/v1/me')
          .set('Authorization', `Bearer ${inovaCompanyAKey}`)
          .expect(503);
        expect(failClosedRes.body.error.code).toBe('SERVICE_UNAVAILABLE');
        expect(failClosedRes.body.error.retryable).toBe(true);

        // 4. Recuperação após restauração do Redis -> volta a atender normalmente via Redis.
        evalSpy.mockRestore();
        getSpy.mockRestore();
        process.env['PARTNER_RATE_LIMIT_FAILURE_MODE'] = 'fallback';

        const recoveredKey = await issuePartnerKey({
          companyId: companyAId,
          name: 'Chave Recovery E2E',
          partnerSystem: 'INOVAFARMA',
          scopes: ['deliveries:read'],
          rateLimitPerMinute: 5,
        });

        const recoveredRes = await request(app.getHttpServer())
          .get('/partner/v1/me')
          .set('Authorization', `Bearer ${recoveredKey.apiKey}`)
          .expect(200);
        expect(recoveredRes.headers['x-ratelimit-limit']).toBe('5');
        expect(recoveredRes.headers['x-ratelimit-remaining']).toBe('4');
      } finally {
        if (previousMode === undefined) {
          delete process.env['PARTNER_RATE_LIMIT_FAILURE_MODE'];
        } else {
          process.env['PARTNER_RATE_LIMIT_FAILURE_MODE'] = previousMode;
        }
      }
    });
  });
});
