import assert from 'node:assert/strict';
import { once } from 'node:events';
import http from 'node:http';
import net from 'node:net';
import test from 'node:test';
import { Server as SocketServer, type Socket } from 'socket.io';
import { PrintAgentClient } from '../src/client/print-agent-client';
import { DEFAULT_LOCAL_CONFIG } from '../src/config/store-config';
import { PrinterDispatcher } from '../src/printers/printer-dispatcher';
import type { AgentLocalConfig, JobImpressaoParaAgente } from '../src/types';

function makeJob(): JobImpressaoParaAgente {
  return {
    id: 'job-e2e-1',
    storeOrderId: 'order-e2e-1',
    orderNumber: 777,
    trigger: 'AUTO_ON_ARRIVAL',
    status: 'PENDING',
    copies: 1,
    attempts: 0,
    lastError: null,
    claimedAt: null,
    printedAt: null,
    createdAt: new Date().toISOString(),
    payload: {
      storeName: 'Hamburgueria Local',
      copies: 1,
      autoCut: true,
      beepOnPrint: true,
      order: {
        id: 'order-e2e-1',
        numero: 777,
        criadoEm: new Date().toISOString(),
        modalidade: 'RETIRADA',
        etapa: 'NOVO',
        historico: [{ etapa: 'NOVO', em: new Date().toISOString() }],
        janela: null,
        minutosDePreparo: 20,
        minutosDeEntrega: 0,
        entregaPor: null,
        cliente: { nome: 'Carlos', telefone: '28999991111' },
        itens: [
          {
            produtoId: 'p1',
            nome: 'Smash Burger',
            tamanho: null,
            escolhas: ['Cheddar'],
            grupos: [{ grupo: 'Adicionais', opcoes: ['Cheddar'] }],
            quantidade: 2,
            unitario: 22,
            total: 44,
          },
        ],
        subtotal: 44,
        taxaDeEntrega: 0,
        cupom: null,
        total: 44,
        pagamento: 'PIX_DIRETO',
        trocoPara: null,
        entrega: null,
        observacao: 'Bem passado',
        pixDireto: { situacao: 'CONFIRMADO' },
      },
    },
  };
}

test('fluxo completo local: polling -> claim -> envio ESC/POS via TCP 9100 -> ack', async () => {
  const receivedChunks: Buffer[] = [];
  const tcpPrinter = net.createServer((socket) => {
    socket.on('data', (chunk) => receivedChunks.push(chunk));
  });
  await new Promise<void>((resolve) => tcpPrinter.listen(0, '127.0.0.1', resolve));
  const printerPort = (tcpPrinter.address() as net.AddressInfo).port;

  const job = makeJob();
  let claimed = false;
  let acked = false;
  let heartbeatCount = 0;

  const apiServer = http.createServer((req, res) => {
    if (req.headers['x-print-agent-key'] !== 'mbc_prt_12345678_testsecret') {
      res.writeHead(401, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ message: 'Unauthorized' }));
      return;
    }

    if (req.method === 'GET' && req.url === '/print-agent/v1/me') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(
        JSON.stringify({
          agentId: 'agent-1',
          keyPrefix: '12345678',
          companyId: 'company-1',
          storeName: 'Hamburgueria Local',
          config: {
            enabled: true,
            trigger: 'AO_CHEGAR',
            copies: 1,
            autoCut: true,
            beepOnPrint: true,
          },
        }),
      );
      return;
    }

    if (req.method === 'POST' && req.url === '/print-agent/v1/heartbeat') {
      heartbeatCount += 1;
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ ok: true, serverTime: new Date().toISOString() }));
      return;
    }

    if (req.method === 'GET' && req.url === '/print-agent/v1/jobs/pending') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(acked ? [] : [job]));
      return;
    }

    if (req.method === 'POST' && req.url === `/print-agent/v1/jobs/${job.id}/claim`) {
      if (claimed) {
        res.writeHead(409, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ message: 'Already claimed' }));
        return;
      }
      claimed = true;
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ ...job, status: 'CLAIMED', attempts: 1 }));
      return;
    }

    if (req.method === 'POST' && req.url === `/print-agent/v1/jobs/${job.id}/ack`) {
      acked = true;
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ ...job, status: 'PRINTED', printedAt: new Date().toISOString() }));
      return;
    }

    res.writeHead(404);
    res.end();
  });

  await new Promise<void>((resolve) => apiServer.listen(0, '127.0.0.1', resolve));
  const apiPort = (apiServer.address() as net.AddressInfo).port;

  let printedOrderNumber: number | null = null;
  let resolvePrinted!: () => void;
  const printedPromise = new Promise<void>((resolve) => {
    resolvePrinted = resolve;
  });

  const client = new PrintAgentClient({
    appVersion: '1.0.0',
    dispatcher: new PrinterDispatcher(),
    pollIntervalMs: 60_000,
    heartbeatIntervalMs: 60_000,
    onOrderPrinted: (orderNumber) => {
      printedOrderNumber = orderNumber;
      resolvePrinted();
    },
  });

  const config: AgentLocalConfig = {
    apiUrl: `http://127.0.0.1:${apiPort}`,
    agentKey: 'mbc_prt_12345678_testsecret',
    printerMode: 'NETWORK_TCP',
    printerName: '',
    networkHost: '127.0.0.1',
    networkPort: printerPort,
    autoStart: false,
    paused: false,
    orderSoundEnabled: true,
  };

  try {
    await client.start(config);
    await Promise.race([
      printedPromise,
      new Promise<never>((_, reject) =>
        setTimeout(() => reject(new Error('Timeout aguardando impressão do job')), 5_000),
      ),
    ]);

    assert.equal(claimed, true);
    assert.equal(acked, true);
    assert.ok(heartbeatCount >= 1);
    assert.equal(printedOrderNumber, 777);
    assert.equal(client.getStatus().printedCount, 1);

    const printedBuffer = Buffer.concat(receivedChunks);
    const printedText = printedBuffer.toString('latin1');
    assert.ok(printedText.includes('PEDIDO #777'));
    assert.ok(printedText.includes('PIX CONFIRMADO - NAO COBRAR'));
    assert.ok(printedText.includes('+ CHEDDAR'));
    assert.ok(printedBuffer.includes(Buffer.from([0x1d, 0x56, 0x42, 0x03])), 'deve cortar papel');
  } finally {
    await client.stop();
    await new Promise<void>((resolve) => apiServer.close(() => resolve()));
    await new Promise<void>((resolve) => tcpPrinter.close(() => resolve()));
  }
});

