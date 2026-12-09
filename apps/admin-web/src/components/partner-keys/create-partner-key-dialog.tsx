'use client';

import { useState, type FormEvent } from 'react';
import { ApiError } from '@motoboycity/api-client';
import type {
  AdminCompanyListItem,
  CreatePartnerApiKeyResult,
  PartnerApiScope,
  ServiceTypeItem,
} from '@motoboycity/types';
import type { CreatePartnerApiKeyPayload } from '@motoboycity/validation';
import { Plus } from 'lucide-react';
import { ActionFeedback } from '@/components/ui/action-feedback';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { PendingButtonLabel } from '@/components/ui/pending-button-label';
import {
  buildCreatePartnerKeyPayload,
  DEFAULT_PARTNER_KEY_SCOPES,
  PARTNER_API_SCOPE_LIST,
  PARTNER_COMPANY_STATUS_LABEL,
  PARTNER_SCOPE_META,
  PARTNER_SYSTEM_SUGGESTIONS,
} from '@/lib/partner-api-keys';

export interface CreatePartnerKeyDialogProps {
  company: Pick<AdminCompanyListItem, 'id' | 'tradeName' | 'status'>;
  serviceTypes: readonly ServiceTypeItem[];
  onCreate: (payload: CreatePartnerApiKeyPayload) => Promise<CreatePartnerApiKeyResult>;
  onCreated: (result: CreatePartnerApiKeyResult) => void;
  disabled?: boolean;
}

const SELECT_CLASS_NAME =
  'h-9 w-full min-w-0 rounded-lg border border-input bg-card/90 px-3 py-1 text-sm shadow-[0_1px_2px_rgba(16,37,47,0.04)] transition-[border-color,box-shadow,background-color] outline-none focus-visible:border-ring focus-visible:bg-card focus-visible:ring-3 focus-visible:ring-ring/15 disabled:pointer-events-none disabled:cursor-not-allowed disabled:bg-input/50 disabled:opacity-50';

