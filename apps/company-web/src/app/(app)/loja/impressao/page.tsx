'use client';

import { useState } from 'react';
import Link from 'next/link';
import type {
  ConfiguracaoImpressaoLoja,
  JobImpressaoLoja,
  NovaChaveAgenteImpressao,
  ResumoImpressaoLoja,
  StatusJobImpressao,
} from '@motoboycity/types';
import {
  AlertTriangle,
  Check,
  Copy,
  Download,
  KeyRound,
  Monitor,
  Printer,
  ReceiptText,
  RefreshCw,
  RotateCcw,
  Send,
  Trash2,
  Wifi,
  WifiOff,
} from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button, buttonVariants } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { mensagemDoErro } from '@/components/loja/catalogo';
import {
  rotuloModoImpressora,
  useEnviarPedidoImpressora,
  useEnviarTesteImpressora,
  useGerarChaveImpressao,
  useImpressaoDaLoja,
  useRevogarChaveImpressao,
  useSalvarConfigImpressao,
  versaoDesatualizada,
} from '@/components/loja/impressao';
import { mesmoConteudo } from '@/components/loja/operacao';

const STATUS_JOB_LABEL: Record<StatusJobImpressao, { texto: string; classe: string }> = {
  PENDING: { texto: 'Na fila', classe: 'bg-warning-soft text-warning' },
  CLAIMED: { texto: 'Imprimindo', classe: 'bg-secondary text-secondary-foreground' },
  PRINTED: { texto: 'Impressa', classe: 'bg-success-soft text-success' },
  FAILED: { texto: 'Falhou', classe: 'bg-destructive-soft text-destructive-text' },
  EXPIRED: { texto: 'Expirada', classe: 'bg-muted text-muted-foreground' },
};

const TRIGGER_JOB_LABEL: Record<JobImpressaoLoja['trigger'], string> = {
  AUTO_ON_ARRIVAL: 'Automática · chegada',
  AUTO_ON_ACCEPT: 'Automática · aceite',
  MANUAL: 'Manual / reimpressão',
};

function formatarDataHora(iso: string | null): string {
  if (!iso) return '—';
  const data = new Date(iso);
  if (Number.isNaN(data.getTime())) return '—';
  return new Intl.DateTimeFormat('pt-BR', {
    timeZone: 'America/Sao_Paulo',
    day: '2-digit',
    month: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  }).format(data);
}

export default function LojaImpressaoPage() {
  const consulta = useImpressaoDaLoja();
  const resumo = consulta.data;
  const [versao, setVersao] = useState(0);

  return (
    <div className="max-w-3xl space-y-5">
      <header>
        <h1>Impressão automática</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          Imprima cada pedido da loja online automaticamente na impressora térmica 80 mm da loja,
          mesmo com o navegador fechado.
        </p>
      </header>

      {consulta.isError && (
        <Card>
          <CardContent className="space-y-3 py-6">
            <p className="text-sm text-destructive">
              Não foi possível carregar as configurações de impressão.
            </p>
            <Button type="button" variant="outline" onClick={() => void consulta.refetch()}>
              Tentar novamente
            </Button>
          </CardContent>
        </Card>
      )}

      {!resumo && !consulta.isError && (
        <p className="text-sm text-muted-foreground">Carregando...</p>
      )}

      {resumo && (
        <>
          <CartaoStatusAgente
            resumo={resumo}
            atualizando={consulta.isFetching}
            onAtualizar={() => void consulta.refetch()}
          />

          <FormularioConfiguracao
            key={`${versao}-${JSON.stringify(resumo.config)}`}
            inicial={resumo.config}
            onDescartar={() => setVersao((atual) => atual + 1)}
          />

          <CartaoPareamento temAgenteAtivo={resumo.agent !== null} />

          <CartaoUltimasImpressoes jobs={resumo.recentJobs} />
        </>
      )}
    </div>
  );
}

