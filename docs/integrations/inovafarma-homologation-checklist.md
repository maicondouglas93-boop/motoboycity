# Checklist de Homologação — ERP Inovafarma × Partner API MOTOboyCity

> Documento de evidência formal para validação técnica e operacional da integração do ERP **Inovafarma** (ou outro ERP integrador) com a Partner API (`/partner/v1`) no **ambiente isolado de homologação**.
>
> **Regra:** não execute testes de homologação contra ambiente ou dados de produção.

---

## Registro Geral da Homologação

| Campo | Preenchimento |
| --- | --- |
| **Empresa piloto (Homologação)** | `______________________________` (`company.id`: `______________________________`) |
| **Sistema Parceiro (`partnerSystem`)** | `INOVAFARMA` |
| **Prefixo da chave HML (`keyPrefix`)** | `mbc_live__________` *(nunca registrar o segredo completo)* |
| **URL base HML utilizada** | `https://______________________________` |
| **Responsável Inovafarma** | `______________________________` |
| **Responsável MOTOboyCity** | `______________________________` |
| **Data de início / conclusão** | `____/____/2026` a `____/____/2026` |
| **Parecer Final** | `[ ] APROVADO PARA PRODUÇÃO` / `[ ] REPROVADO / COM PENDÊNCIAS` |

---

## Casos de Teste Obrigatórios (15 cenários)

