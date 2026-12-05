import {
  HttpStatus,
  Injectable,
  type CanActivate,
  type ExecutionContext,
} from '@nestjs/common';
import type { PartnerHttpRequest, PartnerHttpResponse } from '../partner-api.types';
import { PartnerApiException } from '../partner-api.exception';
import { PartnerApiKeysService } from '../services/partner-api-keys.service';
import { PartnerRateLimitService } from '../services/partner-rate-limit.service';

function readHeader(
  headers: Record<string, string | string[] | undefined>,
  name: string,
): string | null {
  const raw = headers[name.toLowerCase()];
  if (typeof raw === 'string') {
    const trimmed = raw.trim();
    return trimmed || null;
  }
  if (Array.isArray(raw) && typeof raw[0] === 'string') {
    const trimmed = raw[0].trim();
    return trimmed || null;
  }
  return null;
}

function extractApiKey(request: PartnerHttpRequest): string | null {
  const authorization = readHeader(request.headers, 'authorization');
  if (authorization) {
    const match = /^Bearer\s+(.+)$/i.exec(authorization);
    if (match?.[1]) {
      const token = match[1].trim();
      return token || null;
    }
    return null;
  }

  return readHeader(request.headers, 'x-api-key');
}

const IPV4_MAPPED_IPV6_PATTERN = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/i;

export function extractClientIp(request: PartnerHttpRequest): string {
  const rawIp = request.ip?.trim() || request.socket?.remoteAddress?.trim() || '';
  if (!rawIp) {
    return 'unknown';
  }
  const mappedMatch = IPV4_MAPPED_IPV6_PATTERN.exec(rawIp);
  return (mappedMatch?.[1] ?? rawIp).toLowerCase();
}

@Injectable()
export class PartnerApiKeyGuard implements CanActivate {
  constructor(
    private readonly keysService: PartnerApiKeysService,
    private readonly rateLimitService: PartnerRateLimitService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const http = context.switchToHttp();
    const request = http.getRequest<PartnerHttpRequest>();
    const response = http.getResponse<PartnerHttpResponse>();
    const clientIp = extractClientIp(request);

    const failureCheck = await this.rateLimitService.checkAuthFailureLimit(clientIp);
    if (failureCheck.blocked) {
      response.setHeader?.('Retry-After', String(failureCheck.retryAfterSeconds));
      throw new PartnerApiException({
        status: HttpStatus.TOO_MANY_REQUESTS,
        code: 'RATE_LIMIT_EXCEEDED',
        message: 'Muitas tentativas inválidas de autenticação. Aguarde antes de tentar novamente.',
        retryable: true,
      });
    }

    const rawKey = extractApiKey(request);
    if (!rawKey) {
      await this.rateLimitService.recordAuthFailure(clientIp);
      throw new PartnerApiException({
        status: HttpStatus.UNAUTHORIZED,
        code: 'UNAUTHORIZED',
        message: 'Credencial de parceiro ausente ou malformada.',
      });
    }

    try {
      request.partner = await this.keysService.authenticate(rawKey);
      return true;
    } catch (error) {
      if (error instanceof PartnerApiException && error.getStatus() === HttpStatus.UNAUTHORIZED) {
        await this.rateLimitService.recordAuthFailure(clientIp);
      }
      throw error;
    }
  }
}
