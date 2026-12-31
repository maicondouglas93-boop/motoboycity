import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildCashClosingReceiptBuffer,
  buildOrderReceiptBuffer,
  buildRemoteTestReceiptBuffer,
  buildTestReceiptBuffer,
  encodeCp850,
} from '../src/escpos/escpos-builder';
import { buildOrderReceiptHtml } from '../src/printers/html-receipt';
import type {
  PayloadComandaImpressao,
  PayloadFechamentoCaixaImpressao,
  PayloadTesteImpressao,
} from '../src/types';

function samplePayload(overrides: Partial<PayloadComandaImpressao> = {}): PayloadComandaImpressao {
  return {
    storeName: 'Açaí da Praça',
    copies: 1,
    autoCut: true,
    beepOnPrint: true,
    order: {
      id: 'order-1',
      numero: 108,
      criadoEm: '2026-12-17T18:30:00.000Z',
      modalidade: 'ENTREGA',
      etapa: 'ACEITO',
      historico: [{ etapa: 'NOVO', em: '2026-12-17T18:30:00.000Z' }],
      janela: null,
      minutosDePreparo: 25,
      minutosDeEntrega: 15,
      entregaPor: 'MOTOBOYCITY',
      cliente: { nome: 'João Conceição', telefone: '28999998888' },
      itens: [
        {
          produtoId: 'p1',
          nome: 'Açaí Tradicional',
          tamanho: '500ml',
          escolhas: ['Leite condensado', 'Paçoca'],
          grupos: [
            { grupo: 'Frutas', opcoes: ['Morango'] },
            { grupo: 'Adicionais', opcoes: ['Leite condensado', 'Paçoca'] },
          ],
          quantidade: 1,
          unitario: 28,
          total: 25,
          promocao: { id: 'pr1', nome: 'Quinta Doce', desconto: 3, rotulo: 'Quinta Doce' },
        },
      ],
      subtotal: 25,
      taxaDeEntrega: 6,
      cupom: { codigo: 'DOCE5', desconto: 5 },
      total: 26,
      pagamento: 'DINHEIRO',
      trocoPara: 50,
      entrega: {
        rua: 'Rua São José',
        numero: '45',
        complemento: 'Apto 202',
        bairro: 'Centro',
        cidade: 'Cachoeiro de Itapemirim',
        estado: 'ES',
        cep: '29300-000',
        referencia: 'Portão verde',
      },
      observacao: 'Mandar colher descartável',
      pixDireto: null,
    },
    ...overrides,
  };
}

test('encodeCp850 codifica acentos PT-BR corretamente para CP850', () => {
  const buf = encodeCp850('Açaí São José ÇÃO');
  // ç = 0x87, í = 0xa1, ã = 0xc6, é = 0x82, Ç = 0x80, Ã = 0xc7
  assert.ok(buf.includes(0x87), 'deve conter ç em CP850 (0x87)');
  assert.ok(buf.includes(0xa1), 'deve conter í em CP850 (0xa1)');
  assert.ok(buf.includes(0xc6), 'deve conter ã em CP850 (0xc6)');
  assert.ok(buf.includes(0x82), 'deve conter é em CP850 (0x82)');
  assert.ok(buf.includes(0x80), 'deve conter Ç em CP850 (0x80)');
  assert.ok(buf.includes(0xc7), 'deve conter Ã em CP850 (0xc7)');
});

