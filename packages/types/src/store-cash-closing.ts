import type { FormaDePagamento } from './store-operation.js';
import type { AutorDoCancelamento, EtapaDoPedido } from './store-order.js';

/**
 * Fechamento de caixa do turno/dia da loja online (painel + impressão térmica 80 mm).
 */

export type PresetFechamentoCaixa = 'HOJE' | 'ONTEM' | 'ULTIMAS_12H' | 'PERSONALIZADO';

export type GrupoPagamentoCaixa =
  | 'DINHEIRO'
  | 'PIX_DIRETO'
  | 'PIX_ONLINE'
  | 'MAQUININHA'
  | 'CARTAO_ONLINE';

export interface FechamentoCaixaPeriodo {
  preset: PresetFechamentoCaixa;
  /** Rótulo legível do período (ex.: "Hoje · 17/12/2026"). */
  label: string;
  /** ISO UTC do início da janela. */
  fromIso: string;
  /** ISO UTC do fim da janela. */
  toIso: string;
  /** Data/hora inicial formatada no fuso operacional (America/Sao_Paulo). */
  fromLocal: string;
  /** Data/hora final formatada no fuso operacional (America/Sao_Paulo). */
  toLocal: string;
  onlyDelivered: boolean;
}

export interface FechamentoCaixaResumo {
  /** Total de pedidos considerados no fechamento (exclui não pagos online e cancelados). */
  validOrdersCount: number;
  deliveredCount: number;
  inProgressCount: number;
  inProgressTotal: number;
  cancelledCount: number;
  cancelledTotal: number;
  /** Soma bruta dos itens antes de promoções e cupons. */
  grossItemsSubtotal: number;
  /** Descontos de promoções aplicados nos itens. */
  promotionsDiscount: number;
  /** Descontos de cupons aplicados nos pedidos. */
  couponDiscount: number;
  totalDiscounts: number;
  /** Soma das taxas de entrega cobradas dos clientes. */
  deliveryFeesTotal: number;
  /** Total líquido vendido (itens com promoção − cupons + taxas de entrega). */
  netSalesTotal: number;
  averageTicket: number;
}

export interface FechamentoCaixaDinheiro {
  ordersCount: number;
  /** Valor total vendido em dinheiro — o que deve sobrar líquido na gaveta. */
  expectedInDrawer: number;
  ordersWithChangeCount: number;
  /** Soma do troco levado pelos entregadores/balcão (`trocoPara - total`). */
  totalChangeNeeded: number;
  /** Soma dos valores "troco para" informados pelos clientes. */
  totalTendered: number;
}

export interface FechamentoCaixaPixDireto {
  confirmedCount: number;
  confirmedTotal: number;
  pendingCount: number;
  pendingTotal: number;
}

export interface FechamentoCaixaPagamentoItem {
  method: FormaDePagamento | string;
  label: string;
  group: GrupoPagamentoCaixa;
  ordersCount: number;
  total: number;
  sharePercent: number;
}

export interface FechamentoCaixaGrupoPagamentoItem {
  group: GrupoPagamentoCaixa;
  label: string;
  ordersCount: number;
  total: number;
  sharePercent: number;
}

export interface FechamentoCaixaEntregas {
  /** Entregas feitas por entregador próprio da loja. */
  storeCourierCount: number;
  /** Soma das taxas de entrega cobradas nos pedidos com entregador próprio (base do acerto). */
  storeCourierFees: number;
  /** Valor total dos pedidos levados por entregador próprio. */
  storeCourierOrdersTotal: number;
  /** Dinheiro vivo recebido pelos entregadores próprios para prestar contas ao caixa. */
  storeCourierCashToCollect: number;
  /** Entregas despachadas via MOTOboyCity. */
  motoboyCityCount: number;
  /** Soma das taxas de entrega cobradas dos clientes nas corridas MOTOboyCity. */
  motoboyCityFeesCharged: number;
  /** Custo real das corridas MOTOboyCity vinculadas (Delivery.totalValue não canceladas). */
  motoboyCityRideCost: number;
  /** Saldo de frete MOTOboyCity (`motoboyCityFeesCharged - motoboyCityRideCost`). */
  motoboyCityNetBalance: number;
  /** Pedidos de retirada no balcão. */
  pickupCount: number;
  pickupTotal: number;
}

export interface FechamentoCaixaCanal {
  onlineCount: number;
  onlineTotal: number;
  manualCount: number;
  manualTotal: number;
}

export interface FechamentoCaixaPedidoEmAberto {
  id: string;
  number: number;
  stage: EtapaDoPedido;
  customerName: string;
  total: number;
  paymentLabel: string;
  createdAt: string;
}

export interface FechamentoCaixaCancelamento {
  id: string;
  number: number;
  createdAt: string;
  customerName: string;
  total: number;
  paymentMethod: FormaDePagamento | string;
  paymentLabel: string;
  cancelledBy: AutorDoCancelamento | null;
  reason: string | null;
}

export interface FechamentoDeCaixaLoja {
  storeName: string;
  /** ISO UTC do instante em que o fechamento foi calculado. */
  generatedAt: string;
  period: FechamentoCaixaPeriodo;
  summary: FechamentoCaixaResumo;
  cash: FechamentoCaixaDinheiro;
  pixDireto: FechamentoCaixaPixDireto;
  byPaymentGroup: FechamentoCaixaGrupoPagamentoItem[];
  byPaymentMethod: FechamentoCaixaPagamentoItem[];
  deliveries: FechamentoCaixaEntregas;
  byChannel: FechamentoCaixaCanal;
  inProgressOrders: FechamentoCaixaPedidoEmAberto[];
  cancelledOrders: FechamentoCaixaCancelamento[];
}
