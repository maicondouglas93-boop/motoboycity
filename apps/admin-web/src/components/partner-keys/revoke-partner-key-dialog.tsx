'use client';

import { useState, type FormEvent } from 'react';
import { ApiError } from '@motoboycity/api-client';
import type { PartnerApiKeyItem } from '@motoboycity/types';
import type { RevokePartnerApiKeyPayload } from '@motoboycity/validation';
import { Ban } from 'lucide-react';
import { ActionFeedback } from '@/components/ui/action-feedback';
import { Button } from '@/components/ui/button';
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
import { buildRevokePartnerKeyPayload } from '@/lib/partner-api-keys';

export interface RevokePartnerKeyDialogProps {
  companyTradeName: string;
  apiKeyItem: PartnerApiKeyItem;
  onRevoke: (keyId: string, payload: RevokePartnerApiKeyPayload) => Promise<PartnerApiKeyItem>;
  onRevoked?: (updated: PartnerApiKeyItem) => void;
  disabled?: boolean;
}

export function RevokePartnerKeyDialog({
  companyTradeName,
  apiKeyItem,
  onRevoke,
  onRevoked,
  disabled = false,
}: RevokePartnerKeyDialogProps) {
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState('');
  const [fieldError, setFieldError] = useState<string | null>(null);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  if (apiKeyItem.status !== 'ACTIVE') return null;

  function resetForm() {
    setReason('');
    setFieldError(null);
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

    const validation = buildRevokePartnerKeyPayload({ reason });
    if (!validation.ok) {
      setFieldError(validation.fieldErrors['reason'] ?? validation.message);
      setSubmitError(validation.message);
      return;
    }

    setFieldError(null);
    setSubmitError(null);
    setPending(true);

    try {
      const updated = await onRevoke(apiKeyItem.id, validation.data);
      resetForm();
      setOpen(false);
      onRevoked?.(updated);
    } catch (error) {
      setSubmitError(
        error instanceof ApiError ? error.message : 'Não foi possível revogar a chave de API.',
      );
    } finally {
      setPending(false);
    }
  }

  const inputId = `revoke-partner-key-reason-${apiKeyItem.id}`;

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogTrigger render={<Button type="button" variant="destructive" size="sm" disabled={disabled} />}>
        <Ban className="size-3.5" aria-hidden="true" />
        Revogar
      </DialogTrigger>

      <DialogContent className="sm:max-w-lg" closeDisabled={pending}>
        <DialogHeader>
          <DialogTitle>Revogar chave de API</DialogTitle>
          <DialogDescription>
            Chave <strong>{apiKeyItem.name}</strong> (
            <code className="font-mono text-xs">{apiKeyItem.keyPrefix}</code>) de{' '}
            <strong>{companyTradeName}</strong>.
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={(event) => void handleSubmit(event)} className="flex min-h-0 flex-1 flex-col">
          <DialogBody className="space-y-4">
            <ActionFeedback tone="warning" title="Ação irreversível">
              A revogação tem efeito imediato, bloqueia futuras chamadas usando esta credencial
              com resposta 401 e não pode ser desfeita.
            </ActionFeedback>

            <div className="space-y-1.5">
              <Label htmlFor={inputId}>Motivo da revogação</Label>
              <Input
                id={inputId}
                value={reason}
                onChange={(event) => {
                  setReason(event.target.value);
                  setFieldError(null);
                }}
                placeholder="Ex.: Credencial substituída ou suspeita de exposição"
                disabled={pending}
                aria-invalid={Boolean(fieldError)}
              />
              {fieldError && <p className="text-xs text-destructive">{fieldError}</p>}
            </div>

            {submitError && (
              <ActionFeedback tone="error" title="Não foi possível revogar a chave">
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
            <Button type="submit" variant="destructive" disabled={pending}>
              <PendingButtonLabel pending={pending} pendingLabel="Revogando...">
                Confirmar revogação
              </PendingButtonLabel>
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
