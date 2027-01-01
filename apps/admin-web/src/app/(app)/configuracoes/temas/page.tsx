'use client';

import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  AlertCircle,
  CalendarDays,
  CheckCircle2,
  EyeOff,
  LoaderCircle,
  RotateCcw,
  Save,
  Sparkles,
} from 'lucide-react';
import type { SeasonalHolidayTheme, SeasonalThemeSetting } from '@motoboycity/types';
import {
  SEASONAL_HOLIDAY_METADATA,
  SEASONAL_HOLIDAY_THEMES,
  getActiveSeasonalHolidayWindow,
  getNextSeasonalHoliday,
  getSaoPauloDateParts,
  getSeasonalHolidayWindows,
  resolveActiveSeasonalHoliday,
} from '@motoboycity/validation';
import { ApiError } from '@motoboycity/api-client';
import { CabecalhoDeConfiguracao } from '@/components/settings/estado-da-configuracao';
import { SeasonalThemePreview } from '@/components/settings/seasonal-theme-preview';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { QueryState } from '@/components/ui/query-state';
import { adminPlatformSettingsApi } from '@/lib/api-client';
import { session } from '@/lib/session';

function formatIsoToBr(iso: string): string {
  const [year, month, day] = iso.split('-');
  if (!year || !month || !day) return iso;
  return `${day}/${month}/${year}`;
}

function formatIsoToBrShort(iso: string): string {
  const [, month, day] = iso.split('-');
  if (!month || !day) return iso;
  return `${day}/${month}`;
}

