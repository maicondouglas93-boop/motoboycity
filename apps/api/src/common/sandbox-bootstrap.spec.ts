import type { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import * as bullmq from 'bullmq';
import Redis from 'ioredis';
import request from 'supertest';
import { AppModule } from '../app.module';
import { HealthController } from '../health/health.controller';
import { HealthService } from '../health/health.service';
import { PartnerRateLimitService } from '../partner-api/services/partner-rate-limit.service';
import { configureApiHttp } from './configure-api-http';
import { SANDBOX_ENVIRONMENT_HEADER } from './runtime-environment';

jest.mock('ioredis', () => {
  const ctor = jest.fn().mockImplementation(() => {
    throw new Error('ioredis não deveria ser instanciado no modo Sandbox.');
  });
  return {
    __esModule: true,
    default: ctor,
  };
});

jest.mock('bullmq', () => {
  const actual = jest.requireActual<typeof import('bullmq')>('bullmq');
  return {
    ...actual,
    Queue: jest.fn().mockImplementation(() => {
      throw new Error('bullmq.Queue não deveria ser instanciada no modo Sandbox.');
    }),
    Worker: jest.fn().mockImplementation(() => {
      throw new Error('bullmq.Worker não deveria ser instanciado no modo Sandbox.');
    }),
  };
});

describe('Bootstrap isolado do Sandbox (AppModule sem Redis/BullMQ)', () => {
  const trackedKeys = [
    'APP_ENVIRONMENT',
    'JWT_SECRET',
    'REDIS_URL',
    'GOOGLE_MAPS_API_KEY',
    'GOOGLE_MAPS_SANDBOX_API_KEY',
    'PARTNER_RATE_LIMIT_FAILURE_MODE',
    'DATABASE_URL',
    'DIRECT_URL',
    'SANDBOX_DATABASE_ENDPOINT',
    'SANDBOX_DIRECT_DATABASE_ENDPOINT',
    'SANDBOX_DATABASE_NAME',
  ] as const;

  const savedEnv = new Map<string, string | undefined>();
  let app: NestExpressApplication | null = null;

  beforeEach(() => {
    jest.clearAllMocks();
    for (const key of trackedKeys) {
      savedEnv.set(key, process.env[key]);
    }
  });

  afterEach(async () => {
    if (app) {
      await app.close();
      app = null;
    }
    for (const key of trackedKeys) {
      const value = savedEnv.get(key);
      if (value === undefined) {
        delete process.env[key];
      } else {
        process.env[key] = value;
      }
    }
  });

  it('inicializa AppModule completo em modo Sandbox sem Redis, sem Queue/Worker BullMQ e com rate-limit em memória', async () => {
    process.env['APP_ENVIRONMENT'] = 'sandbox';
    process.env['JWT_SECRET'] = 'sandbox-bootstrap-test-secret-0123456789abcdef';
    process.env['REDIS_URL'] = 'redis://127.0.0.1:6399';
    process.env['PARTNER_RATE_LIMIT_FAILURE_MODE'] = 'fallback';
    process.env['DATABASE_URL'] = 'postgresql://fixture@sb-pool.example.invalid/sb_test';
    process.env['DIRECT_URL'] = 'postgresql://fixture@sb-direct.example.invalid/sb_test';
    process.env['SANDBOX_DATABASE_ENDPOINT'] = 'sb-pool.example.invalid';
    process.env['SANDBOX_DIRECT_DATABASE_ENDPOINT'] = 'sb-direct.example.invalid';
    process.env['SANDBOX_DATABASE_NAME'] = 'sb_test';

    const moduleRef = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    app = moduleRef.createNestApplication<NestExpressApplication>();
    configureApiHttp(app);
    await app.init();

    expect(Redis).not.toHaveBeenCalled();
    expect(bullmq.Queue).not.toHaveBeenCalled();
    expect(bullmq.Worker).not.toHaveBeenCalled();

    const healthRes = await request(app.getHttpServer()).get('/health').expect(200);
    expect(healthRes.body).toEqual({ status: 'ok', environment: 'sandbox' });
    expect(healthRes.headers[SANDBOX_ENVIRONMENT_HEADER.toLowerCase()]).toBe('sandbox');

    const rateLimit = moduleRef.get(PartnerRateLimitService);
    const first = await rateLimit.consumeApiKeyQuota('sandbox-key-1', 2);
    const second = await rateLimit.consumeApiKeyQuota('sandbox-key-1', 2);
    const blocked = await rateLimit.consumeApiKeyQuota('sandbox-key-1', 2);

    expect(first).toMatchObject({ allowed: true, limit: 2, remaining: 1 });
    expect(second).toMatchObject({ allowed: true, limit: 2, remaining: 0 });
    expect(blocked.allowed).toBe(false);
    expect(blocked.remaining).toBe(0);
  });

  it('preserva resposta e cabeçalhos originais de /health em produção ou com APP_ENVIRONMENT ausente', async () => {
    for (const envValue of [undefined, 'production']) {
      if (envValue === undefined) {
        delete process.env['APP_ENVIRONMENT'];
      } else {
        process.env['APP_ENVIRONMENT'] = envValue;
      }

      const moduleRef = await Test.createTestingModule({
        controllers: [HealthController],
        providers: [{ provide: HealthService, useValue: { ready: jest.fn() } }],
      }).compile();

      const prodApp = moduleRef.createNestApplication<NestExpressApplication>();
      configureApiHttp(prodApp);
      await prodApp.init();

      const res = await request(prodApp.getHttpServer()).get('/health').expect(200);
      expect(res.body).toEqual({ status: 'ok' });
      expect(res.headers[SANDBOX_ENVIRONMENT_HEADER.toLowerCase()]).toBeUndefined();

      await prodApp.close();
    }
  });
});
