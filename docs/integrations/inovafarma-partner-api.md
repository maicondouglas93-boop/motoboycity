# Guia de Integração — Partner API MOTOboyCity (`partner/v1`)

> Guia técnico destinado aos desenvolvedores do ERP (**Inovafarma** e sistemas parceiros) para integração com a Partner API do MOTOboyCity.
>
> **Artefatos complementares deste pacote:**
> - Especificação OpenAPI 3.1: [`../openapi/partner-api.yaml`](../openapi/partner-api.yaml)
> - Coleção Postman: [`../postman/MotoboyCity-Partner-API.postman_collection.json`](../postman/MotoboyCity-Partner-API.postman_collection.json)
> - Checklist de Homologação: [`inovafarma-homologation-checklist.md`](./inovafarma-homologation-checklist.md)

---

## A. Visão geral

### O que a API faz
A Partner API (`/partner/v1`) permite que o seu ERP crie solicitações de entrega no MOTOboyCity, consulte andamento/valores e solicite cancelamento antes do aceite do entregador, utilizando exatamente o mesmo fluxo operacional e financeiro da empresa na plataforma.

### Como o ERP se comunica
- Toda comunicação é **HTTPS REST/JSON**, iniciada pelo servidor do ERP (ou serviço integrador local/nuvem do ERP).
- Todas as entregas criadas pela credencial ficam isoladas para a combinação da sua empresa com o identificador do seu sistema (`partnerSystem`, ex.: `INOVAFARMA`).

### Limites de responsabilidade
- **MOTOboyCity:** disponibiliza e opera a API `/partner/v1`, realiza roteirização/cálculo de valores, despacha entregadores, mantém o histórico oficial da corrida e presta suporte técnico pelos logs de `X-Request-Id`.
- **Inovafarma / Integrador do ERP:** implementa o conector dentro do ERP — envio de pedidos, persistência local do `id` e `externalOrderId`, idempotência em retentativas, polling de acompanhamento, exibição de status ao operador da loja e tratamento de erros.

### Integração exclusivamente servidor-para-servidor
A API Key fornece autorização de longa duração vinculada à empresa. Por isso, **todas as chamadas devem partir exclusivamente do servidor/backend ou serviço integrador protegido do ERP**, nunca de navegadores web, SPA ou aplicativos cliente finais.

---

## Cotar e confirmar no Modo A

O ERP pode mostrar ao operador da Nova Farma o custo da corrida para a farmácia antes de solicitá-la. O valor cotado é em reais. A política da farmácia é oferecer entrega gratuita ao cliente.

1. Envie `POST /partner/v1/quotes`, com a permissão `quotes:read` e um pedido como o exemplo abaixo. A resposta inclui `distanceKm`, `totalValue`, `serviceTypeId`, `quoteToken` e `expiresAt`.
2. Dentro de 15 minutos, envie `POST /partner/v1/deliveries` com `deliveries:create`, o `quoteToken`, o `serviceTypeId` retornado e os mesmos `externalOrderId`, endereço, retorno e agendamento. Inclua os dados do destinatário conforme necessário. A criação confirma o custo da cotação.
3. Trate `422 QUOTE_EXPIRED`, `422 INVALID_QUOTE` e `422 QUOTE_PICKUP_CHANGED` solicitando nova cotação. Após uma criação confirmada, mantenha o mesmo payload e a mesma `Idempotency-Key` ao repetir a requisição.

```json
{
  "externalOrderId": "VENDA-EXEMPLO-312",
  "dropoffAddress": {
    "street": "Rua Exemplo",
    "number": "35",
    "city": "São Paulo",
    "state": "SP",
    "zip": "01001000"
  },
  "requiresReturn": false
}
```

## B. Autenticação

### Como enviar a API Key
Envie a credencial recebida pelo canal seguro em todas as requisições usando **um** dos cabeçalhos abaixo (preferencialmente `Authorization: Bearer`):

```http
Authorization: Bearer mbc_live_xxxxxxxx_xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx
```

Alternativa suportada:

```http
X-API-Key: mbc_live_xxxxxxxx_xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx
```

**Regra de precedência importante:**
- Se o cabeçalho `Authorization` estiver presente na requisição, **somente ele é avaliado**.
- Se `Authorization` vier sem o prefixo `Bearer <token>` ou malformado, a requisição é rejeitada imediatamente com `401 UNAUTHORIZED`, **sem fallback** para `X-API-Key`.
- Portanto, envie apenas **um** dos dois cabeçalhos por chamada.

