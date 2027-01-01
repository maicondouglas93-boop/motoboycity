import type { CompanySeasonalThemeState } from '@motoboycity/types';
import { parseJsonOrThrow } from './api-error';
import { apiFetch } from './http';

export function createCompanySeasonalThemeApi({ baseUrl }: { baseUrl: string }) {
  return {
    async get(accessToken: string): Promise<CompanySeasonalThemeState> {
      const response = await apiFetch(`${baseUrl}/company/seasonal-theme`, {
        headers: { Authorization: `Bearer ${accessToken}` },
      });
      return parseJsonOrThrow<CompanySeasonalThemeState>(response);
    },
  };
}
