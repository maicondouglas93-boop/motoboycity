import type {
  CreatePartnerApiKeyResult,
  PartnerApiKeyItem,
  RotatePartnerApiKeyResult,
} from '@motoboycity/types';
import type {
  CreatePartnerApiKeyPayload,
  RevokePartnerApiKeyPayload,
  RotatePartnerApiKeyPayload,
} from '@motoboycity/validation';
import { parseJsonOrThrow } from './api-error';
import { apiFetch } from './http';

export interface AdminPartnerKeysApiConfig {
  baseUrl: string;
}

export function createAdminPartnerKeysApi({ baseUrl }: AdminPartnerKeysApiConfig) {
  function withAuth(accessToken: string) {
    return { Authorization: `Bearer ${accessToken}` };
  }

  return {
    async list(accessToken: string, companyId: string): Promise<PartnerApiKeyItem[]> {
      const response = await apiFetch(
        `${baseUrl}/admin/companies/${encodeURIComponent(companyId)}/partner-keys`,
        {
          headers: withAuth(accessToken),
        },
      );
      return parseJsonOrThrow<PartnerApiKeyItem[]>(response);
    },

    async create(
      accessToken: string,
      companyId: string,
      payload: CreatePartnerApiKeyPayload,
    ): Promise<CreatePartnerApiKeyResult> {
      const response = await apiFetch(
        `${baseUrl}/admin/companies/${encodeURIComponent(companyId)}/partner-keys`,
        {
          method: 'POST',
          headers: { ...withAuth(accessToken), 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
        },
      );
      return parseJsonOrThrow<CreatePartnerApiKeyResult>(response);
    },

    async revoke(
      accessToken: string,
      companyId: string,
      keyId: string,
      payload: RevokePartnerApiKeyPayload,
    ): Promise<PartnerApiKeyItem> {
      const response = await apiFetch(
        `${baseUrl}/admin/companies/${encodeURIComponent(companyId)}/partner-keys/${encodeURIComponent(keyId)}/revoke`,
        {
          method: 'PATCH',
          headers: { ...withAuth(accessToken), 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
        },
      );
      return parseJsonOrThrow<PartnerApiKeyItem>(response);
    },

    async rotate(
      accessToken: string,
      companyId: string,
      keyId: string,
      payload: RotatePartnerApiKeyPayload = {},
    ): Promise<RotatePartnerApiKeyResult> {
      const response = await apiFetch(
        `${baseUrl}/admin/companies/${encodeURIComponent(companyId)}/partner-keys/${encodeURIComponent(keyId)}/rotate`,
        {
          method: 'POST',
          headers: { ...withAuth(accessToken), 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
        },
      );
      return parseJsonOrThrow<RotatePartnerApiKeyResult>(response);
    },
  };
}