### Como validar a conexão (`/partner/v1/me`)
Execute como primeiro passo de configuração e diagnóstico:

```http
GET /partner/v1/me HTTP/1.1
Host: <URL_DO_AMBIENTE>
Authorization: Bearer <SUA_API_KEY>
```

Resposta `200 OK`:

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

Confirme no retorno:
- `company.tradeName`: loja esperada;
- `scopes`: permissões compatíveis com criação, leitura e cancelamento;
- `defaultServiceTypeId`: se `null`, será obrigatório enviar `serviceTypeId` em todo `POST /partner/v1/deliveries`;
- `rateLimitPerMinute`: teto de requisições por minuto que deve calibrar seu polling.

### Armazenamento, rotação e revogação
- **Armazenamento:** guarde a `apiKey` criptografada ou em cofre de variáveis de ambiente no servidor do ERP.
- **Rotação sem perda de histórico:** quando uma nova chave for emitida para o mesmo `partnerSystem` da loja, a chave anterior é revogada e passa a retornar `401 UNAUTHORIZED`, mas a nova chave continua enxergando e gerenciando todas as entregas criadas anteriormente pelo mesmo parceiro.
- **Revogação / bloqueio:** chaves revogadas ou expiradas retornam `401 UNAUTHORIZED`. Se a loja estiver suspensa ou pendente na plataforma, a resposta será `403 COMPANY_NOT_ACTIVE`.

---

## C. Criação de entrega

Endpoint: `POST /partner/v1/deliveries` (exige escopo `deliveries:create`).

### Modo A — Destino conhecido na criação (`destinationKnownAtCreation: true` ou omitido)

Utilizado quando o pedido possui endereço urbano completo e roteável. O valor e a distância são calculados na criação.

Requisição:

```http
POST /partner/v1/deliveries HTTP/1.1
Host: <URL_DO_AMBIENTE>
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
  "driverNote": "Levar maquininha",
  "customerPaymentMethod": "CARD",
  "requiresReturn": true,
  "urgent": false
}
```

Resposta (`201 Created`, `X-Idempotency-Replayed: false`):

```json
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

> **Composição do valor (`totalValue`):** no exemplo acima (`taxa base 5 + 5 km × 1,50 + taxa de retorno 3`), `totalValue` é **`15.5`**. O campo `totalValue` **já inclui** `returnValue` e eventual `surchargeValue` — **nunca some `returnValue` nem `surchargeValue` novamente ao `totalValue`**.

### Modo B — Destino não conhecido na criação (`destinationKnownAtCreation: false`)

Utilizado quando o pedido não possui endereço completo/calculável na saída (ex.: zona rural ou local a confirmar com o cliente).
- A entrega nasce sem cálculo de rota prévio, com `pricingStatus: "PENDING_DELIVERY"`, `distanceKm: null` e `totalValue: null`.
- O endereço textual enviado em `referenceAddress` (opcional) é exibido como referência ao entregador.
- Quando o entregador conclui a entrega no ponto real pelo aplicativo, a distância e o valor definitivo são calculados pelo GPS e passam a refletir nas consultas subsequentes (`pricingStatus: "CALCULATED"`).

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
  "driverNote": "Confirmar endereço com cliente na chegada",
  "requiresReturn": false
}
```

Resposta inicial (`201 Created`):

```json
{
  "id": "2a3b4c5d-6e7f-4890-abcd-ef0123456789",
  "displayNumber": 1043,
  "externalOrderId": "VENDA-MODOB-0009",
  "externalOrderNumber": "VENDA-MODOB-0009",
  "partnerSystem": "INOVAFARMA",
  "status": "AWAITING_DRIVER",
  "serviceTypeId": "11111111-1111-4111-8111-111111111111",
  "serviceTypeName": "Motoboy",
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
  "recipientName": "João da Zona Rural",
  "recipientPhone": "33999887766",
  "driverNote": "Confirmar endereço com cliente na chegada",
  "customerPaymentMethod": null,
  "cashToReturn": null,
  "failureReason": null,
  "scheduledAt": null,
  "statusChangedAt": "2026-12-05T20:12:00.000Z",
  "createdAt": "2026-12-05T20:12:00.000Z",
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
    "street": "Córrego do Café",
    "number": "S/N",
    "complement": null,
    "city": "Lajinha",
    "state": "MG",
    "zip": "36980000",
    "referenceNote": "Segunda casa após a venda"
  },
  "driver": null,
  "statusHistory": [
    {
      "fromStatus": null,
      "toStatus": "AWAITING_DRIVER",
      "changedAt": "2026-12-05T20:12:00.000Z"
    }
  ]
}
```

