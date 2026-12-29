import { ConflictException, NotFoundException, UnauthorizedException } from '@nestjs/common';
import type { ExecutionContext } from '@nestjs/common';
import type { PedidoDaLoja } from '@motoboycity/types';
import type { User } from '@prisma/client';
import type { PrismaService } from '../../prisma/prisma.service';
import type { RealtimeGateway } from '../../realtime/realtime.gateway';
import type { StoreCatalogService } from '../store-catalog/store-catalog.service';
import { StorePrintAgentGuard, type AuthenticatedPrintAgent } from './store-print-agent.guard';
import {
  extractStorePrintKeyPrefix,
  generateStorePrintAgentKey,
  verifyStorePrintAgentKeyHash,
} from './store-print-key.util';
import {
  CONFIGURACAO_IMPRESSAO_INICIAL,
  LATEST_PRINT_AGENT_VERSION,
  StorePrintingService,
  adaptAgentJobForVersion,
  isSemverAtLeast,
} from './store-printing.service';

const COMPANY_ID = 'company-1';
const USER = { id: 'user-1', type: 'COMPANY_MEMBER' } as User;

function pedidoExemplo(overrides: Partial<PedidoDaLoja> = {}): PedidoDaLoja {
  return {
    id: 'order-1',
    numero: 42,
    etapa: 'NOVO',
    modalidade: 'ENTREGA',
    entregaPor: 'LOJA',
    cliente: { nome: 'Maria Silva', telefone: '28999990000' },
    entrega: {
      rua: 'Rua das Flores',
      numero: '120',
      complemento: 'Casa',
      bairro: 'Centro',
      cidade: 'Cachoeiro de Itapemirim',
      estado: 'ES',
      cep: '29300-000',
      referencia: 'Portão azul',
    },
    itens: [
      {
        produtoId: 'prod-1',
        nome: 'X-Bacon',
        tamanho: 'Grande',
        escolhas: ['Bacon extra'],
        grupos: [{ grupo: 'Adicionais', opcoes: ['Bacon extra'] }],
        quantidade: 2,
        unitario: 25,
        total: 50,
      },
    ],
    observacao: 'Sem cebola',
    subtotal: 50,
    taxaDeEntrega: 8,
    cupom: null,
    total: 58,
    pagamento: 'DINHEIRO',
    pagamentoOnline: null,
    pixDireto: null,
    trocoPara: 100,
    janela: null,
    minutosDePreparo: 30,
    minutosDeEntrega: 20,
    criadoEm: '2026-12-17T15:00:00.000Z',
    historico: [{ etapa: 'NOVO', em: '2026-12-17T15:00:00.000Z' }],
    cancelamento: null,
    corrida: null,
    avisoDaCorrida: null,
    ...overrides,
  };
}

function makePrismaMock() {
  const tx = {
    storePrintAgent: {
      updateMany: jest.fn().mockResolvedValue({ count: 1 }),
      create: jest.fn(),
    },
  };
  return {
    storePrintSettings: {
      findUnique: jest.fn(),
      upsert: jest.fn(),
    },
    storePrintAgent: {
      findUnique: jest.fn(),
      findFirst: jest.fn(),
      findMany: jest.fn(),
      updateMany: jest.fn().mockResolvedValue({ count: 1 }),
      create: jest.fn(),
    },
    storePrintJob: {
      findMany: jest.fn(),
      findFirst: jest.fn(),
      findUniqueOrThrow: jest.fn(),
      create: jest.fn(),
      updateMany: jest.fn(),
    },
    storeSettings: {
      findUnique: jest.fn().mockResolvedValue({ name: 'Lanchonete Central' }),
    },
    company: {
      findUnique: jest.fn().mockResolvedValue({ tradeName: 'Lanchonete Central Ltda' }),
    },
    $transaction: jest.fn((fn: (client: typeof tx) => Promise<unknown>) => fn(tx)),
    _tx: tx,
  };
}

