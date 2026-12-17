'use client';

import { useState } from 'react';
import Link from 'next/link';
import type { DashboardDaLoja } from '@motoboycity/types';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { formatarDinheiro, formatarNumero } from '@/lib/dinheiro';

type TabKey = 'produtos' | 'categorias' | 'marketing';
type ProductView = 'revenue' | 'units' | 'unsold';

export function CardapioEMarketing({
  catalog,
  marketing,
}: {
  catalog: DashboardDaLoja['catalog'];
  marketing: DashboardDaLoja['marketing'];
}) {
  const [tab, setTab] = useState<TabKey>('produtos');
  const [productView, setProductView] = useState<ProductView>('revenue');

  const productRows = productView === 'units' ? catalog.topByUnits : catalog.topByRevenue;
  const maxProductVal = Math.max(
    ...productRows.map((p) => (productView === 'units' ? p.units : p.revenue)),
    1,
  );

  return (
    <Card>
      <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <CardTitle className="text-base">Cardápio, adicionais e marketing</CardTitle>
          <p className="text-xs text-muted-foreground">
            O que mais vende, itens parados e retorno real de cupons e promoções no período.
          </p>
        </div>

        <div
          role="tablist"
          aria-label="Análises de cardápio e marketing"
          className="flex flex-wrap gap-1 rounded-md border p-0.5 text-xs"
        >
          {(
            [
              { key: 'produtos', label: 'Produtos' },
              { key: 'categorias', label: 'Categorias e adicionais' },
              { key: 'marketing', label: 'Cupons e promoções' },
            ] as const
          ).map((t) => (
            <button
              key={t.key}
              type="button"
              role="tab"
              aria-selected={tab === t.key}
              onClick={() => setTab(t.key)}
              className={`rounded-sm px-2.5 py-1.5 font-medium transition-colors ${
                tab === t.key
                  ? 'bg-accent text-accent-foreground'
                  : 'text-muted-foreground hover:text-foreground'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>
      </CardHeader>

      <CardContent className="space-y-4">
        {tab === 'produtos' && (
          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap gap-1.5" role="group" aria-label="Ordenação de produtos">
                {(
                  [
                    { key: 'revenue', label: 'Maior faturamento' },
                    { key: 'units', label: 'Mais vendidos (unid.)' },
                    {
                      key: 'unsold',
                      label: `Sem venda (${catalog.unsoldProducts.length})`,
                    },
                  ] as const
                ).map((v) => (
                  <button
                    key={v.key}
                    type="button"
                    onClick={() => setProductView(v.key)}
                    className={`rounded-md border px-2.5 py-1 text-xs font-medium transition-colors ${
                      productView === v.key
                        ? 'border-portal bg-accent text-accent-foreground'
                        : 'border-border text-muted-foreground hover:bg-muted hover:text-foreground'
                    }`}
                  >
                    {v.label}
                  </button>
                ))}
              </div>
              <Link href="/loja/produtos" className="text-xs font-medium text-portal hover:underline">
                Gerenciar cardápio →
              </Link>
            </div>

            {productView === 'unsold' ? (
              catalog.unsoldProducts.length === 0 ? (
                <p className="rounded-md border border-dashed py-8 text-center text-xs text-muted-foreground">
                  Todos os produtos ativos do cardápio tiveram vendas neste período.
                </p>
              ) : (
                <div className="divide-y rounded-md border">
                  {catalog.unsoldProducts.map((item) => (
                    <div
                      key={item.productId}
                      className="flex flex-wrap items-center justify-between gap-2 px-3 py-2.5 text-sm"
                    >
                      <div>
                        <p className="font-medium">{item.name}</p>
                        <p className="text-xs text-muted-foreground">
                          {item.categoryName ?? 'Sem categoria'}
                        </p>
                      </div>
                      <div className="flex items-center gap-2 text-xs tabular-nums">
                        {item.stock !== null && (
                          <Badge
                            className={
                              item.stock === 0
                                ? 'bg-destructive-soft text-destructive-text'
                                : 'bg-muted text-muted-foreground'
                            }
                          >
                            Estoque: {item.stock}
                          </Badge>
                        )}
                        <Link
                          href={`/loja/produtos/${item.productId}/editar`}
                          className="font-medium text-portal hover:underline"
                        >
                          Editar
                        </Link>
                      </div>
                    </div>
                  ))}
                </div>
              )
            ) : productRows.length === 0 ? (
              <p className="rounded-md border border-dashed py-8 text-center text-xs text-muted-foreground">
                Nenhum produto vendido no recorte selecionado.
              </p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-sm tabular-nums">
                  <thead>
                    <tr className="border-b text-xs text-muted-foreground">
                      <th className="pb-2 pr-3 font-medium">Produto</th>
                      <th className="pb-2 pr-3 text-right font-medium">Unid.</th>
                      <th className="pb-2 pr-3 text-right font-medium">Pedidos</th>
                      <th className="pb-2 pr-3 text-right font-medium">Faturamento</th>
                      <th className="pb-2 pr-3 text-right font-medium">Part.</th>
                      <th className="pb-2 text-right font-medium">Estoque</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y">
                    {productRows.map((item) => {
                      const ratio =
                        ((productView === 'units' ? item.units : item.revenue) / maxProductVal) *
                        100;
                      return (
                        <tr key={item.productId}>
                          <td className="py-2.5 pr-3">
                            <div className="font-medium">{item.name}</div>
                            <div className="text-xs text-muted-foreground">
                              {item.categoryName ?? 'Sem categoria'}
                            </div>
                            <div className="mt-1 h-1.5 w-36 overflow-hidden rounded-full bg-muted">
                              <div
                                className="h-full bg-portal"
                                style={{ width: `${Math.max(4, ratio)}%` }}
                              />
                            </div>
                          </td>
                          <td className="py-2.5 pr-3 text-right font-medium">
                            {formatarNumero(item.units)}
                          </td>
                          <td className="py-2.5 pr-3 text-right text-muted-foreground">
                            {formatarNumero(item.orders)}
                          </td>
                          <td className="py-2.5 pr-3 text-right font-semibold">
                            {formatarDinheiro(item.revenue)}
                          </td>
                          <td className="py-2.5 pr-3 text-right text-muted-foreground">
                            {item.sharePercent.toLocaleString('pt-BR', {
                              minimumFractionDigits: 1,
                              maximumFractionDigits: 1,
                            })}
                            %
                          </td>
                          <td className="py-2.5 text-right text-xs">
                            {item.stock === null ? (
                              <span className="text-muted-foreground">—</span>
                            ) : item.stock === 0 ? (
                              <Badge className="bg-destructive-soft text-destructive-text">
                                Esgotado
                              </Badge>
                            ) : item.stock <= 5 ? (
                              <Badge className="bg-warning-soft text-warning">
                                {item.stock} un.
                              </Badge>
                            ) : (
                              <span>{item.stock} un.</span>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}

        {tab === 'categorias' && (
          <div className="grid gap-5 lg:grid-cols-2">
            <div className="space-y-2.5">
              <h3 className="text-sm font-semibold">Faturamento por categoria</h3>
              {catalog.categories.length === 0 ? (
                <p className="rounded-md border border-dashed py-6 text-center text-xs text-muted-foreground">
                  Nenhuma categoria com vendas no período.
                </p>
              ) : (
                <div className="space-y-2.5">
                  {catalog.categories.map((cat) => (
                    <div key={cat.categoryId ?? cat.name} className="space-y-1 text-sm tabular-nums">
                      <div className="flex items-center justify-between gap-2">
                        <span className="flex items-center gap-1.5 font-medium">
                          {cat.name}
                          {cat.paused && (
                            <Badge className="bg-warning-soft text-warning">Pausada</Badge>
                          )}
                        </span>
                        <span className="font-semibold">
                          {formatarDinheiro(cat.revenue)}{' '}
                          <span className="text-xs font-normal text-muted-foreground">
                            ({cat.sharePercent.toLocaleString('pt-BR')}%)
                          </span>
                        </span>
                      </div>
                      <div className="h-2 overflow-hidden rounded-full bg-muted">
                        <div
                          className="h-full bg-portal"
                          style={{ width: `${Math.max(2, cat.sharePercent)}%` }}
                        />
                      </div>
                      <p className="text-xs text-muted-foreground">
                        {formatarNumero(cat.units)} unidade(s) vendida(s)
                      </p>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="space-y-2.5">
              <h3 className="text-sm font-semibold">Adicionais e escolhas mais pedidos</h3>
              {catalog.topAddons.length === 0 ? (
                <p className="rounded-md border border-dashed py-6 text-center text-xs text-muted-foreground">
                  Nenhum adicional ou escolha registrada nos pedidos deste período.
                </p>
              ) : (
                <div className="divide-y rounded-md border">
                  {catalog.topAddons.map((addon) => (
                    <div
                      key={`${addon.groupName}-${addon.name}`}
                      className="flex items-center justify-between gap-2 px-3 py-2 text-sm tabular-nums"
                    >
                      <div>
                        <span className="font-medium">{addon.name}</span>
                        <span className="ml-2 text-xs text-muted-foreground">
                          {addon.groupName}
                        </span>
                        {addon.isPaidAddonGroup && (
                          <Badge className="ml-2 bg-accent text-accent-foreground">Adicional</Badge>
                        )}
                      </div>
                      <span className="font-semibold">{formatarNumero(addon.count)}×</span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}

        {tab === 'marketing' && (
          <div className="grid gap-5 lg:grid-cols-2">
            <div className="space-y-2.5">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-semibold">
                  Cupons ({formatarNumero(marketing.ordersWithCoupon)} pedido(s))
                </h3>
                <Link
                  href="/loja/marketing/cupons"
                  className="text-xs font-medium text-portal hover:underline"
                >
                  Gerenciar →
                </Link>
              </div>
              {marketing.coupons.length === 0 ? (
                <p className="rounded-md border border-dashed py-6 text-center text-xs text-muted-foreground">
                  Nenhum cupom utilizado neste período.
                </p>
              ) : (
                <div className="divide-y rounded-md border text-sm tabular-nums">
                  {marketing.coupons.map((cp) => (
                    <div
                      key={cp.code}
                      className="flex flex-wrap items-center justify-between gap-2 px-3 py-2.5"
                    >
                      <div>
                        <p className="font-mono text-xs font-semibold">{cp.code}</p>
                        <p className="text-xs text-muted-foreground">
                          {formatarNumero(cp.uses)} uso(s) · Ticket médio{' '}
                          {formatarDinheiro(cp.averageTicket)}
                        </p>
                      </div>
                      <div className="text-right">
                        <p className="font-semibold">{formatarDinheiro(cp.revenueGenerated)}</p>
                        <p className="text-xs text-destructive-text">
                          − {formatarDinheiro(cp.discountTotal)} desc.
                        </p>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="space-y-2.5">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-semibold">
                  Promoções ({formatarNumero(marketing.ordersWithPromotion)} pedido(s))
                </h3>
                <Link
                  href="/loja/marketing/promocoes"
                  className="text-xs font-medium text-portal hover:underline"
                >
                  Gerenciar →
                </Link>
              </div>
              {marketing.promotions.length === 0 ? (
                <p className="rounded-md border border-dashed py-6 text-center text-xs text-muted-foreground">
                  Nenhuma promoção aplicada neste período.
                </p>
              ) : (
                <div className="divide-y rounded-md border text-sm tabular-nums">
                  {marketing.promotions.map((pr) => (
                    <div
                      key={pr.id}
                      className="flex flex-wrap items-center justify-between gap-2 px-3 py-2.5"
                    >
                      <div>
                        <p className="font-medium">{pr.name}</p>
                        <p className="text-xs text-muted-foreground">
                          {pr.rotulo} · {formatarNumero(pr.orders)} pedido(s)
                        </p>
                      </div>
                      <div className="text-right">
                        <p className="font-semibold">{formatarDinheiro(pr.revenueGenerated)}</p>
                        <p className="text-xs text-destructive-text">
                          − {formatarDinheiro(pr.discountTotal)} desc.
                        </p>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
