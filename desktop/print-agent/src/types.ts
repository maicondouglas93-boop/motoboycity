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

export interface PayloadComandaImpressao {
  storeName: string;
  copies: number;
  autoCut: boolean;
  beepOnPrint: boolean;
  order: PedidoDaLoja;
}

export interface JobImpressaoParaAgente {
  id: string;
  storeOrderId: string;
  orderNumber: number;
  trigger: 'AUTO_ON_ARRIVAL' | 'AUTO_ON_ACCEPT' | 'MANUAL';
  status: 'PENDING' | 'CLAIMED' | 'PRINTED' | 'FAILED' | 'EXPIRED';
  copies: number;
  attempts: number;
  lastError: string | null;
  claimedAt: string | null;
  printedAt: string | null;
  createdAt: string;
  payload: PayloadComandaImpressao;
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
