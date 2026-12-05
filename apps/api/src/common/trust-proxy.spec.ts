import { resolveTrustProxy } from './trust-proxy';

describe('resolveTrustProxy', () => {
  it('retorna false quando TRUST_PROXY_HOPS está ausente, vazio, 0 ou false', () => {
    expect(resolveTrustProxy({})).toBe(false);
    expect(resolveTrustProxy({ TRUST_PROXY_HOPS: '' })).toBe(false);
    expect(resolveTrustProxy({ TRUST_PROXY_HOPS: '   ' })).toBe(false);
    expect(resolveTrustProxy({ TRUST_PROXY_HOPS: '0' })).toBe(false);
    expect(resolveTrustProxy({ TRUST_PROXY_HOPS: 'false' })).toBe(false);
    expect(resolveTrustProxy({ TRUST_PROXY_HOPS: 'FALSE' })).toBe(false);
  });

  it('retorna a quantidade inteira de hops entre 1 e 10', () => {
    expect(resolveTrustProxy({ TRUST_PROXY_HOPS: '1' })).toBe(1);
    expect(resolveTrustProxy({ TRUST_PROXY_HOPS: '2' })).toBe(2);
    expect(resolveTrustProxy({ TRUST_PROXY_HOPS: '10' })).toBe(10);
  });

  it('rejeita "true", "*" e valores inválidos ou fora do intervalo', () => {
    expect(() => resolveTrustProxy({ TRUST_PROXY_HOPS: 'true' })).toThrow();
    expect(() => resolveTrustProxy({ TRUST_PROXY_HOPS: 'TRUE' })).toThrow();
    expect(() => resolveTrustProxy({ TRUST_PROXY_HOPS: '*' })).toThrow();
    expect(() => resolveTrustProxy({ TRUST_PROXY_HOPS: '-1' })).toThrow();
    expect(() => resolveTrustProxy({ TRUST_PROXY_HOPS: '1.5' })).toThrow();
    expect(() => resolveTrustProxy({ TRUST_PROXY_HOPS: '11' })).toThrow();
    expect(() => resolveTrustProxy({ TRUST_PROXY_HOPS: 'loopback' })).toThrow();
  });
});
