import {
  buildOrderReceiptBuffer,
  buildTestReceiptBuffer,
} from '../escpos/escpos-builder';
import type { AgentLocalConfig, PayloadComandaImpressao } from '../types';
import { buildOrderReceiptHtml, buildTestReceiptHtml } from './html-receipt';
import { sendRawToTcpPrinter } from './tcp-printer';
import { sendRawToWindowsPrinter } from './windows-raw-printer';

export type SilentHtmlPrinterFn = (params: {
  printerName: string;
  html: string;
  copies: number;
}) => Promise<void>;

export interface PrinterDispatcherDeps {
  printHtmlSilently?: SilentHtmlPrinterFn;
  sendWindowsRaw?: typeof sendRawToWindowsPrinter;
  sendNetworkTcp?: typeof sendRawToTcpPrinter;
}

export class PrinterDispatcher {
  private readonly sendWindowsRaw: typeof sendRawToWindowsPrinter;
  private readonly sendNetworkTcp: typeof sendRawToTcpPrinter;
  private readonly printHtmlSilently?: SilentHtmlPrinterFn;

  constructor(deps: PrinterDispatcherDeps = {}) {
    this.sendWindowsRaw = deps.sendWindowsRaw ?? sendRawToWindowsPrinter;
    this.sendNetworkTcp = deps.sendNetworkTcp ?? sendRawToTcpPrinter;
    this.printHtmlSilently = deps.printHtmlSilently;
  }

  describeTarget(config: AgentLocalConfig): string {
    if (config.printerMode === 'NETWORK_TCP') {
      return config.networkHost
        ? `${config.networkHost}:${config.networkPort || 9100}`
        : 'Rede TCP não configurada';
    }
    return config.printerName || 'Impressora não selecionada';
  }

  async printOrder(payload: PayloadComandaImpressao, config: AgentLocalConfig): Promise<void> {
    if (config.printerMode === 'NETWORK_TCP') {
      const buffer = buildOrderReceiptBuffer(payload);
      await this.sendNetworkTcp(config.networkHost, config.networkPort || 9100, buffer);
      return;
    }

    if (config.printerMode === 'WINDOWS_RAW') {
      const buffer = buildOrderReceiptBuffer(payload);
      this.sendWindowsRaw(
        config.printerName,
        buffer,
        `MOTOboyCity Pedido #${payload.order.numero}`,
      );
      return;
    }

    if (!this.printHtmlSilently) {
      throw new Error(
        'Modo Driver Windows só está disponível dentro do aplicativo MOTOboyCity Impressão.',
      );
    }
    const html = buildOrderReceiptHtml(payload);
    const copies = Math.min(3, Math.max(1, Math.round(payload.copies || 1)));
    await this.printHtmlSilently({
      printerName: config.printerName,
      html,
      copies,
    });
  }

  async printTest(storeName: string, config: AgentLocalConfig): Promise<void> {
    if (config.printerMode === 'NETWORK_TCP') {
      const buffer = buildTestReceiptBuffer({
        storeName,
        printerLabel: `${config.networkHost}:${config.networkPort || 9100}`,
        modeLabel: 'Rede TCP/IP (ESC/POS)',
      });
      await this.sendNetworkTcp(config.networkHost, config.networkPort || 9100, buffer);
      return;
    }

    if (config.printerMode === 'WINDOWS_RAW') {
      const buffer = buildTestReceiptBuffer({
        storeName,
        printerLabel: config.printerName,
        modeLabel: 'Windows USB / Spooler RAW (ESC/POS)',
      });
      this.sendWindowsRaw(config.printerName, buffer, 'MOTOboyCity Teste de Impressão');
      return;
    }

    if (!this.printHtmlSilently) {
      throw new Error('Modo Driver Windows indisponível neste ambiente.');
    }
    const html = buildTestReceiptHtml(storeName, config.printerName);
    await this.printHtmlSilently({
      printerName: config.printerName,
      html,
      copies: 1,
    });
  }
}
