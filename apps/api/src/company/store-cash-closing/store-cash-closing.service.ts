import { Injectable } from '@nestjs/common';
import type {
  FechamentoCaixaCancelamento,
  FechamentoCaixaGrupoPagamentoItem,
  FechamentoCaixaPagamentoItem,
  FechamentoCaixaPedidoEmAberto,
  FechamentoDeCaixaLoja,
  GrupoPagamentoCaixa,
  ItemDoPedido,
  JobImpressaoLoja,
} from '@motoboycity/types';
import type {
  StoreCashClosingPrintPayload,
  StoreCashClosingQuery,
} from '@motoboycity/validation';
import type { Prisma, User } from '@prisma/client';
import {
  dateInSaoPaulo,
  endOfDayInSaoPaulo,
  saoPauloLocalToUtc,
  startOfDayInSaoPaulo,
} from '../../common/sao-paulo-time';
import { PrismaService } from '../../prisma/prisma.service';
import { StoreCatalogService } from '../store-catalog/store-catalog.service';
import { StorePrintingService } from '../store-printing/store-printing.service';

const DAY_IN_MS = 24 * 60 * 60 * 1000;
const SEM_CONTA_DA_LOJA = '';

const PAYMENT_LABELS: Record<string, string> = {
  DINHEIRO: 'Dinheiro',
  PIX_DIRETO: 'Pix direto (loja)',
  PIX_ONLINE: 'Pix online',
  PIX_MAQUININHA: 'Pix maquininha',
  CREDITO_MAQUININHA: 'Crédito maquininha',
  DEBITO_MAQUININHA: 'Débito maquininha',
  CREDITO_ONLINE: 'Crédito online',
  DEBITO_ONLINE: 'Débito online',
};

const PAYMENT_GROUP_LABELS: Record<GrupoPagamentoCaixa, string> = {
  DINHEIRO: 'Dinheiro',
  PIX_DIRETO: 'Pix direto (loja)',
  PIX_ONLINE: 'Pix online (Asaas)',
  MAQUININHA: 'Maquininha (entrega/balcão)',
  CARTAO_ONLINE: 'Cartão online',
};

const PAYMENT_GROUP_ORDER: GrupoPagamentoCaixa[] = [
  'DINHEIRO',
  'PIX_DIRETO',
  'PIX_ONLINE',
  'MAQUININHA',
  'CARTAO_ONLINE',
];

const ORDER_CASH_CLOSING_SELECT = {
  id: true,
  number: true,
  customerAuthId: true,
  customerName: true,
  modality: true,
  stage: true,
  courier: true,
  items: true,
  subtotal: true,
  deliveryFee: true,
  total: true,
  couponDiscount: true,
  paymentMethod: true,
  paymentStatus: true,
  changeFor: true,
  cancelReason: true,
  cancelledBy: true,
  createdAt: true,
  delivery: {
    select: {
      status: true,
      totalValue: true,
    },
  },
} satisfies Prisma.StoreOrderSelect;

type CashClosingOrderRow = Prisma.StoreOrderGetPayload<{
  select: typeof ORDER_CASH_CLOSING_SELECT;
}>;

function toCents(value: unknown): number {
  return Math.round(Number(value ?? 0) * 100);
}

function fromCents(cents: number): number {
  return cents / 100;
}

function round1(value: number): number {
  return Math.round(value * 10) / 10;
}

function sharePercent(partCents: number, totalCents: number): number {
  return totalCents > 0 ? round1((partCents / totalCents) * 100) : 0;
}

function addDays(dateOnly: string, days: number): string {
  const base = Date.parse(`${dateOnly}T00:00:00.000Z`);
  return new Date(base + days * DAY_IN_MS).toISOString().slice(0, 10);
}

function formatDateBr(dateOnly: string): string {
  const [year, month, day] = dateOnly.split('-');
  return `${day}/${month}/${year}`;
}

function formatDateTimeBr(date: Date): string {
  return new Intl.DateTimeFormat('pt-BR', {
    timeZone: 'America/Sao_Paulo',
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  }).format(date);
}

