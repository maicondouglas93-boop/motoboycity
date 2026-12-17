import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { DashboardDaLoja } from '@motoboycity/types';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import LojaDashboardPage from '@/app/(app)/loja/dashboard/page';

const mocks = vi.hoisted(() => ({
  overview: vi.fn(),
  exportCsv: vi.fn(),
  replace: vi.fn(),
  searchParams: new URLSearchParams('from=2026-12-10&to=2026-12-16'),
}));

vi.mock('next/navigation', () => ({
  useRouter: () => ({ replace: mocks.replace }),
  usePathname: () => '/loja/dashboard',
  useSearchParams: () => mocks.searchParams,
}));

vi.mock('@/lib/api-client', () => ({
  companyStoreDashboardApi: {
    overview: mocks.overview,
    exportCsv: mocks.exportCsv,
  },
}));

function sampleDashboard(overrides: Partial<DashboardDaLoja> = {}): DashboardDaLoja {
  return {
    generatedAt: '2026-12-17T13:00:00.000Z',
    period: {
      from: '2026-12-10',
      to: '2026-12-16',
      days: 7,
      live: false,
      previousFrom: '2026-12-03',
      previousTo: '2026-12-09',
    },
    filters: { channel: 'ALL', modality: 'ALL' },
    store: {
      configured: true,
      slug: 'acai-central',
      name: 'Açaí Central',
      acceptsOrders: true,
    },
    liveNow: {
      pendingAcceptCount: 2,
      inProgressCount: 4,
      pendingDirectPixCount: 1,
      failedRefundCount: 0,
      lowStockCount: 1,
      outOfStockCount: 0,
      pausedProductsCount: 0,
      pausedCategoriesCount: 0,
      activeProductsCount: 18,
      printer: {
        paired: true,
        online: true,
        agentName: 'Caixa principal',
        printerName: 'Elgin i9',
        printedLast24h: 25,
        failedLast24h: 0,
      },
    },
    kpis: {
      revenue: { current: 1850.5, previous: 1500, deltaPercent: 23.4 },
      itemsSubtotal: 1750.5,
      deliveryFees: 150,
      couponDiscounts: 50,
      promoDiscounts: 80,
      totalDiscounts: 130,
      discountRatePercent: 7.1,
      validOrders: { current: 50, previous: 40, deltaPercent: 25 },
      onlineOrdersCount: 42,
      manualOrdersCount: 8,
      averageOrdersPerDay: 7.1,
      averageTicket: { current: 37.01, previous: 37.5, deltaPercent: -1.3 },
      averageItemsPerOrder: 2.3,
      cancellationRate: { current: 3.8, previous: 7.0, deltaPercent: -45.7 },
      cancelledOrdersCount: 2,
      cancelledValue: 64,
      cancelledByStore: 1,
      cancelledByCustomer: 1,
      cancelledBySystem: 0,
      uniqueCustomers: { current: 34, previous: 28, deltaPercent: 21.4 },
      newCustomersCount: 14,
      returningCustomersCount: 20,
      repeatRatePercent: 58.8,
    },
    series: {
      granularity: 'DAY',
      points: [
        {
          key: '2026-12-10',
          label: '10/12',
          revenue: 300,
          orders: 8,
          cancelled: 0,
          previousRevenue: 240,
          previousOrders: 6,
        },
        {
          key: '2026-12-11',
          label: '11/12',
          revenue: 420,
          orders: 11,
          cancelled: 1,
          previousRevenue: 310,
          previousOrders: 9,
        },
      ],
    },
    demand: {
      matrix: [{ weekday: 5, band: 'NOITE', orders: 18, revenue: 680 }],
      byHour: [{ hour: 20, orders: 14, revenue: 510 }],
      topHours: [{ hour: 20, orders: 14, revenue: 510 }],
      peakWeekday: { weekday: 5, orders: 18, revenue: 680 },
    },
    catalog: {
      topByRevenue: [
        {
          productId: 'p1',
          name: 'Açaí 500ml',
          categoryName: 'Açaís',
          units: 45,
          orders: 38,
          revenue: 1125,
          sharePercent: 64.3,
          stock: 4,
          available: true,
          published: true,
        },
      ],
      topByUnits: [
        {
          productId: 'p1',
          name: 'Açaí 500ml',
          categoryName: 'Açaís',
          units: 45,
          orders: 38,
          revenue: 1125,
          sharePercent: 64.3,
          stock: 4,
          available: true,
          published: true,
        },
      ],
      unsoldProducts: [
        { productId: 'p2', name: 'Água com gás', categoryName: 'Bebidas', stock: 12 },
      ],
      categories: [
        { categoryId: 'c1', name: 'Açaís', paused: false, units: 45, revenue: 1125, sharePercent: 64.3 },
      ],
      topAddons: [
        { name: 'Leite condensado', groupName: 'Adicionais', count: 32, isPaidAddonGroup: true },
      ],
    },
    marketing: {
      coupons: [
        { code: 'DOCE10', uses: 5, discountTotal: 50, revenueGenerated: 280, averageTicket: 56 },
      ],
      promotions: [
        {
          id: 'pr1',
          name: 'Quinta Doce',
          rotulo: '15% OFF',
          orders: 9,
          discountTotal: 80,
          revenueGenerated: 410,
        },
      ],
      ordersWithCoupon: 5,
      ordersWithPromotion: 9,
    },
    payments: {
      items: [
        { method: 'PIX_ONLINE', label: 'Pix online', orders: 30, revenue: 1150, sharePercent: 62.1 },
        { method: 'DINHEIRO', label: 'Dinheiro', orders: 10, revenue: 350, sharePercent: 18.9 },
      ],
      cashOrdersCount: 10,
      cashOrdersWithChangeCount: 6,
    },
    fulfillment: {
      items: [
        {
          key: 'ENTREGA_MOTOBOYCITY',
          label: 'Entrega · MOTOboyCity',
          orders: 35,
          revenue: 1350,
          sharePercent: 70,
          averageDeliveryFee: 6,
        },
        {
          key: 'ENTREGA_LOJA',
          label: 'Entrega · Entregador da loja',
          orders: 5,
          revenue: 180,
          sharePercent: 10,
          averageDeliveryFee: 5,
        },
        {
          key: 'RETIRADA',
          label: 'Retirada na loja',
          orders: 10,
          revenue: 320.5,
          sharePercent: 20,
          averageDeliveryFee: 0,
        },
      ],
      scheduledOrdersCount: 4,
      immediateOrdersCount: 46,
    },
    neighborhoods: [
      {
        neighborhood: 'Centro',
        orders: 22,
        revenue: 860,
        averageTicket: 39.09,
        deliveryFeesTotal: 110,
        sharePercent: 46.5,
      },
    ],
    kitchen: {
      acceptAvgMinutes: 2.5,
      acceptMedianMinutes: 2.0,
      acceptSampleCount: 30,
      prepAvgMinutes: 18.4,
      prepMedianMinutes: 17.0,
      prepSampleCount: 44,
      prepOnTimePercent: 90.9,
      totalDeliveryAvgMinutes: 36.2,
      totalDeliveryMedianMinutes: 34.0,
      totalDeliverySampleCount: 38,
      totalPickupAvgMinutes: 21.0,
      totalPickupMedianMinutes: 20.0,
      totalPickupSampleCount: 10,
    },
    topCustomers: [
      {
        key: 'online:u1',
        name: 'Maria Oliveira',
        phone: '28999990001',
        orders: 6,
        totalSpent: 245,
        averageTicket: 40.83,
        lastOrderAt: '2026-12-16T21:00:00.000Z',
        channel: 'ONLINE',
      },
    ],
    ...overrides,
  };
}

