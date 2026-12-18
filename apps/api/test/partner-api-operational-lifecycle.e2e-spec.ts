import type { NestExpressApplication } from '@nestjs/platform-express';
import { Test, type TestingModule } from '@nestjs/testing';
import { Prisma } from '@prisma/client';
import request from 'supertest';
import { AppModule } from './../src/app.module';
import { dateInSaoPaulo } from './../src/common/sao-paulo-time';
import { DispatchService } from './../src/dispatch/dispatch.service';
import { FinanceLedgerService } from './../src/finance/finance-ledger.service';
import { GoogleMapsService } from './../src/maps/google-maps.service';
import { PrismaService } from './../src/prisma/prisma.service';
import { PushService } from './../src/push/push.service';
import { RealtimeGateway } from './../src/realtime/realtime.gateway';
import { desligarTaxasAdicionais } from './isolar-taxas';

function assertDisposableLocalTestEnvironment(): void {
  const databaseUrl = process.env['DATABASE_URL']?.trim();
  const directUrl = process.env['DIRECT_URL']?.trim();
  const redisUrl = process.env['REDIS_URL']?.trim();

  if (!databaseUrl || !directUrl || !redisUrl) {
    throw new Error(
      'Recusado: DATABASE_URL, DIRECT_URL e REDIS_URL precisam apontar explicitamente para o ambiente descartável local.',
    );
  }

  const parsedDb = new URL(databaseUrl);
  const parsedDirect = new URL(directUrl);
  const parsedRedis = new URL(redisUrl);
  const allowedHosts = new Set(['127.0.0.1', 'localhost']);
  const forbiddenHostPattern = /neon\.tech|render\.com|amazonaws|supabase|railway/i;

  for (const [label, parsed] of [
    ['DATABASE_URL', parsedDb],
    ['DIRECT_URL', parsedDirect],
    ['REDIS_URL', parsedRedis],
  ] as const) {
    if (!allowedHosts.has(parsed.hostname) || forbiddenHostPattern.test(parsed.hostname)) {
      throw new Error(
        `Recusado: ${label} (${parsed.hostname}) não aponta exclusivamente para localhost/127.0.0.1.`,
      );
    }
  }

  if (databaseUrl !== directUrl) {
    throw new Error('Recusado: DATABASE_URL e DIRECT_URL precisam coincidir no banco local de testes.');
  }

  const dbName = parsedDb.pathname.replace(/^\//, '');
  if (!/(e2e|test)/i.test(dbName)) {
    throw new Error(
      `Recusado: nome do banco "${dbName}" não identifica claramente ambiente descartável E2E/teste.`,
    );
  }

  if (process.env['APP_ENVIRONMENT'] === 'sandbox') {
    throw new Error('Recusado: esta suíte valida despacho/financeiro e exige APP_ENVIRONMENT !== sandbox.');
  }
}

assertDisposableLocalTestEnvironment();

const uniqueSuffix = Date.now();
const password = 'senhaSegura123';

const companyAEmail = `partner.ops.a.${uniqueSuffix}@example.com`;
const companyBEmail = `partner.ops.b.${uniqueSuffix}@example.com`;
const companyADocument = `4100100${String(uniqueSuffix).slice(-4)}`;
const companyBDocument = `4200200${String(uniqueSuffix).slice(-4)}`;

const driver1Email = `partner.ops.driver1.${uniqueSuffix}@example.com`;
const driver1Cpf = `881${String(uniqueSuffix).slice(-8)}`;
const driver1Phone = '33988221101';

const driver2Email = `partner.ops.driver2.${uniqueSuffix}@example.com`;
const driver2Cpf = `882${String(uniqueSuffix).slice(-8)}`;
const driver2Phone = '33988221102';

const serviceTypeCode = `PARTNER_OPS_E2E_${uniqueSuffix}`;

const adminEmail = process.env['ADMIN_SEED_EMAIL'] ?? 'admin@motoboycity.local';
const adminPassword = process.env['ADMIN_SEED_PASSWORD'] ?? 'admin_dev_only_change_me';

const pickupLat = -20.15;
const pickupLng = -41.74;
const nearPickup = { lat: -20.1501, lng: -41.7401, accuracy: 8 };
const farFromPickup = { lat: -20.3, lng: -41.9, accuracy: 8 };
const defaultDropoffCoord = { lat: -20.155, lng: -41.745 };
const defaultDistance = { distanceKm: 5, durationMinutes: 15 };

const defaultConfirmedDropoff = {
  routeDestination: defaultDropoffCoord,
  dropoffCoordinate: defaultDropoffCoord,
  precisao: 'ROOFTOP' as const,
};

const mapsStub = {
  getDistance: jest.fn(async () => defaultDistance),
  geocode: jest.fn(async () => defaultDropoffCoord),
  confirmPartnerAddress: jest.fn(async () => defaultConfirmedDropoff),
  localizar: jest.fn(async () => null),
  reverseGeocode: jest.fn(async () => null),
};

const realtimeMock = {
  emitToDriver: jest.fn(),
  emitAdminActivity: jest.fn(),
  emitDeliveryUpdated: jest.fn(),
  emitDriverPresence: jest.fn(),
  emitDriverLocation: jest.fn(),
  emitDeliveryLocation: jest.fn(),
  emitDispatchQueueUpdated: jest.fn(),
  emitPickupArrival: jest.fn(),
  emitServiceStatusChanged: jest.fn(),
  emitPublicDeliveryLocation: jest.fn(async () => undefined),
  disconnectUser: jest.fn(() => 0),
};

const pushStub = {
  enabled: false,
  sendToDriver: jest.fn(async () => 0),
};

function resetExternalStubs(): void {
  mapsStub.getDistance.mockReset().mockResolvedValue(defaultDistance);
  mapsStub.geocode.mockReset().mockResolvedValue(defaultDropoffCoord);
  mapsStub.confirmPartnerAddress.mockReset().mockResolvedValue(defaultConfirmedDropoff);
  mapsStub.localizar.mockReset().mockResolvedValue(null);
  mapsStub.reverseGeocode.mockReset().mockResolvedValue(null);

  realtimeMock.emitToDriver.mockClear();
  realtimeMock.emitAdminActivity.mockClear();
  realtimeMock.emitDeliveryUpdated.mockClear();
  realtimeMock.emitDriverPresence.mockClear();
  realtimeMock.emitDriverLocation.mockClear();
  realtimeMock.emitDeliveryLocation.mockClear();
  realtimeMock.emitDispatchQueueUpdated.mockClear();
  realtimeMock.emitPickupArrival.mockClear();
  realtimeMock.emitServiceStatusChanged.mockClear();
  realtimeMock.emitPublicDeliveryLocation.mockClear();
  realtimeMock.disconnectUser.mockClear();

  pushStub.sendToDriver.mockReset().mockResolvedValue(0);
}

function makeDropoff(n: number) {
  return {
    street: `Rua Operacional ${n}`,
    number: String(100 + n),
    complement: `Casa ${n}`,
    city: 'Lajinha',
    state: 'MG',
    zip: '36980000',
    referenceNote: `Ref ${n}`,
  };
}

describe('Partner API Operational Lifecycle & Financial Integration (e2e)', () => {
  let app: NestExpressApplication;
  let prisma: PrismaService;
  let dispatchService: DispatchService;
  let financeLedgerService: FinanceLedgerService;
  let religarTaxas: () => Promise<void> = async () => undefined;
  let restaurarPlatformSettings: () => Promise<void> = async () => undefined;

  let adminToken: string;
  let companyAToken: string;
  let companyBToken: string;
  let companyAId: string;
  let companyBId: string;
  let driver1Id: string;
  let driver1Token: string;
  let driver2Id: string;
  let driver2Token: string;
  let serviceTypeId: string;

  let companyAKey: string;
  let companyBKey: string;

  async function setDriverAvailability(
    token: string,
    availability: 'AVAILABLE' | 'UNAVAILABLE',
  ): Promise<void> {
    await request(app.getHttpServer())
      .put('/driver/presence')
      .set('Authorization', `Bearer ${token}`)
      .send(
        availability === 'AVAILABLE'
          ? {
              availability,
              location: { lat: -20.153, lng: -41.622, accuracy: 8 },
              appVersion: 'partner-ops-e2e',
              trackingCapability: 'BACKGROUND_V1',
            }
          : { availability },
      )
      .expect(200);
  }

  async function pendingOfferFor(deliveryId: string) {
    return prisma.deliveryOffer.findFirstOrThrow({
      where: { deliveryId, response: 'PENDING' },
    });
  }

  async function releaseDelivery(deliveryId: string): Promise<void> {
    const row = await prisma.delivery.findUnique({ where: { id: deliveryId } });
    if (row && row.status !== 'CANCELLED' && row.status !== 'COMPLETED') {
      await request(app.getHttpServer())
        .patch(`/deliveries/${deliveryId}/cancel`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ reason: 'Limpeza de teste E2E Partner Ops' })
        .expect(200);
    }
  }

  type PartnerDeliveryFixture = {
    apiKey: string;
    externalOrderId: string;
    driverToken: string;
    requiresReturn?: boolean;
  };

  async function collectPartnerDelivery(params: PartnerDeliveryFixture) {
    const created = await request(app.getHttpServer())
      .post('/partner/v1/deliveries')
      .set('Authorization', `Bearer ${params.apiKey}`)
      .send({
        externalOrderId: params.externalOrderId,
        destinationKnownAtCreation: true,
        dropoffAddress: makeDropoff(Math.floor(Math.random() * 900) + 100),
        recipientName: 'Paciente Teste',
        recipientPhone: '33999110000',
        requiresReturn: params.requiresReturn ?? false,
        customerPaymentMethod: params.requiresReturn ? 'CASH' : 'PREPAID',
      })
      .expect(201);

    const deliveryId = created.body.id as string;
    const offer = await pendingOfferFor(deliveryId);

    await request(app.getHttpServer())
      .patch(`/delivery-offers/${offer.id}/accept`)
      .set('Authorization', `Bearer ${params.driverToken}`)
      .expect(200);

    await request(app.getHttpServer())
      .patch(`/deliveries/${deliveryId}/collect`)
      .set('Authorization', `Bearer ${params.driverToken}`)
      .expect(200);

    return {
      deliveryId,
      offerId: offer.id,
      createdBody: created.body as Record<string, unknown>,
    };
  }

  async function completePartnerDelivery(params: PartnerDeliveryFixture & { cashToReturn?: number }) {
    const collected = await collectPartnerDelivery(params);
    const { deliveryId } = collected;

    await request(app.getHttpServer())
      .patch(`/deliveries/${deliveryId}/deliver`)
      .set('Authorization', `Bearer ${params.driverToken}`)
      .send(params.cashToReturn !== undefined ? { cashToReturn: params.cashToReturn } : {})
      .expect(200);

    if (params.requiresReturn) {
      await request(app.getHttpServer())
        .patch(`/deliveries/${deliveryId}/complete-return`)
        .set('Authorization', `Bearer ${params.driverToken}`)
        .send(nearPickup)
        .expect(200);
    }

    return collected;
  }

  beforeAll(async () => {
    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    })
      .overrideProvider(GoogleMapsService)
      .useValue(mapsStub)
      .overrideProvider(RealtimeGateway)
      .useValue(realtimeMock)
      .overrideProvider(PushService)
      .useValue(pushStub)
      .compile();

    app = moduleFixture.createNestApplication<NestExpressApplication>();
    prisma = moduleFixture.get(PrismaService);
    dispatchService = moduleFixture.get(DispatchService);
    financeLedgerService = moduleFixture.get(FinanceLedgerService);
    await app.init();

    const dbRows = await prisma.$queryRaw<Array<{ db: string }>>`SELECT current_database() AS db`;
    expect(dbRows[0]?.db).toMatch(/(e2e|test)/i);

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
        name: 'Dono Farmacia Ops A',
        email: companyAEmail,
        phone: '33999001101',
        document: companyADocument,
        legalName: 'Farmacia Ops A Ltda',
        tradeName: 'Farmacia Ops A',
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
        complement: 'Loja A',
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
        name: 'Dono Farmacia Ops B',
        email: companyBEmail,
        phone: '33999001102',
        document: companyBDocument,
        legalName: 'Farmacia Ops B Ltda',
        tradeName: 'Farmacia Ops B',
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
    companyBToken = loginB.body.accessToken as string;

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

    const regD1 = await request(server)
      .post('/auth/register/driver')
      .send({
        name: 'Motoboy Ops 1',
        email: driver1Email,
        phone: driver1Phone,
        cpf: driver1Cpf,
        birthDate: '1991-04-12',
        pixKey: driver1Email,
        pixKeyType: 'EMAIL',
        hasCnpj: false,
        password,
      })
      .expect(201);
    driver1Id = regD1.body.driverId as string;

    await request(server)
      .patch(`/admin/drivers/${driver1Id}/approve`)
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(200);

    const loginD1 = await request(server)
      .post('/auth/login')
      .send({ email: driver1Email, password })
      .expect(200);
    driver1Token = loginD1.body.accessToken as string;

    const regD2 = await request(server)
      .post('/auth/register/driver')
      .send({
        name: 'Motoboy Ops 2',
        email: driver2Email,
        phone: driver2Phone,
        cpf: driver2Cpf,
        birthDate: '1992-08-20',
        pixKey: driver2Email,
        pixKeyType: 'EMAIL',
        hasCnpj: false,
        password,
      })
      .expect(201);
    driver2Id = regD2.body.driverId as string;

    await request(server)
      .patch(`/admin/drivers/${driver2Id}/approve`)
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(200);

    const loginD2 = await request(server)
      .post('/auth/login')
      .send({ email: driver2Email, password })
      .expect(200);
    driver2Token = loginD2.body.accessToken as string;

    const stRes = await request(server)
      .post('/admin/service-types')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ code: serviceTypeCode, name: 'Motoboy Partner Ops E2E' })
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
        driverPunishmentEnabled: false,
      })
      .expect(200);

    await request(server)
      .put(`/admin/drivers/${driver1Id}/service-types`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ serviceTypeIds: [serviceTypeId] })
      .expect(200);

    await request(server)
      .put(`/admin/drivers/${driver2Id}/service-types`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ serviceTypeIds: [serviceTypeId] })
      .expect(200);

    await setDriverAvailability(driver1Token, 'UNAVAILABLE');
    await setDriverAvailability(driver2Token, 'UNAVAILABLE');

    const kA = await request(server)
      .post(`/admin/companies/${companyAId}/partner-keys`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        name: 'Inovafarma Ops A',
        partnerSystem: 'INOVAFARMA',
        scopes: ['deliveries:create', 'deliveries:read', 'deliveries:cancel'],
        defaultServiceTypeId: serviceTypeId,
        rateLimitPerMinute: 300,
      })
      .expect(201);
    companyAKey = kA.body.apiKey as string;

    const kB = await request(server)
      .post(`/admin/companies/${companyBId}/partner-keys`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        name: 'Inovafarma Ops B',
        partnerSystem: 'INOVAFARMA',
        scopes: ['deliveries:create', 'deliveries:read', 'deliveries:cancel'],
        defaultServiceTypeId: serviceTypeId,
        rateLimitPerMinute: 300,
      })
      .expect(201);
    companyBKey = kB.body.apiKey as string;
  });

  afterAll(async () => {
    try {
      try {
        await religarTaxas();
        const companyIds = [companyAId, companyBId].filter(Boolean);
        const driverIds = [driver1Id, driver2Id].filter(Boolean);
        const driverEmails = [driver1Email, driver2Email];

        if (companyIds.length > 0) {
          await prisma.invoiceStatusHistory.deleteMany({
            where: { invoice: { companyId: { in: companyIds } } },
          });
          await prisma.invoicePixCharge.deleteMany({
            where: { invoice: { companyId: { in: companyIds } } },
          });
          await prisma.invoicePaymentNotice.deleteMany({
            where: { invoice: { companyId: { in: companyIds } } },
          });
          await prisma.partnerDeliveryLink.deleteMany({
            where: { companyId: { in: companyIds } },
          });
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
          await prisma.invoice.deleteMany({ where: { companyId: { in: companyIds } } });
          await prisma.companyCustomer.deleteMany({ where: { companyId: { in: companyIds } } });
          await prisma.partnerApiKey.deleteMany({ where: { companyId: { in: companyIds } } });
          await prisma.administrativeAudit.deleteMany({
            where: { entityType: 'COMPANY', entityId: { in: companyIds } },
          });
        }

        if (driverIds.length > 0) {
          await prisma.driverPunishment.deleteMany({ where: { driverId: { in: driverIds } } });
        }

        await prisma.withdrawalRequestStatusHistory.deleteMany({
          where: { withdrawalRequest: { wallet: { driver: { user: { email: { in: driverEmails } } } } } },
        });
        await prisma.withdrawalRequest.deleteMany({
          where: { wallet: { driver: { user: { email: { in: driverEmails } } } } },
        });
        await prisma.walletTransaction.deleteMany({
          where: { wallet: { driver: { user: { email: { in: driverEmails } } } } },
        });
        await prisma.wallet.deleteMany({
          where: { driver: { user: { email: { in: driverEmails } } } },
        });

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
          where: { driver: { user: { email: { in: driverEmails } } } },
        });
        await prisma.driverPresenceLog.deleteMany({
          where: { driver: { user: { email: { in: driverEmails } } } },
        });
        await prisma.driver.deleteMany({ where: { user: { email: { in: driverEmails } } } });
        await prisma.user.deleteMany({
          where: { email: { in: [companyAEmail, companyBEmail, driver1Email, driver2Email] } },
        });
      } finally {
        await restaurarPlatformSettings().catch(() => undefined);
      }
    } finally {
      await app?.close();
    }
  });

  beforeEach(() => {
    resetExternalStubs();
  });

  afterEach(async () => {
    jest.restoreAllMocks();
    const companyIds = [companyAId, companyBId].filter(Boolean);
    const active = await prisma.delivery.findMany({
      where: {
        companyId: { in: companyIds },
        status: { in: ['SCHEDULED', 'AWAITING_DRIVER', 'ACCEPTED', 'COLLECTED', 'DELIVERED', 'FAILED'] },
      },
      select: { id: true },
    });
    for (const { id } of active) {
      await releaseDelivery(id);
    }
    const driverIds = [driver1Id, driver2Id].filter(Boolean);
    if (driverIds.length > 0) {
      await prisma.driverPunishment.deleteMany({ where: { driverId: { in: driverIds } } });
    }
    if (driver1Token) await setDriverAvailability(driver1Token, 'UNAVAILABLE');
    if (driver2Token) await setDriverAvailability(driver2Token, 'UNAVAILABLE');
  });

  describe('Cenário A — Modo A até conclusão', () => {
    it('cria entrega com destino conhecido, usa PricingService, despacha, aceita, coleta e conclui como COMPLETED', async () => {
      await setDriverAvailability(driver1Token, 'AVAILABLE');
      const extId = `OPS-A-${uniqueSuffix}`;
      const dropoff = makeDropoff(1);

      const created = await request(app.getHttpServer())
        .post('/partner/v1/deliveries')
        .set('Authorization', `Bearer ${companyAKey}`)
        .set('Idempotency-Key', `idem-ops-a-${uniqueSuffix}`)
        .send({
          externalOrderId: extId,
          destinationKnownAtCreation: true,
          dropoffAddress: dropoff,
          recipientName: 'Carlos Modo A',
          recipientPhone: '33999111222',
          customerPaymentMethod: 'CARD',
        })
        .expect(201);

      const deliveryId = created.body.id as string;
      expect(created.body).toMatchObject({
        id: deliveryId,
        externalOrderId: extId,
        status: 'AWAITING_DRIVER',
        destinationKnownAtCreation: true,
        pricingStatus: 'CALCULATED',
        distanceKm: 5,
        totalValue: 12.5,
      });

      expect(mapsStub.getDistance).toHaveBeenCalledTimes(1);
      expect(mapsStub.confirmPartnerAddress).toHaveBeenCalledTimes(1);

      const dbBefore = await prisma.delivery.findUniqueOrThrow({
        where: { id: deliveryId },
        include: { partnerDeliveryLink: true, addresses: true },
      });
      expect(dbBefore.paymentMethod).toBe('BILLED');
      expect(dbBefore.integrationId).toBeNull();
      expect(dbBefore.externalOrderId).toBeNull();
      expect(Number(dbBefore.totalValue)).toBe(12.5);
      expect(Number(dbBefore.driverValue)).toBe(10);
      expect(Number(dbBefore.platformValue)).toBe(2.5);
      expect(dbBefore.partnerDeliveryLink).toMatchObject({
        companyId: companyAId,
        partnerSystem: 'INOVAFARMA',
        externalOrderId: extId,
      });
      const dbDropoff = dbBefore.addresses.find((address) => address.type === 'DROPOFF');
      expect(Number(dbDropoff?.lat)).toBe(defaultDropoffCoord.lat);
      expect(Number(dbDropoff?.lng)).toBe(defaultDropoffCoord.lng);

      const offer = await pendingOfferFor(deliveryId);
      expect(offer.driverId).toBe(driver1Id);
      expect(realtimeMock.emitToDriver).toHaveBeenCalledWith(
        driver1Id,
        'delivery:offer',
        expect.objectContaining({ deliveryId, offerId: offer.id }),
      );
      expect(pushStub.sendToDriver).toHaveBeenCalledWith(
        driver1Id,
        expect.objectContaining({ kind: 'offer' }),
      );

      await request(app.getHttpServer())
        .patch(`/delivery-offers/${offer.id}/accept`)
        .set('Authorization', `Bearer ${driver1Token}`)
        .expect(200);

      await request(app.getHttpServer())
        .patch(`/deliveries/${deliveryId}/collect`)
        .set('Authorization', `Bearer ${driver1Token}`)
        .expect(200);

      const delivered = await request(app.getHttpServer())
        .patch(`/deliveries/${deliveryId}/deliver`)
        .set('Authorization', `Bearer ${driver1Token}`)
        .send({})
        .expect(200);
      expect(delivered.body.status).toBe('COMPLETED');

      const dbAfter = await prisma.delivery.findUniqueOrThrow({
        where: { id: deliveryId },
        include: { statusHistory: { orderBy: { changedAt: 'asc' } } },
      });
      expect(dbAfter.status).toBe('COMPLETED');
      expect(dbAfter.statusHistory.map((h) => h.toStatus)).toEqual([
        'AWAITING_DRIVER',
        'ACCEPTED',
        'COLLECTED',
        'DELIVERED',
        'COMPLETED',
      ]);

      const partnerById = await request(app.getHttpServer())
        .get(`/partner/v1/deliveries/${deliveryId}`)
        .set('Authorization', `Bearer ${companyAKey}`)
        .expect(200);
      expect(partnerById.body.status).toBe('COMPLETED');
      expect(partnerById.body.driverValue).toBeUndefined();

      const partnerByExt = await request(app.getHttpServer())
        .get(`/partner/v1/deliveries/by-external-id/${extId}`)
        .set('Authorization', `Bearer ${companyAKey}`)
        .expect(200);
      expect(partnerByExt.body.status).toBe('COMPLETED');
    });
  });

  describe('Cenário B — Repasse financeiro ao motoboy', () => {
    it('gera um único repasse e incremento no saldo bloqueado em duas primeiras conclusões concorrentes e no replay', async () => {
      await setDriverAvailability(driver1Token, 'AVAILABLE');

      const walletBefore = await prisma.wallet.findUnique({ where: { driverId: driver1Id } });
      const blockedBefore = walletBefore ? Number(walletBefore.cachedBlockedBalance) : 0;

      const { deliveryId } = await collectPartnerDelivery({
        apiKey: companyAKey,
        externalOrderId: `OPS-B1-${uniqueSuffix}`,
        driverToken: driver1Token,
      });
      const where = { relatedDeliveryId: deliveryId };
      expect(await prisma.delivery.findUniqueOrThrow({ where: { id: deliveryId } })).toMatchObject({
        status: 'COLLECTED',
      });
      expect(await prisma.walletTransaction.count({ where })).toBe(0);

      const deliver = () =>
        request(app.getHttpServer())
          .patch(`/deliveries/${deliveryId}/deliver`)
          .set('Authorization', `Bearer ${driver1Token}`)
          .send({});
      const firstCompletions = await Promise.all([deliver(), deliver()]);
      for (const response of firstCompletions) {
        expect(response.status).toBe(200);
        expect(response.body).toMatchObject({ id: deliveryId, status: 'COMPLETED' });
      }

      const txs = await prisma.walletTransaction.findMany({ where });
      expect(txs).toHaveLength(1);
      expect(txs[0]).toMatchObject({
        type: 'CREDIT_REPASSE',
        status: 'PENDING',
        relatedDeliveryId: deliveryId,
        idempotencyKey: `driver-repasse:${deliveryId}`,
      });
      expect(Number(txs[0]!.amount)).toBe(10);

      const walletAfter = await prisma.wallet.findUniqueOrThrow({ where: { driverId: driver1Id } });
      expect(Number(walletAfter.cachedBlockedBalance)).toBe(blockedBefore + 10);

      const walletApiRes = await request(app.getHttpServer())
        .get('/driver/wallet')
        .set('Authorization', `Bearer ${driver1Token}`)
        .expect(200);
      expect(walletApiRes.body.blockedBalance).toBe(blockedBefore + 10);
      expect(
        (walletApiRes.body.transactions as Array<{ relatedDelivery: { id: string } | null }>).some(
          (item) => item.relatedDelivery?.id === deliveryId,
        ),
      ).toBe(true);

      // Repetição concorrente do endpoint de entrega não duplica repasse.
      const replays = await Promise.all([deliver(), deliver()]);
      expect(replays.map((res) => res.status)).toEqual([200, 200]);

      // Chamada direta ao ledger com a mesma idempotencyKey é barrada por P2002.
      let ledgerConflict: unknown;
      try {
        await prisma.$transaction((tx) =>
          financeLedgerService.creditDriverRepasse(tx, {
            id: deliveryId,
            driverId: driver1Id,
            driverValue: 10,
          }),
        );
      } catch (error) {
        ledgerConflict = error;
      }
      expect(ledgerConflict).toBeInstanceOf(Prisma.PrismaClientKnownRequestError);
      expect((ledgerConflict as Prisma.PrismaClientKnownRequestError).code).toBe('P2002');

      const txsAfterReplay = await prisma.walletTransaction.findMany({ where });
      expect(txsAfterReplay).toHaveLength(1);
      const walletFinal = await prisma.wallet.findUniqueOrThrow({ where: { driverId: driver1Id } });
      expect(Number(walletFinal.cachedBlockedBalance)).toBe(blockedBefore + 10);
    });

    it('respeita regra SALARIED sem gerar crédito na carteira e atribuindo 100% do valor à plataforma', async () => {
      await request(app.getHttpServer())
        .patch(`/admin/drivers/${driver2Id}/compensation`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ compensation: 'SALARIED' })
        .expect(200);

      try {
        await setDriverAvailability(driver2Token, 'AVAILABLE');
        const { deliveryId } = await completePartnerDelivery({
          apiKey: companyAKey,
          externalOrderId: `OPS-B2-${uniqueSuffix}`,
          driverToken: driver2Token,
        });

        const delivery = await prisma.delivery.findUniqueOrThrow({ where: { id: deliveryId } });
        expect(Number(delivery.totalValue)).toBe(12.5);
        expect(Number(delivery.driverValue)).toBe(0);
        expect(Number(delivery.platformValue)).toBe(12.5);
        expect(
          await prisma.walletTransaction.count({ where: { relatedDeliveryId: deliveryId } }),
        ).toBe(0);
      } finally {
        await setDriverAvailability(driver2Token, 'UNAVAILABLE');
        await request(app.getHttpServer())
          .patch(`/admin/drivers/${driver2Id}/compensation`)
          .set('Authorization', `Bearer ${adminToken}`)
          .send({ compensation: 'PER_DELIVERY' })
          .expect(200);
      }
    });
  });

  describe('Cenário C — Faturamento da empresa (InvoiceService)', () => {
    it('inclui entregas COMPLETED/BILLED da empresa correta na fatura, exclui inelegíveis e impede faturamento duplicado', async () => {
      await setDriverAvailability(driver1Token, 'AVAILABLE');

      // 1. Entrega elegível na Empresa B
      const { deliveryId: completedB } = await completePartnerDelivery({
        apiKey: companyBKey,
        externalOrderId: `OPS-C-OK-${uniqueSuffix}`,
        driverToken: driver1Token,
      });

      // 2. Entrega cancelada na Empresa B (não elegível)
      await setDriverAvailability(driver1Token, 'UNAVAILABLE');
      const cancelledRes = await request(app.getHttpServer())
        .post('/partner/v1/deliveries')
        .set('Authorization', `Bearer ${companyBKey}`)
        .send({
          externalOrderId: `OPS-C-CANC-${uniqueSuffix}`,
          destinationKnownAtCreation: true,
          dropoffAddress: makeDropoff(32),
        })
        .expect(201);
      const cancelledB = cancelledRes.body.id as string;
      await request(app.getHttpServer())
        .post(`/partner/v1/deliveries/${cancelledB}/cancel`)
        .set('Authorization', `Bearer ${companyBKey}`)
        .send({ reason: 'Teste exclusão fatura' })
        .expect(200);

      // 3. Entrega em andamento ACCEPTED na Empresa B (não elegível)
      await setDriverAvailability(driver1Token, 'AVAILABLE');
      const inProgressRes = await request(app.getHttpServer())
        .post('/partner/v1/deliveries')
        .set('Authorization', `Bearer ${companyBKey}`)
        .send({
          externalOrderId: `OPS-C-OPEN-${uniqueSuffix}`,
          destinationKnownAtCreation: true,
          dropoffAddress: makeDropoff(33),
        })
        .expect(201);
      const inProgressB = inProgressRes.body.id as string;
      const inProgressOffer = await pendingOfferFor(inProgressB);
      await request(app.getHttpServer())
        .patch(`/delivery-offers/${inProgressOffer.id}/accept`)
        .set('Authorization', `Bearer ${driver1Token}`)
        .expect(200);

      // 4. Entrega concluída de OUTRA empresa (Empresa A) não pode vazar para Empresa B.
      const { deliveryId: completedOtherCompany } = await completePartnerDelivery({
        apiKey: companyAKey,
        externalOrderId: `OPS-C-OTHER-${uniqueSuffix}`,
        driverToken: driver1Token,
      });

      const candidatesRes = await request(app.getHttpServer())
        .get(`/admin/financial/invoices/manual/candidates?companyId=${companyBId}`)
        .set('Authorization', `Bearer ${adminToken}`)
        .expect(200);
      const candidateIds = (candidatesRes.body as Array<{ id: string }>).map((item) => item.id);
      expect(candidateIds).toEqual([completedB]);

      await prisma.company.update({
        where: { id: companyBId },
        data: { invoiceClosingMode: 'MANUAL' },
      });

      const closeRes = await request(app.getHttpServer())
        .post('/admin/financial/invoices/close')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ companyId: companyBId })
        .expect(201);

      const invoiceId = closeRes.body.id as string;
      expect(closeRes.body).toMatchObject({
        id: invoiceId,
        companyId: companyBId,
        status: 'PENDING',
        totalValue: 12.5,
        driverValueSum: 10,
        platformValueSum: 2.5,
        deliveryCount: 1,
      });

      const dbCompleted = await prisma.delivery.findUniqueOrThrow({ where: { id: completedB } });
      const dbCancelled = await prisma.delivery.findUniqueOrThrow({ where: { id: cancelledB } });
      const dbOpen = await prisma.delivery.findUniqueOrThrow({ where: { id: inProgressB } });
      const dbOther = await prisma.delivery.findUniqueOrThrow({
        where: { id: completedOtherCompany },
      });
      expect(dbCompleted.invoiceId).toBe(invoiceId);
      expect(dbCancelled.invoiceId).toBeNull();
      expect(dbOpen.invoiceId).toBeNull();
      expect(dbOther.invoiceId).toBeNull();

      // Impede faturamento duplicado no fechamento e na seleção manual.
      await request(app.getHttpServer())
        .post('/admin/financial/invoices/close')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ companyId: companyBId })
        .expect(409);

      const today = dateInSaoPaulo(new Date());
      await request(app.getHttpServer())
        .post('/admin/financial/invoices/manual')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({
          companyId: companyBId,
          deliveryIds: [completedB],
          issueDate: today,
          dueDate: today,
        })
        .expect(409);

      // Isolamento entre empresas e sanitização da Partner API.
      await request(app.getHttpServer())
        .get(`/company/invoices/${invoiceId}`)
        .set('Authorization', `Bearer ${companyBToken}`)
        .expect(200);
      await request(app.getHttpServer())
        .get(`/company/invoices/${invoiceId}`)
        .set('Authorization', `Bearer ${companyAToken}`)
        .expect(403);

      const partnerView = await request(app.getHttpServer())
        .get(`/partner/v1/deliveries/${completedB}`)
        .set('Authorization', `Bearer ${companyBKey}`)
        .expect(200);
      expect(partnerView.body.invoice).toBeUndefined();
      expect(partnerView.body.invoiceId).toBeUndefined();
    });
  });

  describe('Cenário D — Entrega com devolução (requiresReturn)', () => {
    it('transita COLLECTED -> DELIVERED com cashToReturn, exige proximidade no retorno e gera repasse com returnValue', async () => {
      await setDriverAvailability(driver1Token, 'AVAILABLE');

      const created = await request(app.getHttpServer())
        .post('/partner/v1/deliveries')
        .set('Authorization', `Bearer ${companyAKey}`)
        .send({
          externalOrderId: `OPS-D-${uniqueSuffix}`,
          destinationKnownAtCreation: true,
          dropoffAddress: makeDropoff(40),
          requiresReturn: true,
          customerPaymentMethod: 'CASH',
        })
        .expect(201);
      const deliveryId = created.body.id as string;
      expect(created.body).toMatchObject({
        requiresReturn: true,
        returnValue: 3,
        totalValue: 15.5,
      });

      const offer = await pendingOfferFor(deliveryId);
      await request(app.getHttpServer())
        .patch(`/delivery-offers/${offer.id}/accept`)
        .set('Authorization', `Bearer ${driver1Token}`)
        .expect(200);
      await request(app.getHttpServer())
        .patch(`/deliveries/${deliveryId}/collect`)
        .set('Authorization', `Bearer ${driver1Token}`)
        .expect(200);

      const delivered = await request(app.getHttpServer())
        .patch(`/deliveries/${deliveryId}/deliver`)
        .set('Authorization', `Bearer ${driver1Token}`)
        .send({ cashToReturn: 47.5 })
        .expect(200);
      expect(delivered.body.status).toBe('DELIVERED');
      expect(delivered.body.cashToReturn).toBe(47.5);
      expect(
        await prisma.walletTransaction.count({ where: { relatedDeliveryId: deliveryId } }),
      ).toBe(0);

      // Fora do raio da loja é recusado; dentro do raio conclui.
      await request(app.getHttpServer())
        .patch(`/deliveries/${deliveryId}/complete-return`)
        .set('Authorization', `Bearer ${driver1Token}`)
        .send(farFromPickup)
        .expect(409);

      const completed = await request(app.getHttpServer())
        .patch(`/deliveries/${deliveryId}/complete-return`)
        .set('Authorization', `Bearer ${driver1Token}`)
        .send(nearPickup)
        .expect(200);
      expect(completed.body.deliveries[0].status).toBe('COMPLETED');

      const dbDelivery = await prisma.delivery.findUniqueOrThrow({
        where: { id: deliveryId },
        include: { statusHistory: { orderBy: { changedAt: 'asc' } } },
      });
      expect(dbDelivery.status).toBe('COMPLETED');
      expect(Number(dbDelivery.cashToReturn)).toBe(47.5);
      expect(Number(dbDelivery.returnValue)).toBe(3);
      expect(Number(dbDelivery.totalValue)).toBe(15.5);
      expect(Number(dbDelivery.driverValue)).toBe(13);
      expect(Number(dbDelivery.platformValue)).toBe(2.5);
      expect(dbDelivery.statusHistory.map((h) => h.toStatus)).toEqual([
        'AWAITING_DRIVER',
        'ACCEPTED',
        'COLLECTED',
        'DELIVERED',
        'COMPLETED',
      ]);

      // Repetir complete-return é idempotente e mantém 1 único repasse de 13,00.
      await request(app.getHttpServer())
        .patch(`/deliveries/${deliveryId}/complete-return`)
        .set('Authorization', `Bearer ${driver1Token}`)
        .send(nearPickup)
        .expect(200);

      const repasses = await prisma.walletTransaction.findMany({
        where: { relatedDeliveryId: deliveryId, type: 'CREDIT_REPASSE' },
      });
      expect(repasses).toHaveLength(1);
      expect(Number(repasses[0]!.amount)).toBe(13);
      expect(repasses[0]!.status).toBe('PENDING');
    });
  });

  describe('Cenário E — Falha e devolução (FAILED -> complete-return)', () => {
    it('registra falha após coleta, soma retorno ao repasse e conclui na devolução à loja', async () => {
      await setDriverAvailability(driver1Token, 'AVAILABLE');

      const created = await request(app.getHttpServer())
        .post('/partner/v1/deliveries')
        .set('Authorization', `Bearer ${companyAKey}`)
        .send({
          externalOrderId: `OPS-E-${uniqueSuffix}`,
          destinationKnownAtCreation: true,
          dropoffAddress: makeDropoff(50),
          requiresReturn: false,
        })
        .expect(201);
      const deliveryId = created.body.id as string;

      const offer = await pendingOfferFor(deliveryId);
      await request(app.getHttpServer())
        .patch(`/delivery-offers/${offer.id}/accept`)
        .set('Authorization', `Bearer ${driver1Token}`)
        .expect(200);
      await request(app.getHttpServer())
        .patch(`/deliveries/${deliveryId}/collect`)
        .set('Authorization', `Bearer ${driver1Token}`)
        .expect(200);

      const failed = await request(app.getHttpServer())
        .patch(`/deliveries/${deliveryId}/fail`)
        .set('Authorization', `Bearer ${driver1Token}`)
        .send({
          reason: 'RECIPIENT_ABSENT',
          note: 'Destinatário ausente no endereço',
          lat: defaultDropoffCoord.lat,
          lng: defaultDropoffCoord.lng,
          accuracy: 8,
        })
        .expect(200);
      expect(failed.body).toMatchObject({
        status: 'FAILED',
        requiresReturn: true,
        returnValue: 3,
        totalValue: 15.5,
        driverValue: 13,
        platformValue: 2.5,
      });
      expect(
        await prisma.walletTransaction.count({ where: { relatedDeliveryId: deliveryId } }),
      ).toBe(0);

      const completed = await request(app.getHttpServer())
        .patch(`/deliveries/${deliveryId}/complete-return`)
        .set('Authorization', `Bearer ${driver1Token}`)
        .send(nearPickup)
        .expect(200);
      expect(completed.body.deliveries[0].status).toBe('COMPLETED');

      const dbDelivery = await prisma.delivery.findUniqueOrThrow({
        where: { id: deliveryId },
        include: { statusHistory: { orderBy: { changedAt: 'asc' } } },
      });
      expect(dbDelivery.statusHistory.map((h) => h.toStatus)).toEqual([
        'AWAITING_DRIVER',
        'ACCEPTED',
        'COLLECTED',
        'FAILED',
        'COMPLETED',
      ]);

      const repasses = await prisma.walletTransaction.findMany({
        where: { relatedDeliveryId: deliveryId, type: 'CREDIT_REPASSE' },
      });
      expect(repasses).toHaveLength(1);
      expect(Number(repasses[0]!.amount)).toBe(13);

      const partnerDetail = await request(app.getHttpServer())
        .get(`/partner/v1/deliveries/${deliveryId}`)
        .set('Authorization', `Bearer ${companyAKey}`)
        .expect(200);
      expect(partnerDetail.body).toMatchObject({
        status: 'COMPLETED',
        totalValue: 15.5,
        returnValue: 3,
      });
    });
  });

  describe('Cenário F — Recusa e redistribuição', () => {
    it('redistribui oferta após recusa do primeiro motoboy e impede múltiplas ofertas aceitas', async () => {
      await setDriverAvailability(driver1Token, 'AVAILABLE');
      await setDriverAvailability(driver2Token, 'AVAILABLE');

      const created = await request(app.getHttpServer())
        .post('/partner/v1/deliveries')
        .set('Authorization', `Bearer ${companyAKey}`)
        .send({
          externalOrderId: `OPS-F-${uniqueSuffix}`,
          destinationKnownAtCreation: true,
          dropoffAddress: makeDropoff(60),
        })
        .expect(201);
      const deliveryId = created.body.id as string;

      const firstOffer = await pendingOfferFor(deliveryId);
      const firstDriver =
        firstOffer.driverId === driver1Id
          ? { id: driver1Id, token: driver1Token }
          : { id: driver2Id, token: driver2Token };
      const secondDriver =
        firstDriver.id === driver1Id
          ? { id: driver2Id, token: driver2Token }
          : { id: driver1Id, token: driver1Token };

      await request(app.getHttpServer())
        .patch(`/delivery-offers/${firstOffer.id}/decline`)
        .set('Authorization', `Bearer ${firstDriver.token}`)
        .expect(200);

      const declinedOffer = await prisma.deliveryOffer.findUniqueOrThrow({
        where: { id: firstOffer.id },
      });
      expect(declinedOffer.response).toBe('DECLINED');

      const deliveryAfterDecline = await prisma.delivery.findUniqueOrThrow({
        where: { id: deliveryId },
      });
      expect(deliveryAfterDecline.driverId).toBeNull();
      expect(deliveryAfterDecline.status).toBe('AWAITING_DRIVER');

      const secondOffer = await pendingOfferFor(deliveryId);
      expect(secondOffer.id).not.toBe(firstOffer.id);
      expect(secondOffer.driverId).toBe(secondDriver.id);

      await request(app.getHttpServer())
        .patch(`/delivery-offers/${secondOffer.id}/accept`)
        .set('Authorization', `Bearer ${secondDriver.token}`)
        .expect(200);

      // Primeiro motoboy não pode aceitar a oferta recusada nem ficar com o pedido.
      await request(app.getHttpServer())
        .patch(`/delivery-offers/${firstOffer.id}/accept`)
        .set('Authorization', `Bearer ${firstDriver.token}`)
        .expect(409);

      const finalDelivery = await prisma.delivery.findUniqueOrThrow({ where: { id: deliveryId } });
      expect(finalDelivery.status).toBe('ACCEPTED');
      expect(finalDelivery.driverId).toBe(secondDriver.id);

      const acceptedOffers = await prisma.deliveryOffer.count({
        where: { deliveryId, response: 'ACCEPTED' },
      });
      expect(acceptedOffers).toBe(1);
    });
  });

  describe('Cenário G — Retorno à fila antes da coleta', () => {
    it('devolve pedido ACCEPTED à fila, redistribui ao segundo motoboy e bloqueia retorno após coleta', async () => {
      await setDriverAvailability(driver1Token, 'AVAILABLE');
      await setDriverAvailability(driver2Token, 'UNAVAILABLE');

      const created = await request(app.getHttpServer())
        .post('/partner/v1/deliveries')
        .set('Authorization', `Bearer ${companyAKey}`)
        .send({
          externalOrderId: `OPS-G-${uniqueSuffix}`,
          destinationKnownAtCreation: true,
          dropoffAddress: makeDropoff(70),
        })
        .expect(201);
      const deliveryId = created.body.id as string;

      const offer1 = await pendingOfferFor(deliveryId);
      expect(offer1.driverId).toBe(driver1Id);

      await request(app.getHttpServer())
        .patch(`/delivery-offers/${offer1.id}/accept`)
        .set('Authorization', `Bearer ${driver1Token}`)
        .expect(200);

      await setDriverAvailability(driver2Token, 'AVAILABLE');

      const returned = await request(app.getHttpServer())
        .patch(`/deliveries/${deliveryId}/return-to-queue`)
        .set('Authorization', `Bearer ${driver1Token}`)
        .send({ reason: 'Problema mecânico antes da coleta' })
        .expect(200);
      expect(returned.body.returnedCount).toBe(1);

      expect(
        await prisma.deliveryOffer.count({
          where: { deliveryId, driverId: driver1Id, response: 'PENDING' },
        }),
      ).toBe(0);

      const historyEntry = await prisma.deliveryStatusHistory.findFirstOrThrow({
        where: { deliveryId, fromStatus: 'ACCEPTED', toStatus: 'AWAITING_DRIVER' },
      });
      expect(historyEntry.note).toContain('Problema mecânico antes da coleta');

      const offer2 = await pendingOfferFor(deliveryId);
      expect(offer2.id).not.toBe(offer1.id);
      expect(offer2.driverId).toBe(driver2Id);

      await request(app.getHttpServer())
        .patch(`/delivery-offers/${offer2.id}/accept`)
        .set('Authorization', `Bearer ${driver2Token}`)
        .expect(200);

      await request(app.getHttpServer())
        .patch(`/deliveries/${deliveryId}/collect`)
        .set('Authorization', `Bearer ${driver1Token}`)
        .expect(403);

      await request(app.getHttpServer())
        .patch(`/deliveries/${deliveryId}/collect`)
        .set('Authorization', `Bearer ${driver2Token}`)
        .expect(200);

      await request(app.getHttpServer())
        .patch(`/deliveries/${deliveryId}/return-to-queue`)
        .set('Authorization', `Bearer ${driver2Token}`)
        .send({ reason: 'Tentativa pós-coleta proibida' })
        .expect(409);
    });
  });

  describe('Cenário H — Entrega agendada (SCHEDULED -> ativação controlada -> despacho)', () => {
    it('nasce SCHEDULED sem despacho antecipado e ativa normalmente para oferta e aceite', async () => {
      await setDriverAvailability(driver1Token, 'AVAILABLE');
      const scheduledAt = new Date(Date.now() + 2 * 60 * 60 * 1000).toISOString();

      const created = await request(app.getHttpServer())
        .post('/partner/v1/deliveries')
        .set('Authorization', `Bearer ${companyAKey}`)
        .send({
          externalOrderId: `OPS-H-${uniqueSuffix}`,
          destinationKnownAtCreation: true,
          dropoffAddress: makeDropoff(80),
          scheduledAt,
        })
        .expect(201);

      const deliveryId = created.body.id as string;
      expect(created.body.status).toBe('SCHEDULED');
      expect(await prisma.deliveryOffer.count({ where: { deliveryId } })).toBe(0);
      expect(realtimeMock.emitToDriver).not.toHaveBeenCalledWith(
        driver1Id,
        'delivery:offer',
        expect.anything(),
      );

      await dispatchService.handleScheduledActivation(deliveryId);

      const activated = await prisma.delivery.findUniqueOrThrow({
        where: { id: deliveryId },
        include: { statusHistory: { orderBy: { changedAt: 'asc' } } },
      });
      expect(activated.status).toBe('AWAITING_DRIVER');
      expect(activated.statusHistory.map((h) => h.toStatus)).toEqual([
        'SCHEDULED',
        'AWAITING_DRIVER',
      ]);

      const offer = await pendingOfferFor(deliveryId);
      expect(offer.driverId).toBe(driver1Id);
      expect(realtimeMock.emitToDriver).toHaveBeenCalledWith(
        driver1Id,
        'delivery:offer',
        expect.objectContaining({ deliveryId, offerId: offer.id }),
      );

      await request(app.getHttpServer())
        .patch(`/delivery-offers/${offer.id}/accept`)
        .set('Authorization', `Bearer ${driver1Token}`)
        .expect(200);

      // Reexecutar a ativação agendada após aceite é no-op seguro.
      await dispatchService.handleScheduledActivation(deliveryId);

      const finalDelivery = await prisma.delivery.findUniqueOrThrow({ where: { id: deliveryId } });
      expect(finalDelivery.status).toBe('ACCEPTED');
      expect(finalDelivery.driverId).toBe(driver1Id);
      expect(await prisma.deliveryOffer.count({ where: { deliveryId } })).toBe(1);
    });
  });
});
