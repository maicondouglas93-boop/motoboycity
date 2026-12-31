import {
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import type {
  ConfiguracaoImpressaoLoja,
  FechamentoDeCaixaLoja,
  IdentidadeAgenteImpressao,
  JobImpressaoLoja,
  JobImpressaoParaAgente,
  ModoImpressora,
  NovaChaveAgenteImpressao,
  PayloadComandaImpressao,
  PayloadFechamentoCaixaImpressao,
  PayloadJobImpressao,
  PayloadTesteImpressao,
  PedidoDaLoja,
  ResumoImpressaoLoja,
  StatusAgenteImpressao,
} from '@motoboycity/types';
import type {
  CreateStorePrintAgentPayload,
  PrintAgentFailJobPayload,
  PrintAgentHeartbeatPayload,
  StorePrintConfigPayload,
} from '@motoboycity/validation';
import {
  Prisma,
  type StorePrintAgent,
  type StorePrintJob,
  type StorePrintSettings,
  type User,
} from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { RealtimeGateway } from '../../realtime/realtime.gateway';
import { StoreCatalogService } from '../store-catalog/store-catalog.service';
import type { AuthenticatedPrintAgent } from './store-print-agent.guard';
import { generateStorePrintAgentKey } from './store-print-key.util';

/** Versão mais recente publicada do programa Windows `MOTOboyCity Impressão`. */
export const LATEST_PRINT_AGENT_VERSION = '1.2.0';
/** Versão mínima do agente capaz de imprimir documentos de teste e fechamento de caixa. */
export const MIN_DOCUMENT_PRINT_AGENT_VERSION = '1.1.0';
/** Versão mínima do agente que lê `item.observacao` diretamente; versões anteriores recebem como grupo "Observação". */
export const MIN_ITEM_NOTE_PRINT_AGENT_VERSION = '1.2.0';
export const DEFAULT_PRINT_AGENT_DOWNLOAD_URL =
  'https://github.com/maicondouglas93-boop/motoboycity/releases/latest/download/MOTOboyCity-Impressao-Setup.exe';

export const CONFIGURACAO_IMPRESSAO_INICIAL: ConfiguracaoImpressaoLoja = {
  enabled: false,
  trigger: 'AO_CHEGAR',
  copies: 1,
  autoCut: true,
  beepOnPrint: true,
};

/** Janela para considerar o programa da loja online (heartbeat a cada 30 s). */
const AGENT_ONLINE_WINDOW_MS = 90_000;
/** Lease para recuperar job reclamado se o programa fechar no meio da impressão. */
const JOB_CLAIM_LEASE_MS = 90_000;
/** Não imprime automaticamente pedidos antigos de mais de 2 horas após reconexão. */
const PENDING_JOB_MAX_AGE_MS = 2 * 60 * 60 * 1000;
const KEY_GENERATION_MAX_ATTEMPTS = 3;

export function parseSemver(version: string | null | undefined): [number, number, number] | null {
  if (!version) return null;
  const match = version.trim().match(/^v?(\d+)\.(\d+)\.(\d+)/);
  if (!match) return null;
  return [Number(match[1]), Number(match[2]), Number(match[3])];
}

export function isSemverAtLeast(
  version: string | null | undefined,
  minVersion: string,
): boolean {
  const current = parseSemver(version);
  const minimum = parseSemver(minVersion);
  if (!current || !minimum) return false;
  if (current[0] !== minimum[0]) return current[0] > minimum[0];
  if (current[1] !== minimum[1]) return current[1] > minimum[1];
  return current[2] >= minimum[2];
}

function resolveInstallerDownloadUrl(): string | null {
  const configured = process.env['STORE_PRINT_AGENT_DOWNLOAD_URL']?.trim();
  if (configured === '') return null;
  return configured || DEFAULT_PRINT_AGENT_DOWNLOAD_URL;
}

function isUniqueConstraintError(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    'code' in error &&
    (error as { code?: unknown }).code === 'P2002'
  );
}

