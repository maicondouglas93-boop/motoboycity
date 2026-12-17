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

export function useEnviarTesteImpressora() {
  const token = session.getToken();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: () => companyStorePrintingApi.enqueueTestPrint(token as string),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: CHAVE_DA_IMPRESSAO });
    },
  });
}

export function versaoDesatualizada(
  atual: string | null | undefined,
  maisRecente: string | null | undefined,
): boolean {
  if (!atual || !maisRecente) return false;
  const parse = (v: string): [number, number, number] | null => {
    const m = v.trim().match(/^v?(\d+)\.(\d+)\.(\d+)/);
    return m ? [Number(m[1]), Number(m[2]), Number(m[3])] : null;
  };
  const a = parse(atual);
  const b = parse(maisRecente);
  if (!a || !b) return false;
  if (a[0] !== b[0]) return a[0] < b[0];
  if (a[1] !== b[1]) return a[1] < b[1];
  return a[2] < b[2];
}

export function rotuloModoImpressora(modo: ModoImpressora | null): string {
  if (modo === 'WINDOWS_RAW') return 'USB / Spooler Windows (ESC/POS)';
  if (modo === 'NETWORK_TCP') return 'Rede TCP/IP (porta 9100)';
  if (modo === 'WINDOWS_DRIVER') return 'Driver Windows (silencioso)';
  return 'Impressora ainda não informada';
}
