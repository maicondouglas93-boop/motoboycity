# Arquitetura — MOTOboyCity

> Como o sistema é organizado e por quê. Descreve o estado **atual**; quando
> mudar, este arquivo muda junto.
>
> Para o que está valendo em produção hoje, veja `agent-handoff.md`. Para o
> histórico de cada recorte, `changelog.md`. Para decisões de negócio,
> `business-rules.md`.

## 1. O mapa

Monorepo PNPM/Turborepo com quatro aplicações e três pacotes compartilhados.

| Onde | O quê |
|---|---|
| `apps/api` | NestJS, Prisma/PostgreSQL, Redis/BullMQ, Socket.IO |
| `apps/company-web` | painel da empresa (Next.js) |
| `apps/admin-web` | painel administrativo (Next.js) |
| `apps/driver-app` | aplicativo do motoboy (React Native CLI) |
| `packages/validation` | schemas Zod — a fronteira de entrada — e as regras da loja online que a página e a API aplicam iguais |
| `packages/types` | formatos de resposta e payload |
| `packages/api-client` | chamadas HTTP tipadas, usadas pelos três clientes |
| `desktop/print-agent` | programa Windows de bandeja (**MOTOboyCity Impressão**, Electron + ESC/POS, fora do `pnpm-workspace.yaml`) para impressão automática da loja online |

### Impressão automática da loja online

Cada loja pode imprimir automaticamente os pedidos de `store_orders` (pela página pública e pedidos avulsos lançados no painel) em sua própria impressora térmica 80 mm, mesmo com o navegador fechado.

O programa Windows toca dois bipes quando recebe `store-print:order-arrived` na sala autenticada de impressão da empresa. O ID do pedido evita repetir o aviso. Comanda, teste remoto e fechamento de caixa continuam sendo recebidos como trabalhos de impressão.

- **Banco (migration aditiva `20261217123000_store_auto_printing`):** tabelas `store_print_settings` (1:1 por empresa: `enabled`, `trigger` `AO_CHEGAR`|`AO_ACEITAR`, `copies` `1..3`, `autoCut`, `beepOnPrint`), `store_print_agents` (chave exclusiva `mbc_prt_<prefixo>_<segredo>` salva apenas em `keyPrefix` + hash `SHA-256`, `status`, telemetria `lastSeenAt`/`printerName`/`printerMode`/`appVersion`) e `store_print_jobs` (fila persistente por `companyId` com `@@unique([companyId, idempotencyKey])`, snapshot `PayloadComandaImpressao` em JSONB, `status` `PENDING`/`CLAIMED`/`PRINTED`/`FAILED`/`EXPIRED` e lease de 90 s para recuperação).
- **Backend (`apps/api/src/company/store-printing/`):**
  - Painel da empresa (`JwtAuthGuard` + `CompanyOnlyGuard`): `GET /company/store/printing`, `PUT /company/store/printing/config`, `POST/DELETE /company/store/printing/agent/token` e `POST /company/store/orders/:id/print` (reimpressão/envio manual).
  - Programa Windows (`StorePrintAgentGuard`, `X-Print-Agent-Key` ou `Bearer`): `GET /print-agent/v1/me`, `POST /print-agent/v1/heartbeat`, `GET /print-agent/v1/jobs/pending`, `POST /print-agent/v1/jobs/:id/claim`, `POST /print-agent/v1/jobs/:id/ack` e `POST /print-agent/v1/jobs/:id/fail`.
  - **Tempo real (`RealtimeGateway`):** o programa conecta via Socket.IO enviando `printAgentKey` no handshake, entra apenas na sala `store-print:{companyId}` e recebe `store-print:job` instantaneamente; revogar ou rotacionar a chave derruba imediatamente o socket antigo.
  - **Gatilhos em `StoreOrdersService`:** `registrarPedido` (checkout público e pedidos avulsos não-online) e `mudar` (confirmação de pagamento `AGUARDANDO_PAGAMENTO -> NOVO|ACEITO` e aceite `NOVO -> ACEITO`) chamam `enqueueAutomaticForOrder` de forma não-bloqueante; pedidos em `AGUARDANDO_PAGAMENTO` nunca imprimem e qualquer transição para `CANCELADO` expira jobs ainda `PENDING`.
- **Painel (`apps/company-web`):** tela `/loja/impressao` (status online/offline, configuração de gatilho/vias/corte/bip, geração de chave exibida uma única vez, revogação e histórico com reimpressão) e botão rápido **Imprimir na impressora** em `/loja/vendas` quando há agente pareado.
- **Programa Windows (`desktop/print-agent`):** aplicativo Electron de bandeja isolado do workspace PNPM (para não impactar builds do Render/Vercel), com gerador ESC/POS CP850 para 80 mm (48 colunas), envio direto via `winspool.drv` RAW (`koffi`), envio direto TCP/IP porta 9100, fallback silencioso via driver Windows, armazenamento da chave com Windows DPAPI (`safeStorage`), inicialização com o Windows e instalador NSIS (`MOTOboyCity-Impressao-Setup-1.0.0.exe`). Runbook em `docs/runbooks/store-auto-printing.md`.

### Dashboard analítico da loja online

Painel comercial e operacional exclusivo da loja online em `/loja/dashboard` (nova rota padrão ao abrir `/loja`, aberta sem senha adicional para membros autenticados da empresa), complementar a `/relatorios/*` (que mede logística/corridas `Delivery`).

- **Índice aditivo (`20261217140000_store_orders_company_created_at_idx`):** `store_orders_companyId_createdAt_idx` em `store_orders(companyId, createdAt)` para leitura eficiente de janelas de até 366 dias.
- **Backend (`apps/api/src/company/store-dashboard/`):** `GET /company/store/dashboard` e `GET /company/store/dashboard/export` (`JwtAuthGuard` + `CompanyOnlyGuard`), agregando em centavos inteiros e no fuso `America/Sao_Paulo` com comparativo justo contra o período anterior equivalente: pulso ao vivo (`liveNow`), 6 KPIs executivos, série temporal (`HOUR`/`DAY`/`WEEK`), demanda por dia da semana × turno, curva ABC de produtos/itens sem venda/categorias/adicionais, cupons/promoções, formas de pagamento, modalidade/agendamento, principais bairros, tempos reais da cozinha (mediana `P50`, média e `% no prazo` via `StoreOrder.history`), top clientes e exportação CSV UTF-8 BOM sanitizada contra formula injection.
- **Painel (`apps/company-web`):** `/loja/dashboard` + `loading.tsx`, com filtros de período/canal/modalidade na URL, gráficos SVG responsivos aderentes a `docs/design-system.md` e orientação direta para cadastro quando o cardápio ainda está vazio.

### Impressão operacional da empresa

`/pedidos/[id]/imprimir` fica no grupo `(print)` do Company Web, com `AuthGate`,
sem a shell `(app)` e sem menus na bobina. `DeliveryPrintView` reconsulta perfil
e `deliveries.operations` filtrado por ID antes de `window.print()`;
`DeliveryReceipt` renderiza o cupom térmico com 72 mm úteis e CSS de impressão.
Reutiliza o escopo de empresa da API e o snapshot de destinatário/endereço do
pedido. Não usa `detail` (que pode persistir enriquecimento de endereço GPS),
não cria endpoint/schema e não imprime produtos/valores/troco. Guia e limites
de validação em `runbooks/company-order-printing.md`.

### Link da loja online

`store_settings` (1:1 com a empresa: o link atual, o nome e a identidade
visual — tema, as duas cores e a logo) e `store_slugs`
(todo link que a loja já usou, com a loja como dona — a chave é o próprio
endereço). Trocar de link não libera o antigo: ele continua da loja e leva ao
atual, e nenhuma outra loja pode pegá-lo. O link atual referencia `store_slugs`
com `NO ACTION`, para a exclusão da empresa levar os dois em cascata.

Módulo `company/store-settings`: `GET /company/store/settings` e os `PUT`
`link` e `identity` e `PUT`/`DELETE` `logo` no painel — a identidade exige o
link, e a cor que some contra o fundo é recusada pela régua de contraste de
`packages/validation` (`problemasDasCores`), a mesma que o painel usa para
avisar —, e `GET /public/stores/:slug` aberto, sem login, só para empresa
ativa — devolve a loja com o cardápio vendável (`publicCatalog`, do serviço do
catálogo) e a operação sem os avisos (`publicOperation`), ou
`{ kind: 'moved' }` para link antigo. `PUT accepts-orders` liga e desliga os
pedidos pela página (`acceptsOrders`, desligado por padrão), e a loja pública
diz se recebe (`recebePedidos`) e de onde se retira. No `company-web`, a página
`/pedir/[slug]` é de servidor e decide entre demonstração, loja que recebe
pedido, vitrine, redirecionamento e "não encontrada" (`lib/loja-publica.ts`).

