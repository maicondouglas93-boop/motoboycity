import { JwtService } from '@nestjs/jwt';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { Test, type TestingModule } from '@nestjs/testing';
import { createHash } from 'node:crypto';
import request from 'supertest';
import { AppModule } from './../src/app.module';
import { credentialFingerprint } from './../src/auth/credential-fingerprint';
import { configureApiHttp } from './../src/common/configure-api-http';
import { SANDBOX_ENVIRONMENT_HEADER } from './../src/common/runtime-environment';
import { resolveTrustProxy } from './../src/common/trust-proxy';
import {
  GoogleMapsNoRouteError,
  GoogleMapsService,
  GoogleMapsTimeoutError,
} from './../src/maps/google-maps.service';
import { PARTNER_API_REDIS } from './../src/partner-api/partner-api.constants';
import {
  SANDBOX_COMPANY_SEED,
  SANDBOX_PRICING_TABLE_SEED,
  SANDBOX_SEED_CONFIRMATION_TOKEN,
  SANDBOX_SERVICE_TYPE_SEED,
  runSandboxSeed,
} from './../src/partner-api/sandbox/sandbox-seed';
import { generatePartnerApiKey } from './../src/partner-api/services/partner-api-keys.service';
import { PrismaService } from './../src/prisma/prisma.service';
import { PushService } from './../src/push/push.service';
import { RealtimeGateway } from './../src/realtime/realtime.gateway';
import { WebPushService } from './../src/web-push/web-push.service';

const describeSandbox = process.env['APP_ENVIRONMENT'] === 'sandbox' ? describe : describe.skip;

const FORBIDDEN_ENV_KEYS_TO_BLANK = [
  'GOOGLE_MAPS_SANDBOX_API_KEY',
  'GOOGLE_MAPS_API_KEY',
  'REDIS_URL',
  'ASAAS_API_KEY',
  'FIREBASE_PRIVATE_KEY',
  'WEB_PUSH_PRIVATE_KEY',
  'AIQFOME_CLIENT_SECRET',
  'STORE_ASAAS_ENCRYPTION_KEY',
] as const;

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

function makeAddress(n: number) {
  return {
    street: `Rua Haddock Lobo`,
    number: String(100 + n),
    complement: `Loja ${n}`,
    city: 'São Paulo',
    state: 'SP',
    zip: '01414000',
    referenceNote: `Ref Sandbox ${n}`,
  };
}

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

function assertDisposableLocalDatabaseUrl(databaseUrl: string | undefined, variable: string): void {
  if (!databaseUrl) {
    throw new Error(`${variable} ausente na suíte E2E do Sandbox.`);
  }
  const parsed = new URL(databaseUrl);
  if (
    !['127.0.0.1', 'localhost'].includes(parsed.hostname) ||
    !/(e2e|test)/i.test(parsed.pathname)
  ) {
    throw new Error(`Recusado: ${variable} precisa apontar para um banco local e2e/test descartável.`);
  }
}

function createDistanceBarrier(expectedArrivals: number): {
  waitAtMaps: () => Promise<{ distanceKm: number; durationMinutes: number }>;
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
      return { distanceKm: 5, durationMinutes: 14 };
    },
  };
}

