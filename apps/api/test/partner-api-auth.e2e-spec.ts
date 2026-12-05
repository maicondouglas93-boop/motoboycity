import type { NestExpressApplication } from '@nestjs/platform-express';
import { Test, type TestingModule } from '@nestjs/testing';
import { createHash } from 'node:crypto';
import type Redis from 'ioredis';
import request from 'supertest';
import { AppModule } from './../src/app.module';
import { PARTNER_API_REDIS } from './../src/partner-api/partner-api.constants';
import { PrismaService } from './../src/prisma/prisma.service';

const uniqueSuffix = Date.now();
const companyAEmail = `partner.e2e.a.${uniqueSuffix}@example.com`;
const companyBEmail = `partner.e2e.b.${uniqueSuffix}@example.com`;
const companyADocument = `1234500${String(uniqueSuffix).slice(-4)}`;
const companyBDocument = `6789000${String(uniqueSuffix).slice(-4)}`;
const companyPassword = 'senhaEmpresa123';

const adminEmail = process.env['ADMIN_SEED_EMAIL'] ?? 'admin@motoboycity.local';
const adminPassword = process.env['ADMIN_SEED_PASSWORD'] ?? 'admin_dev_only_change_me';

function authFailKey(ip: string): string {
  return `motoboycity:partner:auth-fail:${createHash('sha256').update(ip, 'utf8').digest('hex')}`;
}

