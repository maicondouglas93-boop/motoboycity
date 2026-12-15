# Guia Técnico do Desenvolvedor — Partner API MOTOboyCity (`partner/v1`)

> Guia completo de arquitetura e implementação destinado aos desenvolvedores de sistemas parceiros (ERPs, PDVs e conectores de e-commerce — incluindo a equipe integradora do ERP Inovafarma) para consumir os endpoints `/partner/v1` sem depender de acesso ao código-fonte interno do MOTOboyCity.
>
> **Artefatos complementares:**
> - Contrato OpenAPI 3.1.0: [`../openapi/partner-api.yaml`](../openapi/partner-api.yaml) (servido em `/partner/openapi.yaml` quando a documentação local/homologação estiver habilitada)
> - Interface Swagger UI (quando habilitada): `/partner/docs`
> - Coleção Postman: [`../postman/MotoboyCity-Partner-API.postman_collection.json`](../postman/MotoboyCity-Partner-API.postman_collection.json)

---

## 1. Visão geral da integração

A Partner API (`/partner/v1`) é a porta de entrada REST/JSON oficial do MOTOboyCity para integrações B2B servidor-para-servidor. Ela expõe **7 endpoints públicos**.

| Método e Rota | Finalidade | Escopo exigido |
| --- | --- | --- |
| `GET /partner/v1/me` | Validar credencial, empresa vinculada, `partnerSystem` e parâmetros operacionais | `deliveries:read` |
| `POST /partner/v1/deliveries` | Criar entrega com idempotência (Modo A ou Modo B) | `deliveries:create` |
| `POST /partner/v1/quotes` | Cotar preço e distância no Modo A antes de criar | `quotes:read` |
| `GET /partner/v1/deliveries` | Listar entregas do escopo `(empresa, partnerSystem)` com filtros e paginação | `deliveries:read` |
| `GET /partner/v1/deliveries/by-external-id/{externalOrderId}` | Consultar entrega pelo identificador externo do ERP | `deliveries:read` |
| `GET /partner/v1/deliveries/{id}` | Consultar detalhe operacional da entrega pelo UUID do MOTOboyCity | `deliveries:read` |
| `POST /partner/v1/deliveries/{id}/cancel` | Solicitar cancelamento antes do aceite do entregador | `deliveries:cancel` |

Todas as entregas criadas por essa API usam o mesmo motor de roteirização, precificação, despacho de entregadores e faturamento já existente na plataforma.

---

## 2. Arquitetura da comunicação

- **Modelo síncrono REST/JSON sobre HTTPS:** toda chamada parte exclusivamente do backend do ERP (ou serviço integrador local/servidor protegido do parceiro) para a URL do ambiente informado pelo MOTOboyCity.
- **Sem webhooks outbound nesta versão:** a Partner API `v1` não envia callbacks HTTP para o ERP quando a entrega muda de status. O conector acompanha o andamento consultando `GET /partner/v1/deliveries/{id}` ou `GET /partner/v1/deliveries` por polling controlado.
- **Rastreabilidade ponta a ponta:** toda resposta HTTP (sucesso ou erro) inclui o cabeçalho `X-Request-Id`. Em caso de erro, o corpo repete o mesmo valor em `error.requestId`. Guarde esse ID nos logs do conector para suporte e auditoria.
- **Cabeçalhos de cota:** requisições autenticadas retornam `X-RateLimit-Limit`, `X-RateLimit-Remaining` e `X-RateLimit-Reset` (epoch em segundos).

---

## 3. Processo de autenticação

A autenticação é **M2M (machine-to-machine)** por API Key vinculada a uma única empresa e a um único identificador de sistema parceiro (`partnerSystem`, como `INOVAFARMA` ou `GENERIC`).

Envie a chave em **apenas um** dos cabeçalhos abaixo:

```http
Authorization: Bearer <SUA_API_KEY>
```

Alternativa suportada:

```http
X-API-Key: <SUA_API_KEY>
```

**Regra de precedência estrita:**
- Se o cabeçalho `Authorization` estiver presente na requisição, **somente ele é avaliado**.
- Se `Authorization` estiver malformado (por exemplo, sem o prefixo `Bearer <token>`), a API rejeita imediatamente com `401 UNAUTHORIZED`, **sem fallback** para `X-API-Key`.
- Nunca utilize `Authorization` e `X-API-Key` simultaneamente com valores diferentes.

---

