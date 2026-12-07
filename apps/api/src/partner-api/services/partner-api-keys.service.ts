import {
  ConflictException,
  HttpStatus,
  Injectable,
  NotFoundException,
  UnprocessableEntityException,
} from '@nestjs/common';
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import type {
  CreatePartnerApiKeyResult,
  PartnerApiKeyItem,
  PartnerApiScope,
  RotatePartnerApiKeyResult,
} from '@motoboycity/types';
import type {
  CreatePartnerApiKeyPayload,
  RevokePartnerApiKeyPayload,
  RotatePartnerApiKeyPayload,
} from '@motoboycity/validation';
import { Prisma, type PartnerApiKeyStatus } from '@prisma/client';
import { AdminAuditService } from '../../admin/audit/admin-audit.service';
import { PrismaService } from '../../prisma/prisma.service';
import {
  PARTNER_KEY_LAST_USED_DEBOUNCE_MS,
  PARTNER_KEY_PREFIX_HEX_LENGTH,
  PARTNER_KEY_PREFIX_TOTAL_LENGTH,
  PARTNER_KEY_SECRET_HEX_LENGTH,
  getPartnerKeyEnvPrefix,
  getPartnerKeyPattern,
} from '../partner-api.constants';
import { PartnerApiException } from '../partner-api.exception';
import type { AuthenticatedPartnerContext } from '../partner-api.types';

const KEY_GENERATION_MAX_ATTEMPTS = 3;
const HEX_SHA256_PATTERN = /^[0-9a-f]{64}$/;

export interface GeneratedPartnerApiKey {
  rawKey: string;
  keyPrefix: string;
  keyHash: string;
}

export function generatePartnerApiKey(
  env: NodeJS.ProcessEnv = process.env,
): GeneratedPartnerApiKey {
  const envPrefix = getPartnerKeyEnvPrefix(env);
  const prefixHex = randomBytes(PARTNER_KEY_PREFIX_HEX_LENGTH / 2).toString('hex');
  const secretHex = randomBytes(PARTNER_KEY_SECRET_HEX_LENGTH / 2).toString('hex');
  const keyPrefix = `${envPrefix}${prefixHex}`;
  const rawKey = `${keyPrefix}_${secretHex}`;
  return {
    rawKey,
    keyPrefix,
    keyHash: hashPartnerApiKey(rawKey),
  };
}

export function hashPartnerApiKey(rawKey: string): string {
  return createHash('sha256').update(rawKey, 'utf8').digest('hex');
}

export function verifyPartnerApiKeyHash(rawKey: string, expectedHexHash: string): boolean {
  if (!HEX_SHA256_PATTERN.test(expectedHexHash)) return false;
  const actual = createHash('sha256').update(rawKey, 'utf8').digest();
  const expected = Buffer.from(expectedHexHash, 'hex');
  return actual.length === expected.length && timingSafeEqual(actual, expected);
}

export function extractPartnerKeyPrefix(
  rawKey: string,
  env: NodeJS.ProcessEnv = process.env,
): string | null {
  if (!getPartnerKeyPattern(env).test(rawKey)) return null;
  return rawKey.slice(0, PARTNER_KEY_PREFIX_TOTAL_LENGTH);
}

interface PartnerApiKeyViewRow {
  id: string;
  companyId: string;
  name: string;
  partnerSystem: string;
  keyPrefix: string;
  scopes: string[];
  defaultServiceTypeId: string | null;
  rateLimitPerMinute: number | null;
  status: PartnerApiKeyStatus;
  expiresAt: Date | null;
  lastUsedAt: Date | null;
  createdAt: Date;
  revokedAt: Date | null;
  revocationReason: string | null;
}

const KEY_PUBLIC_SELECT = {
  id: true,
  companyId: true,
  name: true,
  partnerSystem: true,
  keyPrefix: true,
  scopes: true,
  defaultServiceTypeId: true,
  rateLimitPerMinute: true,
  status: true,
  expiresAt: true,
  lastUsedAt: true,
  createdAt: true,
  revokedAt: true,
  revocationReason: true,
} satisfies Prisma.PartnerApiKeySelect;

