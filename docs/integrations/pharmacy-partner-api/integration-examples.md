# Exemplos de Integração — Partner API MotoBoyCity (Node.js `fetch` e cURL)

> Os exemplos usam dados fictícios. Configure a URL e a chave fornecidas pelo MotoBoyCity no ambiente autorizado.

---

## Configuração Inicial das Variáveis Fictícias

Defina as variáveis no backend do ERP ou no terminal de testes.

```sh
export MOTOBOYCITY_API_URL="https://api.exemplo.motoboycity.invalid"
export MOTOBOYCITY_API_KEY="<SUA_API_KEY_DA_INTEGRACAO>"
```

Em Node.js (v20+, que já possui `fetch` nativo global):

```js
const MOTOBOYCITY_API_URL = process.env.MOTOBOYCITY_API_URL;
const MOTOBOYCITY_API_KEY = process.env.MOTOBOYCITY_API_KEY;

if (!MOTOBOYCITY_API_URL || !MOTOBOYCITY_API_KEY) {
  throw new Error('Defina MOTOBOYCITY_API_URL e MOTOBOYCITY_API_KEY no ambiente.');
}
```

---

## 1. Verificação da Autenticação (`GET /partner/v1/me`)

### cURL

```sh
curl -sS -i -X GET "$MOTOBOYCITY_API_URL/partner/v1/me" \
  -H "Authorization: Bearer $MOTOBOYCITY_API_KEY"
```

*(Alternativa suportada caso não envie `Authorization`: `-H "X-API-Key: $MOTOBOYCITY_API_KEY"`.)*

### JavaScript / Node.js (`fetch`)

```js
async function verifyPartnerAuth() {
  const response = await fetch(`${MOTOBOYCITY_API_URL}/partner/v1/me`, {
    method: 'GET',
    headers: {
      Authorization: `Bearer ${MOTOBOYCITY_API_KEY}`,
    },
  });

  const data = await response.json();
  if (!response.ok) {
    throw createPartnerApiError(response, data);
  }

  console.log('Empresa vinculada:', data.company.tradeName);
  console.log('Sistema parceiro:', data.partnerSystem);
  console.log('Escopos:', data.scopes);
  console.log('Modalidade padrão:', data.defaultServiceTypeId);
  console.log('Limite req/min:', data.rateLimitPerMinute);
  return data;
}
```

---

## 2. Criação de Entrega (`POST /partner/v1/deliveries`)

### 2.1 cURL — Modo A (endereço de destino conhecido)

```sh
curl -sS -i -X POST "$MOTOBOYCITY_API_URL/partner/v1/deliveries" \
  -H "Authorization: Bearer $MOTOBOYCITY_API_KEY" \
  -H "Content-Type: application/json" \
  -H "Idempotency-Key: erp-venda-2026-000101" \
  -d '{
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
    "requiresReturn": false
  }'
```

### 2.2 cURL — Modo B (endereço de entrega definido em campo pelo GPS)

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
      "zip": "01002000",
      "referenceNote": "Próximo à praça"
    },
    "recipientName": "Carlos Santos",
    "recipientPhone": "11900000002",
    "driverNote": "Confirmar endereço exato com o destinatário",
    "customerPaymentMethod": "CARD",
    "requiresReturn": true
  }'
