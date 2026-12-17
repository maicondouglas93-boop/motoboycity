import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';

export const STORE_PRINT_KEY_PREFIX = 'mbc_prt_';
export const STORE_PRINT_KEY_PREFIX_HEX_LENGTH = 8;
export const STORE_PRINT_KEY_SECRET_HEX_LENGTH = 48;
export const STORE_PRINT_KEY_PREFIX_TOTAL_LENGTH =
  STORE_PRINT_KEY_PREFIX.length + STORE_PRINT_KEY_PREFIX_HEX_LENGTH;

const KEY_PATTERN = new RegExp(
  `^mbc_prt_[0-9a-f]{${STORE_PRINT_KEY_PREFIX_HEX_LENGTH}}_[0-9a-f]{${STORE_PRINT_KEY_SECRET_HEX_LENGTH}}$`,
);
const HEX_SHA256_PATTERN = /^[0-9a-f]{64}$/;

export interface GeneratedStorePrintKey {
  rawKey: string;
  keyPrefix: string;
  keyHash: string;
}

export function generateStorePrintAgentKey(): GeneratedStorePrintKey {
  const prefixHex = randomBytes(STORE_PRINT_KEY_PREFIX_HEX_LENGTH / 2).toString('hex');
  const secretHex = randomBytes(STORE_PRINT_KEY_SECRET_HEX_LENGTH / 2).toString('hex');
  const keyPrefix = `${STORE_PRINT_KEY_PREFIX}${prefixHex}`;
  const rawKey = `${keyPrefix}_${secretHex}`;
  return {
    rawKey,
    keyPrefix,
    keyHash: hashStorePrintAgentKey(rawKey),
  };
}

export function hashStorePrintAgentKey(rawKey: string): string {
  return createHash('sha256').update(rawKey, 'utf8').digest('hex');
}

export function extractStorePrintKeyPrefix(rawKey: string): string | null {
  const trimmed = rawKey.trim();
  if (!KEY_PATTERN.test(trimmed)) return null;
  return trimmed.slice(0, STORE_PRINT_KEY_PREFIX_TOTAL_LENGTH);
}

export function verifyStorePrintAgentKeyHash(rawKey: string, expectedHexHash: string): boolean {
  if (!HEX_SHA256_PATTERN.test(expectedHexHash)) return false;
  const actual = createHash('sha256').update(rawKey.trim(), 'utf8').digest();
  const expected = Buffer.from(expectedHexHash, 'hex');
  return actual.length === expected.length && timingSafeEqual(actual, expected);
}