test('buildOrderReceiptBuffer gera ESC/POS com inicialização CP850, adicionais destacados, troco, bip e corte', () => {
  const buf = buildOrderReceiptBuffer(samplePayload(), '2026-12-17T18:31:00.000Z');

  // Inicia com ESC @ (0x1B 0x40) e ESC t 2 (0x1B 0x74 0x02)
  assert.deepEqual([...buf.subarray(0, 5)], [0x1b, 0x40, 0x1b, 0x74, 0x02]);

  // Contém bip ESC B 2 1 e corte GS V 66 3
  assert.ok(buf.includes(Buffer.from([0x1b, 0x42, 0x02, 0x01])), 'deve incluir comando de bip');
  assert.ok(buf.includes(Buffer.from([0x1d, 0x56, 0x42, 0x03])), 'deve incluir comando de corte');

  const ascii = buf.toString('latin1');
  assert.ok(ascii.includes('ESTE NAO E UM CUPOM FISCAL'));
  assert.ok(ascii.includes('PEDIDO #108'));
  assert.ok(ascii.includes('(DELIVERY)'));
  assert.ok(ascii.includes('ADICIONAIS:'));
  assert.ok(ascii.includes('+ LEITE CONDENSADO'));
  assert.ok(ascii.includes('Subtotal do item'));
  assert.ok(ascii.includes('Cupom DOCE5'));
  assert.ok(ascii.includes('*** ATENCAO: ENVIAR TROCO ***'));
  assert.ok(ascii.includes('LEVAR TROCO: R$ 24,00'));
  assert.ok(ascii.includes('RECEBER DO CLIENTE: R$ 50,00'));
  assert.ok(ascii.includes('(Total do pedido: R$ 26,00)'));
  assert.ok(!ascii.includes('COBRAR R$ 26,00 NA ENTREGA'));
  assert.ok(ascii.includes('Port') && ascii.includes('verde'));

  // Ordem: cliente no topo -> itens -> endereço -> pagamento embaixo
  const posCliente = ascii.indexOf('Cliente:');
  const posItens = ascii.indexOf('ITENS');
  const posEndereco = ascii.indexOf('ENDERECO DE ENTREGA');
  const posPagamento = ascii.indexOf('PAGAMENTO');
  assert.ok(posCliente > 0 && posCliente < posItens);
  assert.ok(posItens < posEndereco && posEndereco < posPagamento);
});

test('buildOrderReceiptBuffer suporta múltiplas vias e oculta bip/corte quando desativados', () => {
  const buf = buildOrderReceiptBuffer(
    samplePayload({
      copies: 2,
      autoCut: false,
      beepOnPrint: false,
      order: {
        ...samplePayload().order,
        pagamento: 'PIX_ONLINE',
        trocoPara: null,
      },
    }),
    '2026-12-17T18:31:00.000Z',
  );

  const text = buf.toString('latin1');
  assert.ok(text.includes('VIA 1 DE 2'));
  assert.ok(text.includes('VIA 2 DE 2'));
  assert.ok(text.includes('JA PAGO - NAO COBRAR'));
  assert.ok(!buf.includes(Buffer.from([0x1b, 0x42, 0x02, 0x01])), 'não deve incluir bip');
  assert.ok(!buf.includes(Buffer.from([0x1d, 0x56, 0x42, 0x03])), 'não deve incluir corte');
});

test('buildTestReceiptBuffer gera comprovante de teste válido', () => {
  const buf = buildTestReceiptBuffer({
    storeName: 'Pizzaria Teste',
    printerLabel: 'Elgin i9',
    modeLabel: 'Windows USB / Spooler RAW',
  });
  const text = buf.toString('latin1');
  assert.ok(text.includes('TESTE DE IMPRESSAO'));
  assert.ok(text.includes('Pizzaria Teste'));
  assert.ok(text.includes('Elgin i9'));
});

test('buildRemoteTestReceiptBuffer gera comprovante de teste remoto com autor e corte', () => {
  const payload: PayloadTesteImpressao = {
    documentType: 'TEST',
    storeName: 'Lá na Vita Delivery',
    copies: 1,
    autoCut: true,
    beepOnPrint: true,
    requestedAt: '2026-12-17T19:00:00.000Z',
    requestedBy: 'Gerente',
  };
  const buf = buildRemoteTestReceiptBuffer(payload, {
    printerLabel: 'EPSON TM-T20X',
    modeLabel: 'Windows USB / Spooler RAW (ESC/POS)',
    impressoEmIso: '2026-12-17T19:00:05.000Z',
  });
  const text = buf.toString('latin1');
  assert.ok(text.includes('TESTE REMOTO DE IMPRESSAO'));
  assert.ok(text.includes('EPSON TM-T20X'));
  assert.ok(text.includes('Gerente'));
  assert.ok(text.includes('PAINEL WEB CONECTADO A IMPRESSORA!'));
  assert.ok(buf.includes(Buffer.from([0x1d, 0x56, 0x42, 0x03])), 'deve cortar papel');
});