```

### 2.3 JavaScript / Node.js (`fetch`)

```js
async function createDelivery(payload, idempotencyKey) {
  const response = await fetch(`${MOTOBOYCITY_API_URL}/partner/v1/deliveries`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${MOTOBOYCITY_API_KEY}`,
      'Content-Type': 'application/json',
      'Idempotency-Key': idempotencyKey,
    },
    body: JSON.stringify(payload),
  });

  const data = await response.json();
  if (!response.ok) {
    throw createPartnerApiError(response, data);
  }

  return {
    delivery: data,
    replayed: response.headers.get('x-idempotency-replayed') === 'true',
    requestId: response.headers.get('x-request-id'),
  };
}
```

---

## 3. Consulta por Identificador Externo (`GET /partner/v1/deliveries/by-external-id/:externalOrderId`)

### cURL

```sh
curl -sS -X GET "$MOTOBOYCITY_API_URL/partner/v1/deliveries/by-external-id/VENDA-2026-000101" \
  -H "Authorization: Bearer $MOTOBOYCITY_API_KEY"
```

### JavaScript / Node.js (`fetch`)

```js
async function getDeliveryByExternalId(externalOrderId, { signal } = {}) {
  const encodedId = encodeURIComponent(externalOrderId);
  const response = await fetch(
    `${MOTOBOYCITY_API_URL}/partner/v1/deliveries/by-external-id/${encodedId}`,
    {
      method: 'GET',
      headers: {
        Authorization: `Bearer ${MOTOBOYCITY_API_KEY}`,
      },
      signal,
    },
  );

  const data = await response.json();
  if (!response.ok) {
    throw createPartnerApiError(response, data);
  }

  return data;
}
```

---

## 4. Consulta por ID da Entrega (`GET /partner/v1/deliveries/:id`) e Listagem

### cURL

```sh
# Consulta detalhada por UUID
curl -sS -X GET "$MOTOBOYCITY_API_URL/partner/v1/deliveries/b62f1a9c-3c40-4d85-9e2a-123456789001" \
  -H "Authorization: Bearer $MOTOBOYCITY_API_KEY"

# Listagem filtrada por status e período (YYYY-MM-DD)
curl -sS -X GET "$MOTOBOYCITY_API_URL/partner/v1/deliveries?page=1&pageSize=20&status=ACCEPTED&from=2026-12-01&to=2026-12-07" \
  -H "Authorization: Bearer $MOTOBOYCITY_API_KEY"
```

### JavaScript / Node.js (`fetch`)

```js
async function getDeliveryById(deliveryId) {
  const response = await fetch(`${MOTOBOYCITY_API_URL}/partner/v1/deliveries/${deliveryId}`, {
    method: 'GET',
    headers: {
      Authorization: `Bearer ${MOTOBOYCITY_API_KEY}`,
    },
  });

  const data = await response.json();
  if (!response.ok) {
    throw createPartnerApiError(response, data);
  }

  return data;
}

async function listDeliveries(filters = {}) {
  const params = new URLSearchParams();
  if (filters.page) params.set('page', String(filters.page));
  if (filters.pageSize) params.set('pageSize', String(filters.pageSize));
  if (filters.status) params.set('status', filters.status);
  if (filters.externalOrderId) params.set('externalOrderId', filters.externalOrderId);
  if (filters.from) params.set('from', filters.from);
  if (filters.to) params.set('to', filters.to);

  const query = params.toString();
  const url = `${MOTOBOYCITY_API_URL}/partner/v1/deliveries${query ? `?${query}` : ''}`;

  const response = await fetch(url, {
    method: 'GET',
    headers: {
      Authorization: `Bearer ${MOTOBOYCITY_API_KEY}`,
    },
  });

  const data = await response.json();
  if (!response.ok) {
    throw createPartnerApiError(response, data);
  }

  return data;
}
```

---

## 5. Cancelamento (`POST /partner/v1/deliveries/:id/cancel`)

### cURL

```sh
curl -sS -X POST "$MOTOBOYCITY_API_URL/partner/v1/deliveries/b62f1a9c-3c40-4d85-9e2a-123456789001/cancel" \
  -H "Authorization: Bearer $MOTOBOYCITY_API_KEY" \
  -H "Content-Type: application/json" \
  -d '{"reason": "Cliente cancelou o pedido antes da saída"}'
```

### JavaScript / Node.js (`fetch`)

```js
async function cancelDelivery(deliveryId, reason) {
  const response = await fetch(
    `${MOTOBOYCITY_API_URL}/partner/v1/deliveries/${deliveryId}/cancel`,
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${MOTOBOYCITY_API_KEY}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(reason ? { reason } : {}),
    },
  );

  const data = await response.json();
  if (!response.ok) {
    const err = createPartnerApiError(response, data);
    if (err.code === 'DELIVERY_NOT_CANCELLABLE' || err.code === 'DELIVERY_ALREADY_COMPLETED') {
      // Caso esperado quando o motoboy já aceitou ou concluiu antes do clique de cancelamento
      console.warn(`Cancelamento não permitido (${err.code}) [requestId=${err.requestId}]`);
    }
    throw err;
  }

  return data;
}
```

---

## 6. Tratamento Estruturado de Erros

### Formato de erro retornado pela API

```json
{
  "error": {
    "code": "VALIDATION_ERROR",
    "message": "Dados da requisição inválidos.",
    "retryable": false,
    "details": [
      {
        "field": "dropoffAddress.zip",
        "message": "CEP inválido."
      }
    ],
    "requestId": "6e7d8c9b-1234-4abc-9def-0123456789ab"
  }
}
```

### Helper em JavaScript / Node.js

```js
class PartnerApiHttpError extends Error {
  constructor({ status, code, message, retryable, details, requestId, retryAfterSeconds }) {
    super(message);
    this.name = 'PartnerApiHttpError';
    this.status = status;
    this.code = code;
    this.retryable = retryable;
    this.details = details;
    this.requestId = requestId;
    this.retryAfterSeconds = retryAfterSeconds;
  }
}

function createPartnerApiError(response, body) {
  const apiError = body?.error ?? {};
  const retryAfterRaw = response.headers.get('retry-after');
  const retryAfterParsed = retryAfterRaw ? Number(retryAfterRaw) : null;

  return new PartnerApiHttpError({
    status: response.status,
    code: apiError.code ?? 'HTTP_ERROR',
    message: apiError.message ?? `Falha HTTP ${response.status}`,
    retryable:
      typeof apiError.retryable === 'boolean'
        ? apiError.retryable
        : response.status === 429 || response.status >= 500,
    details: Array.isArray(apiError.details) ? apiError.details : undefined,
    requestId: apiError.requestId ?? response.headers.get('x-request-id') ?? 'unknown',
    retryAfterSeconds: Number.isFinite(retryAfterParsed) ? retryAfterParsed : null,
  });
}
```

---

## 7. Retentativa Segura Sem Duplicar Entregas

### Conceito em cURL (replay idempotente)

Se o primeiro `POST /partner/v1/deliveries` terminar em timeout, erro de rede ou HTTP `5xx`, consulte o `externalOrderId` com o escopo `deliveries:read`. Se precisar reenviar, preserve o payload e a `Idempotency-Key` gravados para a venda.

- Se a primeira tentativa chegou a gravar a entrega, o reenvio retorna **`200 OK`**, `X-Idempotency-Replayed: true` e o mesmo `id`, inclusive quando `scheduledAt` já passou.
- Se a primeira tentativa falhou antes de gravar, a API cria normalmente (`201 Created`, `X-Idempotency-Replayed: false`).
- Se o agendamento nunca foi gravado e o horário já passou, a API retorna `400` para o operador reavaliar a venda.

Após um cancelamento com resultado incerto, a mesma consulta mostra o estado atual. Você também pode repetir `POST /partner/v1/deliveries/{id}/cancel` para o mesmo ID.

### Implementação completa em JavaScript / Node.js (`fetch`)

```js
function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function computeBackoffMs(attempt, retryAfterSeconds) {
  if (retryAfterSeconds && retryAfterSeconds > 0) {
    return retryAfterSeconds * 1000;
  }
  const baseMs = 1000 * 2 ** (attempt - 1);
  const jitterMs = Math.floor(Math.random() * 400);
  return Math.min(baseMs + jitterMs, 15_000);
}

/**
 * Envia solicitação de entrega com timeout, backoff e proteção contra duplicidade.
 * Garanta que `idempotencyKey` tenha sido gerada e persistida no ERP antes desta chamada.
 */
async function createDeliveryWithSafeRetry(payload, idempotencyKey, maxAttempts = 4) {
  const serializedBody = JSON.stringify(payload);

  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 10_000);

    try {
      const response = await fetch(`${MOTOBOYCITY_API_URL}/partner/v1/deliveries`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${MOTOBOYCITY_API_KEY}`,
          'Content-Type': 'application/json',
          'Idempotency-Key': idempotencyKey,
        },
        body: serializedBody,
        signal: controller.signal,
      });

      let body = null;
      try {
        body = await response.json();
      } catch {
        body = null;
      }

      if (response.ok && typeof body?.id === 'string') {
        return {
          delivery: body,
          replayed: response.headers.get('x-idempotency-replayed') === 'true',
          requestId: response.headers.get('x-request-id'),
        };
      }

      if (response.ok) throw new Error('Resposta sem o ID da entrega.');
      throw createPartnerApiError(response, body);
    } catch (error) {
      clearTimeout(timeout);
      const uncertain = !(error instanceof PartnerApiHttpError) || error.status >= 500;
      if (uncertain) {
        const delivery = await getDeliveryByExternalId(payload.externalOrderId, {
          signal: AbortSignal.timeout(5_000),
        }).catch(() => null);

        if (delivery) {
          return { delivery, replayed: false, reconciled: true, requestId: error.requestId ?? null };
        }
      }
      if ((!uncertain && !error.retryable) || attempt === maxAttempts) {
        throw error;
      }
      await sleep(computeBackoffMs(attempt, error.retryAfterSeconds));
    } finally {
      clearTimeout(timeout);
    }
  }

  throw new Error('Número máximo de tentativas excedido ao criar entrega.');
}
```
