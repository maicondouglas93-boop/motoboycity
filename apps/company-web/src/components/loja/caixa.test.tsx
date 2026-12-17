import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { FechamentoDeCaixaLoja } from '@motoboycity/types';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import LojaCaixaPage from '@/app/(app)/loja/caixa/page';

const mocks = vi.hoisted(() => ({
  getClosing: vi.fn(),
  enqueuePrint: vi.fn(),
  printingOverview: vi.fn(),
}));

vi.mock('@/lib/api-client', () => ({
  companyStoreCashClosingApi: {
    get: mocks.getClosing,
    enqueuePrint: mocks.enqueuePrint,
  },
  companyStorePrintingApi: {
    overview: mocks.printingOverview,
  },
}));

function fechamentoExemplo(): FechamentoDeCaixaLoja {
  return {
    storeName: 'Lá na Vita Delivery',
    generatedAt: '2026-12-17T23:30:00.000Z',
    period: {
      preset: 'HOJE',
      label: 'Hoje · 17/12/2026',
      fromIso: '2026-12-17T03:00:00.000Z',
      toIso: '2026-12-17T23:30:00.000Z',
      fromLocal: '17/12/2026, 00:00',
      toLocal: '17/12/2026, 20:30',
      onlyDelivered: false,
    },
    summary: {
      validOrdersCount: 8,
      deliveredCount: 7,
      inProgressCount: 1,
      inProgressTotal: 32,
      cancelledCount: 1,
      cancelledTotal: 45,
      grossItemsSubtotal: 410,
      promotionsDiscount: 10,
      couponDiscount: 15,
      totalDiscounts: 25,
      deliveryFeesTotal: 36,
      netSalesTotal: 421,
      averageTicket: 52.63,
    },
    cash: {
      ordersCount: 3,
      expectedInDrawer: 138.5,
      ordersWithChangeCount: 2,
      totalChangeNeeded: 21.5,
      totalTendered: 160,
    },
    pixDireto: {
      confirmedCount: 1,
      confirmedTotal: 55,
      pendingCount: 1,
      pendingTotal: 32,
    },
    byPaymentGroup: [],
    byPaymentMethod: [
      {
        method: 'PIX_ONLINE',
        label: 'Pix online',
        group: 'PIX_ONLINE',
        ordersCount: 3,
        total: 195.5,
        sharePercent: 46.4,
      },
      {
        method: 'DINHEIRO',
        label: 'Dinheiro',
        group: 'DINHEIRO',
        ordersCount: 3,
        total: 138.5,
        sharePercent: 32.9,
      },
      {
        method: 'PIX_DIRETO',
        label: 'Pix direto (loja)',
        group: 'PIX_DIRETO',
        ordersCount: 2,
        total: 87,
        sharePercent: 20.7,
      },
    ],
    deliveries: {
      storeCourierCount: 4,
      storeCourierFees: 24,
      storeCourierOrdersTotal: 220,
      storeCourierCashToCollect: 105,
      motoboyCityCount: 2,
      motoboyCityFeesCharged: 12,
      motoboyCityRideCost: 16,
      motoboyCityNetBalance: -4,
      pickupCount: 2,
      pickupTotal: 85,
    },
    byChannel: {
      onlineCount: 6,
      onlineTotal: 340,
      manualCount: 2,
      manualTotal: 81,
    },
    inProgressOrders: [
      {
        id: 'o-open',
        number: 55,
        stage: 'EM_PREPARO',
        customerName: 'Lucas',
        total: 32,
        paymentLabel: 'Pix direto (loja)',
        createdAt: '2026-12-17T23:10:00.000Z',
      },
    ],
    cancelledOrders: [
      {
        id: 'o-canc',
        number: 48,
        createdAt: '2026-12-17T21:00:00.000Z',
        customerName: 'Marina',
        total: 45,
        paymentMethod: 'DINHEIRO',
        paymentLabel: 'Dinheiro',
        cancelledBy: 'LOJA',
        reason: 'Item em falta',
      },
    ],
  };
}

function renderizar() {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  return render(
    <QueryClientProvider client={queryClient}>
      <LojaCaixaPage />
    </QueryClientProvider>,
  );
}

describe('LojaCaixaPage', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    window.localStorage.setItem('motoboycity.accessToken', 'token');
    mocks.getClosing.mockResolvedValue(fechamentoExemplo());
    mocks.printingOverview.mockResolvedValue({
      config: { enabled: true, trigger: 'AO_CHEGAR', copies: 1, autoCut: true, beepOnPrint: true },
      agent: {
        id: 'agent-1',
        name: 'Caixa',
        keyPrefix: 'abcd1234',
        status: 'ACTIVE',
        online: true,
        lastSeenAt: '2026-12-17T23:29:00.000Z',
        printerName: 'Elgin i9',
        printerMode: 'WINDOWS_RAW',
        appVersion: '1.1.0',
        createdAt: '2026-12-17T10:00:00.000Z',
      },
      recentJobs: [],
      latestAgentVersion: '1.1.0',
      installerDownloadUrl: 'https://example.com/setup.exe',
    });
    mocks.enqueuePrint.mockResolvedValue({
      id: 'job-close-1',
      documentType: 'CASH_CLOSING',
      storeOrderId: null,
      orderNumber: null,
      label: 'Fechamento de caixa · Hoje · 17/12/2026',
      trigger: 'MANUAL',
      status: 'PENDING',
      copies: 1,
      attempts: 0,
      lastError: null,
      claimedAt: null,
      printedAt: null,
      createdAt: '2026-12-17T23:31:00.000Z',
    });
  });

  it('exibe gaveta, alertas de pedidos abertos/Pix pendente, acerto de motoboy e imprime na térmica', async () => {
    renderizar();

    expect(await screen.findByText(/Dinheiro esperado na gaveta/i)).toBeInTheDocument();
    expect(screen.getAllByText(/138,50/).length).toBeGreaterThan(0);
    expect(screen.getByText(/1 pedido ainda em andamento/i)).toBeInTheDocument();
    expect(screen.getByText(/1 Pix direto aguardando confirmação/i)).toBeInTheDocument();
    expect(screen.getByText(/#55 \(Em preparo\)/)).toBeInTheDocument();
    expect(screen.getByText(/Item em falta/)).toBeInTheDocument();
    expect(screen.getByText(/24,00/)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /Imprimir na térmica \(80 mm\)/i }));

    await waitFor(() =>
      expect(mocks.enqueuePrint).toHaveBeenCalledWith('token', {
        preset: 'HOJE',
        onlyDelivered: false,
      }),
    );
    expect(
      await screen.findByText(/Fechamento enviado para a impressora térmica da loja!/i),
    ).toBeInTheDocument();
  });

  it('troca preset para Ontem e atualiza consulta com onlyDelivered', async () => {
    renderizar();
    await screen.findByText(/Dinheiro esperado na gaveta/i);

    fireEvent.click(screen.getByRole('button', { name: 'Ontem' }));
    await waitFor(() =>
      expect(mocks.getClosing).toHaveBeenCalledWith('token', {
        preset: 'ONTEM',
        onlyDelivered: false,
      }),
    );

    fireEvent.click(screen.getByRole('checkbox', { name: /Considerar apenas pedidos já entregues/i }));
    await waitFor(() =>
      expect(mocks.getClosing).toHaveBeenCalledWith('token', {
        preset: 'ONTEM',
        onlyDelivered: true,
      }),
    );
  });
});
