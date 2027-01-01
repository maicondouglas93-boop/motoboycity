import type { DriverPunishmentTrigger } from './driver.js';
import type { SeasonalThemeSetting } from './seasonal-theme.js';

export interface ServiceTypeItem {
  id: string;
  code: string;
  name: string;
  active: boolean;
  createdAt: string;
}

export interface PricingTableItem {
  id: string;
  regionId: string;
  serviceTypeId: string;
  serviceTypeName: string;
  /** Null identifica a tabela geral usada como fallback. */
  companyId: string | null;
  companyName: string | null;
  baseFee: number;
  /** Distância coberta pela taxa base; o perKmFee só incide acima dela. */
  includedDistanceKm: number;
  perKmFee: number;
  minimumFee: number | null;
  returnFee: number | null;
  /** Null = usa a divisão global; preenchido = override desta tabela de empresa. */
  driverCommissionPercentage: number | null;
  active: boolean;
  createdAt: string;
}

/**
 * `null` em comissão e timeout significa "ainda não configurado pelo admin".
 * Nos raios de proximidade, `null` desliga somente a respectiva validação.
 */
export interface PlatformSettingsItem {
  driverCommissionPercentage: number | null;
  dispatchOfferTimeoutSeconds: number | null;
  /** Preparo padrao para pedidos aiqfome; a empresa pode sobrescrever. */
  aiqfomeDispatchDelayMinutes: number | null;
  /** Minutos entre aceite e coleta; null desliga a devolucao automatica a fila. */
  pickupAssignmentTimeoutMinutes: number | null;
  /** Raio para marcar coleta no endereco da empresa. `null` desliga a regra. */
  collectionProximityRadiusMeters: number | null;
  returnProximityRadiusMeters: number | null;
  /** Chave geral manual da central: `false` encerra novos lançamentos de pedido. */
  acceptingOrders: boolean;
  /** Liga o bloqueio de pedido fora do horário de funcionamento. */
  businessHoursEnabled: boolean;
  /**
   * Dia do ciclo financeiro (0 = domingo .. 6 = sábado). Às 00:00 desse dia,
   * o repasse sai de bloqueado e a solicitação de saque é aceita. `null` =
   * ciclo diário às 00:00 e saque permitido todos os dias.
   */
  withdrawalWeekday: number | null;
  /**
   * Intervalo mínimo (minutos) que uma MARCAÇÃO RETROATIVA precisa respeitar
   * entre uma etapa e a seguinte. Null = sem restrição.
   *
   * Não vale para a marcação feita na hora: ali o relógio é o do servidor, e
   * uma entrega legitimamente rápida não pode ser recusada.
   */
  minMinutesBeforeCollect: number | null;
  minMinutesBeforeDeliver: number | null;
  /**
   * Minutos sem posição que disparam o aviso de motoboy com pedido em
   * andamento e rastreamento parado. Null = detector desligado.
   */
  locationSilenceAlertMinutes: number | null;
  /**
   * Limites que acendem o alerta na fila ao vivo, por etapa em que o pedido
   * está parado. Null = sem sinalização para aquela etapa.
   */
  slaAlertMinutesToAccept: number | null;
  slaAlertMinutesToCollect: number | null;
  slaAlertMinutesToDeliver: number | null;
  /** Teto de entregas simultaneas por motoboy. `null` = sem limite. */
  maxConcurrentDeliveriesPerDriver: number | null;
  /** Tamanho maximo do lote. 1 desliga o lote. `null` = teto do formato. */
  maxDeliveriesPerBatch: number | null;
  /** Raio para marcar entrega com destino informado. `null` desliga a regra. */
  deliveryProximityRadiusMeters: number | null;
  /**
   * Precisão mínima do GPS quando a posição do motoboy define o destino.
   * `null` = o padrão de 100 m — nunca "sem limite".
   */
  deferredDestinationMaxAccuracyMeters: number | null;
  /**
   * Punição automática por recusa/expiração de oferta. Desligada por padrão;
   * com a chave ligada e `offerCount`/`minutes` nulos, nada é aplicado.
   */
  driverPunishmentEnabled: boolean;
  driverPunishmentTrigger: DriverPunishmentTrigger;
  driverPunishmentOfferCount: number | null;
  driverPunishmentMinutes: number | null;
  driverPunishmentIgnoreWithActiveDelivery: boolean;
  driverPunishmentOncePerDelivery: boolean;
  companyHomeTheme: SeasonalThemeSetting;
  companyHomeThemeAnimations: boolean;
  companyHomeThemeMessage: string | null;
  updatedBy: { id: string; name: string } | null;
  updatedAt: string | null;
}

