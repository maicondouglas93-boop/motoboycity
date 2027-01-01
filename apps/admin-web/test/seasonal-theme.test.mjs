import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import test from 'node:test';
import ts from 'typescript';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

const realRequire = createRequire(import.meta.url);

function loadPreviewComponent() {
  const source = readFileSync(
    new URL('../src/components/settings/seasonal-theme-preview.tsx', import.meta.url),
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
  const fakeStyles = new Proxy(
    {},
    {
      get: (_target, prop) => {
        if (prop === '__esModule') return true;
        if (prop === 'default') return fakeStyles;
        return String(prop);
      },
    },
  );

  new Function('require', 'module', 'exports', compiled)(
    (dependency) => {
      if (dependency === './seasonal-theme-preview.module.css') return fakeStyles;
      return realRequire(dependency);
    },
    mod,
    mod.exports,
  );
  return mod.exports.SeasonalThemePreview;
}

const SeasonalThemePreview = loadPreviewComponent();
const {
  SEASONAL_HOLIDAY_METADATA,
  computeEasterDate,
  getActiveSeasonalHolidayWindow,
  getNextSeasonalHoliday,
  resolveActiveSeasonalHoliday,
} = realRequire('@motoboycity/validation');

test('calcula corretamente datas móveis e fixas no calendário brasileiro', () => {
  assert.deepEqual(computeEasterDate(2026), { year: 2026, month: 4, day: 5 });
  assert.deepEqual(computeEasterDate(2027), { year: 2027, month: 3, day: 28 });

  assert.equal(resolveActiveSeasonalHoliday('NONE', new Date('2027-12-25T15:00:00Z')), null);
  assert.equal(resolveActiveSeasonalHoliday('PASCOA', new Date('2027-10-01T15:00:00Z')), 'PASCOA');
  assert.equal(
    resolveActiveSeasonalHoliday('AUTO', new Date('2027-02-09T15:00:00Z')),
    'CARNAVAL',
  );
  assert.equal(
    resolveActiveSeasonalHoliday('AUTO', new Date('2027-03-28T15:00:00Z')),
    'PASCOA',
  );
  assert.equal(
    resolveActiveSeasonalHoliday('AUTO', new Date('2027-05-09T15:00:00Z')),
    'DIA_DAS_MAES',
  );
  assert.equal(
    resolveActiveSeasonalHoliday('AUTO', new Date('2027-06-12T15:00:00Z')),
    'DIA_DOS_NAMORADOS',
  );
  assert.equal(
    resolveActiveSeasonalHoliday('AUTO', new Date('2027-06-24T15:00:00Z')),
    'FESTA_JUNINA',
  );
  assert.equal(
    resolveActiveSeasonalHoliday('AUTO', new Date('2027-08-08T15:00:00Z')),
    'DIA_DOS_PAIS',
  );
  assert.equal(
    resolveActiveSeasonalHoliday('AUTO', new Date('2027-12-25T15:00:00Z')),
    'NATAL',
  );
  assert.equal(
    resolveActiveSeasonalHoliday('AUTO', new Date('2027-01-01T15:00:00Z')),
    'ANO_NOVO',
  );
  assert.equal(resolveActiveSeasonalHoliday('AUTO', new Date('2027-04-20T15:00:00Z')), null);

  assert.deepEqual(getActiveSeasonalHolidayWindow(new Date('2026-12-30T15:00:00Z')), {
    theme: 'ANO_NOVO',
    startsOn: '2026-12-30',
    endsOn: '2027-01-03',
    deactivatesOn: '2027-01-04',
    label: '30/12 a 03/01',
  });
  assert.deepEqual(getActiveSeasonalHolidayWindow(new Date('2027-01-02T15:00:00Z')), {
    theme: 'ANO_NOVO',
    startsOn: '2026-12-30',
    endsOn: '2027-01-03',
    deactivatesOn: '2027-01-04',
    label: '30/12 a 03/01',
  });
  assert.equal(resolveActiveSeasonalHoliday('AUTO', new Date('2027-01-04T02:59:59Z')), 'ANO_NOVO');
  assert.equal(resolveActiveSeasonalHoliday('AUTO', new Date('2027-01-04T03:00:00Z')), null);
  assert.deepEqual(getNextSeasonalHoliday(new Date('2027-12-27T15:00:00Z')), {
    theme: 'ANO_NOVO',
    startsOn: '2027-12-30',
    endsOn: '2028-01-03',
    deactivatesOn: '2028-01-04',
    label: '30/12 a 03/01',
  });
});

test('renderiza prévia desligada sem banner temático', () => {
  const html = renderToStaticMarkup(
    createElement(SeasonalThemePreview, {
      holiday: null,
      animationsEnabled: true,
      customMessage: null,
    }),
  );

  assert.match(html, /Home das empresas sem enfeites/);
  assert.doesNotMatch(html, /role="region"/);
});

test('renderiza prévia com feriado, mensagem personalizada e respeito às animações', () => {
  const withAnim = renderToStaticMarkup(
    createElement(SeasonalThemePreview, {
      holiday: 'DIA_DAS_MAES',
      animationsEnabled: true,
      customMessage: 'Um feliz Dia das Mães para todas as parceiras!',
      note: 'Prévia de teste',
    }),
  );
  assert.match(withAnim, /Prévia do tema Dia das Mães/);
  assert.match(withAnim, /Um feliz Dia das Mães para todas as parceiras!/);
  assert.match(withAnim, /particleFall/);

  const staticHtml = renderToStaticMarkup(
    createElement(SeasonalThemePreview, {
      holiday: 'DIA_DOS_NAMORADOS',
      animationsEnabled: false,
      customMessage: null,
    }),
  );
  assert.match(staticHtml, new RegExp(SEASONAL_HOLIDAY_METADATA.DIA_DOS_NAMORADOS.defaultTitle));
  assert.doesNotMatch(staticHtml, /particleRise/);
});
