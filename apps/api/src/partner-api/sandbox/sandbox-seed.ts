import { randomBytes } from 'node:crypto';
import type { PartnerApiScope } from '@motoboycity/types';
import type { PrismaClient } from '@prisma/client';
import * as bcrypt from 'bcryptjs';
import {
  assertValidRuntimeEnvironment,
  isSandboxEnvironment,
} from '../../common/runtime-environment';
import { generatePartnerApiKey } from '../services/partner-api-keys.service';

export const SANDBOX_SEED_CONFIRMATION_TOKEN = 'I_UNDERSTAND_THIS_IS_SANDBOX';

export const SANDBOX_FORBIDDEN_PROD_ENV_KEYS = [
  'GOOGLE_MAPS_API_KEY',
  'ASAAS_API_KEY',
  'FIREBASE_PRIVATE_KEY',
  'WEB_PUSH_PRIVATE_KEY',
  'AIQFOME_CLIENT_SECRET',
  'STORE_ASAAS_ENCRYPTION_KEY',
] as const;

export const SANDBOX_SYSTEM_USER_SEED = {
  email: 'sandbox-system@motoboycity.invalid',
  name: 'Sistema Sandbox — NÃO OPERACIONAL',
  phone: '00000000000',
  type: 'ADMIN' as const,
} as const;

export const SANDBOX_REGION_SEED = {
  name: 'Região Sandbox — NÃO OPERACIONAL',
  active: true,
  maxDeliveryDistanceKm: null,
} as const;

export const SANDBOX_SERVICE_TYPE_SEED = {
  code: 'sandbox-moto',
  name: 'Entrega Sandbox (Motoboy Fictício)',
  active: true,
} as const;

export const SANDBOX_PRICING_TABLE_SEED = {
  baseFee: 10.0,
  perKmFee: 2.0,
  minimumFee: 10.0,
  includedDistanceKm: 3.0,
  returnFee: 5.0,
  active: true,
  companyId: null,
} as const;

export const SANDBOX_PLATFORM_SETTINGS_SEED = {
  id: 'global',
  driverCommissionPercentage: 80.0,
  dispatchOfferTimeoutSeconds: 60,
  acceptingOrders: true,
  businessHoursEnabled: false,
  aiqfomeDispatchDelayMinutes: null,
  pickupAssignmentTimeoutMinutes: null,
  collectionProximityRadiusMeters: null,
  returnProximityRadiusMeters: null,
  locationSilenceAlertMinutes: null,
  withdrawalWeekday: null,
} as const;

export const SANDBOX_COMPANY_SEED = {
  tradeName: 'Farmácia Sandbox Teste — NÃO OPERACIONAL',
  legalName: 'Farmácia Sandbox Teste — NÃO OPERACIONAL Ltda',
  document: '99999999000100',
  status: 'ACTIVE' as const,
  invoiceClosingMode: 'MANUAL' as const,
  invoiceClosingFrequency: null,
  invoiceClosingWeekday: null,
  invoiceClosingMonthDay: null,
  invoiceOverdueBlockAfterDays: null,
} as const;

export const SANDBOX_PRIMARY_ADDRESS_SEED = {
  label: 'Coleta Sandbox (Fictício)',
  street: 'Avenida Paulista',
  number: '1000',
  complement: 'Sandbox — Não Operacional',
  city: 'São Paulo',
  state: 'SP',
  zip: '01310100',
  lat: -23.561414,
  lng: -46.6558819,
  isPrimary: true,
} as const;

export const SANDBOX_API_KEY_SEED = {
  name: 'Chave Sandbox — Farmácia Teste (NÃO OPERACIONAL)',
  defaultPartnerSystem: 'SANDBOX_ERP',
  scopes: ['deliveries:create', 'deliveries:read', 'deliveries:cancel'] as readonly PartnerApiScope[],
  rateLimitPerMinute: 60,
} as const;

const PARTNER_SYSTEM_PATTERN = /^[A-Z0-9_]{2,40}$/;
const SYSTEM_USER_PASSWORD_ROUNDS = 10;

export interface SandboxSeedResult {
  systemUserId: string;
  regionId: string;
  serviceTypeId: string;
  pricingTableId: string;
  companyId: string;
  companyTradeName: string;
  primaryAddressId: string;
  apiKeyId: string;
  apiKeyAction: 'created' | 'reused' | 'rotated';
  partnerSystem: string;
  keyPrefix: string;
  scopes: PartnerApiScope[];
  rawApiKey: string | null;
}