/**
 * Espelha `updatePlatformSettingsSchema`: atualização parcial, ao menos um
 * campo. Campo ausente mantém o valor atual.
 *
 * `null` DESLIGA a regra, e só é aceito onde o nulo já é um estado válido do
 * domínio: os três raios, o prazo de coleta e o teto de entregas simultâneas.
 * O tempo de resposta da oferta e a comissão continuam sem essa opção — ali o
 * nulo congelaria o despacho e impediria precificar, que era a razão original
 * de nenhum campo aceitar null. A razão valia para esses dois, não para todos.
 */
export interface UpdatePlatformSettingsInput {
  driverCommissionPercentage?: number;
  acceptingOrders?: boolean;
  businessHoursEnabled?: boolean;
  /**
   * Dia da liberação e do saque (0 = domingo .. 6 = sábado). `null` é o ciclo
   * diário às 00:00; omitir o campo significa "não mexer".
   */
  withdrawalWeekday?: number | null;
  dispatchOfferTimeoutSeconds?: number;
  aiqfomeDispatchDelayMinutes?: number;
  pickupAssignmentTimeoutMinutes?: number | null;
  collectionProximityRadiusMeters?: number | null;
  returnProximityRadiusMeters?: number | null;
  minMinutesBeforeCollect?: number;
  minMinutesBeforeDeliver?: number;
  locationSilenceAlertMinutes?: number;
  slaAlertMinutesToAccept?: number;
  slaAlertMinutesToCollect?: number;
  slaAlertMinutesToDeliver?: number;
  maxConcurrentDeliveriesPerDriver?: number | null;
  maxDeliveriesPerBatch?: number;
  deliveryProximityRadiusMeters?: number | null;
  /** Não aceita `null`: zerar a exigência deixaria o preço sair de um fix ruim. */
  deferredDestinationMaxAccuracyMeters?: number;
  driverPunishmentEnabled?: boolean;
  driverPunishmentTrigger?: DriverPunishmentTrigger;
  driverPunishmentOfferCount?: number;
  driverPunishmentMinutes?: number;
  driverPunishmentIgnoreWithActiveDelivery?: boolean;
  driverPunishmentOncePerDelivery?: boolean;
  companyHomeTheme?: SeasonalThemeSetting;
  companyHomeThemeAnimations?: boolean;
  companyHomeThemeMessage?: string | null;
}

export type SurchargeType = 'PERCENTAGE' | 'FIXED';

export interface SurchargeScheduleItem {
  id: string;
  /** 0 = domingo .. 6 = sábado. `null` vale para qualquer dia. */
  weekday: number | null;
  /** Datas civis "AAAA-MM-DD". `null` significa sem limite daquele lado. */
  startDate: string | null;
  endDate: string | null;
  /** Minutos desde a meia-noite no fuso da operação. */
  startMinute: number;
  endMinute: number;
}

export interface SurchargeItem {
  id: string;
  name: string;
  type: SurchargeType;
  value: number;
  driverSharePercentage: number;
  active: boolean;
  /** O interruptor manual — o que o admin liga quando começa a chover. */
  manuallyActive: boolean;
  automaticRainEnabled: boolean;
  /**
   * Se esta taxa está valendo AGORA, resolvido no servidor. Vem pronto porque
   * o painel não tem como avaliar janela no fuso da operação sem duplicar a
   * regra — e duas cópias de uma regra de dinheiro divergem.
   */
  activeNow: boolean;
  /** Só a taxa explicitamente vinculada no servidor recebe o estado do clima. */
  rainAutomation: SurchargeRainAutomation | null;
  schedules: SurchargeScheduleItem[];
  createdAt: string;
}

