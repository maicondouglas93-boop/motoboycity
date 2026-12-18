# Partner API (`partner/v1`) — MOTOboyCity

> Documentação técnica oficial da Partner API B2B do MOTOboyCity (referência interna de engenharia).
>
> **Nota explícita sobre integrações externas (ERP / Inovafarma):** esta API foi projetada como uma **porta de entrada genérica e multi-parceiro** do MOTOboyCity. A integração específica com o ERP **Inovafarma** (ou qualquer outro ERP parceiro) será implementada pelos **desenvolvedores do próprio ERP**, consumindo os endpoints genéricos `/partner/v1/*` documentados neste guia. O backend do MOTOboyCity não contém nem acopla regras específicas de um fornecedor de ERP.
>
> **Kit externo para integradores e documentação:**
> - Especificação OpenAPI 3.1: `docs/openapi/partner-api.yaml` (servida em `/partner/openapi.yaml` quando habilitada)
> - Interface Swagger UI local/homologação: `/partner/docs` (controlada por `PARTNER_DOCS_ENABLED=false` por padrão; `PARTNER_DOCS_TRY_IT_OUT_ENABLED=false` por padrão)
> - Guia técnico geral do desenvolvedor: `docs/integrations/partner-api-developer-guide.md`
> - Coleção Postman: `docs/postman/MotoboyCity-Partner-API.postman_collection.json`
> - Guia externo (Inovafarma / ERPs): `docs/integrations/inovafarma-partner-api.md`
> - Checklist de homologação: `docs/integrations/inovafarma-homologation-checklist.md`

---

## 1. Arquitetura Final

A Partner API reside em um módulo isolado dentro do backend NestJS existente (`apps/api/src/partner-api/`), sem criar um segundo servidor nem um motor paralelo de entregas ou precificação:

- **Fachada de aplicação e HTTP:**
  - `PartnerMeController` (`GET /partner/v1/me`)
  - `PartnerDeliveriesController` (`/partner/v1/deliveries*`)
  - `PartnerDeliveriesService` + `partner-api-request-hash.ts`
- **Reuso integral do motor real de domínio:**
  - `DeliveriesService.createFromPartner()`: valida empresa ativa, executa `PricingService.assertPriceable()`, encaminha apenas endereço textual para `DeliveriesService.createForResolvedCompany()` (geocodificação + Google Maps Routes API + `PricingService.quote()` + `DispatchService` + `RealtimeGateway`), mantém `Delivery.integrationId = null` e `Delivery.externalOrderId = null` na tabela `deliveries`, e grava `PartnerDeliveryLink` atomicamente na mesma transação PostgreSQL.
  - `DeliveriesService.detailForCompany()`: leitura estritamente somente leitura escopada à empresa proprietária, sem acionar geocodificação reversa e sem expor `financialAdjustment`.
  - `DeliveriesService.cancelFromPartner()`: exige entrega com `PartnerDeliveryLink` compatível em `(companyId, partnerSystem)`, `integrationId === null` e `batchId === null`, reutilizando `cancelBySystem()` com atualização condicional atômica contra corrida de aceite.
- **Independência da integração legada Aiqfome:**
  - Fluxos de webhooks e inbox do Aiqfome (`apps/api/src/integrations/aiqfome/`) permanecem isolados; entregas criadas via Aiqfome possuem `Delivery.integrationId` preenchido e jamais são visíveis nem manipuláveis pela Partner API.
- **Contratos compartilhados:**
  - Tipos em `packages/types/src/partner-api.ts`
  - Schemas Zod estritos (`.strict()`) em `packages/validation/src/partner-api/partner-api.schema.ts`

---

## 2. Fluxo de Autenticação

Todas as rotas `/partner/v1/*` são autenticadas M2M por credencial emitida por empresa e sistema parceiro:

1. **Extração da chave e precedência:** aceita `Authorization: Bearer <apiKey>` ou cabeçalho `X-API-Key: <apiKey>`.
   - Quando `Authorization` está presente, **somente** ele é avaliado: se vier malformado ou sem o esquema `Bearer <token>`, a requisição é recusada imediatamente com HTTP `401 UNAUTHORIZED`, **sem fallback para `X-API-Key`**.
   - Se `Authorization` estiver ausente, utiliza-se `X-API-Key`. Recomenda-se enviar apenas um dos dois cabeçalhos por requisição.
2. **Formato obrigatório:** `mbc_live_<8hex>_<64hex>` (total de 82 caracteres; 256 bits de entropia aleatória). Note que o prefixo `mbc_live_` é fixo por formato atual em todos os ambientes (local, homologação e produção).
3. **Armazenamento seguro:** somente o `keyPrefix` (`mbc_live_<8hex>`, 17 chars) e o `keyHash` (`SHA-256` em hex) são persistidos em `partner_api_keys`. O segredo em texto claro nunca é salvo nem reexibido após criação/rotação.
4. **Verificação em tempo constante (`PartnerApiKeysService.authenticate()`):**
   - Busca por `keyPrefix` em chave com `status = 'ACTIVE'`.
   - Compara o hash `SHA-256` com `timingSafeEqual`.
   - Valida expiração (`expiresAt`), vínculo com empresa ativa (`company.status === 'ACTIVE'`), normaliza `scopes` e carrega `company.tradeName` e `company.regionId`.
   - Atualiza `lastUsedAt` com debounce de 5 minutos (`PARTNER_KEY_LAST_USED_DEBOUNCE_MS`).
