import {
  assertValidRuntimeEnvironment,
  isBackgroundJobsEnabled,
  isRedisEnabled,
  isSandboxEnvironment,
  resolveAppEnvironment,
} from './runtime-environment';

describe('runtime-environment', () => {
  const sandbox = {
    APP_ENVIRONMENT: 'sandbox',
    SANDBOX_DATABASE_ENDPOINT: 'sb-pool.example.invalid',
    SANDBOX_DIRECT_DATABASE_ENDPOINT: 'sb-direct.example.invalid:5444',
    SANDBOX_DATABASE_NAME: 'sb_test',
    DATABASE_URL: 'postgresql://fixture@sb-pool.example.invalid:5432/sb_test?sslmode=require',
    DIRECT_URL: 'postgresql://fixture@sb-direct.example.invalid:5444/sb_test',
  };

  it('mantém production por padrão quando APP_ENVIRONMENT está ausente ou vazio', () => {
    expect(resolveAppEnvironment({})).toBe('production');
    expect(resolveAppEnvironment({ APP_ENVIRONMENT: '' })).toBe('production');
    expect(resolveAppEnvironment({ APP_ENVIRONMENT: '   ' })).toBe('production');
    expect(isSandboxEnvironment({})).toBe(false);
    expect(isRedisEnabled({})).toBe(true);
    expect(isBackgroundJobsEnabled({})).toBe(true);
  });

  it('reconhece explicitamente production e sandbox (case-insensitive com trim)', () => {
    expect(resolveAppEnvironment({ APP_ENVIRONMENT: 'production' })).toBe('production');
    expect(resolveAppEnvironment({ APP_ENVIRONMENT: ' PRODUCTION ' })).toBe('production');
    expect(isSandboxEnvironment({ APP_ENVIRONMENT: 'production' })).toBe(false);
    expect(isRedisEnabled({ APP_ENVIRONMENT: 'production' })).toBe(true);
    expect(isBackgroundJobsEnabled({ APP_ENVIRONMENT: 'production' })).toBe(true);

    expect(resolveAppEnvironment({ APP_ENVIRONMENT: 'sandbox' })).toBe('sandbox');
    expect(resolveAppEnvironment({ APP_ENVIRONMENT: ' SaNdBoX ' })).toBe('sandbox');
    expect(isSandboxEnvironment({ APP_ENVIRONMENT: 'sandbox' })).toBe(true);
    expect(isRedisEnabled({ APP_ENVIRONMENT: 'sandbox' })).toBe(false);
    expect(isBackgroundJobsEnabled({ APP_ENVIRONMENT: 'sandbox' })).toBe(false);
  });

  it('nunca ativa sandbox a partir de NODE_ENV ou variáveis indiretas', () => {
    expect(resolveAppEnvironment({ NODE_ENV: 'sandbox' })).toBe('production');
    expect(resolveAppEnvironment({ NODE_ENV: 'development' })).toBe('production');
    expect(isSandboxEnvironment({ NODE_ENV: 'test', PARTNER_DOCS_ENABLED: 'true' })).toBe(false);
  });

  it('falha no boot para valores ambíguos ou desconhecidos em APP_ENVIRONMENT', () => {
    for (const ambiguousValue of ['true', '1', '0', 'sand', 'staging', 'homolog', 'dev', 'prod', 'sandbox-1']) {
      expect(() => resolveAppEnvironment({ APP_ENVIRONMENT: ambiguousValue })).toThrow(
        /APP_ENVIRONMENT inválido/,
      );
      expect(() => assertValidRuntimeEnvironment({ APP_ENVIRONMENT: ambiguousValue })).toThrow(
        /APP_ENVIRONMENT inválido/,
      );
    }
  });

  it('rejeita combinações contraditórias no modo sandbox', () => {
    expect(assertValidRuntimeEnvironment(sandbox)).toBe('sandbox');
    expect(
      assertValidRuntimeEnvironment({
        ...sandbox,
        PARTNER_RATE_LIMIT_FAILURE_MODE: 'fallback',
        ASAAS_ENVIRONMENT: 'sandbox',
      }),
    ).toBe('sandbox');

    expect(() =>
      assertValidRuntimeEnvironment({
        APP_ENVIRONMENT: 'sandbox',
        ASAAS_ENVIRONMENT: 'production',
      }),
    ).toThrow(/ASAAS_ENVIRONMENT=production/);

    expect(() =>
      assertValidRuntimeEnvironment({
        APP_ENVIRONMENT: 'sandbox',
        PARTNER_RATE_LIMIT_FAILURE_MODE: 'fail-closed',
      }),
    ).toThrow(/fail-closed/);
  });

  it.each([
    'SANDBOX_DATABASE_NAME',
    'SANDBOX_DATABASE_ENDPOINT',
    'SANDBOX_DIRECT_DATABASE_ENDPOINT',
    'DATABASE_URL',
    'DIRECT_URL',
  ])('rejeita a ausência de %s antes de inicializar o Sandbox', (variable) => {
    expect(() =>
      assertValidRuntimeEnvironment({ ...sandbox, [variable]: undefined }),
    ).toThrow(variable);
  });

  it.each([
    ['host pooled diferente', 'DATABASE_URL', 'postgresql://fixture@other.example.invalid/sb_test'],
    ['outro banco', 'DATABASE_URL', 'postgresql://fixture@sb-pool.example.invalid/other_db'],
    ['porta direta diferente', 'DIRECT_URL', 'postgresql://fixture@sb-direct.example.invalid/sb_test'],
    ['host substituído pela query', 'DATABASE_URL', sandbox.DATABASE_URL + '&host=other.example.invalid'],
    ['protocolo inválido', 'DATABASE_URL', 'https://sb-pool.example.invalid/sb_test'],
  ])('rejeita %s', (_case, variable, value) => {
    expect(() =>
      assertValidRuntimeEnvironment({ ...sandbox, [variable]: value }),
    ).toThrow(`${variable} não corresponde ao destino autorizado do Sandbox`);
  });

  it('recusa URL malformada sem incluir seu conteúdo na exceção', () => {
    expect(() =>
      assertValidRuntimeEnvironment({ ...sandbox, DATABASE_URL: 'postgresql://[fixture-invalida' }),
    ).toThrow(/^DATABASE_URL está inválida no Sandbox\.$/);
  });

  it('preserva a inicialização em produção sem as variáveis de banco do Sandbox', () => {
    expect(assertValidRuntimeEnvironment({ APP_ENVIRONMENT: 'production' })).toBe('production');
  });
});
