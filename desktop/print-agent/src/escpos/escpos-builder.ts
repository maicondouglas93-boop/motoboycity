import type { PayloadComandaImpressao, PedidoDaLoja } from '../types';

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
  const troco = order.trocoPara === null ? 0 : Math.round((order.trocoPara - order.total) * 100) / 100;

  w.init();

  // Cabeçalho
  w.align('center');
  if (totalCopies > 1) {
    w.bold(true).line(`*** VIA ${copyIndex} DE ${totalCopies} ***`).bold(false);
  }
  w.bold(true).wrapped(storeName.toUpperCase()).bold(false);
  w.size('double').bold(true).line(`PEDIDO #${order.numero}`).bold(false).size('normal');
  w.line(comoChega(order));
  w.line(`${formatDateTime(feitaEm)} (Brasília)`);
  w.bold(true).line(etapaRotulo(order.etapa, order.modalidade).toUpperCase()).bold(false);

  if (order.janela) {
    w.rule('=');
    w.bold(true)
      .wrapped(`AGENDADO: ${formatDateTime(order.janela.inicio)} a ${formatTime(order.janela.fim)}`)
      .bold(false);
  }

  // Itens
  w.align('left');
  w.rule('=');
  w.bold(true).line('ITENS').bold(false);
  w.rule('-');

  for (const item of order.itens) {
    const titulo = `${item.quantidade}x ${item.nome}${item.tamanho ? ` - ${item.tamanho}` : ''}`;
    w.bold(true).columns(titulo, moeda(item.total)).bold(false);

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
  }

  // Observação do cliente
  if (order.observacao && order.observacao.trim()) {
    w.rule('-');
    w.bold(true).line('OBSERVACAO DO CLIENTE');
    w.wrapped(order.observacao.trim()).bold(false);
  }

  // Cliente
  w.rule('-');
  w.bold(true).line('CLIENTE').bold(false);
  w.wrapped(order.cliente.nome);
  w.line(`Tel: ${order.cliente.telefone}`);

  // Endereço
  if (order.entrega) {
    w.rule('-');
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

  // Pagamento
  w.rule('-');
  w.bold(true).line('PAGAMENTO').bold(false);
  w.columns('Itens', moeda(somaDosItens));
  if (cupom) {
    w.columns(`Cupom ${cupom.codigo}`, `- ${moeda(cupom.desconto)}`);
  }
  if (taxa > 0) {
    w.columns('Taxa de entrega', moeda(taxa));
  }
  w.size('tall').bold(true).columns('TOTAL', moeda(order.total)).bold(false).size('normal');
  w.line(`Forma: ${PAYMENT_LABELS[order.pagamento] ?? order.pagamento}`);

  const destaquePagamento = pixDireto
    ? pixDireto.situacao === 'CONFIRMADO'
      ? 'PIX CONFIRMADO - NAO COBRAR'
      : 'PIX A CONFERIR (WHATSAPP) - NAO COBRAR NA ENTREGA'
    : pagoOnline
      ? 'JA PAGO - NAO COBRAR'
      : `COBRAR ${moeda(order.total)} NA ${order.modalidade === 'ENTREGA' ? 'ENTREGA' : 'RETIRADA'}`;

  w.rule('=');
  w.align('center').bold(true).wrapped(destaquePagamento).bold(false);

  if (order.trocoPara !== null) {
    const linhaTroco =
      troco > 0
        ? `TROCO PARA ${moeda(order.trocoPara)} - LEVAR ${moeda(troco)}`
        : `TROCO PARA ${moeda(order.trocoPara)}`;
    w.bold(true).wrapped(linhaTroco).bold(false);
  }
  w.rule('=');

  // Rodapé
  w.align('center');
  w.line(`IMPRESSO EM: ${formatDateTime(impressoEmIso)} (Brasilia)`);
  w.line('Pedido da loja online - Nao e documento fiscal');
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
