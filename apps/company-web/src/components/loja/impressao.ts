'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { ConfiguracaoImpressaoLoja, ModoImpressora } from '@motoboycity/types';
import { companyStorePrintingApi } from '@/lib/api-client';
import { session } from '@/lib/session';

export const CHAVE_DA_IMPRESSAO = ['company', 'store', 'printing'] as const;

export function useImpressaoDaLoja(options?: { refetchInterval?: number | false }) {
  const token = session.getToken();
  return useQuery({
    queryKey: CHAVE_DA_IMPRESSAO,
    queryFn: () => companyStorePrintingApi.overview(token as string),
    enabled: Boolean(token),
    refetchInterval: options?.refetchInterval ?? 15_000,
    retry: false,
  });
}

export function useSalvarConfigImpressao() {
  const token = session.getToken();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (payload: ConfiguracaoImpressaoLoja) =>
      companyStorePrintingApi.updateConfig(token as string, payload),
    onSuccess: (config) => {
      queryClient.setQueryData(CHAVE_DA_IMPRESSAO, (atual: unknown) => {
        if (!atual || typeof atual !== 'object') return atual;
        return { ...(atual as Record<string, unknown>), config };
      });
      void queryClient.invalidateQueries({ queryKey: CHAVE_DA_IMPRESSAO });
    },
  });
}

export function useGerarChaveImpressao() {
  const token = session.getToken();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (name: string) => companyStorePrintingApi.issueAgentKey(token as string, { name }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: CHAVE_DA_IMPRESSAO });
    },
  });
}

export function useRevogarChaveImpressao() {
  const token = session.getToken();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: () => companyStorePrintingApi.revokeAgentKey(token as string),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: CHAVE_DA_IMPRESSAO });
    },
  });
}

export function useEnviarPedidoImpressora() {
  const token = session.getToken();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ orderId, copies }: { orderId: string; copies?: number }) =>
      companyStorePrintingApi.enqueueOrderPrint(
        token as string,
        orderId,
        copies !== undefined ? { copies } : undefined,
      ),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: CHAVE_DA_IMPRESSAO });
    },
  });
}

export function rotuloModoImpressora(modo: ModoImpressora | null): string {
  if (modo === 'WINDOWS_RAW') return 'USB / Spooler Windows (ESC/POS)';
  if (modo === 'NETWORK_TCP') return 'Rede TCP/IP (porta 9100)';
  if (modo === 'WINDOWS_DRIVER') return 'Driver Windows (silencioso)';
  return 'Impressora ainda não informada';
}
