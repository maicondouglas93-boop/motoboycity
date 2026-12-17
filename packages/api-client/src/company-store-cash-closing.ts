import type {
  FechamentoDeCaixaLoja,
  JobImpressaoLoja,
  PresetFechamentoCaixa,
} from '@motoboycity/types';
import { parseJsonOrThrow } from './api-error';
import { apiFetch } from './http';

export interface CompanyStoreCashClosingApiConfig {
  baseUrl: string;
}

export interface CompanyStoreCashClosingParams {
  preset?: PresetFechamentoCaixa;
  from?: string;
  to?: string;
  onlyDelivered?: boolean;
}

export interface CompanyStoreCashClosingPrintParams extends CompanyStoreCashClosingParams {
  copies?: number;
}

function buildQuery(params: CompanyStoreCashClosingParams): string {
  const qs = new URLSearchParams();
  if (params.preset) qs.set('preset', params.preset);
  if (params.from) qs.set('from', params.from);
  if (params.to) qs.set('to', params.to);
  if (params.onlyDelivered) qs.set('onlyDelivered', 'true');
  const raw = qs.toString();
  return raw ? `?${raw}` : '';
}

/** Fechamento de caixa do turno/dia da loja online (resumo e envio para impressora térmica). */
export function createCompanyStoreCashClosingApi({ baseUrl }: CompanyStoreCashClosingApiConfig) {
  const base = `${baseUrl}/company/store/cash-closing`;

  return {
    async get(
      accessToken: string,
      params: CompanyStoreCashClosingParams = {},
    ): Promise<FechamentoDeCaixaLoja> {
      const response = await apiFetch(`${base}${buildQuery(params)}`, {
        headers: { Authorization: `Bearer ${accessToken}` },
      });
      return parseJsonOrThrow<FechamentoDeCaixaLoja>(response);
    },

    async enqueuePrint(
      accessToken: string,
      params: CompanyStoreCashClosingPrintParams = {},
    ): Promise<JobImpressaoLoja> {
      const response = await apiFetch(`${base}/print`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${accessToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          preset: params.preset ?? 'HOJE',
          ...(params.from ? { from: params.from } : {}),
          ...(params.to ? { to: params.to } : {}),
          ...(params.onlyDelivered ? { onlyDelivered: true } : {}),
          ...(params.copies !== undefined ? { copies: params.copies } : {}),
        }),
      });
      return parseJsonOrThrow<JobImpressaoLoja>(response);
    },
  };
}