5. **Proteção contra força bruta por IP (`PartnerApiKeyGuard` + `PartnerRateLimitService`):**
   - O IP do cliente é obtido exclusivamente via `request.ip` (com fallback em `request.socket?.remoteAddress` e normalização `::ffff:`).
   - Em `apps/api/src/main.ts`, `TRUST_PROXY_HOPS` (`resolveTrustProxy()`) configura explicitamente `app.set('trust proxy', ...)` aceitando `false`, `0` ou `1..10` hops confiáveis e recusando configurações inseguras (`true`, `*`), impedindo spoofing de `X-Forwarded-For`.
   - Tentativas falhas contabilizam `SHA-256(ip)` no Redis (`PARTNER_AUTH_FAIL_LIMIT` e `PARTNER_AUTH_FAIL_WINDOW_SECONDS`), bloqueando excessos com HTTP `429 RATE_LIMIT_EXCEEDED`.

---

## 3. Gerenciamento e Rotação de Chaves

Gerenciado exclusivamente por usuários `ADMIN` autenticados (JWT de administrador) via `AdminPartnerKeysController`:

| Método | Rota | Finalidade |
|---|---|---|
| `POST` | `/admin/companies/:companyId/partner-keys` | Emite nova chave ativa; exibe `apiKey` **uma única vez**. |
| `GET` | `/admin/companies/:companyId/partner-keys` | Lista chaves da empresa sem segredo nem `keyHash`. |
| `PATCH` | `/admin/companies/:companyId/partner-keys/:keyId/revoke` | Revoga imediatamente uma chave ativa (`status = 'REVOKED'`), exigindo `reason`. |
| `POST` | `/admin/companies/:companyId/partner-keys/:keyId/rotate` | Rotação atômica segura contra concorrência: revoga a chave antiga condicionalmente e cria uma nova com mesmos `partnerSystem`, `scopes`, `defaultServiceTypeId` e `rateLimitPerMinute`. |

- Todas as operações de emissão, revogação e rotação gravam trilha em `AdministrativeAudit` (sem registrar o segredo da chave).
- Múltiplas chaves ativas podem coexistir para o mesmo `(companyId, partnerSystem)` durante janelas de rotação.
- **Rotação e continuidade de acesso:** como o vínculo das entregas é indexado em `PartnerDeliveryLink` por `(companyId, partnerSystem)` (e **não** por `partnerApiKeyId`), uma chave nova/rotacionada do mesmo `(companyId, partnerSystem)` acessa, lista e cancela entregas criadas pelas chaves anteriores do mesmo sistema parceiro.

---

## 4. Escopos e Ordem dos Guards

Todas as controllers `/partner/v1/*` executam os guards rigorosamente na seguinte ordem:

```text
PartnerApiKeyGuard -> PartnerRateLimitGuard -> PartnerScopesGuard
```

Com isso, requisições autenticadas sem escopo (`403 INSUFFICIENT_SCOPE`) ainda contabilizam cota e retornam os cabeçalhos `X-RateLimit-*`, impedindo abuso de banco sem controle de frequência.

Escopos definidos em `partnerApiScopeValues`:

- `deliveries:create` — criação idempotente de entregas (`POST /partner/v1/deliveries`)
- `deliveries:read` — identificação da credencial (`GET /partner/v1/me`) e consultas (`GET /partner/v1/deliveries*`)
- `deliveries:cancel` — cancelamento pré-aceite (`POST /partner/v1/deliveries/:id/cancel`)
- `quotes:read` — consulta de preço do Modo A em `POST /partner/v1/quotes`.

---

## 5. Rate Limit e Comportamento do Redis

Implementado por `PartnerRateLimitService` sobre instância Redis dedicada (`PARTNER_API_REDIS`, com `lazyConnect: true`, `enableOfflineQueue: false`, `maxRetriesPerRequest: 1`, `connectTimeout: 2000`, `commandTimeout: 1000`):

- **Janela por chave:** script Lua atômico (`INCR` + `PEXPIRE`) contabilizando requisições por `apiKeyId`.
- **Limite efetivo:** `key.rateLimitPerMinute` (1 a 1000) ou `PARTNER_RATE_LIMIT_DEFAULT` (padrão `60` req/min) na janela `PARTNER_RATE_LIMIT_WINDOW_SECONDS` (padrão `60` s).
- **Cabeçalhos de resposta em chamadas autenticadas:**
  - `X-RateLimit-Limit`
  - `X-RateLimit-Remaining`
  - `X-RateLimit-Reset` (epoch em segundos)
  - `Retry-After` (segundos, em `429 RATE_LIMIT_EXCEEDED`)
- **Política quando o Redis está indisponível (`PARTNER_RATE_LIMIT_FAILURE_MODE`):**
  - `fallback` (padrão): aplica janelas limitadas em memória por instância (`5.000` chaves de cota e `10.000` hashes de IP), evitando tanto fail-open irrestrito quanto vazamento de memória.
  - `fail-closed`: recusa requisições de cota e checagem de bloqueio com HTTP `503 SERVICE_UNAVAILABLE` (`retryable: true`).
  - Após o Redis retornar ao normal, o serviço retoma a contagem no Redis automaticamente.

