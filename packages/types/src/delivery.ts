export type DeliveryStatus =
  | 'SCHEDULED'
  | 'AWAITING_DRIVER'
  | 'ACCEPTED'
  | 'COLLECTED'
  | 'DELIVERED'
  /** Coletado mas nao entregue: a mercadoria volta para a loja. */
  | 'FAILED'
  | 'COMPLETED'
  | 'CANCELLED'
  | 'AWAITING_PAYMENT';

export type CustomerPaymentMethod = 'PREPAID' | 'CARD' | 'CASH' | 'PIX';

export interface DeliveryAddressItem {
  type: string;
  street: string | null;
  number: string | null;
  complement: string | null;
  city: string | null;
  state: string | null;
  zip: string | null;
  lat: number | null;
  lng: number | null;
  referenceNote: string | null;
}

export interface DeliveryListItem {
  id: string;
  displayNumber: number;
  companyId: string;
  companyName: string;
  batchId: string | null;
  serviceTypeId: string;
  serviceTypeName: string;
  status: DeliveryStatus;
  destinationKnownAtCreation: boolean;
  distanceKm: number | null;
  totalValue: number | null;
  driverValue: number | null;
  platformValue: number | null;
  requiresReturn: boolean;
  returnValue: number | null;
  /**
   * Dinheiro que o motoboy declarou ao marcar a entrega com retorno, para
   * devolver à loja. null = não informado; 0 = não recebeu dinheiro.
   */
  cashToReturn: number | null;
  paymentMethod: 'BILLED' | 'ONLINE';
  recipientName: string | null;
  recipientPhone: string | null;
  externalOrderNumber: string | null;
  driverNote: string | null;
  customerPaymentMethod: CustomerPaymentMethod | null;
  /** Etiqueta de urgente, marcada pela loja na criacao. */
  urgent: boolean;
  requiresDeliveryProof: boolean;
  requiresCollectionRecipient: boolean;
  pickupSurchargeChargedToDriver: boolean;
  /** Nome e valor da taxa adicional vigente na criação, congelados. */
  surchargeLabel: string | null;
  surchargeValue: number | null;
  statusChangedAt: string;
  /** Prazo congelado no aceite; null quando a expiracao automatica esta desligada. */
  pickupDeadlineAt: string | null;
  scheduledAt: string | null;
  createdAt: string;
}

export interface DeliveryDetail extends DeliveryListItem {
  addresses: DeliveryAddressItem[];
  driver: { id: string; name: string; email: string; phone: string } | null;
  invoice: {
    id: string;
    number: string;
    status: 'PENDING' | 'PAID' | 'OVERDUE' | 'CANCELLED';
  } | null;
  statusHistory: Array<{
    fromStatus: DeliveryStatus | null;
    toStatus: DeliveryStatus;
    changedAt: string;
    changedBy: { id: string; name: string } | null;
    note: string | null;
  }>;
  financialAdjustment?: {
    allowed: boolean;
    blockedReason: 'INVOICED' | 'DRIVER_REPASSE_NOT_PENDING' | 'DELIVERY_NOT_COMPLETED' | null;
  };
}

export interface DeliveryAddressInput {
  street: string;
  number: string;
  complement?: string;
  city: string;
  state: string;
  zip: string;
  referenceNote?: string;
  lat?: number;
  lng?: number;
}

export interface CreateDeliveryPayload {
  idempotencyKey?: string;
  serviceTypeId: string;
  destinationKnownAtCreation?: boolean;
  dropoffAddress?: DeliveryAddressInput;
  /** Só com `destinationKnownAtCreation: false`: o endereço digitado, só como referência. */
  referenceAddress?: DeliveryAddressInput;
  recipientName?: string;
  recipientPhone?: string;
  externalOrderNumber?: string;
  driverNote?: string;
  customerPaymentMethod?: CustomerPaymentMethod;
  requiresReturn?: boolean;
  urgent?: boolean;
  requiresDeliveryProof?: boolean;
  requiresCollectionRecipient?: boolean;
  pickupSurchargeChargedToDriver?: boolean;
  scheduledAt?: string;
}

export interface CreateDeliveryBatchPayload {
  idempotencyKey?: string;
  deliveries: CreateDeliveryPayload[];
}

export interface DeliveryBatchDetail {
  batchId: string;
  deliveries: DeliveryDetail[];
}

export interface DeliveryGroupResult {
  batchId: string | null;
  deliveries: DeliveryDetail[];
}

export interface OperationalDeliveryItem extends DeliveryListItem {
  addresses: DeliveryAddressItem[];
  /**
   * `avatarUrl` e nulo quando o motoboy nao enviou foto — o caso comum
   * enquanto o envio e novo. O mapa desenha as iniciais nesse caso.
   */
  driver: { id: string; name: string; phone: string; avatarUrl: string | null } | null;
  lastLocation: DeliveryTrackingPoint | null;
}

export interface DeliveryOperationsResult {
  active: OperationalDeliveryItem[];
  recent: OperationalDeliveryItem[];
  counts: Partial<Record<DeliveryStatus, number>>;
}