function CartaoStatusAgente({
  resumo,
  atualizando,
  onAtualizar,
}: {
  resumo: ResumoImpressaoLoja;
  atualizando: boolean;
  onAtualizar: () => void;
}) {
  const { agent, latestAgentVersion, installerDownloadUrl } = resumo;
  const enviarTeste = useEnviarTesteImpressora();
  const [testeEnviado, setTesteEnviado] = useState(false);
  const precisaAtualizar = Boolean(
    agent && versaoDesatualizada(agent.appVersion, latestAgentVersion),
  );

  return (
    <Card>
      <CardHeader className="flex flex-row items-center justify-between gap-2 space-y-0">
        <CardTitle className="flex items-center gap-2 text-base">
          <Monitor className="size-5 text-muted-foreground" aria-hidden="true" />
          Programa no computador da loja
        </CardTitle>
        <Button type="button" variant="ghost" size="sm" onClick={onAtualizar} disabled={atualizando}>
          <RefreshCw className={`size-4 ${atualizando ? 'animate-spin' : ''}`} aria-hidden="true" />
          Atualizar
        </Button>
      </CardHeader>
      <CardContent className="space-y-4 text-sm">
        {!agent ? (
          <p className="text-muted-foreground">
            Nenhum programa pareado ainda. Baixe o instalador abaixo, gere uma chave e cole no
            aplicativo <strong>MOTOboyCity Impressão</strong> instalado no Windows da loja.
          </p>
        ) : (
          <div className="space-y-2">
            <div className="flex flex-wrap items-center gap-2">
              <Badge
                className={
                  agent.online
                    ? 'bg-success-soft text-success'
                    : 'bg-warning-soft text-warning'
                }
              >
                {agent.online ? (
                  <>
                    <Wifi className="mr-1 size-3.5" aria-hidden="true" /> Online
                  </>
                ) : (
                  <>
                    <WifiOff className="mr-1 size-3.5" aria-hidden="true" /> Offline
                  </>
                )}
              </Badge>
              <span className="font-medium">{agent.name}</span>
              <span className="text-xs text-muted-foreground">
                Chave prefixo <code>mbc_prt_{agent.keyPrefix}_…</code>
              </span>
            </div>
            <dl className="grid gap-1 text-xs text-muted-foreground sm:grid-cols-2">
              <div>
                <dt className="inline font-medium text-foreground">Impressora: </dt>
                <dd className="inline">{agent.printerName ?? 'Aguardando primeiro contato'}</dd>
              </div>
              <div>
                <dt className="inline font-medium text-foreground">Modo: </dt>
                <dd className="inline">{rotuloModoImpressora(agent.printerMode)}</dd>
              </div>
              <div>
                <dt className="inline font-medium text-foreground">Último sinal: </dt>
                <dd className="inline">{formatarDataHora(agent.lastSeenAt)}</dd>
              </div>
              <div>
                <dt className="inline font-medium text-foreground">Versão: </dt>
                <dd className="inline">
                  {agent.appVersion ? `v${agent.appVersion}` : '—'}
                </dd>
              </div>
            </dl>
          </div>
        )}

        {precisaAtualizar && (
          <div
            role="status"
            className="flex items-start gap-2.5 rounded-lg border border-warning/40 bg-warning-soft/50 p-3 text-xs"
          >
            <AlertTriangle className="mt-0.5 size-4 shrink-0 text-warning" aria-hidden="true" />
            <div className="space-y-1">
              <p className="font-semibold text-foreground">
                Nova versão v{latestAgentVersion} disponível (este computador usa v{agent?.appVersion})
              </p>
              <p className="text-muted-foreground">
                Atualize o programa para liberar a detecção aprimorada de impressoras Windows, teste
                remoto de impressão e fechamento de caixa na térmica 80 mm.
              </p>
            </div>
          </div>
        )}

        <div className="flex flex-wrap items-center gap-2 border-t pt-3">
          {installerDownloadUrl && (
            <a
              href={installerDownloadUrl}
              target="_blank"
              rel="noopener noreferrer"
              className={buttonVariants({ variant: !agent || precisaAtualizar ? 'default' : 'outline', size: 'sm' })}
            >
              <Download className="size-4" aria-hidden="true" />
              {precisaAtualizar
                ? `Baixar atualização v${latestAgentVersion} (Windows)`
                : `Baixar instalador Windows v${latestAgentVersion} (.exe)`}
            </a>
          )}

          {agent && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={enviarTeste.isPending}
              onClick={() => {
                setTesteEnviado(false);
                enviarTeste.mutate(undefined, {
                  onSuccess: () => setTesteEnviado(true),
                });
              }}
            >
              <Send className="size-4" aria-hidden="true" />
              {enviarTeste.isPending ? 'Enviando teste...' : 'Enviar teste de impressão'}
            </Button>
          )}
        </div>

        {testeEnviado && (
          <p role="status" className="text-xs font-medium text-success">
            Teste enviado para a fila da impressora! Confira a impressão na térmica da loja.
          </p>
        )}

        {enviarTeste.isError && (
          <p role="alert" className="text-xs text-destructive">
            {mensagemDoErro(enviarTeste.error, 'Não foi possível enviar o teste de impressão.')}
          </p>
        )}
      </CardContent>
    </Card>
  );
}

