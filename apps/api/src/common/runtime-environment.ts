import { ForbiddenException } from '@nestjs/common';

export type AppEnvironment = 'production' | 'sandbox';

export const SANDBOX_ENVIRONMENT_HEADER = 'X-MotoBoyCity-Environment';

/**
 * Resolve explicitamente o ambiente de execução da API.
 *
 * A ausência de `APP_ENVIRONMENT` (ou string vazia) preserva integralmente o
 * comportamento padrão de `'production'`. Valores ambíguos ou desconhecidos
 * falham imediatamente (fail-fast) para impedir ativação acidental do Sandbox
 * ou comportamento indefinido.
 */
export function resolveAppEnvironment(env: NodeJS.ProcessEnv = process.env): AppEnvironment {
  const raw = env['APP_ENVIRONMENT'];
  if (raw === undefined) {
    return 'production';
  }

  const normalized = raw.trim().toLowerCase();
  if (!normalized || normalized === 'production') {
    return 'production';
  }

  if (normalized === 'sandbox') {
    return 'sandbox';
  }

  throw new Error(
    `APP_ENVIRONMENT inválido (${JSON.stringify(raw)}): utilize "production" ou "sandbox".`,
  );
}

export function isSandboxEnvironment(env: NodeJS.ProcessEnv = process.env): boolean {
  return resolveAppEnvironment(env) === 'sandbox';
}

export function isRedisEnabled(env: NodeJS.ProcessEnv = process.env): boolean {
  return !isSandboxEnvironment(env);
}

export function isBackgroundJobsEnabled(env: NodeJS.ProcessEnv = process.env): boolean {
  return !isSandboxEnvironment(env);
}

export function assertNotSandboxOperation(
  operation: string,
  env: NodeJS.ProcessEnv = process.env,
): void {
  if (isSandboxEnvironment(env)) {
    throw new ForbiddenException(
      `Operação "${operation}" bloqueada no ambiente Sandbox (APP_ENVIRONMENT=sandbox).`,
    );
  }
}

const DATABASE_ENDPOINT_OVERRIDES = new Set([
  'host',
  'hostaddr',
  'port',
  'dbname',
  'database',
  'service',
  'socket',
]);

function parseSandboxUrl(value: string | undefined, variable: string, prefix = ''): URL {
  if (!value?.trim()) throw new Error(`${variable} é obrigatória no Sandbox.`);
  try {
    return new URL(prefix + value.trim());
  } catch {
    throw new Error(`${variable} está inválida no Sandbox.`);
  }
}

function assertSandboxDatabaseTarget(
  env: NodeJS.ProcessEnv,
  urlVariable: 'DATABASE_URL' | 'DIRECT_URL',
  endpointVariable: 'SANDBOX_DATABASE_ENDPOINT' | 'SANDBOX_DIRECT_DATABASE_ENDPOINT',
  databaseName: string,
): void {
  const endpoint = parseSandboxUrl(env[endpointVariable], endpointVariable, 'postgresql://');
  if (
    !endpoint.hostname ||
    endpoint.username ||
    endpoint.password ||
    endpoint.pathname ||
    endpoint.search ||
    endpoint.hash
  ) {
    throw new Error(`${endpointVariable} deve conter apenas host e porta opcional.`);
  }

  const target = parseSandboxUrl(env[urlVariable], urlVariable);
  const overridesEndpoint = [...target.searchParams.keys()].some((parameter) =>
    DATABASE_ENDPOINT_OVERRIDES.has(parameter.toLowerCase()),
  );
  if (
    !['postgres:', 'postgresql:'].includes(target.protocol) ||
    target.hostname.toLowerCase() !== endpoint.hostname.toLowerCase() ||
    (target.port || '5432') !== (endpoint.port || '5432') ||
    target.pathname !== `/${encodeURIComponent(databaseName)}` ||
    target.hash ||
    overridesEndpoint
  ) {
    throw new Error(`${urlVariable} não corresponde ao destino autorizado do Sandbox.`);
  }
}

/**
 * Valida a configuração de isolamento e os destinos PostgreSQL do Sandbox.
 */
export function assertValidRuntimeEnvironment(env: NodeJS.ProcessEnv = process.env): AppEnvironment {
  const environment = resolveAppEnvironment(env);
  if (environment === 'sandbox') {
    const asaasEnvironment = (env['ASAAS_ENVIRONMENT'] ?? '').trim().toLowerCase();
    if (asaasEnvironment === 'production') {
      throw new Error(
        'Configuração inválida no Sandbox: ASAAS_ENVIRONMENT=production é proibido com APP_ENVIRONMENT=sandbox.',
      );
    }

    const rateLimitFailureMode = (env['PARTNER_RATE_LIMIT_FAILURE_MODE'] ?? '').trim().toLowerCase();
    if (rateLimitFailureMode === 'fail-closed') {
      throw new Error(
        'Configuração inválida no Sandbox: PARTNER_RATE_LIMIT_FAILURE_MODE=fail-closed é incompatível sem Redis externo (use "fallback" ou omita).',
      );
    }

    const databaseName = env['SANDBOX_DATABASE_NAME']?.trim();
    if (!databaseName) throw new Error('SANDBOX_DATABASE_NAME é obrigatória no Sandbox.');
    assertSandboxDatabaseTarget(env, 'DATABASE_URL', 'SANDBOX_DATABASE_ENDPOINT', databaseName);
    assertSandboxDatabaseTarget(env, 'DIRECT_URL', 'SANDBOX_DIRECT_DATABASE_ENDPOINT', databaseName);
  }

  return environment;
}
