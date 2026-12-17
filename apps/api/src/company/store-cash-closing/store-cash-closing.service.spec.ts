import type { User } from '@prisma/client';
import type { PrismaService } from '../../prisma/prisma.service';
import type { StoreCatalogService } from '../store-catalog/store-catalog.service';
import type { StorePrintingService } from '../store-printing/store-printing.service';
import { StoreCashClosingService } from './store-cash-closing.service';

const COMPANY_ID = 'company-1';
const USER = { id: 'user-1', type: 'COMPANY_MEMBER' } as User;

function makeOrderRow(overrides: Record<string, unknown> = {}) {
  return {
    id: 'order-1',
    number: 101,
    customerAuthId: 'fb-uid-1',
    customerName: 'Ana Costa',
    modality: 'ENTREGA',
    stage: 'ENTREGUE',
    courier: 'LOJA',
    items: [
      {
        produtoId: 'p1',
        nome: 'X-Tudo',
        tamanho: null,
        escolhas: [],
        quantidade: 1,
        unitario: 35,
        total: 30,
        totalOriginal: 35,
        promocao: { id: 'promo-1', nome: 'Quinta do Lanche', desconto: 5, rotulo: '-R$ 5' },
      },
    ],
    subtotal: '30.00',
    deliveryFee: '6.00',
    total: '31.00',
    couponDiscount: '5.00',
    paymentMethod: 'DINHEIRO',
    paymentStatus: null,
    changeFor: '50.00',
    cancelReason: null,
    cancelledBy: null,
    createdAt: new Date('2026-12-17T22:15:00.000Z'),
    delivery: null,
    ...overrides,
  };
}

