'use client';

import type { PartnerApiKeyItem, RotatePartnerApiKeyResult } from '@motoboycity/types';
import type { RevokePartnerApiKeyPayload, RotatePartnerApiKeyPayload } from '@motoboycity/validation';
import { Badge } from '@/components/ui/badge';
import { QueryState } from '@/components/ui/query-state';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import {
  formatPartnerKeyDateTime,
  formatPartnerKeyLastUsed,
  formatPartnerScopeLabel,
  getPartnerKeyEffectiveStatus,
  PARTNER_KEY_EFFECTIVE_STATUS_LABEL,
  type PartnerKeyEffectiveStatus,
} from '@/lib/partner-api-keys';
import { RevokePartnerKeyDialog } from './revoke-partner-key-dialog';
import { RotatePartnerKeyDialog } from './rotate-partner-key-dialog';

export interface PartnerKeysTableProps {
  companyTradeName: string;
  keys: readonly PartnerApiKeyItem[];
  serviceTypeNames?: Readonly<Record<string, string>>;
  busyKeyId?: string | null;
  onRevoke: (keyId: string, payload: RevokePartnerApiKeyPayload) => Promise<PartnerApiKeyItem>;
  onRevoked?: (updated: PartnerApiKeyItem) => void;
  onRotate: (
    keyId: string,
    payload: RotatePartnerApiKeyPayload,
  ) => Promise<RotatePartnerApiKeyResult>;
  onRotated: (result: RotatePartnerApiKeyResult) => void;
  nowMs?: number;
}

const STATUS_BADGE_VARIANT: Record<
  PartnerKeyEffectiveStatus,
  'default' | 'secondary' | 'destructive'
> = {
  ACTIVE: 'default',
  EXPIRED: 'secondary',
  REVOKED: 'destructive',
};

export function PartnerKeysTable({
  companyTradeName,
  keys,
  serviceTypeNames,
  busyKeyId = null,
  onRevoke,
  onRevoked,
  onRotate,
  onRotated,
  nowMs,
}: PartnerKeysTableProps) {
  if (keys.length === 0) {
    return (
      <QueryState
        kind="empty"
        title="Nenhuma chave cadastrada"
        description="Esta empresa ainda não possui chaves da Partner API. Crie a primeira chave para iniciar a integração."
      />
    );
  }

  return (
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead>Chave / Sistema</TableHead>
          <TableHead>Prefixo</TableHead>
          <TableHead>Escopos</TableHead>
          <TableHead>Status</TableHead>
          <TableHead>Criação / Expiração</TableHead>
          <TableHead>Último uso</TableHead>
          <TableHead className="text-right">Ações</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {keys.map((keyItem) => {
          const effectiveStatus = getPartnerKeyEffectiveStatus(keyItem, nowMs);
          const defaultServiceTypeLabel = keyItem.defaultServiceTypeId
            ? (serviceTypeNames?.[keyItem.defaultServiceTypeId] ?? keyItem.defaultServiceTypeId)
            : null;
          const rowBusy = busyKeyId === keyItem.id;

          return (
            <TableRow key={keyItem.id}>
              <TableCell className="whitespace-normal">
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-semibold text-foreground">{keyItem.name}</span>
                    <Badge variant="outline">{keyItem.partnerSystem}</Badge>
                  </div>
                  <p className="text-xs text-muted-foreground">
                    <span>{keyItem.rateLimitPerMinute ?? 60} req/min</span>
                    {defaultServiceTypeLabel && (
                      <span> · Modalidade padrão: {defaultServiceTypeLabel}</span>
                    )}
                  </p>
                </div>
              </TableCell>

              <TableCell>
                <code className="rounded bg-muted px-2 py-0.5 font-mono text-xs text-foreground">
                  {keyItem.keyPrefix}
                </code>
              </TableCell>

              <TableCell className="whitespace-normal">
                <div className="flex flex-wrap gap-1.5">
                  {keyItem.scopes.map((scope) => (
                    <Badge
                      key={scope}
                      variant={scope === 'quotes:read' ? 'secondary' : 'outline'}
                    >
                      {formatPartnerScopeLabel(scope)}
                    </Badge>
                  ))}
                </div>
              </TableCell>

              <TableCell className="whitespace-normal">
                <div className="space-y-1">
                  <Badge variant={STATUS_BADGE_VARIANT[effectiveStatus]}>
                    {PARTNER_KEY_EFFECTIVE_STATUS_LABEL[effectiveStatus]}
                  </Badge>
                  {keyItem.status === 'REVOKED' && keyItem.revocationReason && (
                    <p className="max-w-xs text-xs text-muted-foreground">
                      Motivo: {keyItem.revocationReason}
                    </p>
                  )}
                </div>
              </TableCell>

              <TableCell>
                <div className="space-y-0.5 text-xs">
                  <p className="text-foreground">{formatPartnerKeyDateTime(keyItem.createdAt)}</p>
                  <p className="text-muted-foreground">
                    {keyItem.expiresAt
                      ? `Expira em ${formatPartnerKeyDateTime(keyItem.expiresAt)}`
                      : 'Sem expiração'}
                  </p>
                </div>
              </TableCell>

              <TableCell className="text-xs text-muted-foreground">
                {formatPartnerKeyLastUsed(keyItem.lastUsedAt)}
              </TableCell>

              <TableCell className="text-right">
                {keyItem.status === 'ACTIVE' ? (
                  <div className="flex flex-wrap justify-end gap-2">
                    <RotatePartnerKeyDialog
                      companyTradeName={companyTradeName}
                      apiKeyItem={keyItem}
                      onRotate={onRotate}
                      onRotated={onRotated}
                      disabled={rowBusy}
                    />
                    <RevokePartnerKeyDialog
                      companyTradeName={companyTradeName}
                      apiKeyItem={keyItem}
                      onRevoke={onRevoke}
                      onRevoked={onRevoked}
                      disabled={rowBusy}
                    />
                  </div>
                ) : (
                  <span className="text-xs text-muted-foreground">
                    Revogada em {formatPartnerKeyDateTime(keyItem.revokedAt)}
                  </span>
                )}
              </TableCell>
            </TableRow>
          );
        })}
      </TableBody>
    </Table>
  );
}
