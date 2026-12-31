import recibo from '@/components/orders/delivery-receipt.module.css';
import type { VendaDaLoja } from '@/lib/loja-mock';

/**
 * O que a comanda usa da venda: tudo, menos o cadastro do cliente — e, no Pix
 * direto, se a loja já conferiu o comprovante.
 */
type VendaNaComanda = Omit<VendaDaLoja, 'cadastro'> & {
  pixDireto?: { situacao: 'AGUARDANDO' | 'CONFIRMADO' } | null;
};
import { etapaParaALoja } from '@/lib/loja-pedido';
import estilos from './comanda-da-venda.module.css';

/**
 * A comanda de uma venda da loja online, para a bobina de 80 mm.
 *
 * Usa o mesmo estilo do cupom de entrega (`delivery-receipt.module.css`), que
 * já foi acertado na Elgin i8/i9: um cupom novo com medidas próprias seria
 * outra rodada de testes na impressora.
 *
 * Diferente do cupom de entrega, esta leva os valores: é o papel que vai com o
 * pedido, e quem entrega precisa saber quanto cobrar e quanto de troco levar.
 */

const dataHora = new Intl.DateTimeFormat('pt-BR', {
  dateStyle: 'short',
  timeStyle: 'short',
  timeZone: 'America/Sao_Paulo',
});
const soHora = new Intl.DateTimeFormat('pt-BR', {
  timeStyle: 'short',
  timeZone: 'America/Sao_Paulo',
});

function moeda(valor: number): string {
  return valor.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
}

/**
 * "Adicionais" é o que o cliente pagou a mais, e o que a cozinha mais esquece:
 * o grupo ganha caixa e negrito na comanda. Vale pelo nome do grupo, sem
 * acento nem caixa, e por "Adicional" também — a loja escreve como quiser.
 */
function ehAdicional(grupo: string): boolean {
  return grupo
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim()
    .startsWith('adicion');
}

function comoChega(venda: VendaNaComanda): string {
  if (venda.modalidade === 'RETIRADA') return 'Retirada na loja';
  return venda.entregaPor === 'LOJA'
    ? 'Entrega · entregador da loja'
    : 'Entrega · motoboy do MOTOboyCity';
}

