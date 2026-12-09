import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import test from 'node:test';
import ts from 'typescript';
import { cloneElement, createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import * as partnerKeyHelpers from '../src/lib/partner-api-keys.ts';

const realRequire = createRequire(import.meta.url);

const partnerTypesSource = readFileSync(
  new URL('../../../packages/types/src/partner-api.ts', import.meta.url),
  'utf8',
);
const compiledPartnerTypes = ts.transpileModule(partnerTypesSource, {
  compilerOptions: {
    module: ts.ModuleKind.CommonJS,
    target: ts.ScriptTarget.ES2022,
  },
}).outputText;
const partnerTypesMod = { exports: {} };
new Function('require', 'module', 'exports', compiledPartnerTypes)(
  (dependency) => realRequire(dependency),
  partnerTypesMod,
  partnerTypesMod.exports,
);

function makePassthrough(tag = 'div', fixedProps = {}) {
  return function Primitive({ children, ...rest }) {
    return createElement(tag, { ...fixedProps, ...rest }, children);
  };
}

const uiMocks = {
  '@/components/ui/dialog': {
    Dialog: ({ open, children }) =>
      createElement('div', { 'data-slot': 'dialog', 'data-open': String(Boolean(open)) }, children),
    DialogTrigger: ({ render, children }) =>
      render ? cloneElement(render, render.props, children) : createElement('button', null, children),
    DialogClose: ({ render, children }) =>
      render ? cloneElement(render, render.props, children) : createElement('button', null, children),
    DialogContent: ({ children, closeDisabled }) =>
      createElement('div', { 'data-slot': 'dialog-content', 'data-close-disabled': String(Boolean(closeDisabled)) }, children),
    DialogHeader: makePassthrough('div', { 'data-slot': 'dialog-header' }),
    DialogTitle: makePassthrough('h2', { 'data-slot': 'dialog-title' }),
    DialogDescription: makePassthrough('p', { 'data-slot': 'dialog-description' }),
    DialogBody: makePassthrough('div', { 'data-slot': 'dialog-body' }),
    DialogFooter: makePassthrough('div', { 'data-slot': 'dialog-footer' }),
  },
  '@/components/ui/button': {
    Button: ({ children, variant, size, ...rest }) =>
      createElement('button', { 'data-variant': variant, 'data-size': size, ...rest }, children),
  },
  '@/components/ui/badge': {
    Badge: ({ children, variant }) =>
      createElement('span', { 'data-slot': 'badge', 'data-variant': variant }, children),
  },
  '@/components/ui/checkbox': {
    Checkbox: ({ checked, disabled, className }) =>
      createElement('input', {
        type: 'checkbox',
        checked: Boolean(checked),
        disabled: Boolean(disabled),
        className,
        readOnly: true,
      }),
  },
  '@/components/ui/input': {
    Input: (props) => createElement('input', props),
  },
  '@/components/ui/label': {
    Label: makePassthrough('label'),
  },
  '@/components/ui/table': {
    Table: makePassthrough('table'),
    TableHeader: makePassthrough('thead'),
    TableBody: makePassthrough('tbody'),
    TableRow: makePassthrough('tr'),
    TableHead: makePassthrough('th'),
    TableCell: makePassthrough('td'),
  },
  '@/components/ui/action-feedback': {
    ActionFeedback: ({ tone, title, children }) =>
      createElement(
        'div',
        { 'data-slot': 'action-feedback', 'data-tone': tone },
        title ? createElement('strong', null, title) : null,
        children,
      ),
  },
  '@/components/ui/pending-button-label': {
    PendingButtonLabel: ({ pending, pendingLabel, children }) =>
      pending ? pendingLabel : children,
  },
  '@/components/ui/query-state': {
    QueryState: ({ kind, title, description }) =>
      createElement(
        'div',
        { 'data-slot': 'query-state', 'data-kind': kind },
        createElement('strong', null, title),
        description ? createElement('p', null, description) : null,
      ),
  },
  'lucide-react': new Proxy(
    {},
    {
      get: (_target, prop) =>
        function MockIcon(props) {
          return createElement('svg', { 'data-icon': String(prop), ...props });
        },
    },
  ),
  '@motoboycity/api-client': {
    ApiError: class ApiError extends Error {},
  },
  '@motoboycity/types': partnerTypesMod.exports,
  '@/lib/partner-api-keys': partnerKeyHelpers,
};

const moduleCache = new Map();

function loadComponent(name) {
  if (moduleCache.has(name)) return moduleCache.get(name);
  const source = readFileSync(
    new URL(`../src/components/partner-keys/${name}.tsx`, import.meta.url),
    'utf8',
  );
  const compiled = ts.transpileModule(source, {
    compilerOptions: {
      jsx: ts.JsxEmit.ReactJSX,
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
    },
  }).outputText;

  const mod = { exports: {} };
  moduleCache.set(name, mod.exports);

  new Function('require', 'module', 'exports', compiled)(
    (dependency) => {
      if (dependency.startsWith('./')) {
        return loadComponent(dependency.slice(2));
      }
      if (dependency in uiMocks) {
        return uiMocks[dependency];
      }
      return realRequire(dependency);
    },
    mod,
    mod.exports,
  );
  moduleCache.set(name, mod.exports);
  return mod.exports;
}

const { PartnerKeysTable } = loadComponent('partner-keys-table');
const { PartnerKeySecretDialog } = loadComponent('partner-key-secret-dialog');
const { CreatePartnerKeyDialog } = loadComponent('create-partner-key-dialog');
const { RevokePartnerKeyDialog } = loadComponent('revoke-partner-key-dialog');
const { RotatePartnerKeyDialog } = loadComponent('rotate-partner-key-dialog');

const NOW_MS = Date.parse('2026-12-05T15:00:00.000Z');

const ACTIVE_KEY = {
  id: 'key-active-1',
  companyId: 'company-1',
  name: 'InovaFarma Balcão',
  partnerSystem: 'INOVAFARMA',
  keyPrefix: 'mbc_live_abc12345',
  scopes: ['deliveries:create', 'deliveries:read', 'deliveries:cancel'],
  defaultServiceTypeId: 'svc-moto',
  rateLimitPerMinute: 120,
  status: 'ACTIVE',
  expiresAt: '2027-01-10T12:00:00.000Z',
  lastUsedAt: null,
  createdAt: '2026-12-01T10:00:00.000Z',
  revokedAt: null,
  revocationReason: null,
};

const EXPIRED_KEY = {
  ...ACTIVE_KEY,
  id: 'key-expired-2',
  name: 'ERP Legado',
  partnerSystem: 'GENERIC',
  keyPrefix: 'mbc_live_exp99999',
  scopes: ['deliveries:read', 'quotes:read'],
  defaultServiceTypeId: null,
  rateLimitPerMinute: null,
  expiresAt: '2026-12-04T12:00:00.000Z',
  lastUsedAt: '2026-12-03T18:30:00.000Z',
};

const REVOKED_KEY = {
  ...ACTIVE_KEY,
  id: 'key-revoked-3',
  name: 'Chave Antiga Loja 2',
  partnerSystem: 'INOVAFARMA',
  keyPrefix: 'mbc_live_rev00001',
  status: 'REVOKED',
  expiresAt: null,
  revokedAt: '2026-12-02T14:00:00.000Z',
  revocationReason: 'Substituída após auditoria mensal',
};

test('PartnerKeysTable exibe prefixo, escopos legíveis, status efetivo e ações apenas para chaves ACTIVE', () => {
  const secretToken = 'mbc_live_abc12345_SEGREDOSUPERSECRETO_999';
  const html = renderToStaticMarkup(
    createElement(PartnerKeysTable, {
      companyTradeName: 'Farmácia Central',
      keys: [ACTIVE_KEY, EXPIRED_KEY, REVOKED_KEY],
      serviceTypeNames: { 'svc-moto': 'Motoboy Padrão' },
      onRevoke: async () => REVOKED_KEY,
      onRotate: async () => {
        throw new Error('não deve rodar');
      },
      onRotated: () => {},
      nowMs: NOW_MS,
    }),
  );

  assert.match(html, /InovaFarma Balcão/);
  assert.match(html, /INOVAFARMA/);
  assert.match(html, /mbc_live_abc12345/);
  assert.match(html, /Criar entregas/);
  assert.match(html, /Consultar entregas/);
  assert.match(html, /Cancelar entregas/);
  assert.match(html, /Consultar cotações \(reservado\)/);
  assert.match(html, /Modalidade padrão: Motoboy Padrão/);
  assert.match(html, /120 req\/min/);
  assert.match(html, /Ativa/);
  assert.match(html, /Expirada/);
  assert.match(html, /Revogada/);
  assert.match(html, /Nunca utilizada/);
  assert.match(html, /Substituída após auditoria mensal/);
  assert.doesNotMatch(html, new RegExp(secretToken));

  // Apenas as duas chaves com status === 'ACTIVE' (ativa + expirada ainda não revogada) têm ações.
  const rotateMatches = html.match(/>Rotacionar</g) ?? [];
  const revokeMatches = html.match(/>Revogar</g) ?? [];
  assert.equal(rotateMatches.length, 2);
  assert.equal(revokeMatches.length, 2);
});

test('PartnerKeysTable exibe estado vazio amigável quando não há chaves', () => {
  const html = renderToStaticMarkup(
    createElement(PartnerKeysTable, {
      companyTradeName: 'Farmácia Central',
      keys: [],
      onRevoke: async () => REVOKED_KEY,
      onRotate: async () => {
        throw new Error('não deve rodar');
      },
      onRotated: () => {},
    }),
  );

  assert.match(html, /data-kind="empty"/);
  assert.match(html, /Nenhuma chave cadastrada/);
});

test('PartnerKeySecretDialog não renderiza quando fechado e exibe segredo único na criação e rotação', () => {
  const closedHtml = renderToStaticMarkup(
    createElement(PartnerKeySecretDialog, {
      issuedKey: null,
      onClose: () => {},
    }),
  );
  assert.equal(closedHtml, '');

  const createdHtml = renderToStaticMarkup(
    createElement(PartnerKeySecretDialog, {
      issuedKey: {
        kind: 'created',
        companyTradeName: 'Farmácia Central',
        key: ACTIVE_KEY,
        apiKey: 'mbc_live_abc12345_secret_once_created',
      },
      onClose: () => {},
    }),
  );

  assert.match(createdHtml, /Chave criada com sucesso/);
  assert.match(createdHtml, /Exibição única/);
  assert.match(createdHtml, /mbc_live_abc12345_secret_once_created/);
  assert.match(createdHtml, /mbc_live_abc12345/);
  assert.match(createdHtml, /Copiar chave/);
  assert.match(createdHtml, /Já salvei a chave/);

  const rotatedHtml = renderToStaticMarkup(
    createElement(PartnerKeySecretDialog, {
      issuedKey: {
        kind: 'rotated',
        companyTradeName: 'Farmácia Central',
        key: ACTIVE_KEY,
        apiKey: 'mbc_live_abc12345_secret_once_rotated',
      },
      onClose: () => {},
    }),
  );

  assert.match(rotatedHtml, /Chave rotacionada com sucesso/);
  assert.match(rotatedHtml, /mbc_live_abc12345_secret_once_rotated/);
});

test('CreatePartnerKeyDialog lista escopos, sugestões, modalidades ativas e aviso para empresa não ativa', () => {
  let createCalls = 0;
  const html = renderToStaticMarkup(
    createElement(CreatePartnerKeyDialog, {
      company: {
        id: 'company-2',
        tradeName: 'Drogaria Nova',
        status: 'SUSPENDED',
      },
      serviceTypes: [
        { id: 'svc-1', code: 'MOTO', name: 'Entrega Moto', active: true, createdAt: '' },
        { id: 'svc-2', code: 'VAN', name: 'Utilitário Inativo', active: false, createdAt: '' },
      ],
      onCreate: async () => {
        createCalls += 1;
        return { key: ACTIVE_KEY, apiKey: 'secret' };
      },
      onCreated: () => {},
    }),
  );

  assert.equal(createCalls, 0);
  assert.match(html, /Nova chave de API/);
  assert.match(html, /INOVAFARMA/);
  assert.match(html, /GENERIC/);
  assert.match(html, /Criar entregas/);
  assert.match(html, /Consultar entregas/);
  assert.match(html, /Cancelar entregas/);
  assert.match(html, /Consultar cotações \(reservado\)/);
  assert.match(html, /Reservado/);
  assert.match(html, /Entrega Moto/);
  assert.doesNotMatch(html, /Utilitário Inativo/);
  assert.match(html, /Suspensa/);
  assert.match(html, /60 \(padrão\)/);
});

test('RevokePartnerKeyDialog e RotatePartnerKeyDialog aplicam salvaguardas e ocultam ação para chave REVOKED', () => {
  let revokeCalls = 0;
  let rotateCalls = 0;

  assert.equal(
    renderToStaticMarkup(
      createElement(RevokePartnerKeyDialog, {
        companyTradeName: 'Farmácia Central',
        apiKeyItem: REVOKED_KEY,
        onRevoke: async () => REVOKED_KEY,
      }),
    ),
    '',
  );

  assert.equal(
    renderToStaticMarkup(
      createElement(RotatePartnerKeyDialog, {
        companyTradeName: 'Farmácia Central',
        apiKeyItem: REVOKED_KEY,
        onRotate: async () => {
          throw new Error('não deve rodar');
        },
        onRotated: () => {},
      }),
    ),
    '',
  );

  const revokeActiveHtml = renderToStaticMarkup(
    createElement(RevokePartnerKeyDialog, {
      companyTradeName: 'Farmácia Central',
      apiKeyItem: ACTIVE_KEY,
      onRevoke: async () => {
        revokeCalls += 1;
        return REVOKED_KEY;
      },
    }),
  );

  assert.equal(revokeCalls, 0);
  assert.match(revokeActiveHtml, /Ação irreversível/);
  assert.match(revokeActiveHtml, /401/);
  assert.match(revokeActiveHtml, /Motivo da revogação/);
  assert.match(revokeActiveHtml, /Confirmar revogação/);

  const rotateWithExpirationHtml = renderToStaticMarkup(
    createElement(RotatePartnerKeyDialog, {
      companyTradeName: 'Farmácia Central',
      apiKeyItem: ACTIVE_KEY,
      onRotate: async () => {
        rotateCalls += 1;
        return { revokedKeyId: ACTIVE_KEY.id, key: ACTIVE_KEY, apiKey: 'secret' };
      },
      onRotated: () => {},
    }),
  );

  assert.equal(rotateCalls, 0);
  assert.match(rotateWithExpirationHtml, /Substituição imediata/);
  assert.match(rotateWithExpirationHtml, /exibida uma única vez/);
  assert.match(rotateWithExpirationHtml, /Remover expiração/);

  const rotateWithoutExpirationHtml = renderToStaticMarkup(
    createElement(RotatePartnerKeyDialog, {
      companyTradeName: 'Farmácia Central',
      apiKeyItem: { ...ACTIVE_KEY, expiresAt: null },
      onRotate: async () => {
        throw new Error('não deve rodar');
      },
      onRotated: () => {},
    }),
  );

  assert.doesNotMatch(rotateWithoutExpirationHtml, /Remover expiração/);
});
