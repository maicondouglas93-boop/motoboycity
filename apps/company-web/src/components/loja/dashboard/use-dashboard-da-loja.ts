'use client';

import { useMutation, useQuery } from '@tanstack/react-query';
import type { ExportacaoDashboardTipo } from '@motoboycity/types';
import type { StoreDashboardRequestParams } from '@motoboycity/api-client';
import { companyStoreDashboardApi } from '@/lib/api-client';
import { session } from '@/lib/session';

export function chaveDoDashboardDaLoja(params: StoreDashboardRequestParams) {
  return [
    'company',
    'store',
    'dashboard',
    params.from ?? '',
    params.to ?? '',
    params.channel ?? 'ALL',
    params.modality ?? 'ALL',
  ] as const;
}

export function useDashboardDaLoja(params: StoreDashboardRequestParams) {
  const token = session.getToken();
  return useQuery({
    queryKey: chaveDoDashboardDaLoja(params),
    queryFn: () => companyStoreDashboardApi.overview(token as string, params),
    enabled: Boolean(token),
    staleTime: 30_000,
    refetchInterval: 60_000,
  });
}

export function useExportarDashboardLoja() {
  const token = session.getToken();
  return useMutation({
    mutationFn: async (
      params: StoreDashboardRequestParams & { kind: ExportacaoDashboardTipo },
    ) => {
      const result = await companyStoreDashboardApi.exportCsv(token as string, params);
      if (typeof window !== 'undefined' && typeof document !== 'undefined') {
        const blob = new Blob([result.content], { type: 'text/csv;charset=utf-8;' });
        const url = URL.createObjectURL(blob);
        const link = document.createElement('a');
        link.href = url;
        link.download = result.filename;
        document.body.appendChild(link);
        link.click();
        link.remove();
        URL.revokeObjectURL(url);
      }
      return result;
    },
  });
}
