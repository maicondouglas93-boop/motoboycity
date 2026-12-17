# Impressão automática de pedidos da loja online — MOTOboyCity Impressão

## Visão geral

Cada loja cadastrada pode conectar sua própria impressora térmica 80 mm (Elgin i8/i9, Bematech, Epson, Daruma ou compatível ESC/POS) ao MOTOboyCity usando o programa Windows **MOTOboyCity Impressão** (`desktop/print-agent`).

Quando um pedido chega na loja online (`store_orders`), a API enfileira um job de impressão exclusivo daquela empresa (`store_print_jobs`) e o entrega em tempo real via Socket.IO (`store-print:job`) ao programa da loja, com fallback automático por polling HTTP a cada 15 segundos — funcionando mesmo com o navegador fechado.

## Como instalar e configurar em uma loja

1. **No painel da loja (`company-web`), abra `Loja → Impressão` (`/loja/impressao`):**
   - Ative **Impressão automática dos pedidos da loja online**.
   - Escolha o gatilho: **Assim que o pedido chegar** (`AO_CHEGAR`) ou **Somente ao aceitar o pedido** (`AO_ACEITAR`).
   - Defina o número de vias (`1` a `3`), corte automático e bip sonoro na impressora.
   - Salve as configurações.
   - Em **Conexão do programa Windows**, dê um nome à estação (ex.: `Caixa principal`) e clique em **Gerar chave de conexão**.
   - Copie o **Endereço do servidor** e a **Chave gerada** (`mbc_prt_...`). Por segurança, a chave completa é exibida uma única vez.

2. **No computador Windows da loja:**
   - Execute o instalador `MOTOboyCity-Impressao-Setup-1.0.0.exe` (gerado em `desktop/print-agent/release/`).
   - Na janela **MOTOboyCity Impressão**, cole o endereço do servidor e a chave da loja e clique em **Validar chave**.
   - Escolha o modo da impressora:
     - **USB / Spooler Windows — ESC/POS direto (`WINDOWS_RAW`, recomendado):** envia comandos ESC/POS (CP850) direto via `winspool.drv` para qualquer impressora térmica instalada no Windows, sem caixa de diálogo e sem distorção de margens.
     - **Rede local TCP/IP — porta 9100 (`NETWORK_TCP`):** envia ESC/POS diretamente para o IP/porta da impressora de rede.
     - **Driver Windows — impressão silenciosa (`WINDOWS_DRIVER`, fallback):** renderiza HTML monocromático 80 mm e imprime silenciosamente pelo driver padrão do Windows.
   - Mantenha marcada a opção **Iniciar automaticamente junto com o Windows**.
   - Clique em **Salvar e conectar** e depois em **Testar impressão**.

3. **Uso diário:**
   - Ao fechar a janela do programa, ele continua ativo na bandeja do Windows (ícone ao lado do relógio).
   - Em **Loja → Vendas**, além da impressão pelo navegador, aparece o botão **Imprimir na impressora** para reimprimir rapidamente um pedido.
   - Em **Loja → Impressão**, é possível acompanhar o status Online/Offline, ver as últimas impressões e clicar em **Reimprimir** caso alguma impressão tenha falhado (ex.: falta de papel ou impressora desligada).

## Regras operacionais e segurança

- **Isolamento multi-loja:** cada chave `mbc_prt_<prefixo>_<segredo>` pertence exclusivamente a uma `companyId`, é armazenada apenas com hash `SHA-256` (`store_print_agents`) e autenticada em tempo constante. Uma loja nunca vê ou reivindica jobs de outra.
- **Pix online:** pedidos em `AGUARDANDO_PAGAMENTO` **não** são impressos; a impressão só é disparada quando o pagamento é confirmado e o pedido entra em `NOVO` ou `ACEITO`.
- **Idempotência:** a impressão automática usa chave única `auto:<storeOrderId>` por empresa; o `claim` é atômico com lease de 90 s para recuperação caso o computador desligue no meio da impressão.
- **Cancelamento:** se um pedido for cancelado enquanto o job ainda está `PENDING`, o job é marcado como `EXPIRED` para evitar impressão tardia.
- **Revogação imediata:** gerar nova chave ou clicar em **Desconectar** no painel revoga a chave anterior no banco e derruba imediatamente a conexão Socket.IO antiga.
- **Sem acesso a segredos de usuário:** o programa Windows usa chave dedicada com escopo restrito às rotas `/print-agent/v1/*` e armazena a chave cifrada com Windows DPAPI (`safeStorage`).

## Como gerar novo instalador `.exe`

O projeto desktop fica isolado em `desktop/print-agent/` (fora do `pnpm-workspace.yaml` para não impactar o deploy da API no Render nem dos painéis na Vercel):

```powershell
cd desktop/print-agent
npm install
npm test
npm run dist:win
```

O instalador Windows x64 é gerado em `desktop/print-agent/release/MOTOboyCity-Impressao-Setup-<versao>.exe`.

## Observação sobre ensaio físico

A validação automatizada cobre contratos, migration PostgreSQL descartável, backend NestJS, painel `company-web`, gerador ESC/POS CP850, binding Win32 `winspool.drv` e entrega ponta a ponta via impressora TCP simulada em `127.0.0.1`. O ensaio físico em uma bobina térmica real (Elgin i8/i9, Bematech ou Epson) deve ser feito no primeiro caixa antes de habilitar para todas as lojas.
