import type { CustomerPaymentMethod, DeliveryStatus } from './delivery.js';

export const PARTNER_API_SCOPES = [
  'deliveries:create',
  'deliveries:read',
  'deliveries:cancel',
  'quotes:read',
] as const;

export type PartnerApiScope = (typeof PARTNER_API_SCOPES)[number];

export type PartnerApiKeyStatus = 'ACTIVE' | 'REVOKED';

export interface PartnerApiKeyItem {
  id: string;
  companyId: string;
  name: string;
  partnerSystem: string;
  keyPrefix: string;
  scopes: PartnerApiScope[];
  defaultServiceTypeId: string | null;
  rateLimitPerMinute: number | null;
  status: PartnerApiKeyStatus;
  expiresAt: string | null;
  lastUsedAt: string | null;
  createdAt: string;
  revokedAt: string | null;
  revocationReason: string | null;
}

export interface CreatePartnerApiKeyResult {
  key: PartnerApiKeyItem;
  apiKey: string;
}

export interface RotatePartnerApiKeyResult {
  revokedKeyId: string;
  key: PartnerApiKeyItem;
  apiKey: string;
}

export interface PartnerCredentialCompany {
  id: string;
  tradeName: string;
}

export interface PartnerCredentialInfo {
  apiKeyId: string;
  keyPrefix: string;
  company: PartnerCredentialCompany;
  partnerSystem: string;
  scopes: PartnerApiScope[];
  defaultServiceTypeId: string | null;
  rateLimitPerMinute: number;
}

export const PARTNER_PRICING_STATUSES = ['CALCULATED', 'PENDING_DELIVERY'] as const;

export type PartnerPricingStatus = (typeof PARTNER_PRICING_STATUSES)[number];

export const PARTNER_DELIVERY_FAILURE_REASONS = [
  'RECIPIENT_ABSENT',
  'ADDRESS_NOT_FOUND',
  'RECIPIENT_REFUSED',
  'OTHER',
] as const;

export type PartnerDeliveryFailureReason =
  (typeof PARTNER_DELIVERY_FAILURE_REASONS)[number];

export type PartnerDeliveryPaymentMethod = 'BILLED' | 'ONLINE';

export interface PartnerDeliveryAddress {
  street: string | null;
  number: string | null;
  complement: string | null;
  city: string | null;
  state: string | null;
  zip: string | null;
  referenceNote: string | null;
}

export interface PartnerDeliveryDriver {
  name: string;
}

export interface PartnerDeliveryStatusHistoryItem {
  fromStatus: DeliveryStatus | null;
  toStatus: DeliveryStatus;
  changedAt: string;
}

export interface PartnerDeliveryListItem {
  id: string;
  displayNumber: number;
  externalOrderId: string;
  externalOrderNumber: string | null;
  partnerSystem: string;
  status: DeliveryStatus;
  serviceTypeId: string;
  serviceTypeName: string;
  destinationKnownAtCreation: boolean;
  pricingStatus: PartnerPricingStatus;
  distanceKm: number | null;
  totalValue: number | null;
  returnValue: number | null;
  surchargeLabel: string | null;
  surchargeValue: number | null;
  paymentMethod: PartnerDeliveryPaymentMethod;
  requiresReturn: boolean;
  urgent: boolean;
  recipientName: string | null;
  customerPaymentMethod: CustomerPaymentMethod | null;
  scheduledAt: string | null;
  statusChangedAt: string;
  createdAt: string;
}

export interface PartnerDeliveryResponse extends PartnerDeliveryListItem {
  recipientPhone: string | null;
  driverNote: string | null;
  cashToReturn: number | null;
  failureReason: PartnerDeliveryFailureReason | null;
  pickupAddress: PartnerDeliveryAddress | null;
  dropoffAddress: PartnerDeliveryAddress | null;
  driver: PartnerDeliveryDriver | null;
  statusHistory: PartnerDeliveryStatusHistoryItem[];
}

export interface PartnerDeliveryListFilters {
  page?: number;
  pageSize?: number;
  status?: DeliveryStatus;
  externalOrderId?: string;
  from?: string;
  to?: string;
}

export interface PartnerDeliveryListResponse {
  items: PartnerDeliveryListItem[];
  page: number;
  pageSize: number;
  total: number;
}

export interface PartnerReferenceAddressInput {
  street: string;
  number: string;
  complement?: string;
  city: string;
  state: string;
  zip: string;
  referenceNote?: string;
}

/**
 * Endereço textual de destino aceito pela Partner API no Modo A.
 * Coordenadas arbitrárias do ERP não são aceitas; o backend geocodifica o endereço
 * textual via Google Maps dentro do fluxo existente.
 */
export type PartnerDropoffAddressInput = PartnerReferenceAddressInput;

export interface QuotePartnerDeliveryRequest {
  externalOrderId: string;
  serviceTypeId?: string;
  destinationKnownAtCreation?: true;
  dropoffAddress: PartnerDropoffAddressInput;
  requiresReturn?: boolean;
  scheduledAt?: string;
}

export interface PartnerDeliveryQuote {
  quoteToken: string;
  expiresAt: string;
  externalOrderId: string;
  serviceTypeId: string;
  currency: 'BRL';
  distanceKm: number;
  totalValue: number;
  returnValue: number | null;
  surchargeLabel: string | null;
  surchargeValue: number | null;
}

export interface CreatePartnerDeliveryRequest {
  externalOrderId: string;
  serviceTypeId?: string;
  quoteToken?: string;
  destinationKnownAtCreation?: boolean;
  dropoffAddress?: PartnerDropoffAddressInput;
  referenceAddress?: PartnerReferenceAddressInput;
  recipientName?: string;
  recipientPhone?: string;
  externalOrderNumber?: string;
  driverNote?: string;
  customerPaymentMethod?: CustomerPaymentMethod;
  requiresReturn?: boolean;
  urgent?: boolean;
  scheduledAt?: string;
}

export interface CancelPartnerDeliveryRequest {
  reason?: string;
}

export interface PartnerApiErrorDetail {
  field?: string;
  message: string;
}

export interface PartnerApiErrorBody {
  error: {
    code: string;
    message: string;
    retryable: boolean;
    details?: PartnerApiErrorDetail[];
    requestId: string;
  };
}
