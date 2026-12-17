import { Skeleton } from '@/components/ui/skeleton';

export default function LojaCaixaLoading() {
  return (
    <div className="space-y-5" role="status">
      <span className="sr-only">Carregando fechamento de caixa...</span>
      <Skeleton className="h-12 w-72" />
      <Skeleton className="h-24" />
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <Skeleton className="h-28" />
        <Skeleton className="h-28" />
        <Skeleton className="h-28" />
        <Skeleton className="h-28" />
      </div>
      <Skeleton className="h-64" />
    </div>
  );
}
