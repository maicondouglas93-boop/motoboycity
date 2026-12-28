import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import test from 'node:test';
import ts from 'typescript';
import { cloneElement, createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

const realRequire = createRequire(import.meta.url);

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
      createElement(
        'div',
        { 'data-slot': 'dialog-content', 'data-close-disabled': String(Boolean(closeDisabled)) },
        children,
      ),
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
  '@/components/ui/input': {
    Input: (props) => createElement('input', props),
  },
  '@/components/ui/label': {
    Label: makePassthrough('label'),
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
  '@motoboycity/api-client': {
    ApiError: class ApiError extends Error {},
  },
};

const moduleCache = new Map();

function loadSettingsModule(name, extension = 'tsx') {
  const key = `${name}.${extension}`;
  if (moduleCache.has(key)) return moduleCache.get(key);
  const source = readFileSync(
    new URL(`../src/components/settings/${key}`, import.meta.url),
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
  moduleCache.set(key, mod.exports);

  new Function('require', 'module', 'exports', compiled)(
    (dependency) => {
      if (dependency === './pricing-table-form') {
        return loadSettingsModule('pricing-table-form', 'ts');
      }
      if (dependency in uiMocks) {
        return uiMocks[dependency];
      }
      return realRequire(dependency);
    },
    mod,
    mod.exports,
  );
  moduleCache.set(key, mod.exports);
  return mod.exports;
}

const {
  createEditDraftFromPricingTable,
  buildUpdatePricingTablePayload,
  parseNonNegativeNumber,
  parseCommissionPercentage,
} = loadSettingsModule('pricing-table-form', 'ts');
const { EditPricingTableDialog } = loadSettingsModule('edit-pricing-table-dialog', 'tsx');

const generalTable = {
  id: 'pt-general-1',
  regionId: 'region-1',
  serviceTypeId: 'st-1',
  serviceTypeName: 'Moto',
  companyId: null,
  companyName: null,
  baseFee: 5.5,
  includedDistanceKm: 0,
  perKmFee: 1.75,
  minimumFee: 8,
  returnFee: null,
  driverCommissionPercentage: null,
  active: true,
  createdAt: '2026-01-01T00:00:00.000Z',
};

const companyTable = {
  id: 'pt-company-1',
  regionId: 'region-1',
  serviceTypeId: 'st-1',
  serviceTypeName: 'Moto',
  companyId: 'company-1',
  companyName: 'Loja Especial',
  baseFee: 6,
  includedDistanceKm: 2.5,
  perKmFee: 1.2,
  minimumFee: null,
  returnFee: 3.5,
  driverCommissionPercentage: 72.55,
  active: false,
  createdAt: '2026-01-02T00:00:00.000Z',
};

test('createEditDraftFromPricingTable pré-preenche valores decimais, zero e null', () => {
  assert.deepEqual(createEditDraftFromPricingTable(generalTable), {
    baseFee: '5,5',
    includedDistanceKm: '',
    perKmFee: '1,75',
    minimumFee: '8',
    returnFee: '',
    driverCommissionPercentage: '',
  });
  assert.deepEqual(createEditDraftFromPricingTable(companyTable), {
    baseFee: '6',
    includedDistanceKm: '2,5',
    perKmFee: '1,2',
    minimumFee: '',
    returnFee: '3,5',
    driverCommissionPercentage: '72,55',
  });
});

test('buildUpdatePricingTablePayload limpa opcionais com null/0 e omite comissão na tabela geral', () => {
  const result = buildUpdatePricingTablePayload(
    {
      baseFee: '0',
      includedDistanceKm: '',
      perKmFee: '2,50',
      minimumFee: '',
      returnFee: '',
      driverCommissionPercentage: '80',
    },
    generalTable,
  );

  assert.deepEqual(result, {
    ok: true,
    payload: {
      baseFee: 0,
      includedDistanceKm: 0,
      perKmFee: 2.5,
      minimumFee: null,
      returnFee: null,
    },
  });
});

test('buildUpdatePricingTablePayload valida comissão personalizada e preserva herança legada', () => {
  for (const [input, expected] of [
    ['0', 0],
    ['72,55', 72.55],
    ['100', 100],
  ]) {
    const valid = buildUpdatePricingTablePayload(
      { ...createEditDraftFromPricingTable(companyTable), driverCommissionPercentage: input },
      companyTable,
    );
    assert.equal(valid.ok, true);
    assert.equal(valid.payload.driverCommissionPercentage, expected);
  }

  for (const invalidInput of ['', '-1', '100,01', '72,555', 'abc']) {
    const invalid = buildUpdatePricingTablePayload(
      {
        ...createEditDraftFromPricingTable(companyTable),
        driverCommissionPercentage: invalidInput,
      },
      companyTable,
    );
    assert.equal(invalid.ok, false);
  }

  const legacyCustom = buildUpdatePricingTablePayload(
    {
      baseFee: '7',
      includedDistanceKm: '1',
      perKmFee: '2',
      minimumFee: '10',
      returnFee: '',
      driverCommissionPercentage: '',
    },
    { companyId: 'company-1', driverCommissionPercentage: null },
  );
  assert.deepEqual(legacyCustom, {
    ok: true,
    payload: {
      baseFee: 7,
      includedDistanceKm: 1,
      perKmFee: 2,
      minimumFee: 10,
      returnFee: null,
    },
  });
});

test('buildUpdatePricingTablePayload e parsers rejeitam valores negativos ou não numéricos', () => {
  assert.deepEqual(parseNonNegativeNumber(''), { status: 'empty' });
  assert.deepEqual(parseNonNegativeNumber('0'), { status: 'valid', value: 0 });
  assert.deepEqual(parseNonNegativeNumber('-1'), { status: 'invalid' });
  assert.deepEqual(parseNonNegativeNumber('1e5'), { status: 'invalid' });
  assert.deepEqual(parseCommissionPercentage('72,555'), { status: 'invalid', reason: 'decimals' });
  assert.deepEqual(parseCommissionPercentage('101'), { status: 'invalid', reason: 'range' });

  const cases = [
    { field: 'baseFee', value: '-1' },
    { field: 'baseFee', value: '' },
    { field: 'perKmFee', value: 'abc' },
    { field: 'includedDistanceKm', value: '-2' },
    { field: 'minimumFee', value: '-5' },
    { field: 'returnFee', value: '1,2,3' },
  ];
  for (const { field, value } of cases) {
    const result = buildUpdatePricingTablePayload(
      { ...createEditDraftFromPricingTable(generalTable), [field]: value },
      generalTable,
    );
    assert.equal(result.ok, false, `Expected failure for ${field}=${value}`);
  }
});

test('EditPricingTableDialog renderiza tabela geral sem bloco de comissão personalizada', () => {
  const html = renderToStaticMarkup(
    createElement(
      EditPricingTableDialog,
      {
        pricingTable: generalTable,
        globalCommissionPercentage: 80,
        onSave: async () => {},
      },
      createElement('button', { type: 'button' }, 'Editar'),
    ),
  );

  assert.match(html, /Editar tabela de preços/);
  assert.match(html, /Moto(?:<!-- -->)? · (?:<!-- -->)?Tabela geral(?:<!-- -->)? · (?:<!-- -->)?Ativa/);
  assert.match(html, /value="5,5"/);
  assert.match(html, /value="1,75"/);
  assert.match(html, /value="8"/);
  assert.match(html, /sem criar outra versão/);
  assert.doesNotMatch(html, /Divisão desta tabela personalizada/);
  assert.doesNotMatch(html, /Motoboy \(%\)/);
});

test('EditPricingTableDialog renderiza tabela de empresa com comissão personalizada e badge global', () => {
  const html = renderToStaticMarkup(
    createElement(
      EditPricingTableDialog,
      {
        pricingTable: companyTable,
        globalCommissionPercentage: 80,
        onSave: async () => {},
      },
      createElement('button', { type: 'button' }, 'Editar'),
    ),
  );

  assert.match(html, /Moto(?:<!-- -->)? · (?:<!-- -->)?Loja Especial(?:<!-- -->)? · (?:<!-- -->)?Inativa/);
  assert.match(html, /Divisão desta tabela personalizada/);
  assert.match(html, /Motoboy \(%\)/);
  assert.match(html, /Plataforma \(%\)/);
  assert.match(html, /value="72,55"/);
  assert.match(html, /value="27,45"/);
  assert.match(html, /Global:(?:<!-- -->)? (?:<!-- -->)?80(?:<!-- -->)?% \/(?:<!-- -->)? (?:<!-- -->)?20(?:<!-- -->)?%/);
});