test('imprime job remoto TEST sem storeOrderId via PrinterDispatcher', async () => {
  const receivedChunks: Buffer[] = [];
  const tcpPrinter = net.createServer((socket) => {
    socket.on('data', (chunk) => receivedChunks.push(chunk));
  });
  await new Promise<void>((resolve) => tcpPrinter.listen(0, '127.0.0.1', resolve));
  const printerPort = (tcpPrinter.address() as net.AddressInfo).port;

  const testJob: JobImpressaoParaAgente = {
    id: 'job-test-remote-1',
    documentType: 'TEST',
    storeOrderId: null,
    orderNumber: null,
    label: 'Teste de impressão (painel web)',
    trigger: 'MANUAL',
    status: 'PENDING',
    copies: 1,
    attempts: 0,
    lastError: null,
    claimedAt: null,
    printedAt: null,
    createdAt: new Date().toISOString(),
    payload: {
      documentType: 'TEST',
      storeName: 'Lá na Vita Delivery',
      copies: 1,
      autoCut: true,
      beepOnPrint: true,
      requestedAt: new Date().toISOString(),
      requestedBy: 'Dono',
    },
  };

  let acked = false;
  let resolvePrinted!: () => void;
  const printedPromise = new Promise<void>((resolve) => {
    resolvePrinted = resolve;
  });

  const apiServer = http.createServer((req, res) => {
    if (req.method === 'GET' && req.url === '/print-agent/v1/me') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(
        JSON.stringify({
          agentId: 'agent-1',
          keyPrefix: '12345678',
          companyId: 'company-1',
          storeName: 'Lá na Vita Delivery',
          config: { enabled: true, trigger: 'AO_CHEGAR', copies: 1, autoCut: true, beepOnPrint: true },
        }),
      );
      return;
    }
    if (req.method === 'POST' && req.url === '/print-agent/v1/heartbeat') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ ok: true, serverTime: new Date().toISOString() }));
      return;
    }
    if (req.method === 'GET' && req.url === '/print-agent/v1/jobs/pending') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(acked ? [] : [testJob]));
      return;
    }
    if (req.method === 'POST' && req.url === `/print-agent/v1/jobs/${testJob.id}/claim`) {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ ...testJob, status: 'CLAIMED', attempts: 1 }));
      return;
    }
    if (req.method === 'POST' && req.url === `/print-agent/v1/jobs/${testJob.id}/ack`) {
      acked = true;
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ ...testJob, status: 'PRINTED', printedAt: new Date().toISOString() }));
      return;
    }
    res.writeHead(404);
    res.end();
  });

  await new Promise<void>((resolve) => apiServer.listen(0, '127.0.0.1', resolve));
  const apiPort = (apiServer.address() as net.AddressInfo).port;

  const client = new PrintAgentClient({
    appVersion: '1.1.0',
    dispatcher: new PrinterDispatcher(),
    pollIntervalMs: 60_000,
    heartbeatIntervalMs: 60_000,
    onStatus: (snapshot) => {
      if (snapshot.printedCount >= 1) resolvePrinted();
    },
  });

  try {
    await client.start({
      apiUrl: `http://127.0.0.1:${apiPort}`,
      agentKey: 'mbc_prt_12345678_testsecret',
      printerMode: 'NETWORK_TCP',
      printerName: '',
      networkHost: '127.0.0.1',
      networkPort: printerPort,
      autoStart: false,
      paused: false,
      orderSoundEnabled: true,
    });

    await Promise.race([
      printedPromise,
      new Promise<never>((_, reject) =>
        setTimeout(() => reject(new Error('Timeout aguardando ack do teste remoto')), 5_000),
      ),
    ]);

    assert.equal(acked, true);
    assert.equal(client.getStatus().printedCount, 1);
    const printedText = Buffer.concat(receivedChunks).toString('latin1');
    assert.ok(printedText.includes('TESTE REMOTO DE IMPRESSAO'));
  } finally {
    await client.stop();
    await new Promise<void>((resolve) => apiServer.close(() => resolve()));
    await new Promise<void>((resolve) => tcpPrinter.close(() => resolve()));
  }
});

