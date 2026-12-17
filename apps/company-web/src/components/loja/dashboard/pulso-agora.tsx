'use client';

import Link from 'next/link';
import type { AlertasAgoraDashboard } from '@motoboycity/types';
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  Package,
  Printer,
  QrCode,
  WifiOff,
} from 'lucide-react';
import { Card, CardContent } from '@/components/ui/card';

interface PulsoItem {
  key: string;
  href: string;
  label: string;
  tone: 'neutral' | 'success' | 'warning' | 'danger';
  icon: typeof Clock;
}

const TONE_CLASS: Record<PulsoItem['tone'], string> = {
  neutral: 'border-border bg-card text-foreground hover:bg-muted/60',
  success: 'border-success/25 bg-success-soft text-success hover:bg-success-soft/80',
  warning: 'border-warning/30 bg-warning-soft text-warning hover:bg-warning-soft/80',
  danger: 'border-destructive/30 bg-destructive-soft text-destructive-text hover:bg-destructive-soft/80',
};

export function PulsoAgora({ liveNow }: { liveNow: AlertasAgoraDashboard }) {
  const itens: PulsoItem[] = [];

  itens.push({
    key: 'aceite',
    href: '/loja/vendas',
    label:
      liveNow.pendingAcceptCount > 0
        ? `${liveNow.pendingAcceptCount} aguardando aceite`
        : 'Nenhum pedido esperando aceite',
    tone: liveNow.pendingAcceptCount > 0 ? 'warning' : 'neutral',
    icon: Clock,
  });

  if (liveNow.inProgressCount > 0) {
    itens.push({
      key: 'andamento',
      href: '/loja/vendas',
      label: `${liveNow.inProgressCount} em preparo ou rota`,
      tone: 'neutral',
      icon: CheckCircle2,
    });
  }

  if (liveNow.pendingDirectPixCount > 0) {
    itens.push({
      key: 'pix-direto',
      href: '/loja/vendas',
      label: `${liveNow.pendingDirectPixCount} Pix direto a conferir`,
      tone: 'warning',
      icon: QrCode,
    });
  }

  if (liveNow.failedRefundCount > 0) {
    itens.push({
      key: 'estorno',
      href: '/loja/vendas',
      label: `${liveNow.failedRefundCount} estorno com falha`,
      tone: 'danger',
      icon: AlertTriangle,
    });
  }

  if (liveNow.outOfStockCount > 0 || liveNow.lowStockCount > 0) {
    const parts: string[] = [];
    if (liveNow.outOfStockCount > 0) parts.push(`${liveNow.outOfStockCount} esgotado(s)`);
    if (liveNow.lowStockCount > 0) parts.push(`${liveNow.lowStockCount} estoque baixo`);
    itens.push({
      key: 'estoque',
      href: '/loja/produtos',
      label: parts.join(' · '),
      tone: liveNow.outOfStockCount > 0 ? 'danger' : 'warning',
      icon: Package,
    });
  } else if (liveNow.pausedCategoriesCount > 0 || liveNow.pausedProductsCount > 0) {
    itens.push({
      key: 'pausados',
      href: '/loja/produtos',
      label: `${liveNow.pausedCategoriesCount} seção(ões) e ${liveNow.pausedProductsCount} item(ns) pausados`,
      tone: 'neutral',
      icon: Package,
    });
  }

  if (liveNow.printer.paired) {
    const offline = !liveNow.printer.online;
    const hasFailures = liveNow.printer.failedLast24h > 0;
    itens.push({
      key: 'impressora',
      href: '/loja/impressao',
      label: offline
        ? 'Impressora offline'
        : hasFailures
          ? `Impressora online · ${liveNow.printer.failedLast24h} falha(s) 24h`
          : `Impressora online (${liveNow.printer.printedLast24h} em 24h)`,
      tone: offline ? 'danger' : hasFailures ? 'warning' : 'success',
      icon: offline ? WifiOff : Printer,
    });
  }

  return (
    <Card>
      <CardContent className="py-3">
        <div className="flex flex-wrap items-center gap-2">
          <span className="mr-1 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
            Agora na loja
          </span>
          {itens.map(({ key, href, label, tone, icon: Icon }) => (
            <Link
              key={key}
              href={href}
              className={`inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1 text-xs font-medium transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring ${TONE_CLASS[tone]}`}
            >
              <Icon className="size-3.5 shrink-0" aria-hidden="true" />
              {label}
            </Link>
          ))}
        </div>
      </CardContent>
    </Card>
  );
}
