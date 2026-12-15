# Guia de Integração para Desenvolvedores — Partner API MotoBoyCity

> Use a URL, a chave e os parâmetros do ambiente fornecidos pelo MotoBoyCity.

---

## 1. Arquitetura Geral da Integração

A **Partner API (`partner/v1`)** é uma API REST/JSON sobre HTTPS projetada para comunicação **servidor-para-servidor** entre o backend/integrador do sistema (ERP/PDV) da farmácia e a plataforma do **MotoBoyCity**.

Pontos fundamentais da arquitetura atual:
- **Modelo síncrono REST/JSON:** todas as chamadas partem do sistema da farmácia para a Partner API usando `Content-Type: application/json` e autenticação por API Key exclusiva.
- **Cadastro existente e isolamento por empresa e sistema parceiro:**
  - A farmácia **já possui cadastro no MotoBoyCity**. A integração utiliza esse cadastro existente, **sem criar uma segunda empresa** na plataforma.
  - A API isola estritamente os dados pela dupla `(companyId, partnerSystem)`. A credencial da farmácia enxerga e manipula **apenas** as entregas criadas por aquele sistema parceiro naquela empresa. Entregas criadas manualmente no painel web ou originadas de outras integrações não são acessíveis pela Partner API e retornam `404 DELIVERY_NOT_FOUND`.
- **Acompanhamento por consultas (polling):** a versão `v1` **não possui webhooks outbound** (callbacks HTTP enviados pelo MotoBoyCity ao ERP). O acompanhamento de status e valores é feito por consultas HTTP periódicas.
- **Rastreabilidade e controle de frequência:**
  - Toda resposta inclui o cabeçalho `X-Request-Id` (e, em caso de erro, o campo `error.requestId` no JSON).
  - Toda resposta autenticada retorna os cabeçalhos de cota `X-RateLimit-Limit`, `X-RateLimit-Remaining` e `X-RateLimit-Reset`.
- **Escopo estrito:** esta integração cobre exclusivamente envio de pedidos de entrega, consultas/acompanhamento de status e cancelamento pré-aceite. Não envolve chatbot, catálogo de produtos ou atendimento via WhatsApp.

---

## 2. Divisão de Responsabilidades

| Parte | Responsabilidades |
| --- | --- |
| **Sistema / ERP da Farmácia** | - Disparar a solicitação de entrega **somente após a confirmação da venda**, conforme fluxo acordado entre as empresas.<br>- Proteger a API Key no servidor/integrador (nunca expor em frontend, aplicativo cliente ou logs).<br>- Persistir a associação `externalOrderId` ↔ `id` (UUID da entrega no MotoBoyCity) e a `Idempotency-Key` gerada antes do primeiro envio.<br>- Enviar endereço textual completo quando conhecido (**Modo A**) ou indicar destino não conhecido antecipadamente (**Modo B**), **sem** enviar coordenadas `lat`/`lng`.<br>- Executar polling controlado apenas para entregas ainda em estados não terminais.<br>- Tratar respostas `error.retryable`, respeitar `Retry-After` e aplicar retentativas idempotentes sem duplicar entregas.<br>- Exibir ao operador se o valor já está calculado (`CALCULATED`) ou pendente de conclusão em campo (`PENDING_DELIVERY`). |
| **MotoBoyCity (Partner API)** | - Autenticar a API Key, verificar se a empresa vinculada está ativa e validar os escopos.<br>- Validar estritamente os dados enviados (rejeitando campos não suportados ou inválidos com `400 VALIDATION_ERROR`).<br>- Garantir idempotência transacional e convergência em requisições concorrentes.<br>- Calcular distância/valor pela tabela vigente da empresa/região (na criação para o Modo A, ou pelo GPS do entregador em campo no Modo B).<br>- Conduzir todo o fluxo operacional (despacho, aceite, coleta, entrega, eventual retorno à loja e conclusão) e expor os dados sanitizados para consulta do ERP. |

---

## 3. Como Funciona o Fluxo de Criação de uma Entrega

