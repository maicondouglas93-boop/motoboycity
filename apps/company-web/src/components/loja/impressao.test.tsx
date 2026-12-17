import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { ResumoImpressaoLoja } from '@motoboycity/types';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import LojaImpressaoPage from '@/app/(app)/loja/impressao/page';

const mocks = vi.hoisted(() => ({
  overview: vi.fn(),
  updateConfig: vi.fn(),
  issueAgentKey: vi.fn(),
  revokeAgentKey: vi.fn(),
  enqueueOrderPrint: vi.fn(),
  enqueueTestPrint: vi.fn(),
}));

vi.mock('@/lib/api-client', () => ({
  companyStorePrintingApi: {
    overview: mocks.overview,
    updateConfig: mocks.updateConfig,
    issueAgentKey: mocks.issueAgentKey,
    revokeAgentKey: mocks.revokeAgentKey,
    enqueueOrderPrint: mocks.enqueueOrderPrint,
    enqueueTestPrint: mocks.enqueueTestPrint,
  },
}));

function resumoExemplo(overrides: Partial<ResumoImpressaoLoja> = {}): ResumoImpressaoLoja {
  return {
    config: {
      enabled: false,
      trigger: 'AO_CHEGAR',
      copies: 1,
      autoCut: true,
      beepOnPrint: true,
    },
    agent: null,
    recentJobs: [],
    latestAgentVersion: '1.1.0',
    installerDownloadUrl:
      'https://github.com/maicondouglas93-boop/motoboycity/releases/latest/download/MOTOboyCity-Impressao-Setup.exe',
    ...overrides,
  };
}

function renderizar() {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  return render(
    <QueryClientProvider client={queryClient}>
      <LojaImpressaoPage />
    </QueryClientProvider>,
  );
}