function toConfig(row: StorePrintSettings | null): ConfiguracaoImpressaoLoja {
  if (!row) return { ...CONFIGURACAO_IMPRESSAO_INICIAL };
  return {
    enabled: row.enabled,
    trigger: row.trigger,
    copies: row.copies,
    autoCut: row.autoCut,
    beepOnPrint: row.beepOnPrint,
  };
}

function toPrinterMode(value: string | null): ModoImpressora | null {
  if (value === 'WINDOWS_RAW' || value === 'NETWORK_TCP' || value === 'WINDOWS_DRIVER') {
    return value;
  }
  return null;
}

function toAgentStatus(
  row: StorePrintAgent,
  socketConnected: boolean,
  nowMs = Date.now(),
): StatusAgenteImpressao {
  const recentHeartbeat =
    row.lastSeenAt !== null && nowMs - row.lastSeenAt.getTime() <= AGENT_ONLINE_WINDOW_MS;
  return {
    id: row.id,
    name: row.name,
    keyPrefix: row.keyPrefix,
    status: row.status,
    online: row.status === 'ACTIVE' && (socketConnected || recentHeartbeat),
    lastSeenAt: row.lastSeenAt ? row.lastSeenAt.toISOString() : null,
    printerName: row.printerName,
    printerMode: toPrinterMode(row.printerMode),
    appVersion: row.appVersion,
    createdAt: row.createdAt.toISOString(),
  };
}

function toJobItem(row: StorePrintJob): JobImpressaoLoja {
  return {
    id: row.id,
    documentType: row.documentType ?? 'ORDER',
    storeOrderId: row.storeOrderId ?? null,
    orderNumber: row.orderNumber ?? null,
    label: row.label ?? null,
    trigger: row.trigger,
    status: row.status,
    copies: row.copies,
    attempts: row.attempts,
    lastError: row.lastError,
    claimedAt: row.claimedAt ? row.claimedAt.toISOString() : null,
    printedAt: row.printedAt ? row.printedAt.toISOString() : null,
    createdAt: row.createdAt.toISOString(),
  };
}

function toAgentJob(row: StorePrintJob): JobImpressaoParaAgente {
  return {
    ...toJobItem(row),
    payload: row.payload as unknown as PayloadJobImpressao,
  };
}

function hasItemNotes(order: PedidoDaLoja): boolean {
  return order.itens.some((item) => Boolean(item.observacao?.trim()));
}

/**
 * Garante que versões `< 1.2.0` do programa `MOTOboyCity Impressão` (como a
 * `1.1.0` já instalada nas lojas) imprimam observações por item sem exigir
 * reinstalação imediata do `.exe` e sem poluir o JSON salvo no banco.
 */
export function adaptAgentJobForVersion(
  job: JobImpressaoParaAgente,
  appVersion: string | null | undefined,
): JobImpressaoParaAgente {
  if (isSemverAtLeast(appVersion, MIN_ITEM_NOTE_PRINT_AGENT_VERSION)) {
    return job;
  }
  const payload = job.payload;
  if (payload.documentType && payload.documentType !== 'ORDER') {
    return job;
  }
  const orderPayload = payload as PayloadComandaImpressao;
  if (!hasItemNotes(orderPayload.order)) {
    return job;
  }

  return {
    ...job,
    payload: {
      ...orderPayload,
      order: {
        ...orderPayload.order,
        itens: orderPayload.order.itens.map((item) => {
          const obs = item.observacao?.trim();
          if (!obs) return item;
          const existingGroups =
            item.grupos && item.grupos.length > 0
              ? item.grupos
              : item.escolhas.length > 0
                ? [{ grupo: 'Opções', opcoes: item.escolhas }]
                : [];
          return {
            ...item,
            grupos: [...existingGroups, { grupo: 'Observação', opcoes: [obs] }],
          };
        }),
      },
    },
  };
}