---

## 6. Contratos dos Endpoints

Base path: `/partner/v1`

### 6.1 `GET /partner/v1/me`

- **Escopo exigido:** `deliveries:read`
- **Resposta `200 OK`:**

```json
{
  "apiKeyId": "7c9e6679-7425-40de-944b-e07fc1f90ae7",
  "keyPrefix": "mbc_live_a1b2c3d4",
  "company": {
    "id": "550e8400-e29b-41d4-a716-446655440000",
    "tradeName": "Farmacia Exemplo Ltda"
  },
  "partnerSystem": "INOVAFARMA",
  "scopes": ["deliveries:create", "deliveries:read", "deliveries:cancel"],
  "defaultServiceTypeId": "11111111-1111-4111-8111-111111111111",
  "rateLimitPerMinute": 60
}
```

### 6.2 `POST /partner/v1/deliveries`

- **Escopo exigido:** `deliveries:create`
- **Cabeçalho opcional:** `Idempotency-Key` (1 a 128 chars após trim)
- **Status HTTP:**
  - `201 Created` com `X-Idempotency-Replayed: false` na criação inicial
  - `200 OK` com `X-Idempotency-Replayed: true` no replay idempotente
- **Campos do payload (`createPartnerDeliverySchema`, `.strict()`):**
  - `externalOrderId` *(obrigatório, 1..100 chars)*
  - `serviceTypeId` *(UUID opcional; se omitido usa `defaultServiceTypeId` da credencial)*
  - `quoteToken` *(opcional e exclusivo do Modo A; conserva preço e distância de uma cotação confirmada dentro da validade)*
  - `destinationKnownAtCreation` *(boolean opcional, padrão `true`)*
  - `dropoffAddress` *(obrigatório no Modo A, proibido no Modo B; campos estritamente textuais: `street`, `number`, `complement?`, `city`, `state` (UF 2 letras), `zip` (8..9 chars), `referenceNote?` — **proibido enviar `lat` ou `lng`**)*
  - `referenceAddress` *(opcional no Modo B, proibido no Modo A; mesmos campos estritamente textuais, sem `lat`/`lng`)*
  - `recipientName?`, `recipientPhone?`, `externalOrderNumber?`, `driverNote?`
  - `customerPaymentMethod?`: `'PREPAID' | 'CARD' | 'CASH' | 'PIX'`
  - `requiresReturn` *(boolean, padrão `false`)*
  - `urgent` *(boolean, padrão `false`)*
  - `scheduledAt?` *(ISO 8601 com offset/UTC; deve estar no futuro ao criar uma nova entrega)*

- A tabela de preço efetiva da empresa para a modalidade deve incluir uma taxa de retorno (`returnFee`) nos dois modos. Mesmo com `requiresReturn: false`, uma entrega que falhar após a coleta precisa poder retornar à farmácia. O Modo A continua calculando o preço inicial conforme o `requiresReturn` enviado.

### 6.3 `GET /partner/v1/deliveries`

- **Escopo exigido:** `deliveries:read`
- **Query (`listPartnerDeliveriesQuerySchema`, `.strict()`):**
  - `page` *(int >= 1, padrão `1`)*
  - `pageSize` *(int `1..50`, padrão `20`)*
  - `status?` *(um de `DeliveryStatus`)*
  - `externalOrderId?` *(1..100 chars)*
  - `from?`, `to?` *(`AAAA-MM-DD` no fuso `America/Sao_Paulo`, com `from <= to`)*
- **Resposta `200 OK`:** `{ items: PartnerDeliveryListItem[], page, pageSize, total }` (sem `driver`, `pickupAddress`, `dropoffAddress`, `recipientPhone`, `driverNote` ou campos internos financeiros).

### 6.4 `GET /partner/v1/deliveries/:id`

- **Escopo exigido:** `deliveries:read`
- **Parâmetro:** `id` (UUID v4)
- **Resposta `200 OK`:** `PartnerDeliveryResponse` sanitizado (`404 DELIVERY_NOT_FOUND` uniforme caso não pertença ao `(companyId, partnerSystem)` ou possua `integrationId != null`).

### 6.5 `GET /partner/v1/deliveries/by-external-id/:externalOrderId`

- **Escopo exigido:** `deliveries:read`
- **Parâmetro:** `externalOrderId` (1..100 chars)
- **Resposta `200 OK`:** `PartnerDeliveryResponse` sanitizado (`404 DELIVERY_NOT_FOUND` uniforme caso não exista vínculo para `(companyId, partnerSystem)`).

### 6.6 `POST /partner/v1/deliveries/:id/cancel`

- **Escopo exigido:** `deliveries:cancel`
- **Corpo opcional (`cancelPartnerDeliverySchema`, `.strict().optional().default({})`):** `{ reason?: string }` (3..300 chars)
- **Regras:**
  - Elegível apenas em `SCHEDULED` ou `AWAITING_DRIVER` e `batchId === null`.
  - Se já estiver `CANCELLED`, responde `200 OK` de forma idempotente com o estado atual.
  - Se já estiver `COMPLETED`, responde `409 DELIVERY_ALREADY_COMPLETED`.
  - Se já foi aceita (`ACCEPTED`, `COLLECTED`, `DELIVERED`, `FAILED`) ou pertence a um lote, responde `409 DELIVERY_NOT_CANCELLABLE`.
  - Executa atualização condicional atômica no `where` contra corridas concorrentes com aceite de motoboy.

