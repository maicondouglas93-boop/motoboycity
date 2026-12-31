import type {
  PayloadComandaImpressao,
  PayloadFechamentoCaixaImpressao,
  PayloadTesteImpressao,
  PedidoDaLoja,
} from '../types';

const COLS = 48;

const ESC = 0x1b;
const GS = 0x1d;
const LF = 0x0a;

/**
 * Tabela explícita Unicode -> CP850 (Multilingual Latin I) para acentuação
 * correta em PT-BR nas térmicas 80 mm (Elgin i8/i9, Bematech, Epson, Daruma).
 */
const CP850_MAP: Record<string, number> = {
  Ç: 0x80,
  ü: 0x81,
  é: 0x82,
  â: 0x83,
  ä: 0x84,
  à: 0x85,
  å: 0x86,
  ç: 0x87,
  ê: 0x88,
  ë: 0x89,
  è: 0x8a,
  ï: 0x8b,
  î: 0x8c,
  ì: 0x8d,
  Ä: 0x8e,
  Å: 0x8f,
  É: 0x90,
  ô: 0x93,
  ö: 0x94,
  ò: 0x95,
  û: 0x96,
  ù: 0x97,
  Ö: 0x99,
  Ü: 0x9a,
  á: 0xa0,
  í: 0xa1,
  ó: 0xa2,
  ú: 0xa3,
  ñ: 0xa4,
  Ñ: 0xa5,
  ª: 0xa6,
  º: 0xa7,
  Á: 0xb5,
  Â: 0xb6,
  À: 0xb7,
  ã: 0xc6,
  Ã: 0xc7,
  Ê: 0xd2,
  Ë: 0xd3,
  È: 0xd4,
  Í: 0xd6,
  Î: 0xd7,
  Ï: 0xd8,
  Ó: 0xe0,
  Ô: 0xe2,
  Ò: 0xe3,
  õ: 0xe4,
  Õ: 0xe5,
  Ú: 0xe9,
  Û: 0xea,
  Ù: 0xeb,
  '°': 0xf8,
  '·': 0xfa,
  '×': 0x9e,
};

const TEXT_FALLBACK_REPLACEMENTS: Array<[RegExp, string]> = [
  [/[\u2013\u2014\u2212]/g, '-'],
  [/[\u201c\u201d]/g, '"'],
  [/[\u2018\u2019]/g, "'"],
  [/\u00a0/g, ' '],
  [/\u00d7/g, 'x'],
  [/\u00b7/g, '-'],
];

const PAYMENT_LABELS: Record<PedidoDaLoja['pagamento'], string> = {
  PIX_ONLINE: 'Pix online',
  CREDITO_ONLINE: 'Cartão de crédito online',
  DEBITO_ONLINE: 'Cartão de débito online',
  PIX_DIRETO: 'Pix direto para a loja',
  DINHEIRO: 'Dinheiro',
  PIX_MAQUININHA: 'Pix na maquininha',
  CREDITO_MAQUININHA: 'Cartão de crédito na maquininha',
  DEBITO_MAQUININHA: 'Cartão de débito na maquininha',
};

const dataHoraFmt = new Intl.DateTimeFormat('pt-BR', {
  dateStyle: 'short',
  timeStyle: 'short',
  timeZone: 'America/Sao_Paulo',
});

const soHoraFmt = new Intl.DateTimeFormat('pt-BR', {
  timeStyle: 'short',
  timeZone: 'America/Sao_Paulo',
});

export function encodeCp850(text: string): Buffer {
  let clean = text;
  for (const [pattern, replacement] of TEXT_FALLBACK_REPLACEMENTS) {
    clean = clean.replace(pattern, replacement);
  }
  const bytes: number[] = [];
  for (const ch of clean) {
    const code = ch.charCodeAt(0);
    if (code >= 0x20 && code <= 0x7e) {
      bytes.push(code);
      continue;
    }
    const mapped = CP850_MAP[ch];
    if (mapped !== undefined) {
      bytes.push(mapped);
      continue;
    }
    // Fallback sem acento para caracteres fora da CP850 (ex.: emojis)
    const stripped = ch.normalize('NFD').replace(/[\u0300-\u036f]/g, '');
    for (const s of stripped) {
      const sc = s.charCodeAt(0);
      if (sc >= 0x20 && sc <= 0x7e) bytes.push(sc);
    }
  }
  return Buffer.from(bytes);
}