export function ComandaDaVenda({
  venda,
  loja,
  impressoEm,
}: {
  venda: VendaNaComanda;
  loja: string;
  impressoEm: string;
}) {
  const feitaEm = venda.historico[0]?.em ?? impressoEm;
  const somaDosItens = venda.itens.reduce((soma, item) => soma + item.total, 0);
  const cupom = venda.cupom ?? null;
  // A venda guarda o total; o que passa da soma dos itens, com o cupom já descontado, é
  // a taxa de entrega.
  const taxa = Math.round((venda.total - somaDosItens + (cupom?.desconto ?? 0)) * 100) / 100;
  // O mesmo critério da tela de Vendas: na integração, a forma de pagamento
  // chega como código, e não como texto.
  const pagoOnline = venda.pagamento.toLowerCase().includes('online');
  const troco =
    venda.trocoPara === null ? 0 : Math.round((venda.trocoPara - venda.total) * 100) / 100;
  const pixDireto = venda.pixDireto ?? null;
  const precisaTroco = !pagoOnline && !pixDireto && venda.trocoPara !== null && troco > 0;
  const modalidadeCurta = venda.modalidade === 'RETIRADA' ? 'RETIRADA' : 'DELIVERY';

  return (
    <article className={recibo['receipt']} aria-label={`Comanda do pedido #${venda.numero}`}>
      <header className={recibo['heading']}>
        <p className={estilos['avisoTopo']}>ESTE NÃO É UM CUPOM FISCAL</p>
        <h1>
          PEDIDO #{venda.numero} — {dataHora.format(new Date(feitaEm))}
        </h1>
        <p className={recibo['store']}>
          {loja} ({modalidadeCurta})
        </p>
        <p>{comoChega(venda)}</p>
        <p>
          <strong>{etapaParaALoja(venda.etapa, venda.modalidade)}</strong>
        </p>
      </header>

      {venda.janela && (
        <p className={estilos['destaque']}>
          AGENDADO: {dataHora.format(new Date(venda.janela.inicio))} a{' '}
          {soHora.format(new Date(venda.janela.fim))}
        </p>
      )}

      <section className={recibo['section']}>
        <p className={estilos['clienteLinha']}>
          <strong>Cliente:</strong> {venda.cliente}
        </p>
        <p className={estilos['clienteLinha']}>
          <strong>Tel:</strong> {venda.telefone}
        </p>
      </section>

      <section className={recibo['section']}>
        <h2>ITENS</h2>
        <ul className={estilos['itens']}>
          {venda.itens.map((item, indice) => {
            const mostrarUnitario = item.quantidade > 1 && !item.promocao;
            const unitario = mostrarUnitario
              ? Math.round((item.total / item.quantidade) * 100) / 100
              : null;

            return (
              <li key={`${indice}-${item.nome}`}>
                <p className={estilos['linha']}>
                  <span>
                    <strong>{item.quantidade}×</strong> <strong>{item.nome}</strong>
                    {item.tamanho && ` — ${item.tamanho}`}
                  </span>
                  {unitario !== null && (
                    <span className={estilos['unitario']}>{moeda(unitario)} un</span>
                  )}
                </p>
                {item.promocao && (
                  <p className={estilos['escolhas']}>
                    PROMOÇÃO {item.promocao.rotulo} (− {moeda(item.promocao.desconto)})
                  </p>
                )}
                {item.combo && item.combo.length > 0 && (
                  <div className={estilos['grupo']}>
                    <p className={estilos['grupoNome']}>
                      {item.quantidade > 1 ? 'Cada combo leva:' : 'Combo leva:'}
                    </p>
                    <ul className={estilos['opcoes']}>
                      {item.combo.map((componente, posicao) => (
                        <li key={`${posicao}-${componente.nome}`}>
                          {componente.quantidade}× {componente.nome}
                          {componente.tamanho && ` — ${componente.tamanho}`}
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
                {item.grupos && item.grupos.length > 0 ? (
                  <div className={estilos['grupos']}>
                    {item.grupos.map(({ grupo, opcoes }) => (
                      <div
                        key={grupo}
                        className={estilos[ehAdicional(grupo) ? 'adicionais' : 'grupo']}
                      >
                        <p className={estilos['grupoNome']}>{grupo}:</p>
                        <ul className={estilos['opcoes']}>
                          {opcoes.map((opcao) => (
                            <li key={opcao}>{opcao}</li>
                          ))}
                        </ul>
                      </div>
                    ))}
                  </div>
                ) : (
                  item.escolhas.length > 0 && (
                    <p className={estilos['escolhas']}>{item.escolhas.join(' · ')}</p>
                  )
                )}
                {item.observacao?.trim() && (
                  <p className={estilos['obsItem']}>
                    <strong>Obs.:</strong> {item.observacao.trim()}
                  </p>
                )}
                <p className={`${estilos['linha']} ${estilos['subtotalItem']}`}>
                  <span>Subtotal do item</span>
                  <span>{moeda(item.total)}</span>
                </p>
              </li>
            );
          })}
        </ul>
      </section>

      {venda.observacao?.trim() && (
        <section className={recibo['section']}>
          <h2>OBSERVAÇÃO DO PEDIDO</h2>
          <p className={recibo['notes']}>{venda.observacao}</p>
        </section>
      )}

      {venda.entrega && (
        <section className={recibo['section']}>
          <h2>ENDEREÇO DE ENTREGA</h2>
          <p>
            {venda.entrega.rua}, {venda.entrega.numero}
            {venda.entrega.complemento && ` — ${venda.entrega.complemento}`}
          </p>
          <p>
            {venda.entrega.bairro} — {venda.entrega.cidade}/{venda.entrega.estado}
          </p>
          {venda.entrega.cep && <p>CEP {venda.entrega.cep}</p>}
          {venda.entrega.referencia && (
            <p>
              <strong>Referência:</strong> {venda.entrega.referencia}
            </p>
          )}
        </section>
      )}

      <section className={recibo['section']}>
        <h2>PAGAMENTO</h2>
        <p className={estilos['linha']}>
          <span>Subtotal</span>
          <span>{moeda(somaDosItens)}</span>
        </p>
        {cupom && (
          <p className={estilos['linha']}>
            <span>Cupom {cupom.codigo}</span>
            <span>− {moeda(cupom.desconto)}</span>
          </p>
        )}
        {taxa > 0 && (
          <p className={estilos['linha']}>
            <span>Taxa de entrega</span>
            <span>{moeda(taxa)}</span>
          </p>
        )}
        <p className={`${estilos['linha']} ${estilos['total']}`}>
          <span>TOTAL</span>
          <span>{moeda(venda.total)}</span>
        </p>
        <p className={estilos['pagamentoLinha']}>
          <strong>Pagamento:</strong> {venda.pagamento}
        </p>

        {precisaTroco ? (
          <div className={estilos['caixaAcao']}>
            <p className={estilos['caixaTitulo']}>ATENÇÃO: ENVIAR TROCO</p>
            <p className={estilos['caixaDestaque']}>LEVAR TROCO: {moeda(troco)}</p>
            <p className={estilos['caixaLinha']}>
              RECEBER DO CLIENTE: {moeda(venda.trocoPara as number)}
            </p>
            <p className={estilos['caixaNota']}>(Total do pedido: {moeda(venda.total)})</p>
          </div>
        ) : (
          <div className={estilos['caixaAcao']}>
            <p className={estilos['caixaDestaque']}>
              {pixDireto
                ? pixDireto.situacao === 'CONFIRMADO'
                  ? 'PIX CONFIRMADO — NÃO COBRAR'
                  : 'PIX A CONFERIR (COMPROVANTE NO WHATSAPP) — NÃO COBRAR NA ENTREGA'
                : pagoOnline
                  ? 'JÁ PAGO — NÃO COBRAR'
                  : `COBRAR ${moeda(venda.total)} NA ${venda.modalidade === 'ENTREGA' ? 'ENTREGA' : 'RETIRADA'}`}
            </p>
            {!pagoOnline && !pixDireto && venda.trocoPara !== null && troco <= 0 && (
              <p className={estilos['caixaNota']}>Sem troco (valor exato)</p>
            )}
          </div>
        )}
      </section>

      <footer className={recibo['footer']}>
        <p>IMPRESSO EM: {dataHora.format(new Date(impressoEm))} (Brasília)</p>
        <p>MOTOboyCity · Pedido da loja online</p>
      </footer>
    </article>
  );
}