---

## 7. Modo A e Modo B

### Cotação antecipada no Modo A

`POST /partner/v1/quotes` aceita `externalOrderId`, `dropoffAddress`, `serviceTypeId` opcional, `requiresReturn` e `scheduledAt` opcional. O escopo `quotes:read` autoriza a consulta de preço da empresa. A cotação tem validade de 15 minutos. `totalValue` é o custo da corrida para a empresa e já inclui retorno e adicional quando cobrados.

Envie `quoteToken` na criação com os mesmos `externalOrderId`, `dropoffAddress`, `requiresReturn` e `scheduledAt`, além do `serviceTypeId` retornado na cotação. O escopo `deliveries:create` autoriza a confirmação. A API mantém o preço e a distância cotados para essa criação. Reenvios idênticos retornam a mesma entrega mesmo após a validade da cotação.

A API usa um token autenticado e criptografado, limitado à empresa, ao parceiro, ao ambiente e aos dados da cotação. Mudança de coleta, de modalidade ou de dados do pedido exige nova cotação. A gravação da entrega usa o vínculo idempotente existente.

### Modo A — Destino conhecido (`destinationKnownAtCreation: true`)

1. O parceiro envia apenas o endereço textual completo em `dropoffAddress` (**nunca** `lat`/`lng`).
2. `DeliveriesService.createFromPartner()` aciona o fluxo real:
   - `GoogleMapsService.confirmPartnerAddress()` confirma o endereço estruturado: aceita o imóvel (`ROOFTOP`/`RANGE_INTERPOLATED`) na cidade/UF informada (inclusive com `partial_match` quando rua, número, cidade e UF conferem) ou, se o número não constar na base do Google, confirma a rua na mesma cidade/UF (`GEOMETRIC_CENTER`, com fallback sem número quando a primeira consulta cai em CEP geral/cidade `APPROXIMATE`). Quando apenas a rua é confirmada, o ponto da rua calcula rota e preço, mas o endereço de entrega é gravado com `lat/lng = null` (evitando bloqueio falso de proximidade para o motoboy). Resultado `APPROXIMATE`, rua divergente ou cidade/UF divergente retorna `422 UNROUTABLE_ADDRESS` antes de cotar ou criar a entrega.
   - `GoogleMapsService.getDistance()` calcula a distância entre o endereço primário da loja e o ponto confirmado (imóvel ou rua).
   - `PricingService.quote()` calcula `totalValue`, `returnValue` (se `requiresReturn`) e taxa adicional vigente (`surchargeLabel`/`surchargeValue`).
3. A resposta retorna `pricingStatus: 'CALCULATED'`, `distanceKm` e `totalValue`.

### Modo B — Destino não conhecido (`destinationKnownAtCreation: false`)

1. O parceiro omite `dropoffAddress` e pode enviar `referenceAddress` textual (opcional, **sem** `lat`/`lng`).
2. `PricingService.assertPriceable()` valida previamente se a modalidade, região, tabela de preços, comissão e eventual retorno estão configurados antes da criação.
3. Na criação:
   - **Não** há chamada ao Google Maps; a referência textual não é convertida em coordenada (`lat: null`, `lng: null`).
   - A entrega nasce com `pricingStatus: 'PENDING_DELIVERY'`, `distanceKm: null` e `totalValue: null`.
4. Durante a execução no aplicativo existente do motoboy (`accept` -> `collect` -> `deliver` com GPS):
   - O aplicativo captura as coordenadas reais de entrega e o backend calcula distância e preço definitivos pelo `PricingService.quote()`.
5. Consultas posteriores pela Partner API (`GET /partner/v1/deliveries*`) passam a exibir `status: 'COMPLETED'` (ou `DELIVERED` se `requiresReturn: true`), `pricingStatus: 'CALCULATED'`, `distanceKm` e `totalValue` atualizados, preservando o endereço textual sem vazar o GPS capturado.

---

## 8. Idempotência e Hash Canônico

- Cada criação bem-sucedida persiste um `PartnerDeliveryLink` com índices únicos em:
  - `(companyId, partnerSystem, externalOrderId)`
  - `(companyId, partnerSystem, idempotencyKey)` *(parcial/único quando não nulo)*
- `computePartnerCreateRequestHash()` normaliza:
  - Ordem lexicográfica das propriedades (`canonicalJsonStringify()`)
  - Espaços nas pontas das strings (`.trim()`)
  - `scheduledAt` convertido para instante UTC ISO 8601 (`2026-12-20T12:00:00-03:00` == `2026-12-20T15:00:00.000Z`)
  - Campos opcionais ausentes/nulos, ignorando defensivamente `lat`/`lng` extras
  - Distinção conservadora de `externalOrderNumber` omitido vs explícito igual ao `externalOrderId`
