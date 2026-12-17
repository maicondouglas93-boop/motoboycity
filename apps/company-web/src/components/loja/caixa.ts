'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type {
  CompanyStoreCashClosingParams,
  CompanyStoreCashClosingPrintParams,
} from '@motoboycity/api-client';
import { companyStoreCashClosingApi } from '@/lib/api-client';
import { session } from '@/lib/session';
import { CHAVE_DA_IMPRESSAO } from './impressao';

export const CHAVE_DO_CAIXA = ['company', 'store', 'cash-closing'] as const;

export function useFechamentoDeCaixa(
  params: CompanyStoreCashClosingParams,
  options?: { enabled?: boolean },
) {
  const token = session.getToken();
  const enabled = (options?.enabled ?? true) && Boolean(token);
  return useQuery({
    queryKey: [...CHAVE_DO_CAIXA, params] as const,
    queryFn: () => companyStoreCashClosingApi.get(token as string, params),
    enabled,
    retry: false,
  });
}

export function useImprimirFechamentoDeCaixa() {
  const token = session.getToken();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (params: CompanyStoreCashClosingPrintParams) =>
      companyStoreCashClosingApi.enqueuePrint(token as string, params),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: CHAVE_DA_IMPRESSAO });
    },
  });
}