function moeda(valor: number): string {
  return valor
    .toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })
    .replace(/\u00a0/g, ' ');
}

function ehAdicional(grupo: string): boolean {
  return grupo
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim()
    .startsWith('adicion');
}

function etapaRotulo(etapa: string, modalidade: PedidoDaLoja['modalidade']): string {
  switch (etapa) {
    case 'NOVO':
      return 'Novo pedido';
    case 'ACEITO':
      return 'Aceito';
    case 'EM_PREPARO':
      return 'Em preparo';
    case 'PRONTO':
      return modalidade === 'RETIRADA' ? 'Pronto para retirada' : 'Pronto';
    case 'SAIU_PARA_ENTREGA':
      return 'Saiu para entrega';
    case 'ENTREGUE':
      return 'Entregue';
    case 'CANCELADO':
      return 'Cancelado';
    default:
      return etapa;
  }
}

function comoChega(order: PedidoDaLoja): string {
  if (order.modalidade === 'RETIRADA') return 'Retirada na loja';
  return order.entregaPor === 'LOJA'
    ? 'Entrega - entregador da loja'
    : 'Entrega - motoboy do MOTOboyCity';
}

function formatDateTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return dataHoraFmt.format(date);
}

function formatTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return soHoraFmt.format(date);
}

function wrapText(text: string, maxCols = COLS, indent = ''): string[] {
  const normalized = text.replace(/\r\n/g, '\n');
  const paragraphs = normalized.split('\n');
  const out: string[] = [];
  const limit = Math.max(8, maxCols - indent.length);

  for (const para of paragraphs) {
    const words = para.trim().split(/\s+/).filter(Boolean);
    if (words.length === 0) continue;
    let line = '';
    for (const word of words) {
      if (!line) {
        if (word.length <= limit) {
          line = word;
        } else {
          let rest = word;
          while (rest.length > limit) {
            out.push(`${indent}${rest.slice(0, limit)}`);
            rest = rest.slice(limit);
          }
          line = rest;
        }
      } else if (line.length + 1 + word.length <= limit) {
        line = `${line} ${word}`;
      } else {
        out.push(`${indent}${line}`);
        if (word.length <= limit) {
          line = word;
        } else {
          let rest = word;
          while (rest.length > limit) {
            out.push(`${indent}${rest.slice(0, limit)}`);
            rest = rest.slice(limit);
          }
          line = rest;
        }
      }
    }
    if (line) out.push(`${indent}${line}`);
  }
  return out;
}

class EscPosWriter {
  private readonly chunks: Buffer[] = [];

  raw(...bytes: number[]): this {
    this.chunks.push(Buffer.from(bytes));
    return this;
  }

  init(): this {
    // ESC @ (reset) + ESC t 2 (CP850)
    return this.raw(ESC, 0x40, ESC, 0x74, 0x02);
  }

  align(mode: 'left' | 'center' | 'right'): this {
    const n = mode === 'center' ? 1 : mode === 'right' ? 2 : 0;
    return this.raw(ESC, 0x61, n);
  }

  bold(on: boolean): this {
    return this.raw(ESC, 0x45, on ? 1 : 0);
  }

  invert(on: boolean): this {
    return this.raw(GS, 0x42, on ? 1 : 0);
  }

  /** Escala de fonte: normal (1x1), tall (1x2), double (2x2). */
  size(scale: 'normal' | 'tall' | 'double'): this {
    const n = scale === 'double' ? 0x11 : scale === 'tall' ? 0x01 : 0x00;
    return this.raw(GS, 0x21, n);
  }

  line(text = ''): this {
    if (text) this.chunks.push(encodeCp850(text));
    this.chunks.push(Buffer.from([LF]));
    return this;
  }

  wrapped(text: string, maxCols = COLS, indent = ''): this {
    for (const l of wrapText(text, maxCols, indent)) {
      this.line(l);
    }
    return this;
  }

