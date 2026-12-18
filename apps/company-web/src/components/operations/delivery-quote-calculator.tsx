'use client';

import { useState, type SubmitEvent } from 'react';
import Link from 'next/link';
import { useMutation, useQuery } from '@tanstack/react-query';
import { ApiError } from '@motoboycity/api-client';
import type { CompanyDeliveryQuoteResult, QuoteDeliveryPayload } from '@motoboycity/types';
import {
  AlertCircle,
  Calculator,
  Clock,
  Info,
  Loader2,
  MapPin,
  Navigation,
  RotateCcw,
  Route,
} from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { companyAddressApi, deliveriesApi, serviceTypesApi } from '@/lib/api-client';
import { formatarDataHora, formatarDinheiro } from '@/lib/dinheiro';
import {
  GoogleAddressAutocomplete,
  type SelectedGoogleAddress,
} from './google-address-autocomplete';

const DISTANCE_FORMAT = new Intl.NumberFormat('pt-BR', {
  minimumFractionDigits: 1,
  maximumFractionDigits: 2,
});

function formatDistance(distanceKm: number): string {
  return `${DISTANCE_FORMAT.format(distanceKm)} km`;
}

function formatDuration(durationMinutes: number): string {
  const rounded = Math.round(durationMinutes);
  return `${rounded} min`;
}

function buildQuotePayload(
  serviceTypeId: string,
  requiresReturn: boolean,
  selectedAddress: SelectedGoogleAddress,
  numberInput: string,
): QuoteDeliveryPayload {
  const trimmedNumber = numberInput.trim();
  const hasStructuredAddress = Boolean(
    selectedAddress.street && selectedAddress.city && selectedAddress.state,
  );

  return {
    serviceTypeId,
    requiresReturn,
    dropoffAddress: hasStructuredAddress
      ? {
          street: selectedAddress.street,
          ...(trimmedNumber ? { number: trimmedNumber } : {}),
          city: selectedAddress.city,
          state: selectedAddress.state,
          ...(selectedAddress.zip ? { zip: selectedAddress.zip } : {}),
          lat: selectedAddress.lat,
          lng: selectedAddress.lng,
        }
      : {
          formattedAddress: selectedAddress.label,
          lat: selectedAddress.lat,
          lng: selectedAddress.lng,
        },
  };
}