describe('StoreCashClosingService', () => {
  let prisma: {
    storeOrder: { findMany: jest.Mock };
    storeSettings: { findUnique: jest.Mock };
    company: { findUnique: jest.Mock };
  };
  let catalogo: { resolveCompanyId: jest.Mock };
  let printing: { enqueueCashClosingPrint: jest.Mock };
  let service: StoreCashClosingService;

  beforeEach(() => {
    prisma = {
      storeOrder: { findMany: jest.fn() },
      storeSettings: { findUnique: jest.fn().mockResolvedValue({ name: 'Lá na Vita Delivery' }) },
      company: { findUnique: jest.fn().mockResolvedValue({ tradeName: 'Vita Ltda' }) },
    };
    catalogo = { resolveCompanyId: jest.fn().mockResolvedValue(COMPANY_ID) };
    printing = { enqueueCashClosingPrint: jest.fn() };
    service = new StoreCashClosingService(
      prisma as unknown as PrismaService,
      catalogo as unknown as StoreCatalogService,
      printing as unknown as StorePrintingService,
    );
  });

  it('consolida gaveta de dinheiro, troco, Pix direto, entregas, motoboys e cancelamentos com exatidão em centavos', async () => {
    prisma.storeOrder.findMany.mockResolvedValue([
      // 1. Dinheiro, entregador da loja, com troco (50 - 31 = 19), promoção 5, cupom 5, taxa 6
      makeOrderRow(),
      // 2. Pix direto pendente de confirmação, pedido avulso (balcão), retirada na loja
      makeOrderRow({
        id: 'order-2',
        number: 102,
        customerAuthId: '',
        customerName: 'Carlos Balcão',
        modality: 'RETIRADA',
        stage: 'EM_PREPARO',
        courier: null,
        items: [
          {
            produtoId: 'p2',
            nome: 'Açaí 500ml',
            tamanho: null,
            escolhas: [],
            quantidade: 1,
            unitario: 22.5,
            total: 22.5,
          },
        ],
        subtotal: '22.50',
        deliveryFee: '0.00',
        total: '22.50',
        couponDiscount: '0.00',
        paymentMethod: 'PIX_DIRETO',
        paymentStatus: 'AGUARDANDO',
        changeFor: null,
      }),
      // 3. Pix online entregue via MOTOboyCity (taxa cobrada 8, custo corrida 10 => saldo -2)
      makeOrderRow({
        id: 'order-3',
        number: 103,
        customerName: 'Julia Online',
        modality: 'ENTREGA',
        stage: 'ENTREGUE',
        courier: 'MOTOBOYCITY',
        items: [
          {
            produtoId: 'p3',
            nome: 'Combo Família',
            tamanho: null,
            escolhas: [],
            quantidade: 1,
            unitario: 80,
            total: 80,
          },
        ],
        subtotal: '80.00',
        deliveryFee: '8.00',
        total: '88.00',
        couponDiscount: '0.00',
        paymentMethod: 'PIX_ONLINE',
        paymentStatus: 'PAGO',
        changeFor: null,
        delivery: { status: 'DELIVERED', totalValue: '10.00' },
      }),
      // 4. Cancelado (não entra nos totais de venda, entra em cancelamentos)
      makeOrderRow({
        id: 'order-4',
        number: 104,
        customerName: 'Pedro Cancelado',
        stage: 'CANCELADO',
        total: '45.00',
        cancelledBy: 'LOJA',
        cancelReason: 'Sem ingrediente',
      }),
    ]);

    const now = new Date('2026-12-17T23:30:00.000Z');
    const result = await service.getClosing(USER, { preset: 'HOJE', onlyDelivered: false }, now);

    expect(result.storeName).toBe('Lá na Vita Delivery');
    expect(result.summary.validOrdersCount).toBe(3);
    expect(result.summary.deliveredCount).toBe(2);
    expect(result.summary.inProgressCount).toBe(1);
    expect(result.summary.inProgressTotal).toBe(22.5);
    expect(result.summary.cancelledCount).toBe(1);
    expect(result.summary.cancelledTotal).toBe(45);

    // Bruto itens = 35 + 22.50 + 80 = 137.50 | Promos = 5 | Cupons = 5 | Taxas = 14 | Líquido = 141.50
    expect(result.summary.grossItemsSubtotal).toBe(137.5);
    expect(result.summary.promotionsDiscount).toBe(5);
    expect(result.summary.couponDiscount).toBe(5);
    expect(result.summary.totalDiscounts).toBe(10);
    expect(result.summary.deliveryFeesTotal).toBe(14);
    expect(result.summary.netSalesTotal).toBe(141.5);

    // Gaveta de dinheiro
    expect(result.cash).toEqual({
      ordersCount: 1,
      expectedInDrawer: 31,
      ordersWithChangeCount: 1,
      totalChangeNeeded: 19,
      totalTendered: 50,
    });

    // Pix direto pendente vs confirmado
    expect(result.pixDireto).toEqual({
      confirmedCount: 0,
      confirmedTotal: 0,
      pendingCount: 1,
      pendingTotal: 22.5,
    });

    // Entregas e motoboys
    expect(result.deliveries).toEqual({
      storeCourierCount: 1,
      storeCourierFees: 6,
      storeCourierOrdersTotal: 31,
      storeCourierCashToCollect: 31,
      motoboyCityCount: 1,
      motoboyCityFeesCharged: 8,
      motoboyCityRideCost: 10,
      motoboyCityNetBalance: -2,
      pickupCount: 1,
      pickupTotal: 22.5,
    });

    // Canal
    expect(result.byChannel).toEqual({
      onlineCount: 2,
      onlineTotal: 119,
      manualCount: 1,
      manualTotal: 22.5,
    });

    expect(result.inProgressOrders).toHaveLength(1);
    expect(result.inProgressOrders[0]?.number).toBe(102);
    expect(result.cancelledOrders).toHaveLength(1);
    expect(result.cancelledOrders[0]?.reason).toBe('Sem ingrediente');
  });

  it('quando onlyDelivered=true exclui pedidos em andamento dos totais, mas mantém o alerta de pedidos abertos', async () => {
    prisma.storeOrder.findMany.mockResolvedValue([
      makeOrderRow({ id: 'o1', number: 1, stage: 'ENTREGUE', total: '40.00', subtotal: '35.00', deliveryFee: '5.00', couponDiscount: '0.00', items: [] }),
      makeOrderRow({ id: 'o2', number: 2, stage: 'EM_PREPARO', total: '60.00', subtotal: '55.00', deliveryFee: '5.00', couponDiscount: '0.00', items: [] }),
    ]);

    const result = await service.getClosing(
      USER,
      { preset: 'HOJE', onlyDelivered: true },
      new Date('2026-12-17T23:00:00.000Z'),
    );

    expect(result.summary.validOrdersCount).toBe(1);
    expect(result.summary.netSalesTotal).toBe(40);
    expect(result.summary.inProgressCount).toBe(1);
    expect(result.summary.inProgressTotal).toBe(60);
    expect(result.inProgressOrders).toHaveLength(1);
  });

  it('suporta período personalizado atravessando a meia-noite em America/Sao_Paulo e enfileira impressão', async () => {
    prisma.storeOrder.findMany.mockResolvedValue([]);
    printing.enqueueCashClosingPrint.mockResolvedValue({
      id: 'job-close-1',
      documentType: 'CASH_CLOSING',
      status: 'PENDING',
    });

    const job = await service.enqueueClosingPrint(
      USER,
      {
        preset: 'PERSONALIZADO',
        from: '2026-12-17T18:00',
        to: '2026-12-18T02:00',
        onlyDelivered: false,
        copies: 2,
      },
      new Date('2026-12-18T05:10:00.000Z'),
    );

    expect(job.id).toBe('job-close-1');
    // 18:00 BRT = 21:00 UTC; 02:00:59.999 BRT = 05:00:59.999 UTC
    const queryWhere = prisma.storeOrder.findMany.mock.calls[0]?.[0]?.where as {
      createdAt: { gte: Date; lte: Date };
    };
    expect(queryWhere.createdAt.gte.toISOString()).toBe('2026-12-17T21:00:00.000Z');
    expect(queryWhere.createdAt.lte.toISOString()).toBe('2026-12-18T05:00:59.999Z');
    expect(printing.enqueueCashClosingPrint).toHaveBeenCalledWith(
      COMPANY_ID,
      expect.objectContaining({ storeName: 'Lá na Vita Delivery' }),
      2,
    );
  });
});