## 4. Configuração da API Key

1. **Armazenamento seguro:** receba a chave do ambiente (homologação ou produção) por canal seguro e armazene em cofre de segredos ou variável de ambiente protegida no servidor do ERP. **Jamais** grave a chave em frontend web, SPA, aplicativo móvel ou código versionado.
2. **Validação inicial via `/partner/v1/me`:** sempre ao configurar ou reiniciar o conector, chame `GET /partner/v1/me`:
   - Confirme `company.id` e `company.tradeName` (ex.: `"Farmacia Exemplo Ltda"`);
   - Verifique `partnerSystem`;
   - Valide os `scopes` concedidos (`deliveries:create`, `deliveries:read`, `deliveries:cancel`);
   - Verifique `defaultServiceTypeId`: se for `null`, todo `POST /partner/v1/deliveries` precisará informar `serviceTypeId`;
   - Leia `rateLimitPerMinute` (padrão `60` se não customizado por chave, configurável até `1000`) para calibrar o intervalo de polling.
3. **Rotação sem perda de histórico:** ao rotacionar a chave na plataforma, a chave antiga é revogada imediatamente (`401 UNAUTHORIZED`), enquanto a nova chave continua enxergando todas as entregas anteriores do mesmo `(companyId, partnerSystem)`.

---

## 5. Fluxo completo de criação de entregas

Endpoint: `POST /partner/v1/deliveries` (escopo `deliveries:create`).

1. **Montagem do pedido no ERP:** gere ou identifique o `externalOrderId` único da venda/romaneio (1 a 100 caracteres) e uma `Idempotency-Key` estável para essa criação (1 a 128 caracteres).
2. **Escolha do modo:** defina `destinationKnownAtCreation: true` (padrão quando omitido) para endereço completo conhecido (**Modo A**) ou `false` quando o endereço de entrega não puder ser roteado antecipadamente (**Modo B**).
3. **Envio ao MOTOboyCity:** envie apenas campos documentados. Campos extras são rejeitados por validação estrita (`400 VALIDATION_ERROR`). Em especial, **não envie `lat` nem `lng`** em `dropoffAddress` ou `referenceAddress`.
4. **Processamento no servidor:**
   - **Modo A:** o MOTOboyCity valida empresa, horário/atendimento e modalidade, confirma o ponto do endereço textual, calcula distância e valor até esse ponto (`pricingStatus: "CALCULATED"`) e envia o pedido à fila ou ao agendamento (`scheduledAt`). Se o endereço ficar sem confirmação ou sem rota, o ERP recebe `422 UNROUTABLE_ADDRESS` antes da cotação e da criação. Após esse `422`, corrija o endereço e reenvie com os mesmos identificadores.
   - **Modo B:** o pedido entra com `pricingStatus: "PENDING_DELIVERY"` e `totalValue: null` até o entregador confirmar a entrega (ou registrar insucesso) com GPS no aplicativo.
5. **Persistência no ERP:** armazene o `id` (UUID da entrega), `displayNumber`, `status` e `pricingStatus` retornados com `201 Created` (ou `200 OK` no replay idempotente).

---

## 6. Como utilizar `externalOrderId` e `Idempotency-Key`

O isolamento e a proteção contra duplicidade operam sobre a chave composta `(companyId, partnerSystem)`:

- **`externalOrderId`:** identificador único do pedido no sistema parceiro dentro daquela empresa e `partnerSystem`.
  - Se o conector reenviar a **mesma** requisição (`externalOrderId` igual e payload equivalente) — inclusive quando `Idempotency-Key` não mudar ou após timeout de rede — a API devolve **`200 OK`** com a entrega já criada e o cabeçalho **`X-Idempotency-Replayed: true`**.
  - Se enviar o **mesmo** `externalOrderId` com conteúdo divergente (por exemplo, outro endereço, telefone ou `requiresReturn` alterado — **mesmo após cancelamento**), a API retorna **`409 EXTERNAL_ORDER_CONFLICT`**. Para reenviar um pedido cancelado com dados alterados, gere um novo `externalOrderId` (ex.: `VENDA-100-R2`).
- **`Idempotency-Key` (header HTTP):** chave de tentativa gerada pelo ERP e reutilizada **somente nas retentativas da mesma tentativa de criação**.
  - Se a mesma `Idempotency-Key` for reutilizada com outro `externalOrderId` ou outro payload, a API retorna **`409 IDEMPOTENCY_KEY_REUSED`**.
  - Recomenda-se usar formato determinístico por pedido, como `<sistema>-venda-<externalOrderId>` ou um UUID persistido antes da primeira requisição HTTP.
