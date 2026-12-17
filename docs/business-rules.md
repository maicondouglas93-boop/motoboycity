# Regras de negócio confirmadas — MOTOboyCity

> Fonte de verdade para decisões de negócio já confirmadas com o responsável do
> produto. Não redescubra, não re-questione e não "otimize" essas decisões —
> se uma tarefa tocar um destes temas, use a regra como dada. Se surgir uma
> subcasística realmente não coberta aqui (ex.: percentual exato de comissão,
> taxa exata de antecipação), trate só essa lacuna pontual como DECISÃO
> PENDENTE — não reabra a regra inteira.
>
> Este arquivo cobre **decisões**, que mudam raramente. Para **estado de
> implementação** (o que já está no código, o que falta, contratos exatos de
> endpoint), leia `docs/agent-handoff.md` — ele é atualizado com muito mais
> frequência e é a fonte mais atual se os dois divergirem.

## Retorno ao local de coleta

Não é um `DeliveryStatus` novo. É uma flag (`requiresReturn`) + valor
congelado (`returnValue`) em `Delivery`, vindo de `PricingTable.returnFee`
(valor fixo, não proporcional à distância). A flag pode nascer marcada pela
empresa ou ser ativada quando uma entrega dá problema depois da coleta e a
mercadoria precisa voltar. A empresa paga o extra (aumenta o valor total do
pedido). O valor é repassado 100% ao motoboy, sem comissão da plataforma na
perna de retorno.

No retorno planejado, a taxa fica congelada na criação e acontece entre
`DELIVERED` e `COMPLETED`. No insucesso, a corrida original permanece congelada
e somente a taxa de retorno vigente no momento do problema é acrescentada,
entre `FAILED` e `COMPLETED`. Pedido que já nasceu com retorno não recebe a taxa
novamente. O fechamento (`complete-return`) usa a confirmação do motoboy e,
quando o ADM configurar o raio de retorno, também exige GPS válido e proximidade
do endereço principal da empresa.

Para evitar que as lojas esqueçam de marcar o retorno (2026-11-01), antes de
finalizar a criação de pedido ou lote no `company-web` (formulário operacional
da Home e atalho **Chamar entregador**), o painel pergunta explicitamente se há
volta (**Não, sem volta** / **Sim, com volta**) e só então envia a criação com o
`requiresReturn` confirmado.

### Dinheiro a devolver à loja (2026-10-19)

Pedido do cliente, decisões confirmadas pelo responsável:

- **Toda entrega com retorno** pede, ao marcar entregue, quanto o motoboy vai
  devolver em dinheiro à loja. Ele digita o valor ou marca **"Não recebi
  dinheiro"** (cartão, Pix ou já pago). Não depende de a loja ter preenchido a
  forma de pagamento do cliente.
- **Só o motoboy informa.** A loja não informa o valor a cobrar na criação, e
  o sistema não compara valores.
- **A loja vê e o app lembra.** O valor aparece para a loja no pedido e no card
  do pedido voltando à loja, e no ADM. No app, "Devolva R$ X em dinheiro à
  loja" fica no card da Home e na tela do pedido até ele concluir o retorno. O
  fechamento do retorno continua como antes: a loja não confirma o
  recebimento.
