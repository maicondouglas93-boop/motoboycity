import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import test from 'node:test';
import ts from 'typescript';
import {
  DEFAULT_PARTNER_KEY_SCOPES,
  PARTNER_COMPANY_STATUS_LABEL,
  PARTNER_KEY_EFFECTIVE_STATUS_LABEL,
  PARTNER_KEY_STATUS_LABEL,
  PARTNER_SCOPE_META,
  buildCreatePartnerKeyPayload,
  buildRevokePartnerKeyPayload,
  buildRotatePartnerKeyPayload,
  filterAdminCompaniesForPartnerKeys,
  formatPartnerKeyDateTime,
  formatPartnerKeyLastUsed,
  formatPartnerScopeLabel,
  getPartnerKeyEffectiveStatus,
  isPartnerKeyExpired,
  parseDateTimeInputToIso,
  summarizePartnerKeys,
} from '../src/lib/partner-api-keys.ts';

const realRequire = createRequire(import.meta.url);

function loadAdminPartnerKeysModule(fetchImpl) {
  const apiErrorSource = readFileSync(
    new URL('../../../packages/api-client/src/api-error.ts', import.meta.url),
    'utf8',
  );
  const compiledApiError = ts.transpileModule(apiErrorSource, {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
    },
  }).outputText;

  const apiErrorMod = { exports: {} };
  new Function('require', 'module', 'exports', compiledApiError)(
    (dep) => {
      if (dep === './http') {
        return { notifyUnauthorized: () => apiErrorMod.exports.__onUnauthorized?.() };
      }
      return realRequire(dep);
    },
    apiErrorMod,
    apiErrorMod.exports,
  );

  const clientSource = readFileSync(
    new URL('../../../packages/api-client/src/admin-partner-keys.ts', import.meta.url),
    'utf8',
  );
  const compiledClient = ts.transpileModule(clientSource, {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
    },
  }).outputText;

  const clientMod = { exports: {} };
  new Function('require', 'module', 'exports', compiledClient)(
    (dep) => {
      if (dep === './api-error') return apiErrorMod.exports;
      if (dep === './http') return { apiFetch: fetchImpl };
      return realRequire(dep);
    },
    clientMod,
    clientMod.exports,
  );

  return {
    createAdminPartnerKeysApi: clientMod.exports.createAdminPartnerKeysApi,
    ApiError: apiErrorMod.exports.ApiError,
  };
}

const sampleCompanies = [
  {
    id: 'comp-1',
    tradeName: 'Farmácia São João',
    legalName: 'São João Comércio de Medicamentos Ltda',
    document: '12.345.678/0001-90',
    region: { name: 'Lajinha' },
  },
  {
    id: 'comp-2',
    tradeName: 'Empório Central',
    legalName: 'Central Alimentos ME',
    document: '98.765.432/0001-10',
    region: { name: 'Mutum' },
  },
  {
    id: 'comp-3',
    tradeName: 'Drogaria Vida',
    legalName: 'Vida Saúde Ltda',
    document: '55.444.333/0001-22',
    region: { name: 'Manhuaçu' },
  },
];

test('busca de empresas filtra por nome fantasia, razão social, documento (com/sem pontuação) e cidade sem mutar entrada', () => {
  const snapshot = sampleCompanies.map((c) => c.id);

  assert.deepEqual(
    filterAdminCompaniesForPartnerKeys(sampleCompanies, '').map((c) => c.id),
    ['comp-1', 'comp-2', 'comp-3'],
  );
  assert.deepEqual(
    filterAdminCompaniesForPartnerKeys(sampleCompanies, '  sao joao  ').map((c) => c.id),
    ['comp-1'],
  );
  assert.deepEqual(
    filterAdminCompaniesForPartnerKeys(sampleCompanies, 'Alimentos').map((c) => c.id),
    ['comp-2'],
  );
  assert.deepEqual(
    filterAdminCompaniesForPartnerKeys(sampleCompanies, 'manhuacu').map((c) => c.id),
    ['comp-3'],
  );
  assert.deepEqual(
    filterAdminCompaniesForPartnerKeys(sampleCompanies, '12345678000190').map((c) => c.id),
    ['comp-1'],
  );
  assert.deepEqual(
    filterAdminCompaniesForPartnerKeys(sampleCompanies, '98.765.432').map((c) => c.id),
    ['comp-2'],
  );
  assert.deepEqual(filterAdminCompaniesForPartnerKeys(sampleCompanies, 'inexistente'), []);

  // Imutabilidade da lista original
  assert.deepEqual(
    sampleCompanies.map((c) => c.id),
    snapshot,
  );
});