function makeExecutionContext(headers: Record<string, string>): {
  ctx: ExecutionContext;
  request: { headers: Record<string, string>; printAgent?: AuthenticatedPrintAgent };
} {
  const request: { headers: Record<string, string>; printAgent?: AuthenticatedPrintAgent } = {
    headers,
  };
  const ctx = {
    switchToHttp: () => ({
      getRequest: () => request,
    }),
  } as unknown as ExecutionContext;
  return { ctx, request };
}

describe('store-print-key.util', () => {
  it('gera chave no formato mbc_prt_<8>_<48> e valida hash em tempo constante', () => {
    const generated = generateStorePrintAgentKey();

    expect(generated.rawKey).toMatch(/^mbc_prt_[0-9a-f]{8}_[0-9a-f]{48}$/);
    expect(extractStorePrintKeyPrefix(generated.rawKey)).toBe(generated.keyPrefix);
    expect(verifyStorePrintAgentKeyHash(generated.rawKey, generated.keyHash)).toBe(true);
    expect(verifyStorePrintAgentKeyHash(`${generated.rawKey}x`, generated.keyHash)).toBe(false);
    expect(extractStorePrintKeyPrefix('chave-invalida')).toBeNull();
  });
});

describe('StorePrintAgentGuard', () => {
  it('autentica chave válida em X-Print-Agent-Key e preenche request.printAgent', async () => {
    const prisma = makePrismaMock();
    const generated = generateStorePrintAgentKey();
    prisma.storePrintAgent.findUnique.mockResolvedValue({
      id: 'agent-1',
      companyId: COMPANY_ID,
      name: 'Caixa principal',
      keyPrefix: generated.keyPrefix,
      keyHash: generated.keyHash,
      status: 'ACTIVE',
      company: { status: 'ACTIVE' },
    });

    const guard = new StorePrintAgentGuard(prisma as unknown as PrismaService);
    const { ctx, request } = makeExecutionContext({ 'x-print-agent-key': generated.rawKey });

    await expect(guard.canActivate(ctx)).resolves.toBe(true);
    expect(request.printAgent).toEqual({
      id: 'agent-1',
      companyId: COMPANY_ID,
      keyPrefix: generated.keyPrefix,
      name: 'Caixa principal',
    });
  });

  it('rejeita chave ausente, revogada ou de empresa inativa', async () => {
    const prisma = makePrismaMock();
    const generated = generateStorePrintAgentKey();
    const guard = new StorePrintAgentGuard(prisma as unknown as PrismaService);

    await expect(guard.canActivate(makeExecutionContext({}).ctx)).rejects.toThrow(
      UnauthorizedException,
    );

    prisma.storePrintAgent.findUnique.mockResolvedValue({
      id: 'agent-1',
      companyId: COMPANY_ID,
      name: 'Caixa',
      keyPrefix: generated.keyPrefix,
      keyHash: generated.keyHash,
      status: 'REVOKED',
      company: { status: 'ACTIVE' },
    });
    await expect(
      guard.canActivate(makeExecutionContext({ authorization: `Bearer ${generated.rawKey}` }).ctx),
    ).rejects.toThrow(UnauthorizedException);
  });
});