/**
 * Valida que o ambiente de execução é explicitamente Sandbox e não carrega
 * segredos operacionais de produção antes mesmo de abrir conexão Prisma.
 */
export function assertSafeSandboxSeedEnv(env: NodeJS.ProcessEnv = process.env): void {
  assertValidRuntimeEnvironment(env);
  if (!isSandboxEnvironment(env)) {
    throw new Error(
      'Recusado: o seed do Sandbox exige APP_ENVIRONMENT=sandbox. Nunca execute em produção.',
    );
  }

  if (env['SANDBOX_SEED_CONFIRM'] !== SANDBOX_SEED_CONFIRMATION_TOKEN) {
    throw new Error(
      `Recusado: defina SANDBOX_SEED_CONFIRM=${SANDBOX_SEED_CONFIRMATION_TOKEN} para confirmar a execução no banco Sandbox.`,
    );
  }

  if (!(env['DATABASE_URL'] ?? '').trim()) {
    throw new Error('Recusado: defina DATABASE_URL apontando exclusivamente para o banco Sandbox.');
  }

  for (const forbiddenKey of SANDBOX_FORBIDDEN_PROD_ENV_KEYS) {
    if ((env[forbiddenKey] ?? '').trim().length > 0) {
      throw new Error(
        `Recusado: a variável de produção "${forbiddenKey}" está definida no ambiente. Remova credenciais de produção antes de rodar o seed Sandbox.`,
      );
    }
  }
}

/**
 * Proteção adicional contra apontamento errado de DATABASE_URL:
 * aborta antes de gravar caso existam motoboys ou outras empresas cadastradas.
 */
export async function assertSafeSandboxDatabase(
  prisma: Pick<PrismaClient, 'driver' | 'company'>,
  env: NodeJS.ProcessEnv = process.env,
): Promise<void> {
  const driverCount = await prisma.driver.count();
  if (driverCount > 0) {
    throw new Error(
      `Recusado: o banco alvo possui ${driverCount} motoboy(s) cadastrado(s). O seed Sandbox só pode rodar em banco isolado sem entregadores reais.`,
    );
  }

  const allowOtherCompanies = (env['SANDBOX_SEED_ALLOW_OTHER_COMPANIES'] ?? '').trim().toLowerCase() === 'true';
  if (!allowOtherCompanies) {
    const otherCompanyCount = await prisma.company.count({
      where: { document: { not: SANDBOX_COMPANY_SEED.document } },
    });
    if (otherCompanyCount > 0) {
      throw new Error(
        `Recusado: o banco alvo possui ${otherCompanyCount} outra(s) empresa(s) cadastrada(s). Confirme o DATABASE_URL do Sandbox antes de continuar.`,
      );
    }
  }
}

function resolvePartnerSystem(env: NodeJS.ProcessEnv): string {
  const normalized = (env['SANDBOX_PARTNER_SYSTEM'] ?? SANDBOX_API_KEY_SEED.defaultPartnerSystem)
    .trim()
    .toUpperCase();
  if (!PARTNER_SYSTEM_PATTERN.test(normalized)) {
    throw new Error(
      `SANDBOX_PARTNER_SYSTEM inválido (${JSON.stringify(normalized)}): utilize 2 a 40 caracteres (A-Z, 0-9 e _).`,
    );
  }
  return normalized;
}

/**
 * Popula de forma idempotente os dados mínimos exclusivamente fictícios do
 * Sandbox da Partner API (sem motoboys, clientes reais ou cobranças).
 */
