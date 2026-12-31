import type {
  PayloadComandaImpressao,
  PayloadFechamentoCaixaImpressao,
  PayloadTesteImpressao,
  PedidoDaLoja,
} from '../types';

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
  const troco =
    order.trocoPara === null ? 0 : Math.round((order.trocoPara - order.total) * 100) / 100;
  const precisaTroco = !pagoOnline && !pixDireto && order.trocoPara !== null && troco > 0;
  const modalidadeCurta = order.modalidade === 'RETIRADA' ? 'RETIRADA' : 'DELIVERY';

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

      const obsHtml = item.observacao?.trim()
        ? `<div class="obs-item"><strong>Obs.:</strong> ${escapeHtml(item.observacao.trim())}</div>`
        : '';

      const unitarioHtml =
        item.quantidade > 1 ? `<span class="unitario">${escapeHtml(moeda(item.unitario))} un</span>` : '';

      return `<div class="item">
        <div class="row"><strong>${item.quantidade}× ${escapeHtml(item.nome)}${
          item.tamanho ? ` — ${escapeHtml(item.tamanho)}` : ''
        }</strong>${unitarioHtml}</div>
        ${promoHtml}${comboHtml}${gruposHtml}${obsHtml}
        <div class="row subtotal-item"><span>Subtotal do item</span><span>${escapeHtml(moeda(item.total))}</span></div>
      </div>`;
    })
    .join('');

  const acaoPagamentoHtml = precisaTroco
    ? `<div class="box">
        <div class="box-title">ATENÇÃO: ENVIAR TROCO</div>
        <div class="box-big">LEVAR TROCO: ${escapeHtml(moeda(troco))}</div>
        <div>RECEBER DO CLIENTE: ${escapeHtml(moeda(order.trocoPara as number))}</div>
        <div class="box-note">(Total do pedido: ${escapeHtml(moeda(order.total))})</div>
      </div>`
    : `<div class="box">
        <div class="box-big">${escapeHtml(
          pixDireto
            ? pixDireto.situacao === 'CONFIRMADO'
              ? 'PIX CONFIRMADO — NÃO COBRAR'
              : 'PIX A CONFERIR (WHATSAPP) — NÃO COBRAR NA ENTREGA'
            : pagoOnline
              ? 'JÁ PAGO — NÃO COBRAR'
              : `COBRAR ${moeda(order.total)} NA ${order.modalidade === 'ENTREGA' ? 'ENTREGA' : 'RETIRADA'}`,
        )}</div>
        ${
          !pagoOnline && !pixDireto && order.trocoPara !== null && troco <= 0
            ? '<div class="box-note">Sem troco (valor exato)</div>'
            : ''
        }
      </div>`;

  return `<!doctype html>
<html lang="pt-BR">
<head>
<meta charset="utf-8" />
<style>
  @page { size: 80mm auto; margin: 2mm; }
  body { width: 72mm; margin: 0; font-family: Arial, Helvetica, sans-serif; font-size: 11px; color: #000; }
  .center { text-align: center; }
  .aviso { font-size: 9px; font-weight: bold; letter-spacing: 0.04em; margin-bottom: 2px; }
  h1 { font-size: 15px; margin: 3px 0; }
  h2 { font-size: 11px; margin: 8px 0 4px; border-top: 1px solid #000; padding-top: 4px; }
  .row { display: flex; justify-content: space-between; gap: 6px; }
  .cliente { border-top: 1px solid #000; margin-top: 6px; padding-top: 4px; font-size: 11px; }
  .item { margin: 0; }
  .item + .item { margin-top: 7px; padding-top: 7px; border-top: 1px dashed #000; }
  .unitario { font-size: 10px; white-space: nowrap; }
  .grupo { font-size: 10px; margin-left: 8px; }
  .obs-item { font-size: 10px; margin-left: 8px; margin-top: 2px; font-weight: bold; }
  .subtotal-item { font-size: 10px; margin-left: 8px; margin-top: 3px; font-weight: bold; }
  .adicional { font-size: 10px; margin-left: 8px; border: 1px solid #000; padding: 2px 4px; margin-top: 2px; font-weight: bold; }
  .box { border: 1.5px solid #000; padding: 5px; text-align: center; font-weight: bold; margin-top: 6px; }
  .box-title { font-size: 11px; }
  .box-big { font-size: 13px; margin: 2px 0; }
  .box-note { font-size: 10px; font-weight: normal; margin-top: 2px; }
  .total { font-size: 14px; font-weight: bold; margin-top: 4px; }
  footer { border-top: 1px dashed #000; margin-top: 8px; padding-top: 4px; text-align: center; font-size: 9px; }
</style>
</head>
<body>
  <div class="center">
    <div class="aviso">ESTE NÃO É UM CUPOM FISCAL</div>
    <h1>PEDIDO #${order.numero} — ${escapeHtml(dataHoraFmt.format(new Date(feitaEm)))}</h1>
    <div><strong>${escapeHtml(storeName)} (${modalidadeCurta})</strong></div>
    <div>${escapeHtml(
      order.modalidade === 'RETIRADA'
        ? 'Retirada na loja'
        : order.entregaPor === 'LOJA'
          ? 'Entrega · entregador da loja'
          : 'Entrega · motoboy do MOTOboyCity',
    )}</div>
  </div>
  <div class="cliente">
    <div><strong>Cliente:</strong> ${escapeHtml(order.cliente.nome)}</div>
    <div><strong>Tel:</strong> ${escapeHtml(order.cliente.telefone)}</div>
  </div>
  <h2>ITENS</h2>
  ${itensHtml}
  ${
    order.observacao?.trim()
      ? `<h2>OBSERVAÇÃO DO PEDIDO</h2><div><strong>${escapeHtml(order.observacao.trim())}</strong></div>`
      : ''
  }
  ${
    order.entrega
      ? `<h2>ENDEREÇO DE ENTREGA</h2>
         <div>${escapeHtml(order.entrega.rua)}, ${escapeHtml(order.entrega.numero)}${
           order.entrega.complemento ? ` — ${escapeHtml(order.entrega.complemento)}` : ''
         }</div>
         <div>${escapeHtml(order.entrega.bairro)} — ${escapeHtml(order.entrega.cidade)}/${escapeHtml(
           order.entrega.estado,
         )}</div>
         ${order.entrega.cep ? `<div>CEP ${escapeHtml(order.entrega.cep)}</div>` : ''}
         ${order.entrega.referencia ? `<div><strong>Referência:</strong> ${escapeHtml(order.entrega.referencia)}</div>` : ''}`
      : ''
  }
  <h2>PAGAMENTO</h2>
  <div class="row"><span>Subtotal</span><span>${escapeHtml(moeda(somaDosItens))}</span></div>
  ${
    cupom
      ? `<div class="row"><span>Cupom ${escapeHtml(cupom.codigo)}</span><span>− ${escapeHtml(
          moeda(cupom.desconto),
        )}</span></div>`
      : ''
  }
  ${taxa > 0 ? `<div class="row"><span>Taxa de entrega</span><span>${escapeHtml(moeda(taxa))}</span></div>` : ''}
  <div class="row total"><span>TOTAL</span><span>${escapeHtml(moeda(order.total))}</span></div>
  <div><strong>Pagamento:</strong> ${escapeHtml(PAYMENT_LABELS[order.pagamento] ?? order.pagamento)}</div>
  ${acaoPagamentoHtml}
  <footer>
    <div>IMPRESSO EM: ${escapeHtml(dataHoraFmt.format(new Date(impressoEmIso)))} (Brasília)</div>
    <div>MOTOboyCity · Pedido da loja online</div>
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

export function buildRemoteTestReceiptHtml(
  payload: PayloadTesteImpressao,
  printerName: string,
): string {
  return `<!doctype html>
