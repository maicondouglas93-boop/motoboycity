import 'reflect-metadata';
import { PartnerMeController } from './partner-me.controller';
import {
  PARTNER_SCOPES_METADATA_KEY,
  getDefaultPartnerRateLimit,
} from '../partner-api.constants';
import type { AuthenticatedPartnerContext } from '../partner-api.types';

describe('PartnerMeController', () => {
  it('retorna identidade da empresa e metadados não sensíveis usando whitelist', () => {
    const controller = new PartnerMeController();
    const partnerWithExtraSecrets = {
      apiKeyId: 'key-1',
      keyPrefix: 'mbc_live_11223344',
      companyId: 'company-1',
      companyTradeName: 'Farmacia Exemplo Ltda',
      companyRegionId: 'region-1',
      partnerSystem: 'INOVAFARMA',
      scopes: ['deliveries:create', 'deliveries:read'],
      defaultServiceTypeId: '550e8400-e29b-41d4-a716-446655440000',
      rateLimitPerMinute: 120,
      apiKey: 'mbc_live_segredo_jamais_exposto',
      keyHash: 'hash_jamais_exposto',
      otherIntegration: 'OUTRO_ERP',
    } as AuthenticatedPartnerContext & Record<string, unknown>;

    const result = controller.me(partnerWithExtraSecrets);

    expect(result).toEqual({
      apiKeyId: 'key-1',
      keyPrefix: 'mbc_live_11223344',
      company: {
        id: 'company-1',
        tradeName: 'Farmacia Exemplo Ltda',
      },
      partnerSystem: 'INOVAFARMA',
      scopes: ['deliveries:create', 'deliveries:read'],
      defaultServiceTypeId: '550e8400-e29b-41d4-a716-446655440000',
      rateLimitPerMinute: 120,
    });

    const record = result as unknown as Record<string, unknown>;
    expect(record['apiKey']).toBeUndefined();
    expect(record['keyHash']).toBeUndefined();
    expect(record['companyRegionId']).toBeUndefined();
    expect(record['otherIntegration']).toBeUndefined();
  });

  it('aplica rateLimitPerMinute padrão quando a chave não define limite próprio', () => {
    const controller = new PartnerMeController();
    const result = controller.me({
      apiKeyId: 'key-2',
      keyPrefix: 'mbc_live_55667788',
      companyId: 'company-1',
      companyTradeName: 'Farmacia Exemplo Ltda',
      companyRegionId: 'region-1',
      partnerSystem: 'INOVAFARMA',
      scopes: ['deliveries:read'],
      defaultServiceTypeId: null,
      rateLimitPerMinute: null,
    });

    expect(result.rateLimitPerMinute).toBe(getDefaultPartnerRateLimit());
    expect(result.defaultServiceTypeId).toBeNull();
  });

  it('preserva exigência de escopo deliveries:read no handler me', () => {
    const scopes = Reflect.getMetadata(
      PARTNER_SCOPES_METADATA_KEY,
      PartnerMeController.prototype.me,
    );
    expect(scopes).toEqual(['deliveries:read']);
  });
});