- O valor fica no histórico do pedido ("Motoboy informou R$ X em dinheiro para
  devolver à loja"). É dinheiro do cliente, não da corrida: não entra em
  fatura, repasse nem carteira, e aparece também para o motoboy de salário
  fixo.
- Entrega marcada pelo aplicativo antigo ou pelo ADM fica **"não informado"**
  (nulo), nunca zero.

## Comissão (motoboy/plataforma)

Percentual, configurável pelo admin — não hardcoded, sem valor padrão fixo
decidido (isso é configuração de implementação, não decisão de negócio
bloqueante). A configuração global vale para tabelas gerais e como fallback
das tabelas personalizadas antigas que ainda não possuem uma divisão própria.

**O motoboy vê só o valor dele** (decisão de 2026-09-27, do usuário): o app
não mostra o valor total da entrega — o que a empresa paga à central — nem a
parte da plataforma.

## Motoboy de salário fixo

Decisão de 2026-09-27, do usuário: a central pode contratar motoboy com
**salário fixo**, pago fora do sistema, em vez de por corrida.

- A central escolhe na ficha do motoboy no ADM (cartão **Remuneração**): por
  corrida (o padrão) ou salário fixo. Fica registrado na auditoria.
- A entrega do motoboy de salário fixo é **100% da plataforma**: ao concluir, a
  parte do motoboy soma na da plataforma e nada entra na carteira dele. A
  empresa paga o mesmo de sempre.
- **O app não mostra valores a ele**: nem na oferta, nem nos pedidos, no
  histórico, no detalhe ou na confirmação da entrega, e o menu não tem carteira.
  O que ele cobra do cliente na entrega (forma de pagamento) continua visível —
  esse dinheiro é do cliente.
- Ele entra na fila de despacho como os outros; a ordem da fila é a que o ADM
  já edita.
- Trocar a remuneração vale para as entregas concluídas depois da troca; o que
  já está na carteira continua lá.

## Preços personalizados por empresa

O admin pode manter uma tabela de preços própria para uma empresa e tipo de
serviço. Quando existir uma tabela personalizada ativa, ela tem prioridade;
quando não existir, a empresa usa a tabela geral ativa da sua região.

Uma nova tabela desativa somente a anterior do mesmo escopo (empresa + tipo de
serviço, ou tabela geral + tipo de serviço). Valores já calculados continuam
congelados em `Delivery` e nunca são reescritos por uma alteração posterior.

Ao criar uma tabela personalizada nova, o admin também define o percentual do
subtotal base + distância destinado ao motoboy; a plataforma recebe o
complemento até 100%. Preço e divisão são versionados juntos por empresa e tipo
de serviço. Tabelas gerais continuam usando a divisão global. Tabelas
personalizadas antigas sem percentual próprio também continuam herdando a
divisão global, sem backfill nem mudança retroativa.

O retorno continua 100% com o motoboy. Cada taxa adicional continua usando seu
próprio `driverSharePercentage`; esses dois valores não são afetados pela
divisão personalizada da tabela.

## Taxa automática de chuva

O responsável aprovou ativar a taxa existente pela indicação de chuva atual
do Open-Meteo usando Lajinha–MG como referência, e desligar o automático após
30 minutos sem nova indicação de chuva. Probabilidade futura não ativa cobrança.
Após o relato de indicação de chuva sem chuva local, o filtro foi tornado mais
conservador: exige **volume de chuva/pancadas maior que zero E código WMO
compatível**, na mesma amostra atual de 15 minutos. Código isolado com zero mm
ou acumulado positivo com condição atual sem chuva não inicia a ativação nem
reinicia a espera seca. Não foi definido um novo limiar mínimo de intensidade
nem espera adicional para ligar: garoa com volume positivo compatível continua
elegível. Isso filtra inconsistências do modelo, não comprova chuva na rua;
a precisão real não foi medida contra observações locais.
Valor e repasse continuam definidos pelo ADM; taxas não se acumulam. O ADM
escolhe o modo por taxa: **Manual** (interruptor e horários opcionais existentes)
ou **Automática (chuva)** (somente clima, ignorando manual e horários).
A troca de modo desliga o interruptor manual, sem apagar os horários; voltar
ao Manual restaura a avaliação desses horários. A desativação geral vence tudo
e preserva o modo escolhido para uma futura reativação. O automático exige
opt-in no ADM, além de habilitação/vínculo da integração no servidor.
O responsável pediu suporte ao endpoint público sem chave; a ativação é
explícita e não dispensa conferir a licença de uso comercial do provedor.

A automação não altera preços já calculados. Dado meteorológico desatualizado
não autoriza cobrança automática; falha do provedor não bloqueia pedidos.
O serviço estima o clima da cidade, não comprova chuva em cada rua.

## Cálculo de distância

Rota real via Google Maps Routes API — explicitamente não é distância em
linha reta. O GPS continua obrigatório quando a posição capturada é o próprio
destino usado para calcular distância e preço. As conferências operacionais de
proximidade usam Haversine e só bloqueiam quando o respectivo raio foi
configurado pelo ADM.

## Validação de proximidade operacional

O ADM possui três raios globais independentes: coleta, entrega e retorno. `null`
mantém cada regra desligada, preservando pedidos e instalações existentes. Ao
configurar um raio, a API exige `lat`, `lng` e precisão do fix; recusa precisão
maior que o próprio raio e recusa distância Haversine acima do limite.

Coleta e retorno usam as coordenadas do endereço principal da empresa. Entrega
com destino conhecido usa as coordenadas do endereço de destino. Se o endereço
de referência não tiver coordenadas, a etapa é aceita sem a validação de
proximidade, registra essa exceção no histórico e avisa o administrador em tempo
real para corrigir o cadastro. A conferência também vale para marcação
retroativa quando há coordenadas, pois o raio configurado representa uma trava
operacional.

Retries idempotentes de uma etapa já aplicada não exigem outro fix. O aplicativo
captura a posição antes de coleta, entrega e retorno; entrega e retorno mantêm o
fix original na fila offline até a API confirmar. As duas tentativas de captura
para essas etapas aceitam somente posição atual (`maximumAge: 0`) e têm espera
total limitada. Retornos legados salvos sem coordenadas só recapturam a posição
quando o motoboy toca manualmente para sincronizar; um fix válido já congelado
nunca é substituído.

O painel administrativo permite desligar explicitamente os três raios. No
contrato parcial, campo ausente continua significando "manter o valor atual" e
`null` significa "desligar". A mesma distinção vale para o prazo automático de
coleta e para o teto de entregas simultâneas por motoboy. O tempo de resposta da
oferta e a comissão do entregador não aceitam `null`, porque isso impediria o
despacho e a precificação em vez de desligar uma regra opcional.

## Cancelamento

Empresa só pode cancelar enquanto nenhum motoboy aceitou. Admin pode
cancelar a qualquer momento, em qualquer status (exceto já
CANCELLED/COMPLETED). O motoboy pode cancelar um pedido atribuído a ele em
qualquer etapa operacional ativa. Antes da coleta, também pode apenas devolver
o pedido à fila; depois da coleta, pode informar problema e retornar a
mercadoria à loja. Sem penalidade monetária definida pra nenhum cenário de
cancelamento.

“Problema na entrega” não devolve o pedido à fila e não troca o entregador. A
ação só existe depois da coleta: mantém o mesmo motoboy responsável, muda o
pedido para devolução pendente e preserva o valor normal da corrida. Se o
pedido ainda não tinha retorno, acrescenta a taxa vigente ao total da empresa e
ao repasse do motoboy; a plataforma não participa desse adicional. O repasse
completo é liberado uma única vez quando ele confirma que devolveu a mercadoria
à empresa. Não há desconto e a taxa nunca pode ser duplicada.

As ações do motoboy usam o horário atual do servidor. O aplicativo não exige
mais declaração retroativa nem texto de justificativa para devolver à fila.
Quando um raio operacional estiver configurado e o endereço de referência tiver
coordenadas, a proximidade é obrigatória.
Confirmações simples continuam existindo para evitar toques acidentais e todas
as transições permanecem no histórico auditável.

## Encerramento offline pelo motoboy

O motoboy pode marcar a entrega e concluir o retorno mesmo durante uma queda de
internet. A ação é salva primeiro no aparelho e fica claramente identificada
como pendente de sincronização; o aplicativo tenta enviá-la novamente ao abrir,
voltar ao primeiro plano, reconectar ou por comando manual. A coordenada e a
precisão capturadas ao marcar a entrega ou concluir o retorno ficam congeladas
junto da ação. A única exceção é uma entrega cujo próprio destino será definido
por esse GPS e que a API recusou especificamente por baixa precisão: por toque
explícito em **Tentar GPS novamente**, o aplicativo pode trocar somente esse fix
inválido por uma medição atual. Falhas de rota, proximidade, sessão, estado ou
qualquer outro motivo continuam usando o payload original.

O encerramento local não antecipa efeitos oficiais. Status auditável, horário
da transição, cálculo definitivo, faturamento e repasse só passam a valer após
a API confirmar a ação. O horário oficial continua sendo o horário do servidor
na sincronização. Entrega e retorno pendentes são enviados na ordem, sem
duplicar histórico ou crédito, e a fila é vinculada à identidade do motoboy
para nunca ser transmitida pela conta de outra pessoa no mesmo aparelho.

Uma finalização local `DELIVER` é incompatível quando a API confirma que o
pedido ainda está em `ACCEPTED`: não houve coleta oficial e não existe entrega
válida para reenviar. Esse registro e qualquer `COMPLETE_RETURN` dependente são
removidos silenciosamente, não contam como sincronizados e não podem bloquear o
botão de coleta. Cada mutação compara o ID e a geração (`queuedAt`) observada,
para uma sincronização antiga nunca alterar uma tentativa nova. Entregas
guardadas quando o estado real é `COLLECTED` continuam preservadas. Avisos ficam
reservados para problemas que ainda exigem uma ação real do motoboy.

## Intervenções operacionais pelo administrador

Nos cards das filas, o administrador pode trocar o entregador, confirmar
coleta, confirmar entrega, cancelar ou finalizar um pedido. Toda intervenção
exige motivo, grava o usuário administrador no histórico e respeita a ordem das
etapas. A coleta continua atômica para o lote inteiro. Marcar uma entrega sem
retorno também conclui o pedido e libera o repasse; com retorno, mantém o pedido
em `DELIVERED` até a finalização.

O painel não marca como entregue um pedido cujo destino e preço ainda dependem
do GPS do motoboy. Sem a coordenada real, não existe distância segura para
calcular cobrança e repasse; esse caso precisa ser confirmado pelo aplicativo.

Quando um pedido continua em `AWAITING_DRIVER` depois que a rodada automatica
termina, o menu do card permite ao administrador reenviar a oferta para um
motoboy especifico. A escolha manual pode repetir um motoboy que ja recusou ou
deixou expirar aquele pedido, mas nao ignora as regras operacionais: o pedido
precisa estar sem oferta pendente e o motoboy precisa estar online, ativo,
habilitado na regiao/modalidade, dentro da capacidade, sem outra oferta
pendente e fora de punicao. Em lote, a nova oferta abrange o lote inteiro.
O reenvio usa o mesmo prazo, Socket.IO e push do despacho normal, exige motivo
e registra o administrador no historico.

## Timeout de despacho

Fila via Redis. Oferta vai pro primeiro motoboy da fila; duração da janela
de aceite é configurável pelo admin (não hardcoded); se expirar sem
resposta, a oferta passa automaticamente pro próximo da fila.

Uma oferta criada com timeout válido consome a vez do motoboy e o move para o
fim da sequência. Assim a fila é circular mesmo quando o motoboy pode carregar
mais de um pedido; recusa e expiração continuam procurando o próximo elegível.
O prazo nasce no servidor e viaja também como instante absoluto; Socket,
consulta pendente e push nunca reiniciam o cronômetro quando a mensagem chega
atrasada ou repetida.

Depois que o aceite foi confirmado na transação do banco, falha ou lentidão ao
remover o job antigo do Redis não transforma o aceite em erro para o motoboy. A
limpeza é posterior e idempotente; se o job remanescente executar, encontra a
oferta já aceita e não expira o pedido.

A Home do administrador mostra a sequência global dos motoboys online e permite
reordená-la. Sem ajuste manual, a prioridade inicial segue a entrada online mais
antiga. A mudança manual vale somente para ofertas futuras: não cancela oferta pendente
nem altera pedido aceito. Região, modalidades habilitadas, heartbeat, bloqueio e
capacidade continuam filtrando os candidatos; quando um motoboy incompatível é
ignorado, a ordem relativa dos demais é preservada.

O motoboy online também pode consultar essa sequência global no aplicativo,
incluindo sua posição e os nomes dos demais entregadores na fila. A consulta não
expõe telefone, localização, versão do aplicativo nem identificadores internos.

Na Home do motoboy, pedidos já aceitos são ordenados pelo aceite da atribuição
atual, do mais antigo no topo para o mais novo abaixo. Coleta, entrega ou retorno
não mudam essa posição; se o pedido voltar à fila e for aceito novamente, vale o
novo aceite.

## Persistência da disponibilidade do motoboy

O botão **Ativo** representa a intenção explícita do motoboy de permanecer
online. Uma queda temporária de internet não desliga essa intenção: o aplicativo
mantém o serviço de localização e tenta reafirmar a presença automaticamente no
bootstrap, na reconexão, ao voltar ao primeiro plano e nos heartbeats nativos.
Se a ausência superar o TTL, o servidor continua removendo o motoboy do despacho
e do mapa até receber um novo fix válido; a recuperação não cria presença
fantasma. Ao reentrar depois de uma expiração, ele volta conforme a regra normal
da fila vigente, sem recuperar uma prioridade Redis já removida.

Ficar offline manualmente, sair da conta, perder a sessão, ter a conta bloqueada
ou não possuir permissão/GPS válidos encerra o rastreamento e cancela a intenção
persistida. Falhas transitórias de rede, limite ou servidor mantêm a intenção e
continuam sendo tentadas; recusas definitivas de autenticação ou conta não são
repetidas indefinidamente.

Da mesma forma, somente uma resposta nativa válida confirmando notificações
desabilitadas retira o motoboy do despacho por esse motivo. Uma falha temporária
na ponte Android não é interpretada como permissão negada.

## Suspensão/bloqueio de motoboy

Decisão exclusiva do admin, sem prazo definido, sem processo formal de
recurso.

O administrador também pode impedir um motoboy de atender uma empresa
específica, com motivo obrigatório e possibilidade de liberação posterior.
Esse bloqueio vale somente para trabalho novo: retira ofertas pendentes daquela
empresa, exclui seus pedidos do despacho automático e da vitrine do motoboy e
impede reoferta, aceite e reatribuição manual. Entregas que já estavam aceitas
ou coletadas continuam com o mesmo motoboy até o encerramento normal.

## Saque

O administrador escolhe o dia do ciclo financeiro, usando o fuso de
`America/Sao_Paulo`. Às 00:00 desse dia, o repasse das entregas sai do saldo
bloqueado e o motoboy pode solicitar o saque. Domingo, sábado ou qualquer outro
dia numerado continuam sendo ciclos semanais; a opção “todos os dias” cria um
ciclo diário às 00:00. O padrão preservado é segunda-feira. Sem valor mínimo e
sem taxa.

Ao trocar o dia, o servidor recalcula também os créditos ainda bloqueados. Uma
entrega concluída depois das 00:00 do próprio dia entra no ciclo seguinte.

## Antecipação

Taxa e limite configuráveis pelo admin (mesmo padrão da comissão) — sem
valores fixos decididos.

## Faturamento da empresa

Na consulta administrativa de pedidos, **em aberto** significa não pagos pela
empresa, não pedidos em andamento. Inclui entregas `COMPLETED` com cobrança
`BILLED` ainda sem fatura ou vinculadas a fatura `PENDING`/`OVERDUE`. O pagamento
do destinatário não quita a cobrança da plataforma à empresa; pedidos `ONLINE`,
cancelados ou ainda em andamento não compõem esse filtro. “Todos” consulta
também outros estados: a soma dos preços dos pedidos não representa, nesse
caso, saldo devedor. O intervalo pode considerar criação ou conclusão; neste
último caso, somente pedidos concluídos têm data elegível.

Cada empresa tem uma política própria de fechamento. O administrador pode
escolher fechamento **manual**, executado quando quiser no detalhe da empresa,
ou **automático**. No automático, a frequência pode ser semanal, com um dia da
semana configurado, ou mensal, com dia de 1 a 31; quando o mês não possui o dia
escolhido, o corte ocorre no último dia civil daquele mês. O job avalia os
cortes devidos diariamente às 00:05 de `America/Sao_Paulo` e cada ciclo é
processado uma única vez, mesmo quando não há pedidos faturáveis.

Empresas já existentes mantêm, por padrão, o fechamento automático semanal de
segunda-feira. O vencimento permanece no mesmo dia do fechamento.

A empresa pode gerar uma cobrança **Pix pelo Asaas** para uma fatura pendente ou
vencida. Existe no máximo uma cobrança corrente por fatura e ambiente; Sandbox e
Produção não reutilizam cliente, pagamento, QR Code nem evento. Timeout é reconciliado
pela referência externa antes de qualquer nova criação. A fatura nunca é quitada
pelo navegador nem por `PAYMENT_CONFIRMED`: somente um webhook autenticado
`PAYMENT_RECEIVED`, com status `RECEIVED`, cliente, referência e valor exato
conferidos, muda a fatura para `PAID`/`ONLINE` e grava o histórico. O ID do evento
do Asaas é persistido para que reentregas não produzam duas baixas.

O administrador também pode configurar, por empresa, a suspensão automática
após 1 a 365 dias de atraso. Sem prazo configurado, o bloqueio fica desativado.
A suspensão acontece quando uma fatura em aberto atinge o limite e fica
registrada no histórico de status. Ela **não encerra a sessão**:
os membros ainda entram para consultar pedidos, faturas e regularizar o
pagamento. Enquanto a empresa estiver suspensa, nenhum novo pedido pode ser
criado — pela empresa, pelo administrador em seu nome ou por integração — e o
despacho não gera nova oferta, não ativa agendado nem mostra pedido na vitrine.
Pedido que já foi aceito ou coletado continua seu fluxo normal. Pagamento não
reativa uma suspensão aplicada manualmente pelo administrador. Quando a
suspensão foi automática por inadimplência, uma confirmação válida de pagamento
reativa a empresa automaticamente somente se não restar outra fatura que já
atinja o mesmo prazo de bloqueio. A reativação fica registrada no histórico de
status; em confirmação manual, também conserva o administrador que confirmou a
baixa como autor.

No detalhe administrativo da fatura, o painel pode abrir o WhatsApp do
responsável `OWNER` ativo com uma mensagem pré-preenchida contendo somente
empresa, número da fatura, valor, vencimento e quantidade de pedidos. Se houver
mais de um responsável ativo, o administrador escolhe o destinatário. O painel
normaliza telefones brasileiros para `55 + DDD + número`; o envio final é
manual no WhatsApp. Não há anexo automático, PDF, token, link autenticado ou
dado pessoal na mensagem.

A empresa pode usar **Já paguei** para informar valor, data e observação de um
pagamento manual. Esse aviso não quita nem altera a fatura: somente o
administrador pode confirmar o recebimento pelo fluxo normal de baixa ou
recusar informando o motivo. Existe no máximo um aviso pendente por fatura; se
ele for recusado, a empresa pode corrigir os dados e enviar outro.

## Regiões

Cada empresa e entregador pertence a uma única região (cidade/praça operacional).
Não existe vínculo simultâneo com várias regiões para a mesma empresa ou o mesmo
entregador.

Decisões confirmadas em 2026-10-31:

- **Mesmo login de ADM com seletor de cidade no painel:** a administração mantém
  um único login (`ADMIN`) e alterna no topo do painel entre **Todas as cidades**
  e uma cidade específica para separar listagens e cadastros de empresas e
  entregadores, visão operacional da Home (mapa, filas, motoboys online,
  motoboys sem posição, reordenação da fila da cidade preservando os slots das
  demais praças e feed de atividade), lista/rastreamento de pedidos e relatórios
  operacionais.
- **Escolha de cidade no autocadastro:** tanto o autocadastro da empresa no
  painel web (`/register`) quanto o autocadastro do motoboy no aplicativo
  (`RegisterScreen`) consultam as cidades ativas (`GET /auth/regions`) e exigem a
  escolha da cidade de atuação. A API mantém fallback opcional para a única
  região ativa apenas por retrocompatibilidade com APKs antigos ainda em campo.
  O ADM continua podendo definir a cidade ao cadastrar pelo painel e transferir
  empresa ou entregador de cidade na ficha de manutenção.
- **Escopo preservado:** tabelas de preço já são regionais; taxas adicionais,
  horários de funcionamento e o botão manual de **Abrir / Finalizar
  atendimentos** permanecem globais nesta etapa.

## Cadastro de entregador pelo administrador

Além do autocadastro no aplicativo, o administrador pode criar um entregador na
aba **Entregadores**. O cadastro exige dados pessoais e de acesso, PIX, região
ativa e pelo menos uma modalidade ativa. A primeira modalidade selecionada é a
principal.

O perfil criado pelo admin segue exatamente o mesmo portão operacional do
autocadastro: nasce com aprovação `PENDING`, conta `ACTIVE` e disponibilidade
`UNAVAILABLE`. Aprovar continua sendo uma ação administrativa separada; o
cadastro não autoaprova nem coloca o entregador online. Veículo e documentos não
fazem parte desta etapa porque ainda não existe fluxo integrado de upload e
revisão desses itens.

## Cadastro de empresa e redefinição de senha pelo administrador

O administrador pode cadastrar uma empresa diretamente na aba **Empresas**.
O cadastro exige responsável, contato/WhatsApp, CPF ou CNPJ, razão social,
nome fantasia, senha inicial e seleção explícita de uma região ativa. A criação
é atômica (`User` + `Company` + vínculo `OWNER`) e mantém o mesmo portão do
autocadastro: a empresa nasce `PENDING_APPROVAL` e a aprovação continua sendo
uma ação separada.

O administrador pode redefinir a senha de um entregador e de um responsável
`OWNER` ativo escolhido explicitamente dentro da empresa. Operadores, membros
inativos e usuários sem vínculo com o alvo não podem ser usados por essas
rotas. A nova senha tem no mínimo oito caracteres, nunca é devolvida nem
registrada em texto, e encerra imediatamente os tokens REST e conexões realtime
emitidos para a credencial anterior. A revogação usa uma impressão SHA-256 do
hash bcrypt no JWT, sem armazenar sessões no servidor e sem alterar a decisão
arquitetural de JWT em `localStorage`.

Ao redefinir a senha de um entregador, o sistema também o deixa indisponível,
fecha a presença operacional, remove o heartbeat do Redis e devolve ofertas
pendentes para a fila. Hash novo, indisponibilidade e fechamento do log são uma
única transação de banco. Redis e fila usam operações idempotentes com
retentativa; o timeout da oferta só é removido depois que o redespacho termina.
Uma requisição de presença que tenha começado antes da troca só pode gravar
enquanto a credencial autenticada ainda corresponde ao hash atual; assim ela
não religa o entregador depois do reset.

Tokens emitidos antes da introdução dessa impressão são rejeitados uma única
vez após o deploy; os usuários precisam entrar novamente. Isso evita que um
token legado sobreviva a uma redefinição administrativa.

## Troca da própria senha pela empresa

Qualquer membro ativo autenticado da empresa pode alterar a senha da própria
conta, sem depender do administrador. A operação exige a senha atual correta,
uma nova senha diferente com pelo menos oito caracteres e confirmação apenas na
interface. Depois da troca, tokens REST e conexões realtime da credencial
anterior são encerrados, e o usuário precisa entrar novamente com a nova senha.
Senha e hash nunca fazem parte da resposta, dos logs ou da interface.

## Foto de perfil

Qualquer usuário autenticado pode substituir a própria foto de perfil. O
arquivo é enviado pela API ao ImageKit; o PostgreSQL guarda somente
`avatarExternalFileId` e `avatarUrl`. A API aceita JPEG, PNG ou WebP de até
5 MB e 4096 x 4096 pixels, valida o conteúdo real do arquivo e, depois de
persistir a nova referência, tenta remover a imagem anterior. Se a gravação no
banco falhar, a imagem nova deve ser removida do provedor para não deixar
arquivo órfão.

O fluxo de interface está disponível no perfil do app do entregador e no
perfil do usuário autenticado do Company Web. A imagem continua pertencendo ao
`User`; logotipo compartilhado da empresa, veículo e documentos são recortes
separados.

## Integração com serviço de entrega

Só Aiqfome. As integrações mostradas em dado mock antigo não são escopo
real.

## Origem do pedido

Pedidos vêm tanto de criação manual (company-web) quanto do webhook do
Aiqfome, em paralelo — nenhum bloqueia o outro.

## Integração Aiqfome

As decisões de 2026-08-28 abaixo substituem o recorte de piloto definido no
dia anterior:

- o gatilho de importação é o evento `new-order`;
- todo pedido importado nasce como `SCHEDULED` e só entra no despacho depois do
  tempo de preparo configurado. A empresa pode definir seu próprio tempo; sem
  valor próprio, vale o padrão configurado pelo ADM;
- `payment_method.pre_paid = true` representa pagamento online: o pedido é
  gravado como `PREPAID` e não exige retorno;
- `payment_method.pre_paid = false` representa pagamento na entrega: o meio de
  pagamento conhecido é preservado, a observação informa pagamento/troco ao
  motoboy e o pedido exige retorno à empresa;
- cada empresa precisa selecionar uma modalidade ativa com tabela de preço
  válida antes de ativar a importação;
- pedidos de retirada, AiqEntrega ou agendados originalmente no provedor não
  são importados automaticamente; ficam para revisão operacional;
- cancelamento externo antes do aceite cancela o pedido local. Depois do
  aceite, ele não interrompe automaticamente a corrida e fica para revisão;
- aceite, coleta, entrega e cancelamento/falha locais são sincronizados com os
  marcos logísticos oficiais por uma caixa de saída transacional e idempotente;
- somente um membro ativo com papel `OWNER` pode conectar, configurar ou
  desconectar a loja;
- access token e refresh token são armazenados criptografados no servidor e
  nunca retornam para o navegador;
- reautorizar a mesma loja preserva o webhook ativo; para trocar de loja, a
  empresa deve desconectar a loja atual primeiro;
- a caixa de saída respeita a ordem dos marcos por pedido: um evento posterior
  não pode ultrapassar outro anterior ainda pendente ou falho;
- a inbox persiste apenas o envelope operacional normalizado. Nome, telefone e
  endereço do consumidor não são copiados para o log do webhook;
- pedidos manuais continuam funcionando em paralelo e nenhuma rota AiqEntrega
  deve ser usada.

## Liberar pedido agendado antes da hora

Decisão de 2026-09-23. Um pedido `SCHEDULED` — agendado pela loja ou importado
do aiqfome esperando o tempo de preparo — pode ser **liberado agora**: sai do
agendamento e começa a buscar motoboy imediatamente
(`PATCH /deliveries/:id/release-scheduled`).

- podem liberar: a **empresa dona** do pedido e a **administração**. O motoboy
  não;
- **o valor não muda**. Preço, destino e taxa já foram congelados na criação;
  liberar só antecipa a busca;
- a empresa respeita o **horário de funcionamento** — liberar agora equivale a
  lançar agora. A administração passa por cima, como nas demais intervenções
  dela;
- tocar duas vezes, ou a hora marcada chegando junto com o toque, não é erro: se
  o pedido já está buscando motoboy, a resposta é o próprio pedido. Qualquer
  outro estado (aceito, cancelado, concluído) é recusado;
- o histórico registra quem liberou e qual era a hora marcada. O job da hora
  marcada sai da fila e, se sobrar por falha de limpeza, vira no-op sozinho;
- não vale para lote: lote não pode ser agendado nesta versão.

## Proteção de páginas: desativar, trocar e esquecer a senha

Decisão de 2026-10-05, a pedido do cliente. A senha de página protege
Financeiro, Relatórios, Pedidos e Clientes de quem usa o painel aberto da loja.
Por isso nada que desfaça a proteção pode sair sem a senha:

- **desativar** ou **trocar a senha** de uma proteção ativa exige a **senha
  atual da página**. Proteção já desligada reativa ou troca de senha sem a
  antiga — a página já está aberta, não há o que proteger;
- "Proteger" não regrava uma página que já tem proteção ativa; para trocar, é
  "Alterar senha";
- **senha esquecida** se redefine por um de dois caminhos: a **senha de login
  do painel** ou a **resposta da pergunta secreta**. Os dois só para o
  **responsável principal** da empresa (`OWNER`) — um operador com login
  próprio não abre o que o dono fechou. A redefinição reativa a proteção e
  derruba toda autorização aberta com a senha antiga;
- a **pergunta secreta** é uma por empresa e vale para todas as páginas. Só o
  dono cadastra ou troca, **confirmando a senha de login** — senão quem tem o
  painel aberto trocaria a pergunta e, com a própria resposta, redefiniria
  qualquer senha. A resposta é guardada só em hash; na comparação, acento,
  maiúscula e espaço sobrando não contam;
- tentativas são limitadas: 5 por minuto para senha atual e cadastro da
  pergunta, 5 a cada 10 minutos para redefinir (a resposta costuma ser curta);
- quem esqueceu também a senha de login pede à administração, que já redefine
  a senha de acesso do responsável.

## Loja online: entregar pelo MOTOboyCity é opcional

Decisão de 2026-09-25, do usuário. Há empresas que vão usar a loja online com
motoboy próprio, sem as entregas do MOTOboyCity. Para elas, o pedido de entrega
da loja **não entra** na lista de pedidos do MOTOboyCity — nem como agendado,
nem buscando motoboy.

- a escolha é da empresa, na configuração da entrega da loja;
- com entregador próprio, o pedido fica só nas vendas da loja, e é a loja que
  marca "Saiu para entrega" e "Entregue";
- pelo MOTOboyCity, vale o fluxo do plano: a corrida nasce quando o pedido fica
  pronto (ou o preparo vence), e "Saiu" e "Entregue" vêm dela;
- a retirada não muda: nunca teve corrida;
- sem corrida, a loja cancela o pedido pronto até o entregador sair (pelo
  MOTOboyCity, depois de pronto, o cancelamento é com a central);
- quem tem entregador próprio pode chamar um motoboy do MOTOboyCity para **um**
  pedido, num dia de aperto (confirmado pelo usuário em 2026-09-25): vale
  depois do aceite e até o pedido sair, e o pedido passa a seguir o caminho da
  corrida, cobrada na fatura como as demais.

No backend desde 2026-09-26: cada pedido guarda quem entrega ao nascer, e a
loja passa um pedido ao MOTOboyCity em Vendas. Ver `docs/plano-loja-online.md`,
decisão 15.

## Loja online: a corrida que nasce do pedido

Decisões de 2026-09-26, do usuário:

- **A corrida nasce no aceite, agendada** para a hora em que o pedido fica
  pronto (aceite mais o preparo; agendado, a janela menos o caminho). Marcar
  "Pronto" antes libera a corrida na hora. Cancelar o pedido cancela a corrida
  enquanto nenhum motoboy aceitou; depois disso, é com a central, como na
  empresa que chama pelo painel;
- **o tipo de serviço é da loja**, em Tipos de pedido → Entrega. Sem escolha,
  vale o primeiro tipo ativo, o mesmo que o botão "Chamar" traz marcado. O
  escolhido precisa estar ativo e ter tabela de preço na região;
- **sem CEP digitado pelo cliente, vale o CEP da loja** (cidades de CEP único). O
  CEP digitado precisa estar completo (8 dígitos): em branco ou completo, nunca
  pela metade. Cidade e UF do checkout já vêm as da loja (decisão de 2026-09-29);
- **endereço que o Google não acha vira entrega avulsa** (decisão de 2026-09-29). O
  cliente digita o endereço à mão, e o valor da corrida sai da distância até ele. Se o
  Google não acha o endereço, só acha a região dele (`APPROXIMATE`), ou não acha caminho
  até ele, a corrida **nasce** — avulsa, sem distância nem preço na criação, com o
  endereço digitado guardado como referência (o motoboy o lê e navega por ele) e o valor
  definido pelo GPS do motoboy na entrega. O motoboy lê na observação "ENDEREÇO NÃO
  LOCALIZADO NO MAPA: confirme com o cliente". Rua achada sem o número serve para cobrar.
  Falha do Google (rede, tempo, chave) não muda o modo: segue o aviso de sempre em Vendas;
- **Pix direto, sem gateway** (decisão de 2026-09-29, do usuário). A loja recebe na
  chave Pix dela: cadastra o tipo e a chave, o nome e a cidade que o banco mostra, e o
  WhatsApp, em Configurações → Formas de pagamento. **É um Pix ou o outro**: o Pix pelo
  Asaas e o Pix direto não ficam ligados juntos. O pedido **aparece na hora** na fila de
  Vendas, marcado "Pix a conferir", e segue o aceite da loja (automático ou manual). O
  cliente vê o QR e o copia e cola, com o valor e o número do pedido, e um aviso para
  **enviar o comprovante pelo WhatsApp da loja** (botão que já leva o pedido e o valor na
  mensagem). **Nada confirma o pagamento sozinho**: quem confere o extrato e toca em
  "Confirmar Pix recebido" é a loja. O motoboy do MOTOboyCity **não cobra nada** na porta
  nem volta à loja com dinheiro. Cancelado depois de confirmado, **não há estorno
  automático**: Vendas lembra a loja de devolver o valor. Riscos assumidos: o mesmo QR
  pode ser pago duas vezes, e com aceite automático a corrida nasce antes de a loja
  conferir o comprovante;
- **o cliente guarda até 5 endereços** (Casa, Trabalho, Casa da mãe...) e escolhe no
  checkout para onde vai cada pedido (decisão de 2026-09-29). Guardados no aparelho, por
  conta e por loja, como o endereço único já era: **não acompanham o cliente para outro
  celular**. Levá-los ao banco, por conta, é o passo seguinte;
- **pago na entrega, o motoboy volta à loja**, com o dinheiro ou a maquininha,
  e a loja paga a taxa de retorno — igual ao aiqfome. Pago online, sem retorno;
- **fora do horário da central, o pedido entra e a loja é avisada**: a corrida
  não nasce, e Vendas oferece chamar de novo ou entregar com o entregador da
  loja. O mesmo vale para qualquer outro motivo de a corrida não nascer, e
  para a corrida cancelada pela central;
- "Saiu para entrega" e "Entregue" vêm da corrida; a loja não as marca à mão.

## Loja online: taxa, estorno e cadastro do cliente

Decisões de 2026-09-25, do usuário:

- **Taxa de entrega por bairro.** A loja lista os bairros que atende, cada um
  com a sua taxa, e o cliente escolhe o bairro no checkout. Bairro fora da
  lista não pede entrega: é assim que a loja limita a área. A taxa cobrada do
  cliente é da loja e não muda o que a central cobra dela na fatura — são dois
  valores independentes.
- **Estorno automático e total.** Pedido pago online e depois recusado,
  cancelado ou vencido sem aceite é estornado inteiro, pelo sistema, na conta
  Asaas da loja (onde o dinheiro caiu), sem depender de alguém lembrar.
- **O cliente da página só vira cadastro se a loja salvar.** Na venda, a loja
  tem "Salvar cliente" (ou "salvar este endereço", se o telefone já existe). O
  checkout avisa que os dados do pedido vão para a loja. Ninguém é cadastrado
  automaticamente.

## Loja online: pedidos avulsos pelo painel

- Empresas ativas lançam pedidos imediatos de retirada ou entrega em Vendas, mesmo com os pedidos
  da página desligados. A venda segue o aceite da loja, as regras do cardápio, o estoque, o preço
  e a configuração de entrega usados nos demais pedidos.
- O lançamento aceita as formas de pagamento presenciais e o Pix direto configurados pela loja.
  O cadastro do cliente é opcional. A loja pode procurar um cliente salvo e reaproveitar o contato
  e o endereço, ou salvar os dados depois de lançar o pedido. Para cadastrar um cliente de
  retirada, a loja informa um endereço no cadastro.

## Loja online: o login do cliente

Decisão de 2026-09-26, do usuário: o cliente entra **só com Google**, pelo
Firebase Authentication do mesmo projeto do push. Navegar e montar a sacola não
pedem conta; fechar o pedido pede. O cliente da loja não é usuário do sistema:
não tem senha nem sessão no MOTOboyCity, e o painel não enxerga a conta dele.
O Clerk, escolhido antes, foi trocado porque exige domínio próprio em produção,
e a loja roda no endereço do Vercel.

A loja só recebe pedido pela página quando liga **Pedidos pela página** (em
Vendas; vem desligado). Desligada — ou sem o login configurado —, a página
mostra o cardápio como vitrine.

## Loja online: pagamento pelo Pix

Decisões de 2026-09-26, do usuário:

- a loja liga a **conta Asaas dela**, colando a chave da API em Configurações;
  o dinheiro da venda cai direto nessa conta, e a central continua cobrando as
  entregas na fatura (decisão 3 do plano);
- **só Pix** por enquanto; cartão online depois;
- o cliente informa o **CPF** para pagar pelo Pix (o Asaas exige); ele vai para
  a conta da loja no Asaas e não fica no pedido;
- **a loja só vê o pedido depois de pago**. O Pix vale 15 minutos; vencido, o
  pedido cai e a cobrança é apagada no Asaas. Pago depois disso, volta inteiro;
- pedido pago e cancelado volta **inteiro, sozinho** (decisão 18), pela conta
  da loja; as tarifas do Asaas não voltam. Sem saldo, o estorno é tentado de
  novo a cada 15 minutos, e a loja vê o aviso em Vendas.

## Loja online: promoções

Decisões de 2026-09-29, do usuário. Marketing entrega em quatro partes, nesta ordem:
**Promoções**, cupons, combos e destaques; só a primeira existe.

- quatro tipos: **desconto em %** (1% a 90%), **preço promocional** (só produto de preço
  único, e menor que o de hoje), **leve X, pague Y** (leve de 2 a 10) e **segundo item com
  desconto** (1% a 100%). Vale num produto ou numa seção inteira;
- **o desconto é do produto, e não dos adicionais**: "20% OFF no açaí" não muda o preço da
  granola. A promoção age sobre o preço do produto (ou do tamanho escolhido);
- **promoções não se acumulam**: cada produto (no mesmo tamanho) recebe UMA promoção, a
  que dá mais desconto naquela compra; no empate, a mais antiga. Uma promoção nunca sobe
  o preço. No "leve 3", contam as unidades do mesmo produto e tamanho ainda que venham em
  linhas separadas, com adicionais diferentes;
- quando vale: datas, horário e dias da semana, no relógio de Brasília. O horário que passa
  da meia-noite (22:00 às 02:00) conta no dia em que começou. Sem nada marcado, vale o tempo
  todo enquanto estiver ligada;
- **limite de usos**: conta um uso **por pedido** (e não por unidade). O pedido cancelado
  devolve o uso, uma vez. Esgotada, a promoção some da página. O uso é contado por um
  `UPDATE` condicional dentro da transação que grava o pedido: com um uso sobrando e dois
  pedidos ao mesmo tempo, um leva a promoção e o outro é recusado
  (`STORE_PROMOTION_EXHAUSTED`);
- o **pedido mínimo** conta os itens já com o desconto; a **taxa de entrega** não tem
  desconto;
- o pedido guarda a conta: cada item traz o preço sem promoção (`unitario`), o que custou
  (`total`), o que custaria (`totalOriginal`) e a promoção como estava na compra. Editar,
  desligar ou apagar a promoção depois não muda o pedido feito;
- o preço é sempre o do servidor: a página mostra o "De / Por" e o total pela mesma regra
  (`packages/validation`), e o pedido é recusado com 409 `STORE_ORDER_TOTAL_CHANGED`, dizendo
  o total novo, se o que o cliente viu não bater;
- quando os **cupons** existirem, valem só nos itens sem promoção automática, salvo um
  "vale também em itens em promoção" que cada cupom liga (desligado de saída).

## Loja online: cupons

Decisões de 2026-09-29, do usuário. É a segunda parte do Marketing (depois das
promoções; combos e destaques vêm em seguida).

- o cliente usa o cupom no checkout de dois jeitos: **escolhendo na lista "Cupons"** ou
  **digitando o código** ("Tem um código de cupom?"). O código é da loja: em maiúsculas, de 3
  a 20 letras, números, hífen ou sublinhado, **único dentro da loja** — duas lojas podem ter
  o mesmo, e o cupom de uma nunca vale na outra;
- **a lista "Cupons" do checkout só mostra o que a loja quis mostrar.** Cada cupom tem a
  escolha "Mostrar este cupom no checkout": marcada, ele aparece na lista para todo cliente
  que entra; desmarcada, o cupom é **secreto** e só usa quem tem o código (o convite, o cupom
  de um cliente só). O cupom novo nasce marcado, e é fácil de desmarcar. Os cupons que já
  existiam antes da lista continuaram secretos, até a loja marcar;
- a lista traz, para cada cliente, **só o cupom que ainda vale para ele agora**: ligado, dentro
  das datas, com uso e dentro do limite por cliente (quem já usou o cupom de 1 uso por cliente
  não o vê; se o pedido é cancelado, o cupom volta). Sem cupom disponível, a página diz
  "Nenhum cupom disponível no momento". No máximo 12, o mais novo primeiro;
- cada cartão da lista mostra o que o cupom faz, as condições (mínimo, se vale em item em
  promoção, até quando) e, **para a sacola de agora**, quanto desconta — ou por que não serve
  (faltam R$ X para o mínimo; os itens já estão em promoção). Os que servem vêm primeiro, do
  maior desconto ao menor, e o de maior desconto leva o selo "Melhor desconto" (só quando há
  mais de um que serve). Muda a sacola, muda o cartão: é a mesma regra do servidor, calculada
  na página;
- a lista é conveniência, e não decide nada: ao aplicar e ao fazer o pedido, o servidor
  confere o cupom de novo, como se o cliente o tivesse digitado;
- **dois tipos**: percentual (1% a 100%, com teto opcional em reais) e valor fixo. O
  desconto é sobre o que o cliente paga pelos itens que o cupom alcança (com os adicionais),
  nunca passa disso, e a **taxa de entrega não tem cupom**;
- **não se soma à promoção**: o cupom só age em item SEM promoção automática. O cupom que a
  loja marca como "vale também em itens em promoção" (desligado de saída, cupom a cupom)
  desconta sobre o que o cliente já paga, o preço com a promoção. Se todos os itens da sacola
  têm promoção, o cupom é recusado dizendo isso;
- onde vale: em todos os itens, ou só nos produtos e seções escolhidos (produto OU seção);
- o **pedido mínimo do cupom** conta os itens da sacola inteira, já com as promoções, antes
  do cupom e sem a entrega. O pedido mínimo da **loja** também conta antes do cupom: o cupom
  não tira o pedido do mínimo que a loja pôs;
- quando vale: datas (calendário de Brasília, as duas pontas incluídas), limite total de
  pedidos e **limite por cliente** (o cliente é a conta Google dele). O uso conta por pedido,
  e o pedido cancelado devolve o uso, uma vez, ao total e ao cliente;
- o uso é contado por um `UPDATE` condicional dentro da transação do pedido, que trava a
  linha do cupom: com um uso sobrando e dois pedidos juntos um passa e o outro é recusado, e
  dois pedidos do mesmo cliente ao mesmo tempo não furam o limite dele;
- cada recusa diz o motivo em português: não encontrado, desligado, ainda não começou, venceu
  em tal data, esgotado, "você já usou", faltam R$ X para o mínimo, não vale para os itens
  (ou os itens já estão em promoção);
- o pedido guarda o cupom como estava na compra: `subtotal` são os itens já com as promoções
  e antes do cupom, e `total` é `subtotal` menos o cupom, mais a taxa. Editar, desligar ou
  apagar o cupom depois não muda o pedido feito. A cobrança do Pix (Asaas) e o código do Pix
  direto saem com o total já com o cupom;
- adivinhar códigos esbarra no login Google, que a conferência exige, e em 10 conferências
  por minuto por IP.

## Loja online: destaques

Decisão de 2026-09-29, do usuário: os **destaques** vêm antes dos combos (o restante da
ordem que ele escolheu era promoções, cupons, combos, destaques).

- um destaque é um **bloco com título no alto do cardápio** ("Mais pedidos", "Novidades"), com
  os produtos que a loja escolheu, **na ordem em que escolheu**. Não muda preço nem cria regra
  nova: o cartão abre a mesma folha do produto da lista, e mostra a promoção que o produto já
  tem ("De / Por" e selo), pela mesma regra;
- a loja tem **até 10 destaques**, cada um com **de 1 a 12 produtos** (mais que isso empurra o
  cardápio de verdade para baixo, ou vira uma fileira que ninguém percorre até o fim);
- a **ordem entre os destaques** é a da lista do painel, e se muda pelos botões subir e descer
  (o mesmo gesto da tela Organizar, que funciona no celular sem arrastar). A ordem gravada é
  sempre a lista INTEIRA: uma lista velha, de quando outra aba criou ou apagou um destaque, é
  recusada em vez de desfazer o que a outra aba fez;
- **período opcional**: datas de início e fim (calendário de Brasília, as duas pontas
  incluídas); sem datas, aparece sempre, enquanto estiver ligado. O destaque que já acabou nem
  vai para a página; o que ainda não começou vai, e a página o esconde até a data, com a hora
  dela. Antes de a página saber a hora, aparecem só os destaques sem datas;
- **só aparece o produto à venda**: o pausado, o rascunho, o que tem pendência que trava a venda
  e o que foi apagado ficam de fora, e o destaque que ficou sem nenhum produto à venda **some**
  (um bloco vazio no alto é pior do que nenhum). O painel avisa, no formulário, o produto que
  não está à venda;
- apagar um produto **não apaga** o destaque dele: o id que sumiu simplesmente não conta, e o
  formulário o tira sozinho na próxima vez que se salva;
- quando há destaque na página, a barra de categorias ganha um primeiro chip, "Destaques", que leva ao alto.

## Loja online: pausa do cardápio

- Pausar uma categoria oculta seus produtos na vitrine e impede pedidos novos
  que contenham esses itens. Combos ficam indisponíveis se dependerem de um
  item da categoria pausada, mesmo quando o combo pertence a outra categoria.
- Retomar uma categoria reexibe os produtos publicados aptos à venda. Rascunhos
  e produtos pausados individualmente permanecem fora do cardápio. Pedidos
  já feitos, estoque e dados do produto ficam preservados.

## Loja online: estoque

Pedido do usuário em 2026-09-30: "um campo opcional para informar estoque".

- o estoque é **opcional, por produto**. O campo "Unidades em estoque" nasce vazio, e **vazio
  quer dizer sem controle**: o produto vende sem limite, como sempre. Nenhum produto que já
  existia passa a ter controle por causa desta mudança;
- com um número, o controle **vale de verdade** (não é só um aviso): cada pedido baixa as
  unidades, e o que pede mais do que resta é recusado com uma frase que diz o que fazer
  ("X esgotou. Tire da sacola e peça de novo." / "Só restam N unidades de X. Diminua a
  quantidade na sacola."). O último item não é vendido duas vezes: a baixa é atômica, dentro
  da transação que grava o pedido;
- **zero é um estoque** e quer dizer esgotado: o produto continua no ar (o status não muda),
  aparece como "Esgotado" na página e não se pede. Apagar o campo tira o controle;
- **o estoque é do produto**, não do tamanho: os tamanhos dividem o mesmo número. Um pedido com
  2 "Pequeno" e 1 "Grande" baixa 3;
- **cancelar devolve** as unidades, uma vez, só das linhas que de fato baixaram (o pedido feito
  antes de o produto ter controle não devolve nada, para o cancelamento não fabricar estoque) e
  só se o produto ainda tem controle. Vale para todo cancelamento, de quem for, porque todos
  passam pelo mesmo ponto;
- o número que se digita é **a reposição**: para repor, troca-se o número. Salvar o produto sem
  mexer no campo não manda o estoque, então quem só mudou o preço não desfaz as vendas que
  aconteceram com a tela aberta;
- **o cliente não vê o número exato**: a página só sabe "esgotado" e, com **5 unidades ou
  menos**, "Restam N". Com mais que isso, não sabe nada, e a loja não expõe o quanto tem;
- na página, o cliente não passa do que resta (o "+" trava, na folha do produto e na sacola), e
  o servidor confere de novo ao fazer o pedido. Com mais de 5 unidades a página não sabe o
  número, então a sacola pode ser maior que o estoque e o cliente só ouve isso ao pedir (a
  frase diz quantas restam). O produto esgotado não entra nos destaques;
- no painel: inteiro de 0 a 999.999. A lista de produtos mostra "Estoque: N" (ou "Estoque
  zerado") e os selos "Estoque baixo" (de 1 a 5) e "Esgotado".
- **fora de propósito:** estoque por tamanho ou por opção; reservar unidades enquanto o
  pagamento está pendente (a baixa acontece quando o pedido é gravado, e o cancelamento a
  devolve); histórico de movimentação; pausar o produto sozinho quando zera.

## Loja online: combos

Pedido do usuário em 2026-09-30 ("faz o combo"), o último item da ordem que ele escolheu
(promoções, cupons, destaques, combos).

- um combo é um **produto que junta outros produtos da loja por um preço só** ("X-Burger +
  batata + refri por R$ 38"). Cadastra-se em Produtos → "Cadastrar combo", aparece no cardápio
  como um item comum, na seção que a loja escolher, e o cliente o pede pelo preço do combo;
- o combo **leva produtos que já existem** no cardápio, de 1 a 12, cada um com uma quantidade
  (de 1 a 20). O produto que tem tamanhos entra num **tamanho fixo**, escolhido no combo
  ("Batata Grande"). **Não entram**: outro combo, e o produto que exige escolhas do cliente (o
  ponto da carne, a fruta do açaí) — o cliente escolheria por cima, e o preço do combo não sabe
  disso. O mesmo produto no mesmo tamanho não se repete: aumenta-se a quantidade;
- o **preço é o do combo**, e a loja o define. O painel mostra quanto os itens custariam
  separados e quanto o cliente economiza; a página mostra "Inclui: …", "Economize R$ X" (só se
  o combo é mais barato que os itens separados) e a lista completa na folha do combo. O combo
  não tem tamanhos;
- o combo pode ter **grupos de escolhas próprios** ("o sabor do refrigerante"), como qualquer
  produto: as escolhas somam ao preço do combo e **não mexem no estoque**;
- **o estoque é o dos produtos que ele leva.** O combo não tem estoque próprio: cada combo
  pedido baixa, de cada produto, a quantidade dele vezes os combos pedidos, e o cancelamento
  devolve, uma vez (a mesma regra do estoque). Na página o combo fica **"Esgotado"** quando
  falta algum item para montar um combo inteiro, e diz "Restam N" quando dá para montar poucos
  (5 ou menos): o item que mais limita manda. O combo e o produto avulso do mesmo pedido
  dividem o estoque do mesmo produto;
- **sai do ar sozinho**: se um produto do combo for pausado, voltar a rascunho ou for
  excluído, ou se o tamanho fixo acabar ou for removido, o combo **some da página** (o cliente
  pediria um combo que a loja não consegue montar) e o painel diz qual item falta, na lista e no
  formulário. Quando o produto volta, o combo volta sozinho. Excluir um produto que está em
  combos avisa quais saem do ar. Publicar um combo (ou voltar a vendê-lo) com item fora do ar
  é recusado;
- **preço fechado: sem promoção, e o cupom não se soma.** Nenhuma promoção age no combo (nem a
  da seção dele), e criar uma promoção sobre um combo é recusado. O cupom trata o combo como
  item já em promoção: só desconta nele se a loja marcou o cupom para valer em promoção;
- o **pedido guarda o que o combo levava** na hora da compra: mudar o combo depois não muda o
  pedido. A comanda e Vendas listam o que cada combo leva ("Cada combo leva: …") e Meus
  pedidos e a sacola mostram "Inclui: …";
- o tipo **não muda depois de criado**: combo não vira produto, nem produto vira combo — cria-se
  outro;
- **fora de propósito:** o cliente montar o combo escolhendo entre produtos ("escolha 1 entre
  3 lanches"); combo com tamanhos; desconto do combo em % (o preço é fixo); combo dentro de
  combo; combo com horário ou validade próprios (ele vale enquanto está no ar: pausa-se quando
  não valer).

## Loja online: avisos com a página fechada

Desde 2026-09-26, pelo Web Push, em cada aparelho que ligar os avisos (o painel
em Notificações; o cliente em Meus pedidos, depois de pedir):

- a loja recebe pedido novo, pedido agendado e pedido cancelado pelo cliente
  ou pelo sistema, conforme a coluna "Notificação" de Notificações; o que ela
  mesma cancela não avisa;
- o cliente recebe as etapas que a loja deixou ligadas em "Para o cliente", e
  sempre o cancelamento;
- o pedido que ninguém aceitou no prazo cai sozinho em até um minuto, e os
  dois lados são avisados;
- com a página aberta e visível, o aviso não aparece por cima: a página já
  mostra a mudança.

## Arquitetura de sessão/token

Revisitada em 2026-08-09 e mantida como está, deliberadamente: JWT em
`localStorage`, sem cookie `httpOnly`, sem refresh token. Migrar pra
cookie+refresh é um item de trabalho futuro separado, não empacotado em
nenhuma fase existente. Não repropor essa migração sem ser pedido.

## Despacho em lote

Um lote é 2–50 entregas **imediatas** criadas numa chamada só; lote
agendado não é suportado. Sem tabela `DeliveryBatch` própria — um UUID
gerado pela aplicação vai em `Delivery.batchId` (`null` preserva pedido
avulso). O lote é uma unidade de despacho: uma oferta agregada pra um
motoboy só; aceite/recusa/expiração/cancelamento se aplicam a todos os
itens juntos (uma `DeliveryOffer` + uma entrada de histórico por entrega
por baixo, pra granularidade de auditoria).

## Destino conhecido na criação vs. capturado por GPS na entrega

A empresa escolhe, **por pedido/lote inteiro** (mesmo valor obrigatório em
todos os itens de um lote — não dá pra misturar dentro do mesmo lote),
entre dois modos:

- **Destino conhecido** (padrão, como sempre foi): endereço de entrega
  informado na criação, preço calculado e congelado ali mesmo.
- **Destino desconhecido**: sem endereço nenhum na criação. O motoboy não
  vê valor nenhum ao aceitar a oferta. A localização GPS dele no momento de
  marcar "entregue" vira o destino daquele item especificamente, com preço
  calculado retroativamente a partir daí.

Se uma entrega com destino desconhecido termina em problema depois da coleta,
a localização da tentativa de entrega — não a localização posterior da
devolução — vira o destino e congela distância, cobrança e repasse antes de o
pedido entrar em `FAILED`, já incluindo a taxa de retorno. Sem essa coordenada
o insucesso não é registrado, evitando uma devolução sem valor. A confirmação
posterior na loja não recalcula o preço; se o raio de retorno estiver
configurado, ela exige proximidade da empresa.

**O motoboy vê o valor antes de confirmar** (decisão de 2026-09-23). Antes, ele
confirmava a entrega e só descobria quanto ia receber na carteira, com o pedido
já fechado. Agora o modal de confirmação mostra o valor calculado com o ponto em
que ele está — o mesmo ponto que o aplicativo congela e manda na confirmação.

O valor mostrado é **reservado** no servidor por 20 minutos, amarrado a esse
ponto exato. A confirmação com o mesmo ponto cobra **exatamente** esse valor,
mesmo que uma taxa adicional (faixa de horário, chuva) tenha ligado ou desligado
entre ele ler e tocar. Sem reserva — expirou, ponto diferente, aplicativo antigo
— a confirmação calcula como sempre calculou. A reserva nunca é condição para
fechar a entrega.

Se o GPS estiver impreciso demais para virar destino, o modal não mostra valor e
bloqueia a confirmação, pedindo para tentar de novo: a confirmação com aquele
ponto seria recusada de qualquer forma.

Fechamento: item sem `requiresReturn` fecha sozinho (`COMPLETED`) assim que
marcado entregue. Item com `requiresReturn=true` fica em `DELIVERED` até o
motoboy confirmar o retorno via `complete-return`. A confirmação permanece
auditada e respeita o raio de retorno configurado pelo ADM.

**Contexto histórico, pra não reabrir a discussão sem necessidade**: uma
versão anterior deste mesmo conceito (2026-08-10) tinha sido explicitamente
descartada durante a implementação em 2026-08-13, por não existir ainda
máquina de estados nem cálculo de preço que sustentasse isso com segurança.
A versão atual (2026-08-16) resolve exatamente essas duas lacunas com o
ciclo `ACCEPTED → COLLECTED → DELIVERED → COMPLETED`
(`collect`/`deliver`/`complete-return`).

**Deliberadamente sem prova de entrega adicional** (foto, assinatura,
confirmação do cliente) nesta fase — o responsável aceitou explicitamente o
risco de fraude/erro por ora ("Só o GPS mesmo, sem prova adicional"). Não é
um descuido nem uma lacuna esquecida — se isso for revisitado, é uma
decisão de produto nova, não uma correção de bug.

## Secretária Virtual administrativa

A primeira versão da Secretária Virtual no admin é **somente leitura**. Ela
pode consultar operação, relatórios, pedidos, empresas e motoboys por
ferramentas controladas, mas não pode criar, cancelar, aprovar, bloquear,
alterar preços ou executar qualquer outra escrita. Ações só podem entrar em uma
fase posterior, depois de permissões granulares, confirmação explícita,
idempotência e auditoria de antes/depois.

O texto das conversas não é persistido. A auditoria guarda somente metadados da
requisição e parâmetros/resultados reduzidos das ferramentas, sem CPF,
telefone, e-mail, endereço, coordenadas, destinatário ou credenciais.

## Pedido criado pelo administrador para uma empresa

O administrador pode criar um pedido avulso em nome de uma empresa ativa,
escolhida explicitamente no painel. A criacao nao simula uma sessao da loja:
o pedido pertence a empresa selecionada, usa seu endereco principal de coleta,
sua regiao e sua tabela de precos personalizada, enquanto o administrador fica
registrado como autor no historico do pedido.

Empresas pendentes, suspensas, inexistentes ou sem endereco principal nao podem
receber pedidos por esse fluxo. Depois da criacao, agendamento, congelamento de
preco, despacho, realtime e idempotencia seguem exatamente as mesmas regras da
criacao manual feita pela propria empresa.

## Cadastro de clientes da empresa

Cada empresa possui uma agenda privada de clientes. Nome, telefone e pelo menos
um endereco sao obrigatorios; CPF e opcional. Telefone e CPF informado sao
normalizados sem mascara e nao podem se repetir dentro da mesma empresa; os
mesmos identificadores podem existir na agenda de outra empresa. Busca por nome
usa uma versao sem acentos e busca por telefone usa somente digitos. O backend
sempre resolve a empresa pelo membro ativo da sessao e nunca aceita `companyId`
enviado pelo navegador.

Cada cliente pode ter varios enderecos nomeados livremente, como `Casa`,
`Trabalho`, `Loja` ou `Outro`. O nome normalizado do endereco e unico dentro do
cliente. O endereco criado junto com o cliente e o principal: pode ser editado,
mas nao excluido. Enderecos adicionais podem ser criados, editados e excluidos.

Selecionar um cliente na criacao de pedido exige escolher um de seus enderecos
quando houver mais de um e apenas preenche destinatario, telefone e endereco
estruturado. A entrega continua armazenando seu proprio snapshot imutavel:
editar um endereco ou excluir o cliente nao reescreve pedidos anteriores. Existe
uma referencia analitica opcional da entrega para o cliente, com `SET NULL` na
exclusao, usada somente para historico e estatisticas.

O detalhe do cliente mostra total, ultima entrega, entregas em andamento,
concluidas e canceladas, alem dos cinco enderecos de destino mais utilizados.
`COMPLETED` conta como concluida, `CANCELLED` como cancelada e qualquer outro
status como em andamento. Entregas anteriores sao vinculadas pelo telefone
normalizado dentro da mesma empresa, sem alterar destinatario ou endereco do
pedido.

A pagina da agenda mostra um ranking de ate dez clientes que ja possuem ao
menos uma entrega. "Melhor cliente" significa maior quantidade de entregas em
`COMPLETED`; em empate, vence quem teve a entrega mais recente, depois quem tem
mais entregas no total, nome e ID. O podio destaca os tres primeiros e nao usa
valor monetario do frete como gasto do destinatario. A consulta inclui entregas
historicas ainda sem vinculo pelo mesmo telefone normalizado e permanece sempre
isolada pela empresa da sessao.

O cadastro previo permanece opcional. Depois que uma entrega manual e criada
com nome, telefone e destino completo, o Company Web procura correspondencia
exata pelo telefone normalizado e oferece salvar o cliente. O convite acontece
somente depois do sucesso do pedido e pode ser ignorado sem qualquer nova chamada
de criacao. Como a entrega nao coleta CPF, o formulario abre com esse campo vazio;
a empresa pode salvar assim ou informar um CPF valido.

## Rastreamento publico da entrega

A empresa pode gerar, no detalhe de um pedido ativo, um link publico e envia-lo
manualmente pelo WhatsApp. O mesmo link e reutilizado enquanto a entrega estiver
ativa; ele nao substitui o JWT dos paineis e concede acesso somente ao estado
publico daquela entrega.

O link pode mostrar que a entrega aguarda motoboy, que um entregador foi
encontrado ou que esta em transito. A posicao em tempo real so e exposta em
`ACCEPTED` e `COLLECTED`, reutilizando os pontos de GPS que o aplicativo ja envia.
Nome, telefone, CPF, endereco, valores, dados do motoboy, identificadores internos
e historico da rota nao fazem parte do contrato publico.

Assim que a entrega entra em `DELIVERED`, `FAILED`, `COMPLETED` ou `CANCELLED`, o
link expira e nenhuma nova localizacao e disponibilizada. Uma pagina que ja
estiver aberta pode receber somente o estado final sanitizado antes de encerrar a
conexao. A empresa tambem pode revogar o link antes disso; gerar novamente depois
da revogacao cria outro token.

## Prazo para coleta depois do aceite

O administrador pode configurar globalmente quantos minutos o motoboy tem para
coletar um pedido depois de aceita-lo. O prazo vigente e congelado no pedido no
instante do aceite: mudar a configuracao nao encurta nem amplia atribuicoes que
ja estao em andamento. Sem configuracao, pedidos antigos e novos continuam sem
expiracao automatica.

Se o prazo chegar ao fim enquanto o pedido ainda estiver em `ACCEPTED`, a
atribuicao inteira volta para `AWAITING_DRIVER` e o despacho procura outro
motoboy, excluindo o anterior da tentativa imediata. Um lote expira por inteiro.
Se a coleta vencer a corrida concorrente com o job, a transicao condicional
preserva o pedido com o motorista e a expiracao nao produz efeito.

O Driver App mostra a contagem regressiva vermelha somente em `ACCEPTED`. Ao
coletar, o contador desaparece; ao expirar, o pedido sai da lista ativa e o
motoboy recebe o aviso de que ele voltou para a fila.

---

## Aviso de proximidade da coleta (2026-09-11)

Limites aprovados pelo responsavel: somente `ACCEPTED`, motoboy atribuido a ate
50 m do snapshot da coleta, erro GPS ate 20 m e velocidade ate 5 km/h por pelo
menos 20 segundos. Backend valida todas as condicoes. No maximo um aviso por
pedido, inclusive se houver reatribuicao. A empresa recebe aviso visual e som
quando habilitado no navegador; nao ha alteracao automatica do status, preco
ou repasse. GPS indica proximidade, nao e prova de presenca na porta.
Na primeira entrada, a empresa escolhe ativar/testar o som ou continuar sem som.
Fechar o modal equivale a desativar. A escolha persiste por usuario neste
navegador e pode ser alterada pelo icone de volume; o navegador ainda pode
exigir um gesto para permitir audio depois de reabrir a pagina.
Detalhes e limites de entrega do aviso em `pickup-arrival-alert.md`.

---

## Escala do motoboy (2026-10-14)

Decisões confirmadas pelo responsável:

- **Quem monta é a central**, no ADM (cartão "Escala" na ficha do
  entregador). O motoboy só vê, na aba "Escala" do menu do aplicativo.
- **Semana fixa**: cada dia da semana, de segunda a domingo, tem zero ou mais
  turnos (até 4 por dia). Dia sem turno é folga. Não há datas especiais.
- **Turno que termina antes de começar passa da meia-noite** e pertence ao dia
  em que começa (sexta 18:00 às 02:00 vai até sábado 02:00). Turnos não podem
  se sobrepor; encostados (15:00 e 15:00) podem. Horário de Brasília.
- **Sem escala, ele trabalha livre** — é o padrão de todo motoboy. Remover a
  escala devolve esse estado. Uma escala salva precisa ter pelo menos um turno.
- **Fora da escala ele não consegue ficar Ativo** e não recebe pedido novo:
  fica fora da oferta automática e a vitrine fica vazia para ele (assumir pela
  vitrine também é recusado).
- **Sem tolerância**: vale o horário exato do turno.
- **Turno acaba com ele Ativo**: ele continua Ativo, mas para de receber
  pedido novo; o que já aceitou ele termina normalmente. O aplicativo avisa
  "Fora da escala".
- **Oferta manual da central continua permitida** fora da escala; o ADM mostra
  o aviso de que ele está fora da escala antes de enviar.

A mudança de escala fica na auditoria administrativa
(`DRIVER_SCHEDULE_CHANGED`). Ao salvar uma escala que coloca o motoboy no
turno, o despacho roda de novo para pedidos que esperam motoboy.

---

## Controle manual de abertura e encerramento dos atendimentos (2026-10-31)

Decisões confirmadas pelo responsável:

- **Botão na Home do ADM**: o cabeçalho da Home administrativa exibe **"Finalizar
  atendimentos"** quando a operação está aberta e **"Abrir atendimentos"** (mais
  aviso em destaque no topo da Home) quando encerrada, sempre com modal de
  confirmação e registro na auditoria de `PlatformSettings`.
- **Chave geral persistente (`acceptingOrders`)**: ao finalizar manualmente os
  atendimentos, a operação permanece fechada — mesmo na virada do dia ou dentro
  de uma faixa semanal configurada — até um administrador clicar em **"Abrir
  atendimentos"**. Ao abrir, o horário semanal de funcionamento continua
  valendo normalmente caso `businessHoursEnabled` esteja ligado.
- **Bloqueio de qualquer novo lançamento**: enquanto os atendimentos estiverem
  encerrados (`acceptingOrders = false`), ninguém consegue lançar um novo pedido
  — nem pedidos imediatos nem agendados, seja pelo painel da loja (avulso ou em
  lote), pelo modal do ADM em nome da empresa, pela loja online ou pela
  integração aiqfome. A loja também não pode antecipar (`release-scheduled`) um
  pedido agendado para a fila imediata enquanto os atendimentos estiverem
  encerrados.
- **Pedidos já lançados seguem normalmente**: entregas criadas antes do
  encerramento continuam seu ciclo normal (aceite, coleta, entrega, retorno e
  gestão administrativa) até a conclusão.

Decisões confirmadas diretamente com o responsável do produto em sessões
anteriores. Se uma regra aqui parecer desatualizada em relação ao código,
trate o código (ou `docs/agent-handoff.md`) como mais atual e avise o
responsável — não assuma silenciosamente qual dos dois está certo.
