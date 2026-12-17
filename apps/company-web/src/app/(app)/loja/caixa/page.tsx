'use client';

import { useMemo, useState } from 'react';
import Link from 'next/link';
import type {
  AutorDoCancelamento,
  EtapaDoPedido,
  FechamentoDeCaixaLoja,
  PresetFechamentoCaixa,
} from '@motoboycity/types';
import {
  AlertTriangle,
  Banknote,
  Bike,
  Check,
  CreditCard,
  Printer,
  ReceiptText,
  RefreshCw,
  ShoppingBag,
  Store,
  XCircle,
} from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button, buttonVariants } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Skeleton } from '@/components/ui/skeleton';
import { useFechamentoDeCaixa, useImprimirFechamentoDeCaixa } from '@/components/loja/caixa';
import { mensagemDoErro } from '@/components/loja/catalogo';
import { useImpressaoDaLoja } from '@/components/loja/impressao';

const PRESETS: Array<{ valor: PresetFechamentoCaixa; rotulo: string }> = [
  { valor: 'HOJE', rotulo: 'Hoje' },
  { valor: 'ONTEM', rotulo: 'Ontem' },
  { valor: 'ULTIMAS_12H', rotulo: 'Últimas 12h' },
  { valor: 'PERSONALIZADO', rotulo: 'Personalizado' },
];

const ETAPA_ROTULO: Record<EtapaDoPedido, string> = {
  AGUARDANDO_PAGAMENTO: 'Aguardando pagamento',
  NOVO: 'Novo',
  ACEITO: 'Aceito',
  EM_PREPARO: 'Em preparo',
  PRONTO: 'Pronto',
  SAIU_PARA_ENTREGA: 'Saiu para entrega',
  ENTREGUE: 'Entregue',
  CANCELADO: 'Cancelado',
};

const AUTOR_CANCELAMENTO: Record<AutorDoCancelamento, string> = {
  LOJA: 'Loja',
  CLIENTE: 'Cliente',
  SISTEMA: 'Sistema',
};

function moeda(valor: number): string {
  return valor.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
}

function hojeLocal(): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Sao_Paulo',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(new Date());
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? '00';
  return `${get('year')}-${get('month')}-${get('day')}`;
}

function formatarHora(iso: string): string {
  const data = new Date(iso);
  if (Number.isNaN(data.getTime())) return '—';
  return new Intl.DateTimeFormat('pt-BR', {
    timeZone: 'America/Sao_Paulo',
    day: '2-digit',
    month: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  }).format(data);
}

