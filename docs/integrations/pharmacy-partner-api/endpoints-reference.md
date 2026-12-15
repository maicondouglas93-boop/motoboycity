# Referência dos Endpoints — Partner API MotoBoyCity (`partner/v1`)

> Configure `MOTOBOYCITY_API_URL` e `MOTOBOYCITY_API_KEY` com os valores fornecidos para o ambiente autorizado. Os exemplos usam dados fictícios.

---

## Cabeçalhos Comuns a Todos os Endpoints

| Cabeçalho | Direção | Obrigatório | Descrição |
| --- | --- | --- | --- |
| `Authorization` | Requisição | Condicional | `Bearer <MOTOBOYCITY_API_KEY>`. Se presente, tem precedência estrita (formato inválido retorna `401` sem fallback para `X-API-Key`). |
| `X-API-Key` | Requisição | Condicional | Alternativa quando `Authorization` não é enviado. |
| `Content-Type` | Requisição | Em `POST` com corpo | `application/json`. |
| `X-Request-Id` | Resposta | Sempre | UUID único da requisição para correlação de logs e suporte. |
| `X-RateLimit-Limit` | Resposta | Autenticada | Limite de requisições por janela (`rateLimitPerMinute` da chave). |
| `X-RateLimit-Remaining` | Resposta | Autenticada | Requisições restantes na janela atual. |
| `X-RateLimit-Reset` | Resposta | Autenticada | Timestamp Unix (em segundos) do reset da janela atual. |
| `Retry-After` | Resposta | Em `429` | Tempo recomendado de espera em segundos antes de tentar novamente. |

---

## 1. `GET /partner/v1/me`

### Finalidade e Escopo
- **Finalidade:** validar a API Key ativa e obter os metadados da empresa vinculada, `partnerSystem`, escopos concedidos, modalidade padrão (`defaultServiceTypeId`) e limite efetivo por minuto.
- **Método HTTP:** `GET`
- **Caminho:** `/partner/v1/me`
- **Escopo exigido:** `deliveries:read`

### Parâmetros e Corpo
- **Parâmetros de rota / query:** nenhum.
- **Corpo da requisição:** não aplicável.

### Exemplo de Resposta (`200 OK`)

```json
{
  "apiKeyId": "7c9e6679-7425-40de-944b-e07fc1f90ae7",
  "keyPrefix": "mbc_test_a1b2c3d4",
  "company": {
    "id": "550e8400-e29b-41d4-a716-446655440000",
    "tradeName": "Farmácia Exemplo Ltda"
  },
  "partnerSystem": "ERP_FARMACIA",
  "scopes": [
    "deliveries:create",
    "deliveries:read",
    "deliveries:cancel"
  ],
  "defaultServiceTypeId": "11111111-1111-4111-8111-111111111111",
  "rateLimitPerMinute": 60
}
```

### Códigos HTTP Possíveis

| HTTP | `error.code` | Motivo |
| --- | --- | --- |
| `200` | — | Credencial válida e empresa ativa |
| `401` | `UNAUTHORIZED` | Chave ausente, malformada, inválida, revogada, expirada ou de outro ambiente |
| `403` | `INSUFFICIENT_SCOPE` | Credencial não possui `deliveries:read` |
| `403` | `COMPANY_NOT_ACTIVE` | Empresa vinculada não está com status `ACTIVE` |
| `429` | `RATE_LIMIT_EXCEEDED` | Cota por minuto ou limite de falhas `401` por IP excedido (`retryable: true`) |
| `500` | `INTERNAL_ERROR` | Erro interno inesperado |
| `503` | `SERVICE_UNAVAILABLE` | Controle de cota em modo `fail-closed` indisponível (`retryable: true`) |

### Regras e Restrições
- Nunca expõe `keyHash`, segredo completo da API Key nem `companyRegionId`.
- Se `defaultServiceTypeId` for `null`, toda chamada a `POST /partner/v1/deliveries` precisará enviar `serviceTypeId` explicitamente.

### Exemplo de Utilização

```sh
curl -sS -X GET "$MOTOBOYCITY_API_URL/partner/v1/me" \
  -H "Authorization: Bearer $MOTOBOYCITY_API_KEY"
```

---

## `POST /partner/v1/quotes`

Use `quotes:read` para consultar o preço do Modo A. Envie `externalOrderId`, `dropoffAddress`, `requiresReturn` e, quando aplicáveis, `serviceTypeId` e `scheduledAt`. A resposta `200` traz o custo da corrida para a empresa em BRL, a distância, o `serviceTypeId`, o `quoteToken` e o `expiresAt`. A cotação vale por 15 minutos.

Para confirmar o preço, envie o token à criação com a modalidade retornada e os mesmos dados da cotação. Em `422 QUOTE_EXPIRED`, `INVALID_QUOTE` ou `QUOTE_PICKUP_CHANGED`, solicite nova cotação. O replay de uma entrega já criada usa o payload original e segue disponível depois da validade.

## 2. `POST /partner/v1/deliveries`