describeSandbox('Partner API Sandbox E2E (PostgreSQL 17 descartável, sem Redis)', () => {
  const uniqueSuffix = Date.now();
  const savedEnv = new Map<string, string | undefined>();

  let app: NestExpressApplication;
  let prisma: PrismaService;
  let googleMapsService: GoogleMapsService;
  let pushService: PushService;
  let webPushService: WebPushService;
  let realtimeGateway: RealtimeGateway;
  let partnerApiRedis: unknown;

  let fetchSpy: jest.SpyInstance;
  let pushSpy: jest.SpyInstance;
  let webPushSpy: jest.SpyInstance;
  let realtimeServerToSpy: jest.SpyInstance;

  let systemUserId: string;
  let companyAId: string;
  let companyBId: string;
  let regionId: string;
  let serviceTypeId: string;

  let sandboxKeyId: string;
  let sandboxKey: string;
  let outroSystemKey: string;
  let companyBKey: string;
  let readOnlyKey: string;
  let quotesOnlyKey: string;
  let rateLimitKey: string;
  let revokedKey: string;
  let expiredKey: string;
  let prodPrefixedStoredKey: string;

  beforeAll(async () => {
    if (process.env['APP_ENVIRONMENT'] !== 'sandbox') {
      throw new Error('Recusado: esta suíte exige APP_ENVIRONMENT=sandbox.');
    }
    assertDisposableLocalDatabaseUrl(process.env['DATABASE_URL'], 'DATABASE_URL');
    assertDisposableLocalDatabaseUrl(process.env['DIRECT_URL'], 'DIRECT_URL');

    for (const key of [
      ...FORBIDDEN_ENV_KEYS_TO_BLANK,
      'APP_ENVIRONMENT',
      'PARTNER_AUTH_FAIL_LIMIT',
      'SANDBOX_E2E_API_KEY',
    ]) {
      savedEnv.set(key, process.env[key]);
    }

    // Impede fallback silencioso de ConfigModule para eventual .env local.
    for (const key of FORBIDDEN_ENV_KEYS_TO_BLANK) {
      process.env[key] = '';
    }

    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    app = moduleFixture.createNestApplication<NestExpressApplication>();
    configureApiHttp(app);
    await app.listen(0, '127.0.0.1');

    prisma = moduleFixture.get(PrismaService);
    googleMapsService = moduleFixture.get(GoogleMapsService);
    pushService = moduleFixture.get(PushService);
    webPushService = moduleFixture.get(WebPushService);
    realtimeGateway = moduleFixture.get(RealtimeGateway);
    partnerApiRedis = moduleFixture.get(PARTNER_API_REDIS);

    fetchSpy = jest
      .spyOn(globalThis, 'fetch')
      .mockRejectedValue(new Error('EXTERNAL_HTTP_FORBIDDEN_IN_SANDBOX_E2E'));
    pushSpy = jest.spyOn(pushService, 'sendToDriver');
    webPushSpy = jest.spyOn(webPushService, 'enviar');
    const gatewayServer = (
      realtimeGateway as unknown as { server: { to: (room: string) => unknown } }
    ).server;
    realtimeServerToSpy = jest.spyOn(gatewayServer, 'to');

    const providedSeedKey = process.env['SANDBOX_E2E_API_KEY']?.trim() ?? '';
    if (providedSeedKey) {
      sandboxKey = providedSeedKey;
    } else {
      const seeded = await runSandboxSeed(prisma, {
        ...process.env,
        APP_ENVIRONMENT: 'sandbox',
        SANDBOX_SEED_CONFIRM: SANDBOX_SEED_CONFIRMATION_TOKEN,
        SANDBOX_ROTATE_KEY: 'true',
        SANDBOX_SEED_ALLOW_OTHER_COMPANIES: 'true',
      });
      if (!seeded.rawApiKey) {
        throw new Error('runSandboxSeed não retornou rawApiKey na execução standalone.');
      }
      sandboxKey = seeded.rawApiKey;
    }

    const companyA = await prisma.company.findUniqueOrThrow({
      where: { document: SANDBOX_COMPANY_SEED.document },
      select: { id: true, tradeName: true, regionId: true, approvedByUserId: true },
    });
    expect(companyA.tradeName).toBe(SANDBOX_COMPANY_SEED.tradeName);
    companyAId = companyA.id;
    regionId = companyA.regionId!;
    systemUserId = companyA.approvedByUserId!;

    const serviceType = await prisma.serviceType.findUniqueOrThrow({
      where: { code: SANDBOX_SERVICE_TYPE_SEED.code },
      select: { id: true },
    });
    serviceTypeId = serviceType.id;

    const seededKeyRow = await prisma.partnerApiKey.findFirstOrThrow({
      where: {
        companyId: companyAId,
        keyHash: createHash('sha256').update(sandboxKey, 'utf8').digest('hex'),
        status: 'ACTIVE',
      },
      select: { id: true, keyPrefix: true },
    });
    sandboxKeyId = seededKeyRow.id;
    expect(seededKeyRow.keyPrefix.startsWith('mbc_test_')).toBe(true);

    const companyB = await prisma.company.upsert({
      where: { document: '99999999000200' },
      update: {
        tradeName: 'Empresa B Sandbox E2E — NÃO OPERACIONAL',
        legalName: 'Empresa B Sandbox E2E — NÃO OPERACIONAL Ltda',
        status: 'ACTIVE',
        regionId,
        invoiceClosingMode: 'MANUAL',
      },
      create: {
        tradeName: 'Empresa B Sandbox E2E — NÃO OPERACIONAL',
        legalName: 'Empresa B Sandbox E2E — NÃO OPERACIONAL Ltda',
        document: '99999999000200',
        status: 'ACTIVE',
        regionId,
        invoiceClosingMode: 'MANUAL',
        approvedByUserId: systemUserId,
        approvedAt: new Date(),
      },
      select: { id: true },
    });
    companyBId = companyB.id;

    const existingBPrimary = await prisma.companyAddress.findFirst({
      where: { companyId: companyBId, isPrimary: true },
      select: { id: true },
    });
    if (!existingBPrimary) {
      await prisma.companyAddress.create({
        data: {
          companyId: companyBId,
          label: 'Coleta Empresa B Sandbox',
          street: 'Rua Augusta',
          number: '500',
          city: 'São Paulo',
          state: 'SP',
          zip: '01305000',
          lat: -23.5535,
          lng: -46.6542,
          isPrimary: true,
        },
      });
    }

    const genOutro = generatePartnerApiKey({ APP_ENVIRONMENT: 'sandbox' });
    outroSystemKey = genOutro.rawKey;
    await prisma.partnerApiKey.create({
      data: {
        companyId: companyAId,
        name: `Outro ERP Sandbox ${uniqueSuffix}`,
        partnerSystem: 'OUTRO_ERP',
        keyPrefix: genOutro.keyPrefix,
        keyHash: genOutro.keyHash,
        scopes: ['deliveries:create', 'deliveries:read', 'deliveries:cancel'],
        defaultServiceTypeId: serviceTypeId,
        rateLimitPerMinute: 300,
        status: 'ACTIVE',
        createdByUserId: systemUserId,
      },
    });

    const genCompanyB = generatePartnerApiKey({ APP_ENVIRONMENT: 'sandbox' });
    companyBKey = genCompanyB.rawKey;
    await prisma.partnerApiKey.create({
      data: {
        companyId: companyBId,
        name: `Empresa B Sandbox ${uniqueSuffix}`,
        partnerSystem: 'SANDBOX_ERP',
        keyPrefix: genCompanyB.keyPrefix,
        keyHash: genCompanyB.keyHash,
        scopes: ['deliveries:create', 'deliveries:read', 'deliveries:cancel'],
        defaultServiceTypeId: serviceTypeId,
        rateLimitPerMinute: 300,
        status: 'ACTIVE',
        createdByUserId: systemUserId,
      },
    });

    const genReadOnly = generatePartnerApiKey({ APP_ENVIRONMENT: 'sandbox' });
    readOnlyKey = genReadOnly.rawKey;
    await prisma.partnerApiKey.create({
      data: {
        companyId: companyAId,
        name: `Somente Leitura Sandbox ${uniqueSuffix}`,
        partnerSystem: 'SANDBOX_ERP',
        keyPrefix: genReadOnly.keyPrefix,
        keyHash: genReadOnly.keyHash,
        scopes: ['deliveries:read'],
        defaultServiceTypeId: serviceTypeId,
        rateLimitPerMinute: 300,
        status: 'ACTIVE',
        createdByUserId: systemUserId,
      },
    });

    const genQuotesOnly = generatePartnerApiKey({ APP_ENVIRONMENT: 'sandbox' });
    quotesOnlyKey = genQuotesOnly.rawKey;
    await prisma.partnerApiKey.create({
      data: {
        companyId: companyAId,
        name: `Somente Quotes Sandbox ${uniqueSuffix}`,
        partnerSystem: 'SANDBOX_ERP',
        keyPrefix: genQuotesOnly.keyPrefix,
        keyHash: genQuotesOnly.keyHash,
        scopes: ['quotes:read'],
        defaultServiceTypeId: serviceTypeId,
        rateLimitPerMinute: 300,
        status: 'ACTIVE',
        createdByUserId: systemUserId,
      },
    });

    const genRateLimit = generatePartnerApiKey({ APP_ENVIRONMENT: 'sandbox' });
    rateLimitKey = genRateLimit.rawKey;
    await prisma.partnerApiKey.create({
      data: {
        companyId: companyAId,
        name: `Rate Limit 3/min Sandbox ${uniqueSuffix}`,
        partnerSystem: 'SANDBOX_ERP',
        keyPrefix: genRateLimit.keyPrefix,
        keyHash: genRateLimit.keyHash,
        scopes: ['deliveries:read'],
        defaultServiceTypeId: serviceTypeId,
        rateLimitPerMinute: 3,
        status: 'ACTIVE',
        createdByUserId: systemUserId,
      },
    });

    const genRevoked = generatePartnerApiKey({ APP_ENVIRONMENT: 'sandbox' });
    revokedKey = genRevoked.rawKey;
    await prisma.partnerApiKey.create({
      data: {
        companyId: companyAId,
        name: `Revogada Sandbox ${uniqueSuffix}`,
        partnerSystem: 'SANDBOX_ERP',
        keyPrefix: genRevoked.keyPrefix,
        keyHash: genRevoked.keyHash,
        scopes: ['deliveries:read'],
        defaultServiceTypeId: serviceTypeId,
        status: 'REVOKED',
        revokedAt: new Date(),
        revocationReason: 'Teste E2E revogada',
        createdByUserId: systemUserId,
      },
    });

    const genExpired = generatePartnerApiKey({ APP_ENVIRONMENT: 'sandbox' });
    expiredKey = genExpired.rawKey;
    await prisma.partnerApiKey.create({
      data: {
        companyId: companyAId,
        name: `Expirada Sandbox ${uniqueSuffix}`,
        partnerSystem: 'SANDBOX_ERP',
        keyPrefix: genExpired.keyPrefix,
        keyHash: genExpired.keyHash,
        scopes: ['deliveries:read'],
        defaultServiceTypeId: serviceTypeId,
        status: 'ACTIVE',
        expiresAt: new Date(Date.now() - 60_000),
        createdByUserId: systemUserId,
      },
    });

    const genProdPrefix = generatePartnerApiKey({ APP_ENVIRONMENT: 'production' });
    prodPrefixedStoredKey = genProdPrefix.rawKey;
    await prisma.partnerApiKey.create({
      data: {
        companyId: companyAId,
        name: `Prefixo Producao Bloqueado ${uniqueSuffix}`,
        partnerSystem: 'SANDBOX_ERP',
        keyPrefix: genProdPrefix.keyPrefix,
        keyHash: genProdPrefix.keyHash,
        scopes: ['deliveries:read'],
        defaultServiceTypeId: serviceTypeId,
        status: 'ACTIVE',
        createdByUserId: systemUserId,
      },
    });
  });

  afterAll(async () => {
    try {
      await app?.close();
    } finally {
      jest.restoreAllMocks();
      for (const [key, value] of savedEnv.entries()) {
        if (value === undefined) {
          delete process.env[key];
        } else {
          process.env[key] = value;
        }
      }
    }
  });

  it('1. inicializa em modo Sandbox sem Redis e responde /health e /health/ready', async () => {
    expect(partnerApiRedis).toBeNull();

    const healthRes = await request(app.getHttpServer()).get('/health').expect(200);
    expect(healthRes.body).toEqual({ status: 'ok', environment: 'sandbox' });
    expect(healthRes.headers[SANDBOX_ENVIRONMENT_HEADER.toLowerCase()]).toBe('sandbox');

    const readyRes = await request(app.getHttpServer()).get('/health/ready').expect(200);
    expect(readyRes.body).toEqual({
      status: 'ready',
      checks: { postgres: 'ok', redis: 'disabled' },
    });
    expect(readyRes.headers[SANDBOX_ENVIRONMENT_HEADER.toLowerCase()]).toBe('sandbox');
  });

  it('2. autentica /partner/v1/me, valida escopos, rejeita chave de produção no Sandbox e chave Sandbox em produção', async () => {
    const server = app.getHttpServer();

    const meBearer = await request(server)
      .get('/partner/v1/me')
      .set('Authorization', `Bearer ${sandboxKey}`)
      .expect(200);

    expect(meBearer.headers[SANDBOX_ENVIRONMENT_HEADER.toLowerCase()]).toBe('sandbox');
    expect(meBearer.headers['x-request-id']).toBeDefined();
    expect(meBearer.headers['x-ratelimit-limit']).toBe('60');
    expect(meBearer.body).toEqual({
      apiKeyId: sandboxKeyId,
      keyPrefix: sandboxKey.slice(0, 17),
      company: {
        id: companyAId,
        tradeName: SANDBOX_COMPANY_SEED.tradeName,
      },
      partnerSystem: 'SANDBOX_ERP',
      scopes: ['deliveries:create', 'deliveries:read', 'deliveries:cancel'],
      defaultServiceTypeId: serviceTypeId,
      rateLimitPerMinute: 60,
    });
    expect(meBearer.body.keyPrefix.startsWith('mbc_test_')).toBe(true);
    assertSanitizedPayload(meBearer.body, [sandboxKey]);

    const meHeader = await request(server)
      .get('/partner/v1/me')
      .set('X-API-Key', sandboxKey)
      .expect(200);
    expect(meHeader.body.apiKeyId).toBe(sandboxKeyId);

    // Ausência de chave
    const missing = await request(server).get('/partner/v1/me').expect(401);
    expect(missing.body.error.code).toBe('UNAUTHORIZED');

    // Authorization malformado não cai silenciosamente em X-API-Key
    await request(server)
      .get('/partner/v1/me')
      .set('Authorization', 'Basic Zm9vOmJhcg==')
      .set('X-API-Key', sandboxKey)
      .expect(401);

    // Chave adulterada / inexistente
    const tampered = `${sandboxKey.slice(0, -1)}${sandboxKey.endsWith('0') ? '1' : '0'}`;
    await request(server)
      .get('/partner/v1/me')
      .set('Authorization', `Bearer ${tampered}`)
      .expect(401);

    // Chave com prefixo de produção rejeitada no Sandbox (mesmo salva no banco)
    const prodFakeKey = `mbc_live_${'a'.repeat(8)}_${'b'.repeat(64)}`;
    await request(server)
      .get('/partner/v1/me')
      .set('Authorization', `Bearer ${prodFakeKey}`)
      .expect(401);

    const prodStoredRejected = await request(server)
      .get('/partner/v1/me')
      .set('Authorization', `Bearer ${prodPrefixedStoredKey}`)
      .expect(401);
    expect(prodStoredRejected.body.error.code).toBe('UNAUTHORIZED');

    // Chave Sandbox (mbc_test_) rejeitada quando runtime está em produção
    try {
      process.env['APP_ENVIRONMENT'] = 'production';
      const sandboxInProd = await request(server)
        .get('/partner/v1/me')
        .set('Authorization', `Bearer ${sandboxKey}`)
        .expect(401);
      expect(sandboxInProd.body.error.code).toBe('UNAUTHORIZED');
    } finally {
      process.env['APP_ENVIRONMENT'] = 'sandbox';
    }

    // Validação de escopos
    const deniedMe = await request(server)
      .get('/partner/v1/me')
      .set('Authorization', `Bearer ${quotesOnlyKey}`)
      .expect(403);
    expect(deniedMe.body.error.code).toBe('INSUFFICIENT_SCOPE');

    await request(server)
      .get('/partner/v1/me')
      .set('Authorization', `Bearer ${readOnlyKey}`)
      .expect(200);
    await request(server)
      .get('/partner/v1/deliveries')
      .set('Authorization', `Bearer ${readOnlyKey}`)
      .expect(200);

    const deniedCreate = await request(server)
      .post('/partner/v1/deliveries')
      .set('Authorization', `Bearer ${readOnlyKey}`)
      .send({
        externalOrderId: `SCOPE-DENY-${uniqueSuffix}`,
        destinationKnownAtCreation: false,
        referenceAddress: makeAddress(1),
      })
      .expect(403);
    expect(deniedCreate.body.error.code).toBe('INSUFFICIENT_SCOPE');

    const deniedCancel = await request(server)
      .post('/partner/v1/deliveries/00000000-0000-4000-8000-000000000001/cancel')
      .set('Authorization', `Bearer ${readOnlyKey}`)
      .send({ reason: 'Sem escopo' })
      .expect(403);
    expect(deniedCancel.body.error.code).toBe('INSUFFICIENT_SCOPE');

    // Chave revogada e chave expirada
    await request(server)
      .get('/partner/v1/me')
      .set('Authorization', `Bearer ${revokedKey}`)
      .expect(401);
    await request(server)
      .get('/partner/v1/me')
      .set('Authorization', `Bearer ${expiredKey}`)
      .expect(401);

    // Empresa suspensa -> 403 COMPANY_NOT_ACTIVE
    await prisma.company.update({ where: { id: companyAId }, data: { status: 'SUSPENDED' } });
    try {
      const suspended = await request(server)
        .get('/partner/v1/me')
        .set('Authorization', `Bearer ${sandboxKey}`)
        .expect(403);
      expect(suspended.body.error.code).toBe('COMPANY_NOT_ACTIVE');
    } finally {
      await prisma.company.update({ where: { id: companyAId }, data: { status: 'ACTIVE' } });
    }
  });

  it('3. exercita os endpoints de entregas no Modo B (sem Google Maps), agendamento e cancelamento', async () => {
    const server = app.getHttpServer();
    const extId = `SBX-MODOB-${uniqueSuffix}`;
    const refAddress = makeAddress(2);

    const created = await request(server)
      .post('/partner/v1/deliveries')
      .set('Authorization', `Bearer ${sandboxKey}`)
      .send({
        externalOrderId: extId,
        destinationKnownAtCreation: false,
        referenceAddress: refAddress,
        recipientName: 'Paciente Modo B',
        recipientPhone: '11999990001',
        driverNote: 'Confirmar endereço na chegada',
        customerPaymentMethod: 'PIX',
        requiresReturn: false,
      })
      .expect(201);

    expect(created.headers['x-idempotency-replayed']).toBe('false');
    const deliveryId = created.body.id as string;

    expect(created.body).toMatchObject({
      id: deliveryId,
      externalOrderId: extId,
      externalOrderNumber: extId,
      partnerSystem: 'SANDBOX_ERP',
      status: 'AWAITING_DRIVER',
      serviceTypeId,
      destinationKnownAtCreation: false,
      pricingStatus: 'PENDING_DELIVERY',
      distanceKm: null,
      totalValue: null,
      returnValue: null,
      surchargeValue: null,
      paymentMethod: 'BILLED',
      requiresReturn: false,
      recipientName: 'Paciente Modo B',
      recipientPhone: '11999990001',
      driverNote: 'Confirmar endereço na chegada',
      customerPaymentMethod: 'PIX',
      driver: null,
      pickupAddress: {
        street: 'Avenida Paulista',
        number: '1000',
        city: 'São Paulo',
        state: 'SP',
        zip: '01310100',
      },
      dropoffAddress: refAddress,
    });
    assertSanitizedPayload(created.body, [sandboxKey, '-23.561414', '-46.6558819']);

    const listRes = await request(server)
      .get('/partner/v1/deliveries')
      .query({ externalOrderId: extId, status: 'AWAITING_DRIVER', page: 1, pageSize: 20 })
      .set('Authorization', `Bearer ${sandboxKey}`)
      .expect(200);
    expect(listRes.body.total).toBe(1);
    expect(listRes.body.items[0]).toMatchObject({
      id: deliveryId,
      externalOrderId: extId,
      status: 'AWAITING_DRIVER',
      pricingStatus: 'PENDING_DELIVERY',
    });
    assertSanitizedPayload(listRes.body, [sandboxKey]);

    const byExtRes = await request(server)
      .get(`/partner/v1/deliveries/by-external-id/${extId}`)
      .set('Authorization', `Bearer ${sandboxKey}`)
      .expect(200);
    expect(byExtRes.body.id).toBe(deliveryId);
    assertSanitizedPayload(byExtRes.body, [sandboxKey]);

    const byIdRes = await request(server)
      .get(`/partner/v1/deliveries/${deliveryId}`)
      .set('Authorization', `Bearer ${sandboxKey}`)
      .expect(200);
    expect(byIdRes.body.id).toBe(deliveryId);
    assertSanitizedPayload(byIdRes.body, [sandboxKey]);

    const cancelled = await request(server)
      .post(`/partner/v1/deliveries/${deliveryId}/cancel`)
      .set('Authorization', `Bearer ${sandboxKey}`)
      .send({ reason: 'Pedido cancelado no ERP Sandbox' })
      .expect(200);
    expect(cancelled.body.status).toBe('CANCELLED');

    const cancelledAgain = await request(server)
      .post(`/partner/v1/deliveries/${deliveryId}/cancel`)
      .set('Authorization', `Bearer ${sandboxKey}`)
      .send({})
      .expect(200);
    expect(cancelledAgain.body.status).toBe('CANCELLED');

    // Entrega agendada (SCHEDULED) + cancelamento
    const schedExt = `SBX-SCHED-${uniqueSuffix}`;
    const scheduled = await request(server)
      .post('/partner/v1/deliveries')
      .set('Authorization', `Bearer ${sandboxKey}`)
      .send({
        externalOrderId: schedExt,
        destinationKnownAtCreation: false,
        referenceAddress: makeAddress(3),
        scheduledAt: '2099-05-01T15:00:00.000Z',
      })
      .expect(201);
    expect(scheduled.body.status).toBe('SCHEDULED');

    const cancelScheduled = await request(server)
      .post(`/partner/v1/deliveries/${scheduled.body.id as string}/cancel`)
      .set('Authorization', `Bearer ${sandboxKey}`)
      .send({ reason: 'Cancelamento agendada Sandbox' })
      .expect(200);
    expect(cancelScheduled.body.status).toBe('CANCELLED');
  });

  it('4. Modo A: bloqueia uso de GOOGLE_MAPS_API_KEY sem GOOGLE_MAPS_SANDBOX_API_KEY e valida fluxo completo com stub controlado', async () => {
    const server = app.getHttpServer();

    // A1: Mesmo com GOOGLE_MAPS_API_KEY presente, Sandbox exige GOOGLE_MAPS_SANDBOX_API_KEY e não chama rede externa
    const extNoKey = `SBX-MODOA-NOKEY-${uniqueSuffix}`;
    process.env['GOOGLE_MAPS_API_KEY'] = 'dummy-prod-key-must-never-be-used';
    try {
      const noKeyRes = await request(server)
        .post('/partner/v1/deliveries')
        .set('Authorization', `Bearer ${sandboxKey}`)
        .send({
          externalOrderId: extNoKey,
          destinationKnownAtCreation: true,
          dropoffAddress: makeAddress(10),
        })
        .expect(500);
      expect(noKeyRes.body.error.code).toBe('INTERNAL_ERROR');
      expect(fetchSpy).not.toHaveBeenCalled();
      expect(
        await prisma.partnerDeliveryLink.findFirst({
          where: { companyId: companyAId, partnerSystem: 'SANDBOX_ERP', externalOrderId: extNoKey },
        }),
      ).toBeNull();
    } finally {
      process.env['GOOGLE_MAPS_API_KEY'] = '';
    }

    // A2: Comportamento de Modo A sob stub controlado em memória (sem credencial real nem rede externa)
    const getDistanceSpy = jest
      .spyOn(googleMapsService, 'getDistance')
      .mockResolvedValue({ distanceKm: 5, durationMinutes: 14 });
    const confirmAddressSpy = jest
      .spyOn(googleMapsService, 'confirmPartnerAddress')
      .mockResolvedValue({
        routeDestination: { lat: -23.565, lng: -46.652 },
        dropoffCoordinate: { lat: -23.565, lng: -46.652 },
        precisao: 'ROOFTOP',
      });

    try {
      // Base 10 + 2 * (5 - 3) = 14 (sem retorno)
      const modeANoRet = await request(server)
        .post('/partner/v1/deliveries')
        .set('Authorization', `Bearer ${sandboxKey}`)
        .send({
          externalOrderId: `SBX-MODOA-OK-${uniqueSuffix}`,
          destinationKnownAtCreation: true,
          dropoffAddress: makeAddress(11),
          requiresReturn: false,
        })
        .expect(201);
      expect(modeANoRet.body).toMatchObject({
        destinationKnownAtCreation: true,
        pricingStatus: 'CALCULATED',
        distanceKm: 5,
        totalValue: 14,
        returnValue: null,
        status: 'AWAITING_DRIVER',
      });
      expect(getDistanceSpy).toHaveBeenCalledTimes(1);
      expect(confirmAddressSpy).toHaveBeenCalledTimes(1);

      // Com retorno: 14 + returnFee (5) = 19
      const modeAWithRet = await request(server)
        .post('/partner/v1/deliveries')
        .set('Authorization', `Bearer ${sandboxKey}`)
        .send({
          externalOrderId: `SBX-MODOA-RET-${uniqueSuffix}`,
          destinationKnownAtCreation: true,
          dropoffAddress: makeAddress(12),
          requiresReturn: true,
        })
        .expect(201);
      expect(modeAWithRet.body).toMatchObject({
        pricingStatus: 'CALCULATED',
        distanceKm: 5,
        totalValue: 14 + SANDBOX_PRICING_TABLE_SEED.returnFee,
        returnValue: SANDBOX_PRICING_TABLE_SEED.returnFee,
      });

      // Rota inválida -> 422 UNROUTABLE_ADDRESS
      const extNoRoute = `SBX-MODOA-NOROUTE-${uniqueSuffix}`;
      getDistanceSpy.mockRejectedValueOnce(new GoogleMapsNoRouteError());
      const noRouteRes = await request(server)
        .post('/partner/v1/deliveries')
        .set('Authorization', `Bearer ${sandboxKey}`)
        .send({
          externalOrderId: extNoRoute,
          destinationKnownAtCreation: true,
          dropoffAddress: makeAddress(13),
        })
        .expect(422);
      expect(noRouteRes.body.error.code).toBe('UNROUTABLE_ADDRESS');

      // Timeout Maps -> 503 MAPS_UNAVAILABLE
      const extTimeout = `SBX-MODOA-TIMEOUT-${uniqueSuffix}`;
      getDistanceSpy.mockRejectedValueOnce(new GoogleMapsTimeoutError());
      const timeoutRes = await request(server)
        .post('/partner/v1/deliveries')
        .set('Authorization', `Bearer ${sandboxKey}`)
        .send({
          externalOrderId: extTimeout,
          destinationKnownAtCreation: true,
          dropoffAddress: makeAddress(14),
        })
        .expect(503);
      expect(timeoutRes.body.error.code).toBe('MAPS_UNAVAILABLE');
      expect(timeoutRes.body.error.retryable).toBe(true);

      expect(
        await prisma.partnerDeliveryLink.findMany({
          where: {
            companyId: companyAId,
            externalOrderId: { in: [extNoRoute, extTimeout] },
          },
        }),
      ).toHaveLength(0);
    } finally {
      getDistanceSpy.mockRestore();
      confirmAddressSpy.mockRestore();
    }
  });

  it('cota o Modo A sem criar corrida e confirma pelo preço reservado após mudar a tarifa', async () => {
    const server = app.getHttpServer();
    const payload = {
      externalOrderId: `SBX-QUOTE-${uniqueSuffix}`,
      dropoffAddress: makeAddress(35),
      requiresReturn: true,
    };
    const confirmAddressSpy = jest
      .spyOn(googleMapsService, 'confirmPartnerAddress')
      .mockResolvedValue({
        routeDestination: { lat: -23.565, lng: -46.652 },
        dropoffCoordinate: { lat: -23.565, lng: -46.652 },
        precisao: 'ROOFTOP',
      });
    const distanceSpy = jest.spyOn(googleMapsService, 'getDistance').mockResolvedValue({
      distanceKm: 5,
      durationMinutes: 14,
    });
    const table = await prisma.pricingTable.findFirstOrThrow({
      where: { regionId, serviceTypeId, companyId: null, active: true },
    });

    try {
      await request(server)
        .post('/partner/v1/quotes')
        .set('Authorization', `Bearer ${readOnlyKey}`)
        .send(payload)
        .expect(403);
      const quoted = await request(server)
        .post('/partner/v1/quotes')
        .set('Authorization', `Bearer ${quotesOnlyKey}`)
        .send(payload)
        .expect('Cache-Control', 'no-store')
        .expect(200);
      expect(quoted.body).toMatchObject({
        externalOrderId: payload.externalOrderId,
        serviceTypeId,
        currency: 'BRL',
        distanceKm: 5,
        totalValue: 19,
        returnValue: 5,
      });
      assertSanitizedPayload(quoted.body, [quotesOnlyKey, '-23.565', '-46.652']);
      expect(Date.parse(quoted.body.expiresAt) - Date.now()).toBeGreaterThan(14 * 60 * 1000);
      expect(
        await prisma.delivery.count({
          where: { companyId: companyAId, externalOrderNumber: payload.externalOrderId },
        }),
      ).toBe(0);
      expect(
        await prisma.partnerDeliveryLink.count({
          where: { companyId: companyAId, externalOrderId: payload.externalOrderId },
        }),
      ).toBe(0);

      const confirm = (key: string, body: object) =>
        request(server)
          .post('/partner/v1/deliveries')
          .set('Authorization', `Bearer ${key}`)
          .set('Idempotency-Key', payload.externalOrderId)
          .send(body);
      const body = { ...payload, serviceTypeId, quoteToken: quoted.body.quoteToken as string };
      await confirm(quotesOnlyKey, body).expect(403);
      for (const key of [companyBKey, outroSystemKey]) {
        const rejected = await confirm(key, body).expect(422);
        expect(rejected.body.error.code).toBe('INVALID_QUOTE');
      }
      const changed = await confirm(sandboxKey, { ...body, requiresReturn: false }).expect(422);
      expect(changed.body.error.code).toBe('INVALID_QUOTE');
      const tamperedToken = body.quoteToken.replace(
        /^q1\.(.)/,
        (_, first: string) => `q1.${first === 'A' ? 'B' : 'A'}`,
      );
      const tampered = await confirm(sandboxKey, { ...body, quoteToken: tamperedToken }).expect(
        422,
      );
      expect(tampered.body.error.code).toBe('INVALID_QUOTE');

      await prisma.pricingTable.update({
        where: { id: table.id },
        data: { baseFee: 50, returnFee: 8 },
      });
      const created = await confirm(sandboxKey, body).expect(201);
      expect(created.body).toMatchObject({ totalValue: 19, returnValue: 5, distanceKm: 5 });
      const saved = await prisma.delivery.findUniqueOrThrow({ where: { id: created.body.id } });
      expect(Number(saved.totalValue)).toBe(19);
      expect(Number(saved.driverValue) + Number(saved.platformValue)).toBe(19);
      expect(confirmAddressSpy).toHaveBeenCalledTimes(1);
      expect(distanceSpy).toHaveBeenCalledTimes(1);

      const clock = jest.spyOn(Date, 'now').mockReturnValue(Date.parse(quoted.body.expiresAt));
      try {
        const replay = await confirm(sandboxKey, body)
          .expect('X-Idempotency-Replayed', 'true')
          .expect(200);
        expect(replay.body.id).toBe(created.body.id);
      } finally {
        clock.mockRestore();
      }
    } finally {
      await prisma.pricingTable.update({
        where: { id: table.id },
        data: { baseFee: table.baseFee, returnFee: table.returnFee },
      });
      distanceSpy.mockRestore();
      confirmAddressSpy.mockRestore();
    }
  });

  it('cota e confirma rua sem número mapeado (Av. Antônio Florêncio Alvim, 900) preservando DROPOFF sem coordenadas', async () => {
    const server = app.getHttpServer();
    const payload = {
      externalOrderId: `SBX-QUOTE-STREET-${uniqueSuffix}`,
      dropoffAddress: {
        street: 'Avenida Antônio Florêncio Alvim',
        number: '900',
        city: 'LAJINHA',
        state: 'MG',
        zip: '36980000',
      },
      requiresReturn: false,
    };
    const streetPoint = { lat: -20.1544, lng: -41.6255 };
    const confirmAddressSpy = jest
      .spyOn(googleMapsService, 'confirmPartnerAddress')
      .mockResolvedValue({
        routeDestination: streetPoint,
        dropoffCoordinate: null,
        precisao: 'GEOMETRIC_CENTER',
      });
    const distanceSpy = jest.spyOn(googleMapsService, 'getDistance').mockResolvedValue({
      distanceKm: 4,
      durationMinutes: 12,
    });
    try {
      const quoted = await request(server)
        .post('/partner/v1/quotes')
        .set('Authorization', `Bearer ${quotesOnlyKey}`)
        .send(payload)
        .expect(200);
      expect(quoted.body).toMatchObject({ distanceKm: 4, totalValue: 12 });

      const created = await request(server)
        .post('/partner/v1/deliveries')
        .set('Authorization', `Bearer ${sandboxKey}`)
        .send({ ...payload, serviceTypeId, quoteToken: quoted.body.quoteToken })
        .expect(201);
      expect(created.body).toMatchObject({
        pricingStatus: 'CALCULATED',
        distanceKm: 4,
        totalValue: 12,
      });

      const savedDropoff = await prisma.deliveryAddress.findFirstOrThrow({
        where: { deliveryId: created.body.id as string, type: 'DROPOFF' },
      });
      expect(savedDropoff.lat).toBeNull();
      expect(savedDropoff.lng).toBeNull();
    } finally {
      distanceSpy.mockRestore();
      confirmAddressSpy.mockRestore();
    }
  });

  it('rejeita uma cotação vencida antes da primeira criação', async () => {
    const server = app.getHttpServer();
    const payload = {
      externalOrderId: `SBX-QUOTE-EXP-${uniqueSuffix}`,
      dropoffAddress: makeAddress(36),
    };
    const confirmAddressSpy = jest
      .spyOn(googleMapsService, 'confirmPartnerAddress')
      .mockResolvedValue({
        routeDestination: { lat: -23.565, lng: -46.652 },
        dropoffCoordinate: { lat: -23.565, lng: -46.652 },
        precisao: 'ROOFTOP',
      });
    const distanceSpy = jest
      .spyOn(googleMapsService, 'getDistance')
      .mockResolvedValue({ distanceKm: 4, durationMinutes: 12 });
    try {
      const quoted = await request(server)
        .post('/partner/v1/quotes')
        .set('Authorization', `Bearer ${quotesOnlyKey}`)
        .send(payload)
        .expect(200);
      const clock = jest.spyOn(Date, 'now').mockReturnValue(Date.parse(quoted.body.expiresAt));
      try {
        const rejected = await request(server)
          .post('/partner/v1/deliveries')
          .set('Authorization', `Bearer ${sandboxKey}`)
          .send({ ...payload, serviceTypeId, quoteToken: quoted.body.quoteToken })
          .expect(422);
        expect(rejected.body.error).toMatchObject({ code: 'QUOTE_EXPIRED', retryable: false });
      } finally {
        clock.mockRestore();
      }
      expect(
        await prisma.partnerDeliveryLink.count({
          where: { companyId: companyAId, externalOrderId: payload.externalOrderId },
        }),
      ).toBe(0);
    } finally {
      distanceSpy.mockRestore();
      confirmAddressSpy.mockRestore();
    }
  });

  it('5. garante idempotência, rejeita conflitos (409) e converge em requisições concorrentes', async () => {
    const server = app.getHttpServer();
    const extId = `SBX-IDEM-${uniqueSuffix}`;
    const idemKey = `idem-sbx-${uniqueSuffix}`;
    const basePayload = {
      externalOrderId: extId,
      destinationKnownAtCreation: false,
      referenceAddress: makeAddress(20),
      recipientName: 'Carlos Idempotente',
      requiresReturn: false,
    };

    const first = await request(server)
      .post('/partner/v1/deliveries')
      .set('Authorization', `Bearer ${sandboxKey}`)
      .set('Idempotency-Key', idemKey)
      .send(basePayload)
      .expect(201);
    const deliveryId = first.body.id as string;
    expect(first.headers['x-idempotency-replayed']).toBe('false');

    const replayExt = await request(server)
      .post('/partner/v1/deliveries')
      .set('Authorization', `Bearer ${sandboxKey}`)
      .send({
        ...basePayload,
        externalOrderId: ` ${extId} `,
        recipientName: '  Carlos Idempotente  ',
      })
      .expect(200);
    expect(replayExt.headers['x-idempotency-replayed']).toBe('true');
    expect(replayExt.body.id).toBe(deliveryId);

    const replayKey = await request(server)
      .post('/partner/v1/deliveries')
      .set('Authorization', `Bearer ${sandboxKey}`)
      .set('Idempotency-Key', idemKey)
      .send(basePayload)
      .expect(200);
    expect(replayKey.headers['x-idempotency-replayed']).toBe('true');
    expect(replayKey.body.id).toBe(deliveryId);

    const extConflict = await request(server)
      .post('/partner/v1/deliveries')
      .set('Authorization', `Bearer ${sandboxKey}`)
      .send({ ...basePayload, urgent: true })
      .expect(409);
    expect(extConflict.body.error.code).toBe('EXTERNAL_ORDER_CONFLICT');

    const keyReused = await request(server)
      .post('/partner/v1/deliveries')
      .set('Authorization', `Bearer ${sandboxKey}`)
      .set('Idempotency-Key', idemKey)
      .send({ ...basePayload, externalOrderId: `${extId}-OUTRO` })
      .expect(409);
    expect(keyReused.body.error.code).toBe('IDEMPOTENCY_KEY_REUSED');

    // Concorrência real Modo B: 5 requisições paralelas idênticas
    const raceExtB = `SBX-RACE-B-${uniqueSuffix}`;
    const raceIdemB = `idem-race-b-${uniqueSuffix}`;
    const racePayloadB = {
      externalOrderId: raceExtB,
      destinationKnownAtCreation: false,
      referenceAddress: makeAddress(21),
    };
    const settledB = await Promise.allSettled(
      Array.from({ length: 5 }, () =>
        request(server)
          .post('/partner/v1/deliveries')
          .set('Authorization', `Bearer ${sandboxKey}`)
          .set('Idempotency-Key', raceIdemB)
          .send(racePayloadB),
      ),
    );
    expect(settledB.every((item) => item.status === 'fulfilled')).toBe(true);
    const resB = settledB.map((item) => (item as PromiseFulfilledResult<request.Response>).value);
    expect(resB.map((r) => r.status).sort((a, b) => a - b)).toEqual([200, 200, 200, 200, 201]);
    expect(new Set(resB.map((r) => r.body.id as string)).size).toBe(1);
    const linksB = await prisma.partnerDeliveryLink.findMany({
      where: { companyId: companyAId, partnerSystem: 'SANDBOX_ERP', externalOrderId: raceExtB },
    });
    expect(linksB).toHaveLength(1);

    // Concorrência real Modo A com barreira no stub GoogleMapsService
    const getDistanceSpy = jest.spyOn(googleMapsService, 'getDistance');
    const confirmAddressSpy = jest
      .spyOn(googleMapsService, 'confirmPartnerAddress')
      .mockResolvedValue({
        routeDestination: { lat: -23.565, lng: -46.652 },
        dropoffCoordinate: { lat: -23.565, lng: -46.652 },
        precisao: 'ROOFTOP',
      });
    try {
      const barrier3 = createDistanceBarrier(3);
      getDistanceSpy.mockImplementation(() => barrier3.waitAtMaps());
      const raceExtA = `SBX-RACE-A-${uniqueSuffix}`;
      const racePayloadA = {
        externalOrderId: raceExtA,
        destinationKnownAtCreation: true,
        dropoffAddress: makeAddress(22),
      };
      const settledA = await Promise.allSettled(
        Array.from({ length: 3 }, () =>
          request(server)
            .post('/partner/v1/deliveries')
            .set('Authorization', `Bearer ${sandboxKey}`)
            .send(racePayloadA),
        ),
      );
      const resA = settledA.map((item) => (item as PromiseFulfilledResult<request.Response>).value);
      expect(resA.map((r) => r.status).sort((a, b) => a - b)).toEqual([200, 200, 201]);
      expect(new Set(resA.map((r) => r.body.id as string)).size).toBe(1);
      expect(
        await prisma.partnerDeliveryLink.findMany({
          where: { companyId: companyAId, partnerSystem: 'SANDBOX_ERP', externalOrderId: raceExtA },
        }),
      ).toHaveLength(1);

      // Concorrência conflitante com mesma Idempotency-Key e externalOrderId distintos
      const barrier2 = createDistanceBarrier(2);
      getDistanceSpy.mockImplementation(() => barrier2.waitAtMaps());
      const raceConflictKey = `idem-race-conf-${uniqueSuffix}`;
      const settledConflict = await Promise.allSettled([
        request(server)
          .post('/partner/v1/deliveries')
          .set('Authorization', `Bearer ${sandboxKey}`)
          .set('Idempotency-Key', raceConflictKey)
          .send({
            externalOrderId: `SBX-RC-1-${uniqueSuffix}`,
            destinationKnownAtCreation: true,
            dropoffAddress: makeAddress(23),
          }),
        request(server)
          .post('/partner/v1/deliveries')
          .set('Authorization', `Bearer ${sandboxKey}`)
          .set('Idempotency-Key', raceConflictKey)
          .send({
            externalOrderId: `SBX-RC-2-${uniqueSuffix}`,
            destinationKnownAtCreation: true,
            dropoffAddress: makeAddress(23),
          }),
      ]);
      const resConf = settledConflict.map(
        (item) => (item as PromiseFulfilledResult<request.Response>).value,
      );
      expect(resConf.map((r) => r.status).sort((a, b) => a - b)).toEqual([201, 409]);
      expect(resConf.find((r) => r.status === 409)?.body.error.code).toBe('IDEMPOTENCY_KEY_REUSED');
    } finally {
      getDistanceSpy.mockRestore();
      confirmAddressSpy.mockRestore();
    }
  });

  it('6. isola entregas, consultas e cancelamentos por empresa e partnerSystem', async () => {
    const server = app.getHttpServer();
    const sharedExtId = `SBX-ISO-${uniqueSuffix}`;
    const sharedIdem = `idem-iso-${uniqueSuffix}`;

    const aSan = await request(server)
      .post('/partner/v1/deliveries')
      .set('Authorization', `Bearer ${sandboxKey}`)
      .set('Idempotency-Key', sharedIdem)
      .send({
        externalOrderId: sharedExtId,
        destinationKnownAtCreation: false,
        referenceAddress: makeAddress(30),
      })
      .expect(201);
    const aSanId = aSan.body.id as string;

    const aOutro = await request(server)
      .post('/partner/v1/deliveries')
      .set('Authorization', `Bearer ${outroSystemKey}`)
      .set('Idempotency-Key', sharedIdem)
      .send({
        externalOrderId: sharedExtId,
        destinationKnownAtCreation: false,
        referenceAddress: makeAddress(31),
      })
      .expect(201);
    const aOutroId = aOutro.body.id as string;

    const bSan = await request(server)
      .post('/partner/v1/deliveries')
      .set('Authorization', `Bearer ${companyBKey}`)
      .set('Idempotency-Key', sharedIdem)
      .send({
        externalOrderId: sharedExtId,
        destinationKnownAtCreation: false,
        referenceAddress: makeAddress(32),
      })
      .expect(201);
    const bSanId = bSan.body.id as string;

    expect(new Set([aSanId, aOutroId, bSanId]).size).toBe(3);

    const onlyOutroExt = `SBX-ONLY-OUTRO-${uniqueSuffix}`;
    const onlyOutro = await request(server)
      .post('/partner/v1/deliveries')
      .set('Authorization', `Bearer ${outroSystemKey}`)
      .send({
        externalOrderId: onlyOutroExt,
        destinationKnownAtCreation: false,
        referenceAddress: makeAddress(33),
      })
      .expect(201);
    const onlyOutroId = onlyOutro.body.id as string;

    // Consultas cruzadas retornam 404 DELIVERY_NOT_FOUND
    for (const url of [
      `/partner/v1/deliveries/${aOutroId}`,
      `/partner/v1/deliveries/${bSanId}`,
      `/partner/v1/deliveries/${onlyOutroId}`,
      `/partner/v1/deliveries/by-external-id/${onlyOutroExt}`,
    ]) {
      const res = await request(server)
        .get(url)
        .set('Authorization', `Bearer ${sandboxKey}`)
        .expect(404);
      expect(res.body.error.code).toBe('DELIVERY_NOT_FOUND');
    }

    // Cancelamento cruzado retorna 404 sem alterar estado
    for (const targetId of [aOutroId, bSanId]) {
      const res = await request(server)
        .post(`/partner/v1/deliveries/${targetId}/cancel`)
        .set('Authorization', `Bearer ${sandboxKey}`)
        .send({ reason: 'Tentativa cruzada' })
        .expect(404);
      expect(res.body.error.code).toBe('DELIVERY_NOT_FOUND');
    }

    const bRowAfter = await prisma.delivery.findUniqueOrThrow({ where: { id: bSanId } });
    expect(bRowAfter.status).toBe('AWAITING_DRIVER');

    // Listagem respeita estritamente (companyId, partnerSystem)
    const listA = await request(server)
      .get('/partner/v1/deliveries')
      .query({ externalOrderId: sharedExtId })
      .set('Authorization', `Bearer ${sandboxKey}`)
      .expect(200);
    expect(listA.body.total).toBe(1);
    expect(listA.body.items[0]?.id).toBe(aSanId);

    const listNone = await request(server)
      .get('/partner/v1/deliveries')
      .query({ externalOrderId: onlyOutroExt })
      .set('Authorization', `Bearer ${sandboxKey}`)
      .expect(200);
    expect(listNone.body.total).toBe(0);
    expect(listNone.body.items).toEqual([]);
  });

  it('7. rejeita payloads inválidos (400), cancelamento em estados proibidos (409) e aplica rate-limit em memória (429)', async () => {
    const server = app.getHttpServer();

    const invalidPayloads: Array<Record<string, unknown>> = [
      // Campo extra desconhecido
      {
        externalOrderId: `INV-EXTRA-${uniqueSuffix}`,
        destinationKnownAtCreation: false,
        referenceAddress: makeAddress(40),
        campoInesperado: true,
      },
      // Modo A sem dropoffAddress
      {
        externalOrderId: `INV-MODOA-NOADDR-${uniqueSuffix}`,
        destinationKnownAtCreation: true,
      },
      // Modo A com lat/lng no dropoffAddress
      {
        externalOrderId: `INV-MODOA-COORDS-${uniqueSuffix}`,
        destinationKnownAtCreation: true,
        dropoffAddress: { ...makeAddress(41), lat: -23.56, lng: -46.65 },
      },
      // Modo B com dropoffAddress
      {
        externalOrderId: `INV-MODOB-DROPOFF-${uniqueSuffix}`,
        destinationKnownAtCreation: false,
        dropoffAddress: makeAddress(42),
      },
      // Modo B com lat/lng em referenceAddress
      {
        externalOrderId: `INV-MODOB-COORDS-${uniqueSuffix}`,
        destinationKnownAtCreation: false,
        referenceAddress: { ...makeAddress(43), lat: -23.56, lng: -46.65 },
      },
      // scheduledAt no passado
      {
        externalOrderId: `INV-PAST-${uniqueSuffix}`,
        destinationKnownAtCreation: false,
        referenceAddress: makeAddress(44),
        scheduledAt: '2020-01-01T10:00:00.000Z',
      },
    ];

    for (const payload of invalidPayloads) {
      const res = await request(server)
        .post('/partner/v1/deliveries')
        .set('Authorization', `Bearer ${sandboxKey}`)
        .send(payload)
        .expect(400);
      expect(res.body.error.code).toBe('VALIDATION_ERROR');
    }

    // Estados proibidos de cancelamento (ACCEPTED, COLLECTED, COMPLETED)
    const stateTestRes = await request(server)
      .post('/partner/v1/deliveries')
      .set('Authorization', `Bearer ${sandboxKey}`)
      .send({
        externalOrderId: `SBX-STATE-LOCK-${uniqueSuffix}`,
        destinationKnownAtCreation: false,
        referenceAddress: makeAddress(45),
      })
      .expect(201);
    const stateDeliveryId = stateTestRes.body.id as string;

    for (const lockedStatus of ['ACCEPTED', 'COLLECTED'] as const) {
      await prisma.delivery.update({
        where: { id: stateDeliveryId },
        data: { status: lockedStatus },
      });
      const cancelBlocked = await request(server)
        .post(`/partner/v1/deliveries/${stateDeliveryId}/cancel`)
        .set('Authorization', `Bearer ${sandboxKey}`)
        .send({ reason: `Tentativa em ${lockedStatus}` })
        .expect(409);
      expect(cancelBlocked.body.error.code).toBe('DELIVERY_NOT_CANCELLABLE');
      const row = await prisma.delivery.findUniqueOrThrow({ where: { id: stateDeliveryId } });
      expect(row.status).toBe(lockedStatus);
    }

    await prisma.delivery.update({
      where: { id: stateDeliveryId },
      data: { status: 'COMPLETED' },
    });
    const cancelCompleted = await request(server)
      .post(`/partner/v1/deliveries/${stateDeliveryId}/cancel`)
      .set('Authorization', `Bearer ${sandboxKey}`)
      .send({ reason: 'Tentativa em COMPLETED' })
      .expect(409);
    expect(cancelCompleted.body.error.code).toBe('DELIVERY_ALREADY_COMPLETED');

    // Rate-limit por chave em memória (3 req/min, sem Redis)
    for (let i = 0; i < 3; i += 1) {
      const ok = await request(server)
        .get('/partner/v1/me')
        .set('Authorization', `Bearer ${rateLimitKey}`)
        .expect(200);
      expect(ok.headers['x-ratelimit-limit']).toBe('3');
      expect(ok.headers['x-ratelimit-remaining']).toBe(String(2 - i));
    }

    const throttled = await request(server)
      .get('/partner/v1/me')
      .set('Authorization', `Bearer ${rateLimitKey}`)
      .expect(429);
    expect(throttled.body.error.code).toBe('RATE_LIMIT_EXCEEDED');
    expect(throttled.headers['retry-after']).toBeDefined();
  });

  it('bloqueia ajustes administrativos de entregas concluídas mesmo com JWT de administrador', async () => {
    const server = app.getHttpServer();
    const admin = await prisma.user.findUniqueOrThrow({ where: { id: systemUserId } });
    const token = app.get(JwtService).sign({
      sub: admin.id,
      credentialVersion: credentialFingerprint(admin.passwordHash),
    });
    const created = await request(server)
      .post('/partner/v1/deliveries')
      .set('Authorization', `Bearer ${sandboxKey}`)
      .send({
        externalOrderId: `SBX-ADMIN-LOCK-${uniqueSuffix}`,
        destinationKnownAtCreation: false,
      })
      .expect(201);
    const id = created.body.id as string;
    const completed = await prisma.delivery.update({
      where: { id },
      data: { status: 'COMPLETED' },
    });

    const update = await request(server)
      .patch(`/admin/deliveries/${id}/values`)
      .set('Authorization', `Bearer ${token}`)
      .send({ reason: 'Ajuste de teste Sandbox', totalValue: 50, driverValue: 20 })
      .expect(403);
    expect(update.body.message).toContain('finance-update-completed-delivery-values');

    const cancellation = await request(server)
      .patch(`/admin/deliveries/${id}/cancel-completed`)
      .set('Authorization', `Bearer ${token}`)
      .send({ reason: 'Cancelamento de teste Sandbox' })
      .expect(403);
    expect(cancellation.body.message).toContain('finance-cancel-completed-delivery');

    expect(await prisma.delivery.findUniqueOrThrow({ where: { id } })).toEqual(completed);
  });

  it('8. comprova zero ofertas, zero push, zero financeiro, zero Aiqfome outbound e zero eventos driver:* em WebSocket', async () => {
    const [
      offerCount,
      driverCount,
      invoiceCount,
      pixChargeCount,
      walletCount,
      walletTxCount,
      withdrawalCount,
      outboxCount,
      asaasWebhookCount,
    ] = await Promise.all([
      prisma.deliveryOffer.count(),
      prisma.driver.count(),
      prisma.invoice.count(),
      prisma.invoicePixCharge.count(),
      prisma.wallet.count(),
      prisma.walletTransaction.count(),
      prisma.withdrawalRequest.count(),
      prisma.integrationOutboundEvent.count(),
      prisma.asaasWebhookEvent.count(),
    ]);

    expect(offerCount).toBe(0);
    expect(driverCount).toBe(0);
    expect(invoiceCount).toBe(0);
    expect(pixChargeCount).toBe(0);
    expect(walletCount).toBe(0);
    expect(walletTxCount).toBe(0);
    expect(withdrawalCount).toBe(0);
    expect(outboxCount).toBe(0);
    expect(asaasWebhookCount).toBe(0);

    expect(pushSpy).not.toHaveBeenCalled();
    expect(webPushSpy).not.toHaveBeenCalled();
    expect(fetchSpy).not.toHaveBeenCalled();

    const calledRooms = realtimeServerToSpy.mock.calls.map((call) => String(call[0]));
    expect(calledRooms.some((room) => room === 'drivers' || room.startsWith('driver:'))).toBe(false);

    // Chamadas diretas no RealtimeGateway também continuam bloqueadas no Sandbox
    realtimeGateway.emitToDriver('fake-driver-id', 'offer:new', { id: 'x' });
    realtimeGateway.emitDispatchQueueUpdated({ pending: 0 });
    const roomsAfterDirectCall = realtimeServerToSpy.mock.calls.map((call) => String(call[0]));
    expect(
      roomsAfterDirectCall.some((room) => room === 'drivers' || room.startsWith('driver:')),
    ).toBe(false);
  });

  it('9. bloqueia força bruta de autenticação em memória sem Redis (429 com Retry-After)', async () => {
    const server = app.getHttpServer();
    const expressInstance = app.getHttpAdapter().getInstance() as {
      get: (setting: string) => unknown;
    };
    const previousTrustProxy = expressInstance.get('trust proxy');
    const previousAuthFailLimit = process.env['PARTNER_AUTH_FAIL_LIMIT'];

    try {
      app.set('trust proxy', 1);
      process.env['PARTNER_AUTH_FAIL_LIMIT'] = '3';

      for (let attempt = 1; attempt <= 3; attempt += 1) {
        await request(server)
          .get('/partner/v1/me')
          .set('X-Forwarded-For', '203.0.113.77')
          .expect(401);
      }

      const blocked = await request(server)
        .get('/partner/v1/me')
        .set('X-Forwarded-For', '203.0.113.77')
        .expect(429);
      expect(blocked.body.error.code).toBe('RATE_LIMIT_EXCEEDED');
      expect(blocked.headers['retry-after']).toBeDefined();
    } finally {
      app.set('trust proxy', previousTrustProxy ?? resolveTrustProxy());
      if (previousAuthFailLimit === undefined) {
        delete process.env['PARTNER_AUTH_FAIL_LIMIT'];
      } else {
        process.env['PARTNER_AUTH_FAIL_LIMIT'] = previousAuthFailLimit;
      }
    }
  });
});