- **Concorrência:** envios simultâneos idênticos convergem com segurança para a mesma entrega sem duplicar corridas no despacho.
- **Agendamento:** `scheduledAt` deve estar no futuro na primeira criação. O replay idêntico mantém o mesmo ID depois do horário.

---

## 7. Diferença entre Modo A e Modo B

No Modo A, o ERP pode obter preço válido por 15 minutos em `POST /partner/v1/quotes`. Envie à criação o `quoteToken`, o `serviceTypeId` retornado e os mesmos `externalOrderId`, `dropoffAddress`, `requiresReturn` e `scheduledAt`. O preço é o custo para a empresa. Para a primeira criação, cotação vencida, incompatível ou com coleta alterada exige outra cotação. Um replay de criação já confirmada continua válido após o vencimento.

| Aspecto | Modo A (`destinationKnownAtCreation: true` ou omitido) | Modo B (`destinationKnownAtCreation: false`) |
| --- | --- | --- |
| Endereço enviado | `dropoffAddress` **obrigatório** (`street`, `number`, `city`, `state` com 2 letras, `zip` com 8–9 caracteres; `complement` e `referenceNote` opcionais). **Proibido** enviar `referenceAddress`. | `dropoffAddress` **proibido**. Pode enviar `referenceAddress` textual opcional para auxiliar o entregador. |
| Coordenadas (`lat`/`lng`) | **Estritamente proibidas** (`400 VALIDATION_ERROR`). Geocodificação é sempre feita no servidor. | **Estritamente proibidas** (`400 VALIDATION_ERROR`). |
| `pricingStatus` inicial | `CALCULATED` | `PENDING_DELIVERY` |
| `distanceKm` e `totalValue` na criação | Já retornados calculados na criação. | Retornados como `null` até o registro em campo pelo entregador (`DELIVERED`, `FAILED` ou `COMPLETED`). |
| Definição do valor final | Calculado na criação com taxa base, distância incluída, km adicional, taxa de volta e adicional ativo. | Calculado pelo GPS quando o entregador entrega ou registra insucesso (`COMPLETED` sem retorno; já em `DELIVERED` se `requiresReturn: true`, ou `FAILED` com taxa de retorno aplicada). |

Quando `requiresReturn: true`, o campo `totalValue` **já inclui** `returnValue` e eventual adicional (`surchargeValue`). Nunca some `totalValue + returnValue` no ERP.

A tabela efetiva da modalidade deve ter taxa de retorno configurada nos dois modos, inclusive quando `requiresReturn: false`. Se a API responder `422 RETURN_NOT_SUPPORTED`, solicite a configuração comercial ao MotoBoyCity antes de reenviar.

---

## 8. Consulta e atualização do status

Utilize os endpoints de leitura (`deliveries:read`):
- `GET /partner/v1/deliveries/{id}` — retorna detalhe completo (`recipientPhone`, `driverNote`, `cashToReturn`, `failureReason`, `pickupAddress`, `dropoffAddress`, `driver: { name } | null` e `statusHistory`).
- `GET /partner/v1/deliveries/by-external-id/{externalOrderId}` — mesmo formato detalhado, buscando pelo ID externo do ERP (use quando o ERP ainda não gravou `id` após um timeout).
- `GET /partner/v1/deliveries` — listagem paginada (`page >= 1`, `pageSize` 1–50 com padrão `20`) com filtros opcionais `status`, `externalOrderId`, `from` e `to` (`AAAA-MM-DD`, dia civil de São Paulo).