| # | Cenário | Objetivo / Ação | Resultado esperado | Evidência obrigatória | Resp. | Data | Resultado | `delivery.id` | `X-Request-Id` | Observações |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| **01** | **Autenticação válida** | **Objetivo:** confirmar aceitação da API Key HML.<br>**Preparação:** chave HML configurada no cofre do ERP.<br>**Ação:** chamar `GET /partner/v1/me` com `Authorization: Bearer <apiKey>`. | HTTP `200 OK`; cabeçalhos `X-Request-Id` e `X-RateLimit-*` presentes. | Captura HTTP/log com status `200`, `keyPrefix` e `X-Request-Id`. | | | | *(N/A)* | | |
| **02** | **Autenticação inválida** | **Objetivo:** confirmar recusa de credencial inválida/malformada.<br>**Preparação:** chave adulterada.<br>**Ação:** chamar `GET /partner/v1/me` com chave incorreta e também sem prefixo `Bearer` (com `X-API-Key` presente para testar precedência). | HTTP `401 UNAUTHORIZED` (`retryable: false`, `error.requestId` presente). | Log do ERP tratando `401` sem retry em loop. | | | | *(N/A)* | | |
| **03** | **Consulta `/me`** | **Objetivo:** validar vínculo cadastral e parâmetros.<br>**Preparação:** credencial ativa.<br>**Ação:** ler JSON de `GET /partner/v1/me`. | Retorna `company.id`, `company.tradeName`, `partnerSystem: "INOVAFARMA"`, `scopes`, `defaultServiceTypeId` e `rateLimitPerMinute`. | Registro dos IDs reconhecidos na configuração do ERP. | | | | *(N/A)* | | |
| **04** | **Criação Modo A (destino conhecido)** | **Objetivo:** criar corrida com preço calculado na partida.<br>**Preparação:** endereço urbano completo na praça.<br>**Ação:** enviar `POST /partner/v1/deliveries` com `Idempotency-Key`, `destinationKnownAtCreation: true` e `requiresReturn: true` (ou `false`). | HTTP `201 Created`, `X-Idempotency-Replayed: false`, `pricingStatus: "CALCULATED"`, `distanceKm > 0`, `totalValue` já somando retorno/taxa (se aplicável). | Registro no ERP exibindo `id`, `displayNumber` e `totalValue` correto sem dupla soma. | | | | | | |
| **05** | **Criação Modo B (destino desconhecido)** | **Objetivo:** criar corrida sem rota prévia usando `referenceAddress` textual.<br>**Preparação:** pedido sem endereço roteável completo.<br>**Ação:** enviar `POST /partner/v1/deliveries` com `destinationKnownAtCreation: false`, `referenceAddress` textual e sem `dropoffAddress`. | HTTP `201 Created`, `pricingStatus: "PENDING_DELIVERY"`, `distanceKm: null`, `totalValue: null`, `dropoffAddress` preservando o texto de referência. | Tela/log do ERP exibindo pedido em aberto aguardando definição de valor na entrega. | | | | | | |
| **06** | **Rejeição de coordenadas no payload** | **Objetivo:** comprovar bloqueio estrito de `lat`/`lng`.<br>**Preparação:** payload Modo A ou B.<br>**Ação:** tentar enviar `lat`/`lng` dentro de `dropoffAddress` ou `referenceAddress`. | HTTP `400 VALIDATION_ERROR`, `retryable: false`, `details[]` apontando campo inválido; nenhuma entrega criada. | Log do ERP confirmando rejeição `400` e ausência de criação. | | | | *(N/A)* | | |
| **07** | **Consulta por UUID** | **Objetivo:** recuperar detalhe por `id`.<br>**Preparação:** entrega criada no caso 04 ou 05.<br>**Ação:** chamar `GET /partner/v1/deliveries/{id}` e também testar um UUID inexistente/terceiro. | Entrega própria -> `200 OK` com dados sanitizados (`statusHistory`, `pickupAddress`, `dropoffAddress`); UUID alheio -> `404 DELIVERY_NOT_FOUND`. | Payload sanitizado armazenado + `404` validado. | | | | | | |
| **08** | **Consulta por `externalOrderId`** | **Objetivo:** recuperar detalhe pelo ID do pedido no ERP.<br>**Preparação:** entrega existente com `externalOrderId` conhecido.<br>**Ação:** chamar `GET /partner/v1/deliveries/by-external-id/{externalOrderId}`. | HTTP `200 OK` retornando exatamente o mesmo registro do caso 07. | Log/captura confirmando correspondência `externalOrderId <-> id`. | | | | | | |
| **09** | **Listagem paginada e filtros** | **Objetivo:** validar conciliação e base do polling.<br>**Preparação:** ao menos 2 entregas criadas no dia.<br>**Ação:** chamar `GET /partner/v1/deliveries?from=AAAA-MM-DD&to=AAAA-MM-DD&page=1&pageSize=20` e filtrar por `status`. | HTTP `200 OK` com `{ items, page, pageSize, total }` contendo apenas entregas do `(companyId, partnerSystem)`. | Captura da listagem filtrada sem vazar pedidos de fora. | | | | *(N/A)* | | |
| **10** | **Replay idempotente** | **Objetivo:** evitar entrega duplicada em retentativa/timeout.<br>**Preparação:** usar exato `externalOrderId`, `Idempotency-Key` e payload do caso 04.<br>**Ação:** reenviar o mesmo `POST /partner/v1/deliveries`. | HTTP `200 OK`, header `X-Idempotency-Replayed: true`, mesmo `id` e `displayNumber`; apenas 1 corrida visível na central. | Comparação dos 2 retornos com mesmo `id` e 1 registro único. | | | | | | |
| **11** | **Conflito por payload divergente** | **Objetivo:** comprovar proteção contra alteração acidental sob mesmo ID.<br>**Preparação:** `externalOrderId` ou `Idempotency-Key` já usado.<br>**Ação:** enviar `POST /partner/v1/deliveries` alterando endereço/`urgent` com mesmo `externalOrderId`, e depois testar mesma `Idempotency-Key` em novo `externalOrderId`. | HTTP `409 EXTERNAL_ORDER_CONFLICT` e `409 IDEMPOTENCY_KEY_REUSED`, `retryable: false`, sem nova entrega. | Logs do ERP tratando `409` sem retry infinito. | | | | *(N/A)* | | |
| **12** | **Cancelamento antes do aceite** | **Objetivo:** cancelar corrida ainda aguardando motoboy.<br>**Preparação:** entrega nova em `AWAITING_DRIVER` (ou `SCHEDULED`).<br>**Ação:** chamar `POST /partner/v1/deliveries/{id}/cancel` com `{ "reason": "Teste homologação" }`, repetir uma vez e depois tentar recriar o mesmo `externalOrderId` com novo payload e com sufixo `-R2`. | 1º cancelamento e replay -> `200 OK` (`status: "CANCELLED"`); reuso do mesmo `externalOrderId` com novo conteúdo -> `409`; novo ID `-R2` -> `201 Created`. | Evidência de `200`, `409` no reuso e `201` no `-R2`. | | | | | | |
| **13** | **Cancelamento após aceite** | **Objetivo:** garantir bloqueio operacional após motoboy aceitar.<br>**Preparação:** motoboy piloto aceita uma entrega HML.<br>**Ação:** ERP chama `POST /partner/v1/deliveries/{id}/cancel`. | HTTP `409 DELIVERY_NOT_CANCELLABLE`; entrega segue ativa com o motoboy; ERP exibe mensagem orientando contato com a central. | Log do `409` e captura da orientação na tela/log do ERP. | | | | | | |
| **14** | **Tratamento de `429` e `503`** | **Objetivo:** validar resiliência de fila/backoff.<br>**Preparação:** estourar cota de chave de teste ou simular janela controlada de indisponibilidade/timeout.<br>**Ação:** observar comportamento do conector ERP ao receber `429 RATE_LIMIT_EXCEEDED` (`Retry-After`) e `503` (`retryable: true`). | ERP aguarda (`Retry-After` / backoff), reenvia mantendo os **mesmos** `externalOrderId` e `Idempotency-Key` e converge para `200`/`201` sem duplicar corrida. | Logs temporais mostrando espera e reenvio idempotente com sucesso. | | | | *(N/A)* | | |
| **15** | **Acompanhamento completo até conclusão (Modo A + Modo B)** | **Objetivo:** validar ponta a ponta até encerramento e preço GPS.<br>**Preparação:** 1 corrida Modo A e 1 corrida Modo B despachadas para motoboy piloto em HML.<br>**Ação:** motoboy realiza aceite -> coleta -> entrega com GPS real; ERP executa polling periódico via listagem/consulta. | ERP acompanha transições `ACCEPTED -> COLLECTED -> DELIVERED/COMPLETED`; no Modo B, `pricingStatus` muda para `CALCULATED` com `distanceKm` e `totalValue` preenchidos; polling encerra no status terminal. | Registro completo do histórico de status e valores finais nos dois modos. | | | | | | |

---

## Critério de Aprovação Final

A homologação só é considerada **aprovada** quando:
1. **100% dos 15 casos obrigatórios** estiverem com resultado **`APROVADO`** e com evidência (`delivery.id`, `X-Request-Id` e captura/log) devidamente preenchida;
2. Nenhuma ocorrência de entrega duplicada em retentativa de erro/timeout tiver sido observada;
3. Nenhum segredo ou chamada direta por navegador tiver sido identificado na revisão técnica com o time do ERP.

---

## Assinaturas de Aprovação

- **Inovafarma (Desenvolvimento / Integração):** `______________________________` — Data: `____/____/2026`
- **Empresa Piloto (Operação):** `______________________________` — Data: `____/____/2026`
- **MOTOboyCity (Engenharia):** `______________________________` — Data: `____/____/2026`