function FormularioConfiguracao({
  inicial,
  onDescartar,
}: {
  inicial: ConfiguracaoImpressaoLoja;
  onDescartar: () => void;
}) {
  const [rascunho, setRascunho] = useState<ConfiguracaoImpressaoLoja>(inicial);
  const salvar = useSalvarConfigImpressao();
  const mudou = !mesmoConteudo(rascunho, inicial);

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-base">
          <Printer className="size-5 text-muted-foreground" aria-hidden="true" />
          Regras de impressão automática
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-4">
        <label className="flex items-start gap-2.5 text-sm">
          <Checkbox
            className="mt-0.5"
            checked={rascunho.enabled}
            onCheckedChange={(valor) =>
              setRascunho((atual) => ({ ...atual, enabled: valor === true }))
            }
          />
          <span>
            <span className="font-medium">Ativar impressão automática dos pedidos da loja online</span>
            <span className="block text-xs text-muted-foreground">
              Pedidos pagos via Pix online só entram na fila de impressão depois que o pagamento for
              confirmado.
            </span>
          </span>
        </label>

        <fieldset className="space-y-2 border-t pt-3">
          <legend className="text-sm font-medium">Quando imprimir a comanda</legend>
          <div className="grid gap-2 sm:grid-cols-2">
            <label
              className={`flex cursor-pointer items-start gap-2.5 rounded-lg border p-3 text-sm transition-colors ${
                rascunho.trigger === 'AO_CHEGAR'
                  ? 'border-portal bg-accent/40'
                  : 'hover:bg-muted/50'
              }`}
            >
              <input
                type="radio"
                name="store-print-trigger"
                value="AO_CHEGAR"
                checked={rascunho.trigger === 'AO_CHEGAR'}
                onChange={() => setRascunho((atual) => ({ ...atual, trigger: 'AO_CHEGAR' }))}
                className="mt-1"
              />
              <span>
                <span className="font-medium">Assim que o pedido chegar</span>
                <span className="block text-xs text-muted-foreground">
                  Imprime imediatamente na entrada do pedido na loja.
                </span>
              </span>
            </label>
            <label
              className={`flex cursor-pointer items-start gap-2.5 rounded-lg border p-3 text-sm transition-colors ${
                rascunho.trigger === 'AO_ACEITAR'
                  ? 'border-portal bg-accent/40'
                  : 'hover:bg-muted/50'
              }`}
            >
              <input
                type="radio"
                name="store-print-trigger"
                value="AO_ACEITAR"
                checked={rascunho.trigger === 'AO_ACEITAR'}
                onChange={() => setRascunho((atual) => ({ ...atual, trigger: 'AO_ACEITAR' }))}
                className="mt-1"
              />
              <span>
                <span className="font-medium">Somente ao aceitar o pedido</span>
                <span className="block text-xs text-muted-foreground">
                  Imprime depois do aceite manual (ou na hora, se o aceite automático estiver ativo).
                </span>
              </span>
            </label>
          </div>
        </fieldset>

        <div className="grid gap-4 border-t pt-3 sm:grid-cols-2">
          <div className="space-y-1.5">
            <Label htmlFor="print-copies">Quantidade de vias</Label>
            <select
              id="print-copies"
              value={rascunho.copies}
              onChange={(e) =>
                setRascunho((atual) => ({ ...atual, copies: Number(e.target.value) }))
              }
              className="h-9 w-full rounded-md border bg-background px-3 text-sm"
            >
              <option value={1}>1 via (padrão)</option>
              <option value={2}>2 vias (ex.: balcão e cozinha)</option>
              <option value={3}>3 vias</option>
            </select>
          </div>

          <div className="space-y-2.5 pt-1">
            <label className="flex items-center gap-2.5 text-sm">
              <Checkbox
                checked={rascunho.autoCut}
                onCheckedChange={(valor) =>
                  setRascunho((atual) => ({ ...atual, autoCut: valor === true }))
                }
              />
              <span>Acionar corte automático do papel</span>
            </label>
            <label className="flex items-center gap-2.5 text-sm">
              <Checkbox
                checked={rascunho.beepOnPrint}
                onCheckedChange={(valor) =>
                  setRascunho((atual) => ({ ...atual, beepOnPrint: valor === true }))
                }
              />
              <span>Emitir bip na impressora ao imprimir</span>
            </label>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 border-t pt-3">
          <Button
            type="button"
            disabled={!mudou || salvar.isPending}
            onClick={() => salvar.mutate(rascunho)}
          >
            {salvar.isPending ? 'Salvando...' : 'Salvar configurações'}
          </Button>
          {mudou && (
            <Button type="button" variant="ghost" onClick={onDescartar}>
              Descartar alterações
            </Button>
          )}
          <span className="text-xs text-muted-foreground">
            {mudou ? 'Há alterações não salvas.' : 'Tudo salvo.'}
          </span>
        </div>

        {salvar.isError && (
          <p className="text-sm text-destructive" role="alert">
            {mensagemDoErro(salvar.error, 'Não foi possível salvar as configurações de impressão.')}
          </p>
        )}
      </CardContent>
    </Card>
  );
}