O envio é feito via **`POST /partner/v1/deliveries`** (escopo `deliveries:create`) após a venda ser confirmada no sistema da farmácia.

### 3.1 Campos essenciais na criação

- **`externalOrderId` (obrigatório):** identificador único da venda/romaneio no sistema da farmácia (`1` a `100` caracteres). Garante idempotência e permite recuperar o pedido via `by-external-id` em caso de timeout.
- **`serviceTypeId` (opcional):** UUID da modalidade de entrega. Se omitido, a API usa automaticamente o `defaultServiceTypeId` configurado na credencial (visível em `GET /partner/v1/me`). Se ambos forem nulos, retorna `422 SERVICE_TYPE_UNAVAILABLE`.
- **`destinationKnownAtCreation` (opcional, padrão `true`):** define se a corrida nasce em **Modo A** (`true`) ou **Modo B** (`false`).
- **`requiresReturn` (opcional, padrão `false`):** indica se o entregador precisa retornar à farmácia (ex.: máquina de cartão, recibo, devolução). Quando `true`, o campo `totalValue` **já inclui** `returnValue` e eventual taxa adicional (`surchargeValue`) — **nunca some `totalValue + returnValue` no ERP**.
- Antes de enviar pedidos nos Modos A ou B, alinhe com a operação do MotoBoyCity a taxa de retorno de cada modalidade usada pela farmácia. A API exige a configuração mesmo com `requiresReturn: false`, pois uma tentativa malsucedida após a coleta exige devolução à farmácia. Se faltar essa configuração, o ERP recebe `422 RETURN_NOT_SUPPORTED`.
- **`urgent` (opcional, padrão `false`):** etiqueta operacional de urgência.
- **`scheduledAt` (opcional):** data/hora futura em ISO 8601 com fuso ou `Z` (ex.: `"2026-12-20T14:30:00-03:00"`). Quando enviada, a entrega nasce com status `SCHEDULED`; caso contrário, nasce com status `AWAITING_DRIVER`.
- **`externalOrderNumber` (opcional):** número exibido operacionalmente no pedido (`1` a `80` caracteres). Se omitido, o servidor assume automaticamente `externalOrderId.slice(0, 80)`.
- **`recipientName`**, **`recipientPhone`**, **`driverNote`**, **`customerPaymentMethod`** (`PREPAID`, `CARD`, `CASH`, `PIX`): metadados operacionais para o entregador.

### 3.2 Modo A vs Modo B (Endereço conhecido vs não conhecido)

| Regra | Modo A (`destinationKnownAtCreation: true` ou omitido) | Modo B (`destinationKnownAtCreation: false`) |
| --- | --- | --- |
| **Objeto de endereço aceito** | `dropoffAddress` **obrigatório** (`street`, `number`, `city`, `state` com 2 letras, `zip` de 8 a 9 chars; `complement` e `referenceNote` opcionais). **Proibido** enviar `referenceAddress`. | `dropoffAddress` **proibido**. Pode enviar `referenceAddress` opcional com os mesmos campos textuais para orientar o entregador. |
| **Coordenadas GPS (`lat` / `lng`)** | **Estritamente proibidas** (`400 VALIDATION_ERROR`). | **Estritamente proibidas** (`400 VALIDATION_ERROR`). |
| **Geocodificação e roteirização** | O servidor confirma o ponto do endereço textual e calcula a rota até ele antes de cotar e gravar a entrega. Endereço sem confirmação ou sem rota retorna `422 UNROUTABLE_ADDRESS`. Após esse `422`, confira o endereço e reenvie com os mesmos identificadores. A indisponibilidade do Google Maps retorna `503 MAPS_UNAVAILABLE`. | A entrega nasce com distância e preço pendentes. |
| **`pricingStatus` inicial** | `"CALCULATED"` | `"PENDING_DELIVERY"` |
| **Campos financeiros na resposta inicial** | `distanceKm` e `totalValue` preenchidos (`returnValue` preenchido se `requiresReturn: true`; caso contrário `null`). | `distanceKm`, `totalValue`, `returnValue` e `surchargeValue` retornam como `null`. |
| **Quando o valor passa a `"CALCULATED"`** | Já na resposta do `POST /partner/v1/deliveries`. | Calculado pelo GPS no aplicativo do entregador ao marcar `COMPLETED` (ou já em `DELIVERED` se `requiresReturn: true`, ou em `FAILED` pois há retorno obrigatório). |

