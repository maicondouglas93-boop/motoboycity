import { randomUUID } from 'node:crypto';
import { io, type Socket } from 'socket.io-client';
import type { PrinterDispatcher } from '../printers/printer-dispatcher';
import type {
  AgentLocalConfig,
  AgentStatusSnapshot,
  IdentidadeAgenteImpressao,
  JobImpressaoParaAgente,
  PrintLogEntry,
} from '../types';

export interface PrintAgentClientOptions {
  appVersion: string;
  dispatcher: PrinterDispatcher;
  pollIntervalMs?: number;
  heartbeatIntervalMs?: number;
  onStatus?: (snapshot: AgentStatusSnapshot) => void;
  onLog?: (entry: PrintLogEntry) => void;
  onOrderPrinted?: (orderNumber: number) => void;
  playOrderSound?: () => Promise<void>;
}

const MAX_RECENT_ORDER_ARRIVALS = 1_000;

class HttpStatusError extends Error {
  constructor(
    public readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

function normalizeBaseUrl(url: string): string {
  return url.trim().replace(/\/+$/, '');
}

function describeJob(job: JobImpressaoParaAgente): string {
  const docType = job.documentType ?? job.payload?.documentType ?? 'ORDER';
  if (docType === 'TEST') return job.label || 'Teste de impressão';
  if (docType === 'CASH_CLOSING') return job.label || 'Fechamento de caixa';
  return job.orderNumber !== null ? `Pedido #${job.orderNumber}` : job.label || `Job ${job.id}`;
}

export class PrintAgentClient {
  private config: AgentLocalConfig | null = null;
  private socket: Socket | null = null;
  private pollTimer: ReturnType<typeof setInterval> | null = null;
  private heartbeatTimer: ReturnType<typeof setInterval> | null = null;
  private readonly queue: JobImpressaoParaAgente[] = [];
  private readonly knownJobIds = new Set<string>();
  private readonly recentOrderArrivals = new Set<string>();
  private processing = false;
  private stopped = true;

  private status: AgentStatusSnapshot;
  private readonly logs: PrintLogEntry[] = [];

  constructor(private readonly options: PrintAgentClientOptions) {
    this.status = {
      state: 'UNCONFIGURED',
      socketConnected: false,
      storeName: null,
      keyPrefix: null,
      lastSyncAt: null,
      lastError: null,
      printedCount: 0,
      failedCount: 0,
      queueSize: 0,
      appVersion: options.appVersion,
    };
  }

  getStatus(): AgentStatusSnapshot {
    return { ...this.status, queueSize: this.queue.length };
  }

  getLogs(): PrintLogEntry[] {
    return [...this.logs];
  }

  async testConnection(apiUrl: string, agentKey: string): Promise<IdentidadeAgenteImpressao> {
    const base = normalizeBaseUrl(apiUrl);
    const key = agentKey.trim();
    if (!base) throw new Error('Informe o endereço da API.');
    if (!key) throw new Error('Informe a chave do programa de impressão.');
    return this.requestJson<IdentidadeAgenteImpressao>(base, key, 'GET', '/print-agent/v1/me');
  }

  async start(config: AgentLocalConfig): Promise<void> {
    await this.stop();
    if (this.config?.apiUrl !== config.apiUrl || this.config.agentKey !== config.agentKey) {
      this.recentOrderArrivals.clear();
    }
    this.config = { ...config };
    this.stopped = false;

    const apiUrl = normalizeBaseUrl(config.apiUrl);
    const agentKey = config.agentKey.trim();

    if (!apiUrl || !agentKey) {
      this.updateStatus({
        state: 'UNCONFIGURED',
        socketConnected: false,
        storeName: null,
        keyPrefix: null,
        lastError: null,
      });
      this.log('info', 'Aguardando configuração do servidor e da chave da loja.');
      return;
    }

    if (config.paused) {
      this.updateStatus({
        state: 'PAUSED',
        socketConnected: false,
        lastError: null,
      });
      this.log('warn', 'Impressão automática pausada pelo operador.');
      if (config.orderSoundEnabled) this.connectSocket(apiUrl, agentKey);
      return;
    }

    this.updateStatus({ state: 'CONNECTING', lastError: null });
    this.log('info', `Conectando à API ${apiUrl}...`);

    try {
      const me = await this.requestJson<IdentidadeAgenteImpressao>(
        apiUrl,
        agentKey,
        'GET',
        '/print-agent/v1/me',
      );
      if (this.stopped) return;
      this.updateStatus({
        state: 'CONNECTED',
        storeName: me.storeName,
        keyPrefix: me.keyPrefix,
        lastSyncAt: new Date().toISOString(),
        lastError: null,
      });
      this.log('success', `Autenticado na loja "${me.storeName}" (prefixo ${me.keyPrefix}).`);
    } catch (error) {
      if (this.stopped) return;
      const message = error instanceof Error ? error.message : String(error);
      this.updateStatus({
        state: 'ERROR',
        socketConnected: false,
        lastError: message,
      });
      this.log('error', `Falha na autenticação: ${message}`);
      // Mesmo se o primeiro /me falhar por oscilação de internet, mantém polling/socket para recuperar.
    }

    this.connectSocket(apiUrl, agentKey);
    await this.sendHeartbeat().catch(() => undefined);
    await this.pollPendingJobs().catch(() => undefined);

    const pollMs = this.options.pollIntervalMs ?? 15_000;
    const heartbeatMs = this.options.heartbeatIntervalMs ?? 30_000;

    this.pollTimer = setInterval(() => {
      void this.pollPendingJobs();
    }, pollMs);

    this.heartbeatTimer = setInterval(() => {
      void this.sendHeartbeat();
    }, heartbeatMs);
  }

  async stop(): Promise<void> {
    this.stopped = true;
    if (this.pollTimer) {
      clearInterval(this.pollTimer);
      this.pollTimer = null;
    }
    if (this.heartbeatTimer) {
      clearInterval(this.heartbeatTimer);
      this.heartbeatTimer = null;
    }
    if (this.socket) {
      this.socket.removeAllListeners();
      this.socket.disconnect();
      this.socket = null;
    }
    this.queue.length = 0;
    this.knownJobIds.clear();
    this.updateStatus({ socketConnected: false, queueSize: 0 });
  }

  async sendHeartbeat(): Promise<void> {
    if (this.stopped || !this.config || this.config.paused) return;
    const base = normalizeBaseUrl(this.config.apiUrl);
    const key = this.config.agentKey.trim();
    if (!base || !key) return;

    try {
      await this.requestJson(base, key, 'POST', '/print-agent/v1/heartbeat', {
        printerName: this.options.dispatcher.describeTarget(this.config),
        printerMode: this.config.printerMode,
        appVersion: this.options.appVersion,
      });
      this.updateStatus({
        state: 'CONNECTED',
        lastSyncAt: new Date().toISOString(),
        lastError: null,
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      if (error instanceof HttpStatusError && error.status === 401) {
        this.updateStatus({
          state: 'ERROR',
          socketConnected: false,
          lastError: 'Chave revogada ou inválida. Gere uma nova chave no painel da loja.',
        });
        this.log('error', 'Chave rejeitada pelo servidor (401).');
        return;
      }
      this.updateStatus({ lastError: message });
    }
  }

  async pollPendingJobs(): Promise<void> {
    if (this.stopped || !this.config || this.config.paused) return;
    const base = normalizeBaseUrl(this.config.apiUrl);
    const key = this.config.agentKey.trim();
    if (!base || !key) return;

    try {
      const jobs = await this.requestJson<JobImpressaoParaAgente[]>(
        base,
        key,
        'GET',
        '/print-agent/v1/jobs/pending',
      );
      if (this.stopped) return;
      this.updateStatus({
        state: 'CONNECTED',
        lastSyncAt: new Date().toISOString(),
        lastError: null,
      });
      for (const job of jobs) {
        this.enqueueJob(job);
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      this.updateStatus({
        state: this.status.socketConnected ? 'CONNECTED' : 'ERROR',
        lastError: message,
      });
    }
  }

  private connectSocket(apiUrl: string, agentKey: string): void {
    const socket = io(apiUrl, {
      auth: { printAgentKey: agentKey },
      transports: ['websocket', 'polling'],
      reconnection: true,
      reconnectionDelay: 2_000,
      reconnectionDelayMax: 15_000,
    });

    socket.on('connect', () => {
      if (this.stopped) return;
      this.updateStatus({
        state: this.config?.paused ? 'PAUSED' : 'CONNECTED',
        socketConnected: true,
        lastError: null,
      });
      this.log('success', 'Conexão em tempo real (Socket.IO) estabelecida.');
      void this.pollPendingJobs();
    });

    socket.on('disconnect', (reason) => {
      if (this.stopped) return;
      this.updateStatus({ socketConnected: false });
      this.log('warn', `Tempo real desconectado (${reason}). Mantendo busca periódica...`);
    });

    socket.on('connect_error', (err) => {
      if (this.stopped) return;
      this.updateStatus({ socketConnected: false, lastError: err.message });
    });

    socket.on('store-print:job', (job: JobImpressaoParaAgente) => {
      if (this.stopped || !this.config || this.config.paused) return;
      this.log('info', `Documento recebido em tempo real: ${describeJob(job)}.`);
      this.enqueueJob(job);
    });

    socket.on('store-print:order-arrived', (orderId: string) => {
      if (this.stopped || this.socket !== socket || typeof orderId !== 'string' || !orderId) return;
      this.notifyOrderArrival(orderId);
    });

    this.socket = socket;
  }

  private notifyOrderArrival(orderId: string): void {
    if (this.recentOrderArrivals.has(orderId)) return;
    this.recentOrderArrivals.add(orderId);
    if (this.recentOrderArrivals.size > MAX_RECENT_ORDER_ARRIVALS) {
      const oldest = this.recentOrderArrivals.values().next();
      if (!oldest.done) this.recentOrderArrivals.delete(oldest.value);
    }

    if (!this.config?.orderSoundEnabled) return;
    void this.options.playOrderSound?.().catch(() => {
      this.log('warn', 'Não foi possível tocar o aviso de novo pedido.');
    });
  }

  private enqueueJob(job: JobImpressaoParaAgente): void {
    if (this.knownJobIds.has(job.id)) return;
    this.knownJobIds.add(job.id);
    this.queue.push(job);
    this.updateStatus({ queueSize: this.queue.length });
    void this.drainQueue();
  }

  private async drainQueue(): Promise<void> {
    if (this.processing) return;
    this.processing = true;
    try {
      while (!this.stopped && this.config && !this.config.paused && this.queue.length > 0) {
        const job = this.queue.shift()!;
        this.updateStatus({ queueSize: this.queue.length });
        await this.processJob(job);
      }
    } finally {
      this.processing = false;
      this.updateStatus({ queueSize: this.queue.length });
    }
  }

  private async processJob(job: JobImpressaoParaAgente): Promise<void> {
    if (!this.config) return;
    const base = normalizeBaseUrl(this.config.apiUrl);
    const key = this.config.agentKey.trim();

    let claimed: JobImpressaoParaAgente;
    try {
      claimed = await this.requestJson<JobImpressaoParaAgente>(
        base,
        key,
        'POST',
        `/print-agent/v1/jobs/${encodeURIComponent(job.id)}/claim`,
      );
    } catch (error) {
      if (error instanceof HttpStatusError && (error.status === 409 || error.status === 404)) {
        // Já foi reivindicado/impresso por outra tentativa ou expirou.
        return;
      }
      this.knownJobIds.delete(job.id);
      const message = error instanceof Error ? error.message : String(error);
      this.log('warn', `Não foi possível reivindicar ${describeJob(job)}: ${message}`);
      return;
    }

    try {
      await this.options.dispatcher.printJob(claimed, this.config);
      await this.requestJson(
        base,
        key,
        'POST',
        `/print-agent/v1/jobs/${encodeURIComponent(claimed.id)}/ack`,
      );
      this.updateStatus({
        printedCount: this.status.printedCount + 1,
        lastSyncAt: new Date().toISOString(),
        lastError: null,
      });
      this.log(
        'success',
        `${describeJob(claimed)} impresso (${claimed.copies} ${claimed.copies === 1 ? 'via' : 'vias'}).`,
      );
      if (claimed.orderNumber !== null) {
        this.options.onOrderPrinted?.(claimed.orderNumber);
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      this.updateStatus({
        failedCount: this.status.failedCount + 1,
        lastError: message,
      });
      this.log('error', `Erro ao imprimir ${describeJob(claimed)}: ${message}`);
      await this.requestJson(
        base,
        key,
        'POST',
        `/print-agent/v1/jobs/${encodeURIComponent(claimed.id)}/fail`,
        { error: message.slice(0, 480) },
      ).catch(() => undefined);
    }
  }

  private async requestJson<T>(
    baseUrl: string,
    agentKey: string,
    method: 'GET' | 'POST',
    routePath: string,
    body?: unknown,
  ): Promise<T> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 12_000);
    try {
      const response = await fetch(`${baseUrl}${routePath}`, {
        method,
        headers: {
          'X-Print-Agent-Key': agentKey,
          ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
        },
        body: body !== undefined ? JSON.stringify(body) : undefined,
        signal: controller.signal,
      });

      const text = await response.text();
      if (!response.ok) {
        let detail = `Erro HTTP ${response.status}`;
        try {
          const parsed = JSON.parse(text) as { message?: string | string[] };
          if (typeof parsed.message === 'string') detail = parsed.message;
          else if (Array.isArray(parsed.message) && parsed.message[0]) detail = parsed.message[0];
        } catch {
          if (text.trim()) detail = text.trim().slice(0, 200);
        }
        throw new HttpStatusError(response.status, detail);
      }

      return text ? (JSON.parse(text) as T) : (undefined as T);
    } finally {
      clearTimeout(timer);
    }
  }

  private updateStatus(patch: Partial<AgentStatusSnapshot>): void {
    this.status = {
      ...this.status,
      ...patch,
      queueSize: this.queue.length,
    };
    this.options.onStatus?.(this.getStatus());
  }

  private log(level: PrintLogEntry['level'], message: string): void {
    const entry: PrintLogEntry = {
      id: randomUUID(),
      at: new Date().toISOString(),
      level,
      message,
    };
    this.logs.unshift(entry);
    if (this.logs.length > 60) this.logs.length = 60;
    this.options.onLog?.(entry);
  }
}