### Campos e regras

| Campo | Obrigatoriedade | Regras |
| --- | --- | --- |
| `externalOrderId` | Obrigatório | String 1..100 chars. Identificador único do pedido/tentativa no ERP. |
| `serviceTypeId` | Condicional | UUID. Opcional se a credencial possuir `defaultServiceTypeId` configurado. |
| `destinationKnownAtCreation` | Opcional (`true`) | `true` = Modo A; `false` = Modo B. |
| `dropoffAddress` | Condicional | Obrigatório no Modo A; **proibido** no Modo B. |
| `referenceAddress` | Condicional | **Proibido** no Modo A; opcional no Modo B. |
| `recipientName` | Opcional | String 1..120 chars (não envie string vazia nem `null`). |
| `recipientPhone` | Opcional | String 8..20 chars (não envie `null`). |
| `externalOrderNumber` | Opcional | String 1..80 chars. Se omitido, assume `externalOrderId` (limitado a 80 chars). |
| `driverNote` | Opcional | String 1..500 chars. Instruções operacionais (ex.: troco, maquininha). |
| `customerPaymentMethod` | Opcional | `'PREPAID' \| 'CARD' \| 'CASH' \| 'PIX'` — informativo para o entregador. |
| `requiresReturn` | Opcional (`false`) | `true` exige retorno à loja (ex.: devolver maquininha/dinheiro; exige tabela com `returnFee`). |
| `urgent` | Opcional (`false`) | Marca prioridade operacional na central. |
| `scheduledAt` | Opcional | ISO 8601 com fuso ou `Z` estritamente no futuro (ex.: `2026-12-20T15:00:00-03:00`). |

**Regras estritas de validação e pagamento:**
- **Payload estrito:** qualquer campo desconhecido ou fora do contrato retorna `400 VALIDATION_ERROR`.
- **Proibição de coordenadas:** os objetos `dropoffAddress` e `referenceAddress` aceitam exclusivamente campos textuais (`street`, `number`, `complement?`, `city`, `state` com 2 letras, `zip` com 8–9 chars, `referenceNote?`). Enviar `lat` ou `lng` resulta em **`400 VALIDATION_ERROR`**.
- **Pagamento:** o faturamento entre a plataforma e a loja ocorre sempre em conta faturada (`paymentMethod: "BILLED"`). O campo `customerPaymentMethod` serve exclusivamente para orientar o entregador quanto ao recebimento junto ao destinatário final (`cashToReturn` será preenchido após a entrega caso aplicável).

---

## D. Idempotência

### Como gerar e persistir `externalOrderId` e `Idempotency-Key`
- Antes de enviar o `POST /partner/v1/deliveries`, **gere e grave localmente no banco do ERP**:
  1. `externalOrderId` (identificador estável da ordem de entrega, 1..100 chars);
  2. `Idempotency-Key` (header recomendado, ex.: UUID v4 ou `<loja>-<pedido>-<tentativa>`, 1..128 chars);
  3. O snapshot exato dos dados enviados para eventual retentativa.

### Tratamento de timeout e repetição segura
- Se houver timeout de rede, erro de conexão, `429 RATE_LIMIT_EXCEEDED` ou `503 MAPS_UNAVAILABLE` / `503 SERVICE_UNAVAILABLE`:
  1. Aguarde usando backoff exponencial (ou o valor de `Retry-After`, se presente);
  2. Reenvie exatamente o **mesmo** `POST /partner/v1/deliveries` com o **mesmo** `externalOrderId`, o **mesmo** `Idempotency-Key` e o **mesmo** payload;
  3. Se o servidor já havia concluído a criação antes da queda, você receberá `200 OK` com o cabeçalho `X-Idempotency-Replayed: true` e o `id` original da entrega — **nenhuma entrega duplicada será criada**.
  4. Como alternativa ao reenvio, você também pode consultar `GET /partner/v1/deliveries/by-external-id/{externalOrderId}` para verificar se a entrega nasceu.