@Injectable()
export class StorePrintingService {
  private readonly logger = new Logger(StorePrintingService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly catalogo: StoreCatalogService,
    @Optional() private readonly realtimeGateway?: RealtimeGateway,
  ) {}

  async overview(user: User): Promise<ResumoImpressaoLoja> {
    const companyId = await this.catalogo.resolveCompanyId(user);
    const [settings, activeAgent, recentJobs] = await Promise.all([
      this.prisma.storePrintSettings.findUnique({ where: { companyId } }),
      this.prisma.storePrintAgent.findFirst({
        where: { companyId, status: 'ACTIVE' },
        orderBy: { createdAt: 'desc' },
      }),
      this.prisma.storePrintJob.findMany({
        where: { companyId },
        orderBy: { createdAt: 'desc' },
        take: 25,
      }),
    ]);

    const socketConnected = activeAgent
      ? (this.realtimeGateway?.isPrintAgentConnected(activeAgent.id) ?? false)
      : false;

    return {
      config: toConfig(settings),
      agent: activeAgent ? toAgentStatus(activeAgent, socketConnected) : null,
      recentJobs: recentJobs.map(toJobItem),
      latestAgentVersion: LATEST_PRINT_AGENT_VERSION,
      installerDownloadUrl: resolveInstallerDownloadUrl(),
    };
  }

  async updateConfig(
    user: User,
    payload: StorePrintConfigPayload,
  ): Promise<ConfiguracaoImpressaoLoja> {
    const companyId = await this.catalogo.resolveCompanyId(user);
    const saved = await this.prisma.storePrintSettings.upsert({
      where: { companyId },
      create: {
        companyId,
        enabled: payload.enabled,
        trigger: payload.trigger,
        copies: payload.copies,
        autoCut: payload.autoCut,
        beepOnPrint: payload.beepOnPrint,
      },
      update: {
        enabled: payload.enabled,
        trigger: payload.trigger,
        copies: payload.copies,
        autoCut: payload.autoCut,
        beepOnPrint: payload.beepOnPrint,
      },
    });
    return toConfig(saved);
  }

  async issueAgentKey(
    user: User,
    payload: CreateStorePrintAgentPayload,
  ): Promise<NovaChaveAgenteImpressao> {
    const companyId = await this.catalogo.resolveCompanyId(user);
    const previousActive = await this.prisma.storePrintAgent.findMany({
      where: { companyId, status: 'ACTIVE' },
      select: { id: true },
    });

    for (let attempt = 1; attempt <= KEY_GENERATION_MAX_ATTEMPTS; attempt += 1) {
      const generated = generateStorePrintAgentKey();
      try {
        const created = await this.prisma.$transaction(async (tx) => {
          if (previousActive.length > 0) {
            await tx.storePrintAgent.updateMany({
              where: { companyId, status: 'ACTIVE' },
              data: { status: 'REVOKED', revokedAt: new Date() },
            });
          }
          return tx.storePrintAgent.create({
            data: {
              companyId,
              name: payload.name,
              keyPrefix: generated.keyPrefix,
              keyHash: generated.keyHash,
            },
          });
        });

        for (const old of previousActive) {
          this.realtimeGateway?.disconnectPrintAgent(old.id);
        }

        return {
          agent: toAgentStatus(created, false),
          agentKey: generated.rawKey,
        };
      } catch (error) {
        if (isUniqueConstraintError(error) && attempt < KEY_GENERATION_MAX_ATTEMPTS) {
          continue;
        }
        throw error;
      }
    }

    throw new ConflictException('Não foi possível gerar a chave do programa de impressão.');
  }

  async revokeAgentKey(user: User): Promise<void> {
    const companyId = await this.catalogo.resolveCompanyId(user);
    const actives = await this.prisma.storePrintAgent.findMany({
      where: { companyId, status: 'ACTIVE' },
      select: { id: true },
    });
    if (actives.length === 0) return;

    await this.prisma.storePrintAgent.updateMany({
      where: { companyId, status: 'ACTIVE' },
      data: { status: 'REVOKED', revokedAt: new Date() },
    });

    for (const active of actives) {
      this.realtimeGateway?.disconnectPrintAgent(active.id);
    }
  }

