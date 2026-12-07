import {
  HttpStatus,
  Inject,
  Injectable,
  Logger,
  OnModuleDestroy,
  OnModuleInit,
} from '@nestjs/common';
import { createHash } from 'node:crypto';
import type Redis from 'ioredis';
import {
  PARTNER_API_REDIS,
  PARTNER_AUTH_FAIL_FALLBACK_MAX_KEYS,
  PARTNER_RATE_LIMIT_FALLBACK_MAX_KEYS,
  PARTNER_REDIS_LOG_COOLDOWN_MS,
  getDefaultPartnerRateLimit,
  getPartnerAuthFailLimit,
  getPartnerAuthFailWindowSeconds,
  getPartnerRateLimitFailureMode,
  getPartnerRateLimitWindowSeconds,
} from '../partner-api.constants';
import { PartnerApiException } from '../partner-api.exception';

const INCREMENT_WINDOW_SCRIPT = `
local current = redis.call('INCR', KEYS[1])
if current == 1 then
  redis.call('PEXPIRE', KEYS[1], ARGV[1])
end
local pttl = redis.call('PTTL', KEYS[1])
if pttl < 0 then
  redis.call('PEXPIRE', KEYS[1], ARGV[1])
  pttl = tonumber(ARGV[1])
end
return { current, pttl }
`;

const KEY_QUOTA_PREFIX = 'motoboycity:partner:rl:key:';
const AUTH_FAIL_PREFIX = 'motoboycity:partner:auth-fail:';

export interface PartnerRateLimitResult {
  allowed: boolean;
  limit: number;
  remaining: number;
  resetAtEpochSeconds: number;
  retryAfterSeconds: number;
}

export interface AuthFailureCheckResult {
  blocked: boolean;
  retryAfterSeconds: number;
}

interface LocalWindowEntry {
  count: number;
  resetAtMs: number;
}

function hashClientIp(clientIp: string): string {
  return createHash('sha256').update(clientIp.trim().toLowerCase(), 'utf8').digest('hex');
}

function parseCounterPair(raw: unknown, fallbackWindowMs: number): { count: number; pttlMs: number } {
  if (!Array.isArray(raw) || raw.length < 2) {
    throw new Error('Resposta inesperada do script de rate limit no Redis.');
  }
  const count = Number(raw[0]);
  const pttlRaw = Number(raw[1]);
  const pttlMs = Number.isFinite(pttlRaw) && pttlRaw > 0 ? pttlRaw : fallbackWindowMs;
  return { count, pttlMs };
}

function peekLocalWindow(
  store: Map<string, LocalWindowEntry>,
  key: string,
  now: number,
): LocalWindowEntry | null {
  const existing = store.get(key);
  if (!existing) return null;
  if (existing.resetAtMs <= now) {
    store.delete(key);
    return null;
  }
  return existing;
}

function consumeLocalWindow(
  store: Map<string, LocalWindowEntry>,
  maxKeys: number,
  key: string,
  windowMs: number,
  now: number,
): LocalWindowEntry {
  const existing = store.get(key);
  if (existing && existing.resetAtMs > now) {
    existing.count += 1;
    return existing;
  }
  if (existing) {
    store.delete(key);
  }
  if (store.size >= maxKeys) {
    for (const [entryKey, entry] of store) {
      if (entry.resetAtMs <= now) {
        store.delete(entryKey);
      }
    }
    if (store.size >= maxKeys) {
      const oldestKey = store.keys().next().value;
      if (oldestKey !== undefined) {
        store.delete(oldestKey);
      }
    }
  }
  const created: LocalWindowEntry = { count: 1, resetAtMs: now + windowMs };
  store.set(key, created);
  return created;
}