### Finalidade e Escopo
- **Finalidade:** criar uma entrega no MotoBoyCity em **Modo A** (`destinationKnownAtCreation: true` ou omitido) ou **Modo B** (`destinationKnownAtCreation: false`) com proteção contra duplicidade.
- **Método HTTP:** `POST`
- **Caminho:** `/partner/v1/deliveries`
- **Escopo exigido:** `deliveries:create`

### Cabeçalhos Específicos e Parâmetros

| Nome | Local | Obrigatório | Regra |
| --- | --- | --- | --- |
| `Idempotency-Key` | Header | Recomendado | String de `1` a `128` caracteres após `trim`. Enviar no máximo um cabeçalho por requisição. |
| `X-Idempotency-Replayed` | Header (resposta) | Sempre (`200`/`201`) | `"false"` quando criada agora (`201 Created`); `"true"` no replay idempotente (`200 OK`). |

### Corpo da Requisição (JSON)

> **Validação estrita (`.strict()`):** propriedades não declaradas na tabela abaixo causam `400 VALIDATION_ERROR`. Em especial, **não envie `lat` nem `lng`**.

| Campo | Tipo | Obrigatório | Regra / Limites |
| --- | --- | --- | --- |
| `externalOrderId` | `string` | **Sim** | `1` a `100` caracteres após `trim`. Único por `(companyId, partnerSystem)`. |
| `serviceTypeId` | `string (UUID)` | Condicional | UUID válido da modalidade. Opcional se a API Key tiver `defaultServiceTypeId`. |
| `destinationKnownAtCreation` | `boolean` | Não | Padrão: `true` (**Modo A**). Envie `false` para **Modo B**. |
| `dropoffAddress` | `object` | **Sim no Modo A** / **Proibido no Modo B** | Endereço textual de entrega (`street`, `number`, `city`, `state`, `zip`, opcionais `complement`, `referenceNote`). |
| `referenceAddress` | `object` | **Proibido no Modo A** / Opcional no Modo B | Endereço textual auxiliar quando o destino exato será definido na entrega. |
| `recipientName` | `string` | Não | `1` a `120` caracteres após `trim`. |
| `recipientPhone` | `string` | Não | `8` a `20` caracteres após `trim`. |
| `externalOrderNumber` | `string` | Não | `1` a `80` caracteres após `trim`. Se omitido, assume `externalOrderId.slice(0, 80)`. |
| `driverNote` | `string` | Não | `1` a `500` caracteres após `trim`. |
| `customerPaymentMethod` | `string enum` | Não | `"PREPAID"`, `"CARD"`, `"CASH"` ou `"PIX"`. |
| `requiresReturn` | `boolean` | Não | Padrão: `false`. Quando `true`, indica retorno obrigatório do entregador à loja. |
| `urgent` | `boolean` | Não | Padrão: `false`. |
| `scheduledAt` | `string (ISO 8601)` | Não | Data/hora futura com fuso ou `Z` (ex.: `"2026-12-20T15:00:00.000Z"`). Define status inicial `SCHEDULED`. |

**Campos dos objetos `dropoffAddress` e `referenceAddress` (também `.strict()`):**

| Campo | Tipo | Obrigatório | Regra |
| --- | --- | --- | --- |
| `street` | `string` | **Sim** | Mínimo `1` caractere após `trim` |
| `number` | `string` | **Sim** | Mínimo `1` caractere após `trim` |
| `complement` | `string` | Não | Máximo `120` caracteres |
| `city` | `string` | **Sim** | Mínimo `1` caractere após `trim` |
| `state` | `string` | **Sim** | Exatamente `2` letras (ex.: `"SP"`, `"MG"`) |
| `zip` | `string` | **Sim** | `8` a `9` caracteres (ex.: `"01001000"` ou `"01001-000"`) |
| `referenceNote` | `string` | Não | Máximo `300` caracteres |

#### Exemplo de Requisição — Modo A (destino conhecido na criação)

```json
{
  "externalOrderId": "VENDA-2026-000101",
  "destinationKnownAtCreation": true,
  "dropoffAddress": {
    "street": "Avenida Brasil",
    "number": "500",
    "complement": "Apto 12",
    "city": "São Paulo",
    "state": "SP",
    "zip": "01001000",
    "referenceNote": "Portaria lateral"
  },
  "recipientName": "Maria Oliveira",
  "recipientPhone": "11900000001",
  "driverNote": "Pedido frágil — manter caixa na vertical",
  "customerPaymentMethod": "PIX",
  "requiresReturn": true,
  "urgent": false
}
```

#### Exemplo de Resposta — Modo A (`201 Created`, header `X-Idempotency-Replayed: false`)

