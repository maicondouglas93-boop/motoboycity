# Documentação Técnica de Integração — Partner API MotoBoyCity (ERP da Farmácia)

> Guia da Partner API `partner/v1`. O MotoBoyCity fornece a URL e a credencial de cada ambiente separadamente, por canal seguro.

---

## 1. Índice da Documentação

| Documento | Conteúdo |
| --- | --- |
| [`integration-guide.md`](./integration-guide.md) | Arquitetura geral, divisão de responsabilidades, fluxo de criação (Modo A e Modo B), consultas, cancelamento, polling de status, erros e retentativas seguras |
| [`endpoints-reference.md`](./endpoints-reference.md) | Especificação individual dos 6 endpoints (`/partner/v1/me`, `/partner/v1/deliveries`, `by-external-id`, `/:id`, `/cancel`), schemas JSON, cabeçalhos, códigos HTTP e tabela de erros |
| [`authentication-and-idempotency.md`](./authentication-and-idempotency.md) | Formato da API Key, cabeçalhos suportados, escopos (`deliveries:*`), boas práticas de segurança, `externalOrderId`, `Idempotency-Key` e resolução de conflitos |
| [`integration-examples.md`](./integration-examples.md) | Exemplos prontos em **JavaScript/Node.js (`fetch`)** e **cURL** cobrindo autenticação, criação, consultas, cancelamento, tratamento de erro e retentativa segura |
| [`operational-flow.md`](./operational-flow.md) | Diagramas Mermaid (fluxograma e sequência) do ciclo completo da venda confirmada até entrega finalizada ou cancelada |

---

## 2. Separação de Informações: Contrato Técnico × Configurações Futuras × Alinhamentos

| Categoria | Itens | Observação |
| --- | --- | --- |
| **1. Informações técnicas confirmadas da API (implementadas)** | - 6 rotas sob `/partner/v1/*` (`GET /me`, `POST /deliveries`, `GET /deliveries`, `GET /deliveries/by-external-id/:externalOrderId`, `GET /deliveries/:id`, `POST /deliveries/:id/cancel`)<br>- Autenticação M2M via `Authorization: Bearer <token>` ou `X-API-Key`<br>- Escopos (`deliveries:read`, `deliveries:create`, `deliveries:cancel`)<br>- Modos A e B de criação sem envio de `lat`/`lng`<br>- Idempotência por `(companyId, partnerSystem, externalOrderId)` e `Idempotency-Key`<br>- Cancelamento pré-aceite (`SCHEDULED` / `AWAITING_DRIVER`)<br>- Polling via HTTP GET (sem webhooks outbound na `v1`) | Documentadas integralmente nesta pasta a partir do código-fonte atual |
| **2. Configurações fornecidas pelo MotoBoyCity** | - URL base do Sandbox e URL de produção (`MOTOBOYCITY_API_URL`)<br>- Credencial exclusiva `MOTOBOYCITY_API_KEY` de cada ambiente<br>- Valor exato de `partnerSystem` atribuído à chave (ex.: `ERP_FARMACIA`)<br>- `defaultServiceTypeId` configurado na credencial ou UUIDs de `serviceTypeId`<br>- `rateLimitPerMinute` aplicado à credencial (padrão `60 req/min`) | Entregues pelo MotoBoyCity na liberação de cada ambiente |
| **3. Pontos que dependem de alinhamento com a farmácia** | - Momento exato do disparo no ERP/PDV após confirmação da venda<br>- Uso predominante de **Modo A** (endereço conhecido na criação) ou **Modo B** (endereço definido em campo pelo GPS)<br>- Padrão do campo `externalOrderId` no ERP/PDV (e sufixo em caso de reenvio pós-cancelamento)<br>- Uso de `requiresReturn` (corrida com retorno), `scheduledAt` (agendamento) e `customerPaymentMethod` (`PREPAID`, `CARD`, `CASH`, `PIX`)<br>- Cadência de polling e exibição dos status operacionais para os operadores da loja<br>- Fluxo interno de cancelamento no PDV antes da coleta/aceite | Devem ser alinhados entre equipe técnica da farmácia e operação do MotoBoyCity antes da virada para produção |

---

## 3. Escopo da Integração

Esta integração destina-se exclusivamente à comunicação servidor-para-servidor entre o **sistema/ERP da farmácia** e a **Partner API do MotoBoyCity** para envio de solicitações de entrega após venda confirmada, consulta/acompanhamento de status e cancelamento pré-aceite. Não faz parte desta integração chatbot, catálogo de produtos ou atendimento via WhatsApp.
