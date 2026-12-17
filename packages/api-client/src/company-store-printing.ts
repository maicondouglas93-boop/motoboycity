import type {
  ConfiguracaoImpressaoLoja,
  JobImpressaoLoja,
  NovaChaveAgenteImpressao,
  ResumoImpressaoLoja,
} from '@motoboycity/types';
import type {
  CreateStorePrintAgentPayload,
  StoreManualPrintPayload,
  StorePrintConfigPayload,
} from '@motoboycity/validation';
import { parseJsonOrThrow } from './api-error';
import { apiFetch } from './http';
import { semCorpoOuErro } from './web-push';

export interface CompanyStorePrintingApiConfig {
  baseUrl: string;
}

/** Configuração, pareamento do programa desktop e fila de impressão automática da loja online. */
export function createCompanyStorePrintingApi({ baseUrl }: CompanyStorePrintingApiConfig) {
  const base = `${baseUrl}/company/store/printing`;

  return {
    async overview(accessToken: string): Promise<ResumoImpressaoLoja> {
      const response = await apiFetch(base, {
        headers: { Authorization: `Bearer ${accessToken}` },
      });
      return parseJsonOrThrow<ResumoImpressaoLoja>(response);
    },

    async updateConfig(
      accessToken: string,
      payload: StorePrintConfigPayload,
    ): Promise<ConfiguracaoImpressaoLoja> {
      const response = await apiFetch(`${base}/config`, {
        method: 'PUT',
        headers: {
          Authorization: `Bearer ${accessToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(payload),
      });
      return parseJsonOrThrow<ConfiguracaoImpressaoLoja>(response);
    },

    async issueAgentKey(
      accessToken: string,
      payload?: Partial<CreateStorePrintAgentPayload>,
    ): Promise<NovaChaveAgenteImpressao> {
      const response = await apiFetch(`${base}/agent/token`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${accessToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(payload ?? {}),
      });
      return parseJsonOrThrow<NovaChaveAgenteImpressao>(response);
    },

    async revokeAgentKey(accessToken: string): Promise<void> {
      const response = await apiFetch(`${base}/agent/token`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${accessToken}` },
      });
      await semCorpoOuErro(response);
    },

    async enqueueTestPrint(accessToken: string): Promise<JobImpressaoLoja> {
      const response = await apiFetch(`${base}/test`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${accessToken}`,
        },
      });
      return parseJsonOrThrow<JobImpressaoLoja>(response);
    },

    async enqueueOrderPrint(
      accessToken: string,
      storeOrderId: string,
      payload?: StoreManualPrintPayload,
    ): Promise<JobImpressaoLoja> {
      const response = await apiFetch(`${baseUrl}/company/store/orders/${storeOrderId}/print`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${accessToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(payload ?? {}),
      });
      return parseJsonOrThrow<JobImpressaoLoja>(response);
    },
  };
}