```json
{
  "id": "b62f1a9c-3c40-4d85-9e2a-123456789001",
  "displayNumber": 1042,
  "externalOrderId": "VENDA-2026-000101",
  "externalOrderNumber": "VENDA-2026-000101",
  "partnerSystem": "ERP_FARMACIA",
  "status": "AWAITING_DRIVER",
  "serviceTypeId": "11111111-1111-4111-8111-111111111111",
  "serviceTypeName": "Motoboy Padrão",
  "destinationKnownAtCreation": true,
  "pricingStatus": "CALCULATED",
  "distanceKm": 4.2,
  "totalValue": 17.4,
  "returnValue": 5,
  "surchargeLabel": null,
  "surchargeValue": null,
  "paymentMethod": "BILLED",
  "requiresReturn": true,
  "urgent": false,
  "recipientName": "Maria Oliveira",
  "customerPaymentMethod": "PIX",
  "scheduledAt": null,
  "statusChangedAt": "2026-12-07T16:00:00.000Z",
  "createdAt": "2026-12-07T16:00:00.000Z",
  "recipientPhone": "11900000001",
  "driverNote": "Pedido frágil — manter caixa na vertical",
  "cashToReturn": null,
  "failureReason": null,
  "pickupAddress": {
    "street": "Avenida Central",
    "number": "100",
    "complement": "Loja A",
    "city": "São Paulo",
    "state": "SP",
    "zip": "01000000",
    "referenceNote": null
  },
  "dropoffAddress": {
    "street": "Avenida Brasil",
    "number": "500",
    "complement": "Apto 12",
    "city": "São Paulo",
    "state": "SP",
    "zip": "01001000",
    "referenceNote": "Portaria lateral"
  },
  "driver": null,
  "statusHistory": [
    {
      "fromStatus": null,
      "toStatus": "AWAITING_DRIVER",
      "changedAt": "2026-12-07T16:00:00.000Z"
    }
  ]
}
```

#### Exemplo de Requisição e Resposta — Modo B (destino não conhecido na criação)

```json
{
  "externalOrderId": "VENDA-2026-000102",
  "destinationKnownAtCreation": false,
  "referenceAddress": {
    "street": "Rua das Acácias",
    "number": "220",
    "city": "São Paulo",
    "state": "SP",
    "zip": "01002000",
    "referenceNote": "Próximo à praça"
  },
  "recipientName": "Carlos Santos",
  "recipientPhone": "11900000002",
  "driverNote": "Confirmar ponto exato com destinatário",
  "customerPaymentMethod": "CARD",
  "requiresReturn": false
}
```

Resposta (`201 Created`):

```json
{
  "id": "c73e2b1d-4d51-4e96-af3b-123456789002",
  "displayNumber": 1043,
  "externalOrderId": "VENDA-2026-000102",
  "externalOrderNumber": "VENDA-2026-000102",
  "partnerSystem": "ERP_FARMACIA",
  "status": "AWAITING_DRIVER",
  "serviceTypeId": "11111111-1111-4111-8111-111111111111",
  "serviceTypeName": "Motoboy Padrão",
  "destinationKnownAtCreation": false,
  "pricingStatus": "PENDING_DELIVERY",
  "distanceKm": null,
  "totalValue": null,
  "returnValue": null,
  "surchargeLabel": null,
  "surchargeValue": null,
  "paymentMethod": "BILLED",
  "requiresReturn": false,
  "urgent": false,
  "recipientName": "Carlos Santos",
  "customerPaymentMethod": "CARD",
  "scheduledAt": null,
  "statusChangedAt": "2026-12-07T16:05:00.000Z",
  "createdAt": "2026-12-07T16:05:00.000Z",
  "recipientPhone": "11900000002",
  "driverNote": "Confirmar ponto exato com destinatário",
  "cashToReturn": null,
  "failureReason": null,
  "pickupAddress": {
    "street": "Avenida Central",
    "number": "100",
    "complement": "Loja A",
    "city": "São Paulo",
    "state": "SP",
    "zip": "01000000",
    "referenceNote": null
  },
  "dropoffAddress": {
    "street": "Rua das Acácias",
    "number": "220",
    "complement": null,
    "city": "São Paulo",
    "state": "SP",
    "zip": "01002000",
    "referenceNote": "Próximo à praça"
  },
  "driver": null,
  "statusHistory": [
    {
      "fromStatus": null,
      "toStatus": "AWAITING_DRIVER",
      "changedAt": "2026-12-07T16:05:00.000Z"
    }
  ]
}
```

### Códigos HTTP Possíveis