@Injectable()
export class PartnerRateLimitService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(PartnerRateLimitService.name);
  private readonly localQuotaWindows = new Map<string, LocalWindowEntry>();
  private readonly localAuthFailWindows = new Map<string, LocalWindowEntry>();
  private readonly lastDegradedLogByOp = new Map<string, number>();

  constructor(@Inject(PARTNER_API_REDIS) private readonly redis: Redis | null) {}

  async onModuleInit(): Promise<void> {
    getPartnerRateLimitFailureMode();
    if (!this.redis) {
      this.logger.log(
        'Rate limit da Partner API operando em memória (modo Sandbox sem Redis externo).',
      );
      return;
    }
    if (typeof this.redis.connect === 'function' && this.redis.status === 'wait') {
      await this.redis.connect().catch((error: unknown) => {
        this.logRedisDegraded('connect', error);
      });
    }
  }

  async consumeApiKeyQuota(
    apiKeyId: string,
    customLimitPerMinute: number | null,
  ): Promise<PartnerRateLimitResult> {
    const limit = customLimitPerMinute ?? getDefaultPartnerRateLimit();
    const windowMs = getPartnerRateLimitWindowSeconds() * 1000;
    const key = `${KEY_QUOTA_PREFIX}${apiKeyId}`;

    if (!this.redis) {
      return this.consumeApiKeyQuotaInMemory(apiKeyId, limit, windowMs);
    }

    try {
      const raw = await this.redis.eval(INCREMENT_WINDOW_SCRIPT, 1, key, String(windowMs));
      const { count, pttlMs } = parseCounterPair(raw, windowMs);
      const retryAfterSeconds = Math.max(1, Math.ceil(pttlMs / 1000));
      const resetAtEpochSeconds = Math.ceil((Date.now() + pttlMs) / 1000);
      return {
        allowed: count <= limit,
        limit,
        remaining: Math.max(0, limit - count),
        resetAtEpochSeconds,
        retryAfterSeconds,
      };
    } catch (error) {
      this.logRedisDegraded('quota', error);
      if (getPartnerRateLimitFailureMode() === 'fail-closed') {
        throw new PartnerApiException({
          status: HttpStatus.SERVICE_UNAVAILABLE,
          code: 'SERVICE_UNAVAILABLE',
          message:
            'Controle de frequência temporariamente indisponível. Tente novamente em instantes.',
          retryable: true,
        });
      }
      return this.consumeApiKeyQuotaInMemory(apiKeyId, limit, windowMs);
    }
  }

  async checkAuthFailureLimit(clientIp: string): Promise<AuthFailureCheckResult> {
    const limit = getPartnerAuthFailLimit();
    const ipHash = hashClientIp(clientIp);
    const key = `${AUTH_FAIL_PREFIX}${ipHash}`;
    const now = Date.now();

    if (this.localAuthFailWindows.size > 0) {
      const localEntry = peekLocalWindow(this.localAuthFailWindows, ipHash, now);
      if (localEntry && localEntry.count >= limit) {
        return {
          blocked: true,
          retryAfterSeconds: Math.max(1, Math.ceil((localEntry.resetAtMs - now) / 1000)),
        };
      }
    }

    if (!this.redis) {
      return { blocked: false, retryAfterSeconds: 0 };
    }

    try {
      const [rawCount, rawPttl] = await Promise.all([this.redis.get(key), this.redis.pttl(key)]);
      const count = rawCount ? Number(rawCount) : 0;
      if (!Number.isFinite(count) || count < limit) {
        return { blocked: false, retryAfterSeconds: 0 };
      }
      const pttlMs = rawPttl > 0 ? rawPttl : getPartnerAuthFailWindowSeconds() * 1000;
      return {
        blocked: true,
        retryAfterSeconds: Math.max(1, Math.ceil(pttlMs / 1000)),
      };
    } catch (error) {
      this.logRedisDegraded('auth-check', error);
      if (getPartnerRateLimitFailureMode() === 'fail-closed') {
        throw new PartnerApiException({
          status: HttpStatus.SERVICE_UNAVAILABLE,
          code: 'SERVICE_UNAVAILABLE',
          message:
            'Serviço de autenticação temporariamente indisponível. Tente novamente em instantes.',
          retryable: true,
        });
      }
      const localEntry = peekLocalWindow(this.localAuthFailWindows, ipHash, Date.now());
      if (!localEntry || localEntry.count < limit) {
        return { blocked: false, retryAfterSeconds: 0 };
      }
      return {
        blocked: true,
        retryAfterSeconds: Math.max(1, Math.ceil((localEntry.resetAtMs - Date.now()) / 1000)),
      };
    }
  }

  async recordAuthFailure(clientIp: string): Promise<void> {
    const windowMs = getPartnerAuthFailWindowSeconds() * 1000;
    const ipHash = hashClientIp(clientIp);
    const key = `${AUTH_FAIL_PREFIX}${ipHash}`;

    if (!this.redis) {
      consumeLocalWindow(
        this.localAuthFailWindows,
        PARTNER_AUTH_FAIL_FALLBACK_MAX_KEYS,
        ipHash,
        windowMs,
        Date.now(),
      );
      return;
    }

    try {
      await this.redis.eval(INCREMENT_WINDOW_SCRIPT, 1, key, String(windowMs));
    } catch (error) {
      this.logRedisDegraded('auth-record', error);
      consumeLocalWindow(
        this.localAuthFailWindows,
        PARTNER_AUTH_FAIL_FALLBACK_MAX_KEYS,
        ipHash,
        windowMs,
        Date.now(),
      );
    }
  }

  async onModuleDestroy(): Promise<void> {
    if (!this.redis) {
      return;
    }
    if (
      (this.redis.status === 'ready' || this.redis.status === undefined) &&
      typeof this.redis.quit === 'function'
    ) {
      await this.redis.quit().catch(() => {
        this.redis?.disconnect?.();
      });
      return;
    }
    this.redis.disconnect?.();
  }

  private consumeApiKeyQuotaInMemory(
    apiKeyId: string,
    limit: number,
    windowMs: number,
  ): PartnerRateLimitResult {
    const now = Date.now();
    const entry = consumeLocalWindow(
      this.localQuotaWindows,
      PARTNER_RATE_LIMIT_FALLBACK_MAX_KEYS,
      apiKeyId,
      windowMs,
      now,
    );
    const remainingMs = Math.max(1, entry.resetAtMs - now);
    return {
      allowed: entry.count <= limit,
      limit,
      remaining: Math.max(0, limit - entry.count),
      resetAtEpochSeconds: Math.ceil(entry.resetAtMs / 1000),
      retryAfterSeconds: Math.max(1, Math.ceil(remainingMs / 1000)),
    };
  }

  private logRedisDegraded(operation: string, error: unknown): void {
    const now = Date.now();
    const lastLog = this.lastDegradedLogByOp.get(operation) ?? 0;
    if (now - lastLog < PARTNER_REDIS_LOG_COOLDOWN_MS) {
      return;
    }
    this.lastDegradedLogByOp.set(operation, now);
    const errorName = error instanceof Error ? error.name : 'UnknownError';
    const mode = getPartnerRateLimitFailureMode();
    this.logger.warn(
      `Redis da Partner API indisponível em "${operation}" (${errorName}); modo=${mode}.`,
    );
  }
}

    