describe('Partner API Auth & Key Management (e2e)', () => {
  let app: NestExpressApplication;
  let prisma: PrismaService;
  let adminToken: string;
  let companyOwnerToken: string;
  let companyAId: string;
  let companyBId: string;
  let primaryKeyId: string;
  let primaryApiKey: string;
  let secondaryKeyId: string;
  let secondaryApiKey: string;
  let limitedScopeApiKey: string;
  let expiredApiKey: string;
  let rateLimitedApiKey: string;
  let rotatedApiKey: string;

  beforeAll(async () => {
    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    app = moduleFixture.createNestApplication<NestExpressApplication>();
    prisma = moduleFixture.get(PrismaService);
    await app.init();

    const adminLogin = await request(app.getHttpServer())
      .post('/auth/login')
      .send({ email: adminEmail, password: adminPassword })
      .expect(200);
    adminToken = adminLogin.body.accessToken as string;

    const regA = await request(app.getHttpServer())
      .post('/auth/register/company')
      .send({
        name: 'Farmacia Exemplo Ltda E2E',
        email: companyAEmail,
        phone: '33999880001',
        document: companyADocument,
        legalName: 'Farmacia Exemplo Ltda',
        tradeName: 'Farmacia Exemplo Ltda',
        password: companyPassword,
      })
      .expect(201);
    companyAId = regA.body.companyId as string;

    const regB = await request(app.getHttpServer())
      .post('/auth/register/company')
      .send({
        name: 'Empresa B E2E',
        email: companyBEmail,
        phone: '33999880002',
        document: companyBDocument,
        legalName: 'Empresa B LTDA',
        tradeName: 'Empresa B',
        password: companyPassword,
      })
      .expect(201);
    companyBId = regB.body.companyId as string;

    const ownerLogin = await request(app.getHttpServer())
      .post('/auth/login')
      .send({ email: companyAEmail, password: companyPassword })
      .expect(200);
    companyOwnerToken = ownerLogin.body.accessToken as string;

    await request(app.getHttpServer())
      .patch(`/admin/companies/${companyAId}/approve`)
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(200);

    await request(app.getHttpServer())
      .patch(`/admin/companies/${companyBId}/approve`)
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(200);
  });

  afterAll(async () => {
    try {
      const companyIds = [companyAId, companyBId].filter(Boolean);
      const cleanupEmails = [companyAEmail, companyBEmail];
      if (companyIds.length > 0) {
        await prisma.administrativeAudit.deleteMany({
          where: { entityType: 'COMPANY', entityId: { in: companyIds } },
        });
        await prisma.partnerApiKey.deleteMany({
          where: { companyId: { in: companyIds } },
        });
        await prisma.companyStatusHistory.deleteMany({
          where: { companyId: { in: companyIds } },
        });
        await prisma.companyTeamMember.deleteMany({
          where: { companyId: { in: companyIds } },
        });
        await prisma.company.deleteMany({
          where: { id: { in: companyIds } },
        });
      }
      await prisma.user.deleteMany({ where: { email: { in: cleanupEmails } } });
      if (app) {
        const redisClient = app.get<Redis>(PARTNER_API_REDIS);
        await redisClient
          .del(
            authFailKey('127.0.0.1'),
            authFailKey('::1'),
            authFailKey('203.0.113.50'),
            authFailKey('203.0.113.51'),
          )
          .catch(() => undefined);
      }
    } finally {
      await app?.close();
    }
  });

  it('protege endpoints administrativos de Partner Keys contra ausência de token (401) e não-admin (403)', async () => {
    await request(app.getHttpServer()).get(`/admin/companies/${companyAId}/partner-keys`).expect(401);

    await request(app.getHttpServer())
      .get(`/admin/companies/${companyAId}/partner-keys`)
      .set('Authorization', `Bearer ${companyOwnerToken}`)
      .expect(403);

    await request(app.getHttpServer())
      .post(`/admin/companies/${companyAId}/partner-keys`)
      .set('Authorization', `Bearer ${companyOwnerToken}`)
      .send({
        name: 'Tentativa Empresa',
        partnerSystem: 'INOVAFARMA',
        scopes: ['deliveries:read'],
      })
      .expect(403);
  });

  it('emite API Key exibindo segredo uma única vez e armazena somente prefixo + SHA-256', async () => {
    const res = await request(app.getHttpServer())
      .post(`/admin/companies/${companyAId}/partner-keys`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        name: 'Inovafarma Loja 1',
        partnerSystem: 'inovafarma',
        scopes: ['deliveries:create', 'deliveries:read', 'deliveries:cancel'],
      })
      .expect(201);

    primaryKeyId = res.body.key.id as string;
    primaryApiKey = res.body.apiKey as string;

    expect(primaryApiKey).toMatch(/^mbc_live_[0-9a-f]{8}_[0-9a-f]{64}$/);
    expect(res.body.key).toMatchObject({
      companyId: companyAId,
      name: 'Inovafarma Loja 1',
      partnerSystem: 'INOVAFARMA',
      keyPrefix: primaryApiKey.slice(0, 17),
      status: 'ACTIVE',
    });
    expect(res.body.key.keyHash).toBeUndefined();

    const stored = await prisma.partnerApiKey.findUniqueOrThrow({ where: { id: primaryKeyId } });
    const expectedHash = createHash('sha256').update(primaryApiKey, 'utf8').digest('hex');
    expect(stored.keyHash).toBe(expectedHash);
    expect(stored.keyHash).not.toBe(primaryApiKey);
  });

  it('lista chaves sem expor segredo ou hash e permite coexistência de múltiplas chaves ativas', async () => {
    const secondRes = await request(app.getHttpServer())
      .post(`/admin/companies/${companyAId}/partner-keys`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        name: 'Inovafarma Loja 1 - Chave Secundária',
        partnerSystem: 'INOVAFARMA',
        scopes: ['deliveries:read'],
      })
      .expect(201);

    secondaryKeyId = secondRes.body.key.id as string;
    secondaryApiKey = secondRes.body.apiKey as string;

    const listRes = await request(app.getHttpServer())
      .get(`/admin/companies/${companyAId}/partner-keys`)
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(200);

    expect(listRes.body).toHaveLength(2);
    for (const item of listRes.body as Array<Record<string, unknown>>) {
      expect(item['keyHash']).toBeUndefined();
      expect(item['apiKey']).toBeUndefined();
    }

    const mePrimary = await request(app.getHttpServer())
      .get('/partner/v1/me')
      .set('Authorization', `Bearer ${primaryApiKey}`)
      .expect(200);
    expect(mePrimary.body).toEqual({
      apiKeyId: primaryKeyId,
      keyPrefix: primaryApiKey.slice(0, 17),
      company: {
        id: companyAId,
        tradeName: 'Farmacia Exemplo Ltda',
      },
      partnerSystem: 'INOVAFARMA',
      scopes: ['deliveries:create', 'deliveries:read', 'deliveries:cancel'],
      defaultServiceTypeId: null,
      rateLimitPerMinute: 60,
    });
    expect(mePrimary.body.apiKey).toBeUndefined();
    expect(mePrimary.body.keyHash).toBeUndefined();
    expect(mePrimary.body.companyRegionId).toBeUndefined();

    const meSecondary = await request(app.getHttpServer())
      .get('/partner/v1/me')
      .set('X-API-Key', secondaryApiKey)
      .expect(200);
    expect(meSecondary.body).toMatchObject({
      apiKeyId: secondaryKeyId,
      keyPrefix: secondaryApiKey.slice(0, 17),
      company: {
        id: companyAId,
        tradeName: 'Farmacia Exemplo Ltda',
      },
      partnerSystem: 'INOVAFARMA',
      scopes: ['deliveries:read'],
    });
  });

  it('rejeita credencial ausente/inválida (401) e valida escopo (403)', async () => {
    const missing = await request(app.getHttpServer()).get('/partner/v1/me').expect(401);
    expect(missing.body.error.code).toBe('UNAUTHORIZED');

    const tampered = `${primaryApiKey.slice(0, -1)}${primaryApiKey.endsWith('0') ? '1' : '0'}`;
    await request(app.getHttpServer())
      .get('/partner/v1/me')
      .set('Authorization', `Bearer ${tampered}`)
      .expect(401);

    const limitedRes = await request(app.getHttpServer())
      .post(`/admin/companies/${companyAId}/partner-keys`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        name: 'Somente cotação',
        partnerSystem: 'INOVAFARMA',
        scopes: ['quotes:read'],
      })
      .expect(201);
    limitedScopeApiKey = limitedRes.body.apiKey as string;

    const denied = await request(app.getHttpServer())
      .get('/partner/v1/me')
      .set('Authorization', `Bearer ${limitedScopeApiKey}`)
      .expect(403);
    expect(denied.body.error.code).toBe('INSUFFICIENT_SCOPE');
    expect(denied.headers['x-ratelimit-limit']).toBeDefined();
    expect(denied.headers['x-ratelimit-remaining']).toBeDefined();
  });

  it('rejeita chave expirada (401) e empresa suspensa (403 COMPANY_NOT_ACTIVE)', async () => {
    const expRes = await request(app.getHttpServer())
      .post(`/admin/companies/${companyAId}/partner-keys`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        name: 'Chave a expirar',
        partnerSystem: 'INOVAFARMA',
        scopes: ['deliveries:read'],
      })
      .expect(201);
    expiredApiKey = expRes.body.apiKey as string;
    await prisma.partnerApiKey.update({
      where: { id: expRes.body.key.id as string },
      data: { expiresAt: new Date(Date.now() - 60_000) },
    });

    await request(app.getHttpServer())
      .get('/partner/v1/me')
      .set('Authorization', `Bearer ${expiredApiKey}`)
      .expect(401);

    await request(app.getHttpServer())
      .patch(`/admin/companies/${companyAId}/suspend`)
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(200);

    const suspended = await request(app.getHttpServer())
      .get('/partner/v1/me')
      .set('Authorization', `Bearer ${primaryApiKey}`)
      .expect(403);
    expect(suspended.body.error.code).toBe('COMPANY_NOT_ACTIVE');

    await request(app.getHttpServer())
      .patch(`/admin/companies/${companyAId}/reactivate`)
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(200);
  });

  it('aplica rate limit por chave no Redis e retorna 429 com Retry-After', async () => {
    const rlRes = await request(app.getHttpServer())
      .post(`/admin/companies/${companyAId}/partner-keys`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        name: 'Chave Rate Limit',
        partnerSystem: 'INOVAFARMA',
        scopes: ['deliveries:read'],
        rateLimitPerMinute: 2,
      })
      .expect(201);
    rateLimitedApiKey = rlRes.body.apiKey as string;

    const ok1 = await request(app.getHttpServer())
      .get('/partner/v1/me')
      .set('Authorization', `Bearer ${rateLimitedApiKey}`)
      .expect(200);
    expect(ok1.headers['x-ratelimit-limit']).toBe('2');
    expect(ok1.headers['x-ratelimit-remaining']).toBe('1');

    await request(app.getHttpServer())
      .get('/partner/v1/me')
      .set('Authorization', `Bearer ${rateLimitedApiKey}`)
      .expect(200);

    const blocked = await request(app.getHttpServer())
      .get('/partner/v1/me')
      .set('Authorization', `Bearer ${rateLimitedApiKey}`)
      .expect(429);
    expect(blocked.body.error.code).toBe('RATE_LIMIT_EXCEEDED');
    expect(blocked.headers['retry-after']).toBeDefined();
  });

  it('garante isolamento estrito entre empresas na gestão de chaves', async () => {
    await request(app.getHttpServer())
      .patch(`/admin/companies/${companyBId}/partner-keys/${primaryKeyId}/revoke`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ reason: 'Tentativa cruzada' })
      .expect(404);

    await request(app.getHttpServer())
      .post(`/admin/companies/${companyBId}/partner-keys/${primaryKeyId}/rotate`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ reason: 'Tentativa cruzada' })
      .expect(404);
  });

  it('revoga chave imediatamente e executa rotação atômica segura contra concorrência', async () => {
    await request(app.getHttpServer())
      .patch(`/admin/companies/${companyAId}/partner-keys/${secondaryKeyId}/revoke`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ reason: 'Desativação de teste' })
      .expect(200);

    await request(app.getHttpServer())
      .get('/partner/v1/me')
      .set('Authorization', `Bearer ${secondaryApiKey}`)
      .expect(401);

    const [rot1, rot2] = await Promise.all([
      request(app.getHttpServer())
        .post(`/admin/companies/${companyAId}/partner-keys/${primaryKeyId}/rotate`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ reason: 'Rotação concorrente' }),
      request(app.getHttpServer())
        .post(`/admin/companies/${companyAId}/partner-keys/${primaryKeyId}/rotate`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ reason: 'Rotação concorrente' }),
    ]);

    const statuses = [rot1.status, rot2.status].sort((a, b) => a - b);
    expect(statuses).toEqual([200, 409]);

    const winner = rot1.status === 200 ? rot1 : rot2;
    rotatedApiKey = winner.body.apiKey as string;
    expect(winner.body.revokedKeyId).toBe(primaryKeyId);

    // Chave antiga não funciona mais; nova funciona imediatamente
    await request(app.getHttpServer())
      .get('/partner/v1/me')
      .set('Authorization', `Bearer ${primaryApiKey}`)
      .expect(401);

    await request(app.getHttpServer())
      .get('/partner/v1/me')
      .set('Authorization', `Bearer ${rotatedApiKey}`)
      .expect(200);

    const audits = await prisma.administrativeAudit.findMany({
      where: {
        entityType: 'COMPANY',
        entityId: companyAId,
        action: {
          in: ['PARTNER_API_KEY_CREATED', 'PARTNER_API_KEY_REVOKED', 'PARTNER_API_KEY_ROTATED'],
        },
      },
    });
    expect(audits.length).toBeGreaterThanOrEqual(3);
    const serializedAudits = JSON.stringify(audits);
    expect(serializedAudits).not.toContain(primaryApiKey);
    expect(serializedAudits).not.toContain(rotatedApiKey);
  });

  it('impede spoofing de X-Forwarded-For sem trust proxy e respeita hop configurado com trust proxy=1', async () => {
    const previousLimit = process.env['PARTNER_AUTH_FAIL_LIMIT'];
    const redisClient = app.get<Redis>(PARTNER_API_REDIS);
    const keysToClean = [
      authFailKey('127.0.0.1'),
      authFailKey('::1'),
      authFailKey('203.0.113.50'),
      authFailKey('203.0.113.51'),
    ];
    await redisClient.del(...keysToClean);

    try {
      process.env['PARTNER_AUTH_FAIL_LIMIT'] = '3';

      // Sem trust proxy, X-Forwarded-For forjado é ignorado e o limite incide no IP real do socket (127.0.0.1).
      for (let attempt = 1; attempt <= 3; attempt += 1) {
        await request(app.getHttpServer())
          .get('/partner/v1/me')
          .set('X-Forwarded-For', `198.51.100.${attempt}`)
          .expect(401);
      }

      const spoofedBlocked = await request(app.getHttpServer())
        .get('/partner/v1/me')
        .set('X-Forwarded-For', '198.51.100.250')
        .expect(429);
      expect(spoofedBlocked.body.error.code).toBe('RATE_LIMIT_EXCEEDED');

      // Com trust proxy = 1, apenas o último hop adicionado pelo proxy imediato é considerado confiável.
      app.set('trust proxy', 1);

      for (let attempt = 1; attempt <= 3; attempt += 1) {
        await request(app.getHttpServer())
          .get('/partner/v1/me')
          .set('X-Forwarded-For', `198.51.100.${attempt}, 203.0.113.50`)
          .expect(401);
      }

      const attackerBlocked = await request(app.getHttpServer())
        .get('/partner/v1/me')
        .set('X-Forwarded-For', '198.51.100.251, 203.0.113.50')
        .expect(429);
      expect(attackerBlocked.body.error.code).toBe('RATE_LIMIT_EXCEEDED');

      await request(app.getHttpServer())
        .get('/partner/v1/me')
        .set('X-Forwarded-For', '198.51.100.99, 203.0.113.51')
        .expect(401);
    } finally {
      app.set('trust proxy', false);
      if (previousLimit === undefined) {
        delete process.env['PARTNER_AUTH_FAIL_LIMIT'];
      } else {
        process.env['PARTNER_AUTH_FAIL_LIMIT'] = previousLimit;
      }
      await redisClient.del(...keysToClean).catch(() => undefined);
    }
  });
});
