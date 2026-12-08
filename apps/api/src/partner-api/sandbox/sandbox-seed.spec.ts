import type { PrismaClient } from '@prisma/client';
import { PartnerApiKeysService, verifyPartnerApiKeyHash } from '../services/partner-api-keys.service';
import {
  assertSafeSandboxDatabase,
  assertSafeSandboxSeedEnv,
  runSandboxSeed,
  SANDBOX_API_KEY_SEED,
  SANDBOX_COMPANY_SEED,
  SANDBOX_FORBIDDEN_PROD_ENV_KEYS,
  SANDBOX_PRIMARY_ADDRESS_SEED,
  SANDBOX_REGION_SEED,
  SANDBOX_SEED_CONFIRMATION_TOKEN,
  SANDBOX_SERVICE_TYPE_SEED,
  SANDBOX_SYSTEM_USER_SEED,
} from './sandbox-seed';

interface InMemoryStore {
  users: Array<Record<string, unknown>>;
  regions: Array<Record<string, unknown>>;
  serviceTypes: Array<Record<string, unknown>>;
  pricingTables: Array<Record<string, unknown>>;
  platformSettings: Array<Record<string, unknown>>;
  companies: Array<Record<string, unknown>>;
  companyAddresses: Array<Record<string, unknown>>;
  partnerApiKeys: Array<Record<string, unknown>>;
  drivers: Array<Record<string, unknown>>;
}