| HTTP | `error.code` | `retryable` | Motivo |
| --- | --- | --- | --- |
| `201` | — | — | Entrega criada (`X-Idempotency-Replayed: false`) |
| `200` | — | — | Replay idempotente (`X-Idempotency-Replayed: true`) |
| `400` | `VALIDATION_ERROR` | `false` | Payload, header `Idempotency-Key` ou campos extras (`lat`/`lng`) inválidos |
| `401` | `UNAUTHORIZED` | `false` | Credencial ausente, inválida, revogada ou expirada |
| `403` | `INSUFFICIENT_SCOPE` / `COMPANY_NOT_ACTIVE` | `false` | Sem escopo `deliveries:create` ou empresa inativa/suspensa |
| `409` | `EXTERNAL_ORDER_CONFLICT` | `false` | Mesmo `externalOrderId` reenviado com payload divergente |
| `409` | `IDEMPOTENCY_KEY_REUSED` | `false` | Mesma `Idempotency-Key` reutilizada em outro `externalOrderId` ou payload |
| `409` | `SERVICE_CLOSED` | `true` | Plataforma com recebimento de pedidos encerrado temporariamente |
| `409` | `OUTSIDE_BUSINESS_HOURS` | `false` | Fora do horário de funcionamento configurado |
| `422` | `UNROUTABLE_ADDRESS` | `false` | Destino sem confirmação ou sem rota válida no serviço de mapas (Modo A) |
| `422` | `SERVICE_TYPE_UNAVAILABLE` | `false` | `serviceTypeId` ausente (sem padrão na chave) ou modalidade inativa/inexistente |
| `422` | `PRICING_NOT_CONFIGURED` | `false` | Tabela de preços, região ou configuração tarifária não ativa para a empresa |
| `422` | `RETURN_NOT_SUPPORTED` | `false` | A tabela efetiva da empresa para a modalidade está sem tarifa de retorno, inclusive se `requiresReturn: false` |
| `422` | `PICKUP_ADDRESS_NOT_CONFIGURED` | `false` | Empresa sem endereço primário de coleta cadastrado |
| `422` | `DISPATCH_NOT_CONFIGURED` | `false` | Parâmetro operacional de despacho ausente na plataforma |
| `429` | `RATE_LIMIT_EXCEEDED` | `true` | Cota por minuto da credencial excedida |
| `500` | `INTERNAL_ERROR` | `false` | Erro interno inesperado (ou Modo A sem chave de mapas configurada) |
| `503` | `MAPS_UNAVAILABLE` / `SERVICE_UNAVAILABLE` | `true` | Serviço de mapas ou controle de cota indisponível temporariamente |

### Regras e Restrições
- `totalValue` **já soma** `returnValue` e eventual `surchargeValue` quando aplicável; nunca somar `totalValue + returnValue` no cliente.
- Se `requiresReturn` for `false`, `returnValue` na resposta é `null` (no Modo A sem retorno ou no Modo B).
- A resposta nunca expõe dados internos como `driverValue`, `platformValue`, CPF, telefone interno ou coordenadas `lat`/`lng`.

### Exemplo de Utilização

```sh
curl -sS -i -X POST "$MOTOBOYCITY_API_URL/partner/v1/deliveries" \
  -H "Authorization: Bearer $MOTOBOYCITY_API_KEY" \
  -H "Content-Type: application/json" \
  -H "Idempotency-Key: erp-venda-2026-000102" \
  -d '{
    "externalOrderId": "VENDA-2026-000102",
    "destinationKnownAtCreation": false,
    "referenceAddress": {
      "street": "Rua das Acácias",
      "number": "220",
      "city": "São Paulo",
      "state": "SP",
      "zip": "01002000"
    },
    "recipientName": "Carlos Santos",
    "requiresReturn": false
  }'
```

---

## 3. `GET /partner/v1/deliveries`

### Finalidade e Escopo
- **Finalidade:** listar entregas criadas pela combinação `(empresa, partnerSystem)` autenticada, com filtros e paginação.
- **Método HTTP:** `GET`
- **Caminho:** `/partner/v1/deliveries`
- **Escopo exigido:** `deliveries:read`

### Query Parameters (`.strict()` — parâmetros extras são rejeitados com `400`)

| Parâmetro | Tipo | Obrigatório | Regra |
| --- | --- | --- | --- |
| `page` | inteiro | Não | Mínimo `1`, padrão `1` |
| `pageSize` | inteiro | Não | `1` a `50`, padrão `20` |
| `status` | `enum` | Não | Um de: `SCHEDULED`, `AWAITING_DRIVER`, `ACCEPTED`, `COLLECTED`, `DELIVERED`, `FAILED`, `COMPLETED`, `CANCELLED`, `AWAITING_PAYMENT` |
| `externalOrderId` | `string` | Não | `1` a `100` caracteres após `trim` |
| `from` | `string (AAAA-MM-DD)` | Não | Data inicial no fuso `America/Sao_Paulo` |
| `to` | `string (AAAA-MM-DD)` | Não | Data final no fuso `America/Sao_Paulo` (exige `from <= to`) |

### Corpo da Requisição
Não aplicável.

### Exemplo de Resposta (`200 OK`)

```json
{
  "items": [
    {
      "id": "b62f1a9c-3c40-4d85-9e2a-123456789001",
      "displayNumber": 1042,
      "externalOrderId": "VENDA-2026-000101",
      "externalOrderNumber": "VENDA-2026-000101",
      "partnerSystem": "ERP_FARMACIA",
      "status": "ACCEPTED",
      "serviceTypeId": "11111111-1111-4111-8111-111111111111",
      "serviceTypeName": "Motoboy Padrão",
      "destinationKnownAtCreation": true,
      "pricingStatus": "CALCULATED",
      "distanceKm": 4.2,
      "totalValue": 17.4,
      "returnValue": 5,
      "surchargeLabel": null,
      "surchargeValue": null,
      "paymentMethod": "BILLED",
      "requiresReturn": true,
      "urgent": false,
      "recipientName": "Maria Oliveira",
      "customerPaymentMethod": "PIX",
      "scheduledAt": null,
      "statusChangedAt": "2026-12-07T16:02:00.000Z",
      "createdAt": "2026-12-07T16:00:00.000Z"
    }
  ],
  "page": 1,
  "pageSize": 20,
  "total": 1
}
```

