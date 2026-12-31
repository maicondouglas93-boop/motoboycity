import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { ComandaDaVenda } from '@/components/loja/comanda-da-venda';
import type { VendaDaLoja } from '@/lib/loja-mock';

const VENDA: VendaDaLoja = {
  numero: 1650,
  modalidade: 'ENTREGA',
  entregaPor: 'LOJA',
  etapa: 'EM_PREPARO',
  historico: [
    { etapa: 'NOVO', em: '2026-09-25T22:10:00.000Z' },
    { etapa: 'ACEITO', em: '2026-09-25T22:10:00.000Z' },
    { etapa: 'EM_PREPARO', em: '2026-09-25T22:12:00.000Z' },
  ],
  janela: null,
  minutosDePreparo: 20,
  minutosDeEntrega: 15,
  cancelamento: null,
  cliente: 'Beatriz Nunes',
  telefone: '(35) 99873-4410',
  // 36 + 22 de itens, mais 6 de taxa.
  total: 64,
  itens: [
    { nome: 'Açaí', quantidade: 2, tamanho: '500ml', escolhas: ['Morango', 'Granola'], total: 36 },
    { nome: 'X-Burger', quantidade: 1, tamanho: null, escolhas: [], total: 22 },
  ],
  pagamento: 'Dinheiro na entrega',
  trocoPara: 100,
  entrega: {
    rua: 'Rua Padre Júlio',
    numero: '58',
    complemento: 'Casa 2',
    bairro: 'Sagrada Família',
    cidade: 'Lajinha',
    estado: 'MG',
    cep: '36980-000',
    referencia: 'Portão azul',
  },
  cadastro: 'novo',
  observacao: 'Sem cebola no lanche',
  contaDoCliente: null,
};

function texto(): string {
  return screen.getByRole('article').textContent ?? '';
}

const COM_GRUPOS: VendaDaLoja = {
  ...VENDA,
  itens: [
    {
      nome: 'Açaí',
      quantidade: 1,
      tamanho: '500ml',
      escolhas: ['Leite condensado', 'Leite em pó', 'Morango', 'Banana', 'Chocolate', 'Granola'],
      grupos: [
        { grupo: 'Complementos', opcoes: ['Leite condensado', 'Leite em pó'] },
        { grupo: 'Frutas', opcoes: ['Morango', 'Banana'] },
        { grupo: 'Cobertura', opcoes: ['Chocolate'] },
        { grupo: 'Adicionais', opcoes: ['Granola'] },
      ],
      total: 22,
    },
  ],
};