test('aviso pela chegada, reimpressão silenciosa e som opcional', { timeout: 8_000 }, async () => {
  const job = { ...makeJob(), trigger: 'MANUAL' as const };
  let soundCount = 0;
  let printedCount = 0;
  let soundPlayed: () => void;
  let orderPrinted: () => void;
  const apiServer = http.createServer((req, res) => {
    const identity = { storeName: 'Loja de teste', keyPrefix: 'test' };
    const routes: Record<string, unknown> = {
      '/print-agent/v1/me': identity,
      '/print-agent/v1/heartbeat': { ok: true },
      '/print-agent/v1/jobs/pending': [],
      [`/print-agent/v1/jobs/${job.id}/claim`]: job,
      [`/print-agent/v1/jobs/${job.id}/ack`]: { ...job, status: 'PRINTED' },
    };
    const result = routes[req.url ?? ''];
    res.writeHead(result ? 200 : 404, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify(result));
  });
  const io = new SocketServer(apiServer);
  await new Promise<void>((resolve) => apiServer.listen(0, '127.0.0.1', resolve));
  const { port } = apiServer.address() as net.AddressInfo;

  const client = new PrintAgentClient({
    appVersion: 'test',
    dispatcher: new PrinterDispatcher({ printHtmlSilently: async () => undefined }),
    playOrderSound: async () => {
      soundCount += 1;
      soundPlayed();
    },
    onOrderPrinted: () => {
      printedCount += 1;
      orderPrinted();
    },
  });
  const config: AgentLocalConfig = {
    ...DEFAULT_LOCAL_CONFIG,
    apiUrl: `http://127.0.0.1:${port}`,
    agentKey: 'print-test-key',
    printerMode: 'WINDOWS_DRIVER',
    printerName: 'Impressora sintética',
  };

  async function connect(next: AgentLocalConfig): Promise<Socket> {
    const connected = once(io, 'connection');
    await client.start(next);
    const [socket] = (await connected) as [Socket];
    assert.equal(socket.handshake.auth.printAgentKey, config.agentKey);
    return socket;
  }

  try {
    let socket = await connect({ ...config, paused: true });
    const firstSound = new Promise<void>((resolve) => {
      soundPlayed = resolve;
    });
    socket.emit('store-print:order-arrived', job.storeOrderId);
    await firstSound;
    assert.equal(client.getStatus().state, 'PAUSED');
    assert.equal(printedCount, 0);

    socket = await connect(config);
    const firstReprint = new Promise<void>((resolve) => {
      orderPrinted = resolve;
    });
    socket.emit('store-print:order-arrived', job.storeOrderId);
    socket.emit('store-print:job', job);
    await firstReprint;
    assert.equal(soundCount, 1, 'o mesmo pedido e a reimpressão não tocam novamente');

    socket = await connect({ ...config, orderSoundEnabled: false });
    const secondReprint = new Promise<void>((resolve) => {
      orderPrinted = resolve;
    });
    socket.emit('store-print:order-arrived', 'outro-pedido');
    socket.emit('store-print:job', job);
    await secondReprint;
    assert.equal(printedCount, 2);
    assert.equal(soundCount, 1, 'desligar o som preserva a impressão');
  } finally {
    await client.stop();
    await io.close();
  }
});