function formatShortDateTimeBr(date: Date): string {
  return new Intl.DateTimeFormat('pt-BR', {
    timeZone: 'America/Sao_Paulo',
    day: '2-digit',
    month: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  }).format(date);
}

function parseLocalBoundary(raw: string, bound: 'start' | 'end'): Date {
  if (raw.length === 10) {
    return bound === 'start' ? startOfDayInSaoPaulo(raw) : endOfDayInSaoPaulo(raw);
  }
  const match = raw.match(/^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/);
  if (!match) {
    throw new RangeError(`Data/hora inválida: ${raw}`);
  }
  const utc = saoPauloLocalToUtc(
    Number(match[1]),
    Number(match[2]),
    Number(match[3]),
    Number(match[4]),
    Number(match[5]),
  );
  return bound === 'end' ? new Date(utc.getTime() + 59_999) : utc;
}

function paymentLabel(method: string): string {
  return PAYMENT_LABELS[method] ?? method;
}

function paymentGroupFor(method: string): GrupoPagamentoCaixa {
  switch (method) {
    case 'DINHEIRO':
      return 'DINHEIRO';
    case 'PIX_DIRETO':
      return 'PIX_DIRETO';
    case 'PIX_ONLINE':
      return 'PIX_ONLINE';
    case 'CREDITO_ONLINE':
    case 'DEBITO_ONLINE':
      return 'CARTAO_ONLINE';
    default:
      return 'MAQUININHA';
  }
}

function parseItems(raw: Prisma.JsonValue): ItemDoPedido[] {
  if (!Array.isArray(raw)) return [];
  return raw as unknown as ItemDoPedido[];
}

function promotionsDiscountCents(items: ItemDoPedido[]): number {
  let cents = 0;
  for (const item of items) {
    if (item.promocao && typeof item.promocao.desconto === 'number') {
      cents += Math.max(0, toCents(item.promocao.desconto));
      continue;
    }
    if (typeof item.totalOriginal === 'number' && item.totalOriginal > item.total) {
      cents += Math.max(0, toCents(item.totalOriginal) - toCents(item.total));
    }
  }
  return cents;
}

interface ResolvedCashClosingWindow {
  fromDate: Date;
  toDate: Date;
  label: string;
}

