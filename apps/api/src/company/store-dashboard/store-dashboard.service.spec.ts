import { storeDashboardQuerySchema } from '@motoboycity/validation';
import type { User } from '@prisma/client';
import type { PrismaService } from '../../prisma/prisma.service';
import type { RealtimeGateway } from '../../realtime/realtime.gateway';
import type { StoreCatalogService } from '../store-catalog/store-catalog.service';
import { StoreDashboardService } from './store-dashboard.service';

const COMPANY_ID = 'company-1';
const USER = { id: 'user-1', type: 'COMPANY_MEMBER' } as User;

function makeOrder(overrides: Record<string, unknown> = {}) {
  return {
    id: 'ord-1',
    number: 1,
    customerAuthId: 'uid-ana',
    customerName: 'Ana Paula',
    customerPhone: '28999990001',
    modality: 'ENTREGA',
    stage: 'ENTREGUE',
    courier: 'MOTOBOYCITY',
    history: [
      { etapa: 'NOVO', em: '2026-12-16T15:00:00.000Z' },
      { etapa: 'ACEITO', em: '2026-12-16T15:05:00.000Z' },
      { etapa: 'PRONTO', em: '2026-12-16T15:25:00.000Z' },
      { etapa: 'ENTREGUE', em: '2026-12-16T15:45:00.000Z' },
    ],
    scheduledStart: null,
    prepMinutes: 25,
    address: {
      rua: 'Rua A',
      numero: '10',
      complemento: null,
      bairro: 'Centro',
      cidade: 'Cachoeiro',
      estado: 'ES',
      cep: '29300-000',
      referencia: null,
    },
    items: [
      {
        produtoId: 'prod-acai',
        nome: 'Açaí 500ml',
        tamanho: '500ml',
        escolhas: ['Leite condensado'],
        grupos: [{ grupo: 'Adicionais', opcoes: ['Leite condensado'] }],
        quantidade: 2,
        unitario: 20,
        total: 36,
        promocao: { id: 'promo-1', nome: 'Quarta Doce', desconto: 4, rotulo: '10% OFF' },
      },
    ],
    subtotal: 36,
    deliveryFee: 6,
    total: 37,
    couponCode: 'DOCE5',
    couponDiscount: 5,
    paymentMethod: 'PIX_ONLINE',
    changeFor: null,
    cancelledBy: null,
    createdAt: new Date('2026-12-16T15:00:00.000Z'), // 12:00 Brasília
    ...overrides,
  };
}

function makePrismaMock() {
  return {
    storeOrder: {
      findMany: jest.fn().mockResolvedValue([]),
      count: jest.fn().mockResolvedValue(0),
    },
    storeSettings: {
      findUnique: jest.fn().mockResolvedValue({
        slug: 'acai-central',
        name: 'Açaí Central',
        acceptsOrders: true,
      }),
    },
    storeProduct: {
      findMany: jest.fn().mockResolvedValue([
        {
          id: 'prod-acai',
          name: 'Açaí 500ml',
          categoryId: 'cat-1',
          stock: 4,
          status: 'PUBLISHED',
          category: { id: 'cat-1', name: 'Açaís', paused: false },
        },
        {
          id: 'prod-suco',
          name: 'Suco Natural',
          categoryId: 'cat-2',
          stock: 0,
          status: 'PUBLISHED',
          category: { id: 'cat-2', name: 'Bebidas', paused: false },
        },
      ]),
    },
    storeCategory: {
      findMany: jest.fn().mockResolvedValue([
        { id: 'cat-1', name: 'Açaís', paused: false },
        { id: 'cat-2', name: 'Bebidas', paused: false },
        { id: 'cat-3', name: 'Sobremesas', paused: true },
      ]),
    },
    storePrintAgent: {
      findFirst: jest.fn().mockResolvedValue({
        id: 'agent-1',
        name: 'Caixa 1',
        printerName: 'Elgin i9',
        lastSeenAt: new Date('2026-12-17T14:59:30.000Z'),
      }),
    },
    storePrintJob: {
      count: jest.fn().mockResolvedValueOnce(12).mockResolvedValueOnce(1),
    },
  };
}

describe('storeDashboardQuerySchema', () => {
  it('valida datas e recusa intervalos invertidos ou maiores que 366 dias', () => {
    expect(
      storeDashboardQuerySchema.parse({
        from: '2026-12-01',
        to: '2026-12-17',
        channel: 'ONLINE',
        modality: 'ENTREGA',
      }),
    ).toEqual({
      from: '2026-12-01',
      to: '2026-12-17',
      channel: 'ONLINE',
      modality: 'ENTREGA',
    });

    expect(storeDashboardQuerySchema.safeParse({ from: '2026-12-17', to: '2026-12-10' }).success).toBe(
      false,
    );
    expect(storeDashboardQuerySchema.safeParse({ from: '2025-01-01', to: '2026-12-17' }).success).toBe(
      false,
    );
    expect(storeDashboardQuerySchema.safeParse({ from: '2026-12-01' }).success).toBe(false);
  });
});

