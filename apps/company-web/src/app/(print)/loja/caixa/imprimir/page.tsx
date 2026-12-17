'use client';

import { Suspense, useState } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { flushSync } from 'react-dom';
import type { PresetFechamentoCaixa } from '@motoboycity/types';
import { ArrowLeft, Printer } from 'lucide-react';
import styles from '@/components/orders/delivery-print-view.module.css';
import { Button } from '@/components/ui/button';
import { useFechamentoDeCaixa } from '@/components/loja/caixa';
import { ComandaFechamentoCaixa } from '@/components/loja/comanda-fechamento-caixa';

const PRESETS_VALIDOS = new Set<PresetFechamentoCaixa>([
  'HOJE',
  'ONTEM',
  'ULTIMAS_12H',
  'PERSONALIZADO',
]);

function ImpressaoFechamentoConteudo() {
  const searchParams = useSearchParams();
  const rawPreset = searchParams.get('preset') as PresetFechamentoCaixa | null;
  const preset: PresetFechamentoCaixa =
    rawPreset && PRESETS_VALIDOS.has(rawPreset) ? rawPreset : 'HOJE';
  const from = searchParams.get('from') ?? undefined;
  const to = searchParams.get('to') ?? undefined;
  const onlyDelivered = searchParams.get('onlyDelivered') === 'true';

  const consulta = useFechamentoDeCaixa({ preset, from, to, onlyDelivered });
  const [impressoEm, setImpressoEm] = useState(() => new Date().toISOString());

  async function imprimir() {
    flushSync(() => setImpressoEm(new Date().toISOString()));
    await document.fonts?.ready;
    await new Promise<void>((resolve) =>
      requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
    );
    window.print();
  }

  return (
    <main className={styles['page']}>
      <header className={styles['controls']}>
        <Link href="/loja/caixa" className="inline-flex items-center gap-1 text-sm text-portal-deep">
          <ArrowLeft className="size-4" aria-hidden="true" /> Voltar para fechamento de caixa
        </Link>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-xl font-semibold">Imprimir fechamento de caixa</h1>
            <p className="text-sm text-muted-foreground">Resumo do turno · Bobina de 80 mm</p>
          </div>
          <Button onClick={() => void imprimir()} disabled={!consulta.data}>
            <Printer aria-hidden="true" /> Imprimir fechamento
          </Button>
        </div>
        <p className="text-sm text-muted-foreground">
          Selecione a impressora térmica 80 mm, escala 100% e desative cabeçalhos e rodapés do
          navegador.
        </p>
        {consulta.isError && (
          <p role="alert" className="text-sm text-destructive">
            Não foi possível carregar o fechamento de caixa.
          </p>
        )}
        {consulta.isLoading && <p role="status">Carregando fechamento de caixa…</p>}
      </header>
      {consulta.data && (
        <div className={styles['paper']}>
          <ComandaFechamentoCaixa fechamento={consulta.data} impressoEm={impressoEm} />
        </div>
      )}
    </main>
  );
}

export default function ImprimirFechamentoCaixaPage() {
  return (
    <Suspense fallback={<p className="p-6 text-sm">Carregando fechamento de caixa…</p>}>
      <ImpressaoFechamentoConteudo />
    </Suspense>
  );
}