test('buildCashClosingReceiptBuffer gera fechamento de caixa 80 mm com gaveta, pagamentos e acerto de motoboys', () => {
  const payload: PayloadFechamentoCaixaImpressao = {
    documentType: 'CASH_CLOSING',
    storeName: 'Lá na Vita Delivery',
    copies: 1,
    autoCut: true,
    beepOnPrint: true,
    generatedAt: '2026-12-17T23:45:00.000Z',
    closing: {
      storeName: 'Lá na Vita Delivery',
      generatedAt: '2026-12-17T23:45:00.000Z',
      period: {
        preset: 'HOJE',
        label: 'Hoje · 17/12/2026',
        fromIso: '2026-12-17T03:00:00.000Z',
        toIso: '2026-12-17T23:45:00.000Z',
        fromLocal: '17/12/2026, 00:00',
        toLocal: '17/12/2026, 20:45',
        onlyDelivered: false,
      },
      summary: {
        validOrdersCount: 10,
        deliveredCount: 9,
        inProgressCount: 1,
        inProgressTotal: 35,
        cancelledCount: 1,
        cancelledTotal: 42,
        grossItemsSubtotal: 520,
        promotionsDiscount: 15,
        couponDiscount: 10,
        totalDiscounts: 25,
        deliveryFeesTotal: 48,
        netSalesTotal: 543,
        averageTicket: 54.3,
      },
      cash: {
        ordersCount: 3,
        expectedInDrawer: 145.5,
        ordersWithChangeCount: 2,
        totalChangeNeeded: 34.5,
        totalTendered: 180,
      },
      pixDireto: {
        confirmedCount: 2,
        confirmedTotal: 90,
        pendingCount: 1,
        pendingTotal: 35,
      },
      byPaymentGroup: [],
      byPaymentMethod: [
        { method: 'PIX_ONLINE', label: 'Pix online', group: 'PIX_ONLINE', ordersCount: 4, total: 272.5, sharePercent: 50.2 },
        { method: 'DINHEIRO', label: 'Dinheiro', group: 'DINHEIRO', ordersCount: 3, total: 145.5, sharePercent: 26.8 },
        { method: 'PIX_DIRETO', label: 'Pix direto (loja)', group: 'PIX_DIRETO', ordersCount: 3, total: 125, sharePercent: 23.0 },
      ],
      deliveries: {
        storeCourierCount: 5,
        storeCourierFees: 30,
        storeCourierOrdersTotal: 260,
        storeCourierCashToCollect: 110,
        motoboyCityCount: 3,
        motoboyCityFeesCharged: 18,
        motoboyCityRideCost: 24,
        motoboyCityNetBalance: -6,
        pickupCount: 2,
        pickupTotal: 95,
      },
      byChannel: {
        onlineCount: 8,
        onlineTotal: 460,
        manualCount: 2,
        manualTotal: 83,
      },
      inProgressOrders: [],
      cancelledOrders: [
        {
          id: 'c1',
          number: 88,
          createdAt: '2026-12-17T22:00:00.000Z',
          customerName: 'Cliente Desistiu',
          total: 42,
          paymentMethod: 'DINHEIRO',
          paymentLabel: 'Dinheiro',
          cancelledBy: 'CLIENTE',
          reason: 'Mudou de ideia',
        },
      ],
    },
  };

  const buf = buildCashClosingReceiptBuffer(payload, '2026-12-17T23:45:10.000Z');
  const text = buf.toString('latin1');
  assert.ok(text.includes('FECHAMENTO DE CAIXA'));
  assert.ok(text.includes('ESPERADO GAVETA'));
  assert.ok(text.includes('R$ 145,50'));
  assert.ok(text.includes('ACERTO DE ENTREGAS / MOTOBOYS'));
  assert.ok(text.includes('Taxas entrega (acerto)'));
  assert.ok(text.includes('R$ 30,00'));
  assert.ok(text.includes('CANCELAMENTOS (1)'));
  assert.ok(text.includes('#88 Cliente Desistiu'));
  assert.ok(buf.includes(Buffer.from([0x1d, 0x56, 0x42, 0x03])), 'deve cortar papel');
});