---

## 4. Como Autenticar as Requisições

Todas as rotas sob `/partner/v1/*` exigem credencial válida (API Key exclusiva da empresa/sistema parceiro) enviada via HTTPS em **um** dos cabeçalhos abaixo:

- `Authorization: Bearer <MOTOBOYCITY_API_KEY>` *(recomendado)*
- `X-API-Key: <MOTOBOYCITY_API_KEY>`

**Regra importante de precedência:** se o cabeçalho `Authorization` estiver presente na requisição e estiver malformado (por exemplo, sem `Bearer `), a API rejeita imediatamente com `401 UNAUTHORIZED` **sem tentar ler `X-API-Key`**.

Sempre valide a configuração inicial chamando **`GET /partner/v1/me`** para confirmar a empresa vinculada, `partnerSystem`, `scopes`, `defaultServiceTypeId` e `rateLimitPerMinute`. Detalhes completos estão em [`authentication-and-idempotency.md`](./authentication-and-idempotency.md).

---

## 5. Resumo dos Endpoints Disponíveis

| Endpoint | Escopo exigido | Finalidade |
| --- | --- | --- |
| `GET /partner/v1/me` | `deliveries:read` | Verificar credencial ativa, empresa vinculada, escopos, modalidade padrão e cota |
| `POST /partner/v1/deliveries` | `deliveries:create` | Criar solicitação de entrega (Modo A ou Modo B) com proteção idempotente |
| `GET /partner/v1/deliveries` | `deliveries:read` | Listar entregas paginadas com filtros por status, `externalOrderId` e data |
| `GET /partner/v1/deliveries/by-external-id/:externalOrderId` | `deliveries:read` | Localizar entrega pelo identificador externo do ERP |
| `GET /partner/v1/deliveries/:id` | `deliveries:read` | Consultar detalhe operacional completo de uma entrega pelo UUID |
| `POST /partner/v1/deliveries/:id/cancel` | `deliveries:cancel` | Solicitar cancelamento de uma entrega ainda elegível (pré-aceite) |

Consulte todos os parâmetros, exemplos e regras de validação em [`endpoints-reference.md`](./endpoints-reference.md).

---

## 6. Como Consultar uma Entrega Individual

Use **`GET /partner/v1/deliveries/:id`** (passando o UUID retornado na criação) para obter a visão completa da entrega:
- Status atual (`status`) e data da última mudança (`statusChangedAt`);
- Histórico cronológico resumido de transições (`statusHistory`: `{ fromStatus, toStatus, changedAt }`);
- Valores e precificação (`pricingStatus`, `distanceKm`, `totalValue`, `returnValue`, `surchargeLabel`, `surchargeValue`, `paymentMethod`);
- Endereços de coleta (`pickupAddress`) e entrega/referência (`dropoffAddress`, sempre sem coordenadas GPS);
- Nome do entregador (`driver: { name } | null`, preenchido após aceite);
- Metadados de retorno/insucesso (`cashToReturn`, `failureReason`).

---

## 7. Como Consultar Entregas e Localizar por Identificador Externo

- **Listagem e filtros (`GET /partner/v1/deliveries`):**
  - Paginação por `page` (padrão `1`) e `pageSize` (`1` a `50`, padrão `20`).
  - Ordenação fixa da mais recente para a mais antiga (`createdAt DESC`, `id DESC`).
  - Filtros suportados: `status`, `externalOrderId`, `from` e `to` (`AAAA-MM-DD`, considerando o dia civil em `America/Sao_Paulo`, exigindo `from <= to`).
  - Retorna itens resumidos (`PartnerDeliveryListItem`), além de `page`, `pageSize` e `total`.
