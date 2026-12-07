import {
  ConflictException,
  NotFoundException,
  UnprocessableEntityException,
} from '@nestjs/common';
import { Test, type TestingModule } from '@nestjs/testing';
import { AdminAuditService } from '../../admin/audit/admin-audit.service';
import { PrismaService } from '../../prisma/prisma.service';
import { PartnerApiException } from '../partner-api.exception';
import {
  extractPartnerKeyPrefix,
  generatePartnerApiKey,
  hashPartnerApiKey,
  PartnerApiKeysService,
  verifyPartnerApiKeyHash,
} from './partner-api-keys.service';

describe('PartnerApiKeysService', () => {
  let service: PartnerApiKeysService;
  let audit: { record: jest.Mock };
  let tx: {
    partnerApiKey: {
      create: jest.Mock;
      findFirst: jest.Mock;
      updateMany: jest.Mock;
    };
  };
  let prisma: {
    company: { findUnique: jest.Mock };
    serviceType: { findUnique: jest.Mock };
    pricingTable: { findFirst: jest.Mock };
    partnerApiKey: {
      findMany: jest.Mock;
      findUnique: jest.Mock;
      updateMany: jest.Mock;
    };
    $transaction: jest.Mock;
  };

  const now = new Date('2026-12-05T14:00:00.000Z');

  beforeEach(async () => {
    tx = {
      partnerApiKey: {
        create: jest.fn(),
        findFirst: jest.fn(),
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
      },
    };
    prisma = {
      company: { findUnique: jest.fn() },
      serviceType: { findUnique: jest.fn() },
      pricingTable: { findFirst: jest.fn() },
      partnerApiKey: {
        findMany: jest.fn(),
        findUnique: jest.fn(),
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
      },
      $transaction: jest.fn().mockImplementation(async (callback) => callback(tx)),
    };
    audit = { record: jest.fn().mockResolvedValue({ id: 'audit-1' }) };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        PartnerApiKeysService,
        { provide: PrismaService, useValue: prisma },
        { provide: AdminAuditService, useValue: audit },
      ],
    }).compile();

    service = module.get(PartnerApiKeysService);
  });

  describe('criptografia e formato da chave', () => {
    it('gera segredo com 256 bits (64 hex), prefixo de 17 chars e hash SHA-256 verificável', () => {
      const generated = generatePartnerApiKey();

      expect(generated.keyPrefix).toMatch(/^mbc_live_[0-9a-f]{8}$/);
      expect(generated.rawKey).toMatch(/^mbc_live_[0-9a-f]{8}_[0-9a-f]{64}$/);
      expect(generated.keyHash).toBe(hashPartnerApiKey(generated.rawKey));
      expect(generated.keyHash).toHaveLength(64);
      expect(extractPartnerKeyPrefix(generated.rawKey)).toBe(generated.keyPrefix);
      expect(verifyPartnerApiKeyHash(generated.rawKey, generated.keyHash)).toBe(true);
      expect(verifyPartnerApiKeyHash(`${generated.rawKey}x`, generated.keyHash)).toBe(false);
      expect(verifyPartnerApiKeyHash(generated.rawKey, 'hash-invalido')).toBe(false);
    });

    it('gera prefixo mbc_test_ em Sandbox e garante rejeição mútua com chaves mbc_live_ de Produção', async () => {
      const originalEnv = process.env['APP_ENVIRONMENT'];
      try {
        process.env['APP_ENVIRONMENT'] = 'sandbox';
        const sandboxKey = generatePartnerApiKey();
        expect(sandboxKey.keyPrefix).toMatch(/^mbc_test_[0-9a-f]{8}$/);
        expect(sandboxKey.rawKey).toMatch(/^mbc_test_[0-9a-f]{8}_[0-9a-f]{64}$/);
        expect(extractPartnerKeyPrefix(sandboxKey.rawKey)).toBe(sandboxKey.keyPrefix);

        const liveKey = generatePartnerApiKey({ APP_ENVIRONMENT: 'production' });
        expect(liveKey.keyPrefix).toMatch(/^mbc_live_[0-9a-f]{8}$/);
        expect(extractPartnerKeyPrefix(liveKey.rawKey)).toBeNull();

        await expect(service.authenticate(liveKey.rawKey)).rejects.toMatchObject({
          code: 'UNAUTHORIZED',
        });
        expect(prisma.partnerApiKey.findUnique).not.toHaveBeenCalled();

        // Mesmo que um registro legado exista no banco com outro prefixo, deve ser recusado.
        process.env['APP_ENVIRONMENT'] = 'production';
        expect(extractPartnerKeyPrefix(sandboxKey.rawKey)).toBeNull();
        await expect(service.authenticate(sandboxKey.rawKey)).rejects.toMatchObject({
          code: 'UNAUTHORIZED',
        });
        expect(prisma.partnerApiKey.findUnique).not.toHaveBeenCalled();
      } finally {
        if (originalEnv === undefined) {
          delete process.env['APP_ENVIRONMENT'];
        } else {
          process.env['APP_ENVIRONMENT'] = originalEnv;
        }
      }
    });
  });

  describe('createForCompany', () => {
    it('emite chave exibindo segredo apenas na resposta, grava somente hash e audita na mesma transação', async () => {
      prisma.company.findUnique.mockResolvedValue({
        id: 'company-1',
        regionId: 'region-1',
        tradeName: 'Farmacia Exemplo Ltda',
      });
      tx.partnerApiKey.create.mockImplementation(async ({ data }) => ({
        id: 'key-1',
        companyId: data.companyId,
        name: data.name,
        partnerSystem: data.partnerSystem,
        keyPrefix: data.keyPrefix,
        scopes: data.scopes,
        defaultServiceTypeId: data.defaultServiceTypeId,
        rateLimitPerMinute: data.rateLimitPerMinute,
        status: 'ACTIVE',
        expiresAt: data.expiresAt,
        lastUsedAt: null,
        createdAt: now,
        revokedAt: null,
        revocationReason: null,
      }));

      const result = await service.createForCompany(
        'company-1',
        {
          name: 'Inovafarma PDV',
          partnerSystem: 'INOVAFARMA',
          scopes: ['deliveries:create', 'deliveries:read'],
          rateLimitPerMinute: 90,
        },
        'admin-1',
      );

      expect(result.apiKey).toMatch(/^mbc_live_[0-9a-f]{8}_[0-9a-f]{64}$/);
      expect(result.key.keyPrefix).toBe(extractPartnerKeyPrefix(result.apiKey));
      expect('keyHash' in result.key).toBe(false);

      const createCall = tx.partnerApiKey.create.mock.calls[0]?.[0];
      expect(createCall.data.keyHash).toBe(hashPartnerApiKey(result.apiKey));
      expect(createCall.data.keyHash).not.toBe(result.apiKey);

      expect(audit.record).toHaveBeenCalledWith(
        expect.objectContaining({
          actorUserId: 'admin-1',
          action: 'PARTNER_API_KEY_CREATED',
          entityType: 'COMPANY',
          entityId: 'company-1',
          metadata: expect.objectContaining({
            partnerApiKeyId: 'key-1',
            keyPrefix: result.key.keyPrefix,
            partnerSystem: 'INOVAFARMA',
          }),
        }),
        tx,
      );
      expect(JSON.stringify(audit.record.mock.calls[0]?.[0])).not.toContain(result.apiKey);
    });

    it('rejeita defaultServiceTypeId inativo ou sem tabela de preço ativa', async () => {
      prisma.company.findUnique.mockResolvedValue({
        id: 'company-1',
        regionId: 'region-1',
        tradeName: 'Farmacia Exemplo Ltda',
      });
      prisma.serviceType.findUnique.mockResolvedValue({ id: 'st-1', active: false });

      await expect(
        service.createForCompany(
          'company-1',
          {
            name: 'PDV',
            partnerSystem: 'INOVAFARMA',
            scopes: ['deliveries:create'],
            defaultServiceTypeId: 'st-1',
          },
          'admin-1',
        ),
      ).rejects.toBeInstanceOf(UnprocessableEntityException);

      prisma.serviceType.findUnique.mockResolvedValue({ id: 'st-1', active: true });
      prisma.pricingTable.findFirst.mockResolvedValue(null);

      await expect(
        service.createForCompany(
          'company-1',
          {
            name: 'PDV',
            partnerSystem: 'INOVAFARMA',
            scopes: ['deliveries:create'],
            defaultServiceTypeId: 'st-1',
          },
          'admin-1',
        ),
      ).rejects.toBeInstanceOf(UnprocessableEntityException);
    });
  });

  describe('isolamento, revogação e rotação atômica', () => {
    it('rejeita revogação quando chave pertence a outra empresa (404)', async () => {
      tx.partnerApiKey.findFirst.mockResolvedValue(null);

      await expect(
        service.revokeForCompany('company-b', 'key-from-a', { reason: 'Teste' }, 'admin-1'),
      ).rejects.toBeInstanceOf(NotFoundException);

      expect(tx.partnerApiKey.findFirst).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { id: 'key-from-a', companyId: 'company-b' },
        }),
      );
    });

    it('rotaciona chave atomicamente revogando a anterior, criando nova e auditando na mesma transação', async () => {
      tx.partnerApiKey.findFirst.mockResolvedValue({
        id: 'key-old',
        companyId: 'company-1',
        name: 'Inovafarma PDV',
        partnerSystem: 'INOVAFARMA',
        keyPrefix: 'mbc_live_11112222',
        scopes: ['deliveries:create', 'deliveries:read'],
        defaultServiceTypeId: null,
        rateLimitPerMinute: 60,
        status: 'ACTIVE',
        expiresAt: null,
        lastUsedAt: null,
        createdAt: now,
        revokedAt: null,
        revocationReason: null,
        company: { tradeName: 'Farmacia Exemplo Ltda' },
      });
      tx.partnerApiKey.create.mockImplementation(async ({ data }) => ({
        id: 'key-new',
        companyId: data.companyId,
        name: data.name,
        partnerSystem: data.partnerSystem,
        keyPrefix: data.keyPrefix,
        scopes: data.scopes,
        defaultServiceTypeId: data.defaultServiceTypeId,
        rateLimitPerMinute: data.rateLimitPerMinute,
        status: 'ACTIVE',
        expiresAt: data.expiresAt,
        lastUsedAt: null,
        createdAt: now,
        revokedAt: null,
        revocationReason: null,
      }));

      const rotated = await service.rotateForCompany(
        'company-1',
        'key-old',
        { reason: 'Rotação preventiva' },
        'admin-1',
      );

      expect(rotated.revokedKeyId).toBe('key-old');
      expect(rotated.key.id).toBe('key-new');
      expect(rotated.apiKey).toMatch(/^mbc_live_[0-9a-f]{8}_[0-9a-f]{64}$/);
      expect(tx.partnerApiKey.updateMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { id: 'key-old', companyId: 'company-1', status: 'ACTIVE' },
          data: expect.objectContaining({ status: 'REVOKED' }),
        }),
      );
      expect(audit.record).toHaveBeenCalledWith(
        expect.objectContaining({
          action: 'PARTNER_API_KEY_ROTATED',
          entityId: 'company-1',
        }),
        tx,
      );
    });

    it('rejeita concorrência na rotação quando updateMany retorna count 0', async () => {
      tx.partnerApiKey.findFirst.mockResolvedValue({
        id: 'key-old',
        companyId: 'company-1',
        name: 'Inovafarma',
        partnerSystem: 'INOVAFARMA',
        keyPrefix: 'mbc_live_11112222',
        scopes: ['deliveries:read'],
        defaultServiceTypeId: null,
        rateLimitPerMinute: null,
        status: 'ACTIVE',
        expiresAt: null,
        lastUsedAt: null,
        createdAt: now,
        revokedAt: null,
        revocationReason: null,
        company: { tradeName: 'Farmacia Exemplo Ltda' },
      });
      tx.partnerApiKey.updateMany.mockResolvedValue({ count: 0 });

      await expect(
        service.rotateForCompany('company-1', 'key-old', {}, 'admin-1'),
      ).rejects.toBeInstanceOf(ConflictException);
      expect(tx.partnerApiKey.create).not.toHaveBeenCalled();
    });

    it('propaga falha de auditoria para rollback da transação na rotação', async () => {
      tx.partnerApiKey.findFirst.mockResolvedValue({
        id: 'key-old',
        companyId: 'company-1',
        name: 'Inovafarma',
        partnerSystem: 'INOVAFARMA',
        keyPrefix: 'mbc_live_11112222',
        scopes: ['deliveries:read'],
        defaultServiceTypeId: null,
        rateLimitPerMinute: null,
        status: 'ACTIVE',
        expiresAt: null,
        lastUsedAt: null,
        createdAt: now,
        revokedAt: null,
        revocationReason: null,
        company: { tradeName: 'Farmacia Exemplo Ltda' },
      });
      tx.partnerApiKey.create.mockResolvedValue({
        id: 'key-new',
        companyId: 'company-1',
        name: 'Inovafarma',
        partnerSystem: 'INOVAFARMA',
        keyPrefix: 'mbc_live_33334444',
        scopes: ['deliveries:read'],
        defaultServiceTypeId: null,
        rateLimitPerMinute: null,
        status: 'ACTIVE',
        expiresAt: null,
        lastUsedAt: null,
        createdAt: now,
        revokedAt: null,
        revocationReason: null,
      });
      audit.record.mockRejectedValue(new Error('audit failure'));

      await expect(
        service.rotateForCompany('company-1', 'key-old', {}, 'admin-1'),
      ).rejects.toThrow('audit failure');
    });
  });

  describe('authenticate', () => {
    it('autentica chave válida de empresa ativa e atualiza lastUsedAt', async () => {
      const generated = generatePartnerApiKey();
      prisma.partnerApiKey.findUnique.mockResolvedValue({
        id: 'key-1',
        keyPrefix: generated.keyPrefix,
        keyHash: generated.keyHash,
        companyId: 'company-1',
        partnerSystem: 'INOVAFARMA',
        scopes: ['deliveries:create', 'deliveries:read'],
        defaultServiceTypeId: null,
        rateLimitPerMinute: 100,
        status: 'ACTIVE',
        expiresAt: null,
        lastUsedAt: null,
        company: {
          id: 'company-1',
          tradeName: 'Farmacia Exemplo Ltda',
          status: 'ACTIVE',
          regionId: 'region-1',
        },
      });

      const context = await service.authenticate(generated.rawKey);
      expect(context).toEqual({
        apiKeyId: 'key-1',
        keyPrefix: generated.keyPrefix,
        companyId: 'company-1',
        companyTradeName: 'Farmacia Exemplo Ltda',
        companyRegionId: 'region-1',
        partnerSystem: 'INOVAFARMA',
        scopes: ['deliveries:create', 'deliveries:read'],
        defaultServiceTypeId: null,
        rateLimitPerMinute: 100,
      });
      expect(prisma.partnerApiKey.findUnique).toHaveBeenCalledWith(
        expect.objectContaining({
          select: expect.objectContaining({
            company: {
              select: { id: true, tradeName: true, status: true, regionId: true },
            },
          }),
        }),
      );
      expect(prisma.partnerApiKey.updateMany).toHaveBeenCalled();
    });

    it('rejeita chave malformada, revogada, expirada ou com hash inválido com 401', async () => {
      await expect(service.authenticate('chave-qualquer')).rejects.toMatchObject({
        code: 'UNAUTHORIZED',
      });

      const generated = generatePartnerApiKey();
      prisma.partnerApiKey.findUnique.mockResolvedValue({
        id: 'key-1',
        keyPrefix: generated.keyPrefix,
        keyHash: generated.keyHash,
        companyId: 'company-1',
        partnerSystem: 'INOVAFARMA',
        scopes: ['deliveries:read'],
        defaultServiceTypeId: null,
        rateLimitPerMinute: null,
        status: 'REVOKED',
        expiresAt: null,
        lastUsedAt: null,
        company: {
          id: 'company-1',
          tradeName: 'Farmacia Exemplo Ltda',
          status: 'ACTIVE',
          regionId: 'region-1',
        },
      });

      await expect(service.authenticate(generated.rawKey)).rejects.toBeInstanceOf(
        PartnerApiException,
      );

      prisma.partnerApiKey.findUnique.mockResolvedValue({
        id: 'key-1',
        keyPrefix: generated.keyPrefix,
        keyHash: generated.keyHash,
        companyId: 'company-1',
        partnerSystem: 'INOVAFARMA',
        scopes: ['deliveries:read'],
        defaultServiceTypeId: null,
        rateLimitPerMinute: null,
        status: 'ACTIVE',
        expiresAt: new Date(Date.now() - 10_000),
        lastUsedAt: null,
        company: {
          id: 'company-1',
          tradeName: 'Farmacia Exemplo Ltda',
          status: 'ACTIVE',
          regionId: 'region-1',
        },
      });

      await expect(service.authenticate(generated.rawKey)).rejects.toMatchObject({
        code: 'UNAUTHORIZED',
      });
    });

    it('rejeita empresa inativa ou suspensa com 403 COMPANY_NOT_ACTIVE', async () => {
      const generated = generatePartnerApiKey();
      prisma.partnerApiKey.findUnique.mockResolvedValue({
        id: 'key-1',
        keyPrefix: generated.keyPrefix,
        keyHash: generated.keyHash,
        companyId: 'company-1',
        partnerSystem: 'INOVAFARMA',
        scopes: ['deliveries:read'],
        defaultServiceTypeId: null,
        rateLimitPerMinute: null,
        status: 'ACTIVE',
        expiresAt: null,
        lastUsedAt: new Date(),
        company: {
          id: 'company-1',
          tradeName: 'Farmacia Exemplo Ltda',
          status: 'SUSPENDED',
          regionId: 'region-1',
        },
      });

      await expect(service.authenticate(generated.rawKey)).rejects.toMatchObject({
        code: 'COMPANY_NOT_ACTIVE',
      });
    });
  });
});