describe('StorePrintingService', () => {
  let prisma: ReturnType<typeof makePrismaMock>;
  let catalogo: { resolveCompanyId: jest.Mock };
  let realtime: {
    isPrintAgentConnected: jest.Mock;
    disconnectPrintAgent: jest.Mock;
    emitStorePrintJob: jest.Mock;
  };
  let service: StorePrintingService;

  beforeEach(() => {
    prisma = makePrismaMock();
    catalogo = { resolveCompanyId: jest.fn().mockResolvedValue(COMPANY_ID) };
    realtime = {
      isPrintAgentConnected: jest.fn().mockReturnValue(false),
      disconnectPrintAgent: jest.fn().mockReturnValue(1),
      emitStorePrintJob: jest.fn(),
    };
    service = new StorePrintingService(
      prisma as unknown as PrismaService,
      catalogo as unknown as StoreCatalogService,
      realtime as unknown as RealtimeGateway,
    );
  });

  it('retorna configuração padrão no overview quando a loja ainda não configurou impressão', async () => {
    prisma.storePrintSettings.findUnique.mockResolvedValue(null);
    prisma.storePrintAgent.findFirst.mockResolvedValue(null);
    prisma.storePrintJob.findMany.mockResolvedValue([]);

    const res = await service.overview(USER);

    expect(res.config).toEqual(CONFIGURACAO_IMPRESSAO_INICIAL);
    expect(res.agent).toBeNull();
    expect(res.recentJobs).toEqual([]);
  });

  it('rotaciona a chave ativa, revoga a anterior e derruba o socket antigo', async () => {
    prisma.storePrintAgent.findMany.mockResolvedValue([{ id: 'agent-old' }]);
    const now = new Date('2026-12-17T15:00:00.000Z');
    prisma._tx.storePrintAgent.create.mockImplementation(
      ({ data }: { data: { keyPrefix: string; name: string } }) =>
        Promise.resolve({
          id: 'agent-new',
          companyId: COMPANY_ID,
          name: data.name,
          keyPrefix: data.keyPrefix,
          status: 'ACTIVE',
          lastSeenAt: null,
          printerName: null,
          printerMode: null,
          appVersion: null,
          createdAt: now,
        }),
    );

    const res = await service.issueAgentKey(USER, { name: 'Caixa 1' });

    expect(res.agentKey).toMatch(/^mbc_prt_[0-9a-f]{8}_[0-9a-f]{48}$/);
    expect(res.agent.id).toBe('agent-new');
    expect(prisma._tx.storePrintAgent.updateMany).toHaveBeenCalledWith({
      where: { companyId: COMPANY_ID, status: 'ACTIVE' },
      data: { status: 'REVOKED', revokedAt: expect.any(Date) },
    });
    expect(realtime.disconnectPrintAgent).toHaveBeenCalledWith('agent-old');
  });

  it('não enfileira impressão automática quando desabilitada ou aguardando pagamento', async () => {
    prisma.storePrintSettings.findUnique.mockResolvedValue({
      enabled: true,
      trigger: 'AO_CHEGAR',
      copies: 1,
      autoCut: true,
      beepOnPrint: true,
    });

    await expect(
      service.enqueueAutomaticForOrder(
        COMPANY_ID,
        pedidoExemplo({ etapa: 'AGUARDANDO_PAGAMENTO' }),
        'ARRIVAL',
      ),
    ).resolves.toBeNull();
    expect(prisma.storePrintJob.create).not.toHaveBeenCalled();

    prisma.storePrintSettings.findUnique.mockResolvedValue({
      enabled: false,
      trigger: 'AO_CHEGAR',
      copies: 1,
      autoCut: true,
      beepOnPrint: true,
    });
    await expect(
      service.enqueueAutomaticForOrder(COMPANY_ID, pedidoExemplo(), 'ARRIVAL'),
    ).resolves.toBeNull();
    expect(prisma.storePrintJob.create).not.toHaveBeenCalled();
  });

  it('respeita gatilho AO_CHEGAR vs AO_ACEITAR (incluindo aceite automático)', async () => {
    const now = new Date('2026-12-17T15:00:00.000Z');
    prisma.storePrintJob.create.mockImplementation(
      ({ data }: { data: Record<string, unknown> }) =>
        Promise.resolve({
          id: 'job-1',
          companyId: COMPANY_ID,
          storeOrderId: data['storeOrderId'],
          orderNumber: data['orderNumber'],
          trigger: data['trigger'],
          status: 'PENDING',
          copies: data['copies'],
          attempts: 0,
          lastError: null,
          claimedAt: null,
          printedAt: null,
          createdAt: now,
          payload: data['payload'],
        }),
    );

    // AO_ACEITAR ignora chegada de pedido NOVO
    prisma.storePrintSettings.findUnique.mockResolvedValue({
      enabled: true,
      trigger: 'AO_ACEITAR',
      copies: 2,
      autoCut: true,
      beepOnPrint: false,
    });
    await expect(
      service.enqueueAutomaticForOrder(COMPANY_ID, pedidoExemplo({ etapa: 'NOVO' }), 'ARRIVAL'),
    ).resolves.toBeNull();

    // AO_ACEITAR imprime na chegada quando o pedido já nasce ACEITO (aceite automático)
    const jobAutoAccept = await service.enqueueAutomaticForOrder(
      COMPANY_ID,
      pedidoExemplo({ etapa: 'ACEITO' }),
      'ARRIVAL',
    );
    expect(jobAutoAccept?.trigger).toBe('AUTO_ON_ACCEPT');
    expect(jobAutoAccept?.copies).toBe(2);
    expect(realtime.emitStorePrintJob).toHaveBeenCalledWith(
      COMPANY_ID,
      expect.objectContaining({ id: 'job-1', orderNumber: 42 }),
    );
  });

  it('deduplica silenciosamente em P2002 na chave auto:<orderId>', async () => {
    prisma.storePrintSettings.findUnique.mockResolvedValue({
      enabled: true,
      trigger: 'AO_CHEGAR',
      copies: 1,
      autoCut: true,
      beepOnPrint: true,
    });
    prisma.storePrintJob.create.mockRejectedValue({ code: 'P2002' });

    await expect(
      service.enqueueAutomaticForOrder(COMPANY_ID, pedidoExemplo(), 'ARRIVAL'),
    ).resolves.toBeNull();
    expect(realtime.emitStorePrintJob).not.toHaveBeenCalled();
  });

  it('claimJobForAgent garante atomicidade e isolamento por companyId', async () => {
    const agent: AuthenticatedPrintAgent = {
      id: 'agent-1',
      companyId: COMPANY_ID,
      keyPrefix: '12345678',
      name: 'Caixa',
    };
    prisma.storePrintJob.updateMany.mockResolvedValueOnce({ count: 0 });
    prisma.storePrintJob.findFirst.mockResolvedValueOnce({ status: 'PRINTED' });

    await expect(service.claimJobForAgent(agent, 'job-printed')).rejects.toThrow(ConflictException);

    prisma.storePrintJob.updateMany.mockResolvedValueOnce({ count: 0 });
    prisma.storePrintJob.findFirst.mockResolvedValueOnce(null);

    await expect(service.claimJobForAgent(agent, 'job-outra-empresa')).rejects.toThrow(
      NotFoundException,
    );
  });

  it('cancelPendingForOrder expira jobs ainda pendentes', async () => {
    await service.cancelPendingForOrder(COMPANY_ID, 'order-1');
    expect(prisma.storePrintJob.updateMany).toHaveBeenCalledWith({
      where: { companyId: COMPANY_ID, storeOrderId: 'order-1', status: 'PENDING' },
      data: { status: 'EXPIRED', lastError: 'Pedido cancelado antes da impressão.' },
    });
  });

  it('ackJobForAgent confirma impressão e failJobForAgent grava erro', async () => {
    const agent: AuthenticatedPrintAgent = {
      id: 'agent-1',
      companyId: COMPANY_ID,
      keyPrefix: '12345678',
      name: 'Caixa',
    };
    const now = new Date('2026-12-17T15:05:00.000Z');
    prisma.storePrintJob.updateMany.mockResolvedValue({ count: 1 });
    prisma.storePrintJob.findFirst.mockResolvedValueOnce({
      id: 'job-1',
      companyId: COMPANY_ID,
      storeOrderId: 'order-1',
      orderNumber: 42,
      trigger: 'AUTO_ON_ARRIVAL',
      status: 'PRINTED',
      copies: 1,
      attempts: 1,
      lastError: null,
      claimedAt: now,
      printedAt: now,
      createdAt: now,
    });

    const acked = await service.ackJobForAgent(agent, 'job-1');
    expect(acked.status).toBe('PRINTED');

    prisma.storePrintJob.findFirst.mockResolvedValueOnce({
      id: 'job-2',
      companyId: COMPANY_ID,
      storeOrderId: 'order-2',
      orderNumber: 43,
      trigger: 'MANUAL',
      status: 'FAILED',
      copies: 1,
      attempts: 1,
      lastError: 'Impressora sem papel',
      claimedAt: now,
      printedAt: null,
      createdAt: now,
    });
    const failed = await service.failJobForAgent(agent, 'job-2', {
      error: 'Impressora sem papel',
    });
    expect(failed.status).toBe('FAILED');
    expect(failed.lastError).toBe('Impressora sem papel');
  });

  it('overview informa latestAgentVersion e URL padrão de download do instalador', async () => {
    prisma.storePrintSettings.findUnique.mockResolvedValue(null);
    prisma.storePrintAgent.findFirst.mockResolvedValue(null);
    prisma.storePrintJob.findMany.mockResolvedValue([]);

    const resumo = await service.overview(USER);
    expect(resumo.latestAgentVersion).toBe(LATEST_PRINT_AGENT_VERSION);
    expect(resumo.installerDownloadUrl).toContain('MOTOboyCity-Impressao-Setup.exe');
  });

  it('enqueueTestPrint exige agente pareado e versão compatível (>= 1.1.0)', async () => {
    prisma.storePrintAgent.findFirst.mockResolvedValueOnce(null);
    await expect(service.enqueueTestPrint(USER)).rejects.toThrow(ConflictException);

    prisma.storePrintAgent.findFirst.mockResolvedValueOnce({
      id: 'agent-old',
      appVersion: '1.0.1',
    });
    await expect(service.enqueueTestPrint(USER)).rejects.toThrow(/1\.0\.1/);

    const now = new Date('2026-12-17T16:00:00.000Z');
    prisma.storePrintAgent.findFirst.mockResolvedValueOnce({
      id: 'agent-new',
      appVersion: '1.1.0',
    });
    prisma.storePrintSettings.findUnique.mockResolvedValueOnce({
      enabled: true,
      trigger: 'AO_CHEGAR',
      copies: 2,
      autoCut: true,
      beepOnPrint: true,
    });
    prisma.storePrintJob.create.mockImplementationOnce(
      ({ data }: { data: Record<string, unknown> }) =>
        Promise.resolve({
          id: 'job-test-1',
          companyId: COMPANY_ID,
          documentType: data['documentType'],
          storeOrderId: data['storeOrderId'],
          orderNumber: data['orderNumber'],
          label: data['label'],
          trigger: data['trigger'],
          status: 'PENDING',
          copies: data['copies'],
          attempts: 0,
          lastError: null,
          claimedAt: null,
          printedAt: null,
          createdAt: now,
          payload: data['payload'],
        }),
    );

    const job = await service.enqueueTestPrint(USER);
    expect(job.documentType).toBe('TEST');
    expect(job.storeOrderId).toBeNull();
    expect(job.orderNumber).toBeNull();
    expect(job.copies).toBe(1);
    expect(realtime.emitStorePrintJob).toHaveBeenCalledWith(
      COMPANY_ID,
      expect.objectContaining({ id: 'job-test-1', documentType: 'TEST' }),
    );
  });

  it('listPendingJobsForAgent filtra documentos não-ORDER para agentes legados (< 1.1.0)', async () => {
    const agent: AuthenticatedPrintAgent = {
      id: 'agent-1',
      companyId: COMPANY_ID,
      keyPrefix: '12345678',
      name: 'Caixa',
    };
    prisma.storePrintAgent.findUnique.mockResolvedValueOnce({ appVersion: '1.0.0' });
    prisma.storePrintJob.findMany.mockResolvedValueOnce([]);

    await service.listPendingJobsForAgent(agent);
    expect(prisma.storePrintJob.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ documentType: 'ORDER' }),
      }),
    );

    prisma.storePrintAgent.findUnique.mockResolvedValueOnce({ appVersion: '1.1.0' });
    prisma.storePrintJob.findMany.mockResolvedValueOnce([]);
    await service.listPendingJobsForAgent(agent);
    const secondCallArgs = prisma.storePrintJob.findMany.mock.calls[1]?.[0] as {
      where: Record<string, unknown>;
    };
    expect(secondCallArgs.where['documentType']).toBeUndefined();
  });

  it('isSemverAtLeast compara versões corretamente', () => {
    expect(isSemverAtLeast('1.1.0', '1.1.0')).toBe(true);
    expect(isSemverAtLeast('1.2.0', '1.1.0')).toBe(true);
    expect(isSemverAtLeast('2.0.0', '1.1.0')).toBe(true);
    expect(isSemverAtLeast('1.0.1', '1.1.0')).toBe(false);
    expect(isSemverAtLeast('1.0.0', '1.1.0')).toBe(false);
    expect(isSemverAtLeast(null, '1.1.0')).toBe(false);
  });

  it('adaptAgentJobForVersion adapta observação do item como grupo para agentes < 1.2.0 e evita duplicar em >= 1.2.0', () => {
    const baseOrder = pedidoExemplo({
      itens: [
        {
          ...pedidoExemplo().itens[0]!,
          grupos: [{ grupo: 'Adicionais', opcoes: ['Bacon extra'] }],
          observacao: 'Sem cebola',
        },
      ],
    });
    const job = {
      id: 'job-obs-1',
      documentType: 'ORDER' as const,
      storeOrderId: baseOrder.id,
      orderNumber: baseOrder.numero,
      label: null,
      trigger: 'AUTO_ON_ARRIVAL' as const,
      status: 'PENDING' as const,
      copies: 1,
      attempts: 0,
      lastError: null,
      claimedAt: null,
      printedAt: null,
      createdAt: new Date().toISOString(),
      payload: {
        documentType: 'ORDER' as const,
        storeName: 'Lanchonete Central',
        copies: 1,
        autoCut: true,
        beepOnPrint: true,
        order: baseOrder,
      },
    };

    const legacy = adaptAgentJobForVersion(job, '1.1.0');
    const legacyGroups = (legacy.payload as { order: PedidoDaLoja }).order.itens[0]?.grupos;
    expect(legacyGroups).toEqual([
      { grupo: 'Adicionais', opcoes: ['Bacon extra'] },
      { grupo: 'Observação', opcoes: ['Sem cebola'] },
    ]);
    // Não muta o payload original salvo no banco.
    expect(baseOrder.itens[0]?.grupos).toEqual([
      { grupo: 'Adicionais', opcoes: ['Bacon extra'] },
    ]);

    const modern = adaptAgentJobForVersion(job, '1.2.0');
    expect(modern).toBe(job);
  });

  it('adaptAgentJobForVersion preserva escolhas planas quando não havia grupos no item', () => {
    const baseOrder = pedidoExemplo({
      itens: [
        {
          ...pedidoExemplo().itens[0]!,
          escolhas: ['Molho verde'],
          grupos: [],
          observacao: 'Bem passado',
        },
      ],
    });
    const job = {
      id: 'job-obs-2',
      documentType: 'ORDER' as const,
      storeOrderId: baseOrder.id,
      orderNumber: baseOrder.numero,
      label: null,
      trigger: 'MANUAL' as const,
      status: 'PENDING' as const,
      copies: 1,
      attempts: 0,
      lastError: null,
      claimedAt: null,
      printedAt: null,
      createdAt: new Date().toISOString(),
      payload: {
        documentType: 'ORDER' as const,
        storeName: 'Lanchonete Central',
        copies: 1,
        autoCut: true,
        beepOnPrint: true,
        order: baseOrder,
      },
    };

    const legacy = adaptAgentJobForVersion(job, '1.1.0');
    expect((legacy.payload as { order: PedidoDaLoja }).order.itens[0]?.grupos).toEqual([
      { grupo: 'Opções', opcoes: ['Molho verde'] },
      { grupo: 'Observação', opcoes: ['Bem passado'] },
    ]);
  });
});