test('buildOrderReceiptBuffer imprime observacao especifica do item', () => {
  const base = samplePayload();
  const buf = buildOrderReceiptBuffer(
    samplePayload({
      order: {
        ...base.order,
        itens: [
          {
            ...base.order.itens[0]!,
            observacao: 'Sem cebola',
          },
        ],
      },
    }),
  );
  const text = buf.toString('latin1');
  assert.ok(text.includes('OBS: Sem cebola'));
});

test('buildOrderReceiptBuffer separa multiplos itens, exibe unitario e evita ambiguidade no troco 63/100', () => {
  const base = samplePayload();
  const buf = buildOrderReceiptBuffer(
    samplePayload({
      order: {
        ...base.order,
        total: 63,
        trocoPara: 100,
        taxaDeEntrega: 5,
        cupom: null,
        itens: [
          {
            produtoId: 'p1',
            nome: 'Marmitex',
            tamanho: 'Medio',
            escolhas: [],
            quantidade: 2,
            unitario: 20,
            total: 40,
            observacao: 'Sem cebola',
          },
          {
            produtoId: 'p2',
            nome: 'Refrigerante',
            tamanho: '2L',
            escolhas: [],
            quantidade: 1,
            unitario: 18,
            total: 18,
          },
        ],
      },
    }),
  );
  const text = buf.toString('latin1');
  assert.ok(text.includes('R$ 20,00 un'));
  assert.ok(text.includes('------------------------------------------------'));
  assert.equal((text.match(/Subtotal do item/g) ?? []).length, 2);
  assert.ok(text.includes('LEVAR TROCO: R$ 37,00'));
  assert.ok(text.includes('RECEBER DO CLIENTE: R$ 100,00'));
  assert.ok(text.includes('(Total do pedido: R$ 63,00)'));
  assert.ok(!text.includes('COBRAR R$ 63,00 NA ENTREGA'));
});

test('buildOrderReceiptHtml segue mesma ordem, separa itens e destaca troco sem ambiguidade', () => {
  const base = samplePayload();
  const html = buildOrderReceiptHtml(
    samplePayload({
      order: {
        ...base.order,
        total: 63,
        trocoPara: 100,
        taxaDeEntrega: 5,
        cupom: null,
        itens: [
          { ...base.order.itens[0]!, quantidade: 2, unitario: 29, total: 58, observacao: 'Bem passado' },
          {
            produtoId: 'p2',
            nome: 'Suco Natural',
            tamanho: null,
            escolhas: [],
            quantidade: 1,
            unitario: 5,
            total: 5,
          },
        ],
      },
    }),
  );
  assert.ok(html.includes('ESTE NÃO É UM CUPOM FISCAL'));
  assert.ok(html.includes('item + item') || html.includes('.item + .item'));
  assert.ok(html.includes('<strong>Obs.:</strong> Bem passado'));
  assert.ok(html.includes('ATENÇÃO: ENVIAR TROCO'));
  assert.ok(html.includes('LEVAR TROCO: R$'));
  assert.ok(html.includes('37,00'));
  assert.ok(html.includes('RECEBER DO CLIENTE: R$'));
  assert.ok(html.includes('100,00'));
  assert.ok(!html.includes('COBRAR R$'));
  assert.ok(html.indexOf('Cliente:') < html.indexOf('ITENS'));
  assert.ok(html.indexOf('ITENS') < html.indexOf('ENDEREÇO DE ENTREGA'));
  assert.ok(html.indexOf('ENDEREÇO DE ENTREGA') < html.indexOf('PAGAMENTO'));
});
