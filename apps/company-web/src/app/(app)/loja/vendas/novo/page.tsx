'use client';

import Link from 'next/link';
import { useMemo, useRef, useState, type FormEvent } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ApiError } from '@motoboycity/api-client';
import type { CatalogoDoPedidoAvulso, Modalidade } from '@motoboycity/types';
import {
  modalidadesAtivas,
  storeManualOrderSchema,
  type StoreManualOrderPayload,
} from '@motoboycity/validation';
import { ArrowLeft, Plus, Trash2 } from 'lucide-react';
import { AnimatePresence } from 'motion/react';
import { CustomerAutocomplete } from '@/components/customers/customer-autocomplete';
import { CadastroDaVenda } from '@/components/loja/cadastro-da-venda';
import { mensagemDoErro } from '@/components/loja/catalogo';
import { CHAVE_DAS_VENDAS, paraVenda } from '@/components/loja/vendas';
import { FolhaDoProduto, type ItemEscolhido } from '@/components/loja-online/folha-do-produto';
import { moeda, paletaDoTema } from '@/components/loja-online/paleta';
import { MovimentoDaLoja } from '@/components/loja-online/movimento';
import { Button, buttonVariants } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { companyStoreOrdersApi } from '@/lib/api-client';
import { faixaDePreco } from '@/lib/loja-mock';
import { precificarSacola } from '@/lib/loja-promocoes';
import { produtoDaVitrine } from '@/lib/loja-publica';
import { useAgora } from '@/lib/relogio';
import { session } from '@/lib/session';

type Pagamento = StoreManualOrderPayload['pagamento'];
const PAGAMENTOS: Record<Pagamento, string> = {
  DINHEIRO: 'Dinheiro',
  PIX_DIRETO: 'Pix direto',
  PIX_MAQUININHA: 'Pix na maquininha',
  CREDITO_MAQUININHA: 'Cartão de crédito',
  DEBITO_MAQUININHA: 'Cartão de débito',
};
const PALETA = paletaDoTema('CLARO');
const ENDERECO_VAZIO = {
  rua: '',
  numero: '',
  complemento: '',
  bairroId: '',
  cidade: '',
  estado: '',
  cep: '',
  referencia: '',
};
const CAMPOS_DO_ENDERECO = [
  { campo: 'rua', label: 'Rua', max: 120, obrigatorio: true },
  { campo: 'numero', label: 'Número', max: 20, obrigatorio: true },
  { campo: 'cidade', label: 'Cidade', max: 80, obrigatorio: true },
  { campo: 'estado', label: 'UF', max: 2, obrigatorio: false },
  { campo: 'cep', label: 'CEP', max: 9, obrigatorio: false },
  { campo: 'complemento', label: 'Complemento', max: 60, obrigatorio: false },
  { campo: 'referencia', label: 'Ponto de referência', max: 120, obrigatorio: false },
] as const;
const SELECT = 'h-9 w-full rounded-md border border-input bg-background px-3 text-sm';

export default function NovoPedidoAvulsoPage() {
  const token = session.getToken();
  const cardapio = useQuery({
    queryKey: [...CHAVE_DAS_VENDAS, 'manual-catalog'],
    queryFn: () => companyStoreOrdersApi.catalogoAvulso(token!),
    enabled: Boolean(token),
  });

  return (
    <div className="max-w-6xl space-y-5">
      <header>
        <Link
          href="/loja/vendas"
          className="inline-flex items-center gap-1 text-sm text-muted-foreground"
        >
          <ArrowLeft className="size-4" aria-hidden="true" /> Vendas
        </Link>
        <h1>Pedido avulso</h1>
      </header>
      {!token ? (
        <p>Faça login para lançar um pedido.</p>
      ) : cardapio.isError ? (
        <div className="space-y-2">
          <p role="alert">
            {mensagemDoErro(cardapio.error, 'Não foi possível carregar o cardápio.')}
          </p>
          <Button variant="outline" onClick={() => void cardapio.refetch()}>
            Tentar novamente
          </Button>
        </div>
      ) : cardapio.data ? (
        <FormularioAvulso token={token} cardapio={cardapio.data} />
      ) : (
        <p role="status">Carregando o cardápio…</p>
      )}
    </div>
  );
}