function CartaoPareamento({ temAgenteAtivo }: { temAgenteAtivo: boolean }) {
  const [nomeEstacao, setNomeEstacao] = useState('Caixa principal');
  const [chaveRecemCriada, setChaveRecemCriada] = useState<NovaChaveAgenteImpressao | null>(null);
  const [copiado, setCopiado] = useState<'chave' | 'api' | null>(null);

  const gerar = useGerarChaveImpressao();
  const revogar = useRevogarChaveImpressao();

  const apiUrl =
    process.env['NEXT_PUBLIC_API_URL']?.replace(/\/+$/, '') ||
    'https://motoboycity-api.onrender.com';

  async function copiar(texto: string, tipo: 'chave' | 'api') {
    try {
      await navigator.clipboard.writeText(texto);
      setCopiado(tipo);
      setTimeout(() => setCopiado((atual) => (atual === tipo ? null : atual)), 2500);
    } catch {
      // Clipboard indisponível em contextos sem permissão
    }
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-base">
          <KeyRound className="size-5 text-muted-foreground" aria-hidden="true" />
          Conexão do programa Windows (MOTOboyCity Impressão)
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-4 text-sm">
        <p className="text-muted-foreground">
          Cada loja possui sua própria chave exclusiva de impressão. Ao gerar uma nova chave, a
          anterior deixa de funcionar imediatamente.
        </p>

        <div className="space-y-1.5">
          <Label htmlFor="print-api-url">Endereço do servidor (para colar no programa)</Label>
          <div className="flex gap-2">
            <Input id="print-api-url" value={apiUrl} readOnly className="font-mono text-xs" />
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => void copiar(apiUrl, 'api')}
            >
              {copiado === 'api' ? <Check className="size-4" /> : <Copy className="size-4" />}
              {copiado === 'api' ? 'Copiado' : 'Copiar'}
            </Button>
          </div>
        </div>

        <div className="flex flex-col gap-2 sm:flex-row sm:items-end">
          <div className="flex-1 space-y-1.5">
            <Label htmlFor="print-agent-name">Nome do computador / estação</Label>
            <Input
              id="print-agent-name"
              value={nomeEstacao}
              onChange={(e) => setNomeEstacao(e.target.value)}
              placeholder="Ex.: Caixa principal"
              maxLength={80}
            />
          </div>
          <div className="flex flex-wrap gap-2">
            <Button
              type="button"
              disabled={gerar.isPending || nomeEstacao.trim().length === 0}
              onClick={() =>
                gerar.mutate(nomeEstacao.trim(), {
                  onSuccess: (criada) => setChaveRecemCriada(criada),
                })
              }
            >
              <KeyRound className="size-4" />
              {gerar.isPending
                ? 'Gerando...'
                : temAgenteAtivo
                  ? 'Gerar nova chave'
                  : 'Gerar chave de conexão'}
            </Button>
            {temAgenteAtivo && (
              <Button
                type="button"
                variant="outline"
                disabled={revogar.isPending}
                onClick={() =>
                  revogar.mutate(undefined, {
                    onSuccess: () => setChaveRecemCriada(null),
                  })
                }
              >
                <Trash2 className="size-4" />
                {revogar.isPending ? 'Revogando...' : 'Desconectar'}
              </Button>
            )}
          </div>
        </div>

        {chaveRecemCriada && (
          <div
            role="status"
            className="space-y-2 rounded-lg border border-portal/40 bg-accent/30 p-3"
          >
            <p className="text-xs font-semibold">
              Chave gerada! Copie e cole agora no programa MOTOboyCity Impressão:
            </p>
            <div className="flex flex-wrap items-center gap-2">
              <code className="flex-1 break-all rounded bg-background px-2.5 py-1.5 text-xs">
                {chaveRecemCriada.agentKey}
              </code>
              <Button
                type="button"
                size="sm"
                onClick={() => void copiar(chaveRecemCriada.agentKey, 'chave')}
              >
                {copiado === 'chave' ? <Check className="size-4" /> : <Copy className="size-4" />}
                {copiado === 'chave' ? 'Copiada' : 'Copiar chave'}
              </Button>
            </div>
            <p className="text-xs text-muted-foreground">
              Por segurança, a chave completa não será exibida novamente depois que você sair desta
              tela.
            </p>
          </div>
        )}

        {(gerar.isError || revogar.isError) && (
          <p className="text-sm text-destructive" role="alert">
            {mensagemDoErro(
              gerar.error ?? revogar.error,
              'Não foi possível atualizar a chave do programa de impressão.',
            )}
          </p>
        )}

        <ol className="list-decimal space-y-1 border-t pt-3 pl-5 text-xs text-muted-foreground">
          <li>Instale e abra o programa <strong>MOTOboyCity Impressão</strong> no Windows da loja.</li>
          <li>Cole o endereço do servidor e a chave gerada acima.</li>
          <li>
            Escolha a impressora térmica 80 mm (USB Windows ou IP na rede) e clique em{' '}
            <strong>Testar impressão</strong>.
          </li>
        </ol>
      </CardContent>
    </Card>
  );
}

