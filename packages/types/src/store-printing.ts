import type { FechamentoDeCaixaLoja } from './store-cash-closing.js';
import type { PedidoDaLoja } from './store-order.js';

/**
 * Impressão automática de documentos da loja online em impressoras térmicas
 * 80 mm via programa instalado no computador da loja (`MOTOboyCity Impressão`).
 */

export type GatilhoDeImpressao = 'AO_CHEGAR' | 'AO_ACEITAR';

export type ModoImpressora = 'WINDOWS_RAW' | 'NETWORK_TCP' | 'WINDOWS_DRIVER';

export type StatusAgenteImpressaoValor = 'ACTIVE' | 'REVOKED';

export type StatusJobImpressao = 'PENDING' | 'CLAIMED' | 'PRINTED' | 'FAILED' | 'EXPIRED';

export type OrigemJobImpressao = 'AUTO_ON_ARRIVAL' | 'AUTO_ON_ACCEPT' | 'MANUAL';

export type TipoDocumentoImpressao = 'ORDER' | 'TEST' | 'CASH_CLOSING';

export interface ConfiguracaoImpressaoLoja {
  enabled: boolean;
  trigger: GatilhoDeImpressao;
  /** Quantidade de vias impressas por pedido (1 a 3). */
  copies: number;
  /** Envia comando de guilhotina ESC/POS ao final de cada via. */
  autoCut: boolean;
  /** Envia comando de bip sonoro ESC/POS ao imprimir. */
  beepOnPrint: boolean;
}

export interface StatusAgenteImpressao {
  id: string;
  name: string;
  keyPrefix: string;
  status: StatusAgenteImpressaoValor;
  /** `true` quando o agente enviou sinal recentemente ou mantém socket ativo. */
  online: boolean;
  /** ISO. */
  lastSeenAt: string | null;
  printerName: string | null;
  printerMode: ModoImpressora | null;
  appVersion: string | null;
  /** ISO. */
  createdAt: string;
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
  /** ISO. */
  requestedAt: string;
  requestedBy: string | null;
}

export interface PayloadFechamentoCaixaImpressao {
  documentType: 'CASH_CLOSING';
  storeName: string;
  copies: number;
  autoCut: boolean;
  beepOnPrint: boolean;
  /** ISO. */
  generatedAt: string;
  closing: FechamentoDeCaixaLoja;
}

export type PayloadJobImpressao =
  | PayloadComandaImpressao
  | PayloadTesteImpressao
  | PayloadFechamentoCaixaImpressao;

export interface JobImpressaoLoja {
  id: string;
  documentType: TipoDocumentoImpressao;
  storeOrderId: string | null;
  orderNumber: number | null;
  label: string | null;
  trigger: OrigemJobImpressao;
  status: StatusJobImpressao;
  copies: number;
  attempts: number;
  lastError: string | null;
  /** ISO. */
  claimedAt: string | null;
  /** ISO. */
  printedAt: string | null;
  /** ISO. */
  createdAt: string;
}

export interface JobImpressaoParaAgente extends JobImpressaoLoja {
  payload: PayloadJobImpressao;
}

export interface ResumoImpressaoLoja {
  config: ConfiguracaoImpressaoLoja;
  agent: StatusAgenteImpressao | null;
  recentJobs: JobImpressaoLoja[];
  /** Versão mais recente publicada do programa desktop `MOTOboyCity Impressão`. */
  latestAgentVersion: string;
  /** URL pública para download direto do instalador Windows (`.exe`). */
  installerDownloadUrl: string | null;
}

export interface NovaChaveAgenteImpressao {
  agent: StatusAgenteImpressao;
  /** Chave completa exibida uma única vez na emissão. */
  agentKey: string;
}

export interface IdentidadeAgenteImpressao {
  agentId: string;
  keyPrefix: string;
  companyId: string;
  storeName: string;
  config: ConfiguracaoImpressaoLoja;
}