test('escopos e rótulos de status expõem descrições consistentes', () => {
  assert.deepEqual(DEFAULT_PARTNER_KEY_SCOPES, [
    'deliveries:create',
    'deliveries:read',
    'deliveries:cancel',
  ]);
  assert.equal(formatPartnerScopeLabel('deliveries:create'), 'Criar entregas');
  assert.equal(formatPartnerScopeLabel('deliveries:read'), 'Consultar entregas');
  assert.equal(formatPartnerScopeLabel('deliveries:cancel'), 'Cancelar entregas');
  assert.equal(PARTNER_SCOPE_META['quotes:read'].reserved, true);
  assert.equal(PARTNER_KEY_STATUS_LABEL.ACTIVE, 'Ativa');
  assert.equal(PARTNER_KEY_STATUS_LABEL.REVOKED, 'Revogada');
  assert.equal(PARTNER_KEY_EFFECTIVE_STATUS_LABEL.EXPIRED, 'Expirada');
  assert.equal(PARTNER_COMPANY_STATUS_LABEL.PENDING_APPROVAL, 'Pendente de aprovação');
});

test('status efetivo e resumo distinguem chaves ativas, expiradas e revogadas', () => {
  const nowMs = Date.parse('2026-12-05T15:00:00.000Z');
  const keys = [
    { status: 'ACTIVE', expiresAt: null },
    { status: 'ACTIVE', expiresAt: '2026-12-06T00:00:00.000Z' },
    { status: 'ACTIVE', expiresAt: '2026-12-05T15:00:00.000Z' },
    { status: 'REVOKED', expiresAt: '2026-12-04T00:00:00.000Z' },
  ];

  assert.equal(isPartnerKeyExpired(keys[0], nowMs), false);
  assert.equal(isPartnerKeyExpired(keys[1], nowMs), false);
  assert.equal(isPartnerKeyExpired(keys[2], nowMs), true);
  // Chave já revogada permanece REVOKED mesmo com data passada
  assert.equal(isPartnerKeyExpired(keys[3], nowMs), false);

  assert.equal(getPartnerKeyEffectiveStatus(keys[0], nowMs), 'ACTIVE');
  assert.equal(getPartnerKeyEffectiveStatus(keys[1], nowMs), 'ACTIVE');
  assert.equal(getPartnerKeyEffectiveStatus(keys[2], nowMs), 'EXPIRED');
  assert.equal(getPartnerKeyEffectiveStatus(keys[3], nowMs), 'REVOKED');

  assert.deepEqual(summarizePartnerKeys(keys, nowMs), {
    total: 4,
    active: 2,
    expired: 1,
    revoked: 1,
  });
});

test('formatação de datas usa fuso de São Paulo e trata nulos e inválidos', () => {
  assert.equal(formatPartnerKeyDateTime(null), '—');
  assert.equal(formatPartnerKeyDateTime('data-invalida'), '—');
  assert.equal(formatPartnerKeyLastUsed(null), 'Nunca utilizada');

  const formatted = formatPartnerKeyDateTime('2026-12-05T15:30:00.000Z');
  assert.match(formatted, /05\/12\/2026/);
  assert.match(formatted, /12:30/);
  assert.equal(formatPartnerKeyLastUsed('2026-12-05T15:30:00.000Z'), formatted);

  assert.equal(parseDateTimeInputToIso('   '), null);
  assert.equal(parseDateTimeInputToIso('invalido'), null);
  assert.equal(parseDateTimeInputToIso('2030-01-10T12:00:00-03:00'), '2030-01-10T15:00:00.000Z');
});

