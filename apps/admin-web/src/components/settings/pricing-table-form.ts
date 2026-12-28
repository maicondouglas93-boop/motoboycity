import type { PricingTableItem } from '@motoboycity/types';
import type { UpdatePricingTablePayload } from '@motoboycity/validation';

export interface PricingTableEditDraft {
  baseFee: string;
  includedDistanceKm: string;
  perKmFee: string;
  minimumFee: string;
  returnFee: string;
  driverCommissionPercentage: string;
}

export type ParsedOptionalNumber =
  | { status: 'empty' }
  | { status: 'valid'; value: number }
  | { status: 'invalid' };

export type ParsedCommissionPercentage =
  | { status: 'empty' }
  | { status: 'valid'; value: number }
  | { status: 'invalid'; reason: 'range' | 'decimals' | 'format' };

export function formatDecimalInput(value: number | null): string {
  return value === null ? '' : String(value).replace('.', ',');
}

export function formatIncludedDistanceInput(value: number): string {
  return value === 0 ? '' : String(value).replace('.', ',');
}

export function createEditDraftFromPricingTable(
  pricingTable: PricingTableItem,
): PricingTableEditDraft {
  return {
    baseFee: formatDecimalInput(pricingTable.baseFee),
    includedDistanceKm: formatIncludedDistanceInput(pricingTable.includedDistanceKm),
    perKmFee: formatDecimalInput(pricingTable.perKmFee),
    minimumFee: formatDecimalInput(pricingTable.minimumFee),
    returnFee: formatDecimalInput(pricingTable.returnFee),
    driverCommissionPercentage: formatDecimalInput(pricingTable.driverCommissionPercentage),
  };
}

export function parseNonNegativeNumber(raw: string): ParsedOptionalNumber {
  const trimmed = raw.trim();
  if (!trimmed) return { status: 'empty' };
  const normalized = trimmed.replace(',', '.');
  if (!/^\d+(?:\.\d+)?$/.test(normalized)) {
    return { status: 'invalid' };
  }
  const value = Number(normalized);
  if (!Number.isFinite(value) || value < 0) {
    return { status: 'invalid' };
  }
  return { status: 'valid', value };
}

export function parseCommissionPercentage(raw: string): ParsedCommissionPercentage {
  const trimmed = raw.trim();
  if (!trimmed) return { status: 'empty' };
  if (!/^\d+(?:[.,]\d+)?$/.test(trimmed)) {
    return { status: 'invalid', reason: 'format' };
  }
  if (!/^\d+(?:[.,]\d{1,2})?$/.test(trimmed)) {
    return { status: 'invalid', reason: 'decimals' };
  }
  const value = Number(trimmed.replace(',', '.'));
  if (!Number.isFinite(value) || value < 0 || value > 100) {
    return { status: 'invalid', reason: 'range' };
  }
  return { status: 'valid', value };
}

export function buildUpdatePricingTablePayload(
  draft: PricingTableEditDraft,
  pricingTable: Pick<PricingTableItem, 'companyId' | 'driverCommissionPercentage'>,
): { ok: true; payload: UpdatePricingTablePayload } | { ok: false; error: string } {
  const baseFee = parseNonNegativeNumber(draft.baseFee);
  if (baseFee.status !== 'valid') {
    return { ok: false, error: 'Informe um valor base válido (0 ou maior).' };
  }

  const includedDistanceKm = parseNonNegativeNumber(draft.includedDistanceKm);
  if (includedDistanceKm.status === 'invalid') {
    return { ok: false, error: 'Informe uma distância incluída válida (0 ou maior).' };
  }

  const perKmFee = parseNonNegativeNumber(draft.perKmFee);
  if (perKmFee.status !== 'valid') {
    return { ok: false, error: 'Informe um valor por km válido (0 ou maior).' };
  }

  const minimumFee = parseNonNegativeNumber(draft.minimumFee);
  if (minimumFee.status === 'invalid') {
    return {
      ok: false,
      error: 'Informe um valor mínimo válido (0 ou maior) ou deixe em branco.',
    };
  }

  const returnFee = parseNonNegativeNumber(draft.returnFee);
  if (returnFee.status === 'invalid') {
    return {
      ok: false,
      error: 'Informe um valor de retorno válido (0 ou maior) ou deixe em branco.',
    };
  }

  const payload: UpdatePricingTablePayload = {
    baseFee: baseFee.value,
    includedDistanceKm: includedDistanceKm.status === 'empty' ? 0 : includedDistanceKm.value,
    perKmFee: perKmFee.value,
    minimumFee: minimumFee.status === 'empty' ? null : minimumFee.value,
    returnFee: returnFee.status === 'empty' ? null : returnFee.value,
  };

  if (pricingTable.companyId !== null) {
    const commission = parseCommissionPercentage(draft.driverCommissionPercentage);
    if (commission.status === 'empty') {
      if (pricingTable.driverCommissionPercentage !== null) {
        return {
          ok: false,
          error: 'Informe o percentual do entregador entre 0 e 100 para esta empresa.',
        };
      }
    } else if (commission.status === 'invalid') {
      return {
        ok: false,
        error:
          commission.reason === 'decimals'
            ? 'Use no máximo duas casas decimais no percentual do entregador.'
            : 'Informe o percentual do entregador entre 0 e 100 para esta empresa.',
      };
    } else {
      payload.driverCommissionPercentage = commission.value;
    }
  }

  return { ok: true, payload };
}