**Ciclo de vida e valores possíveis de `status`:**
- `SCHEDULED`: agendada aguardando liberação operacional;
- `AWAITING_DRIVER`: aguardando aceite de entregador;
- `ACCEPTED`: entregador aceitou a corrida (`driver.name` passa a ser preenchido);
- `COLLECTED`: entregador coletou o pedido;
- `DELIVERED`: entregue ao destinatário em corridas com `requiresReturn: true`, aguardando conclusão da volta (no Modo B, `pricingStatus` já passa a `CALCULATED` neste momento com `distanceKm` e `totalValue` calculados pelo GPS);
- `FAILED`: tentativa de entrega falhou (`failureReason` preenchido com `RECIPIENT_ABSENT`, `ADDRESS_NOT_FOUND`, `RECIPIENT_REFUSED` ou `OTHER`); a entrega permanece ativa com retorno obrigatório da mercadoria até `COMPLETED` (no Modo B, o GPS da tentativa já define `distanceKm` e `totalValue`, incluindo retorno);
- `COMPLETED`: corrida finalizada (no Modo B sem retorno, `pricingStatus` passa para `CALCULATED` na entrega com `distanceKm` e `totalValue` preenchidos);
- `CANCELLED`: entrega cancelada;
- `AWAITING_PAYMENT`: status aceito no filtro de listagem para compatibilidade do domínio, porém entregas criadas pela Partner API utilizam faturamento (`paymentMethod: "BILLED"`) e seguem os 8 estados acima.

---

## 9. Cancelamento

Endpoint: `POST /partner/v1/deliveries/{id}/cancel` (escopo `deliveries:cancel`, retorno `200 OK`).

- Corpo opcional em JSON: `{ "reason": "..." }` (`reason` entre 3 e 300 caracteres após trim; corpo vazio `{}` é aceito).
- **Quando é permitido:** somente enquanto a entrega estiver em `SCHEDULED` ou `AWAITING_DRIVER` (antes do aceite de qualquer entregador).
- **Idempotência de cancelamento:** cancelar novamente uma entrega já `CANCELLED` devolve `200 OK` com o estado atual.
- **Quando é bloqueado:**
  - `ACCEPTED`, `COLLECTED`, `DELIVERED`, `FAILED` -> `409 DELIVERY_NOT_CANCELLABLE`;
  - `COMPLETED` -> `409 DELIVERY_ALREADY_COMPLETED`;
  - UUID de outra empresa, outro `partnerSystem` ou entrega de outro canal -> `404 DELIVERY_NOT_FOUND`.

---

## 10. Tratamento de erros e tentativas

Toda falha segue o envelope único:

```json
{
  "error": {
    "code": "EXTERNAL_ORDER_CONFLICT",
    "message": "Já existe uma entrega para este externalOrderId com conteúdo diferente.",
    "retryable": false,
    "details": [{ "field": "dropoffAddress", "message": "..." }],
    "requestId": "d2c1b0a9-8765-4321-abcd-ef0123456789"
  }
}
```

Use `error.retryable` + HTTP status para decidir a reação do conector:
- **`retryable: false` (`400 VALIDATION_ERROR`, `401 UNAUTHORIZED`, `403 INSUFFICIENT_SCOPE`/`COMPANY_NOT_ACTIVE`, `404 DELIVERY_NOT_FOUND`, `409 EXTERNAL_ORDER_CONFLICT`/`IDEMPOTENCY_KEY_REUSED`/`DELIVERY_NOT_CANCELLABLE`/`DELIVERY_ALREADY_COMPLETED`/`OUTSIDE_BUSINESS_HOURS`, `422 UNROUTABLE_ADDRESS`/`RETURN_NOT_SUPPORTED`/`SERVICE_TYPE_UNAVAILABLE`/`PRICING_NOT_CONFIGURED`/`PICKUP_ADDRESS_NOT_CONFIGURED`/`DISPATCH_NOT_CONFIGURED`):** **não** repita automaticamente sem intervenção/correção; exiba a mensagem e registre `error.code` e `requestId`.
- **`retryable: true` (`429 RATE_LIMIT_EXCEEDED`, `409 SERVICE_CLOSED`, `503 MAPS_UNAVAILABLE`/`SERVICE_UNAVAILABLE`):** respeite `Retry-After` quando presente ou use backoff com jitter.
- **Resposta incerta** (timeout, desconexão ou `5xx`): consulte pelo `externalOrderId` usando `deliveries:read`. Se for preciso repetir a criação, envie o mesmo payload e a mesma `Idempotency-Key`. Para cancelamento, consulte a entrega ou repita o cancelamento do mesmo ID.

---

## 11. Estratégia de polling