function toKeyItem(row: PartnerApiKeyViewRow): PartnerApiKeyItem {
  return {
    id: row.id,
    companyId: row.companyId,
    name: row.name,
    partnerSystem: row.partnerSystem,
    keyPrefix: row.keyPrefix,
    scopes: row.scopes as PartnerApiScope[],
    defaultServiceTypeId: row.defaultServiceTypeId,
    rateLimitPerMinute: row.rateLimitPerMinute,
    status: row.status,
    expiresAt: row.expiresAt?.toISOString() ?? null,
    lastUsedAt: row.lastUsedAt?.toISOString() ?? null,
    createdAt: row.createdAt.toISOString(),
    revokedAt: row.revokedAt?.toISOString() ?? null,
    revocationReason: row.revocationReason,
  };
}

function isUniqueConstraintError(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    'code' in error &&
    (error as { code?: unknown }).code === 'P2002'
  );
}

@Injectable()
export class PartnerApiKeysService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AdminAuditService,
  ) {}

  async createForCompany(
    companyId: string,
    payload: CreatePartnerApiKeyPayload,
    adminUserId: string,
  ): Promise<CreatePartnerApiKeyResult> {
    const company = await this.prisma.company.findUnique({
      where: { id: companyId },
      select: { id: true, regionId: true, tradeName: true },
    });
    if (!company) {
      throw new NotFoundException('Empresa não encontrada.');
    }

    if (payload.defaultServiceTypeId) {
      await this.assertServiceTypeAvailableForCompany(
        company.id,
        company.regionId,
        payload.defaultServiceTypeId,
      );
    }

    const expiresAt = payload.expiresAt ? new Date(payload.expiresAt) : null;

    for (let attempt = 1; attempt <= KEY_GENERATION_MAX_ATTEMPTS; attempt += 1) {
      const generated = generatePartnerApiKey();
      try {
        const created = await this.prisma.$transaction(async (tx) => {
          const row = await tx.partnerApiKey.create({
            data: {
              companyId: company.id,
              name: payload.name,
              partnerSystem: payload.partnerSystem,
              keyPrefix: generated.keyPrefix,
              keyHash: generated.keyHash,
              scopes: payload.scopes,
              defaultServiceTypeId: payload.defaultServiceTypeId ?? null,
              rateLimitPerMinute: payload.rateLimitPerMinute ?? null,
              expiresAt,
              createdByUserId: adminUserId,
            },
            select: KEY_PUBLIC_SELECT,
          });

          await this.audit.record(
            {
              actorUserId: adminUserId,
              action: 'PARTNER_API_KEY_CREATED',
              entityType: 'COMPANY',
              entityId: company.id,
              summary: `Credencial Partner API (${row.keyPrefix}) emitida para ${company.tradeName} (${row.partnerSystem}).`,
              metadata: {
                partnerApiKeyId: row.id,
                keyPrefix: row.keyPrefix,
                partnerSystem: row.partnerSystem,
                scopes: row.scopes,
                defaultServiceTypeId: row.defaultServiceTypeId,
                rateLimitPerMinute: row.rateLimitPerMinute,
                expiresAt: row.expiresAt?.toISOString() ?? null,
              },
            },
            tx,
          );

          return row;
        });

        return { key: toKeyItem(created), apiKey: generated.rawKey };
      } catch (error) {
        if (isUniqueConstraintError(error) && attempt < KEY_GENERATION_MAX_ATTEMPTS) {
          continue;
        }
        throw error;
      }
    }

    throw new ConflictException('Não foi possível gerar um identificador único para a credencial.');
  }

  async listForCompany(companyId: string): Promise<PartnerApiKeyItem[]> {
    const company = await this.prisma.company.findUnique({
      where: { id: companyId },
      select: { id: true },
    });
    if (!company) {
      throw new NotFoundException('Empresa não encontrada.');
    }

    const rows = await this.prisma.partnerApiKey.findMany({
      where: { companyId },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      select: KEY_PUBLIC_SELECT,
    });

    return rows.map(toKeyItem);
  }

  async revokeForCompany(
    companyId: string,
    keyId: string,
    payload: RevokePartnerApiKeyPayload,
    adminUserId: string,
  ): Promise<PartnerApiKeyItem> {
    return this.prisma.$transaction(async (tx) => {
      const existing = await tx.partnerApiKey.findFirst({
        where: { id: keyId, companyId },
        select: {
          ...KEY_PUBLIC_SELECT,
          company: { select: { tradeName: true } },
        },
      });
      if (!existing) {
        throw new NotFoundException('Credencial não encontrada para esta empresa.');
      }
      if (existing.status !== 'ACTIVE') {
        throw new ConflictException('Esta credencial já foi revogada.');
      }

      const revokedAt = new Date();
      const updated = await tx.partnerApiKey.updateMany({
        where: { id: keyId, companyId, status: 'ACTIVE' },
        data: {
          status: 'REVOKED',
          revokedAt,
          revokedByUserId: adminUserId,
          revocationReason: payload.reason,
        },
      });
      if (updated.count !== 1) {
        throw new ConflictException('Esta credencial já foi alterada por outra operação.');
      }

      await this.audit.record(
        {
          actorUserId: adminUserId,
          action: 'PARTNER_API_KEY_REVOKED',
          entityType: 'COMPANY',
          entityId: companyId,
          summary: `Credencial Partner API (${existing.keyPrefix}) de ${existing.company.tradeName} revogada. Motivo: ${payload.reason}`,
          metadata: {
            partnerApiKeyId: existing.id,
            keyPrefix: existing.keyPrefix,
            partnerSystem: existing.partnerSystem,
            reason: payload.reason,
          },
        },
        tx,
      );

      return toKeyItem({
        ...existing,
        status: 'REVOKED',
        revokedAt,
        revocationReason: payload.reason,
      });
    });
  }

  async rotateForCompany(
    companyId: string,
    keyId: string,
    payload: RotatePartnerApiKeyPayload,
    adminUserId: string,
  ): Promise<RotatePartnerApiKeyResult> {
    const revocationReason =
      payload.reason?.trim() || 'Rotação imediata de credencial pelo administrador.';

    for (let attempt = 1; attempt <= KEY_GENERATION_MAX_ATTEMPTS; attempt += 1) {
      const generated = generatePartnerApiKey();
      try {
        const result = await this.prisma.$transaction(async (tx) => {
          const existing = await tx.partnerApiKey.findFirst({
            where: { id: keyId, companyId },
            select: {
              ...KEY_PUBLIC_SELECT,
              company: { select: { tradeName: true } },
            },
          });
          if (!existing) {
            throw new NotFoundException('Credencial não encontrada para esta empresa.');
          }
          if (existing.status !== 'ACTIVE') {
            throw new ConflictException('Somente credenciais ativas podem ser rotacionadas.');
          }

          const now = new Date();
          const revoked = await tx.partnerApiKey.updateMany({
            where: { id: keyId, companyId, status: 'ACTIVE' },
            data: {
              status: 'REVOKED',
              revokedAt: now,
              revokedByUserId: adminUserId,
              revocationReason,
            },
          });
          if (revoked.count !== 1) {
            throw new ConflictException(
              'Esta credencial já foi revogada ou rotacionada simultaneamente.',
            );
          }

          const nextExpiresAt =
            payload.expiresAt !== undefined
              ? payload.expiresAt === null
                ? null
                : new Date(payload.expiresAt)
              : existing.expiresAt && existing.expiresAt.getTime() > now.getTime()
                ? existing.expiresAt
                : null;

          const created = await tx.partnerApiKey.create({
            data: {
              companyId,
              name: existing.name,
              partnerSystem: existing.partnerSystem,
              keyPrefix: generated.keyPrefix,
              keyHash: generated.keyHash,
              scopes: existing.scopes,
              defaultServiceTypeId: existing.defaultServiceTypeId,
              rateLimitPerMinute: existing.rateLimitPerMinute,
              expiresAt: nextExpiresAt,
              createdByUserId: adminUserId,
            },
            select: KEY_PUBLIC_SELECT,
          });

          await this.audit.record(
            {
              actorUserId: adminUserId,
              action: 'PARTNER_API_KEY_ROTATED',
              entityType: 'COMPANY',
              entityId: companyId,
              summary: `Credencial Partner API (${existing.keyPrefix} -> ${created.keyPrefix}) rotacionada para ${existing.company.tradeName}.`,
              metadata: {
                revokedKeyId: existing.id,
                revokedKeyPrefix: existing.keyPrefix,
                newKeyId: created.id,
                newKeyPrefix: created.keyPrefix,
                partnerSystem: existing.partnerSystem,
                reason: revocationReason,
              },
            },
            tx,
          );

          return {
            revokedKeyId: existing.id,
            key: toKeyItem(created),
          };
        });

        return { ...result, apiKey: generated.rawKey };
      } catch (error) {
        if (isUniqueConstraintError(error) && attempt < KEY_GENERATION_MAX_ATTEMPTS) {
          continue;
        }
        throw error;
      }
    }

    throw new ConflictException('Não foi possível rotacionar a credencial. Tente novamente.');
  }

  async authenticate(rawKey: string): Promise<AuthenticatedPartnerContext> {
    const keyPrefix = extractPartnerKeyPrefix(rawKey);
    if (!keyPrefix) {
      throw new PartnerApiException({
        status: HttpStatus.UNAUTHORIZED,
        code: 'UNAUTHORIZED',
        message: 'Credencial inválida ou expirada.',
      });
    }

    const record = await this.prisma.partnerApiKey.findUnique({
      where: { keyPrefix },
      select: {
        id: true,
        keyPrefix: true,
        keyHash: true,
        companyId: true,
        partnerSystem: true,
        scopes: true,
        defaultServiceTypeId: true,
        rateLimitPerMinute: true,
        status: true,
        expiresAt: true,
        lastUsedAt: true,
        company: { select: { id: true, tradeName: true, status: true, regionId: true } },
      },
    });

    const expectedEnvPrefix = getPartnerKeyEnvPrefix();

    if (
      !record ||
      !record.keyPrefix.startsWith(expectedEnvPrefix) ||
      !verifyPartnerApiKeyHash(rawKey, record.keyHash) ||
      record.status !== 'ACTIVE' ||
      (record.expiresAt !== null && record.expiresAt.getTime() <= Date.now())
    ) {
      throw new PartnerApiException({
        status: HttpStatus.UNAUTHORIZED,
        code: 'UNAUTHORIZED',
        message: 'Credencial inválida ou expirada.',
      });
    }

    if (record.company.status !== 'ACTIVE') {
      throw new PartnerApiException({
        status: HttpStatus.FORBIDDEN,
        code: 'COMPANY_NOT_ACTIVE',
        message: 'A empresa vinculada a esta credencial não está ativa.',
      });
    }

    const now = new Date();
    if (
      record.lastUsedAt === null ||
      now.getTime() - record.lastUsedAt.getTime() >= PARTNER_KEY_LAST_USED_DEBOUNCE_MS
    ) {
      void this.prisma.partnerApiKey
        .updateMany({
          where: { id: record.id },
          data: { lastUsedAt: now },
        })
        .catch(() => undefined);
    }

    return {
      apiKeyId: record.id,
      keyPrefix: record.keyPrefix,
      companyId: record.company.id,
      companyTradeName: record.company.tradeName,
      companyRegionId: record.company.regionId,
      partnerSystem: record.partnerSystem,
      scopes: record.scopes as PartnerApiScope[],
      defaultServiceTypeId: record.defaultServiceTypeId,
      rateLimitPerMinute: record.rateLimitPerMinute,
    };
  }

  private async assertServiceTypeAvailableForCompany(
    companyId: string,
    regionId: string,
    serviceTypeId: string,
  ): Promise<void> {
    const serviceType = await this.prisma.serviceType.findUnique({
      where: { id: serviceTypeId },
      select: { id: true, active: true },
    });
    if (!serviceType || !serviceType.active) {
      throw new UnprocessableEntityException(
        'A modalidade padrão informada não existe ou está inativa.',
      );
    }

    const pricingTable = await this.prisma.pricingTable.findFirst({
      where: {
        regionId,
        serviceTypeId,
        active: true,
        OR: [{ companyId }, { companyId: null }],
      },
      select: { id: true },
    });
    if (!pricingTable) {
      throw new UnprocessableEntityException(
        'A modalidade padrão não possui tabela de preços ativa para esta empresa ou região.',
      );
    }
  }
}
