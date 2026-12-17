export type ModoImpressora = 'WINDOWS_RAW' | 'NETWORK_TCP' | 'WINDOWS_DRIVER';

export type GatilhoImpressaoLoja = 'AO_CHEGAR' | 'AO_ACEITAR';

export interface ConfiguracaoImpressaoLoja {
  enabled: boolean;
  trigger: GatilhoImpressaoLoja;
  copies: number;
  autoCut: boolean;
  beepOnPrint: boolean;
}

export interface EscolhasDoGrupo {
  grupo: string;
  opcoes: string[];
}

export interface ItemDeComboDoPedido {
  produtoId: string;
  nome: string;
  tamanho: string | null;
  quantidade: number;
}

export interface ItemDoPedido {
  produtoId: string;
  nome: string;
  tamanho: string | null;
  escolhas: string[];
  combo?: ItemDeComboDoPedido[];
  grupos?: EscolhasDoGrupo[];
  quantidade: number;
  unitario: number;
  total: number;
  totalOriginal?: number;
  promocao?: { id: string; nome: string; desconto: number; rotulo: string };
}

export interface EnderecoDaEntrega {
  rua: string;
  numero: string;
  complemento: string | null;
  bairro: string;
  cidade: string;
  estado: string;
  cep: string;
  referencia: string | null;
}

export interface PedidoDaLoja {
  id: string;
  numero: number;
  criadoEm: string;
  modalidade: 'ENTREGA' | 'RETIRADA';
  etapa: string;
  historico: Array<{ etapa: string; em: string }>;
  janela: { inicio: string; fim: string } | null;
  minutosDePreparo: number;
  minutosDeEntrega: number;
  entregaPor: 'MOTOBOYCITY' | 'LOJA' | null;
  cliente: { nome: string; telefone: string };
  itens: ItemDoPedido[];
  subtotal: number;
  taxaDeEntrega: number;
  cupom?: { codigo: string; desconto: number } | null;
  total: number;
  pagamento:
    | 'PIX_ONLINE'
    | 'CREDITO_ONLINE'
    | 'DEBITO_ONLINE'
    | 'PIX_DIRETO'
    | 'DINHEIRO'
    | 'PIX_MAQUININHA'
    | 'CREDITO_MAQUININHA'
    | 'DEBITO_MAQUININHA';
  trocoPara: number | null;
  entrega: EnderecoDaEntrega | null;
  observacao: string | null;
  pixDireto?: { situacao: 'AGUARDANDO' | 'CONFIRMADO' } | null;
}

export type TipoDocumentoImpressao = 'ORDER' | 'TEST' | 'CASH_CLOSING';

export interface FechamentoDeCaixaLoja {
  storeName: string;
  generatedAt: string;
  period: {
    preset: string;
    label: string;
    fromIso: string;
    toIso: string;
    fromLocal: string;
    toLocal: string;
    onlyDelivered: boolean;
  };
  summary: {
    validOrdersCount: number;
    deliveredCount: number;
    inProgressCount: number;
    inProgressTotal: number;
    cancelledCount: number;
    cancelledTotal: number;
    grossItemsSubtotal: number;
    promotionsDiscount: number;
    couponDiscount: number;
    totalDiscounts: number;
    deliveryFeesTotal: number;
    netSalesTotal: number;
    averageTicket: number;
  };
  cash: {
    ordersCount: number;
    expectedInDrawer: number;
    ordersWithChangeCount: number;
    totalChangeNeeded: number;
    totalTendered: number;
  };
  pixDireto: {
    confirmedCount: number;
    confirmedTotal: number;
    pendingCount: number;
    pendingTotal: number;
  };
  byPaymentGroup: Array<{
    group: string;
    label: string;
    ordersCount: number;
    total: number;
    sharePercent: number;
  }>;
  byPaymentMethod: Array<{
    method: string;
    label: string;
    group: string;
    ordersCount: number;
    total: number;
    sharePercent: number;
  }>;
  deliveries: {
    storeCourierCount: number;
    storeCourierFees: number;
    storeCourierOrdersTotal: number;
    storeCourierCashToCollect: number;
    motoboyCityCount: number;
    motoboyCityFeesCharged: number;
    motoboyCityRideCost: number;
    motoboyCityNetBalance: number;
    pickupCount: number;
    pickupTotal: number;
  };
  byChannel: {
    onlineCount: number;
    onlineTotal: number;
    manualCount: number;
    manualTotal: number;
  };
  inProgressOrders: Array<{
    id: string;
    number: number;
    stage: string;
    customerName: string;
    total: number;
    paymentLabel: string;
    createdAt: string;
  }>;
  cancelledOrders: Array<{
    id: string;
    number: number;
    createdAt: string;
    customerName: string;
    total: number;
    paymentMethod: string;
    paymentLabel: string;
    cancelledBy: string | null;
    reason: string | null;
  }>;
}

export interface PayloadComandaImpressao {
  documentType?: 'ORDER';
  storeName: string;
  copies: number;
  autoCut: boolean;
  beepOnPrint: boolean;
  order: PedidoDaLoja;
}

export interface PayloadTesteImpressao {
  documentType: 'TEST';
  storeName: string;
  copies: number;
  autoCut: boolean;
  beepOnPrint: boolean;
  requestedAt: string;
  requestedBy: string | null;
}

export interface PayloadFechamentoCaixaImpressao {
  documentType: 'CASH_CLOSING';
  storeName: string;
  copies: number;
  autoCut: boolean;
  beepOnPrint: boolean;
  generatedAt: string;
  closing: FechamentoDeCaixaLoja;
}

export type PayloadJobImpressao =
  | PayloadComandaImpressao
  | PayloadTesteImpressao
  | PayloadFechamentoCaixaImpressao;

export interface JobImpressaoParaAgente {
  id: string;
  documentType?: TipoDocumentoImpressao;
  storeOrderId: string | null;
  orderNumber: number | null;
  label?: string | null;
  trigger: 'AUTO_ON_ARRIVAL' | 'AUTO_ON_ACCEPT' | 'MANUAL';
  status: 'PENDING' | 'CLAIMED' | 'PRINTED' | 'FAILED' | 'EXPIRED';
  copies: number;
  attempts: number;
  lastError: string | null;
  claimedAt: string | null;
  printedAt: string | null;
  createdAt: string;
  payload: PayloadJobImpressao;
}

export interface IdentidadeAgenteImpressao {
  agentId: string;
  keyPrefix: string;
  companyId: string;
  storeName: string;
  config: ConfiguracaoImpressaoLoja;
}

export interface AgentLocalConfig {
  apiUrl: string;
  agentKey: string;
  printerMode: ModoImpressora;
  printerName: string;
  networkHost: string;
  networkPort: number;
  autoStart: boolean;
  paused: boolean;
  orderSoundEnabled: boolean;
}

export interface PrintLogEntry {
  id: string;
  at: string;
  level: 'info' | 'success' | 'warn' | 'error';
  message: string;
}

export type AgentConnectionState =
  | 'UNCONFIGURED'
  | 'CONNECTING'
  | 'CONNECTED'
  | 'PAUSED'
  | 'ERROR';

export interface AgentStatusSnapshot {
  state: AgentConnectionState;
  socketConnected: boolean;
  storeName: string | null;
  keyPrefix: string | null;
  lastSyncAt: string | null;
  lastError: string | null;
  printedCount: number;
  failedCount: number;
  queueSize: number;
  appVersion: string;
}
