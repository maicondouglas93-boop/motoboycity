import {
  HttpStatus,
  Injectable,
  type CanActivate,
  type ExecutionContext,
} from '@nestjs/common';
import { PartnerApiException } from '../partner-api.exception';
import type { PartnerHttpRequest, PartnerHttpResponse } from '../partner-api.types';
import { PartnerRateLimitService } from '../services/partner-rate-limit.service';

@Injectable()
export class PartnerRateLimitGuard implements CanActivate {
  constructor(private readonly rateLimitService: PartnerRateLimitService) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const http = context.switchToHttp();
    const request = http.getRequest<PartnerHttpRequest>();
    const response = http.getResponse<PartnerHttpResponse>();
    const partner = request.partner;

    if (!partner) {
      throw new PartnerApiException({
        status: HttpStatus.UNAUTHORIZED,
        code: 'UNAUTHORIZED',
        message: 'Credencial de parceiro não autenticada.',
      });
    }

    const quota = await this.rateLimitService.consumeApiKeyQuota(
      partner.apiKeyId,
      partner.rateLimitPerMinute,
    );

    response.setHeader?.('X-RateLimit-Limit', String(quota.limit));
    response.setHeader?.('X-RateLimit-Remaining', String(quota.remaining));
    response.setHeader?.('X-RateLimit-Reset', String(quota.resetAtEpochSeconds));

    if (!quota.allowed) {
      response.setHeader?.('Retry-After', String(quota.retryAfterSeconds));
      throw new PartnerApiException({
        status: HttpStatus.TOO_MANY_REQUESTS,
        code: 'RATE_LIMIT_EXCEEDED',
        message: 'Limite de requisições da credencial excedido. Aguarde antes de tentar novamente.',
        retryable: true,
      });
    }

    return true;
  }
}
