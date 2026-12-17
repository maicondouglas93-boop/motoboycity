import type { FechamentoDeCaixaLoja } from '@motoboycity/types';
import recibo from '@/components/orders/delivery-receipt.module.css';
import estilos from './comanda-da-venda.module.css';

const dataHoraFmt = new Intl.DateTimeFormat('pt-BR', {
  dateStyle: 'short',
  timeStyle: 'short',
  timeZone: 'America/Sao_Paulo',
});

function moeda(valor: number): string {
  return valor.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
}

/**
 * Comprovante de fechamento de caixa formatado para bobina térmica de 80 mm
 * (impressão pelo navegador como alternativa direta ao agente desktop).
 */
export function ComandaFechamentoCaixa({
  fechamento,
  impressoEm,
}: {
  fechamento: FechamentoDeCaixaLoja;
  impressoEm: string;
}) {
  const { summary, cash, pixDireto, deliveries, byChannel } = fechamento;

  return (
    <article className={recibo['receipt']} aria-label="Fechamento de caixa 80 mm">
      <header className={recibo['heading']}>
        <p className={recibo['store']}>{fechamento.storeName}</p>
        <h1>FECHAMENTO DE CAIXA</h1>
        <p>{fechamento.period.label}</p>
        <p>
          De {fechamento.period.fromLocal} até {fechamento.period.toLocal}
        </p>
        {fechamento.period.onlyDelivered && (
          <p>
            <strong>Apenas pedidos entregues</strong>
          </p>
        )}
      </header>

      {(summary.inProgressCount > 0 || pixDireto.pendingCount > 0) && (
        <section className={recibo['section']}>
          <div className={estilos['adicionais']}>
            <p className={estilos['grupoNome']}>Atenção antes de fechar</p>
            {summary.inProgressCount > 0 && (
              <p>
                {summary.inProgressCount} pedido(s) em andamento ({moeda(summary.inProgressTotal)})
              </p>
            )}
            {pixDireto.pendingCount > 0 && (
              <p>
                {pixDireto.pendingCount} Pix direto a conferir ({moeda(pixDireto.pendingTotal)})
              </p>
            )}
          </div>
        </section>
      )}

      <section className={recibo['section']}>
        <h2>Resumo das vendas</h2>
        <div className={estilos['linha']}>
          <span>Pedidos válidos</span>
          <span>{summary.validOrdersCount}</span>
        </div>
        <div className={estilos['linha']}>
          <span>Entregues</span>
          <span>{summary.deliveredCount}</span>
        </div>
        {summary.inProgressCount > 0 && (
          <div className={estilos['linha']}>
            <span>Em andamento</span>
            <span>{summary.inProgressCount}</span>
          </div>
        )}
        <div className={estilos['linha']}>
          <span>Cancelados</span>
          <span>
            {summary.cancelledCount} ({moeda(summary.cancelledTotal)})
          </span>
        </div>
        <div className={estilos['linha']}>
          <span>Ticket médio</span>
          <span>{moeda(summary.averageTicket)}</span>
        </div>
        <div className={estilos['linha']}>
          <span>Subtotal bruto itens</span>
          <span>{moeda(summary.grossItemsSubtotal)}</span>
        </div>
        {summary.promotionsDiscount > 0 && (
          <div className={estilos['linha']}>
            <span>Descontos promoções</span>
            <span>− {moeda(summary.promotionsDiscount)}</span>
          </div>
        )}
        {summary.couponDiscount > 0 && (
          <div className={estilos['linha']}>
            <span>Descontos cupons</span>
            <span>− {moeda(summary.couponDiscount)}</span>
          </div>
        )}
        <div className={estilos['linha']}>
          <span>Taxas de entrega</span>
          <span>{moeda(summary.deliveryFeesTotal)}</span>
        </div>
        <div className={`${estilos['linha']} ${estilos['total']}`}>
          <span>TOTAL VENDIDO</span>
          <span>{moeda(summary.netSalesTotal)}</span>
        </div>
      </section>

      <section className={recibo['section']}>
        <h2>Dinheiro na gaveta</h2>
        <div className={`${estilos['linha']} ${estilos['total']}`}>
          <span>ESPERADO GAVETA</span>
          <span>{moeda(cash.expectedInDrawer)}</span>
        </div>
        <div className={estilos['linha']}>
          <span>Pedidos em dinheiro</span>
          <span>{cash.ordersCount}</span>
        </div>
        {cash.ordersWithChangeCount > 0 && (
          <>
            <div className={estilos['linha']}>
              <span>Pedidos com troco</span>
              <span>{cash.ordersWithChangeCount}</span>
            </div>
            <div className={estilos['linha']}>
              <span>Total troco para</span>
              <span>{moeda(cash.totalTendered)}</span>
            </div>
            <div className={estilos['linha']}>
              <span>Troco levado</span>
              <span>{moeda(cash.totalChangeNeeded)}</span>
            </div>
          </>
        )}
      </section>

      <section className={recibo['section']}>
        <h2>Por forma de pagamento</h2>
        {fechamento.byPaymentMethod.length === 0 ? (
          <p>Nenhuma venda no período.</p>
        ) : (
          fechamento.byPaymentMethod.map((item) => (
            <div key={item.method} className={estilos['linha']}>
              <span>
                {item.label} ({item.ordersCount})
              </span>
              <span>{moeda(item.total)}</span>
            </div>
          ))
        )}
        {(pixDireto.confirmedCount > 0 || pixDireto.pendingCount > 0) && (
          <>
            <div className={estilos['linha']}>
              <span>Pix direto confirmado ({pixDireto.confirmedCount})</span>
              <span>{moeda(pixDireto.confirmedTotal)}</span>
            </div>
            {pixDireto.pendingCount > 0 && (
              <div className={`${estilos['linha']} ${estilos['destaque']}`}>
                <span>Pix direto pendente ({pixDireto.pendingCount})</span>
                <span>{moeda(pixDireto.pendingTotal)}</span>
              </div>
            )}
          </>
        )}
      </section>

      <section className={recibo['section']}>
        <h2>Acerto de entregas / motoboys</h2>
        <div className={`${estilos['linha']} ${estilos['destaque']}`}>
          <span>Entregador próprio ({deliveries.storeCourierCount})</span>
          <span>{moeda(deliveries.storeCourierFees)}</span>
        </div>
        <div className={estilos['linha']}>
          <span>Dinheiro c/ entregador</span>
          <span>{moeda(deliveries.storeCourierCashToCollect)}</span>
        </div>
        <div className={estilos['linha']}>
          <span>Total dos pedidos</span>
          <span>{moeda(deliveries.storeCourierOrdersTotal)}</span>
        </div>

        {deliveries.motoboyCityCount > 0 && (
          <>
            <div className={`${estilos['linha']} ${estilos['destaque']}`}>
              <span>MOTOboyCity ({deliveries.motoboyCityCount})</span>
              <span>{moeda(deliveries.motoboyCityRideCost)}</span>
            </div>
            <div className={estilos['linha']}>
              <span>Taxas cobradas cliente</span>
              <span>{moeda(deliveries.motoboyCityFeesCharged)}</span>
            </div>
            <div className={estilos['linha']}>
              <span>Saldo de frete</span>
              <span>
                {deliveries.motoboyCityNetBalance >= 0 ? '+' : '−'}
                {moeda(Math.abs(deliveries.motoboyCityNetBalance))}
              </span>
            </div>
          </>
        )}

        {deliveries.pickupCount > 0 && (
          <div className={estilos['linha']}>
            <span>Retirada no balcão ({deliveries.pickupCount})</span>
            <span>{moeda(deliveries.pickupTotal)}</span>
          </div>
        )}
      </section>

      <section className={recibo['section']}>
        <h2>Canais de venda</h2>
        <div className={estilos['linha']}>
          <span>Loja online ({byChannel.onlineCount})</span>
          <span>{moeda(byChannel.onlineTotal)}</span>
        </div>
        <div className={estilos['linha']}>
          <span>Avulso / balcão ({byChannel.manualCount})</span>
          <span>{moeda(byChannel.manualTotal)}</span>
        </div>
      </section>

      {fechamento.cancelledOrders.length > 0 && (
        <section className={recibo['section']}>
          <h2>Cancelamentos ({fechamento.cancelledOrders.length})</h2>
          {fechamento.cancelledOrders.slice(0, 15).map((item) => (
            <div key={item.id}>
              <div className={estilos['linha']}>
                <span>
                  #{item.number} {item.customerName}
                </span>
                <span>{moeda(item.total)}</span>
              </div>
              {item.reason && <p className={estilos['escolhas']}>Motivo: {item.reason}</p>}
            </div>
          ))}
        </section>
      )}

      <footer className={recibo['footer']}>
        <p style={{ marginBottom: '3mm' }}>Conferido por: ____________________________</p>
        <p>IMPRESSO EM: {dataHoraFmt.format(new Date(impressoEm))} (Brasília)</p>
        <p>Fechamento interno · Não é documento fiscal</p>
      </footer>
    </article>
  );
}