function FormularioAvulso({
  token,
  cardapio,
}: {
  token: string;
  cardapio: CatalogoDoPedidoAvulso;
}) {
  const { operacao, promocoes = [] } = cardapio;
  const queryClient = useQueryClient();
  const idDoPedido = useRef<string | null>(null);
  const agora = useAgora();
  const produtos = useMemo(() => cardapio.products.map(produtoDaVitrine), [cardapio.products]);
  const [busca, setBusca] = useState('');
  const [produtoId, setProdutoId] = useState<string | null>(null);
  const [itens, setItens] = useState<ItemEscolhido[]>([]);
  const [nomeCadastrado, setNomeCadastrado] = useState<string>();
  const [nome, setNome] = useState('');
  const [telefone, setTelefone] = useState('');
  const [endereco, setEndereco] = useState(ENDERECO_VAZIO);
  const modalidades = modalidadesAtivas(operacao);
  const [modalidadeEscolhida, setModalidade] = useState<Modalidade>();
  const modalidade = modalidadeEscolhida ?? modalidades[0];
  const pagamentos = operacao.pagamentos.filter((forma): forma is Pagamento =>
    Object.hasOwn(PAGAMENTOS, forma),
  );
  const [pagamentoEscolhido, setPagamento] = useState<Pagamento>();
  const pagamento = pagamentoEscolhido ?? pagamentos[0];
  const [troco, setTroco] = useState('');
  const [observacao, setObservacao] = useState('');
  const [erro, setErro] = useState<string>();
  const [totalDaApi, setTotalDaApi] = useState<number>();
  const entrega = modalidade === 'ENTREGA';
  const taxa = entrega
    ? (operacao.bairros.find((bairro) => bairro.id === endereco.bairroId)?.taxa ?? 0)
    : 0;
  const precificado = precificarSacola(itens, produtos, promocoes, agora || null);
  const total = totalDaApi ?? Math.round((precificado.subtotal + taxa) * 100) / 100;
  const selecionado = produtos.find((produto) => produto.id === produtoId);

  const criar = useMutation({
    mutationFn: (pedido: StoreManualOrderPayload) =>
      companyStoreOrdersApi.criarAvulso(token, pedido),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: CHAVE_DAS_VENDAS });
    },
    onError: (falha) => {
      if (falha instanceof ApiError && falha.body?.code === 'STORE_ORDER_TOTAL_CHANGED') {
        const dados = falha.body as { total?: unknown };
        if (typeof dados.total === 'number') setTotalDaApi(dados.total);
      }
      setErro(mensagemDoErro(falha, 'Não foi possível lançar o pedido.'));
    },
  });

  function enviar(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (criar.isPending) return;
    setErro(undefined);

    idDoPedido.current ??= window.crypto.randomUUID();
    const pedido = storeManualOrderSchema.safeParse({
      id: idDoPedido.current,
      modalidade,
      agendadoPara: null,
      itens: itens.map((item) => {
        const obsItem = item.observacao?.trim();
        return {
          produtoId: item.produtoId,
          tamanhoId: item.tamanhoId ?? null,
          escolhas: item.escolhaIds ?? [],
          quantidade: item.quantidade,
          ...(obsItem ? { observacao: obsItem } : {}),
        };
      }),
      cliente: { nome, telefone },
      entrega: entrega
        ? {
            ...endereco,
            complemento: endereco.complemento || null,
            referencia: endereco.referencia || null,
          }
        : null,
      pagamento,
      trocoPara: pagamento === 'DINHEIRO' && troco ? Number(troco.replace(',', '.')) : null,
      observacao: observacao || null,
      totalVisto: total,
    });
    if (!pedido.success) {
      setErro(pedido.error.issues[0]?.message ?? 'Confira os dados do pedido.');
      return;
    }
    criar.mutate(pedido.data);
  }

  if (criar.data) {
    const venda = criar.data;
    return (
      <Card>
        <CardContent className="space-y-4">
          <p role="status" className="font-semibold">
            Pedido #{venda.numero} lançado · {moeda(venda.total)}
          </p>
          {venda.pixDireto?.copiaECola && (
            <label className="grid gap-1 text-sm">
              Pix copia e cola
              <Input readOnly value={venda.pixDireto.copiaECola} />
            </label>
          )}
          <CadastroDaVenda venda={paraVenda(venda)} cadastrarRetirada />
          <Link href="/loja/vendas" className={buttonVariants({ variant: 'outline' })}>
            Voltar para Vendas
          </Link>
        </CardContent>
      </Card>
    );
  }

  const lista = produtos.filter((produto) =>
    produto.nome.toLowerCase().includes(busca.trim().toLowerCase()),
  );
  return (
    <>
      <form onSubmit={enviar} className="space-y-4">
        <fieldset disabled={criar.isPending} className="grid items-start gap-4 lg:grid-cols-2">
          <Card>
            <CardContent className="space-y-3">
              <h2 className="font-semibold">Cardápio</h2>
              <Input
                aria-label="Buscar no cardápio"
                placeholder="Buscar prato ou combo"
                value={busca}
                onChange={(e) => setBusca(e.target.value)}
              />
              <ul className="max-h-72 divide-y overflow-auto">
                {lista.map((produto) => (
                  <li key={produto.id} className="flex items-center justify-between gap-3 py-2">
                    <div>
                      <p className="text-sm font-medium">{produto.nome}</p>
                      <p className="text-xs text-muted-foreground">
                        {produto.esgotado ? 'Esgotado' : faixaDePreco(produto)}
                      </p>
                    </div>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      disabled={produto.esgotado || itens.length >= 50}
                      aria-label={`Adicionar ${produto.nome}`}
                      onClick={() => setProdutoId(produto.id)}
                    >
                      <Plus className="size-4" aria-hidden="true" />
                    </Button>
                  </li>
                ))}
              </ul>
              {lista.length === 0 && (
                <p className="text-sm text-muted-foreground">Nenhum produto encontrado.</p>
              )}
              {itens.length > 0 && (
                <ul aria-label="Itens do pedido" className="divide-y rounded-md border px-3">
                  {itens.map((item, indice) => (
                    <li
                      key={indice}
                      className="space-y-2 py-2.5 text-sm"
                    >
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0 flex-1">
                          <p>
                            {item.quantidade}× {item.nome}
                            {item.tamanho ? ` · ${item.tamanho}` : ''}
                          </p>
                          {item.escolhas.length > 0 && (
                            <p className="text-xs text-muted-foreground">
                              {item.escolhas.join(', ')}
                            </p>
                          )}
                        </div>
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          aria-label={`Retirar ${item.nome}`}
                          onClick={() => {
                            setItens((atuais) => atuais.filter((_, i) => i !== indice));
                            setTotalDaApi(undefined);
                          }}
                        >
                          <Trash2 className="size-4" aria-hidden="true" />
                        </Button>
                      </div>
                      <Input
                        aria-label={`Observação de ${item.nome}`}
                        placeholder="Obs. do item (ex.: sem cebola)"
                        maxLength={140}
                        value={item.observacao ?? ''}
                        onChange={(e) => {
                          const valor = e.target.value;
                          setItens((atuais) =>
                            atuais.map((atual, i) =>
                              i === indice ? { ...atual, observacao: valor } : atual,
                            ),
                          );
                        }}
                      />
                    </li>
                  ))}
                </ul>
              )}
            </CardContent>
          </Card>

          <Card>
            <CardContent className="space-y-4">
              <h2 className="font-semibold">Cliente e pedido</h2>
              <CustomerAutocomplete
                token={token}
                selectedName={nomeCadastrado}
                onSelect={(cliente, selecionado) => {
                  const salvo = selecionado ?? cliente.address;
                  setNomeCadastrado(cliente.name);
                  setNome(cliente.name);
                  setTelefone(cliente.phone);
                  setEndereco({
                    ...ENDERECO_VAZIO,
                    rua: salvo.street,
                    numero: salvo.number,
                    complemento: salvo.complement ?? '',
                    cidade: salvo.city,
                    estado: salvo.state,
                    cep: salvo.zip,
                    referencia: salvo.referenceNote ?? '',
                  });
                  setTotalDaApi(undefined);
                }}
                onClear={() => {
                  setNomeCadastrado(undefined);
                  setNome('');
                  setTelefone('');
                  setEndereco(ENDERECO_VAZIO);
                  setTotalDaApi(undefined);
                }}
              />
              <div className="grid gap-3 sm:grid-cols-2">
                <label className="grid gap-1 text-sm">
                  Nome
                  <Input
                    required
                    minLength={2}
                    maxLength={80}
                    value={nome}
                    onChange={(e) => setNome(e.target.value)}
                  />
                </label>
                <label className="grid gap-1 text-sm">
                  Telefone com DDD
                  <Input
                    required
                    inputMode="tel"
                    value={telefone}
                    onChange={(e) => setTelefone(e.target.value)}
                  />
                </label>
                <label className="grid gap-1 text-sm">
                  Como o cliente recebe
                  <select
                    className={SELECT}
                    value={modalidade ?? ''}
                    onChange={(e) => {
                      setModalidade(e.target.value as Modalidade);
                      setTotalDaApi(undefined);
                    }}
                  >
                    {modalidades.length === 0 && <option value="">Nenhuma modalidade ativa</option>}
                    {modalidades.map((modo) => (
                      <option key={modo} value={modo}>
                        {modo === 'ENTREGA' ? 'Entrega' : 'Retirada na loja'}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="grid gap-1 text-sm">
                  Pagamento
                  <select
                    className={SELECT}
                    value={pagamento ?? ''}
                    onChange={(e) => {
                      setPagamento(e.target.value as Pagamento);
                      setTroco('');
                    }}
                  >
                    {pagamentos.length === 0 && (
                      <option value="">Nenhuma forma disponível para pedido avulso</option>
                    )}
                    {pagamentos.map((forma) => (
                      <option key={forma} value={forma}>
                        {PAGAMENTOS[forma]}
                      </option>
                    ))}
                  </select>
                </label>
                {pagamento === 'DINHEIRO' && (
                  <label className="grid gap-1 text-sm">
                    Troco para (opcional)
                    <Input
                      inputMode="decimal"
                      value={troco}
                      onChange={(e) => setTroco(e.target.value)}
                    />
                  </label>
                )}
              </div>
              {entrega && (
                <fieldset className="grid gap-3 rounded-md border p-3 sm:grid-cols-2">
                  <legend className="px-1 text-sm font-medium">Endereço de entrega</legend>
                  <label className="grid gap-1 text-sm sm:col-span-2">
                    Bairro
                    <select
                      required
                      className={SELECT}
                      value={endereco.bairroId}
                      onChange={(e) => {
                        setEndereco({ ...endereco, bairroId: e.target.value });
                        setTotalDaApi(undefined);
                      }}
                    >
                      <option value="">Escolha um bairro</option>
                      {operacao.bairros.map((bairro) => (
                        <option key={bairro.id} value={bairro.id}>
                          {bairro.nome} · {moeda(bairro.taxa)}
                        </option>
                      ))}
                    </select>
                  </label>
                  {CAMPOS_DO_ENDERECO.map(({ campo, label, max, obrigatorio }) => (
                    <label key={campo} className="grid gap-1 text-sm">
                      {label}
                      <Input
                        required={obrigatorio}
                        maxLength={max}
                        value={endereco[campo]}
                        onChange={(e) => setEndereco({ ...endereco, [campo]: e.target.value })}
                      />
                    </label>
                  ))}
                </fieldset>
              )}
              <label className="grid gap-1 text-sm">
                Observações do pedido (opcional)
                <Input
                  maxLength={200}
                  placeholder="Ex.: sem cebola, tirar talheres, entregar na portaria..."
                  value={observacao}
                  onChange={(e) => setObservacao(e.target.value)}
                />
              </label>
            </CardContent>
          </Card>
        </fieldset>
        {erro && (
          <p role="alert" className="text-sm text-destructive">
            {erro}
          </p>
        )}
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border bg-card p-4">
          <span className="font-semibold">Total {moeda(total)}</span>
          <Button
            type="submit"
            disabled={criar.isPending || itens.length === 0 || !modalidade || !pagamento}
          >
            {criar.isPending
              ? 'Lançando…'
              : totalDaApi === undefined
                ? 'Lançar pedido'
                : 'Confirmar novo total'}
          </Button>
        </div>
      </form>
      <MovimentoDaLoja>
        <AnimatePresence>
          {selecionado && (
            <FolhaDoProduto
              key={selecionado.id}
              produto={selecionado}
              paleta={PALETA}
              corDeAcao="#0f766e"
              aberta
              promocoes={promocoes}
              instante={agora || null}
              jaNaSacola={itens
                .filter((item) => item.produtoId === selecionado.id)
                .reduce((soma, item) => soma + item.quantidade, 0)}
              permitirObservacao
              onFechar={() => setProdutoId(null)}
              onAdicionar={(item) => {
                setItens((atuais) => [...atuais, item]);
                setTotalDaApi(undefined);
                setProdutoId(null);
              }}
            />
          )}
        </AnimatePresence>
      </MovimentoDaLoja>
    </>
  );
}
