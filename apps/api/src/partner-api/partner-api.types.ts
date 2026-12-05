import type { PartnerApiScope } from '@motoboycity/types';

export interface AuthenticatedPartnerContext {
  apiKeyId: string;
  keyPrefix: string;
  companyId: string;
  companyTradeName: string;
  companyRegionId: string;
  partnerSystem: string;
  scopes: PartnerApiScope[];
  defaultServiceTypeId: string | null;
  rateLimitPerMinute: number | null;
}

export interface PartnerHttpRequest {
  headers: Record<string, string | string[] | undefined>;
  ip?: string;
  socket?: { remoteAddress?: string };
  partner?: AuthenticatedPartnerContext;
}

export interface PartnerHttpResponse {
  status: (code: number) => PartnerHttpResponse;
  json: (body: unknown) => unknown;
  getHeader?: (name: string) => number | string | string[] | undefined;
  setHeader?: (name: string, value: string) => void;
}