export function CreatePartnerKeyDialog({
  company,
  serviceTypes,
  onCreate,
  onCreated,
  disabled = false,
}: CreatePartnerKeyDialogProps) {
  const [open, setOpen] = useState(false);
  const [name, setName] = useState('');
  const [partnerSystem, setPartnerSystem] = useState('');
  const [scopes, setScopes] = useState<PartnerApiScope[]>([...DEFAULT_PARTNER_KEY_SCOPES]);
  const [defaultServiceTypeId, setDefaultServiceTypeId] = useState('');
  const [rateLimitPerMinute, setRateLimitPerMinute] = useState('');
  const [expiresAt, setExpiresAt] = useState('');
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  const activeServiceTypes = serviceTypes.filter((serviceType) => serviceType.active);

  function resetForm() {
    setName('');
    setPartnerSystem('');
    setScopes([...DEFAULT_PARTNER_KEY_SCOPES]);
    setDefaultServiceTypeId('');
    setRateLimitPerMinute('');
    setExpiresAt('');
    setFieldErrors({});
    setSubmitError(null);
  }

  function handleOpenChange(nextOpen: boolean) {
    if (!nextOpen && pending) return;
    setOpen(nextOpen);
    if (!nextOpen) {
      resetForm();
    }
  }

  function toggleScope(scope: PartnerApiScope, checked: boolean) {
    setScopes((current) => {
      if (checked) {
        return current.includes(scope) ? current : [...current, scope];
      }
      return current.filter((item) => item !== scope);
    });
    setFieldErrors((current) => {
      if (!current['scopes']) return current;
      const next = { ...current };
      delete next['scopes'];
      return next;
    });
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;

    const validation = buildCreatePartnerKeyPayload({
      name,
      partnerSystem,
      scopes,
      defaultServiceTypeId: defaultServiceTypeId || null,
      rateLimitPerMinute: rateLimitPerMinute || null,
      expiresAt: expiresAt || null,
    });

    if (!validation.ok) {
      setFieldErrors(validation.fieldErrors);
      setSubmitError(validation.message);
      return;
    }

    setFieldErrors({});
    setSubmitError(null);
    setPending(true);

    try {
      const created = await onCreate(validation.data);
      resetForm();
      setOpen(false);
      onCreated(created);
    } catch (error) {
      setSubmitError(
        error instanceof ApiError ? error.message : 'Não foi possível criar a chave de API.',
      );
    } finally {
      setPending(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogTrigger render={<Button size="sm" disabled={disabled} />}>
        <Plus className="size-4" aria-hidden="true" />
        Nova chave de API
      </DialogTrigger>

      <DialogContent className="sm:max-w-2xl" closeDisabled={pending}>
        <DialogHeader>
          <DialogTitle>Nova chave da Partner API</DialogTitle>
          <DialogDescription>
            Emita uma credencial de integração para <strong>{company.tradeName}</strong>. O
            segredo será exibido uma única vez após a criação.
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={(event) => void handleSubmit(event)} className="flex min-h-0 flex-1 flex-col">
          <DialogBody className="space-y-4">
            {company.status !== 'ACTIVE' && (
              <ActionFeedback tone="info" compact>
                Esta empresa está com status{' '}
                <strong>{PARTNER_COMPANY_STATUS_LABEL[company.status]}</strong>. A emissão da chave
                é permitida, mas chamadas operacionais na Partner API exigem empresa ativa.
              </ActionFeedback>
            )}

            <div className="space-y-1.5">
              <Label htmlFor="partner-key-name">Nome da chave</Label>
              <Input
                id="partner-key-name"
                value={name}
                onChange={(event) => setName(event.target.value)}
                placeholder="Ex.: Integração InovaFarma Loja Centro"
                disabled={pending}
                aria-invalid={Boolean(fieldErrors['name'])}
              />
              {fieldErrors['name'] && (
                <p className="text-xs text-destructive">{fieldErrors['name']}</p>
              )}
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="partner-key-system">Sistema parceiro</Label>
              <Input
                id="partner-key-system"
                value={partnerSystem}
                onChange={(event) => setPartnerSystem(event.target.value)}
                placeholder="Ex.: INOVAFARMA ou GENERIC"
                disabled={pending}
                aria-invalid={Boolean(fieldErrors['partnerSystem'])}
              />
              <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                <span className="text-xs text-muted-foreground">Sugestões:</span>
                {PARTNER_SYSTEM_SUGGESTIONS.map((suggestion) => (
                  <Button
                    key={suggestion}
                    type="button"
                    size="xs"
                    variant="outline"
                    disabled={pending}
                    onClick={() => setPartnerSystem(suggestion)}
                  >
                    {suggestion}
                  </Button>
                ))}
              </div>
              {fieldErrors['partnerSystem'] && (
                <p className="text-xs text-destructive">{fieldErrors['partnerSystem']}</p>
              )}
            </div>

            <div className="space-y-2">
              <Label>Escopos permitidos</Label>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                {PARTNER_API_SCOPE_LIST.map((scope) => {
                  const meta = PARTNER_SCOPE_META[scope];
                  const isChecked = scopes.includes(scope);
                  return (
                    <label
                      key={scope}
                      className="flex cursor-pointer items-start gap-2.5 rounded-xl border border-border/80 bg-card/70 p-3 transition-colors hover:border-primary/30 hover:bg-admin-soft/35"
                    >
                      <Checkbox
                        checked={isChecked}
                        disabled={pending}
                        onCheckedChange={(checked) => toggleScope(scope, Boolean(checked))}
                        className="mt-0.5"
                      />
                      <span className="min-w-0 flex-1 space-y-0.5">
                        <span className="flex flex-wrap items-center gap-1.5 text-sm font-medium text-foreground">
                          {meta.label}
                          {meta.reserved && <Badge variant="secondary">Reservado</Badge>}
                        </span>
                        <span className="block text-xs text-muted-foreground">
                          {meta.description}
                        </span>
                      </span>
                    </label>
                  );
                })}
              </div>
              {fieldErrors['scopes'] && (
                <p className="text-xs text-destructive">{fieldErrors['scopes']}</p>
              )}
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="partner-key-service-type">Modalidade padrão (opcional)</Label>
                <select
                  id="partner-key-service-type"
                  value={defaultServiceTypeId}
                  onChange={(event) => setDefaultServiceTypeId(event.target.value)}
                  disabled={pending}
                  className={SELECT_CLASS_NAME}
                >
                  <option value="">Nenhuma (definida em cada requisição)</option>
                  {activeServiceTypes.map((serviceType) => (
                    <option key={serviceType.id} value={serviceType.id}>
                      {serviceType.name}
                    </option>
                  ))}
                </select>
                {fieldErrors['defaultServiceTypeId'] && (
                  <p className="text-xs text-destructive">{fieldErrors['defaultServiceTypeId']}</p>
                )}
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="partner-key-rate-limit">Limite por minuto (opcional)</Label>
                <Input
                  id="partner-key-rate-limit"
                  type="number"
                  min={1}
                  max={1000}
                  step={1}
                  value={rateLimitPerMinute}
                  onChange={(event) => setRateLimitPerMinute(event.target.value)}
                  placeholder="60 (padrão)"
                  disabled={pending}
                  aria-invalid={Boolean(fieldErrors['rateLimitPerMinute'])}
                />
                {fieldErrors['rateLimitPerMinute'] && (
                  <p className="text-xs text-destructive">{fieldErrors['rateLimitPerMinute']}</p>
                )}
              </div>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="partner-key-expires-at">Expiração (opcional)</Label>
              <Input
                id="partner-key-expires-at"
                type="datetime-local"
                value={expiresAt}
                onChange={(event) => setExpiresAt(event.target.value)}
                disabled={pending}
                aria-invalid={Boolean(fieldErrors['expiresAt'])}
              />
              {fieldErrors['expiresAt'] && (
                <p className="text-xs text-destructive">{fieldErrors['expiresAt']}</p>
              )}
            </div>

            {submitError && (
              <ActionFeedback tone="error" title="Não foi possível criar a chave">
                {submitError}
              </ActionFeedback>
            )}
          </DialogBody>

          <DialogFooter className="flex justify-end gap-2">
            <Button
              type="button"
              variant="outline"
              onClick={() => handleOpenChange(false)}
              disabled={pending}
            >
              Cancelar
            </Button>
            <Button type="submit" disabled={pending}>
              <PendingButtonLabel pending={pending} pendingLabel="Criando chave...">
                Criar chave
              </PendingButtonLabel>
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