### Códigos HTTP Possíveis

| HTTP | `error.code` | Motivo |
| --- | --- | --- |
| `200` | — | Listagem retornada (pode vir com `items: []` e `total: 0`) |
| `400` | `VALIDATION_ERROR` | Paginação, `status`, formato de data (`from`/`to`), intervalo `from > to` ou query param extra inválido |
| `401` | `UNAUTHORIZED` | Credencial ausente ou inválida |
| `403` | `INSUFFICIENT_SCOPE` / `COMPANY_NOT_ACTIVE` | Sem escopo `deliveries:read` ou empresa inativa |
| `429` | `RATE_LIMIT_EXCEEDED` | Cota por minuto excedida (`retryable: true`) |
| `500` / `503` | `INTERNAL_ERROR` / `SERVICE_UNAVAILABLE` | Falha interna ou indisponibilidade temporária |

### Regras e Restrições
- Ordenação fixa: `createdAt DESC`, `id DESC`.
- Os itens da lista trazem o resumo (`PartnerDeliveryListItem`), sem `addresses`, `driver` e `statusHistory`; para detalhamento completo, consulte os endpoints individuais.

### Exemplo de Utilização

```sh
curl -sS -X GET "$MOTOBOYCITY_API_URL/partner/v1/deliveries?page=1&pageSize=20&status=ACCEPTED" \
  -H "Authorization: Bearer $MOTOBOYCITY_API_KEY"
```

---

## 4. `GET /partner/v1/deliveries/by-external-id/:externalOrderId`

### Finalidade e Escopo
- **Finalidade:** consultar o detalhe completo de uma entrega usando o identificador externo (`externalOrderId`) gerado pelo sistema da farmácia.
- **Método HTTP:** `GET`
- **Caminho:** `/partner/v1/deliveries/by-external-id/:externalOrderId`
- **Escopo exigido:** `deliveries:read`

### Parâmetros de Rota e Corpo
- **Parâmetro de rota `:externalOrderId`:** `string` obrigatória (`1` a `100` caracteres após `trim`). Deve ser URL-encoded se contiver caracteres especiais.
- **Corpo da requisição:** não aplicável.

### Exemplo de Resposta (`200 OK`)

Mesmo contrato completo `PartnerDeliveryResponse` de `GET /partner/v1/deliveries/:id`:

```json
{
  "id": "b62f1a9c-3c40-4d85-9e2a-123456789001",
  "displayNumber": 1042,
  "externalOrderId": "VENDA-2026-000101",
  "externalOrderNumber": "VENDA-2026-000101",
  "partnerSystem": "ERP_FARMACIA",
  "status": "COMPLETED",
  "serviceTypeId": "11111111-1111-4111-8111-111111111111",
  "serviceTypeName": "Motoboy Padrão",
  "destinationKnownAtCreation": true,
  "pricingStatus": "CALCULATED",
  "distanceKm": 4.2,
  "totalValue": 17.4,
  "returnValue": 5,
  "surchargeLabel": null,
  "surchargeValue": null,
  "paymentMethod": "BILLED",
  "requiresReturn": true,
  "urgent": false,
  "recipientName": "Maria Oliveira",
  "customerPaymentMethod": "PIX",
  "scheduledAt": null,
  "statusChangedAt": "2026-12-07T16:28:00.000Z",
  "createdAt": "2026-12-07T16:00:00.000Z",
  "recipientPhone": "11900000001",
  "driverNote": "Pedido frágil — manter caixa na vertical",
  "cashToReturn": null,
  "failureReason": null,
  "pickupAddress": {
    "street": "Avenida Central",
    "number": "100",
    "complement": "Loja A",
    "city": "São Paulo",
    "state": "SP",
    "zip": "01000000",
    "referenceNote": null
  },
  "dropoffAddress": {
    "street": "Avenida Brasil",
    "number": "500",
    "complement": "Apto 12",
    "city": "São Paulo",
    "state": "SP",
    "zip": "01001000",
    "referenceNote": "Portaria lateral"
  },
  "driver": {
    "name": "João Entregador Exemplo"
  },
  "statusHistory": [
    {
      "fromStatus": null,
      "toStatus": "AWAITING_DRIVER",
      "changedAt": "2026-12-07T16:00:00.000Z"
    },
    {
      "fromStatus": "AWAITING_DRIVER",
      "toStatus": "ACCEPTED",
      "changedAt": "2026-12-07T16:02:00.000Z"
    },
    {
      "fromStatus": "ACCEPTED",
      "toStatus": "COLLECTED",
      "changedAt": "2026-12-07T16:10:00.000Z"
    },
    {
      "fromStatus": "COLLECTED",
      "toStatus": "DELIVERED",
      "changedAt": "2026-12-07T16:20:00.000Z"
    },
    {
      "fromStatus": "DELIVERED",
      "toStatus": "COMPLETED",
      "changedAt": "2026-12-07T16:28:00.000Z"
    }
  ]
}
```

