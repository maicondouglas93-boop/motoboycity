'use client';

import { useState, type FormEvent } from 'react';
import { ApiError } from '@motoboycity/api-client';
import type { PartnerApiKeyItem, RotatePartnerApiKeyResult } from '@motoboycity/types';
import type { RotatePartnerApiKeyPayload } from '@motoboycity/validation';
import { RefreshCw } from 'lucide-react';
import { ActionFeedback } from '@/components/ui/action-feedback';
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
import { buildRotatePartnerKeyPayload } from '@/lib/partner-api-keys';

export interface RotatePartnerKeyDialogProps {
  companyTradeName: string;
  apiKeyItem: PartnerApiKeyItem;
  onRotate: (
    keyId: string,
    payload: RotatePartnerApiKeyPayload,
  ) => Promise<RotatePartnerApiKeyResult>;
  onRotated: (result: RotatePartnerApiKeyResult) => void;
  disabled?: boolean;
}

export function RotatePartnerKeyDialog({
  companyTradeName,
  apiKeyItem,
  onRotate,
  onRotated,
  disabled = false,
}: RotatePartnerKeyDialogProps) {
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState('');
  const [expiresAt, setExpiresAt] = useState('');
  const [clearExpiration, setClearExpiration] = useState(false);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  if (apiKeyItem.status !== 'ACTIVE') return null;

  function resetForm() {
    setReason('');
    setExpiresAt('');
    setClearExpiration(false);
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

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;

    const validation = buildRotatePartnerKeyPayload({
      reason,
      expiresAt,
      clearExpiration,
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
      const rotated = await onRotate(apiKeyItem.id, validation.data);
      resetForm();
      setOpen(false);
      onRotated(rotated);
    } catch (error) {
      setSubmitError(
        error instanceof ApiError ? error.message : 'Não foi possível rotacionar a chave de API.',
      );
    } finally {
      setPending(false);
    }
  }

  const reasonInputId = `rotate-partner-key-reason-${apiKeyItem.id}`;
  const expiresInputId = `rotate-partner-key-expires-${apiKeyItem.id}`;

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogTrigger render={<Button type="button" variant="outline" size="sm" disabled={disabled} />}>
        <RefreshCw className="size-3.5" aria-hidden="true" />
        Rotacionar
      </DialogTrigger>

      <DialogContent className="sm:max-w-lg" closeDisabled={pending}>
        <DialogHeader>
          <DialogTitle>Rotacionar chave de API</DialogTitle>
          <DialogDescription>
            Substituir <strong>{apiKeyItem.name}</strong> (
            <code className="font-mono text-xs">{apiKeyItem.keyPrefix}</code>) de{' '}
            <strong>{companyTradeName}</strong>.
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={(event) => void handleSubmit(event)} className="flex min-h-0 flex-1 flex-col">
          <DialogBody className="space-y-4">
            <ActionFeedback tone="warning" title="Substituição imediata">
              A chave atual ({apiKeyItem.keyPrefix}) será revogada atomicamente e substituída por
              uma nova credencial com os mesmos escopos, sistema parceiro, modalidade padrão e
              limite por minuto. A nova chave completa será exibida uma única vez após confirmar.
            </ActionFeedback>

            <div className="space-y-1.5">
              <Label htmlFor={reasonInputId}>Motivo da rotação (opcional)</Label>
              <Input
                id={reasonInputId}
                value={reason}
                onChange={(event) => {
                  setReason(event.target.value);
                  setFieldErrors((current) => {
                    if (!current['reason']) return current;
                    const next = { ...current };
                    delete next['reason'];
                    return next;
                  });
                }}
                placeholder="Ex.: Rotação periódica de segurança"
                disabled={pending}
                aria-invalid={Boolean(fieldErrors['reason'])}
              />
              {fieldErrors['reason'] && (
                <p className="text-xs text-destructive">{fieldErrors['reason']}</p>
              )}
            </div>

            <div className="space-y-1.5">
              <Label htmlFor={expiresInputId}>Nova data de expiração (opcional)</Label>
              <Input
                id={expiresInputId}
                type="datetime-local"
                value={expiresAt}
                onChange={(event) => {
                  setExpiresAt(event.target.value);
                  setFieldErrors((current) => {
                    if (!current['expiresAt']) return current;
                    const next = { ...current };
                    delete next['expiresAt'];
                    return next;
                  });
                }}
                disabled={pending || clearExpiration}
                aria-invalid={Boolean(fieldErrors['expiresAt'])}
              />
              {fieldErrors['expiresAt'] && (
                <p className="text-xs text-destructive">{fieldErrors['expiresAt']}</p>
              )}
            </div>

            {apiKeyItem.expiresAt && (
              <label className="flex cursor-pointer items-center gap-2.5 rounded-xl border border-border/80 bg-card/70 p-3 text-sm">
                <Checkbox
                  checked={clearExpiration}
                  disabled={pending}
                  onCheckedChange={(checked) => {
                    const shouldClear = Boolean(checked);
                    setClearExpiration(shouldClear);
                    if (shouldClear) {
                      setExpiresAt('');
                    }
                  }}
                />
                <span>Remover expiração (chave sem vencimento)</span>
              </label>
            )}

            {submitError && (
              <ActionFeedback tone="error" title="Não foi possível rotacionar a chave">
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
              <PendingButtonLabel pending={pending} pendingLabel="Rotacionando...">
                Confirmar rotação
              </PendingButtonLabel>
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
