import { ApiError } from '@motoboycity/api-client';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import NovoPedidoAvulsoPage from '@/app/(app)/loja/vendas/novo/page';

const mocks = vi.hoisted(() => ({
  catalogoAvulso: vi.fn(),
  criarAvulso: vi.fn(),
  clientes: vi.fn(),
}));

vi.mock('@/lib/api-client', () => ({
  companyStoreOrdersApi: {
    catalogoAvulso: mocks.catalogoAvulso,
    criarAvulso: mocks.criarAvulso,
  },
  companyCustomersApi: { list: mocks.clientes },
}));

vi.mock('@/components/loja/cadastro-da-venda', () => ({
  CadastroDaVenda: ({ venda }: { venda: { cliente: string } }) => (
    <p>Opção de salvar {venda.cliente}</p>
  ),
}));

const PRODUTO = {
  id: 'lanche-1',
  name: 'X-Burger',
  categoryId: 'lanches',
  description: '',
  imageUrl: null,
  price: 12,
  sizes: [],
  optionGroups: [],
  esgotado: false,
};
const CLIENTE = {
  id: 'cliente-1',
  name: 'Ana Souza',
  phone: '33988776655',
  address: { street: 'Rua A', number: '30', city: 'Lajinha', state: 'MG', zip: '36980000' },
  addresses: [],
};

describe('Lançar pedido avulso em Vendas', () => {
  beforeEach(() => {
    window.localStorage.setItem('motoboycity.accessToken', 'token');
    vi.resetAllMocks();
    mocks.catalogoAvulso.mockResolvedValue({
      categories: [],
      products: [PRODUTO],
      promocoes: [],
      operacao: {
        retirada: { ativa: true },
        entrega: { ativa: false },
        bairros: [],
        pagamentos: ['DINHEIRO'],
      },
    });
    mocks.clientes.mockResolvedValue({ items: [CLIENTE] });
    mocks.criarAvulso.mockResolvedValue({
      id: 'pedido-1',
      numero: 42,
      modalidade: 'RETIRADA',
      cliente: { nome: CLIENTE.name, telefone: CLIENTE.phone },
      entrega: null,
      pagamento: 'DINHEIRO',
      itens: [],
      total: 12,
    });
  });

  it('reaproveita um cliente salvo, lança o pedido e oferece o cadastro após o sucesso', async () => {
    const consulta = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={consulta}>
        <NovoPedidoAvulsoPage />
      </QueryClientProvider>,
    );

    fireEvent.change(await screen.findByRole('textbox', { name: 'Pesquisar cliente cadastrado' }), {
      target: { value: 'Ana' },
    });
    fireEvent.click(await screen.findByRole('button', { name: /Ana Souza/ }));
    expect(screen.getByLabelText('Nome')).toHaveValue(CLIENTE.name);
    expect(screen.getByLabelText('Telefone com DDD')).toHaveValue(CLIENTE.phone);

    fireEvent.click(screen.getByRole('button', { name: 'Adicionar X-Burger' }));
    const detalhe = await screen.findByRole('dialog', { name: 'X-Burger' });
    fireEvent.click(within(detalhe).getByRole('button', { name: /^Adicionar/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Lançar pedido' }));

    expect(await screen.findByText(/Pedido #42 lançado/)).toBeInTheDocument();
    expect(mocks.criarAvulso).toHaveBeenCalledWith(
      'token',
      expect.objectContaining({
        id: expect.any(String),
        cliente: { nome: CLIENTE.name, telefone: CLIENTE.phone },
        modalidade: 'RETIRADA',
        entrega: null,
        totalVisto: 12,
        itens: [{ produtoId: PRODUTO.id, tamanhoId: null, escolhas: [], quantidade: 1 }],
      }),
    );
    expect(screen.getByText(`Opção de salvar ${CLIENTE.name}`)).toBeInTheDocument();
  });

  it('pede confirmação quando o servidor recalcula o total e mantém o id da tentativa', async () => {
    const novoTotal = { code: 'STORE_ORDER_TOTAL_CHANGED', message: 'O total mudou.', total: 15 };
    mocks.criarAvulso.mockRejectedValueOnce(new ApiError(409, novoTotal));
    const consulta = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={consulta}>
        <NovoPedidoAvulsoPage />
      </QueryClientProvider>,
    );
    fireEvent.change(await screen.findByLabelText('Nome'), { target: { value: CLIENTE.name } });
    fireEvent.change(screen.getByLabelText('Telefone com DDD'), {
      target: { value: CLIENTE.phone },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Adicionar X-Burger' }));
    fireEvent.click(
      within(await screen.findByRole('dialog', { name: 'X-Burger' })).getByRole('button', {
        name: /^Adicionar/,
      }),
    );
    fireEvent.click(screen.getByRole('button', { name: 'Lançar pedido' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('O total mudou.');
    fireEvent.click(screen.getByRole('button', { name: 'Confirmar novo total' }));
    expect(await screen.findByText(/Pedido #42 lançado/)).toBeInTheDocument();
    expect(mocks.criarAvulso.mock.calls[1]?.[1]).toMatchObject({
      id: mocks.criarAvulso.mock.calls[0]?.[1].id,
      totalVisto: 15,
    });
  });

  it('envia observação por item (do modal ou editada na lista) e observação geral do pedido', async () => {
    const consulta = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={consulta}>
        <NovoPedidoAvulsoPage />
      </QueryClientProvider>,
    );

    fireEvent.change(await screen.findByLabelText('Nome'), { target: { value: CLIENTE.name } });
    fireEvent.change(screen.getByLabelText('Telefone com DDD'), {
      target: { value: CLIENTE.phone },
    });

    fireEvent.click(screen.getByRole('button', { name: 'Adicionar X-Burger' }));
    const detalhe = await screen.findByRole('dialog', { name: 'X-Burger' });
    fireEvent.change(within(detalhe).getByLabelText('Observação do item'), {
      target: { value: 'sem cebola' },
    });
    fireEvent.click(within(detalhe).getByRole('button', { name: /^Adicionar/ }));

    const obsItemNaLista = screen.getByLabelText('Observação de X-Burger');
    expect(obsItemNaLista).toHaveValue('sem cebola');
    fireEvent.change(obsItemNaLista, { target: { value: 'sem cebola e sem tomate' } });

    fireEvent.change(screen.getByLabelText('Observações do pedido (opcional)'), {
      target: { value: 'enviar guardanapos' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Lançar pedido' }));

    expect(await screen.findByText(/Pedido #42 lançado/)).toBeInTheDocument();
    expect(mocks.criarAvulso).toHaveBeenCalledWith(
      'token',
      expect.objectContaining({
        observacao: 'enviar guardanapos',
        itens: [
          {
            produtoId: PRODUTO.id,
            tamanhoId: null,
            escolhas: [],
            quantidade: 1,
            observacao: 'sem cebola e sem tomate',
          },
        ],
      }),
    );
  });
});
