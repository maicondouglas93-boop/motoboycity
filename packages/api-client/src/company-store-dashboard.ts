import type {
  CanalPedidoDashboard,
  DashboardDaLoja,
  ExportacaoDashboardTipo,
  ModalidadeDashboard,
} from '@motoboycity/types';
import { ApiError, parseJsonOrThrow } from './api-error';
import { apiFetch, notifyUnauthorized } from './http';

export interface CompanyStoreDashboardApiConfig {
  baseUrl: string;
}

export interface StoreDashboardRequestParams {
  from?: string;
  to?: string;
  channel?: CanalPedidoDashboard;
  modality?: ModalidadeDashboard;
}

function buildQuery(params: StoreDashboardRequestParams & { kind?: ExportacaoDashboardTipo }): string {
  const qs = new URLSearchParams();
  if (params.from) qs.set('from', params.from);
  if (params.to) qs.set('to', params.to);
  if (params.channel && params.channel !== 'ALL') qs.set('channel', params.channel);
  if (params.modality && params.modality !== 'ALL') qs.set('modality', params.modality);
  if (params.kind) qs.set('kind', params.kind);
  const text = qs.toString();
  return text ? `?${text}` : '';
}

/** Dashboard analítico e exportação CSV da loja online. */
export function createCompanyStoreDashboardApi({ baseUrl }: CompanyStoreDashboardApiConfig) {
  const base = `${baseUrl}/company/store/dashboard`;

  return {
    async overview(
      accessToken: string,
      params: StoreDashboardRequestParams = {},
    ): Promise<DashboardDaLoja> {
      const response = await apiFetch(`${base}${buildQuery(params)}`, {
        headers: { Authorization: `Bearer ${accessToken}` },
      });
      return parseJsonOrThrow<DashboardDaLoja>(response);
    },

    async exportCsv(
      accessToken: string,
      params: StoreDashboardRequestParams & { kind: ExportacaoDashboardTipo },
    ): Promise<{ filename: string; content: string }> {
      const response = await apiFetch(`${base}/export${buildQuery(params)}`, {
        headers: { Authorization: `Bearer ${accessToken}` },
      });
      if (!response.ok) {
        if (response.status === 401) notifyUnauthorized();
        const text = await response.text();
        let message = 'Não foi possível exportar os dados da loja.';
        try {
          const body = JSON.parse(text) as { message?: string | string[] };
          if (typeof body.message === 'string') message = body.message;
          else if (Array.isArray(body.message) && body.message[0]) message = body.message[0];
        } catch {
          if (text.trim()) message = text.trim();
        }
        throw new ApiError(response.status, { message });
      }
      const disposition = response.headers.get('content-disposition') ?? '';
      const match = /filename="?([^"]+)"?/i.exec(disposition);
      const filename = match?.[1] ?? `loja-${params.kind}.csv`;
      const content = await response.text();
      return { filename, content };
    },
  };
}