### Operação da loja online

Como a loja funciona: horário, ajuste da hora (aberta, fechada ou pausada
agora), tipos de pedido, avisos, formas de pagamento e bairros atendidos (com a
taxa de cada um). `store_operations`, 1:1 com a empresa, com um
JSONB por bloco — o formato é o `OperacaoDaLoja` de `@motoboycity/types`, o
mesmo que as telas editam.

**Pix direto** (`PIX_DIRETO`): forma de pagamento sem gateway, com a chave da loja em
`store_operations.pixDirect` (JSONB, `PixDiretoDaLoja`; coluna aditiva, migration
`20260929170000_loja_pix_direto`). Fica FORA de `FORMAS_DE_PAGAMENTO_ONLINE` de
propósito — "online" é o que passa pelo Asaas — e não convive com `PIX_ONLINE`
(`storePaymentsSchema`). A chave (que pode ser o CPF de quem vende) **não** vai à
página pública (`OperacaoPublica` a omite; a forma só é oferecida se há chave); o
cliente a recebe dentro do código do Pix do PRÓPRIO pedido. O código é um BR Code
estático com valor (`gerarPixCopiaECola`, em `packages/validation/src/company/pix-direto.ts`,
conferido contra o exemplo do manual do Banco Central) montado em `checkout`, com o número do
pedido, e gravado em `store_orders.pixPayload`. A confirmação é a loja tocando em
"Confirmar Pix recebido" (`POST /company/store/orders/:id/confirm-pix`), que grava
`paidAt`; `paymentStatus` fica nulo, então nada do Asaas (estorno, varredura, webhook)
toca esses pedidos. Para o cliente, `PedidoDaLoja.pixDireto` traz o código (só enquanto
aguarda) e o WhatsApp da loja; para a loja, só a situação. Módulo `company/store-operation`: `GET
/company/store/operation` e um `PUT` por bloco (`schedule`, `status`,
`order-types`, `notifications`, `payments`, `delivery-areas`), cada um validado
pelo schema do bloco em
`packages/validation` e gravando só a sua coluna — duas abas mexendo em blocos
diferentes não se desfazem. A linha nasce na primeira gravação, com os padrões
nos outros blocos; sem ela, a leitura responde a semana fechada. O começo do
ajuste é a hora do servidor, e fim no passado é recusado (400,
`STORE_STATUS_ENDED`). Forma de pagamento online é recusada e tirada do que a
página recebe enquanto a loja não tem conta Asaas. A regra de "aberta agora"
mora em `packages/validation` (`store-schedule.rules.ts`, no fuso
`America/Sao_Paulo`): a página mostra com ela, e o servidor decide de novo com
ela no checkout.

### Catálogo da loja online

O cardápio que a empresa vende na própria página de pedidos. Tabelas `store_*`
(categoria, produto, tamanho, grupo de escolhas, escolha), todas com
`companyId` direto ou pelo produto; módulo `company/store-catalog` com as rotas
`/company/store/*`, atrás de `JwtAuthGuard` + `CompanyOnlyGuard`, e o escopo da
empresa resolvido pelo vínculo ativo, como nos demais módulos da empresa.

- **Ordem é lista.** O banco guarda `position`, mas o contrato não o expõe:
  quem reordena manda a lista inteira, o servidor confere que ela é exatamente a
  atual e renumera numa transação. Lista desatualizada responde 409
  (`STORE_CATALOG_STALE`).
- **Os itens do produto têm id estável.** A edição recebe tamanhos, grupos e
  escolhas com o `id` dos que ficam; o que falta na lista é apagado, o que vem
  sem `id` é criado. Id de outro produto — ou escolha trocando de grupo — é
  formulário desatualizado (409, `STORE_PRODUCT_STALE`).
- **Publicado é comprável.** `storeProductIssues`, em `packages/validation`,
  decide o que impede vender; o servidor recusa publicar com pendência (400,
  `STORE_PRODUCT_NOT_PUBLISHABLE`). O painel usa a mesma função para avisar
  antes; só a página do cliente, ainda de exemplo, usa a cópia de
  `loja-mock.ts`.
- **Categoria com produto não sai** (409, `STORE_CATEGORY_NOT_EMPTY`), com
  `ON DELETE RESTRICT` no banco como segunda defesa.
- **Pausa de categoria.** `PUT /company/store/categories/:id/availability`
  recebe `{ paused: boolean }` e grava somente `store_categories.paused`. O
  catálogo do painel inclui esse campo; o público filtra as categorias
  pausadas antes de avaliar os produtos e os combos. O checkout usa o mesmo
  catálogo público e recusa itens indisponíveis de sacolas abertas.
- **A foto é do servidor.** Sobe por `PUT products/:id/image` (arquivo, até
  5 MB), passa pela checagem de bytes de `media/supported-image.ts` — a mesma
  do avatar — e vai para o ImageKit. O produto guarda o endereço e o
  `imageExternalFileId`, que nunca sai da API; a troca só acontece se a foto
  ainda for a que foi lida, e a que saiu é apagada lá depois de gravado. O
  salvar do produto não aceita endereço de foto.
- **No painel** (`app/(app)/loja/produtos/*`), as quatro telas dividem uma
  consulta só do catálogo inteiro (`useCatalogo`, em
  `components/loja/catalogo.ts`). Organizar muda a tela antes da resposta e
  grava numa fila serial (`scope` do TanStack Query), para a ordem dos cliques
  ser a ordem no servidor; a última gravação da fila relê o catálogo.

### Pedido da loja online