  /**
   * Enfileira impressão automática de um pedido da loja online conforme a
   * configuração da loja. Nunca bloqueia o pedido se algo falhar aqui.
   */
  async enqueueAutomaticForOrder(
    companyId: string,
    order: PedidoDaLoja,
    moment: 'ARRIVAL' | 'ACCEPT',
  ): Promise<JobImpressaoLoja | null> {
    if (order.etapa === 'AGUARDANDO_PAGAMENTO' || order.etapa === 'CANCELADO') {
      return null;
    }

    try {
      const settings = await this.prisma.storePrintSettings.findUnique({ where: { companyId } });
      if (!settings?.enabled) return null;

      const shouldPrint =
        settings.trigger === 'AO_CHEGAR'
          ? moment === 'ARRIVAL'
          : moment === 'ACCEPT' || (moment === 'ARRIVAL' && order.etapa === 'ACEITO');

      if (!shouldPrint) return null;

      const storeName = await this.resolveStoreName(companyId);
      const trigger =
        settings.trigger === 'AO_CHEGAR' ? 'AUTO_ON_ARRIVAL' : 'AUTO_ON_ACCEPT';
      const payload: PayloadComandaImpressao = {
        documentType: 'ORDER',
        storeName,
        copies: settings.copies,
        autoCut: settings.autoCut,
        beepOnPrint: settings.beepOnPrint,
        order,
      };

      const created = await this.prisma.storePrintJob.create({
        data: {
          companyId,
          documentType: 'ORDER',
          storeOrderId: order.id,
          orderNumber: order.numero,
          trigger,
          status: 'PENDING',
          idempotencyKey: `auto:${order.id}`,
          copies: settings.copies,
          payload: payload as unknown as Prisma.InputJsonValue,
        },
      });

      const agentJob = await this.adaptJobForActiveAgent(companyId, toAgentJob(created));
      this.realtimeGateway?.emitStorePrintJob(companyId, agentJob);
      return toJobItem(created);
    } catch (error) {
      if (isUniqueConstraintError(error)) {
        return null;
      }
      this.logger.warn(
        `Falha ao enfileirar impressão automática do pedido #${order.numero} (empresa ${companyId}): ${String(error)}`,
      );
      return null;
    }
  }

  /** Reimpressão ou envio manual do pedido para o programa Windows da loja. */
  async enqueueManualOrder(
    companyId: string,
    order: PedidoDaLoja,
    copiesOverride?: number,
  ): Promise<JobImpressaoLoja> {
    if (order.etapa === 'AGUARDANDO_PAGAMENTO') {
      throw new ConflictException(
        'Não é possível enviar para impressão um pedido que ainda aguarda pagamento.',
      );
    }

    const [settings, storeName] = await Promise.all([
      this.prisma.storePrintSettings.findUnique({ where: { companyId } }),
      this.resolveStoreName(companyId),
    ]);
    const config = toConfig(settings);
    const copies = copiesOverride ?? config.copies;
    const payload: PayloadComandaImpressao = {
      documentType: 'ORDER',
      storeName,
      copies,
      autoCut: config.autoCut,
      beepOnPrint: config.beepOnPrint,
      order,
    };

    const created = await this.prisma.storePrintJob.create({
      data: {
        companyId,
        documentType: 'ORDER',
        storeOrderId: order.id,
        orderNumber: order.numero,
        trigger: 'MANUAL',
        status: 'PENDING',
        idempotencyKey: `manual:${order.id}:${randomUUID()}`,
        copies,
        payload: payload as unknown as Prisma.InputJsonValue,
      },
    });

    const agentJob = await this.adaptJobForActiveAgent(companyId, toAgentJob(created));
    this.realtimeGateway?.emitStorePrintJob(companyId, agentJob);
    return toJobItem(created);
  }

