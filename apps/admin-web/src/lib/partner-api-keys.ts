import type {
  AdminCompanyListItem,
  CompanyStatus,
  PartnerApiKeyItem,
  PartnerApiKeyStatus,
  PartnerApiScope,
} from '@motoboycity/types';
import {
  createPartnerApiKeySchema,
  revokePartnerApiKeySchema,
  rotatePartnerApiKeySchema,
  type CreatePartnerApiKeyPayload,
  type RevokePartnerApiKeyPayload,
  type RotatePartnerApiKeyPayload,
} from '@motoboycity/validation';

export interface PartnerScopeMeta {
  readonly label: string;
  readonly description: string;
  readonly reserved?: boolean;
}

export const PARTNER_SCOPE_META: Record<PartnerApiScope, PartnerScopeMeta> = {
  'deliveries:create': {
    label: 'Criar entregas',
    description: 'Permite solicitar entregas via POST /partner/v1/deliveries.',
  },
  'deliveries:read': {
    label: 'Consultar entregas',
    description: 'Permite validar a credencial (/me) e consultar status e listagens.',
  },
  'deliveries:cancel': {
    label: 'Cancelar entregas',
    description: 'Permite cancelar entregas elegíveis antes do aceite do entregador.',
  },
  'quotes:read': {
    label: 'Consultar cotações (reservado)',
    description: 'Escopo reservado para evolução futura; sem rota pública na v1.',
    reserved: true,
  },
};

export const PARTNER_API_SCOPE_LIST: readonly PartnerApiScope[] = Object.keys(
  PARTNER_SCOPE_META,
) as PartnerApiScope[];

export const DEFAULT_PARTNER_KEY_SCOPES: readonly PartnerApiScope[] = [
  'deliveries:create',
  'deliveries:read',
  'deliveries:cancel',
];

export const PARTNER_SYSTEM_SUGGESTIONS = ['INOVAFARMA', 'GENERIC'] as const;

export type PartnerKeyEffectiveStatus = 'ACTIVE' | 'REVOKED' | 'EXPIRED';

export const PARTNER_KEY_STATUS_LABEL: Record<PartnerApiKeyStatus, string> = {
  ACTIVE: 'Ativa',
  REVOKED: 'Revogada',
};

export const PARTNER_KEY_EFFECTIVE_STATUS_LABEL: Record<PartnerKeyEffectiveStatus, string> = {
  ACTIVE: 'Ativa',
  EXPIRED: 'Expirada',
  REVOKED: 'Revogada',
};

export const PARTNER_COMPANY_STATUS_LABEL: Record<CompanyStatus, string> = {
  PENDING_APPROVAL: 'Pendente de aprovação',
  ACTIVE: 'Ativa',
  SUSPENDED: 'Suspensa',
};

const DATE_TIME_FORMATTER = new Intl.DateTimeFormat('pt-BR', {
  dateStyle: 'short',
  timeStyle: 'short',
  timeZone: 'America/Sao_Paulo',
});

function normalizeSearchText(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
}

function digitsOnly(value: string): string {
  return value.replace(/\D/g, '');
}

export function formatPartnerScopeLabel(scope: PartnerApiScope): string {
  return PARTNER_SCOPE_META[scope]?.label ?? scope;
}

export function isPartnerKeyExpired(
  key: Pick<PartnerApiKeyItem, 'status' | 'expiresAt'>,
  nowMs = Date.now(),
): boolean {
  if (key.status !== 'ACTIVE' || !key.expiresAt) return false;
  const expiresMs = Date.parse(key.expiresAt);
  return Number.isFinite(expiresMs) && expiresMs <= nowMs;
}

export function getPartnerKeyEffectiveStatus(
  key: Pick<PartnerApiKeyItem, 'status' | 'expiresAt'>,
  nowMs = Date.now(),
): PartnerKeyEffectiveStatus {
  if (key.status === 'REVOKED') return 'REVOKED';
  return isPartnerKeyExpired(key, nowMs) ? 'EXPIRED' : 'ACTIVE';
}

export function summarizePartnerKeys(
  keys: readonly Pick<PartnerApiKeyItem, 'status' | 'expiresAt'>[],
  nowMs = Date.now(),
): { total: number; active: number; expired: number; revoked: number } {
  let active = 0;
  let expired = 0;
  let revoked = 0;

  for (const key of keys) {
    const status = getPartnerKeyEffectiveStatus(key, nowMs);
    if (status === 'ACTIVE') active += 1;
    else if (status === 'EXPIRED') expired += 1;
    else revoked += 1;
  }

  return {
    total: keys.length,
    active,
    expired,
    revoked,
  };
}

export function filterAdminCompaniesForPartnerKeys<
  T extends Pick<AdminCompanyListItem, 'id' | 'tradeName' | 'legalName' | 'document'> & {
    region?: { name: string };
  },
>(companies: readonly T[], search: string): T[] {
  const normalizedQuery = normalizeSearchText(search);
  if (!normalizedQuery) return [...companies];

  const queryDigits = digitsOnly(normalizedQuery);

  return companies.filter((company) => {
    const haystack = normalizeSearchText(
      `${company.tradeName} ${company.legalName} ${company.document} ${company.region?.name ?? ''}`,
    );
    if (haystack.includes(normalizedQuery)) {
      return true;
    }
    if (queryDigits.length > 0 && digitsOnly(company.document).includes(queryDigits)) {
      return true;
    }
    return false;
  });
}