- **Concorrência e recuperação `P2002`:** se duas ou mais requisições simultâneas passarem pela pré-checagem inicial antes do commit, o PostgreSQL permite exatamente uma inserção vencedora; as perdedoras capturam `P2002` **fora** da transação abortada e executam `resolveExistingLink()` em uma nova consulta:
  - Mesmo conteúdo/identificadores -> replay `200 OK` (`X-Idempotency-Replayed: true`) sem duplicar entrega, despacho, agendamento ou evento realtime.
  - O replay consulta o vínculo e compara o hash antes de exigir horário futuro. Uma repetição idêntica mantém o mesmo ID mesmo após `scheduledAt`; mudanças no conteúdo continuam em conflito.
  - Após a gravação de uma entrega Partner, o despacho ou agendamento pode ser recuperado pela varredura se a fila estiver indisponível. Após o cancelamento gravado, jobs remanescentes encontram o estado terminal. Em caso de resposta incerta, consulte pelo `externalOrderId` ou repita o POST original com o mesmo payload e a mesma `Idempotency-Key`.
  - Payload divergente -> `409 EXTERNAL_ORDER_CONFLICT` ou `409 IDEMPOTENCY_KEY_REUSED`.
- **Entrega cancelada e reutilização de `externalOrderId`:**
  - Não é permitido reutilizar o mesmo `externalOrderId` para criar uma nova entrega após cancelamento: qualquer payload distinto recebe `409 EXTERNAL_ORDER_CONFLICT`, e um replay idêntico devolve a entrega original com `status: 'CANCELLED'` e `X-Idempotency-Replayed: true`.

---

## 9. Isolamento por Parceiro e Sanitização

- O limite de autorização de todas as operações é obrigatoriamente a tupla `(companyId, partnerSystem)` combinada com `Delivery.integrationId = null` e vínculo em `PartnerDeliveryLink`.
- Um parceiro **nunca** enxerga nem cancela:
  - Entregas de outra empresa (`companyId` diferente);
  - Entregas de outro `partnerSystem` na mesma empresa (ex.: `INOVAFARMA` vs `OUTRO_ERP`);
  - Entregas criadas manualmente pelo painel da empresa/ADM;
  - Entregas oriundas de integrações legadas como Aiqfome (`integrationId != null`).
- Todas essas tentativas retornam resposta uniforme `404 DELIVERY_NOT_FOUND` (`"Entrega não encontrada."`), sem vazar existência de registros de terceiros.
- **Campos propositalmente omitidos na projeção por whitelist:** `driver.id`, `driver.cpf`, `driver.email`, `driver.phone`, `driverValue`, `platformValue`, `financialAdjustment`, `invoice`, `companyCustomerId`, `integrationId`, `batchId`, `statusHistory[].changedBy`, `statusHistory[].note`, e `lat`/`lng` de coleta/entrega.

---

## 10. Mapeamento de Status e Códigos de Erro

### Status de Entrega (`DeliveryStatus`) e Preço (`PartnerPricingStatus`)

| Campo | Valores | Significado |
|---|---|---|
| `status` (filtro de consulta) | `SCHEDULED`, `AWAITING_DRIVER`, `ACCEPTED`, `COLLECTED`, `DELIVERED`, `FAILED`, `COMPLETED`, `CANCELLED`, `AWAITING_PAYMENT` | Todos os 9 valores do enum `DeliveryStatus` aceitos no filtro `?status=` de `GET /partner/v1/deliveries`. |
| `status` (entregas Partner API) | `SCHEDULED`, `AWAITING_DRIVER`, `ACCEPTED`, `COLLECTED`, `DELIVERED`, `FAILED`, `COMPLETED`, `CANCELLED` | Os 8 estados que efetivamente ocorrem em entregas criadas via Partner API (sempre criadas com `paymentMethod: "BILLED"`, portanto não entram em `AWAITING_PAYMENT`). `SCHEDULED` aguarda liberação no horário; `DELIVERED`/`FAILED` aguardam conclusão do retorno quando `requiresReturn: true`. |
| `pricingStatus` | `CALCULATED`, `PENDING_DELIVERY` | `CALCULATED` quando `totalValue !== null`; `PENDING_DELIVERY` quando `totalValue === null` (Modo B antes da conclusão pelo motoboy). |
| `failureReason` | `RECIPIENT_ABSENT`, `ADDRESS_NOT_FOUND`, `RECIPIENT_REFUSED`, `OTHER` | Motivo registrado quando houve insucesso de entrega (`FAILED` / histórico de falha). |

### Rastreamento (`X-Request-Id` e `error.requestId`)

- **Todas as respostas HTTP** da Partner API — tanto de sucesso (`200`/`201`) quanto de erro (`4xx`/`5xx`) — retornam o cabeçalho `X-Request-Id` (UUID gerado pelo backend).
- Nas respostas de erro, o mesmo identificador é repetido dentro do objeto JSON em `error.requestId`.
- O integrador deve registrar `X-Request-Id` (e `error.requestId` nos erros) em seus logs e informá-lo ao suporte do MOTOboyCity ao investigar incidentes.

### Tabela de Erros (`{ error: { code, message, retryable, details?, requestId } }`)

