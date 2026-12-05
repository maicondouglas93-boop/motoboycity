const MAX_TRUSTED_PROXY_HOPS = 10;

/**
 * Resolve o valor seguro para `app.set('trust proxy', ...)` no Express.
 *
 * Nunca aceita `true` ou `*` porque isso instrui o Express a confiar em todo o
 * cabeçalho `X-Forwarded-For`, permitindo spoofing de IP por qualquer cliente.
 */
export function resolveTrustProxy(env: NodeJS.ProcessEnv = process.env): false | number {
  const raw = env['TRUST_PROXY_HOPS'];
  if (raw === undefined) {
    return false;
  }

  const trimmed = raw.trim();
  if (!trimmed || trimmed === '0' || trimmed.toLowerCase() === 'false') {
    return false;
  }

  if (!/^\d+$/.test(trimmed)) {
    throw new Error(
      `TRUST_PROXY_HOPS inválido (${JSON.stringify(raw)}): informe false/0 ou um inteiro de 1 a ${MAX_TRUSTED_PROXY_HOPS}. Valores como "true" ou "*" são proibidos por risco de spoofing em X-Forwarded-For.`,
    );
  }

  const hops = Number(trimmed);
  if (!Number.isInteger(hops) || hops < 1 || hops > MAX_TRUSTED_PROXY_HOPS) {
    throw new Error(
      `TRUST_PROXY_HOPS fora do intervalo (${hops}): informe um inteiro entre 1 e ${MAX_TRUSTED_PROXY_HOPS}.`,
    );
  }

  return hops;
}