<html lang="pt-BR"><head><meta charset="utf-8" />
<style>@page { size: 80mm auto; margin: 2mm; } body { width: 72mm; margin: 0; font-family: Arial, sans-serif; font-size: 11px; text-align: center; color: #000; }</style>
</head><body>
  <h2>MOTOBOYCITY — TESTE REMOTO</h2>
  <p><strong>${escapeHtml(payload.storeName)}</strong></p>
  <p>Impressora: ${escapeHtml(printerName)}</p>
  ${payload.requestedBy ? `<p>Solicitado por: ${escapeHtml(payload.requestedBy)}</p>` : ''}
  <p>Enviado em: ${escapeHtml(dataHoraFmt.format(new Date(payload.requestedAt)))} (Brasília)</p>
  <p><strong>Painel web conectado à impressora!</strong></p>
</body></html>`;
}

export function buildCashClosingReceiptHtml(
  payload: PayloadFechamentoCaixaImpressao,
  impressoEmIso = new Date().toISOString(),
): string {
  const { closing } = payload;
  const { summary, cash, pixDireto, deliveries, byChannel } = closing;

  const pagamentosHtml =
    closing.byPaymentMethod.length === 0
      ? '<div>Nenhuma venda no período.</div>'
      : closing.byPaymentMethod
          .map(
            (item) =>
              `<div class="row"><span>${escapeHtml(item.label)} (${item.ordersCount})</span><span>${escapeHtml(moeda(item.total))}</span></div>`,
          )
          .join('');

  const cancelamentosHtml =
    closing.cancelledOrders.length > 0
      ? `<h2>CANCELAMENTOS (${closing.cancelledOrders.length})</h2>${closing.cancelledOrders
          .slice(0, 15)
          .map(
            (c) =>
              `<div class="row"><span>#${c.number} ${escapeHtml(c.customerName)}</span><span>${escapeHtml(moeda(c.total))}</span></div>${
                c.reason ? `<div class="sub">Motivo: ${escapeHtml(c.reason)}</div>` : ''
              }`,
          )
          .join('')}`
      : '';

  return `<!doctype html>
<html lang="pt-BR">
<head>
<meta charset="utf-8" />
<style>
  @page { size: 80mm auto; margin: 2mm; }
  body { width: 72mm; margin: 0; font-family: Arial, Helvetica, sans-serif; font-size: 11px; color: #000; }
  .center { text-align: center; }
  h1 { font-size: 15px; margin: 4px 0; }
  h2 { font-size: 11px; margin: 8px 0 4px; border-top: 1px dashed #000; padding-top: 4px; }
  .row { display: flex; justify-content: space-between; gap: 6px; margin: 2px 0; }
  .sub { font-size: 9px; margin-left: 8px; }
  .box { border: 1.5px solid #000; padding: 4px; margin-top: 6px; font-weight: bold; }
  .total { font-size: 13px; font-weight: bold; margin-top: 4px; }
  footer { border-top: 1px dashed #000; margin-top: 10px; padding-top: 6px; text-align: center; font-size: 9px; }
</style>
</head>
<body>
  <div class="center">
    <div><strong>${escapeHtml(closing.storeName)}</strong></div>
    <h1>FECHAMENTO DE CAIXA</h1>
    <div>${escapeHtml(closing.period.label)}</div>
    <div>De ${escapeHtml(closing.period.fromLocal)} até ${escapeHtml(closing.period.toLocal)}</div>
    ${closing.period.onlyDelivered ? '<div><strong>Apenas pedidos entregues</strong></div>' : ''}
  </div>
  ${
    summary.inProgressCount > 0 || pixDireto.pendingCount > 0
      ? `<div class="box">
          ${summary.inProgressCount > 0 ? `<div>ATENÇÃO: ${summary.inProgressCount} pedido(s) em aberto (${escapeHtml(moeda(summary.inProgressTotal))})</div>` : ''}
          ${pixDireto.pendingCount > 0 ? `<div>ATENÇÃO: ${pixDireto.pendingCount} Pix direto a conferir (${escapeHtml(moeda(pixDireto.pendingTotal))})</div>` : ''}
         </div>`
      : ''
  }
  <h2>RESUMO DAS VENDAS</h2>
  <div class="row"><span>Pedidos válidos</span><span>${summary.validOrdersCount}</span></div>
  <div class="row"><span>Cancelados</span><span>${summary.cancelledCount} (${escapeHtml(moeda(summary.cancelledTotal))})</span></div>
  <div class="row"><span>Ticket médio</span><span>${escapeHtml(moeda(summary.averageTicket))}</span></div>
  <div class="row"><span>Subtotal bruto</span><span>${escapeHtml(moeda(summary.grossItemsSubtotal))}</span></div>
  ${summary.totalDiscounts > 0 ? `<div class="row"><span>Descontos</span><span>− ${escapeHtml(moeda(summary.totalDiscounts))}</span></div>` : ''}
  <div class="row"><span>Taxas de entrega</span><span>${escapeHtml(moeda(summary.deliveryFeesTotal))}</span></div>
  <div class="row total"><span>TOTAL VENDIDO</span><span>${escapeHtml(moeda(summary.netSalesTotal))}</span></div>

  <h2>DINHEIRO NA GAVETA</h2>
  <div class="row total"><span>ESPERADO NA GAVETA</span><span>${escapeHtml(moeda(cash.expectedInDrawer))}</span></div>
  <div class="row"><span>Pedidos em dinheiro</span><span>${cash.ordersCount}</span></div>
  ${cash.ordersWithChangeCount > 0 ? `<div class="row"><span>Troco levado (${cash.ordersWithChangeCount} ped.)</span><span>${escapeHtml(moeda(cash.totalChangeNeeded))}</span></div>` : ''}

  <h2>POR FORMA DE PAGAMENTO</h2>
  ${pagamentosHtml}

  <h2>ACERTO DE ENTREGAS</h2>
  <div class="row"><strong>Entregador próprio (${deliveries.storeCourierCount})</strong><span>${escapeHtml(moeda(deliveries.storeCourierFees))}</span></div>
  <div class="row sub"><span>Dinheiro c/ entregador</span><span>${escapeHtml(moeda(deliveries.storeCourierCashToCollect))}</span></div>
  ${
    deliveries.motoboyCityCount > 0
      ? `<div class="row"><strong>MOTOboyCity (${deliveries.motoboyCityCount})</strong><span>${escapeHtml(moeda(deliveries.motoboyCityRideCost))}</span></div>
         <div class="row sub"><span>Taxas cobradas</span><span>${escapeHtml(moeda(deliveries.motoboyCityFeesCharged))}</span></div>`
      : ''
  }
  ${deliveries.pickupCount > 0 ? `<div class="row"><span>Retirada balcão (${deliveries.pickupCount})</span><span>${escapeHtml(moeda(deliveries.pickupTotal))}</span></div>` : ''}

  <h2>CANAIS</h2>
  <div class="row"><span>Loja online (${byChannel.onlineCount})</span><span>${escapeHtml(moeda(byChannel.onlineTotal))}</span></div>
  <div class="row"><span>Avulso / balcão (${byChannel.manualCount})</span><span>${escapeHtml(moeda(byChannel.manualTotal))}</span></div>

  ${cancelamentosHtml}

  <footer>
    <div style="margin-bottom:8px;">Conferido por: ________________________</div>
    <div>IMPRESSO EM: ${escapeHtml(dataHoraFmt.format(new Date(impressoEmIso)))} (Brasília)</div>
    <div>Fechamento interno · Não é documento fiscal</div>
  </footer>
</body>
</html>`;
}
