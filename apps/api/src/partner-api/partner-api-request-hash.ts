import { createHash } from 'node:crypto';
import type {
  CustomerPaymentMethod,
  PartnerDropoffAddressInput,
  PartnerReferenceAddressInput,
} from '@motoboycity/types';

export interface PartnerCreateRequestHashInput {
  externalOrderId: string;
  serviceTypeId: string;
  quoteToken?: string;
  destinationKnownAtCreation: boolean;
  dropoffAddress?: PartnerDropoffAddressInput | null;
  referenceAddress?: PartnerReferenceAddressInput | null;
  recipientName?: string | null;
  recipientPhone?: string | null;
  externalOrderNumber?: string | null;
  driverNote?: string | null;
  customerPaymentMethod?: CustomerPaymentMethod | null;
  requiresReturn: boolean;
  urgent: boolean;
  scheduledAt?: string | null;
}

function normalizeOptionalString(value: string | null | undefined): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

/**
 * Normaliza exclusivamente os campos textuais aceitos pela Partner API.
 * Nunca inclui `lat` ou `lng` mesmo que propriedades extras cheguem em runtime.
 */
function normalizeTextualAddress(
  address: PartnerDropoffAddressInput | PartnerReferenceAddressInput | null | undefined,
): Record<string, string | null> | null {
  if (!address) return null;
  return {
    city: normalizeOptionalString(address.city),
    complement: normalizeOptionalString(address.complement),
    number: normalizeOptionalString(address.number),
    referenceNote: normalizeOptionalString(address.referenceNote),
    state: normalizeOptionalString(address.state),
    street: normalizeOptionalString(address.street),
    zip: normalizeOptionalString(address.zip),
  };
}

function normalizeScheduledAt(value: string | null | undefined): string | null {
  const normalized = normalizeOptionalString(value);
  if (!normalized) return null;
  const epochMs = Date.parse(normalized);
  if (Number.isNaN(epochMs)) {
    return normalized;
  }
  return new Date(epochMs).toISOString();
}

function canonicalizeValue(value: unknown): unknown {
  if (value === undefined) return null;
  if (value === null || typeof value !== 'object') return value;
  if (Array.isArray(value)) {
    return value.map((item) => canonicalizeValue(item));
  }
  const source = value as Record<string, unknown>;
  const sorted: Record<string, unknown> = {};
  for (const key of Object.keys(source).sort()) {
    const entry = source[key];
    if (entry === undefined) continue;
    sorted[key] = canonicalizeValue(entry);
  }
  return sorted;
}

export function canonicalJsonStringify(value: unknown): string {
  return JSON.stringify(canonicalizeValue(value));
}

/**
 * Calcula SHA-256 determinístico dos campos relevantes normalizados da criação de entrega.
 * Não depende da ordem das propriedades recebidas e ignora diferenças irrelevantes
 * de fuso horário em `scheduledAt` ou ausência vs `null` em campos opcionais.
 */
export function computePartnerCreateRequestHash(
  input: PartnerCreateRequestHashInput,
): string {
  const canonicalPayload = {
    customerPaymentMethod: input.customerPaymentMethod ?? null,
    destinationKnownAtCreation: Boolean(input.destinationKnownAtCreation),
    driverNote: normalizeOptionalString(input.driverNote),
    dropoffAddress: input.destinationKnownAtCreation
      ? normalizeTextualAddress(input.dropoffAddress)
      : null,
    externalOrderId: input.externalOrderId.trim(),
    externalOrderNumber: normalizeOptionalString(input.externalOrderNumber),
    ...(input.quoteToken && { quoteToken: input.quoteToken }),
    recipientName: normalizeOptionalString(input.recipientName),
    recipientPhone: normalizeOptionalString(input.recipientPhone),
    referenceAddress: input.destinationKnownAtCreation
      ? null
      : normalizeTextualAddress(input.referenceAddress),
    requiresReturn: Boolean(input.requiresReturn),
    scheduledAt: normalizeScheduledAt(input.scheduledAt),
    serviceTypeId: input.serviceTypeId.trim(),
    urgent: Boolean(input.urgent),
  };

  return createHash('sha256')
    .update(canonicalJsonStringify(canonicalPayload), 'utf8')
    .digest('hex');
}