### Códigos HTTP Possíveis

| HTTP | `error.code` | Motivo |
| --- | --- | --- |
| `200` | — | Entrega encontrada no escopo `(empresa, partnerSystem)` |
| `400` | `VALIDATION_ERROR` | `:externalOrderId` inválido (vazio ou acima de 100 chars) |
| `401` | `UNAUTHORIZED` | Credencial ausente ou inválida |
| `403` | `INSUFFICIENT_SCOPE` / `COMPANY_NOT_ACTIVE` | Sem escopo `deliveries:read` ou empresa inativa |
| `404` | `DELIVERY_NOT_FOUND` | Pedido não encontrado no escopo desta credencial |
| `429` | `RATE_LIMIT_EXCEEDED` | Cota por minuto excedida (`retryable: true`) |
| `500` / `503` | `INTERNAL_ERROR` / `SERVICE_UNAVAILABLE` | Falha interna ou indisponibilidade temporária |

### Regras e Restrições
- Não encontra entregas criadas por outra empresa, por outro `partnerSystem` ou fora da Partner API (`404 DELIVERY_NOT_FOUND`).

### Exemplo de Utilização

```sh
curl -sS -X GET "$MOTOBOYCITY_API_URL/partner/v1/deliveries/by-external-id/VENDA-2026-000101" \
  -H "Authorization: Bearer $MOTOBOYCITY_API_KEY"
```

---

## 5. `GET /partner/v1/deliveries/:id`

### Finalidade e Escopo
- **Finalidade:** consultar o detalhe operacional completo de uma entrega específica pelo UUID gerado pelo MotoBoyCity.
- **Método HTTP:** `GET`
- **Caminho:** `/partner/v1/deliveries/:id`
- **Escopo exigido:** `deliveries:read`

### Parâmetros de Rota e Corpo
- **Parâmetro de rota `:id`:** UUID válido da entrega (`400 VALIDATION_ERROR` caso não seja um UUID).
- **Corpo da requisição:** não aplicável.

### Exemplo de Resposta (`200 OK`)

```json
{
  "id": "c73e2b1d-4d51-4e96-af3b-123456789002",
  "displayNumber": 1043,
  "externalOrderId": "VENDA-2026-000102",
  "externalOrderNumber": "VENDA-2026-000102",
  "partnerSystem": "ERP_FARMACIA",
  "status": "FAILED",
  "serviceTypeId": "11111111-1111-4111-8111-111111111111",
  "serviceTypeName": "Motoboy Padrão",
  "destinationKnownAtCreation": false,
  "pricingStatus": "CALCULATED",
  "distanceKm": 3.8,
  "totalValue": 16.6,
  "returnValue": 5,
  "surchargeLabel": null,
  "surchargeValue": null,
  "paymentMethod": "BILLED",
  "requiresReturn": false,
  "urgent": false,
  "recipientName": "Carlos Santos",
  "customerPaymentMethod": "CARD",
  "scheduledAt": null,
  "statusChangedAt": "2026-12-07T16:22:00.000Z",
  "createdAt": "2026-12-07T16:05:00.000Z",
  "recipientPhone": "11900000002",
  "driverNote": "Confirmar ponto exato com destinatário",
  "cashToReturn": null,
  "failureReason": "RECIPIENT_ABSENT",
  "pickupAddress": {
    "street": "Avenida Central",
    "number": "100",
    "complement": "Loja A",
    "city": "São Paulo",
    "state": "SP",
    "zip": "01000000",
    "referenceNote": null
  },
  "dropoffAddress": {
    "street": "Rua das Acácias",
    "number": "220",
    "complement": null,
    "city": "São Paulo",
    "state": "SP",
    "zip": "01002000",
    "referenceNote": "Próximo à praça"
  },
  "driver": {
    "name": "João Entregador Exemplo"
  },
  "statusHistory": [
    {
      "fromStatus": null,
      "toStatus": "AWAITING_DRIVER",
      "changedAt": "2026-12-07T16:05:00.000Z"
    },
    {
      "fromStatus": "AWAITING_DRIVER",
      "toStatus": "ACCEPTED",
      "changedAt": "2026-12-07T16:07:00.000Z"
    },
    {
      "fromStatus": "ACCEPTED",
      "toStatus": "COLLECTED",
      "changedAt": "2026-12-07T16:12:00.000Z"
    },
    {
      "fromStatus": "COLLECTED",
      "toStatus": "FAILED",
      "changedAt": "2026-12-07T16:22:00.000Z"
    }
  ]
}
```