export function formatPartnerKeyDateTime(iso: string | null): string {
  if (!iso) return '—';
  const timestamp = Date.parse(iso);
  if (!Number.isFinite(timestamp)) return '—';
  return DATE_TIME_FORMATTER.format(new Date(timestamp));
}

export function formatPartnerKeyLastUsed(iso: string | null): string {
  if (!iso) return 'Nunca utilizada';
  return formatPartnerKeyDateTime(iso);
}

/**
 * Converte valores de input `datetime-local` (sem fuso explícito) ou strings ISO
 * em string ISO 8601 UTC para validação nos schemas do backend.
 */
export function parseDateTimeInputToIso(value: string): string | null {
  const trimmed = value.trim();
  if (!trimmed) return null;
  const parsed = new Date(trimmed);
  if (Number.isNaN(parsed.getTime())) return null;
  return parsed.toISOString();
}

export type PartnerKeyValidationResult<T> =
  | { ok: true; data: T }
  | { ok: false; fieldErrors: Record<string, string>; message: string };

export interface CreatePartnerKeyFormInput {
  name: string;
  partnerSystem: string;
  scopes: PartnerApiScope[];
  defaultServiceTypeId?: string | null;
  rateLimitPerMinute?: string | number | null;
  expiresAt?: string | null;
}

interface ValidationIssueLike {
  readonly path: readonly PropertyKey[];
  readonly message: string;
}

function mapZodFailure<T>(issues: readonly ValidationIssueLike[]): PartnerKeyValidationResult<T> {
  const fieldErrors: Record<string, string> = {};
  for (const issue of issues) {
    const field = issue.path[0] !== undefined ? String(issue.path[0]) : 'form';
    if (!fieldErrors[field]) {
      fieldErrors[field] = issue.message;
    }
  }
  const message = issues[0]?.message ?? 'Revise os campos informados.';
  return { ok: false, fieldErrors, message };
}

export function buildCreatePartnerKeyPayload(
  input: CreatePartnerKeyFormInput,
): PartnerKeyValidationResult<CreatePartnerApiKeyPayload> {
  const fieldErrors: Record<string, string> = {};

  let parsedRateLimit: number | undefined;
  if (input.rateLimitPerMinute !== undefined && input.rateLimitPerMinute !== null) {
    const rawRate = String(input.rateLimitPerMinute).trim();
    if (rawRate.length > 0) {
      const numeric = Number(rawRate);
      if (!Number.isFinite(numeric) || !Number.isInteger(numeric)) {
        fieldErrors['rateLimitPerMinute'] = 'O limite por minuto deve ser um número inteiro.';
      } else {
        parsedRateLimit = numeric;
      }
    }
  }

  let parsedExpiresAt: string | undefined;
  if (input.expiresAt !== undefined && input.expiresAt !== null && input.expiresAt.trim() !== '') {
    const iso = parseDateTimeInputToIso(input.expiresAt);
    if (!iso) {
      fieldErrors['expiresAt'] = 'Data de expiração inválida.';
    } else {
      parsedExpiresAt = iso;
    }
  }

  if (Object.keys(fieldErrors).length > 0) {
    const firstMessage = Object.values(fieldErrors)[0] ?? 'Revise os campos informados.';
    return { ok: false, fieldErrors, message: firstMessage };
  }

  const trimmedServiceTypeId = input.defaultServiceTypeId?.trim();

  const candidate = {
    name: input.name,
    partnerSystem: input.partnerSystem,
    scopes: input.scopes,
    ...(trimmedServiceTypeId ? { defaultServiceTypeId: trimmedServiceTypeId } : {}),
    ...(parsedRateLimit !== undefined ? { rateLimitPerMinute: parsedRateLimit } : {}),
    ...(parsedExpiresAt !== undefined ? { expiresAt: parsedExpiresAt } : {}),
  };

  const parsed = createPartnerApiKeySchema.safeParse(candidate);
  if (!parsed.success) {
    return mapZodFailure(parsed.error.issues);
  }

  return { ok: true, data: parsed.data };
}

export function buildRevokePartnerKeyPayload(input: {
  reason: string;
}): PartnerKeyValidationResult<RevokePartnerApiKeyPayload> {
  const parsed = revokePartnerApiKeySchema.safeParse({ reason: input.reason });
  if (!parsed.success) {
    return mapZodFailure(parsed.error.issues);
  }
  return { ok: true, data: parsed.data };
}

export function buildRotatePartnerKeyPayload(input: {
  reason?: string;
  expiresAt?: string;
  clearExpiration?: boolean;
}): PartnerKeyValidationResult<RotatePartnerApiKeyPayload> {
  const trimmedReason = input.reason?.trim() ?? '';
  const trimmedExpiresAt = input.expiresAt?.trim() ?? '';

  let nextExpiresAt: string | null | undefined;
  if (input.clearExpiration) {
    nextExpiresAt = null;
  } else if (trimmedExpiresAt.length > 0) {
    const iso = parseDateTimeInputToIso(trimmedExpiresAt);
    if (!iso) {
      return {
        ok: false,
        fieldErrors: { expiresAt: 'Data de expiração inválida.' },
        message: 'Data de expiração inválida.',
      };
    }
    nextExpiresAt = iso;
  }

  const candidate = {
    ...(trimmedReason.length > 0 ? { reason: trimmedReason } : {}),
    ...(nextExpiresAt !== undefined ? { expiresAt: nextExpiresAt } : {}),
  };

  const parsed = rotatePartnerApiKeySchema.safeParse(candidate);
  if (!parsed.success) {
    return mapZodFailure(parsed.error.issues);
  }

  return { ok: true, data: parsed.data };
}
