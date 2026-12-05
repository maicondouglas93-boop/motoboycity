import {
  BadRequestException,
  HttpStatus,
  type ArgumentsHost,
  type ExecutionContext,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { PartnerApiException, PartnerExceptionFilter } from '../partner-api.exception';
import { PartnerApiKeysService } from '../services/partner-api-keys.service';
import { PartnerRateLimitService } from '../services/partner-rate-limit.service';
import { PartnerApiKeyGuard } from './partner-api-key.guard';
import { PartnerRateLimitGuard } from './partner-rate-limit.guard';
import { PartnerScopesGuard } from './partner-scopes.guard';

describe('Partner API Guards e ExceptionFilter', () => {
  const createHttpContext = (
    headers: Record<string, string | undefined> = {},
    partner?: Record<string, unknown>,
  ) => {
    const request = { headers, ip: '10.0.0.1', partner };
    const responseHeaders: Record<string, string> = {};
    const response = {
      setHeader: jest.fn((name: string, value: string) => {
        responseHeaders[name] = value;
      }),
      getHeader: jest.fn((name: string) => responseHeaders[name]),
    };

    const context = {
      getHandler: jest.fn(),
      getClass: jest.fn(),
      switchToHttp: () => ({
        getRequest: () => request,
        getResponse: () => response,
      }),
    } as unknown as ExecutionContext;

    return { context, request, response, responseHeaders };
  };

  describe('PartnerApiKeyGuard', () => {
    let guard: PartnerApiKeyGuard;
    let keysService: { authenticate: jest.Mock };
    let rateLimitService: { checkAuthFailureLimit: jest.Mock; recordAuthFailure: jest.Mock };

    beforeEach(() => {
      keysService = { authenticate: jest.fn() };
      rateLimitService = {
        checkAuthFailureLimit: jest.fn().mockResolvedValue({ blocked: false, retryAfterSeconds: 0 }),
        recordAuthFailure: jest.fn().mockResolvedValue(undefined),
      };
      guard = new PartnerApiKeyGuard(
        keysService as unknown as PartnerApiKeysService,
        rateLimitService as unknown as PartnerRateLimitService,
      );
    });

    it('extrai chave de Authorization Bearer ou X-API-Key e popula request.partner', async () => {
      const partnerCtx = { apiKeyId: 'k-1', companyId: 'c-1', scopes: ['deliveries:read'] };
      keysService.authenticate.mockResolvedValue(partnerCtx);

      const bearer = createHttpContext({ authorization: 'Bearer mbc_live_abc_def' });
      await expect(guard.canActivate(bearer.context)).resolves.toBe(true);
      expect(keysService.authenticate).toHaveBeenCalledWith('mbc_live_abc_def');
      expect(bearer.request.partner).toEqual(partnerCtx);

      const headerKey = createHttpContext({ 'x-api-key': 'mbc_live_xyz_123' });
      await expect(guard.canActivate(headerKey.context)).resolves.toBe(true);
      expect(keysService.authenticate).toHaveBeenCalledWith('mbc_live_xyz_123');
    });

    it('registra falha por IP quando credencial falta ou retorna 401, e bloqueia brute-force com 429', async () => {
      const missing = createHttpContext();
      await expect(guard.canActivate(missing.context)).rejects.toMatchObject({
        code: 'UNAUTHORIZED',
      });
      expect(rateLimitService.recordAuthFailure).toHaveBeenCalledWith('10.0.0.1');

      rateLimitService.checkAuthFailureLimit.mockResolvedValue({
        blocked: true,
        retryAfterSeconds: 42,
      });
      const blocked = createHttpContext({ authorization: 'Bearer qualquer' });
      await expect(guard.canActivate(blocked.context)).rejects.toMatchObject({
        code: 'RATE_LIMIT_EXCEEDED',
      });
      expect(blocked.responseHeaders['Retry-After']).toBe('42');
    });

    it('não contabiliza brute-force quando empresa está suspensa (403)', async () => {
      keysService.authenticate.mockRejectedValue(
        new PartnerApiException({
          status: HttpStatus.FORBIDDEN,
          code: 'COMPANY_NOT_ACTIVE',
          message: 'Empresa suspensa.',
        }),
      );

      const suspended = createHttpContext({ authorization: 'Bearer chave' });
      await expect(guard.canActivate(suspended.context)).rejects.toMatchObject({
        code: 'COMPANY_NOT_ACTIVE',
      });
      expect(rateLimitService.recordAuthFailure).not.toHaveBeenCalled();
    });

    it('ignora X-Forwarded-For forjado, usa request.ip e normaliza IPv4 mapeado em IPv6', async () => {
      const spoofed = createHttpContext({ 'x-forwarded-for': '1.2.3.4, 5.6.7.8' });
      await expect(guard.canActivate(spoofed.context)).rejects.toMatchObject({
        code: 'UNAUTHORIZED',
      });
      expect(rateLimitService.checkAuthFailureLimit).toHaveBeenCalledWith('10.0.0.1');
      expect(rateLimitService.recordAuthFailure).toHaveBeenCalledWith('10.0.0.1');

      rateLimitService.checkAuthFailureLimit.mockClear();
      rateLimitService.recordAuthFailure.mockClear();

      const mappedContext = createHttpContext({ 'x-forwarded-for': '8.8.8.8' });
      (mappedContext.request as { ip: string }).ip = '::ffff:192.0.2.10';
      await expect(guard.canActivate(mappedContext.context)).rejects.toMatchObject({
        code: 'UNAUTHORIZED',
      });
      expect(rateLimitService.checkAuthFailureLimit).toHaveBeenCalledWith('192.0.2.10');
      expect(rateLimitService.recordAuthFailure).toHaveBeenCalledWith('192.0.2.10');
    });
  });

  describe('PartnerScopesGuard', () => {
    it('permite escopo autorizado e bloqueia escopo ausente com 403 INSUFFICIENT_SCOPE', () => {
      const reflector = { getAllAndOverride: jest.fn() };
      const guard = new PartnerScopesGuard(reflector as unknown as Reflector);

      reflector.getAllAndOverride.mockReturnValue(['deliveries:create']);
      const allowed = createHttpContext({}, { scopes: ['deliveries:create', 'deliveries:read'] });
      expect(guard.canActivate(allowed.context)).toBe(true);

      const denied = createHttpContext({}, { scopes: ['deliveries:read'] });
      expect(() => guard.canActivate(denied.context)).toThrow(PartnerApiException);
      try {
        guard.canActivate(denied.context);
      } catch (err) {
        expect((err as PartnerApiException).code).toBe('INSUFFICIENT_SCOPE');
      }
    });
  });

  describe('PartnerRateLimitGuard', () => {
    it('define headers X-RateLimit-* e bloqueia com 429 quando excedido', async () => {
      const rateLimitService = {
        consumeApiKeyQuota: jest.fn().mockResolvedValue({
          allowed: false,
          limit: 10,
          remaining: 0,
          resetAtEpochSeconds: 1700000000,
          retryAfterSeconds: 15,
        }),
      };
      const guard = new PartnerRateLimitGuard(
        rateLimitService as unknown as PartnerRateLimitService,
      );
      const { context, responseHeaders } = createHttpContext(
        {},
        { apiKeyId: 'k-1', rateLimitPerMinute: 10 },
      );

      await expect(guard.canActivate(context)).rejects.toMatchObject({
        code: 'RATE_LIMIT_EXCEEDED',
        retryable: true,
      });
      expect(responseHeaders['X-RateLimit-Limit']).toBe('10');
      expect(responseHeaders['X-RateLimit-Remaining']).toBe('0');
      expect(responseHeaders['X-RateLimit-Reset']).toBe('1700000000');
      expect(responseHeaders['Retry-After']).toBe('15');
    });
  });

  describe('PartnerExceptionFilter', () => {
    it('formata ZodValidationPipe e erros desconhecidos no envelope padrão sem vazar detalhes internos', () => {
      const filter = new PartnerExceptionFilter();
      const statusMock = jest.fn();
      const jsonMock = jest.fn();
      const setHeaderMock = jest.fn();
      const response = {
        status: statusMock.mockImplementation(() => response),
        json: jsonMock,
        getHeader: jest.fn().mockReturnValue(undefined),
        setHeader: setHeaderMock,
      };
      const host = {
        switchToHttp: () => ({ getResponse: () => response }),
      } as unknown as ArgumentsHost;

      filter.catch(
        new BadRequestException({
          message: 'Dados inválidos.',
          issues: [{ path: 'name', message: 'Nome obrigatório.' }],
        }),
        host,
      );

      expect(statusMock).toHaveBeenCalledWith(400);
      expect(setHeaderMock).toHaveBeenCalledWith('X-Request-Id', expect.any(String));
      expect(jsonMock).toHaveBeenCalledWith({
        error: {
          code: 'VALIDATION_ERROR',
          message: 'Dados inválidos.',
          retryable: false,
          details: [{ field: 'name', message: 'Nome obrigatório.' }],
          requestId: expect.any(String),
        },
      });

      jsonMock.mockClear();
      statusMock.mockClear();
      filter.catch(new Error('segredo-interno-prisma'), host);
      expect(statusMock).toHaveBeenCalledWith(500);
      expect(JSON.stringify(jsonMock.mock.calls[0]?.[0])).not.toContain('segredo-interno-prisma');
    });
  });
});