  columns(left: string, right: string, maxCols = COLS): this {
    const rightClean = right.trim();
    const minGap = 1;
    const maxLeft = Math.max(8, maxCols - rightClean.length - minGap);
    const wrappedLeft = wrapText(left, maxLeft);
    if (wrappedLeft.length === 0) {
      return this.line(rightClean.padStart(maxCols));
    }
    for (let i = 0; i < wrappedLeft.length - 1; i += 1) {
      this.line(wrappedLeft[i]);
    }
    const last = wrappedLeft[wrappedLeft.length - 1];
    const gap = Math.max(1, maxCols - last.length - rightClean.length);
    return this.line(`${last}${' '.repeat(gap)}${rightClean}`);
  }

  rule(ch = '-'): this {
    return this.line(ch.repeat(COLS));
  }

  feed(lines = 3): this {
    return this.raw(ESC, 0x64, lines);
  }

  beep(): this {
    // ESC B 2 1 (2 bips curtos; padrão Elgin/Bematech/Epson)
    return this.raw(ESC, 0x42, 0x02, 0x01);
  }

  cut(): this {
    // GS V 66 3 (corte parcial com avanço de segurança)
    return this.raw(GS, 0x56, 0x42, 0x03);
  }

  toBuffer(): Buffer {
    return Buffer.concat(this.chunks);
  }
}