### Como tratar HTTP `409`
- `409 EXTERNAL_ORDER_CONFLICT`: o `externalOrderId` já foi usado com outro conteúdo. Não altere dados mantendo o mesmo `externalOrderId`.
- `409 IDEMPOTENCY_KEY_REUSED`: a `Idempotency-Key` enviada já está vinculada a outro `externalOrderId` ou a outro payload.
- **Nova tentativa após cancelamento:** quando uma entrega anterior é cancelada (`status: "CANCELLED"`), o `externalOrderId` antigo permanece vinculado ao registro cancelado e **não pode** ser reutilizado para abrir nova corrida com dados novos (`409 EXTERNAL_ORDER_CONFLICT`). Se a loja precisar enviar novamente o mesmo pedido comercial após um cancelamento, gere um novo `externalOrderId` e uma nova `Idempotency-Key` (por exemplo `VENDA-1045-R2`).

---

## E. Consulta

Todas as consultas exigem escopo `deliveries:read` e retornam apenas entregas criadas pela sua empresa sob o mesmo `partnerSystem`:

1. **Por UUID interno:** `GET /partner/v1/deliveries/{id}`
2. **Por identificador externo:** `GET /partner/v1/deliveries/by-external-id/{externalOrderId}`
3. **Listagem paginada com filtros:** `GET /partner/v1/deliveries`
   - `page` *(int >= 1, padrão `1`)*
   - `pageSize` *(int `1..50`, padrão `20`)*
   - `externalOrderId` *(filtro exato)*
   - `from` e `to` *(datas `AAAA-MM-DD`, considerando o fuso `America/Sao_Paulo`, com `from <= to`)*
   - `status` — aceita os **9 valores** do enum:
     - Estados operacionais possíveis em entregas da Partner API: `SCHEDULED`, `AWAITING_DRIVER`, `ACCEPTED`, `COLLECTED`, `DELIVERED`, `FAILED`, `COMPLETED`, `CANCELLED`.
     - Valor aceito pelo filtro que **não** ocorre em entregas da Partner API (pois são sempre faturadas `BILLED`): `AWAITING_PAYMENT`.

---

## F. Acompanhamento

**Importante:** esta versão da Partner API **não possui webhooks outbound** nem fila de notificação push para o ERP.

O acompanhamento deve ser implementado por **polling controlado**:
- **Recomendação principal (economia de cota):** para acompanhar vários pedidos abertos simultaneamente, utilize a consulta agregada `GET /partner/v1/deliveries?from=AAAA-MM-DD&to=AAAA-MM-DD&page=1&pageSize=50` em vez de disparar um `GET /:id` para cada pedido individual a cada ciclo.
- Para pedidos unitários críticos, utilize `GET /partner/v1/deliveries/{id}` ou `GET /partner/v1/deliveries/by-external-id/{externalOrderId}`.
- **Boas práticas:**
  - Encerre o polling do pedido assim que ele atingir status terminal (`COMPLETED` ou `CANCELLED`).
  - Ajuste o intervalo do polling (ex.: 30 s a 60 s) respeitando o limite informado em `X-RateLimit-Limit` e observando `X-RateLimit-Remaining` / `X-RateLimit-Reset`.
  - No Modo B (`destinationKnownAtCreation: false`), monitore `pricingStatus`: quando mudar de `PENDING_DELIVERY` para `CALCULATED`, atualize `distanceKm` e `totalValue` no ERP.

---

## G. Cancelamento

Endpoint: `POST /partner/v1/deliveries/{id}/cancel` (exige escopo `deliveries:cancel`). Corpo opcional: `{ "reason": "Motivo com no mínimo 3 caracteres" }`.

| Retorno | Significado | Ação esperada no ERP |
| --- | --- | --- |
| `200 OK` | Entrega cancelada com sucesso (ou já estava `CANCELLED`, resposta idempotente). | Marcar entrega como `CANCELLED` localmente. |
| `409 DELIVERY_NOT_CANCELLABLE` | Um entregador já aceitou a corrida (`ACCEPTED`, `COLLECTED`, `DELIVERED`, `FAILED`) ou pertence a lote. | Não retentar; informar ao operador que o cancelamento pós-aceite deve ser tratado com a central do MOTOboyCity. |
| `409 DELIVERY_ALREADY_COMPLETED` | A corrida já foi concluída (`COMPLETED`). | Não retentar; atualizar status para `COMPLETED` consultando a API. |
| `404 DELIVERY_NOT_FOUND` | UUID inexistente ou pertencente a outra credencial/fluxo. | Verificar o UUID salvo; não retentar. |

---

## H. Erros

### Formato padrão e rastreamento