export interface DeliverySearchResult {
  items: DeliveryListItem[];
  page: number;
  pageSize: number;
  total: number;
}

export type OrderFinancialStatus =
  | 'UNBILLED'
  | 'PENDING'
  | 'OVERDUE'
  | 'PAID'
  | 'CANCELLED'
  | 'NOT_APPLICABLE'
  | 'NOT_READY'
  | 'INVOICE_CANCELLED';

export interface AdminOrderReportResult {
  items: Array<
    DeliveryListItem & {
      invoice: DeliveryDetail['invoice'];
      financialStatus: OrderFinancialStatus;
      completedAt: string | null;
    }
  >;
  page: number;
  pageSize: number;
  total: number;
  /** Agregação de TODOS os resultados, não apenas da página retornada. */
  summary: { totalValue: number; unpricedCount: number };
}

/** Agregados calculados no banco, sem transferir todo o historico ao cliente. */
export interface DeliverySummaryResult {
  totalCount: number;
  counts: Partial<Record<DeliveryStatus, number>>;
  totalValue: number;
  completedTotalValue: number;
  completedDriverValue: number;
  completedPlatformValue: number;
}

/**
 * A coordenada enviada definiria o destino e o preco, mas o GPS nao atingiu
 * a precisao tecnica minima. O app pode pedir uma nova captura somente para
 * este erro; nos demais, deve preservar a prova de local original.
 */
export type DeliveryCompletionErrorCode = 'DEFERRED_DESTINATION_GPS_ACCURACY_TOO_LOW';

export interface DeliveryDispatchAuditItem {
  id: string;
  offerId: string;
  driver: { id: string; name: string };
  offeredAt: string;
  respondedAt: string | null;
  response: 'PENDING' | 'ACCEPTED' | 'DECLINED' | 'EXPIRED';
}

/**
 * Rua identificada para a coordenada que o motoboy vai gravar como destino.
 *
 * Existe para ele CONFERIR antes de confirmar, no pedido criado sem endereco.
 * Todos os campos vem nulos quando o Google nao identifica a coordenada: isso
 * nao impede a entrega, so tira a conferencia daquele caso.
 */
/**
 * Quanto o motoboy recebe por esta entrega, calculado com o ponto em que ele
 * está AGORA — o mesmo que o aplicativo congela e manda na confirmação.
 *
 * Não é estimativa: o servidor guarda este cálculo amarrado a esse ponto
 * exato, e a confirmação com o mesmo ponto usa exatamente estes números. Uma
 * taxa adicional que ligue ou desligue entre o motoboy ler e tocar em
 * confirmar não muda o que ele leu.
 */
export interface DeliveryCompletionQuote {
  distanceKm: number;
  /** Já inclui o retorno, quando o pedido exige volta à coleta. */
  driverValue: number;
  /** A parte de `driverValue` que é retorno. `null` sem retorno. */
  returnValue: number | null;
}

export interface DeliveryDestinationPreview {
  street: string | null;
  number: string | null;
  city: string | null;
  state: string | null;
  zip: string | null;
  /** `null` quando o valor não pôde ser calculado — ver `quoteUnavailableReason`. */
  quote: DeliveryCompletionQuote | null;
  /**
   * Por que `quote` veio vazio.
   *
   * `IMPRECISE_LOCATION`: o ponto é impreciso demais para virar destino, e a
   * confirmação com ele será recusada — o motoboy precisa tentar o GPS de novo.
   * `UNAVAILABLE`: o cálculo falhou agora (rede, Google); a confirmação ainda
   * calcula por conta própria, e o valor aparece na carteira depois.
   */
  quoteUnavailableReason: 'IMPRECISE_LOCATION' | 'UNAVAILABLE' | null;
}

export interface MarkDeliveredPayload {
  lat?: number;
  lng?: number;
  /** Raio de erro do fix em metros — ver mark-delivered.schema.ts. */
  accuracy?: number;
  /**
   * Marcação retroativa: o motoboy esqueceu de tocar na hora e informa quando
   * entregou, em ISO 8601.
   *
   * Recusado quando o preço da entrega é definido pelo GPS do momento — ali a
   * coordenada é o valor, e declarar só o horário deixaria o preço vindo de uma
   * posição errada.
   */
  occurredAt?: string;
  /**
   * Na entrega com retorno: dinheiro recebido do cliente que o motoboy vai
   * devolver à loja; 0 = não recebeu dinheiro. Ignorado sem retorno.
   */
  cashToReturn?: number;
}

export interface MarkCollectedPayload {
  lat?: number;
  lng?: number;
  /** Raio de erro do fix em metros, quando o aparelho disponibilizar. */
  accuracy?: number;
  occurredAt?: string;
}

export interface CompleteReturnPayload {
  lat?: number;
  lng?: number;
  /** Raio de erro do fix em metros, quando o aparelho disponibilizar. */
  accuracy?: number;
}