- **Busca direta por identificador externo (`GET /partner/v1/deliveries/by-external-id/:externalOrderId`):**
  - Retorna o mesmo objeto detalhado de `GET /partner/v1/deliveries/:id`.
  - É especialmente útil para **reconciliar** um pedido caso o sistema da farmácia sofra timeout no `POST /partner/v1/deliveries` antes de persistir o UUID `id` localmente.

---

## 8. Como Solicitar Cancelamento

Use **`POST /partner/v1/deliveries/:id/cancel`** (escopo `deliveries:cancel`):
- O corpo JSON é opcional (`{}` ou `{ "reason": "Cliente desistiu da compra" }`, onde `reason` tem `3` a `300` caracteres).
- **Estados elegíveis para cancelamento:** somente **`SCHEDULED`** ou **`AWAITING_DRIVER`** (e desde que a entrega não pertença a um lote operacional).
- **Cancelamento repetido:** se a entrega já estiver **`CANCELLED`**, a API retorna **`200 OK`** com o estado atual (operação idempotente).
- **Estados bloqueados:**
  - `ACCEPTED`, `COLLECTED`, `DELIVERED` ou `FAILED` → **`409 DELIVERY_NOT_CANCELLABLE`**.
  - `COMPLETED` → **`409 DELIVERY_ALREADY_COMPLETED`**.
- Caso a farmácia precise reenviar uma venda cancelada após alteração de endereço ou parâmetros, deve utilizar um **novo `externalOrderId`** (ex.: `PED-1001-R2`), pois o `externalOrderId` antigo permanece vinculado à entrega cancelada.

---

## 9. Como Acompanhar os Status (Polling)

Como não existem webhooks outbound nesta versão, o sistema da farmácia deve consultar os pedidos em aberto até atingirem um estado terminal.

### 9.1 Estados possíveis da entrega

| Status | Tipo | Significado operacional |
| --- | --- | --- |
| `SCHEDULED` | Aberto | Entrega criada com `scheduledAt` futuro, aguardando liberação para despacho |
| `AWAITING_DRIVER` | Aberto | Aguardando aceite de entregador no MotoBoyCity |
| `ACCEPTED` | Aberto | Entregador aceitou (`driver.name` passa a aparecer) |
| `COLLECTED` | Aberto | Pedido coletado na farmácia e em rota para o destinatário |
| `DELIVERED` | Aberto *(só com retorno)* | Entregue ao cliente quando `requiresReturn: true`; aguardando retorno à loja (no Modo B, o valor já passa a `CALCULATED`) |
| `FAILED` | Aberto | Tentativa de entrega falhou (`failureReason`: `RECIPIENT_ABSENT`, `ADDRESS_NOT_FOUND`, `RECIPIENT_REFUSED` ou `OTHER`); mercadoria em retorno à farmácia até conclusão |
| `COMPLETED` | **Terminal** | Entrega finalizada com sucesso (ou retorno concluído após entrega/insucesso) |
| `CANCELLED` | **Terminal** | Entrega cancelada antes do aceite |
| `AWAITING_PAYMENT` | Filtro de domínio | Consta apenas no enum aceito no filtro de listagem; entregas da Partner API usam faturamento (`paymentMethod: "BILLED"`) e não passam por este estado |

### 9.2 Recomendações de polling

1. Consulte **apenas entregas em estados não terminais**; interrompa o polling imediatamente ao receber `COMPLETED` ou `CANCELLED`.
2. Respeite o `rateLimitPerMinute` retornado em `GET /partner/v1/me` (padrão `60 req/min`) e acompanhe o cabeçalho `X-RateLimit-Remaining`.
3. Prefira paginação em `GET /partner/v1/deliveries` (ou intervalos de **15s a 30s** por corrida ativa quando houver poucos pedidos simultâneos) e espaçamento maior para corridas `SCHEDULED` distantes do horário agendado.

---

## 10. Tratamento de Erros e Indisponibilidade

Todas as falhas da Partner API seguem um formato JSON padronizado:

