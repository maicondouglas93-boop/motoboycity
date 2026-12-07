import { isSandboxEnvironment } from '../../common/runtime-environment';

const TRUE_VALUE = 'true';

/**
 * A documentação interativa da Partner API permanece desligada por padrão.
 * Ausência de `PARTNER_DOCS_ENABLED` ou qualquer valor distinto de `"true"`
 * mantém `/partner/docs` e `/partner/openapi.yaml` indisponíveis (HTTP 404).
 */
export function isPartnerDocsEnabled(env: NodeJS.ProcessEnv = process.env): boolean {
  return (env['PARTNER_DOCS_ENABLED'] ?? '').trim().toLowerCase() === TRUE_VALUE;
}

/**
 * O recurso "Try it out" inicia desabilitado por padrão e é bloqueado em
 * produção mesmo se `PARTNER_DOCS_TRY_IT_OUT_ENABLED=true` estiver presente,
 * exceto quando o ambiente explícito for Sandbox (`APP_ENVIRONMENT=sandbox`).
 */
export function isPartnerDocsTryItOutEnabled(env: NodeJS.ProcessEnv = process.env): boolean {
  const nodeEnv = (env['NODE_ENV'] ?? '').trim().toLowerCase();
  if (nodeEnv === 'production' && !isSandboxEnvironment(env)) {
    return false;
  }
  return (env['PARTNER_DOCS_TRY_IT_OUT_ENABLED'] ?? '').trim().toLowerCase() === TRUE_VALUE;
}

/**
 * CSP dedicada e restrita exclusivamente à rota HTML `/partner/docs`.
 * Mantém `script-src 'self'` sem `'unsafe-inline'`, `'unsafe-eval'` nem CDNs
 * externos, preservando a política global do `helmet()` intacta nas demais rotas.
 */
export function buildPartnerDocsCsp(env: NodeJS.ProcessEnv = process.env): string {
  const directives = [
    "default-src 'self'",
    "base-uri 'self'",
    "connect-src 'self'",
    "font-src 'self' data:",
    "form-action 'none'",
    "frame-ancestors 'none'",
    "img-src 'self' data:",
    "object-src 'none'",
    "script-src 'self'",
    "script-src-attr 'none'",
    "style-src 'self' 'unsafe-inline'",
  ];

  if ((env['NODE_ENV'] ?? '').trim().toLowerCase() === 'production') {
    directives.push('upgrade-insecure-requests');
  }

  return directives.join('; ');
}