export function DeliveryQuoteCalculator({ token }: { token: string }) {
  const [serviceTypeId, setServiceTypeId] = useState('');
  const [requiresReturn, setRequiresReturn] = useState(false);
  const [addressSearch, setAddressSearch] = useState('');
  const [selectedAddress, setSelectedAddress] = useState<SelectedGoogleAddress | null>(null);
  const [number, setNumber] = useState('');
  const [quote, setQuote] = useState<CompanyDeliveryQuoteResult | null>(null);
  const [error, setError] = useState<string | null>(null);

  const addressQuery = useQuery({
    queryKey: ['company', 'address'],
    queryFn: () => companyAddressApi.get(token),
    enabled: Boolean(token),
  });

  const serviceTypesQuery = useQuery({
    queryKey: ['service-types', { active: true }],
    queryFn: () => serviceTypesApi.list(token, { active: true }),
    enabled: Boolean(token),
  });

  const pickupAddress = addressQuery.data?.address ?? null;
  const serviceTypes = serviceTypesQuery.data ?? [];
  const selectedServiceTypeId = serviceTypeId || serviceTypes[0]?.id || '';
  const serviceTypeLabels = Object.fromEntries(
    serviceTypes.map((serviceType) => [serviceType.id, serviceType.name]),
  );

  function clearResult() {
    setQuote(null);
    setError(null);
  }

  const quoteMutation = useMutation({
    mutationFn: (payload: QuoteDeliveryPayload) => deliveriesApi.quote(token, payload),
    onSuccess: (result) => {
      setQuote(result);
      setError(null);
    },
    onError: (mutationError) => {
      setQuote(null);
      setError(
        mutationError instanceof ApiError
          ? mutationError.message
          : 'Não foi possível calcular a cotação agora. Tente novamente.',
      );
    },
  });

  function handleSubmit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);

    if (!pickupAddress) {
      return setError('Cadastre o endereço de coleta da empresa antes de cotar entregas.');
    }
    if (!selectedServiceTypeId) {
      return setError('Selecione uma modalidade de entrega.');
    }
    if (!selectedAddress) {
      return setError('Pesquise e selecione um endereço na lista do Google para cotar.');
    }

    quoteMutation.mutate(
      buildQuotePayload(selectedServiceTypeId, requiresReturn, selectedAddress, number),
    );
  }

  function handleReset() {
    setAddressSearch('');
    setSelectedAddress(null);
    setNumber('');
    setRequiresReturn(false);
    setServiceTypeId(serviceTypes[0]?.id ?? '');
    clearResult();
  }

  const hasSetupError = addressQuery.isError || serviceTypesQuery.isError;
  const loadingInitialData = addressQuery.isLoading || serviceTypesQuery.isLoading;

  return (
    <div className="space-y-5">
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="flex items-center gap-2 text-2xl font-bold tracking-tight">
              <Calculator className="size-6 text-primary" aria-hidden="true" />
              Cotação de entrega
            </h1>
            <Badge variant="secondary">Apenas consulta</Badge>
          </div>
          <p className="text-sm text-muted-foreground">
            Pesquise um endereço e consulte o valor real da entrega usando o motor de preços do
            sistema, sem criar pedido nem chamar entregador.
          </p>
        </div>
      </header>

      <div className="grid gap-5 lg:grid-cols-[minmax(0,1.1fr)_minmax(0,0.9fr)] lg:items-start">
        <Card>
          <CardHeader className="border-b border-portal/10 bg-gradient-to-r from-portal-soft/65 to-card">
            <CardTitle className="text-base">Simular valor da rota</CardTitle>
            <CardDescription>
              A distância e a tarifa seguem a mesma tabela e taxa adicional vigentes nos pedidos.
            </CardDescription>
          </CardHeader>
          <CardContent className="pt-5">
            {loadingInitialData ? (
              <p className="flex items-center gap-2 text-sm text-muted-foreground">
                <Loader2 className="size-4 animate-spin" aria-hidden="true" />
                Carregando endereço de coleta e modalidades...
              </p>
            ) : hasSetupError ? (
              <div className="rounded-xl border border-destructive/30 bg-destructive/5 p-3 text-sm text-destructive">
                Não foi possível carregar os dados iniciais para cotação. Atualize a página e tente
                novamente.
              </div>
            ) : (
              <form className="space-y-4" onSubmit={handleSubmit}>
                {pickupAddress ? (
                  <div className="rounded-xl border border-portal/15 bg-portal-soft/40 p-3 text-sm">
                    <p className="flex items-center gap-1.5 text-xs font-semibold tracking-wide text-muted-foreground uppercase">
                      <MapPin className="size-3.5 text-primary" aria-hidden="true" />
                      Origem (coleta)
                    </p>
                    <p className="mt-1 font-medium text-foreground">
                      {pickupAddress.street}, {pickupAddress.number}
                      {pickupAddress.complement ? ` - ${pickupAddress.complement}` : ''}
                    </p>
                    <p className="text-xs text-muted-foreground">
                      {pickupAddress.city} - {pickupAddress.state}, {pickupAddress.zip}
                    </p>
                  </div>
                ) : (
                  <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 p-3 text-sm text-amber-900 dark:text-amber-200">
                    <p className="flex items-start gap-2 font-medium">
                      <AlertCircle className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
                      <span>
                        Sua empresa ainda não tem endereço de coleta cadastrado.{' '}
                        <Link href="/perfil" className="underline underline-offset-2">
                          Cadastre no perfil
                        </Link>{' '}
                        para calcular o preço das entregas.
                      </span>
                    </p>
                  </div>
                )}

                <div className="space-y-1.5">
                  <Label htmlFor="quote-address-search">Pesquisar endereço de entrega</Label>
                  <GoogleAddressAutocomplete
                    id="quote-address-search"
                    placeholder="Digite a rua ou endereço e selecione uma sugestão"
                    value={addressSearch}
                    onValueChange={(value) => {
                      setAddressSearch(value);
                      clearResult();
                    }}
                    onAddressChange={(address) => {
                      setSelectedAddress(address);
                      setNumber(address?.number ?? '');
                      clearResult();
                    }}
                  />
                  <p className="text-xs text-muted-foreground">
                    Selecione uma sugestão da lista do Google para garantir a rota correta.
                  </p>
                </div>

                <div className="grid gap-4 sm:grid-cols-[140px_1fr]">
                  <div className="space-y-1.5">
                    <Label htmlFor="quote-address-number">Número (opcional)</Label>
                    <Input
                      id="quote-address-number"
                      placeholder="Ex.: 900"
                      value={number}
                      onChange={(event) => {
                        setNumber(event.target.value);
                        clearResult();
                      }}
                    />
                  </div>

                  <div className="space-y-1.5">
                    <Label htmlFor="quote-service-type">Modalidade</Label>
                    <Select
                      items={serviceTypeLabels}
                      value={selectedServiceTypeId}
                      onValueChange={(value) => {
                        setServiceTypeId(value ?? '');
                        clearResult();
                      }}
                    >
                      <SelectTrigger id="quote-service-type" className="w-full">
                        <SelectValue placeholder="Selecione" />
                      </SelectTrigger>
                      <SelectContent>
                        {serviceTypes.map((serviceType) => (
                          <SelectItem key={serviceType.id} value={serviceType.id}>
                            {serviceType.name}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                </div>

                <label className="flex cursor-pointer items-center gap-2 text-sm">
                  <Checkbox
                    checked={requiresReturn}
                    onCheckedChange={(checked) => {
                      setRequiresReturn(Boolean(checked));
                      clearResult();
                    }}
                  />
                  Exige retorno à coleta
                </label>

                {error && (
                  <div
                    role="alert"
                    className="flex items-start gap-2 rounded-xl border border-destructive/30 bg-destructive/5 p-3 text-sm text-destructive"
                  >
                    <AlertCircle className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
                    <span>{error}</span>
                  </div>
                )}

                <div className="flex flex-wrap items-center gap-2 pt-1">
                  <Button
                    type="submit"
                    className="flex-1 sm:flex-none"
                    disabled={!pickupAddress || !selectedServiceTypeId || quoteMutation.isPending}
                  >
                    {quoteMutation.isPending ? (
                      <>
                        <Loader2 className="mr-2 size-4 animate-spin" aria-hidden="true" />
                        Calculando...
                      </>
                    ) : (
                      <>
                        <Calculator className="mr-2 size-4" aria-hidden="true" />
                        Calcular cotação
                      </>
                    )}
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    onClick={handleReset}
                    disabled={quoteMutation.isPending}
                  >
                    <RotateCcw className="mr-2 size-4" aria-hidden="true" />
                    Limpar
                  </Button>
                </div>
              </form>
            )}
          </CardContent>
        </Card>

        <Card className="overflow-hidden">
          <CardHeader className="border-b border-portal/10 bg-gradient-to-r from-portal-soft/65 to-card">
            <CardTitle className="text-base">Resultado da simulação</CardTitle>
            <CardDescription>
              Consulta em tempo real — nenhum pedido será criado nesta tela.
            </CardDescription>
          </CardHeader>
          <CardContent className="pt-5">
            {!quote ? (
              <div className="flex flex-col items-center justify-center gap-2 rounded-xl border border-dashed border-border py-10 text-center">
                <Route className="size-8 text-muted-foreground/60" aria-hidden="true" />
                <p className="text-sm font-medium text-foreground">Nenhuma cotação calculada</p>
                <p className="max-w-xs text-xs text-muted-foreground">
                  Escolha um endereço de entrega ao lado e clique em{' '}
                  <span className="font-semibold text-foreground">Calcular cotação</span> para ver o
                  preço, distância e tempo estimado.
                </p>
              </div>
            ) : (
              <div className="space-y-4">
                <div className="rounded-xl border border-primary/25 bg-primary/5 p-4 text-center">
                  <p className="text-xs font-semibold tracking-wide text-muted-foreground uppercase">
                    Valor total estimado
                  </p>
                  <p
                    data-testid="quote-total-value"
                    className="mt-1 text-3xl font-bold tracking-tight text-foreground"
                  >
                    {formatarDinheiro(quote.totalValue)}
                  </p>
                  <p className="mt-1 text-xs text-muted-foreground">{quote.serviceTypeName}</p>
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div className="rounded-xl border border-border/80 bg-card/70 p-3">
                    <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
                      <Navigation className="size-3.5 text-primary" aria-hidden="true" />
                      Distância
                    </p>
                    <p className="mt-1 text-lg font-semibold text-foreground">
                      {formatDistance(quote.distanceKm)}
                    </p>
                  </div>
                  <div className="rounded-xl border border-border/80 bg-card/70 p-3">
                    <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
                      <Clock className="size-3.5 text-primary" aria-hidden="true" />
                      Tempo estimado
                    </p>
                    <p className="mt-1 text-lg font-semibold text-foreground">
                      {formatDuration(quote.durationMinutes)}
                    </p>
                  </div>
                </div>

                <dl className="space-y-2 rounded-xl border border-border/80 bg-card/60 p-3 text-sm">
                  <div className="flex items-center justify-between gap-2">
                    <dt className="text-muted-foreground">Subtotal da corrida</dt>
                    <dd className="font-medium text-foreground">
                      {formatarDinheiro(quote.subtotal)}
                    </dd>
                  </div>
                  {quote.chargeableDistanceKm > 0 && (
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <dt className="text-muted-foreground">
                        Excedente além da franquia ({formatDistance(quote.chargeableDistanceKm)})
                      </dt>
                      <dd className="font-medium text-foreground">
                        {formatarDinheiro(quote.distanceFee)}
                      </dd>
                    </div>
                  )}
                  {quote.returnValue !== null && quote.returnValue > 0 && (
                    <div className="flex items-center justify-between gap-2">
                      <dt className="text-muted-foreground">Retorno à coleta</dt>
                      <dd className="font-medium text-foreground">
                        {formatarDinheiro(quote.returnValue)}
                      </dd>
                    </div>
                  )}
                  {quote.surchargeValue !== null && quote.surchargeValue > 0 && (
                    <div className="flex items-center justify-between gap-2">
                      <dt className="text-muted-foreground">
                        {quote.surchargeLabel
                          ? `Taxa adicional (${quote.surchargeLabel})`
                          : 'Taxa adicional'}
                      </dt>
                      <dd className="font-medium text-foreground">
                        {formatarDinheiro(quote.surchargeValue)}
                      </dd>
                    </div>
                  )}
                  <div className="flex items-center justify-between gap-2 border-t border-border/80 pt-2 font-semibold">
                    <dt>Total</dt>
                    <dd>{formatarDinheiro(quote.totalValue)}</dd>
                  </div>
                </dl>

                <div className="space-y-1.5 rounded-xl border border-border/80 bg-muted/30 p-3 text-xs text-muted-foreground">
                  <p>
                    <span className="font-semibold text-foreground">Coleta:</span>{' '}
                    {quote.pickupAddress}
                  </p>
                  <p>
                    <span className="font-semibold text-foreground">Destino:</span>{' '}
                    {quote.destinationAddress}
                  </p>
                  <p>
                    <span className="font-semibold text-foreground">Consultado em:</span>{' '}
                    {formatarDataHora(quote.quotedAt)}
                  </p>
                </div>

                <div className="flex items-start gap-2 rounded-xl border border-portal/15 bg-portal-soft/35 p-3 text-xs text-muted-foreground">
                  <Info className="mt-0.5 size-3.5 shrink-0 text-primary" aria-hidden="true" />
                  <span>
                    Esta simulação não cria pedido nem chama entregador. O valor final de uma
                    entrega real pode variar caso mude o endereço, a modalidade ou a taxa adicional
                    vigente no momento do envio.
                  </span>
                </div>
              </div>
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