```json
{
  "error": {
    "code": "EXTERNAL_ORDER_CONFLICT",
    "message": "Já existe uma entrega para este externalOrderId com conteúdo diferente.",
    "retryable": false,
    "details": [
      {
        "field": "dropoffAddress",
        "message": "Endereço de entrega é obrigatório quando o destino é conhecido na criação."
      }
    ],
    "requestId": "9f2c8d1a-4b7e-4c11-9d2e-1234567890ab"
  }
}
```

*Observação:* `details` é opcional e aparece principalmente em erros de validação (`400 VALIDATION_ERROR`).

### Como reagir conforme `error.retryable`

- **`retryable: false`** (`400 VALIDATION_ERROR`, `401 UNAUTHORIZED`, `403 INSUFFICIENT_SCOPE` / `COMPANY_NOT_ACTIVE`, `404 DELIVERY_NOT_FOUND`, `409 EXTERNAL_ORDER_CONFLICT` / `IDEMPOTENCY_KEY_REUSED` / `DELIVERY_NOT_CANCELLABLE` / `DELIVERY_ALREADY_COMPLETED` / `OUTSIDE_BUSINESS_HOURS`, `422 UNROUTABLE_ADDRESS` / `RETURN_NOT_SUPPORTED` / `SERVICE_TYPE_UNAVAILABLE` / `PRICING_NOT_CONFIGURED` / `PICKUP_ADDRESS_NOT_CONFIGURED` / `DISPATCH_NOT_CONFIGURED`):
  - **Não** repetir automaticamente em loop. Registrar `error.code`, `error.message` e `error.requestId`, e corrigir os dados ou sinalizar o operador.
- **`retryable: true`** (`429 RATE_LIMIT_EXCEEDED`, `409 SERVICE_CLOSED`, `503 MAPS_UNAVAILABLE` / `SERVICE_UNAVAILABLE`):
  - Pode ser reenviado automaticamente com segurança após espera controlada.

---

## 11. Como Implementar Retentativas com Segurança

1. **Em `429 RATE_LIMIT_EXCEEDED`:** leia o cabeçalho `Retry-After` (em segundos), aguarde pelo menos esse tempo antes da próxima requisição e reduza a frequência do polling.
2. **Em timeout, erro de rede ou `5xx`:** reconcilie o resultado pelo `externalOrderId`; aplique backoff com jitter nas repetições da mesma operação.
3. **Na criação (`POST /partner/v1/deliveries`):**
   - Sempre gere e persista no banco do ERP o par `(externalOrderId, Idempotency-Key)` **antes** de disparar a primeira chamada HTTP.
   - Nas retentativas da mesma venda, envie **exatamente os mesmos dados** e a **mesma `Idempotency-Key`**.
   - Consulte `GET /partner/v1/deliveries/by-external-id/:externalOrderId` com `deliveries:read`. Um replay idêntico continua válido depois de `scheduledAt`; um agendamento novo precisa de horário futuro.
4. **Em `401 UNAUTHORIZED`:** pare imediatamente a fila de tentativas de autenticação para evitar acionamento do bloqueio temporário por IP (`429 RATE_LIMIT_EXCEEDED` em excesso de tentativas inválidas) e valide a credencial configurada.

---

## 12. Como Evitar Pedidos Duplicados

1. Use um **`externalOrderId` único e determinístico** por venda/entrega na empresa (ex.: `VENDA-2026-000142` ou o ID interno imutável da venda no ERP).
2. Envie o cabeçalho **`Idempotency-Key`** exclusivo dessa tentativa (persistido antes do envio HTTP) e **nunca** gere uma nova `Idempotency-Key` aleatória a cada tentativa de retry do mesmo pedido.
3. Nunca envie payloads modificados reaproveitando um `externalOrderId` já aceito (isso causa `409 EXTERNAL_ORDER_CONFLICT`).
4. Trate tanto **`201 Created`** quanto **`200 OK` (com `X-Idempotency-Replayed: true`)** como sucesso válido e grave o `body.id` retornado no registro da venda no ERP.

Para aprofundar, consulte [`authentication-and-idempotency.md`](./authentication-and-idempotency.md) e os exemplos práticos em [`integration-examples.md`](./integration-examples.md).
