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

/**
 * Valida combinações de configuração no boot para garantir que o modo Sandbox
 * nunca seja inicializado com sinalizadores contraditórios ou dependentes de Redis.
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
  }

  return environment;
}
