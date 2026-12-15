import { Controller, Get } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import { ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler';
import * as fs from 'node:fs';
import request from 'supertest';
import { configureApiHttp } from '../../common/configure-api-http';
import { PartnerMeController } from '../controllers/partner-me.controller';
import { PartnerApiKeyGuard } from '../guards/partner-api-key.guard';
import { PartnerRateLimitGuard } from '../guards/partner-rate-limit.guard';
import { PartnerScopesGuard } from '../guards/partner-scopes.guard';
import { PartnerExceptionFilter } from '../partner-api.exception';
import type { PartnerHttpRequest } from '../partner-api.types';
import { buildPartnerDocsCsp, isPartnerDocsEnabled, isPartnerDocsTryItOutEnabled } from './partner-docs.config';
import {
  PARTNER_DOCS_ASSETS_THROTTLE,
  PARTNER_DOCS_THROTTLE,
  PartnerDocsController,
} from './partner-docs.controller';
import {
  ALLOWED_SWAGGER_UI_ASSETS,
  clearPartnerDocsCache,
  resolvePartnerOpenApiPath,
} from './partner-docs.loader';

const TEST_TRUST_KEY = 'partner_docs_test_guard';

@Controller('health')
class HealthStubController {
  @Get()
  check() {
    return { status: 'ok' };
  }
}

describe('PartnerDocsController e segurança Swagger UI / OpenAPI', () => {
  const originalDocsEnabled = process.env['PARTNER_DOCS_ENABLED'];
  const originalTryItOutEnabled = process.env['PARTNER_DOCS_TRY_IT_OUT_ENABLED'];
  const originalNodeEnv = process.env['NODE_ENV'];
  const originalAppEnv = process.env['APP_ENVIRONMENT'];
  const originalTrustProxy = process.env['TRUST_PROXY_HOPS'];

  let app: NestExpressApplication;

  function restoreEnv(): void {
    const restoreVar = (key: string, original: string | undefined) => {
      if (original === undefined) {
        delete process.env[key];
      } else {
        process.env[key] = original;
      }
    };
    restoreVar('PARTNER_DOCS_ENABLED', originalDocsEnabled);
    restoreVar('PARTNER_DOCS_TRY_IT_OUT_ENABLED', originalTryItOutEnabled);
    restoreVar('NODE_ENV', originalNodeEnv);
    restoreVar('APP_ENVIRONMENT', originalAppEnv);
    restoreVar('TRUST_PROXY_HOPS', originalTrustProxy);
  }

  beforeAll(async () => {
    delete process.env['TRUST_PROXY_HOPS'];

    const fakePartnerGuard = {
      canActivate: (context: { switchToHttp: () => { getRequest: () => PartnerHttpRequest } }) => {
        const req = context.switchToHttp().getRequest();
        req.partner = {
          apiKeyId: 'key-docs-test',
          keyPrefix: 'mbc_live_11223344',
          companyId: 'company-docs-test',
          companyTradeName: 'Farmacia Exemplo Ltda',
          companyRegionId: 'region-1',
          partnerSystem: 'INOVAFARMA',
          scopes: ['deliveries:read'],
          defaultServiceTypeId: null,
          rateLimitPerMinute: 60,
        };
        return Boolean(TEST_TRUST_KEY);
      },
    };

    const moduleRef = await Test.createTestingModule({
      controllers: [PartnerDocsController, PartnerMeController, HealthStubController],
      providers: [PartnerExceptionFilter],
    })
      .overrideGuard(PartnerApiKeyGuard)
      .useValue(fakePartnerGuard)
      .overrideGuard(PartnerRateLimitGuard)
      .useValue({ canActivate: () => true })
      .overrideGuard(PartnerScopesGuard)
      .useValue({ canActivate: () => true })
      .compile();

    app = moduleRef.createNestApplication<NestExpressApplication>();
    configureApiHttp(app);
    // O Supertest não encerra um servidor que já está escutando.
    await app.listen(0, '127.0.0.1');
  });

  beforeEach(() => {
    clearPartnerDocsCache();
  });

  afterEach(() => {
    clearPartnerDocsCache();
    jest.restoreAllMocks();
    restoreEnv();
  });

  afterAll(async () => {
    restoreEnv();
    await app?.close();
  });

  describe('flags de configuração', () => {
    it('mantém documentação e Try it out desativados por padrão e bloqueia Try it out em produção', () => {
      expect(isPartnerDocsEnabled({})).toBe(false);
      expect(isPartnerDocsEnabled({ PARTNER_DOCS_ENABLED: '' })).toBe(false);
      expect(isPartnerDocsEnabled({ PARTNER_DOCS_ENABLED: 'false' })).toBe(false);
      expect(isPartnerDocsEnabled({ PARTNER_DOCS_ENABLED: '1' })).toBe(false);
      expect(isPartnerDocsEnabled({ PARTNER_DOCS_ENABLED: 'true' })).toBe(true);
      expect(isPartnerDocsEnabled({ PARTNER_DOCS_ENABLED: ' TRUE ' })).toBe(true);

      expect(isPartnerDocsTryItOutEnabled({})).toBe(false);
      expect(
        isPartnerDocsTryItOutEnabled({
          PARTNER_DOCS_TRY_IT_OUT_ENABLED: 'true',
          NODE_ENV: 'development',
        }),
      ).toBe(true);
      expect(
        isPartnerDocsTryItOutEnabled({
          PARTNER_DOCS_TRY_IT_OUT_ENABLED: 'true',
          NODE_ENV: 'production',
        }),
      ).toBe(false);
      expect(
        isPartnerDocsTryItOutEnabled({
          PARTNER_DOCS_TRY_IT_OUT_ENABLED: 'true',
          NODE_ENV: 'production',
          APP_ENVIRONMENT: 'production',
        }),
      ).toBe(false);
      expect(
        isPartnerDocsTryItOutEnabled({
          PARTNER_DOCS_TRY_IT_OUT_ENABLED: 'true',
          NODE_ENV: 'production',
          APP_ENVIRONMENT: 'sandbox',
        }),
      ).toBe(true);
    });
  });

  describe('quando desativada (padrão)', () => {
    it('responde 404 em todas as rotas de documentação com PARTNER_DOCS_ENABLED ausente ou false', async () => {
      for (const value of [undefined, '', 'false', '0']) {
        if (value === undefined) {
          delete process.env['PARTNER_DOCS_ENABLED'];
        } else {
          process.env['PARTNER_DOCS_ENABLED'] = value;
        }

        await request(app.getHttpServer()).get('/partner/docs').expect(404);
        await request(app.getHttpServer()).get('/partner/openapi.yaml').expect(404);
        await request(app.getHttpServer()).get('/partner/docs/partner-docs.css').expect(404);
        await request(app.getHttpServer()).get('/partner/docs/swagger-init.js').expect(404);
        await request(app.getHttpServer()).get('/partner/docs/assets/swagger-ui.css').expect(404);
      }
    });
  });

  describe('quando habilitada localmente (PARTNER_DOCS_ENABLED=true)', () => {
    beforeEach(() => {
      process.env['PARTNER_DOCS_ENABLED'] = 'true';
    });

    it('serve a interface Swagger UI exclusiva do Motoboy City sem scripts inline e com modo somente leitura padrão', async () => {
      delete process.env['PARTNER_DOCS_TRY_IT_OUT_ENABLED'];
      process.env['NODE_ENV'] = 'test';

      const res = await request(app.getHttpServer()).get('/partner/docs').expect(200);
      expect(res.headers['content-type']).toContain('text/html');
      expect(res.headers['x-robots-tag']).toBe('noindex, nofollow');
      expect(res.headers['cache-control']).toBe('no-store');
      expect(res.headers['x-frame-options']).toBe('DENY');
      expect(res.text).toContain('Motoboy City');
      expect(res.text).toContain('Partner API');
      expect(res.text).toContain('v1.0.0');
      expect(res.text).toContain('OpenAPI 3.1.0');
      expect(res.text).toContain('/partner/openapi.yaml');
      expect(res.text).toContain('/partner/docs/assets/swagger-ui.css');
      expect(res.text).toContain('/partner/docs/assets/swagger-ui-bundle.js');
      expect(res.text).not.toContain('swagger-ui-standalone-preset.js');
      expect(res.text).toContain('/partner/docs/swagger-init.js');
      expect(res.text).toContain('Somente leitura (Try it out desativado)');
      // Nenhuma tag script/style inline no HTML.
      expect(res.text).not.toMatch(/<script(?![^>]*src=)/i);
      expect(res.text).not.toMatch(/<style[\s>]/i);

      const cssRes = await request(app.getHttpServer())
        .get('/partner/docs/partner-docs.css')
        .expect(200);
      expect(cssRes.headers['content-type']).toContain('text/css');
      expect(cssRes.text).toContain('--mbc-colete');

      const initRes = await request(app.getHttpServer())
        .get('/partner/docs/swagger-init.js')
        .expect(200);
      expect(initRes.headers['content-type']).toContain('javascript');
      expect(initRes.text).toContain("url: '/partner/openapi.yaml'");
      expect(initRes.text).toContain("layout: 'BaseLayout'");
      expect(initRes.text).toContain('validatorUrl: null');
      expect(initRes.text).toContain('persistAuthorization: false');
      expect(initRes.text).toContain('supportedSubmitMethods: []');
      expect(initRes.text).not.toContain('SwaggerUIStandalonePreset');
      expect(initRes.text).toContain('DisableAuthReadOnlyPlugin');
      expect(initRes.text).toContain('AuthorizeBtnContainer');
      expect(initRes.text).toContain('authorizeBtn');
      expect(initRes.text).toContain('authorizeOperationBtn');
      expect(initRes.text).toContain('authorizationPopup');
      expect(initRes.text).toContain('showDefinitions');
    });

    it('habilita Try it out apenas fora de produção quando PARTNER_DOCS_TRY_IT_OUT_ENABLED=true', async () => {
      process.env['PARTNER_DOCS_TRY_IT_OUT_ENABLED'] = 'true';
      process.env['NODE_ENV'] = 'development';

      const devInit = await request(app.getHttpServer())
        .get('/partner/docs/swagger-init.js')
        .expect(200);
      expect(devInit.text).toContain('validatorUrl: null');
      expect(devInit.text).toContain('supportedSubmitMethods: ["get","post"]');
      expect(devInit.text).not.toContain('DisableAuthReadOnlyPlugin');

      process.env['NODE_ENV'] = 'production';
      const prodInit = await request(app.getHttpServer())
        .get('/partner/docs/swagger-init.js')
        .expect(200);
      expect(prodInit.text).toContain('validatorUrl: null');
      expect(prodInit.text).toContain('supportedSubmitMethods: []');
      expect(prodInit.text).toContain('DisableAuthReadOnlyPlugin');

      process.env['APP_ENVIRONMENT'] = 'sandbox';
      const sandboxDocs = await request(app.getHttpServer()).get('/partner/docs').expect(200);
      expect(sandboxDocs.text).toContain('AMBIENTE SANDBOX');
      expect(sandboxDocs.text).toContain('mbc_test_');
      const sandboxInit = await request(app.getHttpServer())
        .get('/partner/docs/swagger-init.js')
        .expect(200);
      expect(sandboxInit.text).toContain('supportedSubmitMethods: ["get","post"]');
      expect(sandboxInit.text).not.toContain('DisableAuthReadOnlyPlugin');
    });

    it('serve apenas os 4 assets necessários na allowlist oficial de swagger-ui-dist', async () => {
      expect([...ALLOWED_SWAGGER_UI_ASSETS.keys()]).toEqual([
        'swagger-ui.css',
        'swagger-ui-bundle.js',
        'favicon-32x32.png',
        'favicon-16x16.png',
      ]);

      for (const fileName of ALLOWED_SWAGGER_UI_ASSETS.keys()) {
        const res = await request(app.getHttpServer())
          .get(`/partner/docs/assets/${fileName}`)
          .expect(200);
        expect(res.headers['x-content-type-options']).toBe('nosniff');
      }

      await request(app.getHttpServer())
        .get('/partner/docs/assets/swagger-ui-standalone-preset.js')
        .expect(404);
      await request(app.getHttpServer()).get('/partner/docs/assets/index.html').expect(404);
      await request(app.getHttpServer())
        .get('/partner/docs/assets/swagger-ui-bundle.js.map')
        .expect(404);
      await request(app.getHttpServer()).get('/partner/docs/assets/..%2Fpackage.json').expect(404);
    });

    it('mantém cache lazy em memória sem ler disco com docs desabilitada nem repetir leituras após o primeiro carregamento', async () => {
      const readSpy = jest.spyOn(fs.promises, 'readFile');

      process.env['PARTNER_DOCS_ENABLED'] = 'false';
      await request(app.getHttpServer()).get('/partner/openapi.yaml').expect(404);
      await request(app.getHttpServer()).get('/partner/docs/assets/swagger-ui-bundle.js').expect(404);
      expect(readSpy).not.toHaveBeenCalled();

      process.env['PARTNER_DOCS_ENABLED'] = 'true';
      const concurrentYaml = await Promise.all([
        request(app.getHttpServer()).get('/partner/openapi.yaml').expect(200),
        request(app.getHttpServer()).get('/partner/openapi.yaml').expect(200),
        request(app.getHttpServer()).get('/partner/openapi.yaml').expect(200),
      ]);
      expect(concurrentYaml[0]?.text).toBe(concurrentYaml[1]?.text);
      await request(app.getHttpServer()).get('/partner/openapi.yaml').expect(200);

      const concurrentBundle = await Promise.all([
        request(app.getHttpServer()).get('/partner/docs/assets/swagger-ui-bundle.js').expect(200),
        request(app.getHttpServer()).get('/partner/docs/assets/swagger-ui-bundle.js').expect(200),
      ]);
      expect(concurrentBundle[0]?.text).toBe(concurrentBundle[1]?.text);
      await request(app.getHttpServer()).get('/partner/docs/assets/swagger-ui-bundle.js').expect(200);

      const yamlReads = readSpy.mock.calls.filter(([filePath]) =>
        String(filePath).endsWith('partner-api.yaml'),
      );
      const bundleReads = readSpy.mock.calls.filter(([filePath]) =>
        String(filePath).endsWith('swagger-ui-bundle.js'),
      );
      expect(yamlReads).toHaveLength(1);
      expect(bundleReads).toHaveLength(1);
    });

    it('serve o arquivo OpenAPI original com exatamente os 7 endpoints públicos e sem rotas internas ou chaves reais', async () => {
      const yamlRes = await request(app.getHttpServer()).get('/partner/openapi.yaml').expect(200);
      expect(yamlRes.headers['content-type']).toContain('application/yaml');
      expect(yamlRes.headers['x-content-type-options']).toBe('nosniff');

      const diskYaml = fs.readFileSync(resolvePartnerOpenApiPath(), 'utf8');
      expect(yamlRes.text).toBe(diskYaml);
      expect(yamlRes.text).toMatch(/^openapi:\s*3\.1\.0/m);

      // Extrai exatamente os paths e métodos HTTP declarados em `paths:`.
      const pathsBlock = yamlRes.text.split(/^paths:\s*$/m)[1]?.split(/^components:\s*$/m)[0] ?? '';
      const pathEntries = [...pathsBlock.matchAll(/^ {2}(\/[^:\n]+):/gm)].map((m) => m[1]);
      expect(pathEntries).toEqual([
        '/partner/v1/me',
        '/partner/v1/quotes',
        '/partner/v1/deliveries',
        '/partner/v1/deliveries/by-external-id/{externalOrderId}',
        '/partner/v1/deliveries/{id}',
        '/partner/v1/deliveries/{id}/cancel',
      ]);

      const operations: string[] = [];
      let currentPath = '';
      for (const line of pathsBlock.split(/\r?\n/)) {
        const pathMatch = /^ {2}(\/[^:\n]+):/.exec(line);
        if (pathMatch?.[1]) {
          currentPath = pathMatch[1];
          continue;
        }
        const methodMatch = /^ {4}(get|post|put|patch|delete):/.exec(line);
        if (methodMatch?.[1] && currentPath) {
          operations.push(`${methodMatch[1].toUpperCase()} ${currentPath}`);
        }
      }
      expect(operations).toEqual([
        'GET /partner/v1/me',
        'POST /partner/v1/quotes',
        'POST /partner/v1/deliveries',
        'GET /partner/v1/deliveries',
        'GET /partner/v1/deliveries/by-external-id/{externalOrderId}',
        'GET /partner/v1/deliveries/{id}',
        'POST /partner/v1/deliveries/{id}/cancel',
      ]);

      // Garante ausência de rotas administrativas/internas, credenciais reais ou URLs de produção.
      for (const forbidden of [
        '/admin',
        '/company',
        '/driver',
        '/auth',
        '/integrations/aiqfome',
        '/integrations/asaas',
        '/ops',
        'docs/integrations/',
        'onrender.com',
        'neon.tech',
      ]) {
        expect(yamlRes.text.toLowerCase()).not.toContain(forbidden);
      }
      for (const exampleKey of [
        'replayIdempotente:',
        'listagemPaginada:',
        'entregaLocalizadaPorExternalId:',
        'entregaConcluidaModoB:',
        'entregaCancelada:',
      ]) {
        expect(yamlRes.text).toContain(exampleKey);
      }
      expect(yamlRes.text).not.toMatch(/(?<!i)novafarma/i);
      expect(yamlRes.text).not.toMatch(/mbc_live_[0-9a-f]{8}_[0-9a-f]{64}/);
      expect(yamlRes.text).not.toMatch(/AIza[0-9A-Za-z_-]{35}/);
    });

    it('mantém Helmet e CSP global intocados nas rotas operacionais e limita exceção apenas ao HTML /partner/docs', async () => {
      process.env['NODE_ENV'] = 'test';
      const docsRes = await request(app.getHttpServer()).get('/partner/docs').expect(200);
      const docsCsp = String(docsRes.headers['content-security-policy']);

      expect(docsCsp).toBe(buildPartnerDocsCsp());
      expect(docsCsp).toContain("script-src 'self'");
      expect(docsCsp).toContain("script-src-attr 'none'");
      expect(docsCsp).toContain("object-src 'none'");
      expect(docsCsp).toContain("frame-ancestors 'none'");
      expect(docsCsp).not.toContain("'unsafe-eval'");
      expect(docsRes.headers['x-frame-options']).toBe('DENY');
      expect(docsRes.headers['x-content-type-options']).toBe('nosniff');

      const healthWithDocsEnabled = await request(app.getHttpServer()).get('/health').expect(200);
      const meWithDocsEnabled = await request(app.getHttpServer()).get('/partner/v1/me').expect(200);

      process.env['PARTNER_DOCS_ENABLED'] = 'false';
      const healthWithDocsDisabled = await request(app.getHttpServer()).get('/health').expect(200);
      const meWithDocsDisabled = await request(app.getHttpServer()).get('/partner/v1/me').expect(200);

      // A CSP global de rotas operacionais permanece 100% idêntica e gerida pelo Helmet.
      expect(healthWithDocsEnabled.headers['content-security-policy']).toBe(
        healthWithDocsDisabled.headers['content-security-policy'],
      );
      expect(healthWithDocsEnabled.headers['content-security-policy']).toContain(
        'upgrade-insecure-requests',
      );
      expect(healthWithDocsEnabled.headers['x-frame-options']).toBe('SAMEORIGIN');
      expect(meWithDocsEnabled.body).toEqual(meWithDocsDisabled.body);
      expect(meWithDocsEnabled.body).toMatchObject({
        company: { id: 'company-docs-test', tradeName: 'Farmacia Exemplo Ltda' },
        partnerSystem: 'INOVAFARMA',
      });
    });
  });

  describe('política de throttling dedicada da documentação', () => {
    let throttledApp: NestExpressApplication;

    beforeEach(async () => {
      clearPartnerDocsCache();
      process.env['PARTNER_DOCS_ENABLED'] = 'true';

      const moduleRef = await Test.createTestingModule({
        imports: [
          ThrottlerModule.forRoot([
            {
              name: 'default',
              ttl: 60_000,
              limit: 3,
            },
          ]),
        ],
        controllers: [PartnerDocsController, HealthStubController],
        providers: [{ provide: APP_GUARD, useClass: ThrottlerGuard }],
      }).compile();

      throttledApp = moduleRef.createNestApplication<NestExpressApplication>();
      configureApiHttp(throttledApp);
      await throttledApp.listen(0, '127.0.0.1');
    });

    afterEach(async () => {
      clearPartnerDocsCache();
      restoreEnv();
      await throttledApp?.close();
    });

    it('aplica limite específico à documentação, suporta carga simultânea e preserva o limite global operacional', async () => {
      // Limite global operacional permanece inalterado (3 req/min no módulo de teste).
      await request(throttledApp.getHttpServer()).get('/health').expect(200);
      await request(throttledApp.getHttpServer()).get('/health').expect(200);
      await request(throttledApp.getHttpServer()).get('/health').expect(200);
      await request(throttledApp.getHttpServer()).get('/health').expect(429);

      // Carregamento simultâneo de todas as rotas da documentação passa sem 429.
      const simultaneous = await Promise.all([
        request(throttledApp.getHttpServer()).get('/partner/docs').expect(200),
        request(throttledApp.getHttpServer()).get('/partner/openapi.yaml').expect(200),
        request(throttledApp.getHttpServer()).get('/partner/docs/partner-docs.css').expect(200),
        request(throttledApp.getHttpServer()).get('/partner/docs/swagger-init.js').expect(200),
        request(throttledApp.getHttpServer()).get('/partner/docs/assets/swagger-ui.css').expect(200),
        request(throttledApp.getHttpServer()).get('/partner/docs/assets/swagger-ui-bundle.js').expect(200),
        request(throttledApp.getHttpServer()).get('/partner/docs/assets/favicon-32x32.png').expect(200),
        request(throttledApp.getHttpServer()).get('/partner/docs/assets/favicon-16x16.png').expect(200),
      ]);
      expect(simultaneous[0]?.headers['x-ratelimit-limit']).toBe(
        String(PARTNER_DOCS_THROTTLE.default.limit),
      );
      expect(simultaneous[4]?.headers['x-ratelimit-limit']).toBe(
        String(PARTNER_DOCS_ASSETS_THROTTLE.default.limit),
      );

      // Rota HTML de docs excede o limite global (3), respeitando o teto dedicado (60) antes de bloquear com 429.
      const remainingHtmlRequests = PARTNER_DOCS_THROTTLE.default.limit - 1;
      for (let i = 0; i < remainingHtmlRequests; i += 1) {
        await request(throttledApp.getHttpServer()).get('/partner/docs').expect(200);
      }
      await request(throttledApp.getHttpServer()).get('/partner/docs').expect(429);

      // Rota de assets respeita o teto dedicado (180) antes de bloquear com 429.
      const remainingAssetRequests = PARTNER_DOCS_ASSETS_THROTTLE.default.limit - 4;
      for (let i = 0; i < remainingAssetRequests; i += 1) {
        await request(throttledApp.getHttpServer()).get('/partner/docs/assets/favicon-16x16.png').expect(200);
      }
      await request(throttledApp.getHttpServer()).get('/partner/docs/assets/favicon-16x16.png').expect(429);
    });
  });
});