### Códigos HTTP Possíveis

| HTTP | `error.code` | Motivo |
| --- | --- | --- |
| `200` | — | Detalhe retornado |
| `400` | `VALIDATION_ERROR` | `:id` não é um UUID válido |
| `401` | `UNAUTHORIZED` | Credencial ausente ou inválida |
| `403` | `INSUFFICIENT_SCOPE` / `COMPANY_NOT_ACTIVE` | Sem escopo `deliveries:read` ou empresa inativa |
| `404` | `DELIVERY_NOT_FOUND` | Entrega inexistente ou pertencente a outra empresa/sistema/canal |
| `429` | `RATE_LIMIT_EXCEEDED` | Cota por minuto excedida (`retryable: true`) |
| `500` / `503` | `INTERNAL_ERROR` / `SERVICE_UNAVAILABLE` | Falha interna ou indisponibilidade temporária |

### Regras e Restrições
- `driver` retorna `null` antes do aceite; após o aceite, retorna apenas `{ "name": "..." }` (sem telefone, e-mail, CPF ou ID do entregador).
- `failureReason` assume `null` ou um dos valores `"RECIPIENT_ABSENT"`, `"ADDRESS_NOT_FOUND"`, `"RECIPIENT_REFUSED"`, `"OTHER"`.

### Exemplo de Utilização

```sh
curl -sS -X GET "$MOTOBOYCITY_API_URL/partner/v1/deliveries/c73e2b1d-4d51-4e96-af3b-123456789002" \
  -H "Authorization: Bearer $MOTOBOYCITY_API_KEY"
```

---

## 6. `POST /partner/v1/deliveries/:id/cancel`

### Finalidade e Escopo
- **Finalidade:** solicitar o cancelamento de uma entrega ainda elegível (`SCHEDULED` ou `AWAITING_DRIVER`).
- **Método HTTP:** `POST`
- **Caminho:** `/partner/v1/deliveries/:id/cancel`
- **Escopo exigido:** `deliveries:cancel`

### Parâmetros de Rota e Corpo da Requisição

| Campo | Local | Obrigatório | Regra |
| --- | --- | --- | --- |
| `:id` | Path param | **Sim** | UUID válido da entrega |
| `reason` | Body JSON | Não | `string` de `3` a `300` caracteres após `trim`. Corpo `{}` ou omitido é aceito. Campos extras são rejeitados (`400`). |

#### Exemplo de Requisição

```json
{
  "reason": "Cliente solicitou cancelamento antes da saída"
}
```

#### Exemplo de Resposta (`200 OK`)

Retorna o detalhe atualizado (`PartnerDeliveryResponse`) com `"status": "CANCELLED"` e o novo item em `statusHistory`:

```json
{
  "id": "b62f1a9c-3c40-4d85-9e2a-123456789001",
  "displayNumber": 1042,
  "externalOrderId": "VENDA-2026-000101",
  "externalOrderNumber": "VENDA-2026-000101",
  "partnerSystem": "ERP_FARMACIA",
  "status": "CANCELLED",
  "serviceTypeId": "11111111-1111-4111-8111-111111111111",
  "serviceTypeName": "Motoboy Padrão",
  "destinationKnownAtCreation": true,
  "pricingStatus": "CALCULATED",
  "distanceKm": 4.2,
  "totalValue": 17.4,
  "returnValue": 5,
  "surchargeLabel": null,
  "surchargeValue": null,
  "paymentMethod": "BILLED",
  "requiresReturn": true,
  "urgent": false,
  "recipientName": "Maria Oliveira",
  "customerPaymentMethod": "PIX",
  "scheduledAt": null,
  "statusChangedAt": "2026-12-07T16:01:00.000Z",
  "createdAt": "2026-12-07T16:00:00.000Z",
  "recipientPhone": "11900000001",
  "driverNote": "Pedido frágil — manter caixa na vertical",
  "cashToReturn": null,
  "failureReason": null,
  "pickupAddress": {
    "street": "Avenida Central",
    "number": "100",
    "complement": "Loja A",
    "city": "São Paulo",
    "state": "SP",
    "zip": "01000000",
    "referenceNote": null
  },
  "dropoffAddress": {
    "street": "Avenida Brasil",
    "number": "500",
    "complement": "Apto 12",
    "city": "São Paulo",
    "state": "SP",
    "zip": "01001000",
    "referenceNote": "Portaria lateral"
  },
  "driver": null,
  "statusHistory": [
    {
      "fromStatus": null,
      "toStatus": "AWAITING_DRIVER",
      "changedAt": "2026-12-07T16:00:00.000Z"
    },
    {
      "fromStatus": "AWAITING_DRIVER",
      "toStatus": "CANCELLED",
      "changedAt": "2026-12-07T16:01:00.000Z"
    }
  ]
}
```

### Códigos HTTP Possíveis