Para manter o consumo abaixo do `rateLimitPerMinute` da credencial (padrão 60 req/min):
1. Faça polling **apenas para entregas em estados abertos** (`SCHEDULED`, `AWAITING_DRIVER`, `ACCEPTED`, `COLLECTED`, `DELIVERED`, `FAILED`). Pare de consultar assim que atingir estado terminal (`COMPLETED` ou `CANCELLED`).
2. Prefira uma consulta agregada via `GET /partner/v1/deliveries` (ou intervalos entre **15s e 30s** por pedido ativo quando houver poucos pedidos em aberto), em vez de disparar requisições por segundo por entrega.
3. Monitore `X-RateLimit-Remaining` em cada resposta e reduza a cadência antes de zerar a janela; se receber `429 RATE_LIMIT_EXCEEDED`, aguarde o tempo indicado em `Retry-After`.
4. Considere também um intervalo mais espaçado para corridas `SCHEDULED` distantes do horário agendado.

---

## 12. Responsabilidades do sistema parceiro

- Manter a API Key protegida no servidor/integrador, nunca no navegador ou terminal público sem isolamento.
- Persistir localmente a relação `externalOrderId` <-> `delivery.id`, além da `Idempotency-Key` da tentativa de criação.
- Validar endereço textual completo antes do Modo A (CEP de 8 a 9 caracteres, com ou sem hífen, UF de 2 letras, rua, número, cidade) e nunca enviar coordenadas GPS.
- Garantir atomicidade de retentativas (timeout na criação deve primeiro consultar `by-external-id/{externalOrderId}` ou repetir com exatamente o mesmo payload e `Idempotency-Key`).
- Exibir ao operador da loja a distinção entre `pricingStatus: "CALCULATED"` e `PENDING_DELIVERY` (Modo B), sem somar `totalValue + returnValue`.
- Implementar cancelamento pré-aceite tratando `409 DELIVERY_NOT_CANCELLABLE` de forma clara para o usuário.
- Registrar `X-Request-Id` em logs operacionais sem registrar o segredo completo da API Key.

---

## 13. Segurança e boas práticas

- **Transporte e credenciais:** usar HTTPS em homologação/produção; jamais enviar chaves por query string, logs em texto claro ou código-fonte versionado.
- **Proteção contra força bruta:** múltiplas falhas `401` do mesmo IP disparam bloqueio temporário `429 RATE_LIMIT_EXCEEDED` (com `Retry-After`). Em caso de `401`, interrompa a fila e revise a credencial antes de continuar.
- **Isolamento multi-tenant:** cada chave enxerga apenas entregas da própria combinação `(empresa, partnerSystem)`. Caso o integrador opere múltiplas filiais, gerencie uma credencial isolada por loja e jamais misture `delivery.id` entre chaves de lojas distintas.
- **Documentação interativa:** a rota `/partner/docs` fica desativada por padrão em ambientes operacionais e tem o `Try it out` bloqueado em produção; nunca copie chaves de produção para navegadores ou ferramentas compartilhadas.

---

## 14. Checklist antes da homologação

Antes de iniciar os testes com a equipe do MOTOboyCity (ver roteiro completo em [`inovafarma-homologation-checklist.md`](./inovafarma-homologation-checklist.md)):

- [ ] URL base do ambiente de homologação configurada (isolada da produção) e credencial recebida por canal seguro.
- [ ] Chamada `GET /partner/v1/me` executada e validada (`company.id`, `company.tradeName`, `partnerSystem`, `scopes`, `defaultServiceTypeId`, `rateLimitPerMinute`).
- [ ] Envio validado com apenas um header (`Authorization: Bearer <SUA_API_KEY>` ou `X-API-Key`).
- [ ] Persistência local de `id`, `externalOrderId` e `Idempotency-Key` implementada no ERP.
- [ ] Fluxo Modo A validado sem `lat`/`lng` e exibindo `totalValue` sem somar `returnValue`.
- [ ] Fluxo Modo B validado tratando `totalValue: null` / `pricingStatus: PENDING_DELIVERY` até o cálculo por GPS em `DELIVERED`/`FAILED` (com retorno) ou `COMPLETED`.
- [ ] Reenvio idêntico (`200` + `X-Idempotency-Replayed: true`) e tratamento de conflito `409 EXTERNAL_ORDER_CONFLICT` / `IDEMPOTENCY_KEY_REUSED` validados.
- [ ] Cancelamento pré-aceite (`200`) e recusa pós-aceite (`409 DELIVERY_NOT_CANCELLABLE`) tratados na interface do ERP.
- [ ] Polling respeitando `rateLimitPerMinute`, `X-RateLimit-*` e `Retry-After`, encerrando em `COMPLETED`/`CANCELLED`.
- [ ] Logs registrando `X-Request-Id` / `error.requestId` sem expor a API Key.
