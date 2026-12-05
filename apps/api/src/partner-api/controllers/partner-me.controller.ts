import { Controller, Get, UseFilters, UseGuards } from '@nestjs/common';
import { SkipThrottle } from '@nestjs/throttler';
import type { PartnerCredentialInfo } from '@motoboycity/types';
import { CurrentPartner } from '../decorators/current-partner.decorator';
import { PartnerScopes } from '../decorators/partner-scopes.decorator';
import { PartnerApiKeyGuard } from '../guards/partner-api-key.guard';
import { PartnerRateLimitGuard } from '../guards/partner-rate-limit.guard';
import { PartnerScopesGuard } from '../guards/partner-scopes.guard';
import { getDefaultPartnerRateLimit } from '../partner-api.constants';
import { PartnerExceptionFilter } from '../partner-api.exception';
import type { AuthenticatedPartnerContext } from '../partner-api.types';

@Controller('partner/v1')
@SkipThrottle()
@UseFilters(PartnerExceptionFilter)
@UseGuards(PartnerApiKeyGuard, PartnerRateLimitGuard, PartnerScopesGuard)
export class PartnerMeController {
  @Get('me')
  @PartnerScopes('deliveries:read')
  me(@CurrentPartner() partner: AuthenticatedPartnerContext): PartnerCredentialInfo {
    return {
      apiKeyId: partner.apiKeyId,
      keyPrefix: partner.keyPrefix,
      company: {
        id: partner.companyId,
        tradeName: partner.companyTradeName,
      },
      partnerSystem: partner.partnerSystem,
      scopes: partner.scopes,
      defaultServiceTypeId: partner.defaultServiceTypeId,
      rateLimitPerMinute: partner.rateLimitPerMinute ?? getDefaultPartnerRateLimit(),
    };
  }
}