function writeSingleCopy(
  w: EscPosWriter,
  payload: PayloadComandaImpressao,
  impressoEmIso: string,
  copyIndex: number,
  totalCopies: number,
): void {
  const { order, storeName } = payload;
  const feitaEm = order.historico[0]?.em ?? order.criadoEm ?? impressoEmIso;
  const somaDosItens = order.itens.reduce((sum, item) => sum + item.total, 0);
  const cupom = order.cupom ?? null;
  const taxa =
    typeof order.taxaDeEntrega === 'number'
      ? order.taxaDeEntrega
      : Math.round((order.total - somaDosItens + (cupom?.desconto ?? 0)) * 100) / 100;
  const pagoOnline =
    order.pagamento === 'PIX_ONLINE' ||
    order.pagamento === 'CREDITO_ONLINE' ||
    order.pagamento === 'DEBITO_ONLINE';
  const pixDireto = order.pixDireto ?? null;
  const troco =
    order.trocoPara === null ? 0 : Math.round((order.trocoPara - order.total) * 100) / 100;
  const precisaTroco = !pagoOnline && !pixDireto && order.trocoPara !== null && troco > 0;
  const modalidadeCurta = order.modalidade === 'RETIRADA' ? 'RETIRADA' : 'DELIVERY';

  w.init();

  // Cabeçalho
  w.align('center');
  w.line('ESTE NAO E UM CUPOM FISCAL');
  if (totalCopies > 1) {
    w.bold(true).line(`*** VIA ${copyIndex} DE ${totalCopies} ***`).bold(false);
  }
  w.size('double').bold(true).line(`PEDIDO #${order.numero}`).bold(false).size('normal');
  w.line(`${formatDateTime(feitaEm)} (Brasilia)`);
  w.bold(true).wrapped(`${storeName} (${modalidadeCurta})`).bold(false);
  w.line(comoChega(order));
  w.bold(true).line(etapaRotulo(order.etapa, order.modalidade).toUpperCase()).bold(false);

  if (order.janela) {
    w.rule('=');
    w.bold(true)
      .wrapped(`AGENDADO: ${formatDateTime(order.janela.inicio)} a ${formatTime(order.janela.fim)}`)
      .bold(false);
  }

  // Cliente no topo (logo abaixo do cabeçalho, antes dos itens)
  w.align('left');
  w.rule('=');
  w.bold(true).wrapped(`Cliente: ${order.cliente.nome}`).bold(false);
  w.bold(true).line(`Tel: ${order.cliente.telefone}`).bold(false);

  // Itens bem separados visualmente
  w.rule('=');
  w.bold(true).line('ITENS').bold(false);
  w.rule('-');

  order.itens.forEach((item, index) => {
    if (index > 0) {
      w.line('');
      w.rule('-');
      w.line('');
    }

    const titulo = `${item.quantidade}x ${item.nome}${item.tamanho ? ` - ${item.tamanho}` : ''}`;
    if (item.quantidade > 1) {
      w.bold(true).columns(titulo, `${moeda(item.unitario)} un`).bold(false);
    } else {
      w.bold(true).wrapped(titulo).bold(false);
    }

    if (item.promocao) {
      w.wrapped(`PROMOCAO ${item.promocao.rotulo} (- ${moeda(item.promocao.desconto)})`, COLS, '  ');
    }

    if (item.combo && item.combo.length > 0) {
      w.line(item.quantidade > 1 ? '  Cada combo leva:' : '  Combo leva:');
      for (const comp of item.combo) {
        w.wrapped(
          `- ${comp.quantidade}x ${comp.nome}${comp.tamanho ? ` - ${comp.tamanho}` : ''}`,
          COLS,
          '    ',
        );
      }
    }

    if (item.grupos && item.grupos.length > 0) {
      for (const { grupo, opcoes } of item.grupos) {
        if (ehAdicional(grupo)) {
          w.bold(true).wrapped(`${grupo.toUpperCase()}:`, COLS, '  ');
          for (const op of opcoes) {
            w.wrapped(`+ ${op.toUpperCase()}`, COLS, '    ');
          }
          w.bold(false);
        } else {
          w.wrapped(`${grupo}: ${opcoes.join(', ')}`, COLS, '  ');
        }
      }
    } else if (item.escolhas.length > 0) {
      w.wrapped(item.escolhas.join(' - '), COLS, '  ');
    }

    if (item.observacao && item.observacao.trim()) {
      w.bold(true).wrapped(`OBS: ${item.observacao.trim()}`, COLS, '  ').bold(false);
    }

    w.columns('  Subtotal do item', moeda(item.total));
  });

  // Observação geral do pedido
  if (order.observacao && order.observacao.trim()) {
    w.rule('-');
    w.bold(true).line('OBSERVACAO DO PEDIDO');
    w.wrapped(order.observacao.trim()).bold(false);
  }

  // Endereço embaixo (após os itens, antes do pagamento)
  if (order.entrega) {
    w.rule('=');
    w.bold(true).line('ENDERECO DE ENTREGA').bold(false);
    const linha1 = `${order.entrega.rua}, ${order.entrega.numero}${
      order.entrega.complemento ? ` - ${order.entrega.complemento}` : ''
    }`;
    w.wrapped(linha1);
    w.wrapped(`${order.entrega.bairro} - ${order.entrega.cidade}/${order.entrega.estado}`);
    if (order.entrega.cep) {
      w.line(`CEP ${order.entrega.cep}`);
    }
    if (order.entrega.referencia) {
      w.bold(true).wrapped(`Referencia: ${order.entrega.referencia}`).bold(false);
    }
  }

  // Pagamento embaixo
  w.rule('=');
  w.bold(true).line('PAGAMENTO').bold(false);
  w.columns('Subtotal', moeda(somaDosItens));
  if (cupom) {
    w.columns(`Cupom ${cupom.codigo}`, `- ${moeda(cupom.desconto)}`);
  }
  if (taxa > 0) {
    w.columns('Taxa de entrega', moeda(taxa));
  }
  w.size('tall').bold(true).columns('TOTAL', moeda(order.total)).bold(false).size('normal');
  w.line(`Pagamento: ${PAYMENT_LABELS[order.pagamento] ?? order.pagamento}`);

  w.rule('=');
  w.align('center');
  if (precisaTroco) {
    w.bold(true).line('*** ATENCAO: ENVIAR TROCO ***').bold(false);
    w.size('tall').bold(true).line(`LEVAR TROCO: ${moeda(troco)}`).bold(false).size('normal');
    w.bold(true)
      .line(`RECEBER DO CLIENTE: ${moeda(order.trocoPara as number)}`)
      .bold(false);
    w.line(`(Total do pedido: ${moeda(order.total)})`);
  } else {
    const destaquePagamento = pixDireto
      ? pixDireto.situacao === 'CONFIRMADO'
        ? 'PIX CONFIRMADO - NAO COBRAR'
        : 'PIX A CONFERIR (WHATSAPP) - NAO COBRAR NA ENTREGA'
      : pagoOnline
        ? 'JA PAGO - NAO COBRAR'
        : `COBRAR ${moeda(order.total)} NA ${order.modalidade === 'ENTREGA' ? 'ENTREGA' : 'RETIRADA'}`;
    w.bold(true).wrapped(destaquePagamento).bold(false);
    if (!pagoOnline && !pixDireto && order.trocoPara !== null && troco <= 0) {
      w.line('Sem troco (valor exato)');
    }
  }
  w.rule('=');

  // Rodapé
  w.align('center');
  w.line(`IMPRESSO EM: ${formatDateTime(impressoEmIso)} (Brasilia)`);
  w.line('MOTOboyCity - Pedido da loja online');
  w.feed(4);

  if (payload.beepOnPrint && copyIndex === 1) {
    w.beep();
  }
  if (payload.autoCut) {
    w.cut();
  }
}