export interface SurchargeRainAutomation {
  reference: 'Lajinha–MG';
  accessMode: 'PUBLIC' | 'COMMERCIAL';
  status: 'DISABLED' | 'NOT_CONFIGURED' | 'UNAVAILABLE' | 'RAINING' | 'DRYING' | 'DRY';
  /** Contribuição automática; o interruptor geral da taxa sempre prevalece. */
  activeNow: boolean;
  observedAt: string | null;
  checkedAt: string | null;
  drySince: string | null;
  /** Chuva + pancadas, em mm, no intervalo atual informado pelo modelo. */
  rainMm: number | null;
}

export interface BusinessHourItem {
  id: string;
  /** 0 = domingo .. 6 = sábado. */
  weekday: number;
  /** Minutos desde a meia-noite no fuso da operação. */
  startMinute: number;
  endMinute: number;
}

export interface BusinessHoursResult {
  /** O interruptor geral: sem ele ligado, as faixas não bloqueiam nada. */
  enabled: boolean;
  hours: BusinessHourItem[];
  /** Resolvido no servidor, pelo mesmo motivo de `activeNow` nas taxas. */
  openNow: boolean;
  nextOpeningLabel: string | null;
}

/**
 * Posição de caixa do INSTANTE — quanto há a receber e quanto se deve, agora.
 *
 * Nenhum número aqui é filtrado por período, e é essa a razão de existir
 * separado do relatório: trabalho concluído em junho e nunca faturado continua
 * sendo dinheiro a receber em agosto, e sumiria de qualquer recorte de datas.
 */
export interface CashPositionItem {
  /** Entregas concluídas, faturadas, que ainda não entraram em nenhuma fatura. */
  unbilledValue: number;
  unbilledCount: number;
  /** Faturas emitidas com vencimento ainda no futuro. */
  invoicesDueValue: number;
  invoicesDueCount: number;
  invoicesOverdueValue: number;
  invoicesOverdueCount: number;
  /** Soma dos três acima: tudo que a operação tem a receber hoje. */
  totalReceivable: number;
  /** Saldo dos motoboys já liberado para saque — dívida exigível a qualquer hora. */
  driverAvailableBalance: number;
  /** Saldo ainda no prazo de liberação. */
  driverBlockedBalance: number;
  /** Saques pedidos e ainda não pagos. */
  pendingWithdrawalValue: number;
}

/**
 * O horário como a LOJA precisa ver: uma pergunta só — dá para pedir agora?
 *
 * `accepting` já combina o interruptor geral, a existência de faixas e o
 * relógio. O painel não recombina nada: se ele repetisse a regra do lado do
 * navegador, o dia em que ela mudasse na API a tela passaria a discordar do
 * bloqueio real — e discordar aqui significa dizer "aberto" para quem vai
 * tomar um erro ao enviar o pedido.
 */
export interface CompanyBusinessHoursStatus {
  /** `false` quando o atendimento está fechado (manualmente ou fora do expediente) e a API vai recusar. */
  accepting: boolean;
  /** `true` quando a central encerrou os atendimentos manualmente. */
  manuallyClosed?: boolean;
  /** Ex.: "amanhã às 08:00". `null` quando não há abertura configurada à frente. */
  nextOpeningLabel: string | null;
  /** As faixas de hoje, para a loja conferir sem abrir outra tela. */
  todayWindows: { startMinute: number; endMinute: number }[];
  /** Grade da região da empresa. Pode faltar em versões anteriores da API. */
  schedule?: {
    enabled: boolean;
    windows: Omit<BusinessHourItem, 'id'>[];
    todayClosingLabel: string;
  };
}