Todas as respostas (sucesso e erro) incluem o cabeçalho `X-Request-Id`. Nas respostas de erro, o corpo JSON segue sempre este formato:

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

Em erros de validação de campo (`400 VALIDATION_ERROR`), a API inclui `details[]`:

```json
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

### Códigos principais e estratégia de recuperação

| HTTP | `error.code` | `retryable` | Estratégia recomendada no ERP |
| --- | --- | --- | --- |
| `400` | `VALIDATION_ERROR`, `BAD_REQUEST` | `false` | Corrigir dados enviados / JSON / remover `lat`/`lng`; nunca retentar automaticamente. |
| `401` | `UNAUTHORIZED` | `false` | Conferir API Key configurada, validar formato `Authorization: Bearer <chave>`, verificar se chave expirou ou foi revogada. |
| `403` | `INSUFFICIENT_SCOPE`, `COMPANY_NOT_ACTIVE`, `FORBIDDEN` | `false` | Validar escopos da credencial ou situação cadastral da loja no MOTOboyCity. |
| `404` | `DELIVERY_NOT_FOUND`, `NOT_FOUND` | `false` | Conferir identificador e escopo da loja/sistema parceiro. |
| `409` | `EXTERNAL_ORDER_CONFLICT`, `IDEMPOTENCY_KEY_REUSED`, `DELIVERY_ALREADY_COMPLETED`, `DELIVERY_NOT_CANCELLABLE`, `OUTSIDE_BUSINESS_HOURS`, `CONFLICT` | `false` | Não retentar cegamente; tratar regra de negócio ou, após cancelamento, usar novo identificador. |
| `409` | `SERVICE_CLOSED` | `true` | Atendimentos encerrados temporariamente pela central; notificar loja e aguardar reabertura antes de reenviar. |
| `422` | `SERVICE_TYPE_UNAVAILABLE`, `RETURN_NOT_SUPPORTED`, `PRICING_NOT_CONFIGURED`, `PICKUP_ADDRESS_NOT_CONFIGURED`, `DISPATCH_NOT_CONFIGURED`, `UNROUTABLE_ADDRESS`, `UNPROCESSABLE_ENTITY` | `false` | Em `UNROUTABLE_ADDRESS`, o destino ficou sem confirmação ou sem rota. Confira o endereço e reenvie com os mesmos `externalOrderId` e `Idempotency-Key` após esse `422`. Demais casos exigem ajuste cadastral da loja ou tarifa no MOTOboyCity. |
| `429` | `RATE_LIMIT_EXCEEDED` | `true` | Respeitar cabeçalho `Retry-After` (segundos) antes de retentar; reduzir frequência de polling. |
| `503` | `MAPS_UNAVAILABLE`, `SERVICE_UNAVAILABLE` | `true` | Executar backoff exponencial mantendo os **mesmos** `externalOrderId` e `Idempotency-Key`. |
| `500` | `INTERNAL_ERROR` | `false` | Registrar `error.requestId`, consultar se o pedido foi criado (`by-external-id`) em caso de criação e acionar suporte se persistir. |

---

## I. Segurança

- **Proibido no navegador ou aplicativo cliente:** nunca exponha a `apiKey` em código JavaScript de browser, app mobile ou estação sem proteção.
- **Não registrar segredos em logs:** mascare sempre os cabeçalhos `Authorization` e `X-API-Key` nos logs do ERP (se precisar identificar a credencial em logs, grave apenas o prefixo de 17 caracteres, ex.: `mbc_live_a1b2c3d4`).
- **HTTPS obrigatório:** todas as chamadas em homologação e produção devem usar exclusivamente `https://` com validação de certificado TLS.
- **Armazenamento seguro:** persista a credencial em cofre de segredos ou arquivo de configuração protegido no servidor integrador.

---

## J. Suporte

Ao acionar o time técnico do MOTOboyCity durante a homologação ou operação, envie sempre:
1. O valor de **`X-Request-Id`** (cabeçalho HTTP) ou **`error.requestId`** (corpo JSON);
2. **Data e hora aproximada** da ocorrência (com fuso horário);
3. **Método e endpoint** chamado (ex.: `POST /partner/v1/deliveries`);
4. **`externalOrderId`**, **`delivery.id`** (quando existir) e **`keyPrefix`** (`mbc_live_xxxxxxxx`);
5. Corpo resumido do erro retornado (**nunca** envie a API Key completa em chamados, e-mails ou chats).