function createInMemoryPrisma(initial?: Partial<InMemoryStore>) {
  let seq = 0;
  const nextId = (prefix: string) => `${prefix}-${++seq}`;

  const store: InMemoryStore = {
    users: [...(initial?.users ?? [])],
    regions: [...(initial?.regions ?? [])],
    serviceTypes: [...(initial?.serviceTypes ?? [])],
    pricingTables: [...(initial?.pricingTables ?? [])],
    platformSettings: [...(initial?.platformSettings ?? [])],
    companies: [...(initial?.companies ?? [])],
    companyAddresses: [...(initial?.companyAddresses ?? [])],
    partnerApiKeys: [...(initial?.partnerApiKeys ?? [])],
    drivers: [...(initial?.drivers ?? [])],
  };

  let txClient: unknown = null;

  const client = {
    driver: {
      count: jest.fn(async () => store.drivers.length),
      create: jest.fn(),
    },
    user: {
      findUnique: jest.fn(async ({ where }: { where: { email: string } }) => {
        return store.users.find((u) => u['email'] === where.email) ?? null;
      }),
      create: jest.fn(async ({ data }: { data: Record<string, unknown> }) => {
        const record = { id: nextId('user'), ...data };
        store.users.push(record);
        return record;
      }),
    },
    region: {
      upsert: jest.fn(
        async ({
          where,
          update,
          create,
        }: {
          where: { name: string };
          update: Record<string, unknown>;
          create: Record<string, unknown>;
        }) => {
          const existing = store.regions.find((r) => r['name'] === where.name);
          if (existing) {
            Object.assign(existing, update);
            return existing;
          }
          const created = { id: nextId('region'), ...create };
          store.regions.push(created);
          return created;
        },
      ),
    },
    serviceType: {
      upsert: jest.fn(
        async ({
          where,
          update,
          create,
        }: {
          where: { code: string };
          update: Record<string, unknown>;
          create: Record<string, unknown>;
        }) => {
          const existing = store.serviceTypes.find((s) => s['code'] === where.code);
          if (existing) {
            Object.assign(existing, update);
            return existing;
          }
          const created = { id: nextId('stype'), ...create };
          store.serviceTypes.push(created);
          return created;
        },
      ),
    },
    pricingTable: {
      findFirst: jest.fn(async ({ where }: { where: Record<string, unknown> }) => {
        return (
          store.pricingTables.find(
            (pt) =>
              pt['regionId'] === where['regionId'] &&
              pt['serviceTypeId'] === where['serviceTypeId'] &&
              pt['companyId'] === where['companyId'] &&
              pt['active'] === where['active'],
          ) ?? null
        );
      }),
      create: jest.fn(async ({ data }: { data: Record<string, unknown> }) => {
        const created = { id: nextId('pricing'), ...data };
        store.pricingTables.push(created);
        return created;
      }),
    },
    platformSettings: {
      upsert: jest.fn(
        async ({
          where,
          update,
          create,
        }: {
          where: { id: string };
          update: Record<string, unknown>;
          create: Record<string, unknown>;
        }) => {
          const existing = store.platformSettings.find((ps) => ps['id'] === where.id);
          if (existing) {
            Object.assign(existing, update);
            return existing;
          }
          const created = { ...create };
          store.platformSettings.push(created);
          return created;
        },
      ),
    },
    company: {
      count: jest.fn(async ({ where }: { where?: { document?: { not?: string } } } = {}) => {
        const excludedDoc = where?.document?.not;
        if (!excludedDoc) return store.companies.length;
        return store.companies.filter((c) => c['document'] !== excludedDoc).length;
      }),
      upsert: jest.fn(
        async ({
          where,
          update,
          create,
        }: {
          where: { document: string };
          update: Record<string, unknown>;
          create: Record<string, unknown>;
        }) => {
          const existing = store.companies.find((c) => c['document'] === where.document);
          if (existing) {
            Object.assign(existing, update);
            return existing;
          }
          const created = { id: nextId('company'), ...create };
          store.companies.push(created);
          return created;
        },
      ),
    },
    companyAddress: {
      findFirst: jest.fn(async ({ where }: { where: Record<string, unknown> }) => {
        return (
          store.companyAddresses.find(
            (addr) =>
              addr['companyId'] === where['companyId'] &&
              addr['isPrimary'] === where['isPrimary'],
          ) ?? null
        );
      }),
      update: jest.fn(
        async ({ where, data }: { where: { id: string }; data: Record<string, unknown> }) => {
          const existing = store.companyAddresses.find((addr) => addr['id'] === where.id)!;
          Object.assign(existing, data);
          return existing;
        },
      ),
      create: jest.fn(async ({ data }: { data: Record<string, unknown> }) => {
        const created = { id: nextId('addr'), ...data };
        store.companyAddresses.push(created);
        return created;
      }),
    },
    partnerApiKey: {
      findFirst: jest.fn(async ({ where }: { where: Record<string, unknown> }) => {
        return (
          [...store.partnerApiKeys]
            .reverse()
            .find(
              (k) =>
                k['companyId'] === where['companyId'] &&
                k['name'] === where['name'] &&
                k['status'] === where['status'],
            ) ?? null
        );
      }),
      findUnique: jest.fn(async ({ where }: { where: { keyPrefix: string } }) => {
        const key = store.partnerApiKeys.find((k) => k['keyPrefix'] === where.keyPrefix);
        if (!key) return null;
        const company = store.companies.find((c) => c['id'] === key['companyId'])!;
        return {
          ...key,
          company: {
            id: company['id'],
            tradeName: company['tradeName'],
            status: company['status'],
            regionId: company['regionId'],
          },
        };
      }),
      updateMany: jest.fn(
        async ({
          where,
          data,
        }: {
          where: Record<string, unknown>;
          data: Record<string, unknown>;
        }) => {
          let count = 0;
          for (const key of store.partnerApiKeys) {
            const matchesId = where['id'] === undefined || key['id'] === where['id'];
            const matchesCompany =
              where['companyId'] === undefined || key['companyId'] === where['companyId'];
            const matchesName = where['name'] === undefined || key['name'] === where['name'];
            const matchesStatus =
              where['status'] === undefined || key['status'] === where['status'];
            if (matchesId && matchesCompany && matchesName && matchesStatus) {
              Object.assign(key, data);
              count += 1;
            }
          }
          return { count };
        },
      ),
      create: jest.fn(async ({ data }: { data: Record<string, unknown> }) => {
        const created = {
          id: nextId('pak'),
          expiresAt: null,
          lastUsedAt: null,
          createdAt: new Date(),
          revokedAt: null,
          revocationReason: null,
          ...data,
        };
        store.partnerApiKeys.push(created);
        return created;
      }),
    },
    $transaction: jest.fn(async (cb: (tx: unknown) => Promise<unknown>): Promise<unknown> =>
      cb(txClient),
    ),
  };
  txClient = client;

  return { prisma: client as unknown as PrismaClient & typeof client, store };
}