test('buildCreatePartnerKeyPayload valida entrada contra o schema oficial de criação', () => {
  const validMinimal = buildCreatePartnerKeyPayload({
    name: '  Integração ERP Matriz  ',
    partnerSystem: ' inovafarma ',
    scopes: ['deliveries:create', 'deliveries:read', 'deliveries:create'],
    defaultServiceTypeId: '',
    rateLimitPerMinute: '',
    expiresAt: '',
  });
  assert.equal(validMinimal.ok, true);
  assert.deepEqual(validMinimal.data, {
    name: 'Integração ERP Matriz',
    partnerSystem: 'INOVAFARMA',
    scopes: ['deliveries:create', 'deliveries:read'],
  });

  const futureIso = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString();
  const validComplete = buildCreatePartnerKeyPayload({
    name: 'ERP Loja 01',
    partnerSystem: 'inovafarma_pdv',
    scopes: ['deliveries:read'],
    defaultServiceTypeId: '11111111-1111-4111-8111-111111111111',
    rateLimitPerMinute: '120',
    expiresAt: futureIso,
  });
  assert.equal(validComplete.ok, true);
  assert.deepEqual(validComplete.data, {
    name: 'ERP Loja 01',
    partnerSystem: 'INOVAFARMA_PDV',
    scopes: ['deliveries:read'],
    defaultServiceTypeId: '11111111-1111-4111-8111-111111111111',
    rateLimitPerMinute: 120,
    expiresAt: futureIso,
  });

  const invalidRate = buildCreatePartnerKeyPayload({
    name: 'Chave',
    partnerSystem: 'INOVAFARMA',
    scopes: ['deliveries:read'],
    rateLimitPerMinute: '12.5',
  });
  assert.equal(invalidRate.ok, false);
  assert.ok(invalidRate.fieldErrors.rateLimitPerMinute);

  const invalidOutOfRangeRate = buildCreatePartnerKeyPayload({
    name: 'Chave',
    partnerSystem: 'INOVAFARMA',
    scopes: ['deliveries:read'],
    rateLimitPerMinute: 1500,
  });
  assert.equal(invalidOutOfRangeRate.ok, false);
  assert.ok(invalidOutOfRangeRate.fieldErrors.rateLimitPerMinute);

  const pastDate = buildCreatePartnerKeyPayload({
    name: 'Chave',
    partnerSystem: 'INOVAFARMA',
    scopes: ['deliveries:read'],
    expiresAt: '2020-01-01T10:00:00.000Z',
  });
  assert.equal(pastDate.ok, false);
  assert.ok(pastDate.fieldErrors.expiresAt);

  const emptyScopes = buildCreatePartnerKeyPayload({
    name: 'Chave',
    partnerSystem: 'INOVAFARMA',
    scopes: [],
  });
  assert.equal(emptyScopes.ok, false);
  assert.ok(emptyScopes.fieldErrors.scopes);

  const badSystem = buildCreatePartnerKeyPayload({
    name: 'Chave',
    partnerSystem: 'erp-com-hifen',
    scopes: ['deliveries:read'],
  });
  assert.equal(badSystem.ok, false);
  assert.ok(badSystem.fieldErrors.partnerSystem);
});

test('buildRevokePartnerKeyPayload e buildRotatePartnerKeyPayload seguem os contratos Zod', () => {
  const badRevoke = buildRevokePartnerKeyPayload({ reason: 'ab' });
  assert.equal(badRevoke.ok, false);
  assert.ok(badRevoke.fieldErrors.reason);

  const okRevoke = buildRevokePartnerKeyPayload({ reason: '  Chave comprometida em estação  ' });
  assert.equal(okRevoke.ok, true);
  assert.deepEqual(okRevoke.data, { reason: 'Chave comprometida em estação' });

  const emptyRotate = buildRotatePartnerKeyPayload({});
  assert.equal(emptyRotate.ok, true);
  assert.deepEqual(emptyRotate.data, {});

  const clearRotate = buildRotatePartnerKeyPayload({
    reason: 'Rotação mensal',
    clearExpiration: true,
    expiresAt: '2020-01-01T00:00:00.000Z',
  });
  assert.equal(clearRotate.ok, true);
  assert.deepEqual(clearRotate.data, { reason: 'Rotação mensal', expiresAt: null });

  const badRotateDate = buildRotatePartnerKeyPayload({ expiresAt: 'invalido' });
  assert.equal(badRotateDate.ok, false);
  assert.ok(badRotateDate.fieldErrors.expiresAt);
});