| HTTP | `error.code` | `retryable` | Quando ocorre |
|---|---|---|---|
| `400` | `VALIDATION_ERROR` | `false` | Payload, query, param UUID ou cabeçalho `Idempotency-Key` inválido (inclui `details[]` por campo), ou tentativa de enviar `lat`/`lng`/campos proibidos. |
| `400` | `BAD_REQUEST` | `false` | Código genérico HTTP 400 (ex.: corpo JSON malformado antes da validação Zod). |
| `401` | `UNAUTHORIZED` | `false` | Chave ausente, malformada (incluindo `Authorization` sem prefixo `Bearer`), inválida, revogada ou expirada. |
| `403` | `INSUFFICIENT_SCOPE` | `false` | Chave sem o escopo exigido pela rota. |
| `403` | `COMPANY_NOT_ACTIVE` | `false` | Empresa suspensa ou pendente de aprovação. |
| `403` | `FORBIDDEN` | `false` | Código genérico de fallback para HTTP 403. |
| `404` | `DELIVERY_NOT_FOUND` | `false` | Entrega/vínculo inexistente ou fora do escopo `(companyId, partnerSystem)`. |
| `404` | `NOT_FOUND` | `false` | Código genérico HTTP 404 (ex.: rota inexistente no gateway). |
| `409` | `EXTERNAL_ORDER_CONFLICT` | `false` | `externalOrderId` já vinculado a outro conteúdo (inclusive em entrega cancelada). |
| `409` | `IDEMPOTENCY_KEY_REUSED` | `false` | `Idempotency-Key` usada com outro `externalOrderId` ou payload divergente. |
| `409` | `DELIVERY_ALREADY_COMPLETED` | `false` | Tentativa de cancelar entrega `COMPLETED`. |
| `409` | `DELIVERY_NOT_CANCELLABLE` | `false` | Tentativa de cancelar entrega após aceite ou pertencente a lote. |
| `409` | `SERVICE_CLOSED` | `true` | Atendimentos encerrados manualmente pela central. |
| `409` | `OUTSIDE_BUSINESS_HOURS` | `false` | Horário atual ou `scheduledAt` fora do expediente configurado na região. |
| `409` | `CONFLICT` | `false` | Código genérico de conflito de domínio sem mapeamento específico. |
| `422` | `SERVICE_TYPE_UNAVAILABLE` | `false` | `serviceTypeId` ausente/inativo e credencial sem `defaultServiceTypeId`. |
| `422` | `RETURN_NOT_SUPPORTED` | `false` | Falta configurar `returnFee` na tabela efetiva da empresa para a modalidade, inclusive com `requiresReturn: false`. Reenvie após a configuração comercial. |
| `422` | `PRICING_NOT_CONFIGURED` | `false` | Região inativa, tabela ausente ou comissão/distância inválida. |
| `422` | `PICKUP_ADDRESS_NOT_CONFIGURED` | `false` | Empresa sem endereço primário de coleta. |
| `422` | `DISPATCH_NOT_CONFIGURED` | `false` | `dispatchOfferTimeoutSeconds` não configurado no sistema. |
| `422` | `UNROUTABLE_ADDRESS` | `false` | Destino sem ponto confirmado ou sem rota viária no Modo A. Confira rua, número, cidade, UF e CEP antes de reenviar. A tentativa rejeitada não cria entrega nem consome a chave de idempotência. |
| `422` | `QUOTE_EXPIRED`, `INVALID_QUOTE`, `QUOTE_PICKUP_CHANGED` | `false` | Cotação vencida, inválida ou incompatível com o pedido ou a coleta atual. Solicite outra cotação antes da primeira criação. |
| `422` | `UNPROCESSABLE_ENTITY` | `false` | Código genérico de entidade não processável para erro 422 sem código próprio. |
| `429` | `RATE_LIMIT_EXCEEDED` | `true` | Cota por chave ou limite anti-brute-force por IP excedidos (consultar `Retry-After`). |
| `503` | `MAPS_UNAVAILABLE` | `true` | Timeout ou indisponibilidade da API do Google Maps. |
| `503` | `SERVICE_UNAVAILABLE` | `true` | Redis indisponível com `PARTNER_RATE_LIMIT_FAILURE_MODE=fail-closed` ou serviço temporariamente indisponível. |
| `500` | `INTERNAL_ERROR` | `false` | Erro interno não tratado (sempre sanitizado). |

---

## 11. Exemplos de Requisição e Resposta

### Criação — Modo A (`POST /partner/v1/deliveries`)

Requisição:

```http
POST /partner/v1/deliveries HTTP/1.1
Authorization: Bearer <SUA_API_KEY>
Idempotency-Key: inovafarma-venda-2026-000145
Content-Type: application/json

{
  "externalOrderId": "VENDA-2026-000145",
  "destinationKnownAtCreation": true,
  "dropoffAddress": {
    "street": "Rua Dr. Adjalme Botelho",
    "number": "210",
    "complement": "Apto 201",
    "city": "Lajinha",
    "state": "MG",
    "zip": "36980000",
    "referenceNote": "Próximo à praça"
  },
  "recipientName": "Maria Oliveira",
  "recipientPhone": "33999112233",
  "customerPaymentMethod": "CARD",
  "driverNote": "Levar maquininha",
  "requiresReturn": true,
  "urgent": false
}
```

Resposta (`201 Created`, headers `X-Idempotency-Replayed: false` e `X-Request-Id: 4a1e8f92-3b60-4f7e-9c12-0d55a6e7b890`):

> **Regra de composição de preço:** no exemplo abaixo (`baseFee: 5`, `perKmFee: 1.5`, `distanceKm: 5`, `returnFee: 3`, `requiresReturn: true`), `totalValue` resulta em **`15.5`** (`5 + 5 × 1.5 + 3`). O campo `totalValue` **já inclui** `returnValue` e `surchargeValue` quando aplicáveis — o ERP **não** deve somá-los novamente ao valor total.