  /** Envia uma página de teste remota direto do painel web para a impressora da loja. */
  async enqueueTestPrint(user: User): Promise<JobImpressaoLoja> {
    const companyId = await this.catalogo.resolveCompanyId(user);
    await this.assertActiveAgentSupportsDocuments(companyId);

    const [settings, storeName] = await Promise.all([
      this.prisma.storePrintSettings.findUnique({ where: { companyId } }),
      this.resolveStoreName(companyId),
    ]);
    const config = toConfig(settings);
    const nowIso = new Date().toISOString();
    const payload: PayloadTesteImpressao = {
      documentType: 'TEST',
      storeName,
      copies: 1,
      autoCut: config.autoCut,
      beepOnPrint: config.beepOnPrint,
      requestedAt: nowIso,
      requestedBy: user.name?.trim() || user.email?.trim() || null,
    };

    const created = await this.prisma.storePrintJob.create({
      data: {
        companyId,
        documentType: 'TEST',
        storeOrderId: null,
        orderNumber: null,
        label: 'Teste de impressão (painel web)',
        trigger: 'MANUAL',
        status: 'PENDING',
        idempotencyKey: `test:${randomUUID()}`,
        copies: 1,
        payload: payload as unknown as Prisma.InputJsonValue,
      },
    });

    this.realtimeGateway?.emitStorePrintJob(companyId, toAgentJob(created));
    return toJobItem(created);
  }

  /** Envia o fechamento de caixa (80 mm ESC/POS) para o programa Windows da loja. */
  async enqueueCashClosingPrint(
    companyId: string,
    closing: FechamentoDeCaixaLoja,
    copies = 1,
  ): Promise<JobImpressaoLoja> {
    await this.assertActiveAgentSupportsDocuments(companyId);

    const settings = await this.prisma.storePrintSettings.findUnique({ where: { companyId } });
    const config = toConfig(settings);
    const normalizedCopies = Math.min(2, Math.max(1, Math.round(copies || 1)));
    const payload: PayloadFechamentoCaixaImpressao = {
      documentType: 'CASH_CLOSING',
      storeName: closing.storeName,
      copies: normalizedCopies,
      autoCut: config.autoCut,
      beepOnPrint: config.beepOnPrint,
      generatedAt: closing.generatedAt,
      closing,
    };
    const label = `Fechamento de caixa · ${closing.period.label}`.slice(0, 120);

    const created = await this.prisma.storePrintJob.create({
      data: {
        companyId,
        documentType: 'CASH_CLOSING',
        storeOrderId: null,
        orderNumber: null,
        label,
        trigger: 'MANUAL',
        status: 'PENDING',
        idempotencyKey: `cash-closing:${randomUUID()}`,
        copies: normalizedCopies,
        payload: payload as unknown as Prisma.InputJsonValue,
      },
    });

    this.realtimeGateway?.emitStorePrintJob(companyId, toAgentJob(created));
    return toJobItem(created);
  }

  private async assertActiveAgentSupportsDocuments(companyId: string): Promise<void> {
    const activeAgent = await this.prisma.storePrintAgent.findFirst({
      where: { companyId, status: 'ACTIVE' },
      orderBy: { createdAt: 'desc' },
      select: { id: true, appVersion: true },
    });

    if (!activeAgent) {
      throw new ConflictException(
        'Nenhum programa MOTOboyCity Impressão pareado. Baixe o instalador e gere uma chave em Loja → Impressão.',
      );
    }

    if (
      activeAgent.appVersion &&
      !isSemverAtLeast(activeAgent.appVersion, MIN_DOCUMENT_PRINT_AGENT_VERSION)
    ) {
      throw new ConflictException(
        `O programa MOTOboyCity Impressão neste computador está na versão ${activeAgent.appVersion}. Atualize para a versão ${LATEST_PRINT_AGENT_VERSION} em Loja → Impressão para imprimir testes remotos e fechamento de caixa.`,
      );
    }
  }

