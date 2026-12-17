import { Injectable, Optional } from '@nestjs/common';
import type {
  AdicionalRankingDashboard,
  BairroRankingDashboard,
  CategoriaRankingDashboard,
  CelulaDemandaDashboard,
  ClienteDestaqueDashboard,
  CupomDesempenhoDashboard,
  DashboardDaLoja,
  EnderecoDaEntrega,
  FaixaHorariaDashboard,
  GranularidadeSerieDashboard,
  HoraPicoDashboard,
  ItemDoPedido,
  KpiComparadoDashboard,
  ModalidadeDistribuicaoDashboard,
  PagamentoDistribuicaoDashboard,
  PassoDoPedido,
  PontoSerieDashboard,
  ProdutoRankingDashboard,
  ProdutoSemVendaDashboard,
  PromocaoDesempenhoDashboard,
} from '@motoboycity/types';
import type {
  StoreDashboardExportQuery,
  StoreDashboardQuery,
} from '@motoboycity/validation';
import type { Prisma, User } from '@prisma/client';
import { isLiveWindow, percentChange } from '../../admin/reports/report-window';
import {
  dateInSaoPaulo,
  endOfDayInSaoPaulo,
  saoPauloDateParts,
  startOfDayInSaoPaulo,
} from '../../common/sao-paulo-time';
import { PrismaService } from '../../prisma/prisma.service';
import { RealtimeGateway } from '../../realtime/realtime.gateway';
import { StoreCatalogService } from '../store-catalog/store-catalog.service';

const DAY_IN_MS = 24 * 60 * 60 * 1000;
const AGENT_ONLINE_WINDOW_MS = 90_000;
const LOW_STOCK_THRESHOLD = 5;
const MAX_REASONABLE_STAGE_MINUTES = 24 * 60;

const PAYMENT_LABELS: Record<string, string> = {
  PIX_ONLINE: 'Pix online',
  CREDITO_ONLINE: 'Crédito online',
  DEBITO_ONLINE: 'Débito online',
  PIX_DIRETO: 'Pix direto',
  DINHEIRO: 'Dinheiro',
  PIX_MAQUININHA: 'Pix maquininha',
  CREDITO_MAQUININHA: 'Crédito maquininha',
  DEBITO_MAQUININHA: 'Débito maquininha',
};

const BANDS: FaixaHorariaDashboard[] = ['MADRUGADA', 'MANHA', 'TARDE', 'NOITE'];

const ORDER_DASHBOARD_SELECT = {
  id: true,
  number: true,
  customerAuthId: true,
  customerName: true,
  customerPhone: true,
  modality: true,
  stage: true,
  courier: true,
  history: true,
  scheduledStart: true,
  prepMinutes: true,
  address: true,
  items: true,
  subtotal: true,
  deliveryFee: true,
  total: true,
  couponCode: true,
  couponDiscount: true,
  paymentMethod: true,
  changeFor: true,
  cancelledBy: true,
  createdAt: true,
} satisfies Prisma.StoreOrderSelect;

type DashboardOrderRow = Prisma.StoreOrderGetPayload<{ select: typeof ORDER_DASHBOARD_SELECT }>;

function toCents(value: unknown): number {
  return Math.round(Number(value ?? 0) * 100);
}

function fromCents(cents: number): number {
  return cents / 100;
}

function round1(value: number): number {
  return Math.round(value * 10) / 10;
}

function sharePercent(part: number, total: number): number {
  return total > 0 ? round1((part / total) * 100) : 0;
}

function addDays(dateOnly: string, days: number): string {
  const base = Date.parse(`${dateOnly}T00:00:00.000Z`);
  return new Date(base + days * DAY_IN_MS).toISOString().slice(0, 10);
}

function listDates(from: string, to: string): string[] {
  const out: string[] = [];
  let cursor = from;
  while (cursor <= to) {
    out.push(cursor);
    cursor = addDays(cursor, 1);
  }
  return out;
}

function shortDateBr(dateOnly: string): string {
  const [, month, day] = dateOnly.split('-');
  return `${day}/${month}`;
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

function bandForHour(hour: number): FaixaHorariaDashboard {
  if (hour <= 5) return 'MADRUGADA';
  if (hour <= 11) return 'MANHA';
  if (hour <= 17) return 'TARDE';
  return 'NOITE';
}

function isAddonGroup(groupName: string): boolean {
  return groupName
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim()
    .startsWith('adicion');
}

function normalizePhone(phone: string): string {
  return phone.replace(/\D/g, '');
}

function customerIdentity(row: Pick<DashboardOrderRow, 'customerAuthId' | 'customerPhone' | 'customerName'>): {
  key: string;
  channel: 'ONLINE' | 'MANUAL';
} {
  if (row.customerAuthId) {
    return { key: `online:${row.customerAuthId}`, channel: 'ONLINE' };
  }
  const digits = normalizePhone(row.customerPhone);
  if (digits.length >= 8) {
    return { key: `phone:${digits}`, channel: 'MANUAL' };
  }
  return { key: `manual:${row.customerName.trim().toLowerCase()}`, channel: 'MANUAL' };
}

function parseItems(raw: Prisma.JsonValue): ItemDoPedido[] {
  if (!Array.isArray(raw)) return [];
  return raw as unknown as ItemDoPedido[];
}

function parseHistory(raw: Prisma.JsonValue): PassoDoPedido[] {
  if (!Array.isArray(raw)) return [];
  return raw as unknown as PassoDoPedido[];
}

function parseAddress(raw: Prisma.JsonValue | null): EnderecoDaEntrega | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  return raw as unknown as EnderecoDaEntrega;
}

function computeMedian(values: number[]): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  const median =
    sorted.length % 2 === 0 ? ((sorted[mid - 1] ?? 0) + (sorted[mid] ?? 0)) / 2 : (sorted[mid] ?? 0);
  return round1(median);
}

function computeAverage(values: number[]): number | null {
  if (values.length === 0) return null;
  const sum = values.reduce((acc, v) => acc + v, 0);
  return round1(sum / values.length);
}