export default function LojaCaixaPage() {
  const [preset, setPreset] = useState<PresetFechamentoCaixa>('HOJE');
  const [inicioCustom, setInicioCustom] = useState(() => `${hojeLocal()}T00:00`);
  const [fimCustom, setFimCustom] = useState(() => `${hojeLocal()}T23:59`);
  const [apenasEntregues, setApenasEntregues] = useState(false);
  const [enviadoTermica, setEnviadoTermica] = useState(false);

  const intervaloInvalido =
    preset === 'PERSONALIZADO' && (!inicioCustom || !fimCustom || inicioCustom > fimCustom);

  const params = useMemo(
    () => ({
      preset,
      ...(preset === 'PERSONALIZADO' ? { from: inicioCustom, to: fimCustom } : {}),
      onlyDelivered: apenasEntregues,
    }),
    [preset, inicioCustom, fimCustom, apenasEntregues],
  );

  const consulta = useFechamentoDeCaixa(params, { enabled: !intervaloInvalido });
  const impressao = useImpressaoDaLoja({ refetchInterval: false });
  const imprimirTermica = useImprimirFechamentoDeCaixa();

  const dados = consulta.data;
  const agenteOnline = impressao.data?.agent?.online ?? false;
  const temAgente = Boolean(impressao.data?.agent);

  const hrefNavegador = useMemo(() => {
    const qs = new URLSearchParams();
    qs.set('preset', preset);
    if (preset === 'PERSONALIZADO') {
      if (inicioCustom) qs.set('from', inicioCustom);
      if (fimCustom) qs.set('to', fimCustom);
    }
    if (apenasEntregues) qs.set('onlyDelivered', 'true');
    return `/loja/caixa/imprimir?${qs.toString()}`;
  }, [preset, inicioCustom, fimCustom, apenasEntregues]);

  function handleImprimirTermica() {
    setEnviadoTermica(false);
    imprimirTermica.mutate(params, {
      onSuccess: () => setEnviadoTermica(true),
    });
  }

  return (
    <div className="space-y-5">
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1>Fechamento de caixa</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Resumo pronto para conferir a gaveta, pagamentos, cancelamentos e acerto de motoboys,
            com impressão em bobina térmica 80 mm.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            disabled={!dados || imprimirTermica.isPending}
            onClick={handleImprimirTermica}
          >
            {enviadoTermica ? (
              <Check className="size-4" aria-hidden="true" />
            ) : (
              <Printer className="size-4" aria-hidden="true" />
            )}
            {imprimirTermica.isPending
              ? 'Enviando...'
              : enviadoTermica
                ? 'Enviado à térmica'
                : 'Imprimir na térmica (80 mm)'}
          </Button>
          <Link
            href={hrefNavegador}
            target="_blank"
            rel="noopener noreferrer"
            className={buttonVariants({ variant: 'outline' })}
          >
            <ReceiptText className="size-4" aria-hidden="true" />
            Imprimir no navegador
          </Link>
        </div>
      </header>

      {enviadoTermica && (
        <div
          role="status"
          className="rounded-lg border border-success/40 bg-success-soft/40 px-4 py-2.5 text-sm text-success"
        >
          Fechamento enviado para a impressora térmica da loja!
          {!agenteOnline && temAgente
            ? ' O programa da loja aparece offline agora — o comprovante sairá assim que reconectar.'
            : ''}
        </div>
      )}

      {imprimirTermica.isError && (
        <div
          role="alert"
          className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-destructive/40 bg-destructive-soft/50 px-4 py-2.5 text-sm text-destructive-text"
        >
          <span>
            {mensagemDoErro(
              imprimirTermica.error,
              'Não foi possível enviar o fechamento para a impressora térmica.',
            )}
          </span>
          <Link href="/loja/impressao" className="font-semibold underline">
            Configurar / atualizar impressão
          </Link>
        </div>
      )}

      {/* Filtros de turno / período */}
      <Card>
        <CardContent className="space-y-4 py-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap gap-2" role="group" aria-label="Período do fechamento">
              {PRESETS.map((item) => (
                <Button
                  key={item.valor}
                  type="button"
                  size="sm"
                  variant={preset === item.valor ? 'default' : 'outline'}
                  onClick={() => {
                    setPreset(item.valor);
                    setEnviadoTermica(false);
                  }}
                >
                  {item.rotulo}
                </Button>
              ))}
            </div>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              disabled={consulta.isFetching || intervaloInvalido}
              onClick={() => void consulta.refetch()}
            >
              <RefreshCw
                className={`size-4 ${consulta.isFetching ? 'animate-spin' : ''}`}
                aria-hidden="true"
              />
              Atualizar
            </Button>
          </div>

          {preset === 'PERSONALIZADO' && (
            <div className="grid gap-3 border-t pt-3 sm:grid-cols-2">
              <div className="space-y-1">
                <Label htmlFor="caixa-inicio">Início do turno (Brasília)</Label>
                <Input
                  id="caixa-inicio"
                  type="datetime-local"
                  value={inicioCustom}
                  onChange={(e) => setInicioCustom(e.target.value)}
                />
              </div>
              <div className="space-y-1">
                <Label htmlFor="caixa-fim">Fim do turno (Brasília)</Label>
                <Input
                  id="caixa-fim"
                  type="datetime-local"
                  value={fimCustom}
                  onChange={(e) => setFimCustom(e.target.value)}
                />
              </div>
              {intervaloInvalido && (
                <p role="alert" className="text-xs text-destructive sm:col-span-2">
                  A data/hora final não pode ser anterior à inicial.
                </p>
              )}
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-2 border-t pt-3 text-sm">
            <label className="flex cursor-pointer items-center gap-2">
              <Checkbox
                checked={apenasEntregues}
                onCheckedChange={(v) => {
                  setApenasEntregues(v === true);
                  setEnviadoTermica(false);
                }}
              />
              <span>Considerar apenas pedidos já entregues</span>
            </label>
            {dados && (
              <span className="text-xs text-muted-foreground">
                Janela: {dados.period.fromLocal} até {dados.period.toLocal} (Brasília)
              </span>
            )}
          </div>
        </CardContent>
      </Card>

      {consulta.isError && (
        <Card>
          <CardContent className="space-y-3 py-6">
            <p className="text-sm text-destructive">
              {mensagemDoErro(consulta.error, 'Não foi possível carregar o fechamento de caixa.')}
            </p>
            <Button type="button" variant="outline" onClick={() => void consulta.refetch()}>
              Tentar novamente
            </Button>
          </CardContent>
        </Card>
      )}

      {consulta.isLoading && !dados && (
        <div className="space-y-4" role="status">
          <span className="sr-only">Carregando fechamento de caixa...</span>
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            <Skeleton className="h-28" />
            <Skeleton className="h-28" />
            <Skeleton className="h-28" />
            <Skeleton className="h-28" />
          </div>
          <Skeleton className="h-64" />
        </div>
      )}

      {dados && <ConteudoFechamento dados={dados} />}
    </div>
  );
}

function ConteudoFechamento({ dados }: { dados: FechamentoDeCaixaLoja }) {
  const { summary, cash, pixDireto, deliveries, byChannel } = dados;
  const digitalTotal = Math.max(0, summary.netSalesTotal - cash.expectedInDrawer);

  return (
    <div className="space-y-5">
      {/* Alertas antes de fechar o caixa */}
      {(dados.inProgressOrders.length > 0 || pixDireto.pendingCount > 0) && (
        <Card className="border-warning/50 bg-warning-soft/30">
          <CardContent className="space-y-2 py-4 text-sm">
            <div className="flex items-center gap-2 font-semibold text-warning">
              <AlertTriangle className="size-4 shrink-0" aria-hidden="true" />
              Pontos de atenção antes de fechar o turno
            </div>
            {dados.inProgressOrders.length > 0 && (
              <p className="text-muted-foreground">
                <strong className="text-foreground">
                  {dados.inProgressOrders.length}{' '}
                  {dados.inProgressOrders.length === 1
                    ? 'pedido ainda em andamento'
                    : 'pedidos ainda em andamento'}
                </strong>{' '}
                ({moeda(summary.inProgressTotal)}):{' '}
                {dados.inProgressOrders
                  .slice(0, 6)
                  .map((p) => `#${p.number} (${ETAPA_ROTULO[p.stage]})`)
                  .join(', ')}
                {dados.inProgressOrders.length > 6 ? '…' : ''}.{' '}
                {dados.period.onlyDelivered
                  ? 'Não incluídos nos totais abaixo.'
                  : 'Incluídos nos totais abaixo.'}
              </p>
            )}
            {pixDireto.pendingCount > 0 && (
              <p className="text-muted-foreground">
                <strong className="text-foreground">
                  {pixDireto.pendingCount} Pix direto aguardando confirmação
                </strong>{' '}
                ({moeda(pixDireto.pendingTotal)}). Confira os comprovantes no WhatsApp em{' '}
                <Link href="/loja/vendas" className="font-medium underline">
                  Vendas
                </Link>
                .
              </p>
            )}
          </CardContent>
        </Card>
      )}

      {/* KPIs principais */}
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <Card>
          <CardContent className="space-y-1 py-4">
            <p className="text-xs font-medium text-muted-foreground">Total vendido (líquido)</p>
            <p className="text-2xl font-bold">{moeda(summary.netSalesTotal)}</p>
            <p className="text-xs text-muted-foreground">
              {summary.validOrdersCount}{' '}
              {summary.validOrdersCount === 1 ? 'pedido' : 'pedidos'} · ticket médio{' '}
              {moeda(summary.averageTicket)}
            </p>
          </CardContent>
        </Card>

        <Card className="border-success/40 bg-success-soft/20">
          <CardContent className="space-y-1 py-4">
            <p className="flex items-center gap-1.5 text-xs font-semibold text-success">
              <Banknote className="size-4" aria-hidden="true" />
              Dinheiro esperado na gaveta
            </p>
            <p className="text-2xl font-bold text-success">{moeda(cash.expectedInDrawer)}</p>
            <p className="text-xs text-muted-foreground">
              {cash.ordersCount} {cash.ordersCount === 1 ? 'pedido' : 'pedidos'} em dinheiro
              {cash.totalChangeNeeded > 0
                ? ` · ${moeda(cash.totalChangeNeeded)} de troco levado`
                : ''}
            </p>
          </CardContent>
        </Card>

        <Card>
          <CardContent className="space-y-1 py-4">
            <p className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
              <CreditCard className="size-4" aria-hidden="true" />
              Pix e cartões
            </p>
            <p className="text-2xl font-bold">{moeda(digitalTotal)}</p>
            <p className="text-xs text-muted-foreground">
              {summary.validOrdersCount - cash.ordersCount} pedidos fora do dinheiro
            </p>
          </CardContent>
        </Card>

        <Card>
          <CardContent className="space-y-1 py-4">
            <p className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
              <XCircle className="size-4" aria-hidden="true" />
              Cancelamentos
            </p>
            <p className="text-2xl font-bold">{moeda(summary.cancelledTotal)}</p>
            <p className="text-xs text-muted-foreground">
              {summary.cancelledCount}{' '}
              {summary.cancelledCount === 1 ? 'pedido cancelado' : 'pedidos cancelados'}
            </p>
          </CardContent>
        </Card>
      </div>

      {/* Formas de pagamento + Conferência de dinheiro */}
      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Por forma de pagamento</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3 text-sm">
            {dados.byPaymentMethod.length === 0 ? (
              <p className="text-muted-foreground">Nenhuma venda registrada neste período.</p>
            ) : (
              <div className="divide-y">
                {dados.byPaymentMethod.map((item) => (
                  <div
                    key={item.method}
                    className="flex items-center justify-between gap-3 py-2"
                  >
                    <div>
                      <p className="font-medium">{item.label}</p>
                      <p className="text-xs text-muted-foreground">
                        {item.ordersCount} {item.ordersCount === 1 ? 'pedido' : 'pedidos'} ·{' '}
                        {item.sharePercent.toFixed(1)}%
                      </p>
                    </div>
                    <span className="font-semibold">{moeda(item.total)}</span>
                  </div>
                ))}
              </div>
            )}

            {(pixDireto.confirmedCount > 0 || pixDireto.pendingCount > 0) && (
              <div className="space-y-1 rounded-lg bg-muted/50 p-3 text-xs">
                <p className="font-semibold text-foreground">Detalhamento Pix direto (loja)</p>
                <div className="flex justify-between">
                  <span>Confirmados ({pixDireto.confirmedCount})</span>
                  <span className="font-medium text-success">
                    {moeda(pixDireto.confirmedTotal)}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span>Aguardando comprovante ({pixDireto.pendingCount})</span>
                  <span
                    className={`font-medium ${pixDireto.pendingCount > 0 ? 'text-warning' : ''}`}
                  >
                    {moeda(pixDireto.pendingTotal)}
                  </span>
                </div>
              </div>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="text-base">Conferência de dinheiro e composição</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4 text-sm">
            <div className="space-y-1.5 rounded-lg border bg-muted/30 p-3">
              <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                Gaveta / troco
              </p>
              <div className="flex justify-between">
                <span>Vendas em dinheiro ({cash.ordersCount})</span>
                <span className="font-semibold">{moeda(cash.expectedInDrawer)}</span>
              </div>
              <div className="flex justify-between text-xs text-muted-foreground">
                <span>Pedidos que pediram troco</span>
                <span>{cash.ordersWithChangeCount}</span>
              </div>
              <div className="flex justify-between text-xs text-muted-foreground">
                <span>Total informado em &ldquo;troco para&rdquo;</span>
                <span>{moeda(cash.totalTendered)}</span>
              </div>
              <div className="flex justify-between text-xs text-muted-foreground">
                <span>Troco levado pelos entregadores/balcão</span>
                <span className="font-medium text-foreground">{moeda(cash.totalChangeNeeded)}</span>
              </div>
            </div>

            <div className="space-y-1.5">
              <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                Composição do total
              </p>
              <div className="flex justify-between">
                <span>Subtotal bruto dos itens</span>
                <span>{moeda(summary.grossItemsSubtotal)}</span>
              </div>
              {summary.promotionsDiscount > 0 && (
                <div className="flex justify-between text-muted-foreground">
                  <span>Descontos de promoções</span>
                  <span>− {moeda(summary.promotionsDiscount)}</span>
                </div>
              )}
              {summary.couponDiscount > 0 && (
                <div className="flex justify-between text-muted-foreground">
                  <span>Descontos de cupons</span>
                  <span>− {moeda(summary.couponDiscount)}</span>
                </div>
              )}
              <div className="flex justify-between">
                <span>Taxas de entrega cobradas</span>
                <span>{moeda(summary.deliveryFeesTotal)}</span>
              </div>
              <div className="flex justify-between border-t pt-2 font-semibold">
                <span>Total líquido vendido</span>
                <span>{moeda(summary.netSalesTotal)}</span>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2 border-t pt-3 text-xs">
              <div className="rounded-md bg-muted/40 p-2.5">
                <span className="text-muted-foreground">Loja online</span>
                <p className="mt-0.5 font-semibold text-foreground">
                  {moeda(byChannel.onlineTotal)} ({byChannel.onlineCount})
                </p>
              </div>
              <div className="rounded-md bg-muted/40 p-2.5">
                <span className="text-muted-foreground">Pedido avulso / balcão</span>
                <p className="mt-0.5 font-semibold text-foreground">
                  {moeda(byChannel.manualTotal)} ({byChannel.manualCount})
                </p>
              </div>
            </div>
          </CardContent>
        </Card>
      </div>

      {/* Acerto de entregas / motoboys */}
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base">
            <Bike className="size-5 text-muted-foreground" aria-hidden="true" />
            Acerto de entregas e motoboys
          </CardTitle>
        </CardHeader>
        <CardContent className="grid gap-3 md:grid-cols-3">
          <div className="space-y-1.5 rounded-lg border p-3.5 text-sm">
            <div className="flex items-center justify-between">
              <span className="flex items-center gap-1.5 font-semibold">
                <Store className="size-4 text-muted-foreground" aria-hidden="true" />
                Entregador próprio
              </span>
              <Badge variant="secondary">{deliveries.storeCourierCount} entregas</Badge>
            </div>
            <div className="flex justify-between pt-1">
              <span className="text-muted-foreground">Taxas de entrega (acerto)</span>
              <span className="font-bold text-foreground">
                {moeda(deliveries.storeCourierFees)}
              </span>
            </div>
            <div className="flex justify-between text-xs text-muted-foreground">
              <span>Dinheiro em mãos do entregador</span>
              <span className="font-medium text-foreground">
                {moeda(deliveries.storeCourierCashToCollect)}
              </span>
            </div>
            <div className="flex justify-between text-xs text-muted-foreground">
              <span>Valor total dos pedidos</span>
              <span>{moeda(deliveries.storeCourierOrdersTotal)}</span>
            </div>
          </div>

          <div className="space-y-1.5 rounded-lg border p-3.5 text-sm">
            <div className="flex items-center justify-between">
              <span className="flex items-center gap-1.5 font-semibold">
                <Bike className="size-4 text-muted-foreground" aria-hidden="true" />
                MOTOboyCity
              </span>
              <Badge variant="secondary">{deliveries.motoboyCityCount} corridas</Badge>
            </div>
            <div className="flex justify-between pt-1">
              <span className="text-muted-foreground">Taxas cobradas do cliente</span>
              <span className="font-medium">{moeda(deliveries.motoboyCityFeesCharged)}</span>
            </div>
            <div className="flex justify-between text-xs text-muted-foreground">
              <span>Custo das corridas</span>
              <span className="font-medium text-foreground">
                {moeda(deliveries.motoboyCityRideCost)}
              </span>
            </div>
            <div className="flex justify-between text-xs text-muted-foreground">
              <span>Saldo de frete</span>
              <span
                className={`font-semibold ${
                  deliveries.motoboyCityNetBalance >= 0 ? 'text-success' : 'text-destructive'
                }`}
              >
                {deliveries.motoboyCityNetBalance >= 0 ? '+' : '−'}
                {moeda(Math.abs(deliveries.motoboyCityNetBalance))}
              </span>
            </div>
          </div>

          <div className="space-y-1.5 rounded-lg border p-3.5 text-sm">
            <div className="flex items-center justify-between">
              <span className="flex items-center gap-1.5 font-semibold">
                <ShoppingBag className="size-4 text-muted-foreground" aria-hidden="true" />
                Retirada no balcão
              </span>
              <Badge variant="secondary">{deliveries.pickupCount} pedidos</Badge>
            </div>
            <div className="flex justify-between pt-1">
              <span className="text-muted-foreground">Total retiradas</span>
              <span className="font-bold text-foreground">{moeda(deliveries.pickupTotal)}</span>
            </div>
          </div>
        </CardContent>
      </Card>

      {/* Cancelamentos detalhados */}
      {dados.cancelledOrders.length > 0 && (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">
              Cancelamentos do período ({dados.cancelledOrders.length})
            </CardTitle>
          </CardHeader>
          <CardContent className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b text-xs text-muted-foreground">
                <tr>
                  <th className="py-2 pr-3">Pedido</th>
                  <th className="py-2 pr-3">Horário</th>
                  <th className="py-2 pr-3">Cliente</th>
                  <th className="py-2 pr-3">Pagamento</th>
                  <th className="py-2 pr-3">Origem / Motivo</th>
                  <th className="py-2 text-right">Valor</th>
                </tr>
              </thead>
              <tbody className="divide-y">
                {dados.cancelledOrders.map((c) => (
                  <tr key={c.id}>
                    <td className="py-2 pr-3 font-semibold">#{c.number}</td>
                    <td className="py-2 pr-3 text-xs text-muted-foreground">
                      {formatarHora(c.createdAt)}
                    </td>
                    <td className="py-2 pr-3">{c.customerName}</td>
                    <td className="py-2 pr-3 text-xs">{c.paymentLabel}</td>
                    <td className="py-2 pr-3 text-xs text-muted-foreground">
                      {c.cancelledBy ? AUTOR_CANCELAMENTO[c.cancelledBy] : '—'}
                      {c.reason ? ` · ${c.reason}` : ''}
                    </td>
                    <td className="py-2 text-right font-medium">{moeda(c.total)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </CardContent>
        </Card>
      )}
    </div>
  );
}