export default function SeasonalThemesSettingsPage() {
  const token = session.getToken();
  const queryClient = useQueryClient();

  const settingsQuery = useQuery({
    queryKey: ['admin', 'platform-settings'],
    queryFn: () => adminPlatformSettingsApi.get(token as string),
    enabled: Boolean(token),
  });

  const [draftTheme, setDraftTheme] = useState<SeasonalThemeSetting | null>(null);
  const [draftAnimations, setDraftAnimations] = useState<boolean | null>(null);
  const [draftMessage, setDraftMessage] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ kind: 'success' | 'error'; text: string } | null>(
    null,
  );

  const settings = settingsQuery.data;
  const savedTheme: SeasonalThemeSetting = settings?.companyHomeTheme ?? 'AUTO';
  const savedAnimations = settings?.companyHomeThemeAnimations ?? true;
  const savedMessage = settings?.companyHomeThemeMessage ?? '';

  const selectedTheme = draftTheme ?? savedTheme;
  const animationsEnabled = draftAnimations ?? savedAnimations;
  const customMessage = draftMessage ?? savedMessage;

  const hasChanges =
    selectedTheme !== savedTheme ||
    animationsEnabled !== savedAnimations ||
    customMessage.trim() !== savedMessage.trim();

  const now = new Date();
  const currentYear = getSaoPauloDateParts(now).year;
  const windows = getSeasonalHolidayWindows(currentYear);
  const periodByHoliday = new Map<SeasonalHolidayTheme, string>();
  const deactivatesByHoliday = new Map<SeasonalHolidayTheme, string>();
  for (const window of windows) {
    if (!periodByHoliday.has(window.theme)) {
      periodByHoliday.set(window.theme, window.label);
      deactivatesByHoliday.set(window.theme, window.deactivatesOn);
    }
  }
  const activeWindow = getActiveSeasonalHolidayWindow(now);
  const activeAutoToday = activeWindow?.theme ?? null;
  const nextHoliday = getNextSeasonalHoliday(now);

  const previewHoliday: SeasonalHolidayTheme | null =
    selectedTheme === 'NONE'
      ? null
      : selectedTheme === 'AUTO'
        ? (activeAutoToday ?? nextHoliday?.theme ?? null)
        : selectedTheme;

  const previewNote =
    selectedTheme === 'AUTO'
      ? activeWindow
        ? `No modo automático, hoje (${currentYear}) o feriado ativo é ${SEASONAL_HOLIDAY_METADATA[activeWindow.theme].name} — desativa automaticamente em ${formatIsoToBr(activeWindow.deactivatesOn)} às 00h (horário de Brasília).`
        : nextHoliday
          ? `Hoje está desativado automaticamente (fora de datas comemorativas). Prévia do próximo feriado: ${SEASONAL_HOLIDAY_METADATA[nextHoliday.theme].name} (ativa em ${formatIsoToBr(nextHoliday.startsOn)} e desativa em ${formatIsoToBr(nextHoliday.deactivatesOn)}).`
          : null
      : null;

  const updateMutation = useMutation({
    mutationFn: () =>
      adminPlatformSettingsApi.update(token as string, {
        companyHomeTheme: selectedTheme,
        companyHomeThemeAnimations: animationsEnabled,
        companyHomeThemeMessage: customMessage.trim() === '' ? null : customMessage.trim(),
      }),
    onSuccess: (updated) => {
      queryClient.setQueryData(['admin', 'platform-settings'], updated);
      setDraftTheme(null);
      setDraftAnimations(null);
      setDraftMessage(null);
      setFeedback({
        kind: 'success',
        text: 'Tema salvo e aplicado em tempo real na Home das empresas.',
      });
    },
    onError: (error) => {
      setFeedback({
        kind: 'error',
        text:
          error instanceof ApiError
            ? error.message
            : 'Não foi possível salvar o tema agora. Tente novamente.',
      });
    },
  });

  const savedActiveToday = resolveActiveSeasonalHoliday(savedTheme, now);
  const situacao =
    settings === undefined
      ? null
      : savedTheme === 'NONE'
        ? { estado: 'desligado' as const, texto: 'Sem enfeites ativos na Home' }
        : savedTheme === 'AUTO'
          ? {
              estado: 'definido' as const,
              texto: savedActiveToday
                ? `Automático · ativo: ${SEASONAL_HOLIDAY_METADATA[savedActiveToday].name}`
                : 'Automático · fora de data (desativado)',
            }
          : {
              estado: 'definido' as const,
              texto: `Ativo na Home: ${SEASONAL_HOLIDAY_METADATA[savedTheme].name}`,
            };

  function restoreSaved() {
    setDraftTheme(null);
    setDraftAnimations(null);
    setDraftMessage(null);
    setFeedback(null);
  }

  return (
    <div className="space-y-6">
      <CabecalhoDeConfiguracao
        icon={Sparkles}
        tom="alertas"
        titulo="Temas e feriados da Home"
        descricao="Ative enfeites e animações temáticas para os principais feriados do Brasil na página inicial das empresas, com troca em tempo real."
        situacao={situacao}
      />

      {settingsQuery.isLoading && (
        <QueryState compact kind="loading" title="Carregando configurações de tema..." />
      )}
      {settingsQuery.isError && (
        <QueryState
          compact
          kind="error"
          title="Não foi possível carregar o tema atual"
          description="Verifique sua conexão e tente novamente."
          onAction={() => void settingsQuery.refetch()}
        />
      )}

      {settings && (
        <div className="space-y-6">
          <Card>
            <CardHeader>
              <CardTitle className="text-base">Prévia na Home das empresas</CardTitle>
              <CardDescription>
                Veja como o banner e os enfeites aparecem para as empresas antes de salvar.
              </CardDescription>
            </CardHeader>
            <CardContent>
              <SeasonalThemePreview
                holiday={previewHoliday}
                animationsEnabled={animationsEnabled}
                customMessage={customMessage.trim() || null}
                note={previewNote}
              />
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="text-base">Modo de ativação</CardTitle>
              <CardDescription>
                Escolha desligar, deixar no calendário automático do Brasil ou fixar um feriado.
              </CardDescription>
            </CardHeader>
            <CardContent className="grid gap-3 sm:grid-cols-2">
              <button
                type="button"
                onClick={() => {
                  setDraftTheme('NONE');
                  setFeedback(null);
                }}
                aria-pressed={selectedTheme === 'NONE'}
                className={`flex items-start gap-3 rounded-xl border p-4 text-left transition-colors ${
                  selectedTheme === 'NONE'
                    ? 'border-primary bg-primary/5 ring-1 ring-primary'
                    : 'border-border hover:bg-muted/40'
                }`}
              >
                <span className="flex size-10 shrink-0 items-center justify-center rounded-lg bg-muted text-muted-foreground">
                  <EyeOff className="size-5" aria-hidden="true" />
                </span>
                <span className="min-w-0">
                  <span className="block font-semibold text-admin-deep">Desligado</span>
                  <span className="mt-0.5 block text-xs leading-5 text-muted-foreground">
                    Mantém a Home das empresas limpa, sem banner nem animações.
                  </span>
                </span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setDraftTheme('AUTO');
                  setFeedback(null);
                }}
                aria-pressed={selectedTheme === 'AUTO'}
                className={`flex items-start gap-3 rounded-xl border p-4 text-left transition-colors ${
                  selectedTheme === 'AUTO'
                    ? 'border-primary bg-primary/5 ring-1 ring-primary'
                    : 'border-border hover:bg-muted/40'
                }`}
              >
                <span className="flex size-10 shrink-0 items-center justify-center rounded-lg bg-admin-soft text-admin-deep">
                  <CalendarDays className="size-5" aria-hidden="true" />
                </span>
                <span className="min-w-0">
                  <span className="flex flex-wrap items-center gap-2 font-semibold text-admin-deep">
                    Automático (Brasil)
                    <Badge variant="secondary">Recomendado</Badge>
                  </span>
                  <span className="mt-0.5 block text-xs leading-5 text-muted-foreground">
                    {activeWindow
                      ? `Ativo hoje: ${SEASONAL_HOLIDAY_METADATA[activeWindow.theme].name}. Desativa sozinho em ${formatIsoToBr(activeWindow.deactivatesOn)} às 00h.`
                      : nextHoliday
                        ? `Desativado fora das datas. Próximo: ${SEASONAL_HOLIDAY_METADATA[nextHoliday.theme].name} (${formatIsoToBr(nextHoliday.startsOn)} até desativar em ${formatIsoToBr(nextHoliday.deactivatesOn)}).`
                        : 'Ativa e desativa automaticamente nas datas comemorativas do ano.'}
                  </span>
                </span>
              </button>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="text-base">Feriados brasileiros ({currentYear})</CardTitle>
              <CardDescription>
                Clique em qualquer data abaixo para ativar imediatamente na Home das empresas, mesmo
                fora do período automático.
              </CardDescription>
            </CardHeader>
            <CardContent className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {SEASONAL_HOLIDAY_THEMES.map((holiday) => {
                const meta = SEASONAL_HOLIDAY_METADATA[holiday];
                const selected = selectedTheme === holiday;
                const isToday = activeAutoToday === holiday;
                const period = periodByHoliday.get(holiday) ?? '';
                const deactivatesOn = deactivatesByHoliday.get(holiday);

                return (
                  <button
                    key={holiday}
                    type="button"
                    onClick={() => {
                      setDraftTheme(holiday);
                      setFeedback(null);
                    }}
                    aria-pressed={selected}
                    className={`relative overflow-hidden rounded-xl border p-4 text-left transition-colors ${
                      selected
                        ? 'border-primary bg-primary/5 ring-1 ring-primary'
                        : 'border-border hover:bg-muted/40'
                    }`}
                  >
                    <span
                      aria-hidden="true"
                      className="absolute inset-x-0 top-0 h-1"
                      style={{
                        background: `linear-gradient(90deg, ${meta.accentHex}, ${meta.secondaryHex})`,
                      }}
                    />
                    <div className="flex items-start justify-between gap-2 pt-1">
                      <span className="font-semibold text-admin-deep">{meta.name}</span>
                      {isToday && <Badge variant="secondary">Hoje</Badge>}
                    </div>
                    <p className="mt-1 text-xs leading-5 text-muted-foreground">
                      {meta.shortDescription}
                    </p>
                    <p className="mt-2 text-[11px] font-medium text-admin-deep/80">
                      Período automático: {period}
                      {deactivatesOn ? ` · desativa em ${formatIsoToBrShort(deactivatesOn)}` : ''}
                    </p>
                  </button>
                );
              })}
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="text-base">Animações e mensagem</CardTitle>
              <CardDescription>
                Ajuste se deseja manter partículas animadas e personalize a saudação exibida.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <label className="flex items-start gap-2.5 text-sm">
                <Checkbox
                  className="mt-0.5"
                  checked={animationsEnabled}
                  onCheckedChange={(value) => {
                    setDraftAnimations(value === true);
                    setFeedback(null);
                  }}
                />
                <span>
                  <span className="font-medium text-admin-deep">Ativar animações suaves</span>
                  <span className="block text-xs text-muted-foreground">
                    Quando desligado, a Home mantém o banner e as guirlandas estáticas. Cada empresa
                    também pode pausar as animações localmente.
                  </span>
                </span>
              </label>

              <div className="space-y-2">
                <Label htmlFor="companyHomeThemeMessage">Mensagem personalizada (opcional)</Label>
                <div className="flex flex-col gap-2 sm:flex-row">
                  <Input
                    id="companyHomeThemeMessage"
                    maxLength={160}
                    value={customMessage}
                    onChange={(event) => {
                      setDraftMessage(event.target.value);
                      setFeedback(null);
                    }}
                    placeholder="Deixe em branco para usar a saudação padrão do feriado."
                  />
                  <Button
                    type="button"
                    variant="outline"
                    disabled={customMessage.length === 0}
                    onClick={() => {
                      setDraftMessage('');
                      setFeedback(null);
                    }}
                  >
                    Usar padrão
                  </Button>
                </div>
                <p className="text-xs text-muted-foreground">{customMessage.length}/160 caracteres</p>
              </div>
            </CardContent>
          </Card>

          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-card p-4">
            <div className="min-w-0 text-sm">
              {feedback?.kind === 'error' ? (
                <p role="alert" className="flex items-center gap-2 text-destructive">
                  <AlertCircle className="size-4 shrink-0" aria-hidden="true" />
                  {feedback.text}
                </p>
              ) : feedback?.kind === 'success' ? (
                <p role="status" className="flex items-center gap-2 text-emerald-700">
                  <CheckCircle2 className="size-4 shrink-0" aria-hidden="true" />
                  {feedback.text}
                </p>
              ) : (
                <p className="text-xs text-muted-foreground">
                  {hasChanges
                    ? 'Há alterações não salvas.'
                    : 'Alterações são aplicadas na hora em todas as telas abertas das empresas.'}
                </p>
              )}
            </div>

            <div className="flex items-center gap-2">
              <Button
                type="button"
                variant="outline"
                onClick={restoreSaved}
                disabled={!hasChanges || updateMutation.isPending}
              >
                <RotateCcw data-icon="inline-start" aria-hidden="true" />
                Restaurar
              </Button>
              <Button
                type="button"
                onClick={() => updateMutation.mutate()}
                disabled={!hasChanges || updateMutation.isPending}
              >
                {updateMutation.isPending ? (
                  <LoaderCircle className="animate-spin" data-icon="inline-start" aria-hidden="true" />
                ) : (
                  <Save data-icon="inline-start" aria-hidden="true" />
                )}
                {updateMutation.isPending ? 'Salvando...' : 'Salvar tema'}
              </Button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
