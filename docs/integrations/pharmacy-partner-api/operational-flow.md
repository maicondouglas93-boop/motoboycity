# Fluxo Operacional — Integração Partner API MotoBoyCity

> **Aviso de revisão interna:** os diagramas abaixo representam exclusivamente os fluxos e estados confirmados na implementação atual (`partner/v1`). Não prometem webhooks outbound ou recursos não implementados.

---

## 1. Fluxo Ponta a Ponta (Venda Confirmada até Entrega Finalizada ou Cancelada)

```mermaid
flowchart TD
    A["1. Venda confirmada no sistema da farmácia"] --> B["2. ERP gera externalOrderId e Idempotency-Key"]
    B --> C["3. ERP envia POST /partner/v1/deliveries"]
    C --> D{"Autenticação, escopo e schema válidos?"}
    D -- "Não (400/401/403)" --> D1["ERP registra erro e requestId sem repetir em loop"]
    D -- "Sim" --> E{"Idempotência / conflito (409)?"}
    E -- "Replay idêntico (200)" --> F["API retorna entrega já existente (X-Idempotency-Replayed: true)"]
    E -- "Conflito de payload/chave (409)" --> E1["ERP ajusta ou gera novo externalOrderId se aplicável"]
    E -- "Novo pedido válido" --> G{"Modo de criação"}
    G -- "Modo A (destinationKnownAtCreation: true)" --> G1["Servidor roteiriza, calcula valor (pricingStatus: CALCULATED)"]
    G -- "Modo B (destinationKnownAtCreation: false)" --> G2["Registra sem rota prévia (pricingStatus: PENDING_DELIVERY)"]
    G1 --> H["4. Entrega gravada (201 Created)"]
    G2 --> H
    H --> I{"Possui scheduledAt futuro?"}
    I -- "Sim" --> J["Status: SCHEDULED (aguarda janela agendada)"]
    I -- "Não" --> K["Status: AWAITING_DRIVER (fila operacional)"]
    J --> K
    K --> L{"Cancelamento via API antes do aceite?"}
    L -- "Sim: POST /:id/cancel" --> M["Status terminal: CANCELLED (200 OK)"]
    L -- "Não: entregador aceita" --> N["Status: ACCEPTED (driver.name visível no polling)"]
    N --> O["Status: COLLECTED (coletado na farmácia)"]
    O --> P{"Resultado em campo"}
    P -- "Entregue sem retorno" --> Q["Status terminal: COMPLETED (Modo B calcula preço pelo GPS)"]
    P -- "Entregue com requiresReturn: true" --> R["Status: DELIVERED (Modo B já calcula preço; aguarda volta)"]
    P -- "Insucesso (FAILED + failureReason)" --> S["Status: FAILED (retorno obrigatório até loja; preço calculado)"]
    R --> Q
    S --> Q
    F --> T["5. ERP acompanha via polling (GET /deliveries/:id ou /deliveries)"]
    J --> T
    K --> T
    N --> T
    O --> T
    R --> T
    S --> T
    T --> U{"Status terminal atingido?"}
    U -- "COMPLETED ou CANCELLED" --> V["ERP encerra polling e atualiza pedido"]
    U -- "Estado aberto" --> T
```

---

## 2. Diagrama de Sequência (ERP da Farmácia × Partner API × Operação)

```mermaid
sequenceDiagram
    autonumber
    participant ERP as Sistema da Farmácia (ERP)
    participant API as MotoBoyCity Partner API
    participant OPS as Operação MotoBoyCity (Despacho / Entregador)

    Note over ERP: Venda confirmada no ERP/PDV
    ERP->>API: POST /partner/v1/deliveries (Bearer + Idempotency-Key)
    API->>API: Valida API Key, escopo, schema e idempotência
    alt Criação com sucesso (Modo A calcula antes; Modo B nasce PENDING_DELIVERY)
        API-->>ERP: 201 Created (id, status, pricingStatus, X-Request-Id)
    else Timeout / reenvio idêntico após falha transitória
        ERP->>API: POST /partner/v1/deliveries (mesmo payload + mesma Idempotency-Key)
        API-->>ERP: 200 OK (X-Idempotency-Replayed: true, mesmo id)
    end

    API->>OPS: Entrega entra no fluxo operacional (em produção)

    opt Cancelamento solicitado antes do aceite
        ERP->>API: POST /partner/v1/deliveries/{id}/cancel
        alt Ainda em SCHEDULED ou AWAITING_DRIVER
            API-->>ERP: 200 OK (status: CANCELLED)
        else Já em ACCEPTED / COLLECTED / DELIVERED / FAILED / COMPLETED
            API-->>ERP: 409 Conflict (DELIVERY_NOT_CANCELLABLE ou DELIVERY_ALREADY_COMPLETED)
        end
    end

    Note over ERP,API: Sem webhooks outbound na v1 — acompanhamento por polling em estados abertos
    loop Enquanto status não for COMPLETED nem CANCELLED
        ERP->>API: GET /partner/v1/deliveries/{id}
        API-->>ERP: 200 OK (status, driver, pricingStatus, totalValue, statusHistory)
    end
```

---

## 3. Notas Importantes sobre o Comportamento Operacional

1. **Disparo após confirmação da venda:** o envio deve acontecer apenas quando a venda estiver confirmada para entrega na farmácia, evitando criação desnecessária de corridas ou bloqueio por aceite precoce.
2. **Ausência de webhooks outbound na `v1`:** toda mudança de estado (`ACCEPTED`, `COLLECTED`, `DELIVERED`, `FAILED`, `COMPLETED`, `CANCELLED`) é obtida pelo sistema da farmácia por meio de consultas `GET`.
3. **Cancelamento concorrente:** caso o cliente cancele na farmácia no mesmo instante em que um entregador aceita no aplicativo, a transição concorrente é serializada no banco do MotoBoyCity: apenas uma vence (ou a corrida vai para `CANCELLED` com `200 OK`, ou o cancelamento retorna `409 DELIVERY_NOT_CANCELLABLE` mantendo `ACCEPTED`).
4. **Sandbox:** use o ambiente para validar contrato, autenticação, idempotência, consultas e cancelamento pré-aceite. O despacho para motoboys e as operações financeiras ficam bloqueados.