export async function runSandboxSeed(
  prisma: PrismaClient,
  env: NodeJS.ProcessEnv = process.env,
): Promise<SandboxSeedResult> {
  assertSafeSandboxSeedEnv(env);
  await assertSafeSandboxDatabase(prisma, env);

  const partnerSystem = resolvePartnerSystem(env);
  const rotateKey = (env['SANDBOX_ROTATE_KEY'] ?? '').trim().toLowerCase() === 'true';

  let systemUser = await prisma.user.findUnique({
    where: { email: SANDBOX_SYSTEM_USER_SEED.email },
    select: { id: true },
  });
  if (!systemUser) {
    const randomPassword = randomBytes(32).toString('hex');
    const passwordHash = await bcrypt.hash(randomPassword, SYSTEM_USER_PASSWORD_ROUNDS);
    systemUser = await prisma.user.create({
      data: {
        type: SANDBOX_SYSTEM_USER_SEED.type,
        name: SANDBOX_SYSTEM_USER_SEED.name,
        email: SANDBOX_SYSTEM_USER_SEED.email,
        phone: SANDBOX_SYSTEM_USER_SEED.phone,
        passwordHash,
        adminUser: { create: {} },
      },
      select: { id: true },
    });
  }

  const region = await prisma.region.upsert({
    where: { name: SANDBOX_REGION_SEED.name },
    update: {
      active: SANDBOX_REGION_SEED.active,
      maxDeliveryDistanceKm: SANDBOX_REGION_SEED.maxDeliveryDistanceKm,
    },
    create: {
      name: SANDBOX_REGION_SEED.name,
      active: SANDBOX_REGION_SEED.active,
      maxDeliveryDistanceKm: SANDBOX_REGION_SEED.maxDeliveryDistanceKm,
    },
    select: { id: true },
  });

  const serviceType = await prisma.serviceType.upsert({
    where: { code: SANDBOX_SERVICE_TYPE_SEED.code },
    update: {
      name: SANDBOX_SERVICE_TYPE_SEED.name,
      active: SANDBOX_SERVICE_TYPE_SEED.active,
    },
    create: {
      code: SANDBOX_SERVICE_TYPE_SEED.code,
      name: SANDBOX_SERVICE_TYPE_SEED.name,
      active: SANDBOX_SERVICE_TYPE_SEED.active,
    },
    select: { id: true },
  });

  let pricingTable = await prisma.pricingTable.findFirst({
    where: {
      regionId: region.id,
      serviceTypeId: serviceType.id,
      companyId: null,
      active: true,
    },
    select: { id: true },
  });
  if (!pricingTable) {
    pricingTable = await prisma.pricingTable.create({
      data: {
        regionId: region.id,
        serviceTypeId: serviceType.id,
        companyId: SANDBOX_PRICING_TABLE_SEED.companyId,
        baseFee: SANDBOX_PRICING_TABLE_SEED.baseFee,
        perKmFee: SANDBOX_PRICING_TABLE_SEED.perKmFee,
        minimumFee: SANDBOX_PRICING_TABLE_SEED.minimumFee,
        includedDistanceKm: SANDBOX_PRICING_TABLE_SEED.includedDistanceKm,
        returnFee: SANDBOX_PRICING_TABLE_SEED.returnFee,
        active: SANDBOX_PRICING_TABLE_SEED.active,
      },
      select: { id: true },
    });
  }

  await prisma.platformSettings.upsert({
    where: { id: SANDBOX_PLATFORM_SETTINGS_SEED.id },
    update: {
      driverCommissionPercentage: SANDBOX_PLATFORM_SETTINGS_SEED.driverCommissionPercentage,
      dispatchOfferTimeoutSeconds: SANDBOX_PLATFORM_SETTINGS_SEED.dispatchOfferTimeoutSeconds,
      acceptingOrders: SANDBOX_PLATFORM_SETTINGS_SEED.acceptingOrders,
      businessHoursEnabled: SANDBOX_PLATFORM_SETTINGS_SEED.businessHoursEnabled,
      aiqfomeDispatchDelayMinutes: SANDBOX_PLATFORM_SETTINGS_SEED.aiqfomeDispatchDelayMinutes,
      pickupAssignmentTimeoutMinutes: SANDBOX_PLATFORM_SETTINGS_SEED.pickupAssignmentTimeoutMinutes,
      collectionProximityRadiusMeters: SANDBOX_PLATFORM_SETTINGS_SEED.collectionProximityRadiusMeters,
      returnProximityRadiusMeters: SANDBOX_PLATFORM_SETTINGS_SEED.returnProximityRadiusMeters,
      locationSilenceAlertMinutes: SANDBOX_PLATFORM_SETTINGS_SEED.locationSilenceAlertMinutes,
      withdrawalWeekday: SANDBOX_PLATFORM_SETTINGS_SEED.withdrawalWeekday,
      updatedByUserId: systemUser.id,
    },
    create: {
      ...SANDBOX_PLATFORM_SETTINGS_SEED,
      updatedByUserId: systemUser.id,
    },
  });

  const company = await prisma.company.upsert({
    where: { document: SANDBOX_COMPANY_SEED.document },
    update: {
      legalName: SANDBOX_COMPANY_SEED.legalName,
      tradeName: SANDBOX_COMPANY_SEED.tradeName,
      status: SANDBOX_COMPANY_SEED.status,
      regionId: region.id,
      invoiceClosingMode: SANDBOX_COMPANY_SEED.invoiceClosingMode,
      invoiceClosingFrequency: SANDBOX_COMPANY_SEED.invoiceClosingFrequency,
      invoiceClosingWeekday: SANDBOX_COMPANY_SEED.invoiceClosingWeekday,
      invoiceClosingMonthDay: SANDBOX_COMPANY_SEED.invoiceClosingMonthDay,
      invoiceOverdueBlockAfterDays: SANDBOX_COMPANY_SEED.invoiceOverdueBlockAfterDays,
      approvedByUserId: systemUser.id,
    },
    create: {
      ...SANDBOX_COMPANY_SEED,
      regionId: region.id,
      approvedByUserId: systemUser.id,
      approvedAt: new Date(),
    },
    select: { id: true, tradeName: true },
  });

  const existingPrimaryAddress = await prisma.companyAddress.findFirst({
    where: { companyId: company.id, isPrimary: true },
    select: { id: true },
  });
  const primaryAddress = existingPrimaryAddress
    ? await prisma.companyAddress.update({
        where: { id: existingPrimaryAddress.id },
        data: { ...SANDBOX_PRIMARY_ADDRESS_SEED },
        select: { id: true },
      })
    : await prisma.companyAddress.create({
        data: {
          companyId: company.id,
          ...SANDBOX_PRIMARY_ADDRESS_SEED,
        },
        select: { id: true },
      });

  const existingActiveKey = await prisma.partnerApiKey.findFirst({
    where: {
      companyId: company.id,
      name: SANDBOX_API_KEY_SEED.name,
      status: 'ACTIVE',
    },
    orderBy: { createdAt: 'desc' },
    select: {
      id: true,
      keyPrefix: true,
      partnerSystem: true,
      scopes: true,
    },
  });

  if (existingActiveKey && !rotateKey) {
    return {
      systemUserId: systemUser.id,
      regionId: region.id,
      serviceTypeId: serviceType.id,
      pricingTableId: pricingTable.id,
      companyId: company.id,
      companyTradeName: company.tradeName,
      primaryAddressId: primaryAddress.id,
      apiKeyId: existingActiveKey.id,
      apiKeyAction: 'reused',
      partnerSystem: existingActiveKey.partnerSystem,
      keyPrefix: existingActiveKey.keyPrefix,
      scopes: existingActiveKey.scopes as PartnerApiScope[],
      rawApiKey: null,
    };
  }

  const generated = generatePartnerApiKey({ APP_ENVIRONMENT: 'sandbox' });
  const scopes = [...SANDBOX_API_KEY_SEED.scopes];

  const savedKey = await prisma.$transaction(async (tx) => {
    if (existingActiveKey) {
      await tx.partnerApiKey.updateMany({
        where: {
          companyId: company.id,
          name: SANDBOX_API_KEY_SEED.name,
          status: 'ACTIVE',
        },
        data: {
          status: 'REVOKED',
          revokedAt: new Date(),
          revokedByUserId: systemUser.id,
          revocationReason: 'Rotacionada via seed do Sandbox.',
        },
      });
    }

    return tx.partnerApiKey.create({
      data: {
        companyId: company.id,
        name: SANDBOX_API_KEY_SEED.name,
        partnerSystem,
        keyPrefix: generated.keyPrefix,
        keyHash: generated.keyHash,
        scopes,
        defaultServiceTypeId: serviceType.id,
        rateLimitPerMinute: SANDBOX_API_KEY_SEED.rateLimitPerMinute,
        status: 'ACTIVE',
        createdByUserId: systemUser.id,
      },
      select: { id: true, keyPrefix: true, partnerSystem: true, scopes: true },
    });
  });

  return {
    systemUserId: systemUser.id,
    regionId: region.id,
    serviceTypeId: serviceType.id,
    pricingTableId: pricingTable.id,
    companyId: company.id,
    companyTradeName: company.tradeName,
    primaryAddressId: primaryAddress.id,
    apiKeyId: savedKey.id,
    apiKeyAction: existingActiveKey ? 'rotated' : 'created',
    partnerSystem: savedKey.partnerSystem,
    keyPrefix: savedKey.keyPrefix,
    scopes: savedKey.scopes as PartnerApiScope[],
    rawApiKey: generated.rawKey,
  };
}