function kpi(current: number, previous: number): KpiComparadoDashboard {
  return {
    current,
    previous,
    deltaPercent: percentChange(current, previous),
  };
}

function safeCsvCell(value: string | number | null | undefined): string {
  const raw = value === null || value === undefined ? '' : String(value);
  const neutralized = /^[=+\-@\t\r]/.test(raw) ? `'${raw}` : raw;
  if (/[;"\r\n]/.test(neutralized)) {
    return `"${neutralized.replace(/"/g, '""')}"`;
  }
  return neutralized;
}

function formatMoneyCsv(value: number): string {
  return value.toFixed(2).replace('.', ',');
}

@Injectable()
export class StoreDashboardService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly catalogo: StoreCatalogService,
    @Optional() private readonly realtimeGateway?: RealtimeGateway,
  ) {}

  async overview(
    user: User,
    query: StoreDashboardQuery,
    now = new Date(),
  ): Promise<DashboardDaLoja> {
    const companyId = await this.catalogo.resolveCompanyId(user);
    const window = this.resolveWindow(query, now);

    const filterWhere = this.buildOrderFilterWhere(companyId, query);

    const [
      currentOrders,
      previousOrders,
      storeSettings,
      products,
      categories,
      livePendingAccept,
      liveInProgress,
      livePendingDirectPix,
      liveFailedRefund,
      activeAgent,
      printedLast24h,
      failedLast24h,
    ] = await Promise.all([
      this.prisma.storeOrder.findMany({
        where: {
          ...filterWhere,
          createdAt: { gte: window.fromDate, lte: window.toDate },
        },
        select: ORDER_DASHBOARD_SELECT,
        orderBy: { createdAt: 'asc' },
      }),
      this.prisma.storeOrder.findMany({
        where: {
          ...filterWhere,
          createdAt: { gte: window.previousFromDate, lte: window.previousToDate },
        },
        select: {
          stage: true,
          total: true,
          customerAuthId: true,
          customerPhone: true,
          customerName: true,
          createdAt: true,
        },
      }),
      this.prisma.storeSettings.findUnique({
        where: { companyId },
        select: { slug: true, name: true, acceptsOrders: true },
      }),
      this.prisma.storeProduct.findMany({
        where: { companyId },
        select: {
          id: true,
          name: true,
          categoryId: true,
          stock: true,
          status: true,
          category: { select: { id: true, name: true, paused: true } },
        },
      }),
      this.prisma.storeCategory.findMany({
        where: { companyId },
        select: { id: true, name: true, paused: true },
      }),
      this.prisma.storeOrder.count({
        where: { companyId, stage: 'NOVO' },
      }),
      this.prisma.storeOrder.count({
        where: {
          companyId,
          stage: { in: ['ACEITO', 'EM_PREPARO', 'PRONTO', 'SAIU_PARA_ENTREGA'] },
        },
      }),
      this.prisma.storeOrder.count({
        where: {
          companyId,
          paymentMethod: 'PIX_DIRETO',
          paidAt: null,
          stage: { notIn: ['CANCELADO', 'AGUARDANDO_PAGAMENTO'] },
        },
      }),
      this.prisma.storeOrder.count({
        where: { companyId, paymentStatus: 'ESTORNO_FALHOU' },
      }),
      this.prisma.storePrintAgent.findFirst({
        where: { companyId, status: 'ACTIVE' },
        orderBy: { createdAt: 'desc' },
      }),
      this.prisma.storePrintJob.count({
        where: {
          companyId,
          status: 'PRINTED',
          createdAt: { gte: new Date(now.getTime() - DAY_IN_MS) },
        },
      }),
      this.prisma.storePrintJob.count({
        where: {
          companyId,
          status: 'FAILED',
          createdAt: { gte: new Date(now.getTime() - DAY_IN_MS) },
        },
      }),
    ]);

    const productById = new Map(products.map((p) => [p.id, p]));
    const categoryById = new Map(categories.map((c) => [c.id, c]));

    // ---- KPIs período atual e anterior ----
    let revenueCents = 0;
    let itemsSubtotalCents = 0;
    let deliveryFeesCents = 0;
    let couponDiscountsCents = 0;
    let promoDiscountsCents = 0;
    let validOrdersCount = 0;
    let onlineOrdersCount = 0;
    let manualOrdersCount = 0;
    let totalItemUnits = 0;

    let cancelledOrdersCount = 0;
    let cancelledValueCents = 0;
    let cancelledByStore = 0;
    let cancelledByCustomer = 0;
    let cancelledBySystem = 0;

    let ordersWithCoupon = 0;
    let ordersWithPromotion = 0;
    let cashOrdersCount = 0;
    let cashOrdersWithChangeCount = 0;
    let scheduledOrdersCount = 0;
    let immediateOrdersCount = 0;

    // Estruturas agregadoras
    const productStats = new Map<
      string,
      {
        productId: string;
        name: string;
        categoryId: string | null;
        categoryName: string | null;
        units: number;
        orderIds: Set<string>;
        revenueCents: number;
      }
    >();
    const categoryStats = new Map<
      string,
      { categoryId: string | null; name: string; paused: boolean; units: number; revenueCents: number }
    >();
    const addonStats = new Map<
      string,
      { name: string; groupName: string; count: number; isPaidAddonGroup: boolean }
    >();
    const couponStats = new Map<
      string,
      { code: string; uses: number; discountCents: number; revenueCents: number }
    >();
    const promoStats = new Map<
      string,
      {
        id: string;
        name: string;
        rotulo: string;
        orderIds: Set<string>;
        discountCents: number;
        revenueCents: number;
      }
    >();
    const paymentStats = new Map<string, { method: string; orders: number; revenueCents: number }>();
    const fulfillmentStats = new Map<
      ModalidadeDistribuicaoDashboard['key'],
      { orders: number; revenueCents: number; deliveryFeesCents: number }
    >([
      ['ENTREGA_MOTOBOYCITY', { orders: 0, revenueCents: 0, deliveryFeesCents: 0 }],
      ['ENTREGA_LOJA', { orders: 0, revenueCents: 0, deliveryFeesCents: 0 }],
      ['RETIRADA', { orders: 0, revenueCents: 0, deliveryFeesCents: 0 }],
    ]);
    const neighborhoodStats = new Map<
      string,
      { label: string; orders: number; revenueCents: number; deliveryFeesCents: number }
    >();
    const customerStats = new Map<
      string,
      {
        key: string;
        name: string;
        phone: string;
        orders: number;
        totalCents: number;
        lastOrderAt: Date;
        channel: 'ONLINE' | 'MANUAL';
        onlineUid: string | null;
      }
    >();

    // Demanda (dia da semana x faixa horária, e por hora)
    const demandMatrix = new Map<string, { orders: number; revenueCents: number }>();
    for (let wd = 0; wd < 7; wd += 1) {
      for (const band of BANDS) {
        demandMatrix.set(`${wd}:${band}`, { orders: 0, revenueCents: 0 });
      }
    }
    const byHour: Array<{ hour: number; orders: number; revenueCents: number }> = Array.from(
      { length: 24 },
      (_, hour) => ({ hour, orders: 0, revenueCents: 0 }),
    );
    const byWeekday: Array<{ weekday: number; orders: number; revenueCents: number }> = Array.from(
      { length: 7 },
      (_, weekday) => ({ weekday, orders: 0, revenueCents: 0 }),
    );

    // Tempos de cozinha
    const acceptMinutes: number[] = [];
    const prepMinutesList: number[] = [];
    let prepOnTimeCount = 0;
    const totalDeliveryMinutes: number[] = [];
    const totalPickupMinutes: number[] = [];

    // Série temporal
    const { granularity, points, bucketIndexForDate } = this.createSeriesBuckets(
      window.from,
      window.to,
      window.days,
    );

    for (const row of currentOrders) {
      if (row.stage === 'AGUARDANDO_PAGAMENTO') continue;

      const spParts = saoPauloDateParts(row.createdAt);
      const bucketIdx = bucketIndexForDate(row.createdAt, window.fromDate);

      if (row.stage === 'CANCELADO') {
        cancelledOrdersCount += 1;
        cancelledValueCents += toCents(row.total);
        if (row.cancelledBy === 'LOJA') cancelledByStore += 1;
        else if (row.cancelledBy === 'CLIENTE') cancelledByCustomer += 1;
        else if (row.cancelledBy === 'SISTEMA') cancelledBySystem += 1;
        if (bucketIdx !== null && points[bucketIdx]) {
          points[bucketIdx].cancelled += 1;
        }
        continue;
      }

      // Pedido válido
      validOrdersCount += 1;
      const totalCents = toCents(row.total);
      const subtotalCents = toCents(row.subtotal);
      const feeCents = toCents(row.deliveryFee);
      const couponDiscCents = toCents(row.couponDiscount);

      revenueCents += totalCents;
      itemsSubtotalCents += subtotalCents;
      deliveryFeesCents += feeCents;
      couponDiscountsCents += couponDiscCents;

      if (row.customerAuthId) onlineOrdersCount += 1;
      else manualOrdersCount += 1;

      if (row.scheduledStart) scheduledOrdersCount += 1;
      else immediateOrdersCount += 1;

      if (bucketIdx !== null && points[bucketIdx]) {
        points[bucketIdx].orders += 1;
        points[bucketIdx].revenue = fromCents(toCents(points[bucketIdx].revenue) + totalCents);
      }

      // Demanda horária e semanal
      const band = bandForHour(spParts.hour);
      const cell = demandMatrix.get(`${spParts.weekday}:${band}`);
      if (cell) {
        cell.orders += 1;
        cell.revenueCents += totalCents;
      }
      const hourBucket = byHour[spParts.hour];
      if (hourBucket) {
        hourBucket.orders += 1;
        hourBucket.revenueCents += totalCents;
      }
      const wdBucket = byWeekday[spParts.weekday];
      if (wdBucket) {
        wdBucket.orders += 1;
        wdBucket.revenueCents += totalCents;
      }

      // Pagamento
      const pay = paymentStats.get(row.paymentMethod) ?? {
        method: row.paymentMethod,
        orders: 0,
        revenueCents: 0,
      };
      pay.orders += 1;
      pay.revenueCents += totalCents;
      paymentStats.set(row.paymentMethod, pay);
      if (row.paymentMethod === 'DINHEIRO') {
        cashOrdersCount += 1;
        if (row.changeFor !== null) cashOrdersWithChangeCount += 1;
      }

      // Modalidade e entregador
      const fulfillmentKey: ModalidadeDistribuicaoDashboard['key'] =
        row.modality === 'RETIRADA'
          ? 'RETIRADA'
          : row.courier === 'LOJA'
            ? 'ENTREGA_LOJA'
            : 'ENTREGA_MOTOBOYCITY';
      const fulf = fulfillmentStats.get(fulfillmentKey)!;
      fulf.orders += 1;
      fulf.revenueCents += totalCents;
      fulf.deliveryFeesCents += feeCents;

      // Bairros
      const address = parseAddress(row.address);
      const rawBairro = address?.bairro?.trim();
      if (rawBairro) {
        const key = rawBairro
          .normalize('NFD')
          .replace(/[\u0300-\u036f]/g, '')
          .toLowerCase();
        const nb = neighborhoodStats.get(key) ?? {
          label: rawBairro,
          orders: 0,
          revenueCents: 0,
          deliveryFeesCents: 0,
        };
        nb.orders += 1;
        nb.revenueCents += totalCents;
        nb.deliveryFeesCents += feeCents;
        neighborhoodStats.set(key, nb);
      }

      // Cupom
      if (row.couponCode) {
        ordersWithCoupon += 1;
        const cp = couponStats.get(row.couponCode) ?? {
          code: row.couponCode,
          uses: 0,
          discountCents: 0,
          revenueCents: 0,
        };
        cp.uses += 1;
        cp.discountCents += couponDiscCents;
        cp.revenueCents += totalCents;
        couponStats.set(row.couponCode, cp);
      }

      // Clientes
      const cust = customerIdentity(row);
      const existingCust = customerStats.get(cust.key);
      if (existingCust) {
        existingCust.orders += 1;
        existingCust.totalCents += totalCents;
        if (row.createdAt > existingCust.lastOrderAt) {
          existingCust.lastOrderAt = row.createdAt;
          existingCust.name = row.customerName;
          existingCust.phone = row.customerPhone;
        }
      } else {
        customerStats.set(cust.key, {
          key: cust.key,
          name: row.customerName,
          phone: row.customerPhone,
          orders: 1,
          totalCents,
          lastOrderAt: row.createdAt,
          channel: cust.channel,
          onlineUid: row.customerAuthId || null,
        });
      }

      // Itens, categorias, adicionais e promoções
      const items = parseItems(row.items);
      let orderHasPromo = false;
      const promosSeenInOrder = new Set<string>();
      for (const item of items) {
        const qty = Math.max(0, Number(item.quantidade || 0));
        const itemTotalCents = toCents(item.total);
        totalItemUnits += qty;

        const catalogProd = productById.get(item.produtoId);
        const catId = catalogProd?.categoryId ?? null;
        const catObj = catId ? categoryById.get(catId) : null;
        const catName = catObj?.name ?? catalogProd?.category?.name ?? null;

        const pStat = productStats.get(item.produtoId) ?? {
          productId: item.produtoId,
          name: catalogProd?.name ?? item.nome,
          categoryId: catId,
          categoryName: catName,
          units: 0,
          orderIds: new Set<string>(),
          revenueCents: 0,
        };
        pStat.units += qty;
        pStat.orderIds.add(row.id);
        pStat.revenueCents += itemTotalCents;
        productStats.set(item.produtoId, pStat);

        const catKey = catId ?? '__sem_categoria__';
        const cStat = categoryStats.get(catKey) ?? {
          categoryId: catId,
          name: catName ?? 'Sem categoria / removidos',
          paused: catObj?.paused ?? false,
          units: 0,
          revenueCents: 0,
        };
        cStat.units += qty;
        cStat.revenueCents += itemTotalCents;
        categoryStats.set(catKey, cStat);

        // Adicionais / escolhas
        if (Array.isArray(item.grupos) && item.grupos.length > 0) {
          for (const g of item.grupos) {
            const paidGroup = isAddonGroup(g.grupo);
            for (const optionName of g.opcoes ?? []) {
              const cleanOpt = optionName.trim();
              if (!cleanOpt) continue;
              const aKey = `${g.grupo.trim().toLowerCase()}::${cleanOpt.toLowerCase()}`;
              const aStat = addonStats.get(aKey) ?? {
                name: cleanOpt,
                groupName: g.grupo.trim(),
                count: 0,
                isPaidAddonGroup: paidGroup,
              };
              aStat.count += Math.max(1, qty);
              addonStats.set(aKey, aStat);
            }
          }
        } else if (Array.isArray(item.escolhas) && item.escolhas.length > 0) {
          for (const optionName of item.escolhas) {
            const cleanOpt = optionName.trim();
            if (!cleanOpt) continue;
            const aKey = `escolhas::${cleanOpt.toLowerCase()}`;
            const aStat = addonStats.get(aKey) ?? {
              name: cleanOpt,
              groupName: 'Escolhas',
              count: 0,
              isPaidAddonGroup: false,
            };
            aStat.count += Math.max(1, qty);
            addonStats.set(aKey, aStat);
          }
        }

        // Promoções
        if (item.promocao) {
          orderHasPromo = true;
          const pDiscCents = toCents(item.promocao.desconto);
          promoDiscountsCents += pDiscCents;
          const prStat = promoStats.get(item.promocao.id) ?? {
            id: item.promocao.id,
            name: item.promocao.nome,
            rotulo: item.promocao.rotulo,
            orderIds: new Set<string>(),
            discountCents: 0,
            revenueCents: 0,
          };
          prStat.discountCents += pDiscCents;
          if (!promosSeenInOrder.has(item.promocao.id)) {
            promosSeenInOrder.add(item.promocao.id);
            prStat.orderIds.add(row.id);
            prStat.revenueCents += totalCents;
          }
          promoStats.set(item.promocao.id, prStat);
        }
      }
      if (orderHasPromo) ordersWithPromotion += 1;

      // SLA da cozinha via history
      const history = parseHistory(row.history);
      const stepTime = (stage: string): number | null => {
        const found = history.find((step) => step.etapa === stage);
        if (!found) return null;
        const ts = Date.parse(found.em);
        return Number.isNaN(ts) ? null : ts;
      };
      const tNovo = stepTime('NOVO');
      const tAceito = stepTime('ACEITO');
      const tPronto = stepTime('PRONTO');
      const tEntregue = stepTime('ENTREGUE');

      if (tNovo !== null && tAceito !== null && tAceito > tNovo) {
        const diffMin = (tAceito - tNovo) / 60_000;
        if (diffMin <= MAX_REASONABLE_STAGE_MINUTES) acceptMinutes.push(diffMin);
      }
      if (tAceito !== null && tPronto !== null && tPronto >= tAceito) {
        const diffMin = (tPronto - tAceito) / 60_000;
        if (diffMin <= MAX_REASONABLE_STAGE_MINUTES) {
          prepMinutesList.push(diffMin);
          if (row.prepMinutes > 0 && diffMin <= row.prepMinutes) {
            prepOnTimeCount += 1;
          }
        }
      }
      const tStart = tNovo ?? tAceito;
      if (tStart !== null && tEntregue !== null && tEntregue >= tStart) {
        const diffMin = (tEntregue - tStart) / 60_000;
        if (diffMin <= MAX_REASONABLE_STAGE_MINUTES) {
          if (row.modality === 'ENTREGA') totalDeliveryMinutes.push(diffMin);
          else totalPickupMinutes.push(diffMin);
        }
      }
    }

    // ---- Período anterior ----
    let prevRevenueCents = 0;
    let prevValidOrders = 0;
    let prevCancelledOrders = 0;
    const prevCustomers = new Set<string>();

    for (const row of previousOrders) {
      if (row.stage === 'AGUARDANDO_PAGAMENTO') continue;
      if (row.stage === 'CANCELADO') {
        prevCancelledOrders += 1;
        continue;
      }
      prevValidOrders += 1;
      const cents = toCents(row.total);
      prevRevenueCents += cents;
      prevCustomers.add(customerIdentity(row).key);

      const prevBucketIdx = bucketIndexForDate(row.createdAt, window.previousFromDate);
      if (prevBucketIdx !== null && points[prevBucketIdx]) {
        points[prevBucketIdx].previousOrders += 1;
        points[prevBucketIdx].previousRevenue = fromCents(
          toCents(points[prevBucketIdx].previousRevenue) + cents,
        );
      }
    }

    // ---- Clientes novos vs recorrentes ----
    const onlineUids = [...customerStats.values()]
      .map((c) => c.onlineUid)
      .filter((uid): uid is string => Boolean(uid));
    const hasManualCustomers = [...customerStats.values()].some((c) => c.channel === 'MANUAL');

    const [priorOnlineRows, priorManualRows] = await Promise.all([
      onlineUids.length > 0
        ? this.prisma.storeOrder.findMany({
            where: {
              companyId,
              customerAuthId: { in: onlineUids },
              stage: { notIn: ['AGUARDANDO_PAGAMENTO', 'CANCELADO'] },
              createdAt: { lt: window.fromDate },
            },
            select: { customerAuthId: true },
            distinct: ['customerAuthId'],
          })
        : Promise.resolve([]),
      hasManualCustomers
        ? this.prisma.storeOrder.findMany({
            where: {
              companyId,
              customerAuthId: '',
              stage: { notIn: ['AGUARDANDO_PAGAMENTO', 'CANCELADO'] },
              createdAt: { lt: window.fromDate },
            },
            select: { customerPhone: true, customerName: true },
          })
        : Promise.resolve([]),
    ]);

    const priorCustomerKeys = new Set<string>();
    for (const r of priorOnlineRows) priorCustomerKeys.add(`online:${r.customerAuthId}`);
    for (const r of priorManualRows) {
      priorCustomerKeys.add(
        customerIdentity({
          customerAuthId: '',
          customerPhone: r.customerPhone,
          customerName: r.customerName,
        }).key,
      );
    }

    let returningCustomersCount = 0;
    let newCustomersCount = 0;
    for (const cust of customerStats.values()) {
      if (cust.orders >= 2 || priorCustomerKeys.has(cust.key)) {
        returningCustomersCount += 1;
      } else {
        newCustomersCount += 1;
      }
    }

    const totalRevenue = fromCents(revenueCents);
    const prevRevenue = fromCents(prevRevenueCents);
    const avgTicket = validOrdersCount > 0 ? fromCents(Math.round(revenueCents / validOrdersCount)) : 0;
    const prevAvgTicket = prevValidOrders > 0 ? fromCents(Math.round(prevRevenueCents / prevValidOrders)) : 0;

    const totalDecided = validOrdersCount + cancelledOrdersCount;
    const cancelRate = totalDecided > 0 ? round1((cancelledOrdersCount / totalDecided) * 100) : 0;
    const prevDecided = prevValidOrders + prevCancelledOrders;
    const prevCancelRate = prevDecided > 0 ? round1((prevCancelledOrders / prevDecided) * 100) : 0;

    const totalDiscountsCents = couponDiscountsCents + promoDiscountsCents;
    const grossItemsBeforeDiscountsCents = itemsSubtotalCents + promoDiscountsCents;
    const discountRatePercent = sharePercent(totalDiscountsCents, grossItemsBeforeDiscountsCents);

    // Produtos & Categorias
    const soldProductIds = new Set(productStats.keys());
    const allProductRankings: ProdutoRankingDashboard[] = [...productStats.values()].map((stat) => {
      const prod = productById.get(stat.productId);
      return {
        productId: stat.productId,
        name: stat.name,
        categoryName: stat.categoryName,
        units: stat.units,
        orders: stat.orderIds.size,
        revenue: fromCents(stat.revenueCents),
        sharePercent: sharePercent(stat.revenueCents, itemsSubtotalCents),
        stock: prod?.stock ?? null,
        available: prod ? prod.status === 'PUBLISHED' : null,
        published: prod ? prod.status !== 'DRAFT' : null,
      };
    });

    const topByRevenue = [...allProductRankings]
      .sort((a, b) => b.revenue - a.revenue || b.units - a.units)
      .slice(0, 15);
    const topByUnits = [...allProductRankings]
      .sort((a, b) => b.units - a.units || b.revenue - a.revenue)
      .slice(0, 15);

    const unsoldProducts: ProdutoSemVendaDashboard[] = products
      .filter(
        (p) =>
          p.status === 'PUBLISHED' &&
          p.category !== null &&
          !p.category.paused &&
          !soldProductIds.has(p.id),
      )
      .sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'))
      .slice(0, 15)
      .map((p) => ({
        productId: p.id,
        name: p.name,
        categoryName: p.category?.name ?? null,
        stock: p.stock,
      }));

    const categoriesRanking: CategoriaRankingDashboard[] = [...categoryStats.values()]
      .sort((a, b) => b.revenueCents - a.revenueCents || b.units - a.units)
      .map((c) => ({
        categoryId: c.categoryId,
        name: c.name,
        paused: c.paused,
        units: c.units,
        revenue: fromCents(c.revenueCents),
        sharePercent: sharePercent(c.revenueCents, itemsSubtotalCents),
      }));

    const topAddons: AdicionalRankingDashboard[] = [...addonStats.values()]
      .sort((a, b) => Number(b.isPaidAddonGroup) - Number(a.isPaidAddonGroup) || b.count - a.count)
      .slice(0, 12);

    const couponsRanking: CupomDesempenhoDashboard[] = [...couponStats.values()]
      .sort((a, b) => b.revenueCents - a.revenueCents || b.uses - a.uses)
      .map((c) => ({
        code: c.code,
        uses: c.uses,
        discountTotal: fromCents(c.discountCents),
        revenueGenerated: fromCents(c.revenueCents),
        averageTicket: c.uses > 0 ? fromCents(Math.round(c.revenueCents / c.uses)) : 0,
      }));

    const promotionsRanking: PromocaoDesempenhoDashboard[] = [...promoStats.values()]
      .sort((a, b) => b.revenueCents - a.revenueCents || b.orderIds.size - a.orderIds.size)
      .map((p) => ({
        id: p.id,
        name: p.name,
        rotulo: p.rotulo,
        orders: p.orderIds.size,
        discountTotal: fromCents(p.discountCents),
        revenueGenerated: fromCents(p.revenueCents),
      }));

    const paymentItems: PagamentoDistribuicaoDashboard[] = [...paymentStats.values()]
      .sort((a, b) => b.revenueCents - a.revenueCents || b.orders - a.orders)
      .map((p) => ({
        method: p.method,
        label: PAYMENT_LABELS[p.method] ?? p.method,
        orders: p.orders,
        revenue: fromCents(p.revenueCents),
        sharePercent: sharePercent(p.revenueCents, revenueCents),
      }));

    const fulfillmentLabels: Record<ModalidadeDistribuicaoDashboard['key'], string> = {
      ENTREGA_MOTOBOYCITY: 'Entrega · MOTOboyCity',
      ENTREGA_LOJA: 'Entrega · Entregador da loja',
      RETIRADA: 'Retirada na loja',
    };
    const fulfillmentItems: ModalidadeDistribuicaoDashboard[] = [...fulfillmentStats.entries()].map(
      ([key, s]) => ({
        key,
        label: fulfillmentLabels[key],
        orders: s.orders,
        revenue: fromCents(s.revenueCents),
        sharePercent: sharePercent(s.orders, validOrdersCount),
        averageDeliveryFee: s.orders > 0 ? fromCents(Math.round(s.deliveryFeesCents / s.orders)) : 0,
      }),
    );

    const neighborhoods: BairroRankingDashboard[] = [...neighborhoodStats.values()]
      .sort((a, b) => b.revenueCents - a.revenueCents || b.orders - a.orders)
      .slice(0, 12)
      .map((nb) => ({
        neighborhood: nb.label,
        orders: nb.orders,
        revenue: fromCents(nb.revenueCents),
        averageTicket: nb.orders > 0 ? fromCents(Math.round(nb.revenueCents / nb.orders)) : 0,
        deliveryFeesTotal: fromCents(nb.deliveryFeesCents),
        sharePercent: sharePercent(nb.revenueCents, revenueCents),
      }));

    const topCustomers: ClienteDestaqueDashboard[] = [...customerStats.values()]
      .sort((a, b) => b.totalCents - a.totalCents || b.orders - a.orders)
      .slice(0, 10)
      .map((c) => ({
        key: c.key,
        name: c.name,
        phone: c.phone,
        orders: c.orders,
        totalSpent: fromCents(c.totalCents),
        averageTicket: c.orders > 0 ? fromCents(Math.round(c.totalCents / c.orders)) : 0,
        lastOrderAt: c.lastOrderAt.toISOString(),
        channel: c.channel,
      }));

    // Demanda
    const matrix: CelulaDemandaDashboard[] = [];
    for (let weekday = 0; weekday < 7; weekday += 1) {
      for (const band of BANDS) {
        const c = demandMatrix.get(`${weekday}:${band}`)!;
        matrix.push({ weekday, band, orders: c.orders, revenue: fromCents(c.revenueCents) });
      }
    }
    const hourItems: HoraPicoDashboard[] = byHour.map((h) => ({
      hour: h.hour,
      orders: h.orders,
      revenue: fromCents(h.revenueCents),
    }));
    const topHours = [...hourItems]
      .filter((h) => h.orders > 0)
      .sort((a, b) => b.orders - a.orders || b.revenue - a.revenue)
      .slice(0, 3);
    const bestWeekday = [...byWeekday]
      .filter((w) => w.orders > 0)
      .sort((a, b) => b.orders - a.orders || b.revenueCents - a.revenueCents)[0];

    // Alertas ao vivo de estoque e impressora
    let lowStockCount = 0;
    let outOfStockCount = 0;
    let pausedProductsCount = 0;
    let activeProductsCount = 0;
    for (const p of products) {
      if (p.status === 'PUBLISHED') {
        activeProductsCount += 1;
        if (p.stock !== null) {
          if (p.stock === 0) outOfStockCount += 1;
          else if (p.stock <= LOW_STOCK_THRESHOLD) lowStockCount += 1;
        }
      } else if (p.status === 'PAUSED') {
        pausedProductsCount += 1;
      }
    }
    const pausedCategoriesCount = categories.filter((c) => c.paused).length;
    const printerOnline = activeAgent
      ? (this.realtimeGateway?.isPrintAgentConnected(activeAgent.id) ?? false) ||
        (activeAgent.lastSeenAt !== null &&
          now.getTime() - activeAgent.lastSeenAt.getTime() <= AGENT_ONLINE_WINDOW_MS)
      : false;

    return {
      generatedAt: now.toISOString(),
      period: {
        from: window.from,
        to: window.to,
        days: window.days,
        live: window.live,
        previousFrom: window.previousFrom,
        previousTo: window.previousTo,
      },
      filters: {
        channel: query.channel,
        modality: query.modality,
      },
      store: {
        configured: Boolean(storeSettings),
        slug: storeSettings?.slug ?? null,
        name: storeSettings?.name ?? null,
        acceptsOrders: storeSettings?.acceptsOrders ?? false,
      },
      liveNow: {
        pendingAcceptCount: livePendingAccept,
        inProgressCount: liveInProgress,
        pendingDirectPixCount: livePendingDirectPix,
        failedRefundCount: liveFailedRefund,
        lowStockCount,
        outOfStockCount,
        pausedProductsCount,
        pausedCategoriesCount,
        activeProductsCount,
        printer: {
          paired: Boolean(activeAgent),
          online: printerOnline,
          agentName: activeAgent?.name ?? null,
          printerName: activeAgent?.printerName ?? null,
          printedLast24h,
          failedLast24h,
        },
      },
      kpis: {
        revenue: kpi(totalRevenue, prevRevenue),
        itemsSubtotal: fromCents(itemsSubtotalCents),
        deliveryFees: fromCents(deliveryFeesCents),
        couponDiscounts: fromCents(couponDiscountsCents),
        promoDiscounts: fromCents(promoDiscountsCents),
        totalDiscounts: fromCents(totalDiscountsCents),
        discountRatePercent,
        validOrders: kpi(validOrdersCount, prevValidOrders),
        onlineOrdersCount,
        manualOrdersCount,
        averageOrdersPerDay: round1(validOrdersCount / window.days),
        averageTicket: kpi(avgTicket, prevAvgTicket),
        averageItemsPerOrder: validOrdersCount > 0 ? round1(totalItemUnits / validOrdersCount) : 0,
        cancellationRate: kpi(cancelRate, prevCancelRate),
        cancelledOrdersCount,
        cancelledValue: fromCents(cancelledValueCents),
        cancelledByStore,
        cancelledByCustomer,
        cancelledBySystem,
        uniqueCustomers: kpi(customerStats.size, prevCustomers.size),
        newCustomersCount,
        returningCustomersCount,
        repeatRatePercent: sharePercent(returningCustomersCount, customerStats.size),
      },
      series: { granularity, points },
      demand: {
        matrix,
        byHour: hourItems,
        topHours,
        peakWeekday: bestWeekday
          ? {
              weekday: bestWeekday.weekday,
              orders: bestWeekday.orders,
              revenue: fromCents(bestWeekday.revenueCents),
            }
          : null,
      },
      catalog: {
        topByRevenue,
        topByUnits,
        unsoldProducts,
        categories: categoriesRanking,
        topAddons,
      },
      marketing: {
        coupons: couponsRanking,
        promotions: promotionsRanking,
        ordersWithCoupon,
        ordersWithPromotion,
      },
      payments: {
        items: paymentItems,
        cashOrdersCount,
        cashOrdersWithChangeCount,
      },
      fulfillment: {
        items: fulfillmentItems,
        scheduledOrdersCount,
        immediateOrdersCount,
      },
      neighborhoods,
      kitchen: {
        acceptAvgMinutes: computeAverage(acceptMinutes),
        acceptMedianMinutes: computeMedian(acceptMinutes),
        acceptSampleCount: acceptMinutes.length,
        prepAvgMinutes: computeAverage(prepMinutesList),
        prepMedianMinutes: computeMedian(prepMinutesList),
        prepSampleCount: prepMinutesList.length,
        prepOnTimePercent:
          prepMinutesList.length > 0 ? sharePercent(prepOnTimeCount, prepMinutesList.length) : null,
        totalDeliveryAvgMinutes: computeAverage(totalDeliveryMinutes),
        totalDeliveryMedianMinutes: computeMedian(totalDeliveryMinutes),
        totalDeliverySampleCount: totalDeliveryMinutes.length,
        totalPickupAvgMinutes: computeAverage(totalPickupMinutes),
        totalPickupMedianMinutes: computeMedian(totalPickupMinutes),
        totalPickupSampleCount: totalPickupMinutes.length,
      },
      topCustomers,
    };
  }

  async exportCsv(
    user: User,
    query: StoreDashboardExportQuery,
    now = new Date(),
  ): Promise<{ filename: string; content: string }> {
    const companyId = await this.catalogo.resolveCompanyId(user);
    const window = this.resolveWindow(query, now);
    const filename = `loja-${query.kind}-${window.from}-a-${window.to}.csv`;

    if (query.kind === 'orders') {
      const rows = await this.prisma.storeOrder.findMany({
        where: {
          ...this.buildOrderFilterWhere(companyId, query),
          stage: { not: 'AGUARDANDO_PAGAMENTO' },
          createdAt: { gte: window.fromDate, lte: window.toDate },
        },
        select: ORDER_DASHBOARD_SELECT,
        orderBy: { createdAt: 'desc' },
      });

      const lines = [
        [
          'Pedido',
          'Data/Hora (Brasilia)',
          'Canal',
          'Modalidade',
          'Etapa',
          'Cliente',
          'Telefone',
          'Pagamento',
          'Subtotal (R$)',
          'Cupom',
          'Desconto Cupom (R$)',
          'Taxa Entrega (R$)',
          'Total (R$)',
        ]
          .map(safeCsvCell)
          .join(';'),
        ...rows.map((r) =>
          [
            `#${r.number}`,
            formatDateTimeBr(r.createdAt),
            r.customerAuthId ? 'Loja online' : 'Pedido avulso',
            r.modality === 'RETIRADA' ? 'Retirada' : 'Entrega',
            r.stage,
            r.customerName,
            r.customerPhone,
            PAYMENT_LABELS[r.paymentMethod] ?? r.paymentMethod,
            formatMoneyCsv(fromCents(toCents(r.subtotal))),
            r.couponCode ?? '',
            formatMoneyCsv(fromCents(toCents(r.couponDiscount))),
            formatMoneyCsv(fromCents(toCents(r.deliveryFee))),
            formatMoneyCsv(fromCents(toCents(r.total))),
          ]
            .map(safeCsvCell)
            .join(';'),
        ),
      ];
      return { filename, content: `\uFEFF${lines.join('\r\n')}` };
    }

    const data = await this.overview(user, query, now);

    if (query.kind === 'products') {
      const lines = [
        ['Produto', 'Categoria', 'Unidades', 'Pedidos', 'Faturamento (R$)', 'Participacao (%)', 'Estoque']
          .map(safeCsvCell)
          .join(';'),
        ...data.catalog.topByRevenue.map((p) =>
          [
            p.name,
            p.categoryName ?? '',
            p.units,
            p.orders,
            formatMoneyCsv(p.revenue),
            String(p.sharePercent).replace('.', ','),
            p.stock === null ? 'Sem controle' : p.stock,
          ]
            .map(safeCsvCell)
            .join(';'),
        ),
      ];
      return { filename, content: `\uFEFF${lines.join('\r\n')}` };
    }

    const lines = [
      ['Periodo', 'Pedidos validos', 'Cancelados', 'Faturamento (R$)', 'Ticket medio (R$)']
        .map(safeCsvCell)
        .join(';'),
      ...data.series.points.map((pt) =>
        [
          pt.label,
          pt.orders,
          pt.cancelled,
          formatMoneyCsv(pt.revenue),
          formatMoneyCsv(pt.orders > 0 ? Math.round((pt.revenue / pt.orders) * 100) / 100 : 0),
        ]
          .map(safeCsvCell)
          .join(';'),
      ),
    ];
    return { filename, content: `\uFEFF${lines.join('\r\n')}` };
  }

  private buildOrderFilterWhere(
    companyId: string,
    query: Pick<StoreDashboardQuery, 'channel' | 'modality'>,
  ): Prisma.StoreOrderWhereInput {
    return {
      companyId,
      ...(query.channel === 'ONLINE'
        ? { customerAuthId: { not: '' } }
        : query.channel === 'MANUAL'
          ? { customerAuthId: '' }
          : {}),
      ...(query.modality !== 'ALL' ? { modality: query.modality } : {}),
    };
  }

  private resolveWindow(query: Pick<StoreDashboardQuery, 'from' | 'to'>, now: Date) {
    const today = dateInSaoPaulo(now);
    const to = query.to ?? today;
    const from = query.from ?? addDays(to, -6);

    const fromDate = startOfDayInSaoPaulo(from);
    const endOfTo = endOfDayInSaoPaulo(to);
    const live = isLiveWindow({ from: fromDate, to: endOfTo }, now);
    const toDate = live && now.getTime() < endOfTo.getTime() ? now : endOfTo;

    const days =
      Math.floor(
        (Date.parse(`${to}T00:00:00.000Z`) - Date.parse(`${from}T00:00:00.000Z`)) / DAY_IN_MS,
      ) + 1;

    const previousTo = addDays(from, -1);
    const previousFrom = addDays(previousTo, -(days - 1));
    const previousFromDate = startOfDayInSaoPaulo(previousFrom);
    const previousEndOfTo = endOfDayInSaoPaulo(previousTo);
    const durationMs = Math.max(0, toDate.getTime() - fromDate.getTime());
    const previousToDate = live
      ? new Date(Math.min(previousEndOfTo.getTime(), previousFromDate.getTime() + durationMs))
      : previousEndOfTo;

    return {
      from,
      to,
      days,
      live,
      fromDate,
      toDate,
      previousFrom,
      previousTo,
      previousFromDate,
      previousToDate,
    };
  }

  private createSeriesBuckets(
    from: string,
    to: string,
    days: number,
  ): {
    granularity: GranularidadeSerieDashboard;
    points: PontoSerieDashboard[];
    bucketIndexForDate: (date: Date, windowStart: Date) => number | null;
  } {
    if (days === 1) {
      const points: PontoSerieDashboard[] = Array.from({ length: 24 }, (_, hour) => ({
        key: String(hour).padStart(2, '0'),
        label: `${String(hour).padStart(2, '0')}h`,
        revenue: 0,
        orders: 0,
        cancelled: 0,
        previousRevenue: 0,
        previousOrders: 0,
      }));
      return {
        granularity: 'HOUR',
        points,
        bucketIndexForDate: (date: Date) => {
          const hour = saoPauloDateParts(date).hour;
          return hour >= 0 && hour < 24 ? hour : null;
        },
      };
    }

    if (days <= 90) {
      const dates = listDates(from, to);
      const points: PontoSerieDashboard[] = dates.map((d) => ({
        key: d,
        label: shortDateBr(d),
        revenue: 0,
        orders: 0,
        cancelled: 0,
        previousRevenue: 0,
        previousOrders: 0,
      }));
      return {
        granularity: 'DAY',
        points,
        bucketIndexForDate: (date: Date, windowStart: Date) => {
          const startDay = dateInSaoPaulo(windowStart);
          const curDay = dateInSaoPaulo(date);
          const idx = Math.floor(
            (Date.parse(`${curDay}T00:00:00.000Z`) - Date.parse(`${startDay}T00:00:00.000Z`)) /
              DAY_IN_MS,
          );
          return idx >= 0 && idx < points.length ? idx : null;
        },
      };
    }

    const weekCount = Math.ceil(days / 7);
    const points: PontoSerieDashboard[] = Array.from({ length: weekCount }, (_, idx) => {
      const weekStart = addDays(from, idx * 7);
      return {
        key: weekStart,
        label: `Sem ${shortDateBr(weekStart)}`,
        revenue: 0,
        orders: 0,
        cancelled: 0,
        previousRevenue: 0,
        previousOrders: 0,
      };
    });
    return {
      granularity: 'WEEK',
      points,
      bucketIndexForDate: (date: Date, windowStart: Date) => {
        const startDay = dateInSaoPaulo(windowStart);
        const curDay = dateInSaoPaulo(date);
        const dayOffset = Math.floor(
          (Date.parse(`${curDay}T00:00:00.000Z`) - Date.parse(`${startDay}T00:00:00.000Z`)) /
            DAY_IN_MS,
        );
        const idx = Math.floor(dayOffset / 7);
        return idx >= 0 && idx < points.length ? idx : null;
      },
    };
  }
}
