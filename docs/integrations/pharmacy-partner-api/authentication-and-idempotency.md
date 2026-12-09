# Guia de Autenticação, Escopos e Idempotência — Partner API MotoBoyCity

> As credenciais de Sandbox e de produção são fornecidas separadamente por canal seguro.

---

## 1. Formato da API Key

As credenciais da Partner API são chaves M2M geradas exclusivamente no servidor do MotoBoyCity com **256 bits de entropia aleatória** e **armazenadas apenas via prefixo identificador + hash SHA-256** (verificado por comparação em tempo constante). O segredo completo é exibido uma única vez na emissão ou rotação.

### Estrutura sintática

```text
<prefixo_ambiente><8_hex>_<64_hex>
```

| Ambiente | Prefixo | Exemplo ilustrativo *(não funcional)* | Observação |
| --- | --- | --- | --- |
| **Produção** | `mbc_live_` | `mbc_live_<8_hex>_<64_hex>` | Aceita **somente** no ambiente de produção |
| **Sandbox** | `mbc_test_` | `mbc_test_<8_hex>_<64_hex>` | Aceita **somente** no ambiente Sandbox |

**Isolamento mútuo entre ambientes:**
- Chaves `mbc_test_` enviadas para produção retornam **`401 UNAUTHORIZED`**.
- Chaves `mbc_live_` enviadas para o Sandbox também retornam **`401 UNAUTHORIZED`**.

---

## 2. Cabeçalhos de Autenticação e Precedência

Envie a credencial em **apenas um** dos dois cabeçalhos HTTP suportados:

```http
Authorization: Bearer <MOTOBOYCITY_API_KEY>
```

ou

```http
X-API-Key: <MOTOBOYCITY_API_KEY>
```

### Regra estrita de precedência (`PartnerApiKeyGuard`)
1. Se o cabeçalho `Authorization` estiver presente na requisição, **somente ele é avaliado**.
2. Caso `Authorization` não comece com `Bearer ` seguido do token (por exemplo, `Authorization: Basic ...` ou `Bearer` vazio), a API rejeita imediatamente com **`401 UNAUTHORIZED`**, **sem fallback** para `X-API-Key`.
3. Só utilize `X-API-Key` quando não houver cabeçalho `Authorization` na requisição.

---

## 3. Escopos e Permissões

Cada API Key possui uma lista explícita de escopos autorizados e uma empresa + `partnerSystem` vinculados.

| Escopo | Rotas liberadas |
| --- | --- |
| `deliveries:read` | `GET /partner/v1/me`, `GET /partner/v1/deliveries`, `GET /partner/v1/deliveries/by-external-id/:externalOrderId`, `GET /partner/v1/deliveries/:id` |
| `deliveries:create` | `POST /partner/v1/deliveries` |
| `deliveries:cancel` | `POST /partner/v1/deliveries/:id/cancel` |
| `quotes:read` | Previsto no conjunto de escopos do catálogo de credenciais; **não há endpoint público de cotação implementado nesta versão (`v1`)** |

- Requisição com credencial válida mas sem o escopo exigido pela rota retorna **`403 FORBIDDEN`** com `error.code = "INSUFFICIENT_SCOPE"`.
- Credencial pertencente a empresa suspensa ou não ativa retorna **`403 FORBIDDEN`** com `error.code = "COMPANY_NOT_ACTIVE"`.
- Credencial revogada ou com `expiresAt` vencido retorna **`401 UNAUTHORIZED`**.

---

## 4. Segurança, Armazenamento e Proteção Contra Abuso

### Cuidados obrigatórios no sistema da farmácia
- **Armazenamento seguro:** salve `MOTOBOYCITY_API_KEY` exclusivamente em variável de ambiente protegida ou cofre de segredos do backend/integrador.
- **Proibição de exposição em frontend:** **nunca** embuta a API Key em JavaScript de navegador (SPA), aplicativos móveis, coleções compartilhadas com segredos ou repositórios Git.
- **Proibição em logs e URLs:** **nunca** passe a chave por query string e nunca imprima o valor completo em logs de erro/auditoria. Caso precise identificar qual chave foi usada nos logs do ERP, registre apenas o campo `keyPrefix` retornado por `GET /partner/v1/me` (os primeiros 17 caracteres públicos, sem a parte secreta).
- **Tráfego cifrado:** use exclusivamente HTTPS para evitar interceptação da credencial e dos dados do destinatário.

### Rate-limit e proteção anti força bruta
- **Por API Key (`rateLimitPerMinute`):** padrão `60 req/min` (configurável por chave até `1000 req/min`). Ao exceder a cota, a API retorna **`429 RATE_LIMIT_EXCEEDED`** (`retryable: true`) com cabeçalho `Retry-After`.
- **Por IP em falhas de autenticação:** múltiplas respostas `401 UNAUTHORIZED` originadas do mesmo IP em sequência (padrão `20` falhas em `60s`) acionam bloqueio temporário **`429 RATE_LIMIT_EXCEEDED`** com `Retry-After`. Se receber `401`, interrompa retentativas e verifique a chave antes de voltar a enviar requisições.