function renderDashboard() {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  return render(
    <QueryClientProvider client={queryClient}>
      <LojaDashboardPage />
    </QueryClientProvider>,
  );
}

describe('LojaDashboardPage', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    window.localStorage.setItem('motoboycity.accessToken', 'token-loja');
    mocks.searchParams = new URLSearchParams('from=2026-12-10&to=2026-12-16');
  });

  it('renderiza os 6 blocos do dashboard e permite navegar entre abas de cardápio e marketing', async () => {
    mocks.overview.mockResolvedValue(sampleDashboard());

    renderDashboard();

    expect(await screen.findByText('Dashboard da loja')).toBeInTheDocument();
    expect(await screen.findByText('2 aguardando aceite')).toBeInTheDocument();
    expect(screen.getByText('1 Pix direto a conferir')).toBeInTheDocument();
    expect(screen.getByText(/Impressora online \(25 em 24h\)/)).toBeInTheDocument();
    expect(screen.getByText(/1\.850,50/)).toBeInTheDocument();
    expect(screen.getByText('Açaí 500ml')).toBeInTheDocument();
    expect(screen.getByText('Centro')).toBeInTheDocument();
    expect(screen.getByText('Maria Oliveira')).toBeInTheDocument();
    expect(screen.getByText(/90,9% no prazo/)).toBeInTheDocument();

    // Troca para produtos sem venda
    fireEvent.click(screen.getByRole('button', { name: /Sem venda \(1\)/i }));
    expect(screen.getByText('Água com gás')).toBeInTheDocument();

    // Troca para categorias e adicionais
    fireEvent.click(screen.getByRole('tab', { name: /Categorias e adicionais/i }));
    expect(screen.getByText('Leite condensado')).toBeInTheDocument();

    // Troca para cupons e promoções
    fireEvent.click(screen.getByRole('tab', { name: /Cupons e promoções/i }));
    expect(screen.getByText('DOCE10')).toBeInTheDocument();
    expect(screen.getByText('Quinta Doce')).toBeInTheDocument();
  });

  it('mostra orientação para cadastrar produto quando o cardápio ainda está vazio', async () => {
    mocks.overview.mockResolvedValue(
      sampleDashboard({
        store: { configured: false, slug: null, name: null, acceptsOrders: false },
        liveNow: {
          ...sampleDashboard().liveNow,
          activeProductsCount: 0,
        },
      }),
    );

    renderDashboard();

    expect(
      await screen.findByText(/Finalize a configuração da sua loja online/i),
    ).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Cadastrar produto/i })).toHaveAttribute(
      'href',
      '/loja/produtos/novo',
    );
  });

  it('atualiza filtros na URL e aciona exportação CSV', async () => {
    mocks.overview.mockResolvedValue(sampleDashboard());
    mocks.exportCsv.mockResolvedValue({
      filename: 'loja-daily-2026-12-10-a-2026-12-16.csv',
      content: '\uFEFFPeriodo;Pedidos\r\n10/12;8',
    });
    const createObjectURL = vi.fn(() => 'blob:test');
    const revokeObjectURL = vi.fn();
    vi.stubGlobal('URL', { ...URL, createObjectURL, revokeObjectURL });

    renderDashboard();
    await screen.findByText(/1\.850,50/);

    fireEvent.change(screen.getByLabelText(/Filtrar por canal/i), {
      target: { value: 'ONLINE' },
    });
    expect(mocks.replace).toHaveBeenCalledWith(
      '/loja/dashboard?from=2026-12-10&to=2026-12-16&channel=ONLINE',
      { scroll: false },
    );

    fireEvent.click(screen.getByRole('button', { name: /Exportar CSV/i }));
    fireEvent.click(screen.getByRole('menuitem', { name: /Faturamento por período/i }));

    await waitFor(() =>
      expect(mocks.exportCsv).toHaveBeenCalledWith('token-loja', {
        from: '2026-12-10',
        to: '2026-12-16',
        channel: 'ALL',
        modality: 'ALL',
        kind: 'daily',
      }),
    );
  });
});
