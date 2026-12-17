/**
 * Contratos do Dashboard Profissional da Loja Online (`/loja/dashboard`).
 *
 * Todas as janelas e agrupamentos usam o fuso `America/Sao_Paulo` e valores
 * monetários agregados em centavos inteiros no servidor.
 */

export type CanalPedidoDashboard = 'ALL' | 'ONLINE' | 'MANUAL';
export type ModalidadeDashboard = 'ALL' | 'ENTREGA' | 'RETIRADA';
export type ExportacaoDashboardTipo = 'daily' | 'products' | 'orders';
export type GranularidadeSerieDashboard = 'HOUR' | 'DAY' | 'WEEK';
export type FaixaHorariaDashboard = 'MADRUGADA' | 'MANHA' | 'TARDE' | 'NOITE';

export interface KpiComparadoDashboard {
  current: number;
  previous: number;
  /** `null` quando o período anterior é zero (evita variação artificial). */
  deltaPercent: number | null;
}

export interface AlertasAgoraDashboard {
  pendingAcceptCount: number;
  inProgressCount: number;
  pendingDirectPixCount: number;
  failedRefundCount: number;
  lowStockCount: number;
  outOfStockCount: number;
  pausedProductsCount: number;
  pausedCategoriesCount: number;
  activeProductsCount: number;
  printer: {
    paired: boolean;
    online: boolean;
    agentName: string | null;
    printerName: string | null;
    printedLast24h: number;
    failedLast24h: number;
  };
}

export interface KpisDashboardLoja {
  revenue: KpiComparadoDashboard;
  itemsSubtotal: number;
  deliveryFees: number;
  couponDiscounts: number;
  promoDiscounts: number;
  totalDiscounts: number;
  discountRatePercent: number;
  validOrders: KpiComparadoDashboard;
  onlineOrdersCount: number;
  manualOrdersCount: number;
  averageOrdersPerDay: number;
  averageTicket: KpiComparadoDashboard;
  averageItemsPerOrder: number;
  cancellationRate: KpiComparadoDashboard;
  cancelledOrdersCount: number;
  cancelledValue: number;
  cancelledByStore: number;
  cancelledByCustomer: number;
  cancelledBySystem: number;
  uniqueCustomers: KpiComparadoDashboard;
  newCustomersCount: number;
  returningCustomersCount: number;
  repeatRatePercent: number;
}

export interface PontoSerieDashboard {
  key: string;
  label: string;
  revenue: number;
  orders: number;
  cancelled: number;
  previousRevenue: number;
  previousOrders: number;
}

export interface CelulaDemandaDashboard {
  /** 0 = domingo .. 6 = sábado. */
  weekday: number;
  band: FaixaHorariaDashboard;
  orders: number;
  revenue: number;
}

export interface HoraPicoDashboard {
  hour: number;
  orders: number;
  revenue: number;
}

export interface ProdutoRankingDashboard {
  productId: string;
  name: string;
  categoryName: string | null;
  units: number;
  orders: number;
  revenue: number;
  sharePercent: number;
  stock: number | null;
  available: boolean | null;
  published: boolean | null;
}

export interface ProdutoSemVendaDashboard {
  productId: string;
  name: string;
  categoryName: string | null;
  stock: number | null;
}

export interface CategoriaRankingDashboard {
  categoryId: string | null;
  name: string;
  paused: boolean;
  units: number;
  revenue: number;
  sharePercent: number;
}

export interface AdicionalRankingDashboard {
  name: string;
  groupName: string;
  count: number;
  isPaidAddonGroup: boolean;
}

export interface CupomDesempenhoDashboard {
  code: string;
  uses: number;
  discountTotal: number;
  revenueGenerated: number;
  averageTicket: number;
}

export interface PromocaoDesempenhoDashboard {
  id: string;
  name: string;
  rotulo: string;
  orders: number;
  discountTotal: number;
  revenueGenerated: number;
}

export interface PagamentoDistribuicaoDashboard {
  method: string;
  label: string;
  orders: number;
  revenue: number;
  sharePercent: number;
}

export interface ModalidadeDistribuicaoDashboard {
  key: 'ENTREGA_MOTOBOYCITY' | 'ENTREGA_LOJA' | 'RETIRADA';
  label: string;
  orders: number;
  revenue: number;
  sharePercent: number;
  averageDeliveryFee: number;
}

export interface BairroRankingDashboard {
  neighborhood: string;
  orders: number;
  revenue: number;
  averageTicket: number;
  deliveryFeesTotal: number;
  sharePercent: number;
}

export interface TemposCozinhaDashboard {
  acceptAvgMinutes: number | null;
  acceptMedianMinutes: number | null;
  acceptSampleCount: number;
  prepAvgMinutes: number | null;
  prepMedianMinutes: number | null;
  prepSampleCount: number;
  prepOnTimePercent: number | null;
  totalDeliveryAvgMinutes: number | null;
  totalDeliveryMedianMinutes: number | null;
  totalDeliverySampleCount: number;
  totalPickupAvgMinutes: number | null;
  totalPickupMedianMinutes: number | null;
  totalPickupSampleCount: number;
}

export interface ClienteDestaqueDashboard {
  key: string;
  name: string;
  phone: string;
  orders: number;
  totalSpent: number;
  averageTicket: number;
  lastOrderAt: string;
  channel: 'ONLINE' | 'MANUAL';
}

export interface DashboardDaLoja {
  generatedAt: string;
  period: {
    from: string;
    to: string;
    days: number;
    live: boolean;
    previousFrom: string;
    previousTo: string;
  };
  filters: {
    channel: CanalPedidoDashboard;
    modality: ModalidadeDashboard;
  };
  store: {
    configured: boolean;
    slug: string | null;
    name: string | null;
    acceptsOrders: boolean;
  };
  liveNow: AlertasAgoraDashboard;
  kpis: KpisDashboardLoja;
  series: {
    granularity: GranularidadeSerieDashboard;
    points: PontoSerieDashboard[];
  };
  demand: {
    matrix: CelulaDemandaDashboard[];
    byHour: HoraPicoDashboard[];
    topHours: HoraPicoDashboard[];
    peakWeekday: { weekday: number; orders: number; revenue: number } | null;
  };
  catalog: {
    topByRevenue: ProdutoRankingDashboard[];
    topByUnits: ProdutoRankingDashboard[];
    unsoldProducts: ProdutoSemVendaDashboard[];
    categories: CategoriaRankingDashboard[];
    topAddons: AdicionalRankingDashboard[];
  };
  marketing: {
    coupons: CupomDesempenhoDashboard[];
    promotions: PromocaoDesempenhoDashboard[];
    ordersWithCoupon: number;
    ordersWithPromotion: number;
  };
  payments: {
    items: PagamentoDistribuicaoDashboard[];
    cashOrdersCount: number;
    cashOrdersWithChangeCount: number;
  };
  fulfillment: {
    items: ModalidadeDistribuicaoDashboard[];
    scheduledOrdersCount: number;
    immediateOrdersCount: number;
  };
  neighborhoods: BairroRankingDashboard[];
  kitchen: TemposCozinhaDashboard;
  topCustomers: ClienteDestaqueDashboard[];
}