`store_orders`: o pedido que o cliente faz na página da loja, com número
sequencial por empresa (`@@unique([companyId, number])`), a etapa
(`StoreOrderStage`), o histórico de etapas, os itens e o endereço em JSONB (no
formato de `PedidoDaLoja`, de `@motoboycity/types`; cada item guarda as escolhas
soltas (`escolhas`) e agrupadas como no cardápio (`grupos`, opcional: falta nos
pedidos feitos antes de existir), os valores em `Decimal` e
o uid do Firebase do cliente (`customerAuthId`). Não é `Delivery`: quando o
MOTOboyCity entrega, a corrida nasce dele no aceite (`deliveryId`, 1:1),
agendada para quando o pedido fica pronto, pela mesma criação do painel
(`DeliveriesService.createFromStoreOrder`). "Pronto" libera a corrida
agendada; cancelar o pedido a cancela (`cancelFromStoreOrder`, só antes de um
motoboy aceitar) e tira o job da hora marcada. A corrida nasce e é ligada ao
pedido em passos separados do cancelamento, então os dois lados se conferem
depois de gravar (`recolherCorridaDoCancelado`, no fim de `chamarCorrida` e de
`cancelar`): o pedido cancelado nunca fica com corrida agendada. Se o Google não
acha o endereço digitado (`GoogleMapsService.localizar`: nada, ou só a região) ou não
acha caminho até ele (`GoogleMapsNoRouteError`), `createFromStoreOrder` cria a corrida
avulsa (`destinationKnownAtCreation: false`) com o endereço em `referenceAddress`: um
DROPOFF sem coordenada, que o motoboy lê, e cujo lat/lng recebe o ponto do GPS na
entrega (`gravarPontoCapturado`, sem um segundo DROPOFF). Sem preço na criação. O pedido acompanha a corrida na leitura — coletada, saiu;
entregue, entregue —, e o que der errado com ela vira `rideIssue`, o aviso de
Vendas, sem desfazer a etapa do pedido.

Módulo `company/store-orders`, dois controllers:

- **Cliente** — `POST` e `GET /public/stores/:slug/orders`, atrás do
  `ClienteDaLojaGuard`: token do Firebase Authentication (Google) conferido pelo
  `firebase-admin` com o `FIREBASE_PROJECT_ID` do push. Não é o JWT do sistema;
  o cliente da loja não é usuário. Sem o projeto configurado, 503.
- **Loja** — `GET /company/store/orders`, `PUT :id/stage`, `POST :id/cancel` e
  `POST :id/call-motoboycity`, atrás de `JwtAuthGuard` + `CompanyOnlyGuard`.
  `GET manual-catalog` traz os itens negociáveis e a operação da empresa,
  e `POST manual` lança um pedido avulso pelo mesmo cálculo e transação
  de estoque do checkout. O id escolhido pelo painel identifica a tentativa
  e torna a repetição segura. O pedido avulso usa `customerAuthId` vazio,
  fora das contas Firebase, e aparece só no painel. O cadastro opcional
  usa a agenda de clientes existente.

O checkout refaz no servidor tudo o que a página conferiu, com as regras de
`packages/validation` (`store-schedule.rules.ts`, `store-order.rules.ts`,
`store-operation.rules.ts` e o `storeCheckoutSchema`), e recusa com 409
`STORE_ORDER_TOTAL_CHANGED` se o total não for o que o cliente viu. A etapa
muda por atualização condicional ao `updatedAt` lido, e o NOVO que passou do
prazo de aceite é cancelado pela varredura de minuto (fila BullMQ
`store-orders`, `StoreOrdersScheduler`), que também leva o pedido à etapa que a
corrida alcançou; a leitura faz o mesmo. Quem faz a mudança avisa, pelo Web
Aparência: `docs/design-system.md`. Push (`StoreOrderNotificationsService` → `WebPushService`): a loja e o cliente,
nos aparelhos inscritos em `web_push_subscriptions`, conforme as escolhas de
Notificações. O pago online (Pix) nasce `AGUARDANDO_PAGAMENTO`, com a cobrança
na conta Asaas da própria loja (`company/store-asaas`: a chave dela cifrada em
`store_asaas_accounts`, e um webhook por conta em
`/integrations/asaas/stores/:empresa/webhook`); pago, entra como novo ou
aceito; cancelado depois de pago, é estornado pela mesma conta. No
`company-web`, Vendas (`components/loja/vendas.ts`) consulta a fila a cada 10 s
e os pedidos do cliente (`components/loja-online/pedidos-do-cliente.ts`), a
cada 20 s.

### Promoções da loja online

`store_promotions` (enums `StorePromotionType` e `StorePromotionTarget`): a promoção da
empresa, presa a um produto ou a uma seção (`productId` / `categoryId`, com cascata), com
datas (`startDate`/`endDate`, texto `AAAA-MM-DD`), horário (`startTime`/`endTime`), dias da
semana (`weekdays`), `maxUses` e `usedCount`. Migration aditiva
`20260929190000_marketing_promocoes` (validada em banco descartável: aplica, fica igual
ao schema, desfaz e reaplica).

**Uma regra só, no pacote compartilhado.** `packages/validation/src/company/store-pricing.rules.ts`
faz toda a conta, em centavos inteiros: `promocaoVigente`, `descontoDaPromocao`,
`aplicarPromocoes` (o carrinho: agrupa as unidades do mesmo produto e tamanho, escolhe a
promoção que mais desconta e reparte o desconto do grupo pelas linhas sem perder
centavo) e `ofertaDoProduto` (o "De / Por" da vitrine). O servidor e as telas
(`apps/company-web/src/lib/loja-promocoes.ts`, que só traduz sacola e cardápio para essa
regra) chamam o mesmo código; é por isso que o total que a página mostra bate com o do
servidor. Antes de a página conhecer a hora (hidratação) ela mostra preço cheio.

Módulo `company/store-marketing`: `StoreMarketingService` e o controller
`company/store/marketing/promotions` (listar, criar, editar, ligar/desligar, duplicar e
apagar), atrás de `JwtAuthGuard` + `CompanyOnlyGuard`. Toda rota resolve a empresa pelo
login e filtra por ela; o `id` da URL é sempre procurado junto da empresa
(`updateMany`/`deleteMany` com `companyId` na condição), e a de outra loja responde 404
`STORE_PROMOTION_NOT_FOUND`. Produto ou seção de outra empresa como alvo: 409
`STORE_PROMOTION_TARGET_NOT_FOUND`, a mesma resposta de um id que não existe. A página
pública (`PublicStore.promocoes`, de `StoreSettingsService.publicStore`) recebe só as
ligadas e não esgotadas, sem usos, limite nem datas de criação.

No pedido (`StoreOrdersService.checkout`), `precificar` devolve base e adicionais de cada
linha, `aplicarPromocoes` desconta, e `gravarComNumero` conta o uso da promoção na mesma
transação do pedido; `mudar` devolve o uso quando o pedido vai a `CANCELADO`.

No `company-web`, o painel fica em `/loja/marketing` (visão geral) e
`/loja/marketing/promocoes` (lista, `nova` e `[id]/editar`), com
`components/loja/marketing.ts` (consulta e a situação em português) e
`formulario-de-promocao.tsx`. O cardápio (`loja-publica.tsx`), a folha do produto, a
sacola, o checkout, "Meus pedidos", Vendas e a comanda mostram o desconto.

### Cupons da loja online

`store_coupons` (enum `StoreCouponType`) e `store_coupon_redemptions`, mais `couponCode` e
`couponDiscount` em `store_orders`. Migration aditiva `20260929210000_marketing_cupons`
(validada em banco descartável: aplica, fica igual ao schema, desfaz e reaplica). O código é
único por empresa (`@@unique([companyId, code])`); `productIds` e `categoryIds` são listas
de ids sem chave estrangeira, de propósito (apagar o produto não apaga o cupom). O registro de
uso (`orderId` único) nasce na transação do pedido e some no cancelamento: é dele que sai
"quantas vezes ESTE cliente usou".

**A conta é do pacote compartilhado**, como a das promoções: `store-coupon.rules.ts` em
`packages/validation` (`aplicarCupom`, `datasDoCupom`, `mensagemDoCupom`,
`normalizarCodigoDoCupom`) recebe as linhas que `aplicarPromocoes` devolveu e desconta só das
que não têm promoção (ou de todas, no cupom que liga `valeEmPromocao`). O servidor e a página
(`cupomNaSacola`, em `loja-promocoes.ts`) chamam o mesmo código. `store-coupon.schema.ts` valida
o cupom que a loja cadastra; `storeCouponQuoteSchema` e o campo `cupom` do `storeCheckoutSchema`
valem no lado do cliente.

Módulo `company/store-marketing`: `StoreCouponsService` e o controller
`company/store/marketing/coupons` (listar, criar, editar, ligar, duplicar, apagar), com o
mesmo isolamento das promoções (empresa pelo login; `updateMany`/`deleteMany` com `companyId`;
o cupom de outra loja responde 404 `STORE_COUPON_NOT_FOUND`; produto ou seção de outra empresa
no alcance, 409 `STORE_COUPON_TARGET_NOT_FOUND`; código repetido, 409
`STORE_COUPON_CODE_TAKEN`). `paraOPedido` procura o cupom por (empresa, código) e confere o
que é do cupom e deste cliente: ligado, datas, limite total e limite por cliente.

No cliente, `GET /public/stores/:slug/orders/coupons` (a lista "Cupons" do checkout, com
`ClienteDaLojaGuard` e 30 por minuto) devolve os cupons que a loja marcou para aparecer
(`showInCheckout`, coluna `store_coupons.showInCheckout`, padrão `false` no banco: o cupom de
antes dela era secreto) e que ainda valem para ESTE cliente — `StoreCouponsService.disponiveis`:
ligados, nas datas, com uso e dentro do limite por cliente (uma contagem agrupada dos registros
de uso, só quando algum cupom tem esse limite), até 12, o mais novo primeiro. Cada item é
`CupomDisponivel`: as regras e o último dia, sem usos nem limites.
`POST /public/stores/:slug/orders/coupon` ("aplicar cupom", com `ClienteDaLojaGuard` e 10 por
minuto) devolve as regras do cupom e o desconto de agora, sem gravar; a página recalcula o
desconto a cada mudança da sacola. `StoreOrdersService.checkout` refaz tudo: a
sacola sai de `precificarSacola` (a mesma da conferência), o cupom passa por `conferirCupom`
antes do total visto, e `gravarComNumero` conta o uso na transação (`UPDATE` condicional, que
trava a linha; a contagem por cliente vem depois dele) e cria o registro de uso. `mudar`
devolve o uso ao ir a `CANCELADO` (`devolverUsoDoCupom`, que só devolve se apagou o registro).

No `company-web`: `/loja/marketing/cupons` (lista, `nova`, `[id]/editar`), `formulario-de-cupom.tsx`
e, no checkout, `cupom-do-checkout.tsx` (a lista de cartões, `CartoesDeCupom`, cada um avaliado
com `aplicarCupom` sobre `sacola.regra`, e a digitação do código). Os textos do cupom
(`descricaoDoCupom`, `condicoesDoCupom`) moram em `lib/loja-cupons.ts`, para o painel e o cliente
lerem os mesmos. "Meus pedidos", Vendas e a comanda mostram o cupom; a comanda tira o cupom da
conta da taxa.

### Destaques da loja online

`store_highlights`: o destaque da empresa, com o título, as datas (`startDate`/`endDate`, texto
`AAAA-MM-DD`), `position` (a ordem entre os destaques, com buracos permitidos) e `productIds`,
a lista de ids dos produtos NA ORDEM em que aparecem (a lista do Postgres preserva a ordem).
`productIds` não tem chave estrangeira, de propósito: apagar o produto não apaga o destaque.
Migration aditiva `20260929230000_marketing_destaques` (validada em banco descartável: aplica,
fica igual ao schema, desfaz e reaplica).

O que a página mostra é decidido no pacote compartilhado: `store-highlight.rules.ts` em
`packages/validation` (`destaquesDaVitrine`: datas com a hora da tela, só os produtos à venda,
sem repetir, e o destaque vazio some; `destaqueVigente`; os limites). `store-highlight.schema.ts`
valida o destaque que a loja cadastra e a ordem (`storeHighlightOrderSchema`).

Módulo `company/store-marketing`: `StoreHighlightsService` e o controller
`company/store/marketing/highlights` (listar, criar, editar, ligar, duplicar, apagar e
`PUT order`), com o mesmo isolamento das promoções e dos cupons: a empresa vem do login, o `id`
da URL é sempre procurado junto dela (`updateMany`/`deleteMany` com `companyId`), e o destaque
de outra loja responde 404 `STORE_HIGHLIGHT_NOT_FOUND`. Produto de outra empresa: 409
`STORE_HIGHLIGHT_PRODUCT_NOT_FOUND`, igual ao id que não existe; passar de 10 destaques: 409
`STORE_HIGHLIGHT_LIMIT`. `reorderHighlights` exige os ids de TODOS os destaques da loja (nem a
mais nem a menos) e grava as posições numa transação; senão, 409
`STORE_HIGHLIGHT_ORDER_STALE`. `destaquesPublicos` entra em `StoreSettingsService.publicStore`
(`PublicStore.destaques`): os ligados, na ordem da loja, sem os que já acabaram.

No `company-web`: `/loja/marketing/destaques` (lista com subir e descer, `nova`,
`[id]/editar`), `formulario-de-destaque.tsx` e, no cardápio, `destaques-da-vitrine.tsx` (uma
fileira de cartões que rola de lado por destaque, e o chip "Destaques" na barra de categorias).
As gravações de ordem correm uma de cada vez (`scope` da mutação): quem sobe três vezes seguidas
manda três listas, e a última vence.

### Estoque da loja online

`store_products.stock` (`INTEGER`, nulo): nulo é sem controle, um número (inclusive 0) é
controle. Migration aditiva `20260930090000_produto_com_estoque`, uma coluna sem valor padrão
(os produtos que já existiam ficam sem controle; validada em banco descartável: aplica, fica
igual ao schema, desfaz e reaplica).

O que a página sabe do estoque é decidido em `packages/validation`, no
`store-stock.rules.ts`: `estoqueNaVitrine` (`{ esgotado, restam }`, com `restam` só de 1 a
`LIMITE_DO_AVISO_DE_ESTOQUE`, que é 5) e `unidadesQueCabem`. O catálogo do painel
(`StoreProduct.stock`) traz o número; o público (`PublicStoreProduct`) **não tem `stock`**:
`publicCatalog` o troca por `esgotado`/`restam`, e há teste que garante que a chave não vaza.
`upsertStoreProductSchema.stock` aceita inteiro de 0 a 999.999; `null` tira o controle e
**ausente deixa como está** (editar o produto sem tocar no campo não desfaz as vendas).

No pedido (`StoreOrdersService.checkout`): depois de `precificarSacola` e antes do cupom e da
cobrança Pix, `conferirEstoque` lê os produtos e recusa com 409 `STORE_ORDER_OUT_OF_STOCK`
(`produtoId`, `restam`) — é só a recusa clara. Quem decide é `gravarComNumero`, na mesma
transação que registra o uso de promoção e de cupom: `UPDATE store_products SET stock = stock -
n WHERE id AND companyId AND (stock IS NULL OR stock >= n) RETURNING stock`, produto a
produto **em ordem de id** (pedidos com os mesmos produtos não se travam num deadlock). Zero
linhas dá o mesmo 409 e desfaz a transação inteira (uso de promoção e de cupom, baixas
anteriores); a cobrança Pix já criada é apagada, como em qualquer falha ao gravar. Linhas de
tamanhos diferentes do mesmo produto somam (`demandaDeEstoque`). As linhas de `items` cujo
produto voltou com número ganham `baixouEstoque: true` (`ItemDoPedido`, campo opcional no JSON
do pedido, sem migration): é o que diz ao cancelamento o que devolver.

Cancelamento: `mudar` é o único lugar que grava `CANCELADO` (com CAS em `updatedAt`), e o
vencedor chama `devolverEstoque`, junto da devolução de promoções e de cupom: `updateMany` com
`increment`, só das linhas com `baixouEstoque` e só do produto que ainda tem controle. A falha
é registrada no log e não derruba o cancelamento.

No `company-web`: o cartão "Estoque (opcional)" em `formulario-de-produto.tsx` e, em
`produto-no-formulario.ts`, o par `estoque`/`estoqueOriginal` (o `stock` só vai no payload se o
texto mudou); resumo e selos em `loja/produtos/page.tsx`. Na loja, `lib/loja-estoque.ts`
(`unidadesQueAindaCabem`, `rotuloDeRestam`, `avisoDeEstoque`) alimenta `folha-do-produto.tsx`,
`folha-da-sacola.tsx`, `loja-publica.tsx` e a `sacola.tsx` do checkout.

### Combos da loja online

Um combo é um `store_products` com `kind = COMBO` (enum `StoreProductKind`, padrão `PRODUCT`)
mais linhas em `store_combo_items` (`comboId` com cascade, `productId`, `sizeId`, `quantity`,
`position`). `productId` e `sizeId` **não têm chave estrangeira**, de propósito (como os
produtos dos destaques): apagar um produto não apaga o combo, que sai do ar até a loja
consertar. Migration aditiva `20260930130000_combos` (validada em banco descartável: aplica,
fica igual ao schema, desfaz e reaplica). O combo reaproveita tudo do produto — categoria, foto,
status, ordem (Organizar), destaques, grupos de escolhas —, não tem tamanhos nem estoque próprio
(`stock` nulo), e o preço do combo é o `price`.

Contratos: `StoreProduct.kind` e `comboItems` (o painel vê os ids); `PublicStoreProduct` perde
`comboItems` e ganha `combo: { itens: [{ produtoId, nome, tamanho, quantidade }],
valorSeparado } | null` — o cliente lê pelo nome, com o tamanho já resolvido. `ItemDoPedido.combo`
guarda o que o combo levava na compra, com `baixouEstoque` por produto.

Regras no pacote compartilhado (`packages/validation`): `store-combo.rules.ts`
(`valorSeparadoDoCombo`, `economiaDoCombo`, `capacidadeDoCombo`, `estoqueDoCombo`,
`LIMITES_DO_COMBO`); `storeComboItemIssues` e `storeProductIssues(produto, produtoPorId)`, em
`store-catalog.schema.ts` — o que impede o combo de ir ao ar é a mesma lista no painel e no
servidor; `upsertStoreProductSchema.kind`/`comboItems`; e `LinhaParaPrecificar.combo`, que as
promoções pulam e o cupom conta como item em promoção.

Servidor: `StoreCatalogService` grava (`conferirItensDoCombo`: produtos da empresa, sem combo,
tamanho fixo, sem escolhas obrigatórias, senão 400 `STORE_COMBO_ITEM_INVALID`; `kind` diferente
do gravado, 409 `STORE_PRODUCT_KIND_LOCKED`; editar troca a lista inteira de itens, na mesma
transação) e publica (`publicCatalog` só devolve o combo com todos os produtos dele à venda, com
`esgotado`/`restam` da menor capacidade). Promoção sobre combo: 409
`STORE_PROMOTION_TARGET_IS_COMBO` (`StoreMarketingService.conferirAlvo`).

Pedido: `precificar` copia `combo` para a linha; `demandaDeEstoque` expande o combo nos produtos
dele; `conferirEstoque` e a baixa atômica de `gravarComNumero` agem sobre eles;
`semEstoqueNoPedido` fala em nome do combo (o `produtoId` do erro é o da linha da sacola);
`devolverEstoque` lê `combo[].baixouEstoque`.

No `company-web`: `components/loja/combo.ts`, `itens-do-combo.tsx` (o cartão "O que vem no
combo"), `produto-no-formulario.ts` (`tipo`, `itensDoCombo`, `montarPayload(estado, status,
produtos)`), `formulario-de-produto.tsx` e `produtos/page.tsx`; o cadastro abre em
`/loja/produtos/novo?tipo=combo`. Na loja, `lib/loja-combo.ts`, `ProdutoDeExemplo.combo` e
`ItemEscolhido.inclui` (o texto que a sacola, o checkout e Meus pedidos mostram).

## 2. A cadeia de contratos

Toda mudança de contrato percorre a mesma sequência, e o compilador cobra cada
elo:

```
packages/validation  (o que é aceito)
  → packages/types   (o que é devolvido)
    → packages/api-client
      → controller + ZodValidationPipe
        → service + Prisma
          → web / mobile
            → fila, push e realtime quando aplicável
```

**A regra que sustenta isso:** um tipo só é `optional` quando "ausente" é um
estado real do domínio — nunca por conveniência. Em 2026-08-28 um
`payload?: CompleteReturnPayload` derrubou a conclusão de retorno de todos os
motoboys, e o TypeScript aprovou o esquecimento. Ao tornar obrigatório, o
compilador acusou quatro chamadas com o mesmo defeito.

`@motoboycity/validation` é o único pacote cujo `main` aponta para `dist/`;
`types` e `api-client` apontam para `src/`. Por isso um build do aplicativo
exige `pnpm --filter @motoboycity/validation build` antes.

### O transporte é compartilhado, a política é de cada aplicativo

Toda rota tipada passa por `apiFetch` e `parseJsonOrThrow` (`api-client/http.ts`
e `api-error.ts`). Ali vivem duas decisões que não podem ser tomadas por tela:

- **timeout por requisição** — `fetch` não tem prazo padrão, e uma rede móvel que
  conecta sem trafegar deixa a chamada pendurada para sempre. O padrão do pacote
  é **sem prazo**, para não mudar telas de painel que ninguém pediu para tocar;
  cada aplicativo escolhe o seu em `configureApiClient`. O aplicativo do motoboy
  usa 15 s. O prazo é local: encerra a espera, não a requisição no servidor — só
  é seguro porque toda escrita já é idempotente na retentativa;
- **401 tem uma única reação** em todo o aplicativo. **Somente 401**: nesta API o
  403 é decisão de negócio — motoboy em punição ou fora da escala, oferta de
  outra pessoa — e
  tratá-lo como sessão inválida deslogaria alguém no meio do expediente por uma
  regra funcionando como deveria.

## 3. A máquina de estados da entrega

```
SCHEDULED ──▶ AWAITING_DRIVER ──▶ ACCEPTED ──▶ COLLECTED ──┬─▶ DELIVERED ──▶ COMPLETED
                    ▲                  │                    └─▶ FAILED ─────▶ COMPLETED
                    └──────────────────┘                              (retorno à loja)
                     devolver à fila            CANCELLED em qualquer ponto antes de fechar
```

As três ações do motoboy, todas `PATCH` e guardadas por `DriverOnlyGuard` —
coletar, entregar e retornar são atos físicos, sem sobreposição do admin:

| Rota | Escopo |
|---|---|
| `/deliveries/:id/collect` | atômica para o lote inteiro |
| `/deliveries/:id/deliver` | por item |
| `/deliveries/:id/fail` | por item, só depois da coleta |
| `/deliveries/:id/complete-return` | filtra os itens do lote que exigem retorno |

Ao lado delas existe uma **consulta**, `POST /deliveries/:id/destination-preview`,
também `DriverOnlyGuard`: devolve a rua da coordenada onde o motoboy está para
ele conferir antes de fechar um pedido criado sem endereço. Não grava nada, e é
`POST` porque coordenada de pessoa não vai em query string. Só responde para o
motoboy dono do pedido, com o pedido `COLLECTED` e sem endereço cadastrado — as
três travas que impedem a rota de virar geocodificação livre paga pela chave do
projeto. Quem grava o destino continua sendo `/deliver`.

A proximidade do retorno é medida em **linha reta** (Haversine, não rota real)
entre a posição informada e o endereço de coleta da empresa.

Regras que valem em toda transição:

- grava uma linha em `DeliveryStatusHistory` com `fromStatus`/`toStatus`/autor —
  é a fonte de auditoria, não é redundância do campo `status`;
- usa escrita condicional (`updateMany` com checagem de `count`), porque outro
  ator pode disputar a mesma transição;
- é idempotente na retentativa: repetir uma ação já aplicada devolve o estado
  atual em vez de erro.

`COMPLETED` credita o repasse do motoboy. `FAILED` **não** é cancelamento: a
mercadoria volta para a loja, a empresa paga a corrida normal e o retorno é
cobrado.

## 4. Os dois modos de destino — o ponto de ramificação que mais custou

Esta é a divisão que explica quase todo incidente do sistema até hoje.

### Destino conhecido na criação (`destinationKnownAtCreation = true`)

O endereço vem no pedido. Distância e preço são calculados e **congelados** na
criação. Na entrega, o GPS serve só para conferir proximidade — e essa
conferência é opcional, governada pelo raio.

### Destino definido na entrega (`false`)

O pedido nasce só com o endereço de coleta; `distanceKm`, `totalValue`,
`driverValue` e `platformValue` ficam nulos. Na entrega, **a posição do motoboy
vira o endereço e o preço**: cria a linha `DROPOFF` e dispara Google Maps e
`PricingService` retroativamente.

**Por isso as exigências são diferentes, e não incoerentes:**

| | Destino conhecido | Destino definido na entrega |
|---|---|---|
| Raio de proximidade | conferido | **não se aplica** — não há destino contra o que comparar |
| Precisão do GPS | limitada pelo raio | limite próprio, mais rígido (padrão 100 m) |
| lat/lng | opcional se o raio estiver desligado | **obrigatório** |
| Falha do Google | não impede concluir | impede — sem rota não há preço |

A API identifica a recusa por precisão com um código estável. O aplicativo
traduz esse caso em uma ação curta de **Tentar GPS novamente**, sem repetir uma
mensagem técnica que o motoboy não consegue resolver de outra forma.

### A assimetria que já produziu três incidentes

**Criar aceita macio; concluir exige duro.** A geocodificação do destino falha em
silêncio na criação (`resolverCoordenadaDoDestino` devolve `null` e o pedido
nasce com o endereço em texto), e a conclusão precisava daquele dado.

Cada vez que essa assimetria apareceu, o motoboy é quem ficava preso — sem
nenhuma ação disponível, porque o defeito estava no cadastro, não nele. A
resposta adotada é sempre a mesma: **degradar com auditoria em vez de recusar**,
e avisar quem pode corrigir. Quem não pode corrigir o cadastro não deve ser
bloqueado por ele.

Isto é um *padrão a vigiar*, não um bug resolvido: qualquer dado novo que a
criação aceite frouxo e a conclusão exija rígido reproduz a família inteira.

**O endereço salvo do cliente carrega coordenada, e é aí que ela deve nascer.**
O painel resolve pelo Google Places, que só devolve resultado com ponto; a API
geocodifica como rede de segurança quando a coordenada não vem, para nenhum
outro cliente da API conseguir gravar um endereço sem ela. Falha do Google não
impede o cadastro — a agenda de clientes não pode depender dele estar de pé, e
quem decide se a coordenada faz falta é a regra de proximidade, na entrega.
`deliveryAddressInputSchema`, reusado pelo endereço de cliente, aceita
`lat`/`lng` opcionais e **pareados**, e `resolverCoordenadaDoDestino` usa o que
vier em vez de geocodificar de novo: o endereço já conferido uma vez não volta a
depender do Google a cada pedido.

### Clima e taxa adicional

`WeatherModule` compartilha `RainWeatherService` entre `PricingModule` e o ADM.
As coordenadas de Lajinha–MG são fixas; não há geocoding recorrente nem envio
de GPS dos usuários. O serviço consulta Open-Meteo em background a cada cinco
minutos, público sem chave ou comercial com chave, mediante habilitação
explícita e UUID da taxa no ambiente. O serviço climático não escreve taxas.
O ADM persiste `Surcharge.automaticRainEnabled` (default `false`) para escolher
se essa taxa usa o clima ou o controle manual/horários.

Snapshot e início do período seco ficam no Redis com TTL; um lock limita as
consultas entre instâncias e uma escrita condicionada ao dono evita resposta
atrasada. Cada instância sincroniza a memória a cada minuto. Pedidos e ADM
leem essa memória sem chamada externa. Amostra com 30 minutos perde validade;
após 30 minutos secos cessa a contribuição automática. O motor ignora clima
no modo Manual e ignora manual/horários no automático; o interruptor geral
vence todos. Horários são preservados para o retorno ao modo Manual.

A política climática v2 exige volume positivo **e** código WMO compatível na
mesma amostra `current` de 900 segundos. Usa namespace/versionamento de snapshot
próprios para não herdar ativações/espera seca da política v1 (volume OU código).
Não acrescenta consultas, atraso de confirmação, limiar de intensidade nem
dependência ao caminho de cotação. É filtro de consistência do modelo, não
medição local ou comprovação de melhoria meteorológica em campo.

`SurchargeItem.rainAutomation` expõe apenas estado e horários para a taxa
vinculada, nunca chave. `PATCH /admin/surcharges/:id/rain-automation` recebe
`{ enabled: boolean }`, valida o vínculo/habilitação ao ativar, altera modo e
limpa manual atomicamente, com auditoria administrativa na mesma transação.
Repetir o mesmo modo não altera o interruptor nem duplica a auditoria. A mudança
usa as consultas de taxa existentes, sem cache extra no caminho da cotação.
O cálculo conserva prioridade de uma única taxa,
valores e divisão existentes; nenhuma entrega precificada é reescrita.
Configuração, operação e licença: `docs/runbooks/open-meteo-rain.md`.

A home do ADM usa `RainHomeNotice`/`RainHomeNoticeView`, compartilhando a query
`['admin', 'surcharges']` com a tela de taxas. Consulta a cada minuto enquanto
visível, sem chamada adicional ao provedor de clima. Só anuncia taxa automática
ativa quando a API confirma habilitação, modo e chuva/espera. Desativação usa
o endpoint administrativo existente com confirmação, atualiza o cache após
sucesso e invalida a mesma query; erro de consulta não vira afirmação de taxa
desligada. Clima em espera seca recebe texto próprio, sem alegar chuva atual.

## 5. Onde o dinheiro passa

A consulta de pedidos por situação financeira no ADM usa
`GET /admin/deliveries/report`, protegida por JWT/`AdminOnlyGuard` e novamente
por perfil no service. O relatório combina escopo de empresa, intervalo,
criação/conclusão, status operacional e situação da cobrança com `AND`.
Agregação decimal de todos os resultados e página limitada são lidas no mesmo
snapshot `RepeatableRead`, sem carregar o histórico inteiro no navegador.
Vencimento é comparado como dia civil de São Paulo sem atualizar registros.
As rotas operacionais e seus consumidores company/mobile permanecem inalterados.

**Todo preço sai de `PricingService.quote()`.** Não existe cálculo de valor fora
dele — nem em intervenção administrativa, onde o admin informa a *distância* e a
tabela decide o *preço*.

**`Delivery.cashToReturn` não é dinheiro da plataforma.** É o dinheiro do
cliente que o motoboy declara, ao marcar entregue uma entrega com retorno, para
devolver à loja (`cashToReturn` no `mark-delivered`, opcional por causa do APK
antigo; ignorado sem retorno). Não passa por fatura, repasse nem carteira. No
app ele viaja junto da entrega na fila offline, e os dois reparos de GPS da fila
preservam o valor (`comPosicaoNova`).

A invariante `driverValue + platformValue === totalValue` é garantida por
construção em `pricing-calculator.ts`: `platformValue` é **derivado** de
`totalValue - driverValue`, então nenhum arredondamento pode quebrá-la.

O repasse tem `idempotencyKey = driver-repasse:{deliveryId}` com índice único.
Duas finalizações concorrentes: a segunda esbarra em P2002 e vira conflito
legível — a proteção funcionando, não um erro a esconder.

Motoboy de salário fixo (`Driver.compensation = SALARIED`, desde 2026-09-27):
`FinanceLedgerService.creditDriverRepasse` não cria repasse. Na mesma
transação da conclusão, soma a parte do motoboy na da plataforma e zera a dele,
em SQL, lendo o banco — concluir de novo soma zero, e a invariante
`driverValue + platformValue === totalValue` continua. O app sabe quem esconde
valores por `driverCompensation`, que `/auth/me` e o login devolvem só para
motoboy.

Uma corrida de 0 km é cobrada pela **taxa base** da tabela, e o histórico
registra que ela fechou no mesmo ponto da coleta — cobrança legítima, mas também
o sintoma de um toque errado, e a fatura precisa poder ser explicada.

O pagamento Pix de fatura é integrado ao Asaas em
`apps/api/src/finance/asaas`. `AsaasCustomer` reserva e reutiliza o cliente da
empresa; `InvoicePixCharge` conserva a referência externa, o pagamento e o QR
Code; `AsaasWebhookEvent` é a caixa de entrada idempotente. A API key e o token
do webhook existem somente na API. `GET/POST /company/invoices/:id/pix` sempre
resolve a empresa pela sessão, e `/integrations/asaas/webhook` usa comparação de
token em tempo constante. O navegador apenas inicia/exibe a cobrança: a baixa
ocorre em transação no webhook `PAYMENT_RECEIVED`, depois de conferir pagamento,
cliente, referência, modalidade e centavos.

A mesma baixa de fatura que confirma um Pix, um pagamento manual no ADM ou um
aviso “Já paguei” reativa a empresa somente quando ela foi suspensa pelo bloqueio
financeiro automático e não resta outra fatura que já alcance o prazo configurado.
O marcador `invoiceOverdueBlockedAt` separa esse caso de uma suspensão manual,
que nunca é desfeita por pagamento.

`SUSPENDED` não revoga a sessão da empresa: ela precisa entrar para consultar a
fatura e pagá-la. A trava vive na criação e no despacho: não cria pedido avulso,
lote ou integração, não reoferta, não ativa pedido agendado e não exibe pedido
na vitrine enquanto a empresa não volta a `ACTIVE`. Pedidos já aceitos ou
coletados não são alterados pela suspensão.

Os três registros persistem também `AsaasEnvironment`. Customers, cobranças,
QR Codes e eventos do Sandbox e da Produção nunca compartilham namespace; as
reservas são únicas por empresa/fatura e ambiente, e o webhook procura o
pagamento somente no ambiente configurado na API. A migration de isolamento
retroativo classifica como `SANDBOX` os registros criados durante a homologação.

## 6. Despacho e concorrência

A oferta pendente única por pedido é a garantia central, e tem três camadas:

1. `SELECT ... FOR UPDATE` no motoboy e nas entregas;
2. transação `Serializable`;
3. índice parcial único no banco, como última defesa.

`P2002` e `P2034` são tratados como no-op idempotente — corrida detectada, não
erro. **Esse padrão não pode ser enfraquecido para "simplificar"**: é a única
proteção real contra duas ofertas para o mesmo pedido.

**A guarda vai na escrita, nunca só na leitura.** Toda transição confere o
estado esperado no `where` do `updateMany` e olha o `count`. Entre uma leitura e
a escrita cabe outro ator — e coube: a expiração de oferta e a ativação do
agendado checavam numa leitura anterior e escreviam direto, o que sobrescrevia a
recusa do motoboy (contando-a duas vezes) e ressuscitava pedido cancelado.
Remover um job da fila **não interrompe** um job que já começou; ele continua
com o retrato que leu antes, e só o `where` o detém.

Elegibilidade do motoboy: região, `approvalStatus`, `accountStatus`,
`availability`, modalidade atribuída, presença viva no Redis, teto de entregas
simultâneas, punição ativa e ausência de `DriverCompanyBlock` para a empresa do
pedido. Quem já tem oferta pendente e quem está punido entram pela mesma porta
de exclusão — `eligibleDriverWhere` descreve quem *pode* atender, enquanto a
punição descreve quem está temporariamente fora.

A escala do motoboy (`Driver.workSchedule`, JSON; `null` = trabalha livre)
segue o mesmo desenho da punição, em `DriverScheduleService`: quem está fora do
turno entra na lista de excluídos da oferta automática, recebe a vitrine vazia,
tem o "assumir" recusado com 403 e não passa de offline a Ativo (reafirmar quem
já está Ativo continua permitido, para o fim do turno não derrubar quem está
entregando). A oferta manual do admin não consulta a escala, de propósito. As
contas de turno são as do horário da loja online (`store-schedule.rules`), em
`packages/validation/src/driver/driver-schedule.rules.ts`, e o servidor manda o
status pronto (`workSchedule` na presença, `GET /driver/schedule`) porque o
aplicativo não pode depender de `formatToParts` no Hermes. Quem volta ao turno
entra na fila pela varredura de minuto em minuto.

O bloqueio seletivo é uma relação persistente `(driverId, companyId)` com
unicidade no banco. Ele é revalidado ao criar e aceitar oferta, ao assumir pela
vitrine e ao reatribuir pelo admin; não depende de a tela estar atualizada. A
mudança usa o mesmo lock de linha do motoboy que a emissão de oferta. Bloquear
remove apenas ofertas pendentes da empresa escolhida; nunca altera uma entrega
que já está em andamento.

A vitrine (`claimDelivery`) é o único caminho de atribuição que não passa por
oferta, então **repete as checagens por conta própria**: região, modalidade,
punição, escala, bloqueio por empresa e teto, estes últimos dentro da transação e sob o
mesmo `FOR UPDATE` no motoboy. A listagem filtra, mas a listagem pode estar velha
na tela.

O teto de entregas simultâneas pergunta "cabe o que estou prestes a entregar?",
recebendo a **quantidade** — não "cabe mais uma?". Com a pergunta antiga, um lote
de dez passava para quem tinha duas de teto três.

A ordem da fila vive no Redis; uma oferta válida consome a vez do motoboy e o
move para o fim, tornando a fila circular.

Toda oferta inclui `expiresAtEpochMs`, calculado a partir de `offeredAt` e do
timeout configurado. Esse instante absoluto governa o contador do app; o campo
relativo permanece para compatibilidade. Mensagens repetidas podem encurtar o
prazo local, nunca estendê-lo. O aceite é decidido na transação do PostgreSQL;
depois dela, remover timeouts antigos e garantir novamente o job de coleta são
efeitos idempotentes e não bloqueantes. Redis lento ou indisponível nessa limpeza
não pode devolver falha para uma entrega que já pertence ao motoboy.

**A varredura de minuto em minuto é a rede de segurança** (`DispatchScheduler`).
O despacho já foi 100% orientado a evento, e o pedido agendado tinha um gatilho
só: o job no Redis, criado depois do commit. Um `queue.add` que falhasse deixava
o pedido esperando para sempre, porque nada olhava para `SCHEDULED`. A varredura
ativa o agendado vencido, reagenda o job que sumiu **antes de o pedido atrasar**,
e varre a fila. Cada passo reusa um caminho que já confere o estado, então rodar
duas vezes junto não duplica nada.

**Liberar agendado antes da hora** (`PATCH /deliveries/:id/release-scheduled`)
reusa a mesma ativação do job da hora marcada (`DispatchService.releaseScheduledNow`
→ `activateScheduled`), com o autor gravado no histórico. A escrita exige
`SCHEDULED`, então a liberação manual e o job concorrendo produzem uma única
transição; o job sai da fila depois de ativar, em modo best-effort.

**Valor reservado da entrega sem endereço.** `POST /deliveries/:id/destination-preview`
calcula distância e preço com o ponto congelado pelo aplicativo e guarda o
resultado no Redis (`motoboycity:completion-quote:<deliveryId>`, TTL de 20 min,
`DeliveryCompletionQuoteStore`, conexão própria no `DeliveriesModule`).
`markDelivered` com o **mesmo ponto exato** usa esse valor em vez de recalcular;
qualquer outro caso recalcula como antes. O cálculo vive num método só
(`cotarDestinoCapturado`) para o preview e a confirmação nunca divergirem.
Redis indisponível vira "sem reserva" — nunca falha de entrega.

Nos radares de criação dos dois painéis, `delivery:updated` é o gatilho primário
para atualizar o pedido. Uma coalescência curta transforma a rajada de eventos
de um lote em uma consulta; o polling de 30 s existe apenas para reconciliar
evento perdido e é desligado assim que todos os itens saem de
`SCHEDULED`/`AWAITING_DRIVER`.

## 7. Contrato de lote

Um lote é um grupo de **2 a 50 entregas imediatas** criadas na mesma chamada, por
`POST /deliveries/batch`. Não há tabela `DeliveryBatch`: um UUID da aplicação vai
em `Delivery.batchId`, e `null` é o pedido individual.

- **É uma unidade de despacho**: todos os itens são ofertados ao mesmo motoboy, e
  aceite, recusa, expiração e cancelamento valem para o grupo.
- **A auditoria continua granular**: uma `DeliveryOffer` e um histórico por
  entrega. O realtime manda um evento agregado com `batchId`.
- **Atômico para o lote**: coleta, cancelamento, devolução à fila e **troca de
  entregador**. **Por item**: entrega e insucesso.
- **Filtrado**: o retorno afeta só os itens que o exigem.
- A recusa de um lote conta como **uma** recusa, não N — o lote é ofertado e
  respondido como unidade.

**Um lote nunca pode ter dois donos.** A coleta exige `driverId` em todos os
irmãos, então um lote dividido trava dos dois lados: cada motoboy esbarra no item
do outro, e a mensagem que ele recebe fala de outra coisa. A única porta que
dividia era a troca de entregador pelo painel, que operava sobre um item só;
hoje ela move o lote inteiro ou recusa.

Divergir de status é legítimo **a partir da entrega** — é quando o motoboy passa
a fechar um endereço de cada vez. Antes disso, os itens andam juntos. Por isso o
cancelamento **não arrasta** um irmão já `DELIVERED`/`FAILED`: aquela corrida
aconteceu, tem repasse a pagar, e fecha pelo retorno. Cancelar diretamente um
pedido nesse estado continua permitido — é regra de negócio, não descuido.

O teto de 50 é do formato. `maxDeliveriesPerBatch = 1` desliga o lote.

## 8. Configuração operacional

O administrador governa a operação por `PlatformSettings`. A distinção que
importa é **o que pode ser desligado**:

| Campo | `null` significa |
|---|---|
| Raios de coleta, entrega e retorno | regra desligada |
| Prazo de coleta | sem devolução automática à fila |
| Teto de entregas simultâneas | sem limite |
| **Tempo de resposta da oferta** | **não configurado — despacho congelado** |
| **Comissão do entregador** | **não configurado — impossível precificar** |
| **Precisão do destino por GPS** | **o padrão de 100 m, nunca "sem limite"** |

Os três de baixo **não aceitam `null` no contrato**. Ali o nulo não desligaria
uma regra: pararia a plataforma ou removeria uma proteção de dinheiro.

Os cinco de cima são desligáveis **pela tela**, com ação explícita — não por
campo em branco, que significa "mantenha como está". Isso existe porque houve uma
noite em que um raio configurado travou a operação e não havia caminho de volta
pelo painel.

**Nenhum limite que governe a operação deve morar como constante de código.** Se
o operador não alcança, ele não opera.

O ciclo de repasse e saque vive em `PlatformSettings`. `withdrawalWeekday` usa
`0` (domingo) a `6` (sábado), no fuso de `America/Sao_Paulo`; o crédito sai de
`PENDING` às 00:00 desse dia e o saque é aceito no mesmo dia. `null` significa
ciclo diário às 00:00, e o padrão `1` preserva a segunda-feira. O job roda todo
dia para reconciliar o `releaseAt`; uma troca pelo ADM também enfileira essa
reconciliação imediatamente, incluindo os repasses que já estavam bloqueados.

## 9. A fila offline do aplicativo

Coleta, entrega e retorno são salvos no aparelho antes de subir. A fila é local
por usuário (`ownerUserId`) e sobrevive a fechar o app.

Classificação da resposta do servidor — é ela que decide o comportamento:

| Resposta | Estado | Efeito |
|---|---|---|
| rede, timeout, 5xx | `PENDING` | retenta sozinho |
| 401 | — | sessão expirada, ação preservada |
| 409 já aplicado | removido | reconciliado, sem duplicar |
| 4xx (422 inclusive) | `NEEDS_REVIEW` | **para de retentar**, exige toque |

Confundir 422 com 503 foi o que deixou um motoboy retentando a noite inteira uma
operação que nunca ia passar. Item em `NEEDS_REVIEW` **não sincroniza sozinho**,
por desenho — e todo caminho que o conserta precisa devolvê-lo a `PENDING`.

O item persiste também um código opcional da resposta. Para
`DEFERRED_DESTINATION_GPS_ACCURACY_TOO_LOW`, e somente quando o pedido ainda está
`COLLECTED`, o toque manual captura outra posição e substitui o fix rejeitado.
Itens antigos sem código reconhecem apenas a frase histórica exata desse erro;
qualquer outro `DELIVER` ou `COMPLETE_RETURN` conserva o GPS original. Se a nova
captura falhar, o item continua intacto em revisão e nada inválido é reenviado.

**Revisão só existe para o que o motoboy ainda pode resolver.** Depois de uma
recusa definitiva, a fila consulta o pedido de verdade e separa quatro
desfechos: já aplicado (sai como sincronizado), **obsoleto** — o pedido foi
cancelado e a ação perdeu o objeto —, **incompatível antes da coleta** — existe
`DELIVER` local, mas a API ainda confirma `ACCEPTED` —, ou não resolvido, que é o
único que vira revisão. O obsoleto sai com aviso único; o incompatível e qualquer
retorno que dependia dele saem silenciosamente e liberam a coleta. Nenhum conta
como sincronizado, porque nenhuma entrega foi aplicada.

Remoção e marcação comparam `ownerUserId + id + queuedAt`: uma sincronização
atrasada não pode apagar nem colocar em revisão uma geração nova que reutilizou
o ID determinístico da ação. Uma entrega em revisão bloqueia somente o retorno
que depende dela; outras entregas por item do mesmo lote continuam sendo
sincronizadas.

O aviso de espera só aparece depois de seis segundos, ou de imediato se o
servidor recusou. Um aviso que aparece sempre deixa de ser aviso.

## 10. Central de avisos

O sino dos dois painéis é **derivado do estado atual**, não gravado quando algo
acontece. Não há tabela, escrita por evento, estado de lido nem job de limpeza:
`GET /company/notifications` e `GET /admin/notifications` calculam a lista na
hora, e um aviso deixa de existir no instante em que a condição é resolvida.

Isso é possível porque tudo que a operação precisa saber é **condição**, não
acontecimento: fatura vencida, empresa esperando aprovação, despacho sem tempo de
oferta configurado. Uma caixa de entrada com estado de lido mostraria como
pendente o que já foi resolvido — o defeito exato que se quis evitar.

`critical` é reservado para o que impede a operação ou custa dinheiro agora. No
admin, os dois únicos críticos por si só são as configurações de §8 que congelam
a plataforma: elas não estouram em lugar nenhum, e o sino é a única coisa que as
mostra antes de a operação parar.

**O custo está aceito e registrado:** sem histórico e sem "marcar como lido". Se
um dia for preciso evento com hora e leitura por pessoa, isso é outra
funcionalidade, com tabela própria — não uma evolução desta.

## 11. Auditoria

Três trilhas, com propósitos distintos:

- `DeliveryStatusHistory` — toda transição de status, com autor e nota;
- `AdministrativeAudit` — intervenções do admin, com **motivo obrigatório**;
- `WalletTransaction` — todo movimento de dinheiro, append-only, com o saldo
  como cache derivado e nunca como fonte da verdade.

A consulta da carteira do motoboy compara cache e ledger dentro de um único
snapshot `RepeatableRead`. Isso evita divergência aparente quando outro processo
registra ou libera saldo durante o carregamento da tela. A consulta não altera
dados nem reconcilia automaticamente uma divergência histórica real.

Intervenção manual do administrador sempre exige motivo. Sem ele, a trilha mostra
que alguém mudou o pedido e não mostra por quê — que é exatamente a pergunta de
quem for conferir depois.

**Escrita sem guarda estraga a trilha, não só o dado.** Dois admins trocando o
entregador ao mesmo tempo gravavam duas linhas, cada uma nomeando um "anterior"
já obsoleto: a auditoria deixava de permitir reconstruir a ordem. É outro motivo,
além da corrida em si, para a condição viver no `where`.

## Aviso GPS de proximidade da coleta

`TrackingModule` inclui `PickupArrivalService`, chamado pelo rastreamento ja
autenticado do motorista. Observacoes frescas de permanencia sao descartaveis
em memoria; `Delivery.pickupArrivalNotifiedAt` e a trava persistente e atomica
contra duplicacao. O evento `delivery:pickup-arrival` e exclusivo da sala da
empresa proprietaria, sem broadcast publico. Nao e transicao de status.

O contrato de tracking adiciona `sampledAt`/`speedMps` opcionais e retorna alvo
opcional `pickupArrivalCheck`. Android/iOS usam o alvo para reduzir o filtro de
deslocamento somente perto da coleta. `PickupArrivalAlerts`, montado na TopNav
do Company, assina o evento globalmente, oferece modal inicial de som e aviso
visual. Preferencia por usuario no localStorage, sincronizada entre abas;
autoplay bloqueado e retomado por gesto normal somente para quem autorizou.
Sem polling novo ou chamada de Maps. APKs antigos permanecem
compativeis, mas nao confirmam os novos criterios. Regras, deploy e limites de
confiabilidade em `pickup-arrival-alert.md`.

## Partner API B2B (`partner/v1`)

`apps/api/src/partner-api/` expõe uma porta de entrada genérica e multi-parceiro
(`/partner/v1/me` e `/partner/v1/deliveries*`) que reutiliza integralmente o motor
real de entregas (`DeliveriesService.createFromPartner()`, `detailForCompany()` e
`cancelFromPartner()`), a precificação (`PricingService.assertPriceable()` e
`quote()`), o despacho (`DispatchService`) e os eventos Socket.IO existentes. Não há
motor financeiro paralelo nem interferência no fluxo legado do Aiqfome.

- **Autenticação, escopos e cota:** chaves M2M por empresa e `partnerSystem`
  (`PartnerApiKey`, só prefixo + `SHA-256`), guards na ordem
  `PartnerApiKeyGuard -> PartnerRateLimitGuard -> PartnerScopesGuard`, `trust proxy`
  explícito (`TRUST_PROXY_HOPS`) e Redis dedicado com política
  `PARTNER_RATE_LIMIT_FAILURE_MODE=fallback|fail-closed`.
- **Isolamento e idempotência:** o vínculo externo fica só em `PartnerDeliveryLink`
  por `(companyId, partnerSystem)`; `Delivery.integrationId` e
  `Delivery.externalOrderId` permanecem nulos. Acesso cruzado entre parceiros, a
  pedidos manuais ou ao Aiqfome responde `404` uniforme; corrida de criação converge
  por recuperação de `P2002` fora da transação abortada.
- **Modos:** A (endereço textual geocodificado pelo backend; coordenadas do parceiro
  são recusadas) e B (`PENDING_DELIVERY`, preço pelo GPS do motoboy na conclusão).
- **Cotação do Modo A:** `POST /partner/v1/quotes` usa a mesma localização e precificação
  da criação. Um token criptografado mantém o preço, a distância e os valores internos
  por 15 minutos. A confirmação valida o vínculo com o pedido e grava a entrega pela
  transação e idempotência já existentes.
- A criação Partner exige tarifa de retorno na tabela efetiva da modalidade para
  suportar devolução após insucesso na entrega. A cobrança continua seguindo a
  transição operacional existente.
- O Sandbox confere os destinos de `DATABASE_URL` e `DIRECT_URL` antes de
  iniciar a API, aplicar migrations pelo comando próprio ou executar o seed.
  Cancelamento administrativo de uma entrega concluída e ajuste de valores
  são bloqueados no Sandbox antes das transações financeiras.
- Contratos internos, segurança e guia de E2E/homologação em `docs/partner-api.md`;
  kit externo para integradores em `docs/integrations/partner-api-developer-guide.md`,
  `docs/openapi/partner-api.yaml`,
  `docs/postman/MotoboyCity-Partner-API.postman_collection.json`,
  `docs/integrations/inovafarma-partner-api.md` e
  `docs/integrations/inovafarma-homologation-checklist.md`. A integração com o
  Inovafarma é responsabilidade dos desenvolvedores do ERP, consumindo esta API
  genérica.
- **Documentação Swagger UI / OpenAPI servida sob demanda (`PartnerDocsController`):**
  expõe `/partner/docs` e `/partner/openapi.yaml` diretamente do arquivo único
  `docs/openapi/partner-api.yaml` com assets locais (`swagger-ui-dist`), permanecendo
  **desativada por padrão** (`PARTNER_DOCS_ENABLED=false`, HTTP `404`), com Try it out
  desligado por padrão (`PARTNER_DOCS_TRY_IT_OUT_ENABLED=false`, sempre bloqueado em
  produção) e CSP restrita exclusivamente à rota `/partner/docs`.

## 12. Dívidas estruturais conhecidas

Registradas para não serem redescobertas:

1. **`deliveries.service.ts` tem ~3.400 linhas** e concentra criação, preço,
   transições, intervenções e consultas. Todo incidente recente passou por ele.
2. **A assimetria criar/concluir** (seção 4) não tem um dono: o rigor é decidido
   por ponto de chamada, não por dado.
3. **O E2E `delivery-lifecycle` depende do estado do banco** — `platform_settings`
   deixada por um run anterior derruba testes que rodam antes. A correção
   definitiva é cada suíte criar a própria região.
4. **Não há prova de entrega** — nem foto, nem confirmação do destinatário.
   Decisão explícita do responsável, com o risco aceito; fica como débito de
   segurança/fraude a revisitar.
5. **A criação não tem os fallbacks da conclusão** e responde "tente novamente em
   instantes" mesmo para endereço irroteável — afirma uma causa temporária que
   não sabe ser temporária.
