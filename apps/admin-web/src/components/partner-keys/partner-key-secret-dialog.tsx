'use client';

import { useState } from 'react';
import { Check, Copy, KeyRound } from 'lucide-react';
import type { PartnerApiKeyItem } from '@motoboycity/types';
import { ActionFeedback } from '@/components/ui/action-feedback';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import {
  formatPartnerKeyDateTime,
  formatPartnerScopeLabel,
} from '@/lib/partner-api-keys';

export interface IssuedPartnerKeySecret {
  kind: 'created' | 'rotated';
  companyTradeName: string;
  key: PartnerApiKeyItem;
  apiKey: string;
}

export interface PartnerKeySecretDialogProps {
  issuedKey: IssuedPartnerKeySecret | null;
  onClose: () => void;
}

/**
 * Modal de exibição única para a credencial completa da Partner API.
 * O segredo só existe em memória enquanto o diálogo permanecer aberto.
 */
export function PartnerKeySecretDialog({ issuedKey, onClose }: PartnerKeySecretDialogProps) {
  const [copyFeedback, setCopyFeedback] = useState<{
    keyId: string;
    status: 'copied' | 'error';
  } | null>(null);

  if (!issuedKey) return null;

  const copyState =
    copyFeedback?.keyId === issuedKey.key.id ? copyFeedback.status : 'idle';
  const isRotated = issuedKey.kind === 'rotated';

  async function handleCopy() {
    if (!issuedKey) return;
    if (typeof navigator === 'undefined' || !navigator.clipboard?.writeText) {
      setCopyFeedback({ keyId: issuedKey.key.id, status: 'error' });
      return;
    }

    try {
      await navigator.clipboard.writeText(issuedKey.apiKey);
      setCopyFeedback({ keyId: issuedKey.key.id, status: 'copied' });
    } catch {
      setCopyFeedback({ keyId: issuedKey.key.id, status: 'error' });
    }
  }

  function handleClose() {
    setCopyFeedback(null);
    onClose();
  }

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) handleClose();
      }}
    >
      <DialogContent className="sm:max-w-xl">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <KeyRound className="size-5 text-primary" aria-hidden="true" />
            {isRotated ? 'Chave rotacionada com sucesso' : 'Chave criada com sucesso'}
          </DialogTitle>
          <DialogDescription>
            Credencial emitida para <strong>{issuedKey.companyTradeName}</strong> (
            {issuedKey.key.name}).
          </DialogDescription>
        </DialogHeader>

        <DialogBody className="space-y-4">
          <ActionFeedback tone="warning" title="Exibição única — copie e guarde agora">
            Esta chave completa não é armazenada em texto puro no servidor e nunca mais poderá ser
            visualizada após fechar esta janela. Se for perdida, será necessário rotacionar ou
            revogar a credencial.
          </ActionFeedback>

          <div className="space-y-2 rounded-2xl border border-primary/20 bg-muted/40 p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-semibold tracking-wide text-muted-foreground uppercase">
                Chave completa (Bearer Token)
              </span>
              <Button type="button" size="sm" variant="outline" onClick={() => void handleCopy()}>
                {copyState === 'copied' ? (
                  <>
                    <Check className="size-3.5" aria-hidden="true" />
                    Chave copiada
                  </>
                ) : (
                  <>
                    <Copy className="size-3.5" aria-hidden="true" />
                    Copiar chave
                  </>
                )}
              </Button>
            </div>
            <pre className="overflow-x-auto rounded-xl border border-border/80 bg-card px-3 py-2.5 font-mono text-xs break-all whitespace-pre-wrap text-foreground select-all">
              <code>{issuedKey.apiKey}</code>
            </pre>
          </div>

          {copyState === 'error' && (
            <ActionFeedback tone="warning" compact>
              Não foi possível copiar automaticamente pela área de transferência. Selecione a chave
              acima e copie manualmente antes de fechar.
            </ActionFeedback>
          )}

          <dl className="grid grid-cols-1 gap-3 rounded-2xl border border-border/70 bg-card/70 p-4 text-sm sm:grid-cols-2">
            <div>
              <dt className="text-xs font-medium text-muted-foreground">Sistema parceiro</dt>
              <dd className="mt-0.5 font-semibold text-foreground">{issuedKey.key.partnerSystem}</dd>
            </div>
            <div>
              <dt className="text-xs font-medium text-muted-foreground">Prefixo identificador</dt>
              <dd className="mt-0.5 font-mono text-xs text-foreground">
                {issuedKey.key.keyPrefix}
              </dd>
            </div>
            <div>
              <dt className="text-xs font-medium text-muted-foreground">Limite por minuto</dt>
              <dd className="mt-0.5 text-foreground">
                {issuedKey.key.rateLimitPerMinute ?? 60} req/min
              </dd>
            </div>
            <div>
              <dt className="text-xs font-medium text-muted-foreground">Expiração</dt>
              <dd className="mt-0.5 text-foreground">
                {issuedKey.key.expiresAt
                  ? formatPartnerKeyDateTime(issuedKey.key.expiresAt)
                  : 'Sem expiração'}
              </dd>
            </div>
            <div className="sm:col-span-2">
              <dt className="text-xs font-medium text-muted-foreground">Escopos autorizados</dt>
              <dd className="mt-1.5 flex flex-wrap gap-1.5">
                {issuedKey.key.scopes.map((scope) => (
                  <Badge
                    key={scope}
                    variant={scope === 'quotes:read' ? 'secondary' : 'outline'}
                  >
                    {formatPartnerScopeLabel(scope)}
                  </Badge>
                ))}
              </dd>
            </div>
          </dl>
        </DialogBody>

        <DialogFooter className="flex justify-end">
          <Button type="button" onClick={handleClose}>
            Já salvei a chave
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
