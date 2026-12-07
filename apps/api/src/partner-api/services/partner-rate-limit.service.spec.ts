import { HttpStatus } from '@nestjs/common';
import { Test, type TestingModule } from '@nestjs/testing';
import { PARTNER_API_REDIS } from '../partner-api.constants';
import { PartnerApiException } from '../partner-api.exception';
import { PartnerRateLimitService } from './partner-rate-limit.service';

describe('PartnerRateLimitService', () => {
  let service: PartnerRateLimitService;
  let redis: {
    status?: string;
    connect: jest.Mock;
    eval: jest.Mock;
    get: jest.Mock;
    pttl: jest.Mock;
    quit: jest.Mock;
    disconnect: jest.Mock;
  };
  const originalFailureMode = process.env['PARTNER_RATE_LIMIT_FAILURE_MODE'];

  beforeEach(async () => {
    delete process.env['PARTNER_RATE_LIMIT_FAILURE_MODE'];
    redis = {
      status: 'ready',
      connect: jest.fn().mockResolvedValue(undefined),
      eval: jest.fn(),
      get: jest.fn(),
      pttl: jest.fn(),
      quit: jest.fn().mockResolvedValue('OK'),
      disconnect: jest.fn(),
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [PartnerRateLimitService, { provide: PARTNER_API_REDIS, useValue: redis }],
    }).compile();

    service = module.get(PartnerRateLimitService);
  });

  afterEach(() => {
    if (originalFailureMode === undefined) {
      delete process.env['PARTNER_RATE_LIMIT_FAILURE_MODE'];
    } else {
      process.env['PARTNER_RATE_LIMIT_FAILURE_MODE'] = originalFailureMode;
    }
  });

  it('controla cota por partnerApiKeyId e bloqueia acima do limite', async () => {
    redis.eval.mockResolvedValueOnce([1, 60_000]).mockResolvedValueOnce([3, 45_000]);

    const first = await service.consumeApiKeyQuota('key-1', 2);
    expect(first.allowed).toBe(true);
    expect(first.limit).toBe(2);
    expect(first.remaining).toBe(1);

    const exceeded = await service.consumeApiKeyQuota('key-1', 2);
    expect(exceeded.allowed).toBe(false);
    expect(exceeded.remaining).toBe(0);
    expect(exceeded.retryAfterSeconds).toBe(45);
    expect(redis.eval).toHaveBeenCalledWith(
      expect.any(String),
      1,
      'motoboycity:partner:rl:key:key-1',
      '60000',
    );
  });

  it('aplica fallback limitado em memória quando o Redis falha na cota', async () => {
    redis.eval.mockRejectedValue(new Error('ECONNREFUSED'));

    const first = await service.consumeApiKeyQuota('key-1', 2);
    expect(first.allowed).toBe(true);
    expect(first.limit).toBe(2);
    expect(first.remaining).toBe(1);

    const second = await service.consumeApiKeyQuota('key-1', 2);
    expect(second.allowed).toBe(true);
    expect(second.remaining).toBe(0);

    const third = await service.consumeApiKeyQuota('key-1', 2);
    expect(third.allowed).toBe(false);
    expect(third.remaining).toBe(0);
    expect(third.retryAfterSeconds).toBeGreaterThanOrEqual(1);
  });

  it('mantém proteção contra brute-force por IP em memória quando o Redis falha no modo fallback', async () => {
    redis.eval.mockRejectedValue(new Error('ECONNREFUSED'));
    redis.get.mockRejectedValue(new Error('ECONNREFUSED'));
    redis.pttl.mockRejectedValue(new Error('ECONNREFUSED'));

    for (let i = 0; i < 20; i += 1) {
      await service.recordAuthFailure('192.168.10.5');
    }

    const check = await service.checkAuthFailureLimit('192.168.10.5');
    expect(check.blocked).toBe(true);
    expect(check.retryAfterSeconds).toBeGreaterThanOrEqual(1);

    const otherIp = await service.checkAuthFailureLimit('192.168.10.6');
    expect(otherIp).toEqual({ blocked: false, retryAfterSeconds: 0 });
  });

  it('retorna 503 SERVICE_UNAVAILABLE quando PARTNER_RATE_LIMIT_FAILURE_MODE=fail-closed e o Redis falha', async () => {
    process.env['PARTNER_RATE_LIMIT_FAILURE_MODE'] = 'fail-closed';
    redis.eval.mockRejectedValue(new Error('ECONNREFUSED'));
    redis.get.mockRejectedValue(new Error('ECONNREFUSED'));
    redis.pttl.mockRejectedValue(new Error('ECONNREFUSED'));

    await expect(service.consumeApiKeyQuota('key-1', 10)).rejects.toMatchObject({
      code: 'SERVICE_UNAVAILABLE',
      retryable: true,
    });

    try {
      await service.checkAuthFailureLimit('192.168.10.5');
      fail('Era esperado PartnerApiException 503.');
    } catch (error) {
      expect(error).toBeInstanceOf(PartnerApiException);
      expect((error as PartnerApiException).getStatus()).toBe(HttpStatus.SERVICE_UNAVAILABLE);
      expect((error as PartnerApiException).code).toBe('SERVICE_UNAVAILABLE');
      expect((error as PartnerApiException).retryable).toBe(true);
    }
  });

  it('protege contra brute-force por IP usando hash (sem gravar IP em claro)', async () => {
    redis.get.mockResolvedValue('20');
    redis.pttl.mockResolvedValue(30_000);

    const check = await service.checkAuthFailureLimit('192.168.10.5');
    expect(check).toEqual({ blocked: true, retryAfterSeconds: 30 });
    expect(redis.get).toHaveBeenCalledWith(
      expect.stringMatching(/^motoboycity:partner:auth-fail:[0-9a-f]{64}$/),
    );
    expect(redis.get.mock.calls[0]?.[0]).not.toContain('192.168.10.5');

    redis.eval.mockResolvedValue([1, 60_000]);
    await service.recordAuthFailure('192.168.10.5');
    expect(redis.eval.mock.calls[0]?.[2]).toBe(redis.get.mock.calls[0]?.[0]);
  });

  it('encerra conexão Redis com segurança no onModuleDestroy mesmo desconectado', async () => {
    await service.onModuleDestroy();
    expect(redis.quit).toHaveBeenCalledTimes(1);

    redis.status = 'reconnecting';
    await service.onModuleDestroy();
    expect(redis.disconnect).toHaveBeenCalledTimes(1);
  });

  it('opera em memória com PARTNER_API_REDIS=null no modo Sandbox sem Redis externo', async () => {
    const module: TestingModule = await Test.createTestingModule({
      providers: [PartnerRateLimitService, { provide: PARTNER_API_REDIS, useValue: null }],
    }).compile();

    const sandboxService = module.get(PartnerRateLimitService);
    await sandboxService.onModuleInit();

    const first = await sandboxService.consumeApiKeyQuota('sandbox-key', 2);
    const second = await sandboxService.consumeApiKeyQuota('sandbox-key', 2);
    const exceeded = await sandboxService.consumeApiKeyQuota('sandbox-key', 2);
    expect(first).toMatchObject({ allowed: true, limit: 2, remaining: 1 });
    expect(second).toMatchObject({ allowed: true, limit: 2, remaining: 0 });
    expect(exceeded.allowed).toBe(false);

    expect(await sandboxService.checkAuthFailureLimit('203.0.113.10')).toEqual({
      blocked: false,
      retryAfterSeconds: 0,
    });
    for (let i = 0; i < 20; i += 1) {
      await sandboxService.recordAuthFailure('203.0.113.10');
    }
    expect(await sandboxService.checkAuthFailureLimit('203.0.113.10')).toMatchObject({
      blocked: true,
    });

    await expect(sandboxService.onModuleDestroy()).resolves.toBeUndefined();
  });
});