### Rotação sem perda de histórico
Caso seja necessário substituir uma chave no painel administrativo do MotoBoyCity:
- A chave antiga é revogada na hora (`401 UNAUTHORIZED`).
- A nova chave emitida para a mesma dupla `(empresa, partnerSystem)` passa a acessar normalmente todas as entregas já criadas anteriormente pela chave rotacionada.

---

## 5. Idempotência e Identificador Externo (`externalOrderId` + `Idempotency-Key`)

A proteção contra pedidos duplicados na Partner API combina dois mecanismos na criação (`POST /partner/v1/deliveries`), sempre isolados pelo escopo **`(companyId, partnerSystem)`**:

### 5.1 Identificador externo do pedido (`externalOrderId`)
- Campo obrigatório no corpo JSON (`1` a `100` caracteres após `trim`).
- Deve representar de forma única e estável aquela venda/entrega dentro da combinação `(empresa, partnerSystem)` no ERP da farmácia.
- Fica vinculado na mesma transação atômica da criação da entrega.

### 5.2 Cabeçalho `Idempotency-Key`
- Cabeçalho HTTP opcional, porém **altamente recomendado** (`1` a `128` caracteres após `trim`; enviar no máximo um cabeçalho por requisição).
- Identifica aquela tentativa lógica de criação (ex.: `erp-venda-2026-000101` ou um UUID gerado pelo ERP e gravado no pedido **antes** do primeiro `POST`).
- Deve ser reutilizado **somente nas retentativas do mesmo pedido**, nunca reciclado para outro pedido diferente.

### 5.3 Como a API compara payloads (`requestHash`)
Para evitar divergências silenciosas em retentativas, o servidor calcula um hash SHA-256 canônico (`requestHash`) considerando os campos normalizados da requisição:
- Remove espaços nas extremidades das strings (`trim`);
- Não depende da ordem das chaves no JSON;
- Trata `undefined` e `null` em campos opcionais como equivalentes;
- Normaliza `scheduledAt` para UTC ISO (mesmo instante em fusos equivalentes, como `-03:00` e `Z`, gera o mesmo hash);
- Considera `serviceTypeId` efetivo (informado no body ou `defaultServiceTypeId` da chave).

### 5.4 Tabela de comportamentos esperados (retentativas, concorrência e conflitos)

| Cenário enviado a `POST /partner/v1/deliveries` | HTTP e Header | Comportamento no servidor |
| --- | --- | --- |
| **1ª criação válida** (novo `externalOrderId` e nova `Idempotency-Key`) | `201 Created` (`X-Idempotency-Replayed: false`) | Cria a entrega e o vínculo de idempotência na mesma transação |
| **Retentativa idêntica** (mesmo `externalOrderId` e payload equivalente, com a chave original quando utilizada) | `200 OK` (`X-Idempotency-Replayed: true`) | Devolve o mesmo ID com o estado atual, inclusive após `scheduledAt`, e evita duplicar entrega ou despacho |
| **Requisições simultâneas idênticas** (condição de corrida no cliente) | Uma `201 Created`, demais `200 OK` (`X-Idempotency-Replayed: true`) | Convergência transacional garante apenas **1** entrega e **1** vínculo criados |
| **Mesmo `externalOrderId` com payload diferente, sem reutilizar a chave original** | `409 Conflict` (`EXTERNAL_ORDER_CONFLICT`, `retryable: false`) | A entrega existente permanece intacta, inclusive após cancelamento |
| **Mesma `Idempotency-Key` com outro `externalOrderId` ou payload diferente** | `409 Conflict` (`IDEMPOTENCY_KEY_REUSED`, `retryable: false`) | Impede reuso acidental da mesma chave de tentativa em outra venda |
| **Mesmo `externalOrderId` enviado com outra credencial de outro `partnerSystem` ou outra empresa** | `201 Created` | Escopos `(companyId, partnerSystem)` distintos são isolados e independentes |

### 5.5 Regras práticas para o integrador da farmácia
1. **Antes do primeiro `POST`:** gere/grave no banco do ERP o `externalOrderId` e a `Idempotency-Key` da venda.
2. **Em timeout, perda de resposta ou `5xx`:** consulte `GET /partner/v1/deliveries/by-external-id/:externalOrderId` com o escopo `deliveries:read`. Para reenviar a criação, use o mesmo payload e a mesma `Idempotency-Key`, inclusive se o horário agendado já passou. Após um cancelamento de resultado incerto, consulte o estado ou repita o cancelamento do mesmo ID.
3. **Se uma entrega foi cancelada (`CANCELLED`) e o cliente pediu mudança de endereço/modalidade:** gere um **novo `externalOrderId`** (ex.: `VENDA-2026-000101-R2`) e uma **nova `Idempotency-Key`** antes de enviar um novo `POST /partner/v1/deliveries`.