describe('LojaImpressaoPage', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    window.localStorage.setItem('motoboycity.accessToken', 'token');
  });

  it('mostra botão de download, salva configuração de impressão e gera chave exibida uma única vez', async () => {
    const inicial = resumoExemplo();
    mocks.overview.mockResolvedValue(inicial);
    mocks.updateConfig.mockResolvedValue({
      enabled: true,
      trigger: 'AO_ACEITAR',
      copies: 2,
      autoCut: true,
      beepOnPrint: true,
    });
    mocks.issueAgentKey.mockResolvedValue({
      agent: {
        id: 'agent-1',
        name: 'Caixa principal',
        keyPrefix: 'a1b2c3d4',
        status: 'ACTIVE',
        online: false,
        lastSeenAt: null,
        printerName: null,
        printerMode: null,
        appVersion: null,
        createdAt: '2026-12-17T15:00:00.000Z',
      },
      agentKey: 'mbc_prt_a1b2c3d4_00112233445566778899aabbccddeeff0011223344556677',
    });

    renderizar();

    expect(await screen.findByText(/Nenhum programa pareado ainda/i)).toBeInTheDocument();
    const linkDownload = screen.getByRole('link', { name: /Baixar instalador Windows v1\.1\.0/i });
    expect(linkDownload).toHaveAttribute(
      'href',
      expect.stringContaining('MOTOboyCity-Impressao-Setup.exe'),
    );

    fireEvent.click(screen.getByRole('checkbox', { name: /Ativar impressão automática/i }));
    fireEvent.click(screen.getByLabelText(/Somente ao aceitar o pedido/i));
    fireEvent.change(screen.getByLabelText(/Quantidade de vias/i), { target: { value: '2' } });
    fireEvent.click(screen.getByRole('button', { name: /Salvar configurações/i }));

    await waitFor(() =>
      expect(mocks.updateConfig).toHaveBeenCalledWith('token', {
        enabled: true,
        trigger: 'AO_ACEITAR',
        copies: 2,
        autoCut: true,
        beepOnPrint: true,
      }),
    );

    fireEvent.click(screen.getByRole('button', { name: /Gerar chave de conexão/i }));

    await waitFor(() =>
      expect(mocks.issueAgentKey).toHaveBeenCalledWith('token', { name: 'Caixa principal' }),
    );
    expect(
      await screen.findByText('mbc_prt_a1b2c3d4_00112233445566778899aabbccddeeff0011223344556677'),
    ).toBeInTheDocument();
  });

  it('avisa quando o programa está desatualizado, envia teste remoto e reimprime pedido com falha', async () => {
    mocks.overview.mockResolvedValue(
      resumoExemplo({
        agent: {
          id: 'agent-1',
          name: 'Balcão',
          keyPrefix: 'deadbeef',
          status: 'ACTIVE',
          online: true,
          lastSeenAt: '2026-12-17T15:10:00.000Z',
          printerName: 'Elgin i9',
          printerMode: 'WINDOWS_RAW',
          appVersion: '1.0.0',
          createdAt: '2026-12-17T14:00:00.000Z',
        },
        recentJobs: [
          {
            id: 'job-1',
            documentType: 'ORDER',
            storeOrderId: 'order-99',
            orderNumber: 99,
            label: null,
            trigger: 'AUTO_ON_ARRIVAL',
            status: 'FAILED',
            copies: 1,
            attempts: 1,
            lastError: 'Impressora desligada',
            claimedAt: '2026-12-17T15:05:00.000Z',
            printedAt: null,
            createdAt: '2026-12-17T15:04:00.000Z',
          },
          {
            id: 'job-close-1',
            documentType: 'CASH_CLOSING',
            storeOrderId: null,
            orderNumber: null,
            label: 'Fechamento de caixa · Hoje',
            trigger: 'MANUAL',
            status: 'PRINTED',
            copies: 1,
            attempts: 1,
            lastError: null,
            claimedAt: '2026-12-17T15:06:00.000Z',
            printedAt: '2026-12-17T15:06:02.000Z',
            createdAt: '2026-12-17T15:05:50.000Z',
          },
        ],
      }),
    );
    mocks.enqueueOrderPrint.mockResolvedValue({
      id: 'job-2',
      documentType: 'ORDER',
      storeOrderId: 'order-99',
      orderNumber: 99,
      label: null,
      trigger: 'MANUAL',
      status: 'PENDING',
      copies: 1,
      attempts: 0,
      lastError: null,
      claimedAt: null,
      printedAt: null,
      createdAt: '2026-12-17T15:11:00.000Z',
    });
    mocks.enqueueTestPrint.mockResolvedValue({
      id: 'job-test-1',
      documentType: 'TEST',
      storeOrderId: null,
      orderNumber: null,
      label: 'Teste de impressão (painel web)',
      trigger: 'MANUAL',
      status: 'PENDING',
      copies: 1,
      attempts: 0,
      lastError: null,
      claimedAt: null,
      printedAt: null,
      createdAt: '2026-12-17T15:12:00.000Z',
    });

    renderizar();

    expect(await screen.findByText('Online')).toBeInTheDocument();
    expect(screen.getByText(/Nova versão v1\.1\.0 disponível/i)).toBeInTheDocument();
    expect(screen.getByText('Elgin i9')).toBeInTheDocument();
    expect(screen.getByText('Pedido #99')).toBeInTheDocument();
    expect(screen.getByText('Fechamento de caixa · Hoje')).toBeInTheDocument();
    expect(screen.getByText(/Impressora desligada/)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /Enviar teste de impressão/i }));
    await waitFor(() => expect(mocks.enqueueTestPrint).toHaveBeenCalledWith('token'));
    expect(
      await screen.findByText(/Teste enviado para a fila da impressora/i),
    ).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /Reimprimir/i }));

    await waitFor(() =>
      expect(mocks.enqueueOrderPrint).toHaveBeenCalledWith('token', 'order-99', undefined),
    );
    expect(await screen.findByRole('button', { name: /Reenviado/i })).toBeInTheDocument();
  });
});
