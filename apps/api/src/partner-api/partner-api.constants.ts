import { isSandboxEnvironment } from '../common/runtime-environment';

export const PARTNER_API_REDIS = Symbol('PARTNER_API_REDIS');

export const PARTNER_SCOPES_METADATA_KEY = 'partner_api_scopes';

export const PARTNER_KEY_LIVE_PREFIX = 'mbc_live_';
export const PARTNER_KEY_SANDBOX_PREFIX = 'mbc_test_';
export const PARTNER_KEY_ENV_PREFIX = PARTNER_KEY_LIVE_PREFIX;
export const PARTNER_KEY_PREFIX_HEX_LENGTH = 8;
export const PARTNER_KEY_SECRET_HEX_LENGTH = 64; // 256 bits de entropia aleatória
export const PARTNER_KEY_PREFIX_TOTAL_LENGTH =
  PARTNER_KEY_ENV_PREFIX.length + PARTNER_KEY_PREFIX_HEX_LENGTH; // 17 chars

export const PARTNER_KEY_LIVE_PATTERN = /^mbc_live_[0-9a-f]{8}_[0-9a-f]{64}$/;
export const PARTNER_KEY_SANDBOX_PATTERN = /^mbc_test_[0-9a-f]{8}_[0-9a-f]{64}$/;
export const PARTNER_KEY_PATTERN = PARTNER_KEY_LIVE_PATTERN;

export function getPartnerKeyEnvPrefix(env: NodeJS.ProcessEnv = process.env): string {
  return isSandboxEnvironment(env) ? PARTNER_KEY_SANDBOX_PREFIX : PARTNER_KEY_LIVE_PREFIX;
}

export function getPartnerKeyPattern(env: NodeJS.ProcessEnv = process.env): RegExp {
  return isSandboxEnvironment(env) ? PARTNER_KEY_SANDBOX_PATTERN : PARTNER_KEY_LIVE_PATTERN;
}

export const PARTNER_KEY_LAST_USED_DEBOUNCE_MS = 5 * 60_000;

export const PARTNER_REDIS_CONNECT_TIMEOUT_MS = 2_000;
export const PARTNER_REDIS_COMMAND_TIMEOUT_MS = 1_000;
export const PARTNER_RATE_LIMIT_FALLBACK_MAX_KEYS = 5_000;
export const PARTNER_AUTH_FAIL_FALLBACK_MAX_KEYS = 10_000;
export const PARTNER_REDIS_LOG_COOLDOWN_MS = 30_000;

export type PartnerRateLimitFailureMode = 'fallback' | 'fail-closed';

const DEFAULT_RATE_LIMIT_PER_MINUTE = 60;
const DEFAULT_RATE_LIMIT_WINDOW_SECONDS = 60;
const DEFAULT_AUTH_FAIL_LIMIT = 20;
const DEFAULT_AUTH_FAIL_WINDOW_SECONDS = 60;

export function getPartnerRateLimitFailureMode(
  env: NodeJS.ProcessEnv = process.env,
): PartnerRateLimitFailureMode {
  const raw = env['PARTNER_RATE_LIMIT_FAILURE_MODE'];
  if (raw === undefined) {
    return 'fallback';
  }
  const normalized = raw.trim().toLowerCase();
  if (!normalized || normalized === 'fallback') {
    return 'fallback';
  }
  if (normalized === 'fail-closed') {
    return 'fail-closed';
  }
  throw new Error(
    `PARTNER_RATE_LIMIT_FAILURE_MODE inválido (${JSON.stringify(raw)}): use "fallback" ou "fail-closed".`,
  );
}

function readPositiveIntEnv(name: string, fallback: number): number {
  const raw = process.env[name];
  if (!raw) return fallback;
  const parsed = Number(raw);
  return Number.isInteger(parsed) && parsed > 0 ? parsed : fallback;
}

export function getDefaultPartnerRateLimit(): number {
  return readPositiveIntEnv('PARTNER_RATE_LIMIT_DEFAULT', DEFAULT_RATE_LIMIT_PER_MINUTE);
}

export function getPartnerRateLimitWindowSeconds(): number {
  return readPositiveIntEnv(
    'PARTNER_RATE_LIMIT_WINDOW_SECONDS',
    DEFAULT_RATE_LIMIT_WINDOW_SECONDS,
  );
}

export function getPartnerAuthFailLimit(): number {
  return readPositiveIntEnv('PARTNER_AUTH_FAIL_LIMIT', DEFAULT_AUTH_FAIL_LIMIT);
}

export function getPartnerAuthFailWindowSeconds(): number {
  return readPositiveIntEnv('PARTNER_AUTH_FAIL_WINDOW_SECONDS', DEFAULT_AUTH_FAIL_WINDOW_SECONDS);
}
