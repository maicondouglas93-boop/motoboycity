import type { PayloadComandaImpressao, PedidoDaLoja } from '../types';

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function moeda(valor: number): string {
  return valor.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
}

function ehAdicional(grupo: string): boolean {
  return grupo
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim()
    .startsWith('adicion');
}

const dataHoraFmt = new Intl.DateTimeFormat('pt-BR', {
  dateStyle: 'short',
  timeStyle: 'short',
  timeZone: 'America/Sao_Paulo',
});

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

/**
 * Gera HTML monocromático 80 mm para impressão silenciosa pelo driver do Windows
 * (fallback quando a impressora não aceita RAW ESC/POS).
 */
export function buildOrderReceiptHtml(
  payload: PayloadComandaImpressao,
  impressoEmIso = new Date().toISOString(),
): string {
  const { order, storeName } = payload;
  const feitaEm = order.historico[0]?.em ?? order.criadoEm ?? impressoEmIso;
  const somaDosItens = order.itens.reduce((sum, item) => sum + item.total, 0);
  const cupom = order.cupom ?? null;
  const taxa = order.taxaDeEntrega ?? 0;
  const pagoOnline =
    order.pagamento === 'PIX_ONLINE' ||
    order.pagamento === 'CREDITO_ONLINE' ||
    order.pagamento === 'DEBITO_ONLINE';
  const pixDireto = order.pixDireto ?? null;
  const troco = order.trocoPara === null ? 0 : Math.round((order.trocoPara - order.total) * 100) / 100;

  const itensHtml = order.itens
    .map((item) => {
      const gruposHtml =
        item.grupos && item.grupos.length > 0
          ? item.grupos
              .map(({ grupo, opcoes }) => {
                const isAdd = ehAdicional(grupo);
                return `<div class="${isAdd ? 'adicional' : 'grupo'}"><strong>${escapeHtml(
                  isAdd ? grupo.toUpperCase() : grupo,
                )}:</strong> ${escapeHtml(isAdd ? opcoes.join(', ').toUpperCase() : opcoes.join(', '))}</div>`;
              })
              .join('')
          : item.escolhas.length > 0
            ? `<div class="grupo">${escapeHtml(item.escolhas.join(' · '))}</div>`
            : '';

      const comboHtml =
        item.combo && item.combo.length > 0
          ? `<div class="grupo"><strong>Combo leva:</strong> ${escapeHtml(
              item.combo.map((c) => `${c.quantidade}x ${c.nome}${c.tamanho ? ` - ${c.tamanho}` : ''}`).join(', '),
            )}</div>`
          : '';

      const promoHtml = item.promocao
        ? `<div class="grupo">PROMOÇÃO ${escapeHtml(item.promocao.rotulo)} (− ${escapeHtml(
            moeda(item.promocao.desconto),
          )})</div>`
        : '';

      return `<div class="item">
        <div class="row"><strong>${item.quantidade}× ${escapeHtml(item.nome)}${
          item.tamanho ? ` — ${escapeHtml(item.tamanho)}` : ''
        }</strong><span>${escapeHtml(moeda(item.total))}</span></div>
        ${promoHtml}${comboHtml}${gruposHtml}
      </div>`;
    })
    .join('');

  const destaque = pixDireto
    ? pixDireto.situacao === 'CONFIRMADO'
      ? 'PIX CONFIRMADO — NÃO COBRAR'
      : 'PIX A CONFERIR (WHATSAPP) — NÃO COBRAR NA ENTREGA'
    : pagoOnline
      ? 'JÁ PAGO — NÃO COBRAR'
      : `COBRAR ${moeda(order.total)} NA ${order.modalidade === 'ENTREGA' ? 'ENTREGA' : 'RETIRADA'}`;

  return `<!doctype html>
<html lang="pt-BR">
<head>
<meta charset="utf-8" />
<style>
  @page { size: 80mm auto; margin: 2mm; }
  body { width: 72mm; margin: 0; font-family: Arial, Helvetica, sans-serif; font-size: 11px; color: #000; }
  .center { text-align: center; }
  h1 { font-size: 18px; margin: 4px 0; }
  h2 { font-size: 11px; margin: 8px 0 4px; border-top: 1px dashed #000; padding-top: 4px; }
  .row { display: flex; justify-content: space-between; gap: 6px; }
  .item { margin-bottom: 5px; }
  .grupo { font-size: 10px; margin-left: 8px; }
  .adicional { font-size: 10px; margin-left: 8px; border: 1px solid #000; padding: 2px 4px; margin-top: 2px; font-weight: bold; }
  .box { border: 1.5px solid #000; padding: 4px; text-align: center; font-weight: bold; margin-top: 6px; }
  .total { font-size: 14px; font-weight: bold; margin-top: 4px; }
  footer { border-top: 1px dashed #000; margin-top: 8px; padding-top: 4px; text-align: center; font-size: 9px; }
</style>
</head>
<body>
  <div class="center">
    <div><strong>${escapeHtml(storeName)}</strong></div>
    <h1>PEDIDO #${order.numero}</h1>
    <div>${escapeHtml(
      order.modalidade === 'RETIRADA'
        ? 'Retirada na loja'
        : order.entregaPor === 'LOJA'
          ? 'Entrega · entregador da loja'
          : 'Entrega · motoboy do MOTOboyCity',
    )}</div>
    <div>${escapeHtml(dataHoraFmt.format(new Date(feitaEm)))} (Brasília)</div>
  </div>
  <h2>ITENS</h2>
  ${itensHtml}
  ${
    order.observacao?.trim()
      ? `<h2>OBSERVAÇÃO DO CLIENTE</h2><div><strong>${escapeHtml(order.observacao.trim())}</strong></div>`
      : ''
  }
  <h2>CLIENTE</h2>
  <div>${escapeHtml(order.cliente.nome)} · ${escapeHtml(order.cliente.telefone)}</div>
  ${
    order.entrega
      ? `<h2>ENDEREÇO DE ENTREGA</h2>
         <div>${escapeHtml(order.entrega.rua)}, ${escapeHtml(order.entrega.numero)}${
           order.entrega.complemento ? ` — ${escapeHtml(order.entrega.complemento)}` : ''
         }</div>
         <div>${escapeHtml(order.entrega.bairro)} — ${escapeHtml(order.entrega.cidade)}/${escapeHtml(
           order.entrega.estado,
         )}</div>
         ${order.entrega.referencia ? `<div><strong>Ref.:</strong> ${escapeHtml(order.entrega.referencia)}</div>` : ''}`
      : ''
  }
  <h2>PAGAMENTO</h2>
  <div class="row"><span>Itens</span><span>${escapeHtml(moeda(somaDosItens))}</span></div>
  ${
    cupom
      ? `<div class="row"><span>Cupom ${escapeHtml(cupom.codigo)}</span><span>− ${escapeHtml(
          moeda(cupom.desconto),
        )}</span></div>`
      : ''
  }
  ${taxa > 0 ? `<div class="row"><span>Taxa de entrega</span><span>${escapeHtml(moeda(taxa))}</span></div>` : ''}
  <div class="row total"><span>TOTAL</span><span>${escapeHtml(moeda(order.total))}</span></div>
  <div>${escapeHtml(PAYMENT_LABELS[order.pagamento] ?? order.pagamento)}</div>
  <div class="box">${escapeHtml(destaque)}</div>
  ${
    order.trocoPara !== null
      ? `<div class="box">TROCO PARA ${escapeHtml(moeda(order.trocoPara))}${
          troco > 0 ? ` — LEVAR ${escapeHtml(moeda(troco))}` : ''
        }</div>`
      : ''
  }
  <footer>
    <div>IMPRESSO EM: ${escapeHtml(dataHoraFmt.format(new Date(impressoEmIso)))} (Brasília)</div>
    <div>Pedido da loja online · Não é documento fiscal</div>
  </footer>
</body>
</html>`;
}

export function buildTestReceiptHtml(storeName: string, printerName: string): string {
  return `<!doctype html>
<html lang="pt-BR"><head><meta charset="utf-8" />
<style>@page { size: 80mm auto; margin: 2mm; } body { width: 72mm; margin: 0; font-family: Arial, sans-serif; font-size: 11px; text-align: center; }</style>
</head><body>
  <h2>MOTOBOYCITY — TESTE</h2>
  <p><strong>${escapeHtml(storeName)}</strong></p>
  <p>Impressora: ${escapeHtml(printerName)}</p>
  <p>Modo: Driver Windows (silencioso)</p>
  <p>${escapeHtml(dataHoraFmt.format(new Date()))} (Brasília)</p>
</body></html>`;
}
