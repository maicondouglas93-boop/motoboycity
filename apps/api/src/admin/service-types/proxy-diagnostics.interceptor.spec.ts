import {
  Logger,
  UnauthorizedException,
  type ExecutionContext,
  type INestApplication,
} from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { of } from 'rxjs';
import request from 'supertest';
import { JwtAuthGuard } from '../../auth/jwt-auth.guard';
import { AdminServiceTypesController } from './admin-service-types.controller';
import { AdminServiceTypesService } from './admin-service-types.service';
import { ProxyDiagnosticsInterceptor } from './proxy-diagnostics.interceptor';

const TOKEN = '1'.repeat(64);
const ADMIN_ID = 'diagnostic-admin';
const now = Date.parse('2026-12-10T23:00:00.000Z');
const options = {
  PROXY_DIAGNOSTIC_ADMIN_ID: ADMIN_ID,
  PROXY_DIAGNOSTIC_TOKEN: TOKEN,
  PROXY_DIAGNOSTIC_EXPIRES_AT: new Date(now + 60_000).toISOString(),
};

function probeContext(overrides: Record<string, unknown> = {}) {
  const req = {
    user: { id: ADMIN_ID, type: 'ADMIN' },
    socket: { remoteAddress: '192.0.2.1' },
    ip: '192.0.2.1',
    ips: [],
    headers: {
      'x-proxy-diagnostic': TOKEN,
      'x-proxy-diagnostic-case': '1',
      'x-forwarded-for': '198.51.100.10, injected-cookie-value, 192.0.2.2',
      authorization: 'synthetic-authorization',
      cookie: 'synthetic-cookie',
    },
    ...overrides,
  };
  return { switchToHttp: () => ({ getRequest: () => req }) } as unknown as ExecutionContext;
}

describe('ProxyDiagnosticsInterceptor', () => {
  const response = of({ currentResponse: true });
  const next = { handle: jest.fn(() => response) };

  beforeEach(() => {
    jest.replaceProperty(process, 'env', { ...process.env, ...options });
    jest.spyOn(Date, 'now').mockReturnValue(now);
    jest.spyOn(Logger.prototype, 'log').mockImplementation(() => undefined);
  });

  afterEach(() => jest.restoreAllMocks());

  it.each(['missing', 'expired', 'invalid', 'too far in the future'])(
    'does not record when the diagnostic window is %s',
    (reason) => {
      if (reason === 'missing') delete process.env['PROXY_DIAGNOSTIC_TOKEN'];
      if (reason === 'expired') {
        process.env['PROXY_DIAGNOSTIC_EXPIRES_AT'] = new Date(now).toISOString();
      }
      if (reason === 'invalid') process.env['PROXY_DIAGNOSTIC_EXPIRES_AT'] = 'invalid';
      if (reason === 'too far in the future') {
        process.env['PROXY_DIAGNOSTIC_EXPIRES_AT'] = new Date(now + 16 * 60_000).toISOString();
      }

      expect(new ProxyDiagnosticsInterceptor().intercept(probeContext(), next)).toBe(response);
      expect(Logger.prototype.log).not.toHaveBeenCalled();
    },
  );

  it('records only validated addresses, preserves order, and leaves the response intact', () => {
    const interceptor = new ProxyDiagnosticsInterceptor();
    expect(interceptor.intercept(probeContext(), next)).toBe(response);
    interceptor.intercept(probeContext(), next);

    expect(Logger.prototype.log).toHaveBeenCalledTimes(1);
    expect(Logger.prototype.log).toHaveBeenCalledWith(
      JSON.stringify({
        kind: 'proxy_diagnostic',
        probe: 1,
        remoteAddress: '192.0.2.1',
        xForwardedFor: ['198.51.100.10', null, '192.0.2.2'],
        expressIp: '192.0.2.1',
        expressIps: [],
      }),
    );
  });

  it('requires both the designated administrator and a valid, bounded probe', () => {
    const interceptor = new ProxyDiagnosticsInterceptor();
    const cases = [
      { user: undefined },
      { user: { id: ADMIN_ID, type: 'COMPANY' } },
      { user: { id: 'another-admin', type: 'ADMIN' } },
      { headers: { 'x-proxy-diagnostic-case': '1' } },
      { headers: { 'x-proxy-diagnostic': '2'.repeat(64), 'x-proxy-diagnostic-case': '1' } },
      { headers: { 'x-proxy-diagnostic': TOKEN, 'x-proxy-diagnostic-case': '25' } },
      { headers: { 'x-proxy-diagnostic': TOKEN, 'x-proxy-diagnostic-case': '1000' } },
      { headers: { 'x-proxy-diagnostic': [TOKEN, TOKEN], 'x-proxy-diagnostic-case': '1' } },
    ];
    for (const changes of cases) {
      expect(interceptor.intercept(probeContext(changes), next)).toBe(response);
    }
    expect(Logger.prototype.log).not.toHaveBeenCalled();
  });

  it('stops collecting at the configured deadline without a restart', () => {
    const interceptor = new ProxyDiagnosticsInterceptor();
    jest.spyOn(Date, 'now').mockReturnValue(now + 60_000);

    expect(interceptor.intercept(probeContext(), next)).toBe(response);
    expect(Logger.prototype.log).not.toHaveBeenCalled();
  });

  it('stops collecting immediately after the authorized final probe', () => {
    const interceptor = new ProxyDiagnosticsInterceptor();
    const finalProbe = probeContext({
      headers: { 'x-proxy-diagnostic': TOKEN, 'x-proxy-diagnostic-case': '24' },
    });

    expect(interceptor.intercept(finalProbe, next)).toBe(response);
    expect(interceptor.intercept(probeContext(), next)).toBe(response);
    expect(Logger.prototype.log).toHaveBeenCalledTimes(1);
    expect(Logger.prototype.log).toHaveBeenCalledWith(expect.stringContaining('"probe":24'));
  });

  it('redacts an oversized chain and tolerates logging failures', () => {
    const interceptor = new ProxyDiagnosticsInterceptor();
    jest.spyOn(Logger.prototype, 'log').mockImplementation(() => {
      throw new Error('sink unavailable');
    });
    const context = probeContext({
      ip: 'fe80::1%untrusted-zone-label',
      headers: {
        'x-proxy-diagnostic': TOKEN,
        'x-proxy-diagnostic-case': '1',
        'x-forwarded-for': '192.0.2.4, '.repeat(120),
      },
    });

    expect(interceptor.intercept(context, next)).toBe(response);
    expect(Logger.prototype.log).toHaveBeenCalledWith(
      expect.stringContaining('"xForwardedFor":null,"expressIp":null'),
    );
  });
});