```http
HTTP/1.1 201 Created
X-Idempotency-Replayed: false
X-Request-Id: 4a1e8f92-3b60-4f7e-9c12-0d55a6e7b890
X-RateLimit-Limit: 60
X-RateLimit-Remaining: 59
X-RateLimit-Reset: 1796501460
Content-Type: application/json

{
  "id": "9f8e7d6c-5b4a-4321-8765-123456789abc",
  "displayNumber": 1042,
  "externalOrderId": "VENDA-2026-000145",
  "externalOrderNumber": "VENDA-2026-000145",
  "partnerSystem": "INOVAFARMA",
  "status": "AWAITING_DRIVER",
  "serviceTypeId": "11111111-1111-4111-8111-111111111111",
  "serviceTypeName": "Motoboy",
  "destinationKnownAtCreation": true,
  "pricingStatus": "CALCULATED",
  "distanceKm": 5,
  "totalValue": 15.5,
  "returnValue": 3,
  "surchargeLabel": null,
  "surchargeValue": null,
  "paymentMethod": "BILLED",
  "requiresReturn": true,
  "urgent": false,
  "recipientName": "Maria Oliveira",
  "recipientPhone": "33999112233",
  "driverNote": "Levar maquininha",
  "customerPaymentMethod": "CARD",
  "cashToReturn": null,
  "failureReason": null,
  "scheduledAt": null,
  "statusChangedAt": "2026-12-05T20:10:00.000Z",
  "createdAt": "2026-12-05T20:10:00.000Z",
  "pickupAddress": {
    "street": "Av. Presidente Vargas",
    "number": "100",
    "complement": "Loja 1",
    "city": "Lajinha",
    "state": "MG",
    "zip": "36980000",
    "referenceNote": null
  },
  "dropoffAddress": {
    "street": "Rua Dr. Adjalme Botelho",
    "number": "210",
    "complement": "Apto 201",
    "city": "Lajinha",
    "state": "MG",
    "zip": "36980000",
    "referenceNote": "Próximo à praça"
  },
  "driver": null,
  "statusHistory": [
    {
      "fromStatus": null,
      "toStatus": "AWAITING_DRIVER",
      "changedAt": "2026-12-05T20:10:00.000Z"
    }
  ]
}
```

### Criação — Modo B (`POST /partner/v1/deliveries`)

Requisição:

```json
{
  "externalOrderId": "VENDA-MODOB-0009",
  "destinationKnownAtCreation": false,
  "referenceAddress": {
    "street": "Córrego do Café",
    "number": "S/N",
    "city": "Lajinha",
    "state": "MG",
    "zip": "36980000",
    "referenceNote": "Segunda casa após a venda"
  },
  "recipientName": "João da Zona Rural",
  "recipientPhone": "33999887766",
  "requiresReturn": false
}
```

Resposta (`201 Created` inicial -> `pricingStatus: "PENDING_DELIVERY"`, `distanceKm: null`, `totalValue: null`; após entrega pelo motoboy passa a `status: "COMPLETED"` e `pricingStatus: "CALCULATED"` com valor calculado por GPS).

### Erro Padronizado (`409 EXTERNAL_ORDER_CONFLICT`)

```http
HTTP/1.1 409 Conflict
X-Request-Id: d2c1b0a9-8765-4321-abcd-ef0123456789
Content-Type: application/json

{
  "error": {
    "code": "EXTERNAL_ORDER_CONFLICT",
    "message": "Já existe uma entrega para este externalOrderId com conteúdo diferente.",
    "retryable": false,
    "requestId": "d2c1b0a9-8765-4321-abcd-ef0123456789"
  }
}
```

### Erro de Validação com Detalhes (`400 VALIDATION_ERROR`)

```http
HTTP/1.1 400 Bad Request
X-Request-Id: f9e8d7c6-1234-4567-89ab-cdef01234567
Content-Type: application/json

{
  "error": {
    "code": "VALIDATION_ERROR",
    "message": "Dados inválidos.",
    "retryable": false,
    "details": [
      {
        "field": "dropoffAddress",
        "message": "Unrecognized key: \"lat\""
      }
    ],
    "requestId": "f9e8d7c6-1234-4567-89ab-cdef01234567"
  }
}
```

---

## 12. Limitações Conhecidas

1. **Escopo funcional:** a Partner API oferece criação avulsa, cotação de Modo A, consulta por polling e cancelamento pré-aceite. Webhooks outbound e criação em lote ficam fora desse escopo.
2. **Cancelamento após aceite:** a Partner API permite cancelar somente em `SCHEDULED` ou `AWAITING_DRIVER`; após aceite pelo motoboy o cancelamento deve ocorrer pela operação da central/ADM.
3. **Semântica de strings vazias vs campos obrigatórios:** no contrato Zod de criação (`createPartnerDeliverySchema`), campos opcionais não aceitam `null`, e campos textuais nomeados (`recipientName`, `driverNote`, `externalOrderNumber`) exigem `.min(1)`; apenas `complement` e `referenceNote` nos endereços aceitam string vazia (`""` / `"   "`), normalizada para `null` em `computePartnerCreateRequestHash()`.
4. **Semântica conservadora de `externalOrderNumber` no hash:** se uma chamada omite `externalOrderNumber` e outra envia explicitamente `externalOrderNumber === externalOrderId`, o hash difere propositalmente (`null` vs valor explícito) para evitar mesclar requisições distintas.
5. **Reutilização de `externalOrderId` pós-cancelamento:** uma entrega cancelada retém o vínculo em `partner_delivery_links`; enviar o mesmo payload retorna replay (`200`) com `status: "CANCELLED"`, enquanto qualquer alteração de payload retorna `409 EXTERNAL_ORDER_CONFLICT`.