describe('StoreDashboardService', () => {
  let prisma: ReturnType<typeof makePrismaMock>;
  let catalogo: { resolveCompanyId: jest.Mock };
  let realtime: { isPrintAgentConnected: jest.Mock };
  let service: StoreDashboardService;

  beforeEach(() => {
    prisma = makePrismaMock();
    catalogo = { resolveCompanyId: jest.fn().mockResolvedValue(COMPANY_ID) };
    realtime = { isPrintAgentConnected: jest.fn().mockReturnValue(true) };
    service = new StoreDashboardService(
      prisma as unknown as PrismaService,
      catalogo as unknown as StoreCatalogService,
      realtime as unknown as RealtimeGateway,
    );
  });

  it('agrega KPIs em centavos, cancelamentos, recompra, cardápio, bairros, cozinha e alertas ao vivo', async () => {
    const now = new Date('2026-12-17T15:00:00.000Z'); // 12:00 Brasília

    const order1 = makeOrder();
    const order2 = makeOrder({
      id: 'ord-2',
      number: 2,
      customerAuthId: '', // pedido avulso
      customerName: 'Bruno Avulso',
      customerPhone: '(28) 99999-0002',
      modality: 'RETIRADA',
      courier: null,
      address: null,
      history: [
        { etapa: 'ACEITO', em: '2026-12-17T01:30:00.000Z' }, // 22:30 do dia 16/12 em Brasília!
        { etapa: 'PRONTO', em: '2026-12-17T02:00:00.000Z' }, // 30 min (acima do prepMinutes 25)
        { etapa: 'ENTREGUE', em: '2026-12-17T02:10:00.000Z' },
      ],
      items: [
        {
          produtoId: 'prod-acai',
          nome: 'Açaí 500ml',
          tamanho: '500ml',
          escolhas: ['Granola'],
          quantidade: 1,
          unitario: 20,
          total: 20,
        },
      ],
      subtotal: 20,
      deliveryFee: 0,
      total: 20,
      couponCode: null,
      couponDiscount: 0,
      paymentMethod: 'DINHEIRO',
      changeFor: 50,
      createdAt: new Date('2026-12-17T01:30:00.000Z'), // 16/12 22:30 Brasília
    });
    const orderCancelled = makeOrder({
      id: 'ord-3',
      number: 3,
      stage: 'CANCELADO',
      cancelledBy: 'LOJA',
      total: 30,
      createdAt: new Date('2026-12-16T18:00:00.000Z'),
    });
    const orderAwaitingPix = makeOrder({
      id: 'ord-4',
      number: 4,
      stage: 'AGUARDANDO_PAGAMENTO',
      total: 99,
      createdAt: new Date('2026-12-16T19:00:00.000Z'),
    });

    const prevOrder = {
      stage: 'ENTREGUE',
      total: 25,
      customerAuthId: 'uid-ana',
      customerPhone: '28999990001',
      customerName: 'Ana Paula',
      createdAt: new Date('2026-12-15T15:00:00.000Z'),
    };

    // Ordem das chamadas findMany em overview():
    // 1) currentOrders, 2) previousOrders, 3) priorOnlineRows, 4) priorManualRows
    prisma.storeOrder.findMany
      .mockResolvedValueOnce([order1, order2, orderCancelled, orderAwaitingPix])
      .mockResolvedValueOnce([prevOrder])
      .mockResolvedValueOnce([{ customerAuthId: 'uid-ana' }])
      .mockResolvedValueOnce([]);

    prisma.storeOrder.count
      .mockResolvedValueOnce(2) // pendingAccept
      .mockResolvedValueOnce(3) // inProgress
      .mockResolvedValueOnce(1) // pendingDirectPix
      .mockResolvedValueOnce(0); // failedRefund

    const result = await service.overview(
      USER,
      { from: '2026-12-16', to: '2026-12-17', channel: 'ALL', modality: 'ALL' },
      now,
    );

    // Faturamento: 37 + 20 = 57 (ignora CANCELADO 30 e AGUARDANDO_PAGAMENTO 99)
    expect(result.kpis.revenue.current).toBe(57);
    expect(result.kpis.revenue.previous).toBe(25);
    expect(result.kpis.revenue.deltaPercent).toBe(128);
    expect(result.kpis.validOrders.current).toBe(2);
    expect(result.kpis.onlineOrdersCount).toBe(1);
    expect(result.kpis.manualOrdersCount).toBe(1);
    expect(result.kpis.averageTicket.current).toBe(28.5);
    expect(result.kpis.couponDiscounts).toBe(5);
    expect(result.kpis.promoDiscounts).toBe(4);
    expect(result.kpis.totalDiscounts).toBe(9);
    expect(result.kpis.cancelledOrdersCount).toBe(1);
    expect(result.kpis.cancelledValue).toBe(30);
    expect(result.kpis.cancelledByStore).toBe(1);
    expect(result.kpis.cancellationRate.current).toBe(33.3);

    // Clientes: Ana já comprou antes (recorrente), Bruno é novo
    expect(result.kpis.uniqueCustomers.current).toBe(2);
    expect(result.kpis.returningCustomersCount).toBe(1);
    expect(result.kpis.newCustomersCount).toBe(1);
    expect(result.kpis.repeatRatePercent).toBe(50);

    // Fuso Brasília: ambos pedidos caem no bucket do dia 16/12!
    expect(result.series.granularity).toBe('DAY');
    expect(result.series.points[0]).toMatchObject({
      key: '2026-12-16',
      orders: 2,
      revenue: 57,
      cancelled: 1,
    });
    expect(result.series.points[1]).toMatchObject({
      key: '2026-12-17',
      orders: 0,
      revenue: 0,
    });

    // Cardápio: Açaí vendido (3 unidades), Suco Natural sem venda
    expect(result.catalog.topByRevenue[0]).toMatchObject({
      productId: 'prod-acai',
      units: 3,
      revenue: 56,
    });
    expect(result.catalog.unsoldProducts).toEqual([
      { productId: 'prod-suco', name: 'Suco Natural', categoryName: 'Bebidas', stock: 0 },
    ]);
    expect(result.catalog.topAddons[0]).toMatchObject({
      name: 'Leite condensado',
      isPaidAddonGroup: true,
      count: 2,
    });

    // Pagamentos e troco
    expect(result.payments.cashOrdersCount).toBe(1);
    expect(result.payments.cashOrdersWithChangeCount).toBe(1);

    // Cozinha: 1 aceite manual (5 min), 2 preparos (20 min no prazo, 30 min atrasado => 50%)
    expect(result.kitchen.acceptAvgMinutes).toBe(5);
    expect(result.kitchen.acceptSampleCount).toBe(1);
    expect(result.kitchen.prepAvgMinutes).toBe(25);
    expect(result.kitchen.prepOnTimePercent).toBe(50);
    expect(result.kitchen.totalDeliveryAvgMinutes).toBe(45);
    expect(result.kitchen.totalPickupAvgMinutes).toBe(40);

    // Alertas ao vivo
    expect(result.liveNow).toMatchObject({
      pendingAcceptCount: 2,
      inProgressCount: 3,
      pendingDirectPixCount: 1,
      lowStockCount: 1,
      outOfStockCount: 1,
      pausedCategoriesCount: 1,
      printer: {
        paired: true,
        online: true,
        printerName: 'Elgin i9',
        printedLast24h: 12,
        failedLast24h: 1,
      },
    });
  });

  it('usa granularidade HOUR para período de 1 dia e WEEK para períodos acima de 90 dias', async () => {
    const now = new Date('2026-12-17T15:00:00.000Z');
    const oneDay = await service.overview(
      USER,
      { from: '2026-12-17', to: '2026-12-17', channel: 'ALL', modality: 'ALL' },
      now,
    );
    expect(oneDay.series.granularity).toBe('HOUR');
    expect(oneDay.series.points).toHaveLength(24);

    const longRange = await service.overview(
      USER,
      { from: '2026-08-01', to: '2026-12-17', channel: 'ALL', modality: 'ALL' },
      now,
    );
    expect(longRange.series.granularity).toBe('WEEK');
    expect(longRange.series.points.length).toBeGreaterThan(15);
  });

  it('exportCsv gera UTF-8 BOM, separador ponto-e-vírgula e neutraliza fórmulas maliciosas', async () => {
    prisma.storeOrder.findMany.mockResolvedValueOnce([
      makeOrder({
        number: 55,
        customerName: '=CMD|calc',
        total: 42.5,
      }),
    ]);

    const res = await service.exportCsv(
      USER,
      { from: '2026-12-16', to: '2026-12-16', channel: 'ALL', modality: 'ALL', kind: 'orders' },
      new Date('2026-12-17T15:00:00.000Z'),
    );

    expect(res.filename).toBe('loja-orders-2026-12-16-a-2026-12-16.csv');
    expect(res.content.startsWith('\uFEFF')).toBe(true);
    expect(res.content).toContain("'=CMD|calc");
    expect(res.content).toContain('42,50');
  });
});