@Injectable()
export class StoreCashClosingService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly catalogo: StoreCatalogService,
    private readonly printing: StorePrintingService,
  ) {}

  async getClosing(
    user: User,
    query: StoreCashClosingQuery,
    now = new Date(),
  ): Promise<FechamentoDeCaixaLoja> {
    const companyId = await this.catalogo.resolveCompanyId(user);
    return this.buildClosingForCompany(companyId, query, now);
  }

  async enqueueClosingPrint(
    user: User,
    payload: StoreCashClosingPrintPayload,
    now = new Date(),
  ): Promise<JobImpressaoLoja> {
    const companyId = await this.catalogo.resolveCompanyId(user);
    const closing = await this.buildClosingForCompany(companyId, payload, now);
    return this.printing.enqueueCashClosingPrint(companyId, closing, payload.copies ?? 1);
  }

  async buildClosingForCompany(
    companyId: string,
    query: StoreCashClosingQuery,
    now = new Date(),
  ): Promise<FechamentoDeCaixaLoja> {
    const window = this.resolveWindow(query, now);

    const [orders, storeSettings, company] = await Promise.all([
      this.prisma.storeOrder.findMany({
        where: {
          companyId,
          createdAt: { gte: window.fromDate, lte: window.toDate },
          stage: { not: 'AGUARDANDO_PAGAMENTO' },
        },
        select: ORDER_CASH_CLOSING_SELECT,
        orderBy: { createdAt: 'desc' },
      }),
      this.prisma.storeSettings.findUnique({
        where: { companyId },
        select: { name: true },
      }),
      this.prisma.company.findUnique({
        where: { id: companyId },
        select: { tradeName: true },
      }),
    ]);

    const storeName =
      storeSettings?.name?.trim() || company?.tradeName?.trim() || 'Minha loja';

    return this.aggregateOrders({
      storeName,
      orders,
      query,
      window,
      now,
    });
  }

  private resolveWindow(query: StoreCashClosingQuery, now: Date): ResolvedCashClosingWindow {
    const todayStr = dateInSaoPaulo(now);

    if (query.preset === 'ONTEM') {
      const yesterdayStr = addDays(todayStr, -1);
      return {
        fromDate: startOfDayInSaoPaulo(yesterdayStr),
        toDate: endOfDayInSaoPaulo(yesterdayStr),
        label: `Ontem · ${formatDateBr(yesterdayStr)}`,
      };
    }

    if (query.preset === 'ULTIMAS_12H') {
      const fromDate = new Date(now.getTime() - 12 * 60 * 60 * 1000);
      return {
        fromDate,
        toDate: now,
        label: 'Últimas 12 horas',
      };
    }

    if (query.preset === 'PERSONALIZADO' && query.from && query.to) {
      const fromDate = parseLocalBoundary(query.from, 'start');
      const toDate = parseLocalBoundary(query.to, 'end');
      return {
        fromDate,
        toDate,
        label: `${formatShortDateTimeBr(fromDate)} a ${formatShortDateTimeBr(toDate)}`,
      };
    }

    return {
      fromDate: startOfDayInSaoPaulo(todayStr),
      toDate: now,
      label: `Hoje · ${formatDateBr(todayStr)}`,
    };
  }

  private aggregateOrders(params: {
    storeName: string;
    orders: CashClosingOrderRow[];
    query: StoreCashClosingQuery;
    window: ResolvedCashClosingWindow;
    now: Date;
  }): FechamentoDeCaixaLoja {
    const { storeName, orders, query, window, now } = params;
    const onlyDelivered = Boolean(query.onlyDelivered);

    const cancelledOrders: FechamentoCaixaCancelamento[] = [];
    const inProgressOrders: FechamentoCaixaPedidoEmAberto[] = [];
    const includedOrders: CashClosingOrderRow[] = [];

    let cancelledTotalCents = 0;
    let inProgressTotalCents = 0;
    let deliveredCount = 0;

    for (const order of orders) {
      const totalCents = toCents(order.total);
      if (order.stage === 'CANCELADO') {
        cancelledTotalCents += totalCents;
        cancelledOrders.push({
          id: order.id,
          number: order.number,
          createdAt: order.createdAt.toISOString(),
          customerName: order.customerName,
          total: fromCents(totalCents),
          paymentMethod: order.paymentMethod,
          paymentLabel: paymentLabel(order.paymentMethod),
          cancelledBy: order.cancelledBy,
          reason: order.cancelReason,
        });
        continue;
      }

      if (order.stage === 'ENTREGUE') {
        deliveredCount += 1;
        includedOrders.push(order);
        continue;
      }

      // Pedidos ainda em andamento no turno (NOVO, ACEITO, EM_PREPARO, PRONTO, SAIU_PARA_ENTREGA)
      inProgressTotalCents += totalCents;
      inProgressOrders.push({
        id: order.id,
        number: order.number,
        stage: order.stage,
        customerName: order.customerName,
        total: fromCents(totalCents),
        paymentLabel: paymentLabel(order.paymentMethod),
        createdAt: order.createdAt.toISOString(),
      });
      if (!onlyDelivered) {
        includedOrders.push(order);
      }
    }

    let grossItemsSubtotalCents = 0;
    let promotionsDiscountTotalCents = 0;
    let couponDiscountTotalCents = 0;
    let deliveryFeesTotalCents = 0;
    let netSalesTotalCents = 0;

    let cashOrdersCount = 0;
    let cashExpectedCents = 0;
    let cashOrdersWithChangeCount = 0;
    let cashTotalChangeNeededCents = 0;
    let cashTotalTenderedCents = 0;

    let pixDiretoConfirmedCount = 0;
    let pixDiretoConfirmedCents = 0;
    let pixDiretoPendingCount = 0;
    let pixDiretoPendingCents = 0;

    let storeCourierCount = 0;
    let storeCourierFeesCents = 0;
    let storeCourierOrdersTotalCents = 0;
    let storeCourierCashToCollectCents = 0;

    let motoboyCityCount = 0;
    let motoboyCityFeesChargedCents = 0;
    let motoboyCityRideCostCents = 0;

    let pickupCount = 0;
    let pickupTotalCents = 0;

    let onlineCount = 0;
    let onlineTotalCents = 0;
    let manualCount = 0;
    let manualTotalCents = 0;

    const byMethodMap = new Map<
      string,
      { method: string; label: string; group: GrupoPagamentoCaixa; ordersCount: number; totalCents: number }
    >();
    const byGroupMap = new Map<
      GrupoPagamentoCaixa,
      { group: GrupoPagamentoCaixa; label: string; ordersCount: number; totalCents: number }
    >();

    for (const order of includedOrders) {
      const items = parseItems(order.items);
      const promoCents = promotionsDiscountCents(items);
      const subtotalCents = toCents(order.subtotal);
      const couponCents = toCents(order.couponDiscount);
      const feeCents = toCents(order.deliveryFee);
      const totalCents = toCents(order.total);

      grossItemsSubtotalCents += subtotalCents + promoCents;
      promotionsDiscountTotalCents += promoCents;
      couponDiscountTotalCents += couponCents;
      deliveryFeesTotalCents += feeCents;
      netSalesTotalCents += totalCents;

      // Canal (online vs avulso/balcão)
      if (order.customerAuthId === SEM_CONTA_DA_LOJA) {
        manualCount += 1;
        manualTotalCents += totalCents;
      } else {
        onlineCount += 1;
        onlineTotalCents += totalCents;
      }

      // Forma e grupo de pagamento
      const group = paymentGroupFor(order.paymentMethod);
      const methodEntry = byMethodMap.get(order.paymentMethod) ?? {
        method: order.paymentMethod,
        label: paymentLabel(order.paymentMethod),
        group,
        ordersCount: 0,
        totalCents: 0,
      };
      methodEntry.ordersCount += 1;
      methodEntry.totalCents += totalCents;
      byMethodMap.set(order.paymentMethod, methodEntry);

      const groupEntry = byGroupMap.get(group) ?? {
        group,
        label: PAYMENT_GROUP_LABELS[group],
        ordersCount: 0,
        totalCents: 0,
      };
      groupEntry.ordersCount += 1;
      groupEntry.totalCents += totalCents;
      byGroupMap.set(group, groupEntry);

      // Dinheiro & troco
      if (order.paymentMethod === 'DINHEIRO') {
        cashOrdersCount += 1;
        cashExpectedCents += totalCents;
        const tenderedCents = order.changeFor !== null ? toCents(order.changeFor) : 0;
        if (tenderedCents > 0) {
          cashOrdersWithChangeCount += 1;
          cashTotalTenderedCents += tenderedCents;
          cashTotalChangeNeededCents += Math.max(0, tenderedCents - totalCents);
        }
      }

      // Pix direto (confirmado vs aguardando comprovante)
      if (order.paymentMethod === 'PIX_DIRETO') {
        if (order.paymentStatus === 'AGUARDANDO') {
          pixDiretoPendingCount += 1;
          pixDiretoPendingCents += totalCents;
        } else {
          pixDiretoConfirmedCount += 1;
          pixDiretoConfirmedCents += totalCents;
        }
      }

      // Entregas e acerto de motoboys
      if (order.modality === 'RETIRADA') {
        pickupCount += 1;
        pickupTotalCents += totalCents;
      } else if (order.courier === 'LOJA') {
        storeCourierCount += 1;
        storeCourierFeesCents += feeCents;
        storeCourierOrdersTotalCents += totalCents;
        if (order.paymentMethod === 'DINHEIRO') {
          storeCourierCashToCollectCents += totalCents;
        }
      } else {
        motoboyCityCount += 1;
        motoboyCityFeesChargedCents += feeCents;
        if (order.delivery && order.delivery.status !== 'CANCELLED') {
          motoboyCityRideCostCents += toCents(order.delivery.totalValue);
        }
      }
    }

    const byPaymentMethod: FechamentoCaixaPagamentoItem[] = [...byMethodMap.values()]
      .sort((a, b) => b.totalCents - a.totalCents || a.label.localeCompare(b.label, 'pt-BR'))
      .map((entry) => ({
        method: entry.method,
        label: entry.label,
        group: entry.group,
        ordersCount: entry.ordersCount,
        total: fromCents(entry.totalCents),
        sharePercent: sharePercent(entry.totalCents, netSalesTotalCents),
      }));

    const byPaymentGroup: FechamentoCaixaGrupoPagamentoItem[] = PAYMENT_GROUP_ORDER.map((group) => {
      const entry = byGroupMap.get(group);
      const totalCents = entry?.totalCents ?? 0;
      return {
        group,
        label: PAYMENT_GROUP_LABELS[group],
        ordersCount: entry?.ordersCount ?? 0,
        total: fromCents(totalCents),
        sharePercent: sharePercent(totalCents, netSalesTotalCents),
      };
    }).filter((item) => item.ordersCount > 0);

    const validOrdersCount = includedOrders.length;
    const totalDiscountsCents = promotionsDiscountTotalCents + couponDiscountTotalCents;
    const averageTicketCents =
      validOrdersCount > 0 ? Math.round(netSalesTotalCents / validOrdersCount) : 0;

    return {
      storeName,
      generatedAt: now.toISOString(),
      period: {
        preset: query.preset,
        label: window.label,
        fromIso: window.fromDate.toISOString(),
        toIso: window.toDate.toISOString(),
        fromLocal: formatDateTimeBr(window.fromDate),
        toLocal: formatDateTimeBr(window.toDate),
        onlyDelivered,
      },
      summary: {
        validOrdersCount,
        deliveredCount,
        inProgressCount: inProgressOrders.length,
        inProgressTotal: fromCents(inProgressTotalCents),
        cancelledCount: cancelledOrders.length,
        cancelledTotal: fromCents(cancelledTotalCents),
        grossItemsSubtotal: fromCents(grossItemsSubtotalCents),
        promotionsDiscount: fromCents(promotionsDiscountTotalCents),
        couponDiscount: fromCents(couponDiscountTotalCents),
        totalDiscounts: fromCents(totalDiscountsCents),
        deliveryFeesTotal: fromCents(deliveryFeesTotalCents),
        netSalesTotal: fromCents(netSalesTotalCents),
        averageTicket: fromCents(averageTicketCents),
      },
      cash: {
        ordersCount: cashOrdersCount,
        expectedInDrawer: fromCents(cashExpectedCents),
        ordersWithChangeCount: cashOrdersWithChangeCount,
        totalChangeNeeded: fromCents(cashTotalChangeNeededCents),
        totalTendered: fromCents(cashTotalTenderedCents),
      },
      pixDireto: {
        confirmedCount: pixDiretoConfirmedCount,
        confirmedTotal: fromCents(pixDiretoConfirmedCents),
        pendingCount: pixDiretoPendingCount,
        pendingTotal: fromCents(pixDiretoPendingCents),
      },
      byPaymentGroup,
      byPaymentMethod,
      deliveries: {
        storeCourierCount,
        storeCourierFees: fromCents(storeCourierFeesCents),
        storeCourierOrdersTotal: fromCents(storeCourierOrdersTotalCents),
        storeCourierCashToCollect: fromCents(storeCourierCashToCollectCents),
        motoboyCityCount,
        motoboyCityFeesCharged: fromCents(motoboyCityFeesChargedCents),
        motoboyCityRideCost: fromCents(motoboyCityRideCostCents),
        motoboyCityNetBalance: fromCents(motoboyCityFeesChargedCents - motoboyCityRideCostCents),
        pickupCount,
        pickupTotal: fromCents(pickupTotalCents),
      },
      byChannel: {
        onlineCount,
        onlineTotal: fromCents(onlineTotalCents),
        manualCount,
        manualTotal: fromCents(manualTotalCents),
      },
      inProgressOrders,
      cancelledOrders,
    };
  }
}