  /** Expira jobs ainda pendentes de um pedido cancelado para evitar impressão tardia. */
  async cancelPendingForOrder(companyId: string, storeOrderId: string): Promise<void> {
    try {
      await this.prisma.storePrintJob.updateMany({
        where: { companyId, storeOrderId, status: 'PENDING' },
        data: { status: 'EXPIRED', lastError: 'Pedido cancelado antes da impressão.' },
      });
    } catch (error) {
      this.logger.warn(
        `Falha ao expirar jobs pendentes do pedido ${storeOrderId}: ${String(error)}`,
      );
    }
  }

  // ---- Rotas exclusivas do programa Windows (PrintAgentController) ----

  async agentMe(agent: AuthenticatedPrintAgent): Promise<IdentidadeAgenteImpressao> {
    const [settings, storeName] = await Promise.all([
      this.prisma.storePrintSettings.findUnique({ where: { companyId: agent.companyId } }),
      this.resolveStoreName(agent.companyId),
    ]);
    return {
      agentId: agent.id,
      keyPrefix: agent.keyPrefix,
      companyId: agent.companyId,
      storeName,
      config: toConfig(settings),
    };
  }

  async agentHeartbeat(
    agent: AuthenticatedPrintAgent,
    payload: PrintAgentHeartbeatPayload,
  ): Promise<{ ok: true; serverTime: string }> {
    const now = new Date();
    await this.prisma.storePrintAgent.updateMany({
      where: { id: agent.id, companyId: agent.companyId, status: 'ACTIVE' },
      data: {
        lastSeenAt: now,
        ...(payload.printerName !== undefined ? { printerName: payload.printerName } : {}),
        ...(payload.printerMode !== undefined ? { printerMode: payload.printerMode } : {}),
        ...(payload.appVersion !== undefined ? { appVersion: payload.appVersion } : {}),
      },
    });
    return { ok: true, serverTime: now.toISOString() };
  }

  async listPendingJobsForAgent(agent: AuthenticatedPrintAgent): Promise<JobImpressaoParaAgente[]> {
    const now = Date.now();
    const minCreatedAt = new Date(now - PENDING_JOB_MAX_AGE_MS);
    const staleClaimBefore = new Date(now - JOB_CLAIM_LEASE_MS);

    const agentRow = await this.prisma.storePrintAgent.findUnique({
      where: { id: agent.id },
      select: { appVersion: true },
    });
    const isLegacyAgent = Boolean(
      agentRow?.appVersion &&
        !isSemverAtLeast(agentRow.appVersion, MIN_DOCUMENT_PRINT_AGENT_VERSION),
    );

    const rows = await this.prisma.storePrintJob.findMany({
      where: {
        companyId: agent.companyId,
        createdAt: { gte: minCreatedAt },
        ...(isLegacyAgent ? { documentType: 'ORDER' } : {}),
        OR: [
          { status: 'PENDING' },
          { status: 'CLAIMED', claimedAt: { lt: staleClaimBefore } },
        ],
      },
      orderBy: { createdAt: 'asc' },
      take: 20,
    });

    return rows.map((row) => adaptAgentJobForVersion(toAgentJob(row), agentRow?.appVersion));
  }