test('createAdminPartnerKeysApi envia método, rota, headers e propaga ApiError corretamente', async () => {
  const requests = [];
  let nextResponse = { ok: true, status: 200, body: [] };

  const mockFetch = async (url, init = {}) => {
    requests.push({ url, init });
    return {
      ok: nextResponse.ok,
      status: nextResponse.status,
      json: async () => nextResponse.body,
    };
  };

  const { createAdminPartnerKeysApi, ApiError } = loadAdminPartnerKeysModule(mockFetch);
  const api = createAdminPartnerKeysApi({ baseUrl: 'http://localhost:3333' });

  // list
  nextResponse = { ok: true, status: 200, body: [{ id: 'key-1' }] };
  const listed = await api.list('jwt-admin', 'comp/1');
  assert.deepEqual(listed, [{ id: 'key-1' }]);
  assert.equal(requests[0].url, 'http://localhost:3333/admin/companies/comp%2F1/partner-keys');
  assert.deepEqual(requests[0].init.headers, { Authorization: 'Bearer jwt-admin' });

  // create
  nextResponse = { ok: true, status: 201, body: { key: { id: 'key-2' }, apiKey: 'raw-once' } };
  const created = await api.create('jwt-admin', 'comp-1', {
    name: 'PDV Principal',
    partnerSystem: 'INOVAFARMA',
    scopes: ['deliveries:read'],
  });
  assert.equal(created.key.id, 'key-2');
  assert.equal(requests[1].url, 'http://localhost:3333/admin/companies/comp-1/partner-keys');
  assert.equal(requests[1].init.method, 'POST');
  assert.deepEqual(requests[1].init.headers, {
    Authorization: 'Bearer jwt-admin',
    'Content-Type': 'application/json',
  });
  assert.equal(
    requests[1].init.body,
    JSON.stringify({
      name: 'PDV Principal',
      partnerSystem: 'INOVAFARMA',
      scopes: ['deliveries:read'],
    }),
  );

  // revoke
  nextResponse = { ok: true, status: 200, body: { id: 'key-2', status: 'REVOKED' } };
  const revoked = await api.revoke('jwt-admin', 'comp-1', 'key-2', { reason: 'Troca de servidor' });
  assert.equal(revoked.status, 'REVOKED');
  assert.equal(
    requests[2].url,
    'http://localhost:3333/admin/companies/comp-1/partner-keys/key-2/revoke',
  );
  assert.equal(requests[2].init.method, 'PATCH');
  assert.equal(requests[2].init.body, JSON.stringify({ reason: 'Troca de servidor' }));

  // rotate (com default {})
  nextResponse = {
    ok: true,
    status: 200,
    body: { revokedKeyId: 'key-2', key: { id: 'key-3' }, apiKey: 'new-once' },
  };
  const rotated = await api.rotate('jwt-admin', 'comp-1', 'key-2');
  assert.equal(rotated.revokedKeyId, 'key-2');
  assert.equal(
    requests[3].url,
    'http://localhost:3333/admin/companies/comp-1/partner-keys/key-2/rotate',
  );
  assert.equal(requests[3].init.method, 'POST');
  assert.equal(requests[3].init.body, '{}');

  // erro da API propagado via ApiError
  nextResponse = {
    ok: false,
    status: 422,
    body: { message: 'Modalidade sem tabela ativa.', code: 'UNPROCESSABLE_ENTITY' },
  };
  await assert.rejects(
    () =>
      api.create('jwt-admin', 'comp-1', {
        name: 'PDV',
        partnerSystem: 'INOVAFARMA',
        scopes: ['deliveries:read'],
      }),
    (err) => err instanceof ApiError && err.status === 422 && err.message.includes('Modalidade'),
  );
});