describe('Comanda da venda', () => {
  it('mostra as escolhas por categoria, uma por linha, na ordem do cardápio', () => {
    render(
      <ComandaDaVenda
        venda={COM_GRUPOS}
        loja="Açaí do Centro"
        impressoEm="2026-09-25T22:15:00.000Z"
      />,
    );

    expect(texto()).toContain('1× Açaí — 500ml');
    const categorias = screen
      .getAllByText(/:$/)
      .map((elemento) => elemento.textContent)
      .filter((linha) =>
        ['Complementos:', 'Frutas:', 'Cobertura:', 'Adicionais:'].includes(linha!),
      );
    expect(categorias).toEqual(['Complementos:', 'Frutas:', 'Cobertura:', 'Adicionais:']);
    // Uma opção por linha, na ordem em que o cardápio as tem.
    const opcoes = ['Leite condensado', 'Leite em pó', 'Morango', 'Banana', 'Chocolate', 'Granola'];
    expect(
      screen
        .getAllByRole('listitem')
        .map((linha) => linha.textContent ?? '')
        .filter((linha) => opcoes.includes(linha)),
    ).toEqual(opcoes);
    // Em categorias, e não numa linha só.
    expect(texto()).not.toContain('Morango · Banana');
  });

  it('Adicionais ganha destaque, com ou sem acento e caixa, e só ele', () => {
    render(
      <ComandaDaVenda
        venda={{
          ...COM_GRUPOS,
          itens: [
            {
              ...COM_GRUPOS.itens[0]!,
              grupos: [
                { grupo: 'Frutas', opcoes: ['Morango'] },
                { grupo: 'ADICIONÁIS pagos', opcoes: ['Granola'] },
              ],
            },
          ],
        }}
        loja="Açaí do Centro"
        impressoEm="2026-09-25T22:15:00.000Z"
      />,
    );

    const destacado = screen.getByText('ADICIONÁIS pagos:').closest('div');
    const comum = screen.getByText('Frutas:').closest('div');
    expect(destacado?.className).toContain('adicionais');
    expect(comum?.className).not.toContain('adicionais');
  });

  it('leva o que a cozinha e quem entrega precisam', () => {
    render(
      <ComandaDaVenda venda={VENDA} loja="Açaí do Centro" impressoEm="2026-09-25T22:15:00.000Z" />,
    );

    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('PEDIDO #1650');
    expect(texto()).toContain('Entrega · entregador da loja');
    expect(texto()).toContain('2× Açaí — 500ml');
    expect(texto()).toContain('Morango · Granola');
    expect(texto()).toContain('Sem cebola no lanche');
    expect(texto()).toContain('Rua Padre Júlio, 58 — Casa 2');
    expect(texto()).toContain('Referência: Portão azul');
  });

  it('diz quanto levar de troco e quanto receber sem confundir com cobrar o total', () => {
    render(
      <ComandaDaVenda venda={VENDA} loja="Açaí do Centro" impressoEm="2026-09-25T22:15:00.000Z" />,
    );

    const comanda = texto();
    expect(comanda).toContain('ESTE NÃO É UM CUPOM FISCAL');
    expect(comanda).toContain('Açaí do Centro (DELIVERY)');
    expect(comanda).toContain('Taxa de entrega');
    expect(comanda).toMatch(/TOTAL\s*R\$\s*64,00/);
    expect(comanda).toContain('ATENÇÃO: ENVIAR TROCO');
    expect(comanda).toMatch(/LEVAR TROCO:\s*R\$\s*36,00/);
    expect(comanda).toMatch(/RECEBER DO CLIENTE:\s*R\$\s*100,00/);
    expect(comanda).toMatch(/\(Total do pedido:\s*R\$\s*64,00\)/);
    expect(comanda).not.toMatch(/COBRAR R\$\s*64,00 NA ENTREGA/);
  });

  it('ordena cliente e telefone no topo, itens separados, e endereço/pagamento embaixo', () => {
    render(
      <ComandaDaVenda
        venda={{ ...VENDA, total: 63, trocoPara: 100 }}
        loja="Açaí do Centro"
        impressoEm="2026-09-25T22:15:00.000Z"
      />,
    );

    const comanda = texto();
    const posCliente = comanda.indexOf('Cliente: Beatriz Nunes');
    const posTel = comanda.indexOf('Tel: (35) 99873-4410');
    const posItens = comanda.indexOf('ITENS');
    const posEndereco = comanda.indexOf('ENDEREÇO DE ENTREGA');
    const posPagamento = comanda.indexOf('PAGAMENTO');

    expect(posCliente).toBeGreaterThan(-1);
    expect(posTel).toBeGreaterThan(posCliente);
    expect(posItens).toBeGreaterThan(posTel);
    expect(posEndereco).toBeGreaterThan(posItens);
    expect(posPagamento).toBeGreaterThan(posEndereco);
    expect(comanda.match(/Subtotal do item/g)).toHaveLength(2);
    expect(comanda).toMatch(/LEVAR TROCO:\s*R\$\s*37,00/);
    expect(comanda).toMatch(/RECEBER DO CLIENTE:\s*R\$\s*100,00/);
  });

  it('dinheiro sem troco exibe cobrar o total na entrega', () => {
    render(
      <ComandaDaVenda
        venda={{ ...VENDA, trocoPara: null }}
        loja="Açaí do Centro"
        impressoEm="2026-09-25T22:15:00.000Z"
      />,
    );

    const comanda = texto();
    expect(comanda).toMatch(/COBRAR R\$\s*64,00 NA ENTREGA/);
    expect(comanda).not.toContain('ATENÇÃO: ENVIAR TROCO');
  });

  it('dinheiro com valor exato exibe cobrar total e aviso sem troco', () => {
    render(
      <ComandaDaVenda
        venda={{ ...VENDA, trocoPara: 64 }}
        loja="Açaí do Centro"
        impressoEm="2026-09-25T22:15:00.000Z"
      />,
    );

    const comanda = texto();
    expect(comanda).toMatch(/COBRAR R\$\s*64,00 NA ENTREGA/);
    expect(comanda).toContain('Sem troco (valor exato)');
    expect(comanda).not.toContain('ATENÇÃO: ENVIAR TROCO');
  });

  it('pago online: não cobrar', () => {
    render(
      <ComandaDaVenda
        venda={{
          ...VENDA,
          pagamento: 'Pix online',
          trocoPara: null,
          modalidade: 'RETIRADA',
          entregaPor: null,
          entrega: null,
        }}
        loja="Açaí do Centro"
        impressoEm="2026-09-25T22:15:00.000Z"
      />,
    );

    expect(texto()).toContain('JÁ PAGO — NÃO COBRAR');
    expect(texto()).toContain('Retirada na loja');
    expect(texto()).not.toContain('ENDEREÇO DE ENTREGA');
  });

  it('Pix direto a conferir: não cobra na porta, e avisa que o comprovante ainda não foi conferido', () => {
    render(
      <ComandaDaVenda
        venda={{
          ...VENDA,
          pagamento: 'Pix direto',
          trocoPara: null,
          pixDireto: { situacao: 'AGUARDANDO' },
        }}
        loja="Açaí do Centro"
        impressoEm="2026-09-25T22:15:00.000Z"
      />,
    );

    expect(texto()).toContain('PIX A CONFERIR (COMPROVANTE NO WHATSAPP) — NÃO COBRAR NA ENTREGA');
    expect(texto()).not.toMatch(/COBRAR R\$/);
    expect(texto()).not.toContain('JÁ PAGO');
  });

  it('Pix direto confirmado pela loja: confirmado, não cobrar', () => {
    render(
      <ComandaDaVenda
        venda={{
          ...VENDA,
          pagamento: 'Pix direto',
          trocoPara: null,
          pixDireto: { situacao: 'CONFIRMADO' },
        }}
        loja="Açaí do Centro"
        impressoEm="2026-09-25T22:15:00.000Z"
      />,
    );

    expect(texto()).toContain('PIX CONFIRMADO — NÃO COBRAR');
    expect(texto()).not.toContain('A CONFERIR');
  });
  describe('com cupom', () => {
    // 58,00 de itens, cupom de 5,80, taxa de 6,00: o cliente paga 58,20.
    const COM_CUPOM: VendaDaLoja = {
      ...VENDA,
      total: 58.2,
      cupom: { codigo: 'BEMVINDO10', desconto: 5.8 },
    };

    it('mostra o cupom entre os itens e a taxa, e a taxa continua sendo a taxa', () => {
      render(
        <ComandaDaVenda
          venda={COM_CUPOM}
          loja="Açaí do Centro"
          impressoEm="2026-09-25T22:15:00.000Z"
        />,
      );

      const comanda = texto();
      expect(comanda).toContain('Cupom BEMVINDO10');
      expect(comanda).toMatch(/Cupom BEMVINDO10\s*− R\$\s*5,80/);
      // Sem o desconto na conta, a taxa sairia como 0,20.
      expect(comanda).toMatch(/Taxa de entrega\s*R\$\s*6,00/);
      expect(comanda).toMatch(/LEVAR TROCO:\s*R\$\s*41,80/);
      expect(comanda).toMatch(/RECEBER DO CLIENTE:\s*R\$\s*100,00/);
      expect(comanda).toMatch(/\(Total do pedido:\s*R\$\s*58,20\)/);
    });

    it('sem cupom, a comanda não fala de cupom', () => {
      render(
        <ComandaDaVenda
          venda={VENDA}
          loja="Açaí do Centro"
          impressoEm="2026-09-25T22:15:00.000Z"
        />,
      );

      expect(texto()).not.toContain('Cupom');
    });
  });
});