  async claimJobForAgent(
    agent: AuthenticatedPrintAgent,
    jobId: string,
  ): Promise<JobImpressaoParaAgente> {
    const now = new Date();
    const staleClaimBefore = new Date(now.getTime() - JOB_CLAIM_LEASE_MS);

    const claimed = await this.prisma.storePrintJob.updateMany({
      where: {
        id: jobId,
        companyId: agent.companyId,
        OR: [
          { status: 'PENDING' },
          { status: 'CLAIMED', claimedAt: { lt: staleClaimBefore } },
        ],
      },
      data: {
        status: 'CLAIMED',
        claimedByAgentId: agent.id,
        claimedAt: now,
        attempts: { increment: 1 },
      },
    });

    if (claimed.count !== 1) {
      const existing = await this.prisma.storePrintJob.findFirst({
        where: { id: jobId, companyId: agent.companyId },
        select: { status: true },
      });
      if (!existing) {
        throw new NotFoundException('Job de impressão não encontrado.');
      }
      throw new ConflictException(
        `Este job já está em estado ${existing.status} e não pode ser reivindicado agora.`,
      );
    }

    const [row, agentRow] = await Promise.all([
      this.prisma.storePrintJob.findUniqueOrThrow({ where: { id: jobId } }),
      this.prisma.storePrintAgent.findUnique({
        where: { id: agent.id },
        select: { appVersion: true },
      }),
    ]);
    return adaptAgentJobForVersion(toAgentJob(row), agentRow?.appVersion);
  }

  private async adaptJobForActiveAgent(
    companyId: string,
    job: JobImpressaoParaAgente,
  ): Promise<JobImpressaoParaAgente> {
    const payload = job.payload;
    if (payload.documentType && payload.documentType !== 'ORDER') return job;
    if (!hasItemNotes((payload as PayloadComandaImpressao).order)) return job;

    const activeAgent = await this.prisma.storePrintAgent.findFirst({
      where: { companyId, status: 'ACTIVE' },
      orderBy: { createdAt: 'desc' },
      select: { appVersion: true },
    });
    return adaptAgentJobForVersion(job, activeAgent?.appVersion);
  }

  async ackJobForAgent(
    agent: AuthenticatedPrintAgent,
    jobId: string,
  ): Promise<JobImpressaoLoja> {
    const now = new Date();
    const updated = await this.prisma.storePrintJob.updateMany({
      where: {
        id: jobId,
        companyId: agent.companyId,
        status: { in: ['PENDING', 'CLAIMED'] },
      },
      data: {
        status: 'PRINTED',
        claimedByAgentId: agent.id,
        printedAt: now,
        lastError: null,
      },
    });

    const row = await this.prisma.storePrintJob.findFirst({
      where: { id: jobId, companyId: agent.companyId },
    });
    if (!row) {
      throw new NotFoundException('Job de impressão não encontrado.');
    }
    if (updated.count === 0 && row.status !== 'PRINTED') {
      throw new ConflictException(`Não foi possível confirmar job no estado ${row.status}.`);
    }
    return toJobItem(row);
  }

  async failJobForAgent(
    agent: AuthenticatedPrintAgent,
    jobId: string,
    payload: PrintAgentFailJobPayload,
  ): Promise<JobImpressaoLoja> {
    const updated = await this.prisma.storePrintJob.updateMany({
      where: {
        id: jobId,
        companyId: agent.companyId,
        status: { in: ['PENDING', 'CLAIMED'] },
      },
      data: {
        status: 'FAILED',
        claimedByAgentId: agent.id,
        lastError: payload.error,
      },
    });

    const row = await this.prisma.storePrintJob.findFirst({
      where: { id: jobId, companyId: agent.companyId },
    });
    if (!row) {
      throw new NotFoundException('Job de impressão não encontrado.');
    }
    if (updated.count === 0 && row.status !== 'FAILED') {
      throw new ConflictException(`Não foi possível registrar erro para job no estado ${row.status}.`);
    }
    return toJobItem(row);
  }

  private async resolveStoreName(companyId: string): Promise<string> {
    const [storeSettings, company] = await Promise.all([
      this.prisma.storeSettings.findUnique({
        where: { companyId },
        select: { name: true },
      }),
      this.prisma.company.findUnique({
        where: { id: companyId },
        select: { tradeName: true },
      }),
    ]);
    return storeSettings?.name?.trim() || company?.tradeName?.trim() || 'MOTOboyCity';
  }
}
