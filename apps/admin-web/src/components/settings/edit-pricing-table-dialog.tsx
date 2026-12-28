'use client';

import { useState, type FormEvent, type ReactElement } from 'react';
import { ApiError } from '@motoboycity/api-client';
import type { PricingTableItem } from '@motoboycity/types';
import type { UpdatePricingTablePayload } from '@motoboycity/validation';
import { ActionFeedback } from '@/components/ui/action-feedback';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogBody,
  DialogClose,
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
  buildUpdatePricingTablePayload,
  createEditDraftFromPricingTable,
  parseCommissionPercentage,
  type PricingTableEditDraft,
} from './pricing-table-form';

function formatPercentage(value: number): string {
  return value.toLocaleString('pt-BR', { maximumFractionDigits: 2 });
}

interface EditPricingTableDialogProps {
  children: ReactElement;
  pricingTable: PricingTableItem;
  globalCommissionPercentage?: number | null;
  onSave: (payload: UpdatePricingTablePayload) => Promise<unknown>;
}

export function EditPricingTableDialog({
  children,
  pricingTable,
  globalCommissionPercentage = null,
  onSave,
}: EditPricingTableDialogProps) {
  const [open, setOpen] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [draft, setDraft] = useState<PricingTableEditDraft>(() =>
    createEditDraftFromPricingTable(pricingTable),
  );

  const formId = `edit-pricing-table-form-${pricingTable.id}`;
  const isCustomTable = pricingTable.companyId !== null;
  const parsedCommission = parseCommissionPercentage(draft.driverCommissionPercentage);
  const platformPercentage =
    parsedCommission.status === 'valid'
      ? Number((100 - parsedCommission.value).toFixed(2))
      : null;

  function updateField(field: keyof PricingTableEditDraft, value: string) {
    setDraft((current) => ({ ...current, [field]: value }));
  }

  function handleOpenChange(nextOpen: boolean) {
    if (pending) return;
    setOpen(nextOpen);
    if (nextOpen) {
      setDraft(createEditDraftFromPricingTable(pricingTable));
      setError(null);
      return;
    }
    setError(null);
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);

    const result = buildUpdatePricingTablePayload(draft, pricingTable);
    if (!result.ok) {
      setError(result.error);
      return;
    }

    setPending(true);
    try {
      await onSave(result.payload);
      setOpen(false);
    } catch (caughtError) {
      setError(
        caughtError instanceof ApiError
          ? caughtError.message
          : caughtError instanceof Error
            ? caughtError.message
            : 'Não foi possível salvar as alterações.',
      );
    } finally {
      setPending(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogTrigger render={children} />
      <DialogContent className="sm:max-w-2xl" closeDisabled={pending}>
        <DialogHeader>
          <DialogTitle>Editar tabela de preços</DialogTitle>
          <DialogDescription>
            {pricingTable.serviceTypeName} · {pricingTable.companyName ?? 'Tabela geral'} ·{' '}
            {pricingTable.active ? 'Ativa' : 'Inativa'}
          </DialogDescription>
        </DialogHeader>

        <DialogBody className="space-y-4">
          <form id={formId} className="space-y-4" onSubmit={(event) => void handleSubmit(event)}>
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor={`edit-pricing-${pricingTable.id}-baseFee`}>Valor base (R$)</Label>
                <Input
                  id={`edit-pricing-${pricingTable.id}-baseFee`}
                  inputMode="decimal"
                  placeholder="5,00"
                  value={draft.baseFee}
                  onChange={(event) => updateField('baseFee', event.target.value)}
                  disabled={pending}
                  className="h-11"
                />
              </div>

              <div className="space-y-1.5">
                <Label htmlFor={`edit-pricing-${pricingTable.id}-includedDistanceKm`}>
                  Base cobre até (km, opcional — vazio = 0 km)
                </Label>
                <Input
                  id={`edit-pricing-${pricingTable.id}-includedDistanceKm`}
                  inputMode="decimal"
                  placeholder="0"
                  value={draft.includedDistanceKm}
                  onChange={(event) => updateField('includedDistanceKm', event.target.value)}
                  disabled={pending}
                  className="h-11"
                />
              </div>

              <div className="space-y-1.5">
                <Label htmlFor={`edit-pricing-${pricingTable.id}-perKmFee`}>
                  Valor por km adicional (R$)
                </Label>
                <Input
                  id={`edit-pricing-${pricingTable.id}-perKmFee`}
                  inputMode="decimal"
                  placeholder="1,50"
                  value={draft.perKmFee}
                  onChange={(event) => updateField('perKmFee', event.target.value)}
                  disabled={pending}
                  className="h-11"
                />
              </div>

              <div className="space-y-1.5">
                <Label htmlFor={`edit-pricing-${pricingTable.id}-minimumFee`}>
                  Valor mínimo (R$, opcional — vazio remove o mínimo)
                </Label>
                <Input
                  id={`edit-pricing-${pricingTable.id}-minimumFee`}
                  inputMode="decimal"
                  placeholder="Sem mínimo"
                  value={draft.minimumFee}
                  onChange={(event) => updateField('minimumFee', event.target.value)}
                  disabled={pending}
                  className="h-11"
                />
              </div>

              <div className="space-y-1.5 sm:col-span-2">
                <Label htmlFor={`edit-pricing-${pricingTable.id}-returnFee`}>
                  Valor de retorno (R$, opcional — vazio remove o retorno)
                </Label>
                <Input
                  id={`edit-pricing-${pricingTable.id}-returnFee`}
                  inputMode="decimal"
                  placeholder="Sem retorno"
                  value={draft.returnFee}
                  onChange={(event) => updateField('returnFee', event.target.value)}
                  disabled={pending}
                  className="h-11"
                />
              </div>
            </div>

            {isCustomTable && (
              <div className="rounded-2xl border border-primary/20 bg-primary/5 p-4">
                <div className="flex flex-col gap-1 sm:flex-row sm:items-start sm:justify-between sm:gap-4">
                  <div>
                    <p className="text-sm font-semibold text-foreground">
                      Divisão desta tabela personalizada
                    </p>
                    <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
                      {pricingTable.driverCommissionPercentage === null
                        ? 'Esta tabela antiga usa a divisão global. Deixe em branco para manter a herança global ou informe um percentual próprio.'
                        : `Vale somente para novos pedidos de ${pricingTable.companyName ?? 'esta empresa'} nesta modalidade.`}
                    </p>
                  </div>
                  {typeof globalCommissionPercentage === 'number' && (
                    <Badge variant="outline" className="mt-2 w-fit shrink-0 sm:mt-0">
                      Global: {formatPercentage(globalCommissionPercentage)}% /{' '}
                      {formatPercentage(Number((100 - globalCommissionPercentage).toFixed(2)))}%
                    </Badge>
                  )}
                </div>

                <div className="mt-4 grid gap-4 sm:grid-cols-2">
                  <div className="space-y-1.5">
                    <Label htmlFor={`edit-pricing-${pricingTable.id}-driverCommission`}>
                      Motoboy (%)
                    </Label>
                    <Input
                      id={`edit-pricing-${pricingTable.id}-driverCommission`}
                      inputMode="decimal"
                      placeholder={
                        pricingTable.driverCommissionPercentage === null
                          ? 'Herdar divisão global'
                          : '80'
                      }
                      value={draft.driverCommissionPercentage}
                      onChange={(event) =>
                        updateField('driverCommissionPercentage', event.target.value)
                      }
                      disabled={pending}
                      className="h-11 bg-background"
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor={`edit-pricing-${pricingTable.id}-platformCommission`}>
                      Plataforma (%)
                    </Label>
                    <Input
                      id={`edit-pricing-${pricingTable.id}-platformCommission`}
                      value={
                        platformPercentage === null ? '' : formatPercentage(platformPercentage)
                      }
                      placeholder={
                        pricingTable.driverCommissionPercentage === null
                          ? 'Usa divisão global'
                          : 'Calculado automaticamente'
                      }
                      className="h-11 bg-muted/60"
                      readOnly
                      tabIndex={-1}
                    />
                  </div>
                </div>
              </div>
            )}

            <ActionFeedback tone="info" compact>
              As alterações atualizam esta tabela diretamente, sem criar outra versão. Pedidos já
              criados mantêm os valores congelados.
            </ActionFeedback>

            {error && (
              <ActionFeedback tone="error" title="Não foi possível salvar">
                {error}
              </ActionFeedback>
            )}
          </form>
        </DialogBody>

        <DialogFooter className="flex justify-end gap-2">
          <DialogClose
            render={
              <Button type="button" variant="outline" disabled={pending}>
                Cancelar
              </Button>
            }
          />
          <Button type="submit" form={formId} disabled={pending}>
            <PendingButtonLabel pending={pending} pendingLabel="Salvando...">
              Salvar alterações
            </PendingButtonLabel>
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