describe('sandbox-seed (Etapa 4)', () => {
  const validEnv = {
    APP_ENVIRONMENT: 'sandbox',
    SANDBOX_SEED_CONFIRM: SANDBOX_SEED_CONFIRMATION_TOKEN,
    DATABASE_URL: 'postgresql://sandbox:sandbox@ep-sandbox-pooler.local/neondb?sslmode=require',
    DIRECT_URL: 'postgresql://sandbox:sandbox@ep-sandbox-direct.local/neondb?sslmode=require',
    SANDBOX_DATABASE_ENDPOINT: 'ep-sandbox-pooler.local',
    SANDBOX_DIRECT_DATABASE_ENDPOINT: 'ep-sandbox-direct.local',
    SANDBOX_DATABASE_NAME: 'neondb',
  };

  describe('travas de segurança contra execução acidental em produção', () => {
    it('recusa sem APP_ENVIRONMENT=sandbox, sem confirmação ou sem DATABASE_URL', () => {
      expect(() => assertSafeSandboxSeedEnv({})).toThrow(/APP_ENVIRONMENT=sandbox/);
      expect(() =>
        assertSafeSandboxSeedEnv({ ...validEnv, APP_ENVIRONMENT: 'production' }),
      ).toThrow(/APP_ENVIRONMENT=sandbox/);
      expect(() =>
        assertSafeSandboxSeedEnv({ ...validEnv, APP_ENVIRONMENT: 'staging' }),
      ).toThrow(/APP_ENVIRONMENT inválido/);
      expect(() =>
        assertSafeSandboxSeedEnv({
          ...validEnv,
          SANDBOX_SEED_CONFIRM: undefined,
        }),
      ).toThrow(/SANDBOX_SEED_CONFIRM/);
      expect(() =>
        assertSafeSandboxSeedEnv({
          ...validEnv,
          DATABASE_URL: '   ',
        }),
      ).toThrow(/DATABASE_URL/);
    });

    it('recusa o destino direto divergente antes de usar Prisma', async () => {
      const { prisma } = createInMemoryPrisma();
      await expect(
        runSandboxSeed(prisma, { ...validEnv, DIRECT_URL: 'postgresql://fixture@other.invalid/neondb' }),
      ).rejects.toThrow(/DIRECT_URL não corresponde/);
      expect(prisma.driver.count).not.toHaveBeenCalled();
    });

    it('recusa se existir variável operacional de produção no ambiente', () => {
      for (const prodVar of SANDBOX_FORBIDDEN_PROD_ENV_KEYS) {
        expect(() =>
          assertSafeSandboxSeedEnv({
            ...validEnv,
            [prodVar]: 'prod-secret-value',
          }),
        ).toThrow(prodVar);
      }
    });

    it('aborta antes de gravar se o banco possuir motoboys ou outra empresa real', async () => {
      const withDriver = createInMemoryPrisma({
        drivers: [{ id: 'driver-real-1' }],
      });
      await expect(assertSafeSandboxDatabase(withDriver.prisma, validEnv)).rejects.toThrow(
        /motoboy/,
      );
      await expect(runSandboxSeed(withDriver.prisma, validEnv)).rejects.toThrow(/motoboy/);
      expect(withDriver.prisma.company.upsert).not.toHaveBeenCalled();

      const withOtherCompany = createInMemoryPrisma({
        companies: [{ id: 'real-comp-1', document: '12345678000199', tradeName: 'Real' }],
      });
      await expect(runSandboxSeed(withOtherCompany.prisma, validEnv)).rejects.toThrow(
        /outra\(s\) empresa/,
      );
      expect(withOtherCompany.prisma.company.upsert).not.toHaveBeenCalled();
    });
  });

  describe('execução, idempotência e rotação', () => {
    it('cria empresa fictícia, configuração completa e API Key mbc_test_ autenticável apenas no Sandbox', async () => {
      const { prisma, store } = createInMemoryPrisma();

      const result = await runSandboxSeed(prisma, validEnv);

      expect(result.apiKeyAction).toBe('created');
      expect(result.companyTradeName).toBe('Farmácia Sandbox Teste — NÃO OPERACIONAL');
      expect(result.partnerSystem).toBe(SANDBOX_API_KEY_SEED.defaultPartnerSystem);
      expect(result.scopes).toEqual(['deliveries:create', 'deliveries:read', 'deliveries:cancel']);
      expect(result.keyPrefix).toMatch(/^mbc_test_[0-9a-f]{8}$/);
      expect(result.rawApiKey).toMatch(/^mbc_test_[0-9a-f]{8}_[0-9a-f]{64}$/);

      expect(store.users).toHaveLength(1);
      expect(store.users[0]?.['email']).toBe(SANDBOX_SYSTEM_USER_SEED.email);
      expect(store.regions).toHaveLength(1);
      expect(store.regions[0]?.['name']).toBe(SANDBOX_REGION_SEED.name);
      expect(store.serviceTypes).toHaveLength(1);
      expect(store.serviceTypes[0]?.['code']).toBe(SANDBOX_SERVICE_TYPE_SEED.code);
      expect(store.pricingTables).toHaveLength(1);
      expect(store.pricingTables[0]).toMatchObject({
        baseFee: 10.0,
        perKmFee: 2.0,
        returnFee: 5.0,
        active: true,
      });
      expect(store.platformSettings).toHaveLength(1);
      expect(store.platformSettings[0]).toMatchObject({
        id: 'global',
        acceptingOrders: true,
        businessHoursEnabled: false,
        driverCommissionPercentage: 80.0,
        dispatchOfferTimeoutSeconds: 60,
      });
      expect(store.companies).toHaveLength(1);
      expect(store.companies[0]).toMatchObject({
        tradeName: SANDBOX_COMPANY_SEED.tradeName,
        document: SANDBOX_COMPANY_SEED.document,
        status: 'ACTIVE',
        invoiceClosingMode: 'MANUAL',
      });
      expect(store.companyAddresses).toHaveLength(1);
      expect(store.companyAddresses[0]).toMatchObject({
        ...SANDBOX_PRIMARY_ADDRESS_SEED,
        isPrimary: true,
      });

      // Nenhum vestigio da Nova Farma nem de motoboys reais
      expect(JSON.stringify(store)).not.toMatch(/nova\s*farma/i);
      expect(store.drivers).toHaveLength(0);

      // Segredo completo nao e gravado no banco (apenas prefixo + hash SHA-256)
      expect(store.partnerApiKeys).toHaveLength(1);
      const savedKey = store.partnerApiKeys[0]!;
      expect(JSON.stringify(savedKey)).not.toContain(result.rawApiKey!);
      expect(savedKey['keyPrefix']).toBe(result.keyPrefix);
      expect(verifyPartnerApiKeyHash(result.rawApiKey!, String(savedKey['keyHash']))).toBe(true);

      // Chave gerada autentica em APP_ENVIRONMENT=sandbox e falha com 401 em APP_ENVIRONMENT=production
      const keysService = new PartnerApiKeysService(prisma as never, { record: jest.fn() } as never);
      const originalAppEnv = process.env['APP_ENVIRONMENT'];
      try {
        process.env['APP_ENVIRONMENT'] = 'sandbox';
        const authContext = await keysService.authenticate(result.rawApiKey!);
        expect(authContext).toMatchObject({
          companyId: result.companyId,
          companyTradeName: 'Farmácia Sandbox Teste — NÃO OPERACIONAL',
          partnerSystem: SANDBOX_API_KEY_SEED.defaultPartnerSystem,
          keyPrefix: result.keyPrefix,
        });

        process.env['APP_ENVIRONMENT'] = 'production';
        await expect(keysService.authenticate(result.rawApiKey!)).rejects.toMatchObject({
          code: 'UNAUTHORIZED',
        });
      } finally {
        if (originalAppEnv === undefined) {
          delete process.env['APP_ENVIRONMENT'];
        } else {
          process.env['APP_ENVIRONMENT'] = originalAppEnv;
        }
      }
    });

    it('mantém idempotência estrita em execuções repetidas sem duplicar dados nem reexibir o segredo', async () => {
      const { prisma, store } = createInMemoryPrisma();

      const first = await runSandboxSeed(prisma, validEnv);
      const second = await runSandboxSeed(prisma, validEnv);

      expect(first.apiKeyAction).toBe('created');
      expect(second.apiKeyAction).toBe('reused');
      expect(second.rawApiKey).toBeNull();
      expect(second.apiKeyId).toBe(first.apiKeyId);
      expect(second.keyPrefix).toBe(first.keyPrefix);
      expect(second.companyId).toBe(first.companyId);

      expect(store.users).toHaveLength(1);
      expect(store.regions).toHaveLength(1);
      expect(store.serviceTypes).toHaveLength(1);
      expect(store.pricingTables).toHaveLength(1);
      expect(store.platformSettings).toHaveLength(1);
      expect(store.companies).toHaveLength(1);
      expect(store.companyAddresses).toHaveLength(1);
      expect(store.partnerApiKeys).toHaveLength(1);
    });

    it('revoga chave anterior e emite nova credencial mbc_test_ quando SANDBOX_ROTATE_KEY=true', async () => {
      const { prisma, store } = createInMemoryPrisma();

      const first = await runSandboxSeed(prisma, validEnv);
      const rotated = await runSandboxSeed(prisma, {
        ...validEnv,
        SANDBOX_ROTATE_KEY: 'true',
      });

      expect(rotated.apiKeyAction).toBe('rotated');
      expect(rotated.rawApiKey).toMatch(/^mbc_test_[0-9a-f]{8}_[0-9a-f]{64}$/);
      expect(rotated.rawApiKey).not.toBe(first.rawApiKey);
      expect(rotated.keyPrefix).not.toBe(first.keyPrefix);

      expect(store.partnerApiKeys).toHaveLength(2);
      expect(store.partnerApiKeys[0]?.['status']).toBe('REVOKED');
      expect(store.partnerApiKeys[1]?.['status']).toBe('ACTIVE');
    });
  });
});