export interface DeliveryTrackingPoint {
  id: string;
  lat: number;
  lng: number;
  accuracy: number | null;
  capturedAt: string;
}

export interface ReportDeliveryLocationResult extends DeliveryTrackingPoint {
  /** Sonda local do GPS perto da coleta. Ausente quando nao e necessaria. */
  pickupArrivalCheck?: { lat: number; lng: number };
}

export interface PickupArrivalEvent {
  deliveryId: string;
  displayNumber: number;
  driverId: string;
  arrivedAt: string;
}

export interface DeliveryTrackingDetail {
  deliveryId: string;
  displayNumber: number;
  status: DeliveryStatus;
  isActive: boolean;
  driver: { id: string; name: string } | null;
  lastLocation: DeliveryTrackingPoint | null;
  points: DeliveryTrackingPoint[];
  historyAvailableSince: string;
}

export interface ActiveDeliveryTrackingItem {
  deliveryId: string;
  displayNumber: number;
  companyId: string;
  companyName: string;
  driver: { id: string; name: string; phone: string };
  status: DeliveryStatus;
  lastLocation: DeliveryTrackingPoint | null;
}

export type PublicDeliveryTrackingStatus =
  'WAITING_DRIVER' | 'DRIVER_ASSIGNED' | 'IN_TRANSIT' | 'COMPLETED' | 'CANCELLED';

export interface PublicDeliveryTrackingLocation {
  lat: number;
  lng: number;
  capturedAt: string;
}

/** Contrato deliberadamente minimo para o link sem login. */
export interface PublicDeliveryTracking {
  status: PublicDeliveryTrackingStatus;
  updatedAt: string;
  location: PublicDeliveryTrackingLocation | null;
}

export interface PublicDeliveryTrackingLink {
  token: string;
  issuedAt: string;
}

export interface CompanyAddressItem {
  id: string;
  label: string | null;
  street: string;
  number: string;
  complement: string | null;
  city: string;
  state: string;
  zip: string;
  lat: number | null;
  lng: number | null;
}

export interface UpsertCompanyAddressPayload {
  label?: string;
  street: string;
  number: string;
  complement?: string;
  city: string;
  state: string;
  zip: string;
  lat?: number;
  lng?: number;
}

/**
 * Tempo por etapa do ciclo, derivado do historico de status — nenhuma coluna
 * nova no banco.
 *
 * Media, mediana e p90 juntas de proposito: media de tempo esconde a cauda, e
 * a cauda e onde mora o cliente irritado. `samples` acompanha cada etapa
 * porque com poucas amostras o p90 deixa de dizer algo util.
 */
export interface DeliveryStageSummary {
  samples: number;
  averageMinutes: number | null;
  medianMinutes: number | null;
  p90Minutes: number | null;
}

export interface DeliveryStageTimesResult {
  /** Da entrada na fila ate um motoboy aceitar. */
  aceite: DeliveryStageSummary;
  /** Do aceite ate a coleta na loja. */
  coleta: DeliveryStageSummary;
  /** Da coleta ate a entrega ao cliente. */
  entrega: DeliveryStageSummary;
  /** Da fila ate a entrega — o tempo total sentido por quem pediu. */
  total: DeliveryStageSummary;
}

/**
 * Pedido que ninguém aceitou e ficou sem oferta pendente — a "vitrine".
 *
 * O empurrão sozinho tem um buraco: esgotada a fila de motoboys elegíveis, o
 * pedido para de se mexer, e quem deixou a oferta expirar nunca mais o vê. Aqui
 * ele reaparece para todos.
 */
export interface AvailableDeliveryItem {
  id: string;
  displayNumber: number;
  companyName: string;
  serviceTypeName: string;
  destinationKnownAtCreation: boolean;
  distanceKm: number | null;
  driverValue: number | null;
  requiresReturn: boolean;
  urgent: boolean;
  batchId: string | null;
  addresses: DeliveryAddressItem[];
  createdAt: string;
}

export interface QuoteDeliveryDestinationInput {
  formattedAddress?: string;
  street?: string;
  number?: string;
  complement?: string;
  city?: string;
  state?: string;
  zip?: string;
  lat?: number;
  lng?: number;
}

export interface QuoteDeliveryPayload {
  serviceTypeId: string;
  requiresReturn?: boolean;
  dropoffAddress: QuoteDeliveryDestinationInput;
}

/**
 * Resultado da simulação de preço para a empresa (apenas consulta).
 *
 * Propositalmente omite `driverValue` e `platformValue`: a divisão interna
 * entre entregador e plataforma não é exposta para a conta da empresa.
 */
export interface CompanyDeliveryQuoteResult {
  serviceTypeId: string;
  serviceTypeName: string;
  pickupAddress: string;
  destinationAddress: string;
  distanceKm: number;
  durationMinutes: number;
  chargeableDistanceKm: number;
  distanceFee: number;
  subtotal: number;
  requiresReturn: boolean;
  returnValue: number | null;
  surchargeLabel: string | null;
  surchargeValue: number | null;
  totalValue: number;
  quotedAt: string;
}