| HTTP | `error.code` | `retryable` | Motivo |
| --- | --- | --- | --- |
| `200` | — | — | Cancelada agora ou já estava `CANCELLED` (idempotente) |
| `400` | `VALIDATION_ERROR` | `false` | `:id` inválido, `reason` < 3 ou > 300 chars ou campo extra |
| `401` | `UNAUTHORIZED` | `false` | Credencial ausente ou inválida |
| `403` | `INSUFFICIENT_SCOPE` / `COMPANY_NOT_ACTIVE` | `false` | Sem escopo `deliveries:cancel` ou empresa inativa |
| `404` | `DELIVERY_NOT_FOUND` | `false` | Entrega não encontrada no escopo da credencial |
| `409` | `DELIVERY_NOT_CANCELLABLE` | `false` | Entrega em `ACCEPTED`, `COLLECTED`, `DELIVERED`, `FAILED` ou pertencente a lote |
| `409` | `DELIVERY_ALREADY_COMPLETED` | `false` | Entrega já finalizada (`COMPLETED`) |
| `429` | `RATE_LIMIT_EXCEEDED` | `true` | Cota por minuto excedida |
| `500` / `503` | `INTERNAL_ERROR` / `SERVICE_UNAVAILABLE` | `false` / `true` | Erro interno ou indisponibilidade temporária |

### Regras e Restrições
- Não há prazo manual de timeout além da própria transição operacional: enquanto estiver em `SCHEDULED` ou `AWAITING_DRIVER` (e fora de lote), pode ser cancelada; se um entregador aceitar milissegundos antes, a transação concorrente resolve de forma atômica e o cancelamento retorna `409 DELIVERY_NOT_CANCELLABLE`.

### Exemplo de Utilização

```sh
curl -sS -X POST "$MOTOBOYCITY_API_URL/partner/v1/deliveries/b62f1a9c-3c40-4d85-9e2a-123456789001/cancel" \
  -H "Authorization: Bearer $MOTOBOYCITY_API_KEY" \
  -H "Content-Type: application/json" \
  -d '{"reason": "Cliente solicitou cancelamento antes da saída"}'
```

---

## 7. Referência Rápida de Códigos de Erro (`error.code`)

| HTTP | `error.code` | `retryable` | Ação recomendada no ERP |
| --- | --- | --- | --- |
| `400` | `VALIDATION_ERROR` | `false` | Corrigir payload/parâmetros segundo `error.details` |
| `401` | `UNAUTHORIZED` | `false` | Conferir API Key, cabeçalho `Authorization`/`X-API-Key` e ambiente |
| `403` | `INSUFFICIENT_SCOPE` | `false` | Verificar escopos da credencial em `GET /partner/v1/me` |
| `403` | `COMPANY_NOT_ACTIVE` | `false` | Contatar o suporte do MotoBoyCity para regularização cadastral |
| `404` | `DELIVERY_NOT_FOUND` | `false` | Conferir UUID / `externalOrderId` no escopo da credencial |
| `409` | `EXTERNAL_ORDER_CONFLICT` | `false` | Gerar novo `externalOrderId` se os dados do pedido mudaram |
| `409` | `IDEMPOTENCY_KEY_REUSED` | `false` | Gerar nova `Idempotency-Key` para outro pedido |
| `409` | `DELIVERY_NOT_CANCELLABLE` | `false` | Atualizar status via `GET /:id` e informar operador que já saiu |
| `409` | `DELIVERY_ALREADY_COMPLETED` | `false` | Tratar entrega como concluída no ERP |
| `409` | `OUTSIDE_BUSINESS_HOURS` | `false` | Avisar operador ou agendar via `scheduledAt` quando aplicável |
| `409` | `SERVICE_CLOSED` | `true` | Aguardar reabertura operacional ou notificar operador |
| `422` | `UNROUTABLE_ADDRESS` | `false` | Revisar endereço textual ou avaliar fluxo no Modo B |
| `422` | `SERVICE_TYPE_UNAVAILABLE` | `false` | Informar `serviceTypeId` válido ou configurar padrão na chave |
| `422` | `PRICING_NOT_CONFIGURED` | `false` | Solicitar conferência de tabela/região ao suporte MotoBoyCity |
| `422` | `RETURN_NOT_SUPPORTED` | `false` | Solicite ao MotoBoyCity a configuração comercial da tarifa de retorno na tabela da modalidade antes de reenviar |
| `422` | `PICKUP_ADDRESS_NOT_CONFIGURED` | `false` | Cadastrar endereço primário da empresa no painel MotoBoyCity |
| `422` | `DISPATCH_NOT_CONFIGURED` | `false` | Contatar suporte MotoBoyCity |
| `429` | `RATE_LIMIT_EXCEEDED` | `true` | Aguardar `Retry-After` segundos e reduzir cadência |
| `500` | `INTERNAL_ERROR` | `false` | Registrar `error.requestId` e acionar suporte se persistir |
| `503` | `MAPS_UNAVAILABLE` | `true` | Aplicar retentativa com backoff mantendo payload e `Idempotency-Key` |
| `503` | `SERVICE_UNAVAILABLE` | `true` | Aplicar retentativa com backoff respeitando idempotência |