describe('Proxy diagnostics on the existing administrator list route', () => {
  let app: INestApplication;

  beforeEach(async () => {
    jest.replaceProperty(process, 'env', {
      ...process.env,
      ...options,
      PROXY_DIAGNOSTIC_EXPIRES_AT: new Date(Date.now() + 60_000).toISOString(),
    });
    jest.spyOn(Logger.prototype, 'log').mockImplementation(() => undefined);
    const module = await Test.createTestingModule({
      controllers: [AdminServiceTypesController],
      providers: [{ provide: AdminServiceTypesService, useValue: { list: () => [] } }],
    })
      .overrideGuard(JwtAuthGuard)
      .useValue({
        canActivate(context: ExecutionContext) {
          const req = context.switchToHttp().getRequest<{
            headers: Record<string, string>;
            user?: { id: string; type: string };
          }>();
          const auth = req.headers['authorization'];
          if (auth === 'Bearer synthetic-admin') req.user = { id: ADMIN_ID, type: 'ADMIN' };
          else if (auth === 'Bearer synthetic-company') req.user = { id: ADMIN_ID, type: 'COMPANY' };
          else throw new UnauthorizedException();
          return true;
        },
      })
      .compile();
    app = module.createNestApplication({ logger: false });
    await app.init();
    jest.mocked(Logger.prototype.log).mockClear();
  });

  afterEach(async () => {
    await app?.close();
    jest.restoreAllMocks();
  });

  it('keeps normal authentication, authorization, and the successful response body', async () => {
    const probe = () =>
      request(app.getHttpServer())
        .get('/admin/service-types')
        .set('X-Proxy-Diagnostic', TOKEN)
        .set('X-Proxy-Diagnostic-Case', '1');

    await probe().expect(401);
    await probe().set('Authorization', 'Bearer synthetic-company').expect(403);
    await request(app.getHttpServer())
      .get('/admin/service-types')
      .set('Authorization', 'Bearer synthetic-admin')
      .expect(200, []);
    expect(Logger.prototype.log).not.toHaveBeenCalled();

    await probe().set('Authorization', 'Bearer synthetic-admin').expect(200, []);
    expect(Logger.prototype.log).toHaveBeenCalledTimes(1);
    expect(Logger.prototype.log).toHaveBeenCalledWith(expect.stringContaining('"probe":1'));
  });
});