---

## 13. Como Executar os Testes E2E (PostgreSQL 17 e Redis 7 Descartáveis)

Nunca aponte os testes E2E para Neon de produção ou bancos compartilhados. Os testes da Partner API exigem PostgreSQL 17 e Redis 7 isolados em portas aleatórias de `127.0.0.1`:

1. Subir dois containers descartáveis (`--rm`, `--pull=never`) com `postgres:17-alpine` (`POSTGRES_HOST_AUTH_METHOD=trust`) e `redis:7-alpine` publicados em `127.0.0.1::5432` e `127.0.0.1::6379`.
2. Aguardar prontidão TCP real do PostgreSQL (`psql -h 127.0.0.1 -U postgres -d partner_e2e_check -Atc "SELECT 1"`) e do Redis (`redis-cli ping`).
3. Definir variáveis isoladas apontando para as portas dinâmicas (`DATABASE_URL`, `DIRECT_URL`, `REDIS_URL`, `JWT_SECRET`, `ADMIN_SEED_EMAIL`, `ADMIN_SEED_PASSWORD`, `PARTNER_RATE_LIMIT_FAILURE_MODE=fallback`, `TRUST_PROXY_HOPS=0`, `THROTTLE_LIMIT=1000`).
4. Executar dentro de `apps/api`:
   ```sh
   pnpm prisma migrate deploy --schema prisma/schema.prisma
   pnpm prisma migrate diff --from-url "$DATABASE_URL" --to-schema-datamodel prisma/schema.prisma --exit-code
   pnpm prisma db seed
   pnpm exec jest --config ./test/jest-e2e.json --runInBand --verbose test/partner-api-auth.e2e-spec.ts
   pnpm exec jest --config ./test/jest-e2e.json --runInBand --verbose test/partner-api-deliveries.e2e-spec.ts
   ```
   > Execute cada arquivo `.e2e-spec.ts` que sobe `AppModule` em processo Jest separado para evitar colisão do singleton do Firebase Admin SDK (`motoboycity-push`).
5. Parar e remover ambos os containers ao final (`docker stop`), confirmando ausência de containers/volumes temporários residuais.

---

## 14. Como Configurar um Ambiente de Homologação (Staging)

1. **Infraestrutura e variáveis de ambiente obrigatórias da API (`apps/api/.env` ou painel do provedor):**
   - `DATABASE_URL` e `DIRECT_URL`: banco PostgreSQL dedicado exclusivamente à homologação (nunca produção).
   - `REDIS_URL`: instância Redis dedicada à homologação (BullMQ + rate limit Partner API).
   - `JWT_SECRET`: segredo forte distinto de produção.
   - `GOOGLE_MAPS_API_KEY`: chave de homologação com Routes API e Geocoding API habilitadas.
   - `TRUST_PROXY_HOPS`: número inteiro exato de proxies confiáveis na borda (ex.: `1` atrás de um único proxy reverso; validar se Cloudflare + Render exige `1` ou `2`).
   - `PARTNER_RATE_LIMIT_FAILURE_MODE`: `fallback` (ou `fail-closed` quando o ambiente exigir bloqueio estrito na queda do Redis).
   - Opcionais de ajuste: `PARTNER_RATE_LIMIT_DEFAULT` (60), `PARTNER_RATE_LIMIT_WINDOW_SECONDS` (60), `PARTNER_AUTH_FAIL_LIMIT` (20), `PARTNER_AUTH_FAIL_WINDOW_SECONDS` (60).
2. **Aplicar schema e bootstrap inicial no banco de homologação:**
   - `pnpm --filter @motoboycity/api prisma migrate deploy`
   - `pnpm --filter @motoboycity/api prisma db seed`
3. **Configurar operação de teste via Admin:**
   - Aprovar a empresa parceira e cadastrar seu endereço primário de coleta (`lat`/`lng` válidos).
   - Garantir `Region` ativa, `ServiceType` ativo, `PricingTable` aplicável com a taxa de retorno acordada para cada modalidade liberada e `PlatformSettings` com `driverCommissionPercentage` e `dispatchOfferTimeoutSeconds` preenchidos.
   - Aprovar ao menos um entregador de teste na mesma `Region`, vincular o `ServiceType` (`PUT /admin/drivers/:id/service-types`) e deixá-lo online no aplicativo ou endpoint de presença para validar o fluxo ponta a ponta (inclusive Modo B via GPS).
4. **Emitir credencial do parceiro:**
   - `POST /admin/companies/:companyId/partner-keys` definindo `partnerSystem` (ex.: `INOVAFARMA`), `scopes` necessários (`["deliveries:create", "deliveries:read", "deliveries:cancel"]`) e opcionalmente `defaultServiceTypeId` e `rateLimitPerMinute`.
   - Entregar a `apiKey` gerada em canal seguro ao time do ERP (lembrando que o segredo é exibido uma única vez).