function tituloDoJob(job: JobImpressaoLoja): string {
  if (job.documentType === 'TEST') return job.label || 'Teste de impressão';
  if (job.documentType === 'CASH_CLOSING') return job.label || 'Fechamento de caixa';
  return job.orderNumber !== null ? `Pedido #${job.orderNumber}` : job.label || 'Documento';
}

function CartaoUltimasImpressoes({ jobs }: { jobs: JobImpressaoLoja[] }) {
  const reimprimir = useEnviarPedidoImpressora();
  const testarNovamente = useEnviarTesteImpressora();
  const [ultimoEnviado, setUltimoEnviado] = useState<string | null>(null);

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">Últimas impressões</CardTitle>
      </CardHeader>
      <CardContent className="space-y-3 text-sm">
        {jobs.length === 0 ? (
          <p className="text-muted-foreground">
            Nenhuma comanda enviada para a impressora ainda. Assim que um pedido entrar com a
            impressão ativada, o histórico aparecerá aqui.
          </p>
        ) : (
          <div className="divide-y">
            {jobs.map((job) => {
              const info = STATUS_JOB_LABEL[job.status];
              return (
                <div
                  key={job.id}
                  className="flex flex-col gap-2 py-3 sm:flex-row sm:items-center sm:justify-between"
                >
                  <div className="space-y-0.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-semibold">{tituloDoJob(job)}</span>
                      <Badge className={info.classe}>{info.texto}</Badge>
                      <span className="text-xs text-muted-foreground">
                        {TRIGGER_JOB_LABEL[job.trigger]} · {job.copies}{' '}
                        {job.copies === 1 ? 'via' : 'vias'}
                      </span>
                    </div>
                    <p className="text-xs text-muted-foreground">
                      Criado em {formatarDataHora(job.createdAt)}
                      {job.printedAt ? ` · Impresso em ${formatarDataHora(job.printedAt)}` : ''}
                    </p>
                    {job.lastError && (
                      <p className="text-xs text-destructive">Erro: {job.lastError}</p>
                    )}
                  </div>
                  {job.documentType === 'ORDER' && job.storeOrderId ? (
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      disabled={reimprimir.isPending}
                      onClick={() =>
                        reimprimir.mutate(
                          { orderId: job.storeOrderId as string },
                          {
                            onSuccess: () => setUltimoEnviado(job.id),
                          },
                        )
                      }
                    >
                      <RotateCcw className="size-3.5" aria-hidden="true" />
                      {ultimoEnviado === job.id ? 'Reenviado' : 'Reimprimir'}
                    </Button>
                  ) : job.documentType === 'TEST' ? (
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      disabled={testarNovamente.isPending}
                      onClick={() =>
                        testarNovamente.mutate(undefined, {
                          onSuccess: () => setUltimoEnviado(job.id),
                        })
                      }
                    >
                      <Send className="size-3.5" aria-hidden="true" />
                      {ultimoEnviado === job.id ? 'Enviado' : 'Testar novamente'}
                    </Button>
                  ) : (
                    <Link
                      href="/loja/caixa"
                      className={buttonVariants({ variant: 'outline', size: 'sm' })}
                    >
                      <ReceiptText className="size-3.5" aria-hidden="true" />
                      Abrir caixa
                    </Link>
                  )}
                </div>
              );
            })}
          </div>
        )}

        {(reimprimir.isError || testarNovamente.isError) && (
          <p className="text-xs text-destructive" role="alert">
            {mensagemDoErro(
              reimprimir.error ?? testarNovamente.error,
              'Não foi possível reenviar o documento para impressão.',
            )}
          </p>
        )}
      </CardContent>
    </Card>
  );
}