describe('a comanda de um pedido com combo', () => {
  const COM_COMBO: VendaDaLoja = {
    ...VENDA,
    itens: [
      {
        nome: 'Combo Açaí + Suco',
        quantidade: 2,
        tamanho: null,
        escolhas: [],
        combo: [
          { nome: 'Açaí', tamanho: '500ml', quantidade: 1 },
          { nome: 'Suco', tamanho: null, quantidade: 2 },
        ],
        total: 60,
      },
      { nome: 'X-Burger', quantidade: 1, tamanho: null, escolhas: [], total: 22 },
    ],
  };

  it('lista o que cada combo leva, para a cozinha montar', () => {
    render(
      <ComandaDaVenda
        venda={COM_COMBO}
        loja="Lanches do Zé"
        impressoEm="2026-09-25T22:15:00.000Z"
      />,
    );

    const comanda = texto();
    expect(comanda).toContain('Combo Açaí + Suco');
    expect(comanda).toContain('Cada combo leva:');
    expect(comanda).toContain('1× Açaí — 500ml');
    expect(comanda).toContain('2× Suco');
  });

  it('um combo só diz "Combo leva:", e o produto comum não ganha lista nenhuma', () => {
    render(
      <ComandaDaVenda
        venda={{
          ...COM_COMBO,
          itens: [{ ...COM_COMBO.itens[0]!, quantidade: 1 }, COM_COMBO.itens[1]!],
        }}
        loja="Lanches do Zé"
        impressoEm="2026-09-25T22:15:00.000Z"
      />,
    );

    expect(texto()).toContain('Combo leva:');
    expect(texto()).not.toContain('Cada combo leva:');
    expect(screen.getAllByText(/leva:/)).toHaveLength(1);
  });

  it('exibe observação específica do item na comanda', () => {
    render(
      <ComandaDaVenda
        venda={{
          ...VENDA,
          itens: [
            {
              nome: 'X-Burger',
              quantidade: 1,
              tamanho: null,
              escolhas: [],
              observacao: 'Sem cebola e bem passado',
              total: 22,
            },
          ],
        }}
        loja="Lanches do Zé"
        impressoEm="2026-09-25T22:15:00.000Z"
      />,
    );

    expect(texto()).toContain('Obs.: Sem cebola e bem passado');
  });
});
