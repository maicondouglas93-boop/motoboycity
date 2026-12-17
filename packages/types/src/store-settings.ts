import type { StoreCategory, StoreProduct } from './store-catalog.js';
import type { DestaquePublico, PromocaoPublica } from './store-marketing.js';
import type { EnderecoDeRetirada, OperacaoPublica } from './store-operation.js';

/** O fundo da página da loja. As duas cores são medidas contra ele. */
export type StoreTheme = 'CLARO' | 'ESCURO';

/**
 * A cara da loja na página do cliente: duas cores livres, o tema e a logo. O
 * resto (o texto sobre as cores, o fundo) é calculado.
 */
export interface StoreIdentity {
  theme: StoreTheme;
  /** `#rrggbb`. Vira texto — o preço em destaque — e a faixa do topo. */
  brandColor: string;
  /** `#rrggbb`. Vira fundo de botão. */
  actionColor: string;
  logoUrl: string | null;
}

/**
 * A loja online no painel: o link, o nome que o cliente vê e a identidade.
 *
 * Antes do primeiro salvar, `slug` é nulo — a empresa ainda não tem loja
 * aberta ao público —, `suggestedSlug` sai do nome fantasia e a identidade é a
 * padrão. A sugestão não está reservada: outra loja pode ter chegado antes.
 */
export interface StoreSettings {
  slug: string | null;
  name: string;
  suggestedSlug: string;
  identity: StoreIdentity;
  /** A loja ligou os pedidos pela página. Desligado, a página é vitrine. */
  recebePedidos: boolean;
}

/** Um produto que o combo leva, como o cliente lê: pelo nome, e com o tamanho já escolhido. */
export interface ItemDoComboPublico {
  produtoId: string;
  nome: string;
  /** O tamanho fixo do combo; `null` no produto de um preço só. */
  tamanho: string | null;
  quantidade: number;
}

/** O que o combo leva, para a página mostrar e o pedido guardar. */
export interface ComboPublico {
  itens: ItemDoComboPublico[];
  /**
   * O que os itens custariam comprados separados, no preço de hoje (sem promoção). O cliente
   * economiza a diferença para o preço do combo; se não sobra nada, a página não fala em economia.
   */
  valorSeparado: number;
}

/**
 * O produto como o cliente vê: só o publicado aparece, e a data de edição não interessa. O
 * estoque exato é da loja e NÃO vai: o cliente recebe só se esgotou e, quando são poucas
 * unidades, quantas restam (`estoqueNaVitrine`, em `@motoboycity/validation`).
 *
 * O combo vai com o que leva (`combo`), pelo nome: os ids dos produtos que o compõem são da loja.
 * `esgotado` e `restam` dele saem do estoque dos produtos que ele leva.
 */
export type PublicStoreProduct = Omit<
  StoreProduct,
  'status' | 'updatedAt' | 'stock' | 'comboItems'
> & {
  /** O estoque chegou a zero: dá para ver, não dá para pedir. */
  esgotado: boolean;
  /** Restam poucas: quantas. `null`: sem controle, ou ainda há bastante. */
  restam: number | null;
  /** Só no combo. `null` no produto. */
  combo: ComboPublico | null;
};

export interface PublicStore {
  slug: string;
  name: string;
  identity: StoreIdentity;
  /** Só as seções com algo à venda, na ordem da loja. */
  categories: Pick<StoreCategory, 'id' | 'name'>[];
  /** Só o que dá para comprar, na ordem do cardápio. */
  products: PublicStoreProduct[];
  /**
   * As promoções ligadas e ainda com usos, para a página calcular o preço com as
   * mesmas regras do servidor. Ausente: nenhuma.
   */
  promocoes?: PromocaoPublica[];
  /**
   * Os destaques ligados, na ordem da loja, sem os que já acabaram. A página filtra
   * por data com a hora dela e mostra só os produtos que estão à venda. Ausente:
   * nenhum.
   */
  destaques?: DestaquePublico[];
  /** Horário, ajuste da hora, tipos de pedido, pagamento e bairros — sem os avisos. */
  operacao: OperacaoPublica;
  /** A loja ligou os pedidos pela página. Desligado, a página é vitrine. */
  recebePedidos: boolean;
  /**
   * Onde o cliente retira: o endereço que a loja escolheu, ou o da empresa — o
   * mesmo de onde o motoboy retira. `null` se nenhum dos dois existe.
   */
  enderecoDeRetirada: EnderecoDeRetirada | null;
}

/**
 * O que um link responde. O antigo continua valendo e aponta para o atual: o
 * panfleto e o QR impressos não morrem quando a loja troca de endereço.
 */
export type PublicStoreLookup =
  { kind: 'store'; store: PublicStore } | { kind: 'moved'; slug: string };