/** Gera o buffer ESC/POS completo (1..3 vias) de uma comanda da loja online. */
export function buildOrderReceiptBuffer(
  payload: PayloadComandaImpressao,
  impressoEmIso = new Date().toISOString(),
): Buffer {
  const totalCopies = Math.min(3, Math.max(1, Math.round(payload.copies || 1)));
  const writer = new EscPosWriter();
  for (let i = 1; i <= totalCopies; i += 1) {
    writeSingleCopy(writer, payload, impressoEmIso, i, totalCopies);
  }
  return writer.toBuffer();
}

/** Gera comanda de teste rápida para validar comunicação, acentos, bip e corte. */
export function buildTestReceiptBuffer(params: {
  storeName: string;
  printerLabel: string;
  modeLabel: string;
  impressoEmIso?: string;
}): Buffer {
  const nowIso = params.impressoEmIso ?? new Date().toISOString();
  const w = new EscPosWriter();
  w.init();
  w.align('center');
  w.size('double').bold(true).line('MOTOBOYCITY').bold(false).size('normal');
  w.bold(true).line('TESTE DE IMPRESSAO').bold(false);
  w.rule('=');
  w.align('left');
  w.wrapped(`Loja: ${params.storeName}`);
  w.wrapped(`Impressora: ${params.printerLabel}`);
  w.wrapped(`Modo: ${params.modeLabel}`);
  w.line('Acentos PT-BR: áéíóú ãõ ç ÁÉÍÓÚ ÃÕ Ç');
  w.columns('1x Açaí 500ml - Completo', 'R$ 24,90');
  w.bold(true).line('  ADICIONAIS:').line('    + LEITE CONDENSADO').bold(false);
  w.rule('-');
  w.align('center');
  w.line(`Teste em ${formatDateTime(nowIso)} (Brasilia)`);
  w.line('Impressao automatica pronta para uso!');
  w.feed(4);
  w.beep();
  w.cut();
  return w.toBuffer();
}

/** Gera comanda de teste disparada remotamente pelo painel web (/loja/impressao). */
export function buildRemoteTestReceiptBuffer(
  payload: PayloadTesteImpressao,
  params: { printerLabel: string; modeLabel: string; impressoEmIso?: string },
): Buffer {
  const nowIso = params.impressoEmIso ?? new Date().toISOString();
  const w = new EscPosWriter();
  w.init();
  w.align('center');
  w.size('double').bold(true).line('MOTOBOYCITY').bold(false).size('normal');
  w.bold(true).line('TESTE REMOTO DE IMPRESSAO').bold(false);
  w.rule('=');
  w.align('left');
  w.wrapped(`Loja: ${payload.storeName}`);
  w.wrapped(`Impressora: ${params.printerLabel}`);
  w.wrapped(`Modo: ${params.modeLabel}`);
  if (payload.requestedBy) {
    w.wrapped(`Solicitado por: ${payload.requestedBy}`);
  }
  w.line(`Enviado em: ${formatDateTime(payload.requestedAt)}`);
  w.rule('-');
  w.line('Acentos PT-BR: áéíóú ãõ ç ÁÉÍÓÚ ÃÕ Ç');
  w.columns('Teste de alinhamento', 'R$ 10,00');
  w.rule('-');
  w.align('center');
  w.line(`Impresso em ${formatDateTime(nowIso)} (Brasilia)`);
  w.bold(true).line('PAINEL WEB CONECTADO A IMPRESSORA!').bold(false);
  w.feed(4);
  if (payload.beepOnPrint) w.beep();
  if (payload.autoCut) w.cut();
  return w.toBuffer();
}

function writeCashClosingCopy(
  w: EscPosWriter,
  payload: PayloadFechamentoCaixaImpressao,
  impressoEmIso: string,
  copyIndex: number,
  totalCopies: number,
): void {
  const { closing } = payload;
  const { summary, cash, pixDireto, deliveries, byChannel } = closing;

  w.init();

  // Cabeçalho
  w.align('center');
  if (totalCopies > 1) {
    w.bold(true).line(`*** VIA ${copyIndex} DE ${totalCopies} ***`).bold(false);
  }
  w.bold(true).wrapped(closing.storeName.toUpperCase()).bold(false);
  w.size('tall').bold(true).line('FECHAMENTO DE CAIXA').bold(false).size('normal');
  w.wrapped(closing.period.label);
  w.line(`De:  ${closing.period.fromLocal}`);
  w.line(`Ate: ${closing.period.toLocal}`);
  if (closing.period.onlyDelivered) {
    w.bold(true).line('FILTRO: APENAS PEDIDOS ENTREGUES').bold(false);
  }

  // Alertas de conferência
  if (summary.inProgressCount > 0 || pixDireto.pendingCount > 0) {
    w.rule('=');
    w.bold(true).line('ATENCAO ANTES DE FECHAR:');
    w.align('left');
    if (summary.inProgressCount > 0) {
      w.wrapped(
        `- ${summary.inProgressCount} pedido(s) em andamento (${moeda(summary.inProgressTotal)})`,
      );
    }
    if (pixDireto.pendingCount > 0) {
      w.wrapped(
        `- ${pixDireto.pendingCount} Pix direto a conferir (${moeda(pixDireto.pendingTotal)})`,
      );
    }
    w.bold(false);
  }

  // Resumo geral
  w.align('left');
  w.rule('=');
  w.bold(true).line('RESUMO DAS VENDAS').bold(false);
  w.rule('-');
  w.columns('Pedidos validos', String(summary.validOrdersCount));
  w.columns('  Entregues', String(summary.deliveredCount));
  if (summary.inProgressCount > 0) {
    w.columns('  Em andamento', String(summary.inProgressCount));
  }
  w.columns('Cancelados', `${summary.cancelledCount} (${moeda(summary.cancelledTotal)})`);
  w.columns('Ticket medio', moeda(summary.averageTicket));
  w.rule('-');
  w.columns('Subtotal bruto itens', moeda(summary.grossItemsSubtotal));
  if (summary.promotionsDiscount > 0) {
    w.columns('Descontos promocoes', `- ${moeda(summary.promotionsDiscount)}`);
  }
  if (summary.couponDiscount > 0) {
    w.columns('Descontos cupons', `- ${moeda(summary.couponDiscount)}`);
  }
  w.columns('Taxas de entrega', moeda(summary.deliveryFeesTotal));
  w.size('tall')
    .bold(true)
    .columns('TOTAL VENDIDO', moeda(summary.netSalesTotal))
    .bold(false)
    .size('normal');

  // Destaque gaveta de dinheiro
  w.rule('=');
  w.bold(true).line('DINHEIRO NA GAVETA').bold(false);
  w.rule('-');
  w.columns('Pedidos em dinheiro', String(cash.ordersCount));
  w.size('tall')
    .bold(true)
    .columns('ESPERADO GAVETA', moeda(cash.expectedInDrawer))
    .bold(false)
    .size('normal');
  if (cash.ordersWithChangeCount > 0) {
    w.columns('Pedidos com troco', String(cash.ordersWithChangeCount));
    w.columns('Total troco para', moeda(cash.totalTendered));
    w.columns('Troco levado', moeda(cash.totalChangeNeeded));
  }

  // Formas de pagamento
  w.rule('=');
  w.bold(true).line('POR FORMA DE PAGAMENTO').bold(false);
  w.rule('-');
  if (closing.byPaymentMethod.length === 0) {
    w.line('Nenhuma venda no periodo.');
  } else {
    for (const item of closing.byPaymentMethod) {
      w.columns(`${item.label} (${item.ordersCount})`, moeda(item.total));
    }
  }
  if (pixDireto.confirmedCount > 0 || pixDireto.pendingCount > 0) {
    w.rule('-');
    w.columns(
      `Pix direto confirmado (${pixDireto.confirmedCount})`,
      moeda(pixDireto.confirmedTotal),
    );
    if (pixDireto.pendingCount > 0) {
      w.bold(true)
        .columns(`Pix direto pendente (${pixDireto.pendingCount})`, moeda(pixDireto.pendingTotal))
        .bold(false);
    }
  }

  // Entregas e acerto de motoboys
  w.rule('=');
  w.bold(true).line('ACERTO DE ENTREGAS / MOTOBOYS').bold(false);
  w.rule('-');
  w.bold(true).line(`Entregador proprio (${deliveries.storeCourierCount} entregas)`).bold(false);
  w.columns('  Taxas entrega (acerto)', moeda(deliveries.storeCourierFees));
  w.columns('  Dinheiro c/ entregador', moeda(deliveries.storeCourierCashToCollect));
  w.columns('  Total pedidos', moeda(deliveries.storeCourierOrdersTotal));

  if (deliveries.motoboyCityCount > 0) {
    w.rule('-');
    w.bold(true).line(`MOTOboyCity (${deliveries.motoboyCityCount} corridas)`).bold(false);
    w.columns('  Taxas cobradas cliente', moeda(deliveries.motoboyCityFeesCharged));
    w.columns('  Custo corridas', moeda(deliveries.motoboyCityRideCost));
    const sinal = deliveries.motoboyCityNetBalance >= 0 ? '+' : '-';
    w.columns('  Saldo frete', `${sinal}${moeda(Math.abs(deliveries.motoboyCityNetBalance))}`);
  }

  if (deliveries.pickupCount > 0) {
    w.rule('-');
    w.columns(`Retirada no balcao (${deliveries.pickupCount})`, moeda(deliveries.pickupTotal));
  }

  // Canais
  w.rule('-');
  w.bold(true).line('CANAIS DE VENDA').bold(false);
  w.columns(`Loja online (${byChannel.onlineCount})`, moeda(byChannel.onlineTotal));
  w.columns(`Avulso / balcao (${byChannel.manualCount})`, moeda(byChannel.manualTotal));

  // Cancelamentos
  if (closing.cancelledOrders.length > 0) {
    w.rule('=');
    w.bold(true).line(`CANCELAMENTOS (${closing.cancelledOrders.length})`).bold(false);
    w.rule('-');
    const maxList = 15;
    for (const c of closing.cancelledOrders.slice(0, maxList)) {
      w.columns(`#${c.number} ${c.customerName.slice(0, 22)}`, moeda(c.total));
      if (c.reason) {
        w.wrapped(`Motivo: ${c.reason}`, COLS, '  ');
      }
    }
    if (closing.cancelledOrders.length > maxList) {
      w.line(`... e mais ${closing.cancelledOrders.length - maxList} cancelamento(s).`);
    }
  }

  // Rodapé / assinatura
  w.rule('=');
  w.line('');
  w.line('Conferido por: _______________________________');
  w.line('');
  w.align('center');
  w.line(`IMPRESSO EM: ${formatDateTime(impressoEmIso)} (Brasilia)`);
  w.line('Fechamento interno - Nao e documento fiscal');
  w.feed(4);

  if (payload.beepOnPrint && copyIndex === 1) {
    w.beep();
  }
  if (payload.autoCut) {
    w.cut();
  }
}

/** Gera buffer ESC/POS (1..2 vias) do fechamento de caixa 80 mm. */
export function buildCashClosingReceiptBuffer(
  payload: PayloadFechamentoCaixaImpressao,
  impressoEmIso = new Date().toISOString(),
): Buffer {
  const totalCopies = Math.min(2, Math.max(1, Math.round(payload.copies || 1)));
  const writer = new EscPosWriter();
  for (let i = 1; i <= totalCopies; i += 1) {
    writeCashClosingCopy(writer, payload, impressoEmIso, i, totalCopies);
  }
  return writer.toBuffer();
}
