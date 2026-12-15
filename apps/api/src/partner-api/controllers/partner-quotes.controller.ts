import {
  Body,
  Controller,
  Header,
  HttpCode,
  HttpStatus,
  Post,
  UseFilters,
  UseGuards,
} from '@nestjs/common';
import { SkipThrottle } from '@nestjs/throttler';
import type { PartnerDeliveryQuote } from '@motoboycity/types';
import {
  quotePartnerDeliverySchema,
  type QuotePartnerDeliveryPayload,
} from '@motoboycity/validation';
import { ZodValidationPipe } from '../../common/pipes/zod-validation.pipe';
import { CurrentPartner } from '../decorators/current-partner.decorator';
import { PartnerScopes } from '../decorators/partner-scopes.decorator';
import { PartnerApiKeyGuard } from '../guards/partner-api-key.guard';
import { PartnerRateLimitGuard } from '../guards/partner-rate-limit.guard';
import { PartnerScopesGuard } from '../guards/partner-scopes.guard';
import { PartnerExceptionFilter } from '../partner-api.exception';
import type { AuthenticatedPartnerContext } from '../partner-api.types';
import { PartnerDeliveriesService } from '../partner-deliveries.service';

@Controller('partner/v1/quotes')
@SkipThrottle()
@UseFilters(PartnerExceptionFilter)
@UseGuards(PartnerApiKeyGuard, PartnerRateLimitGuard, PartnerScopesGuard)
export class PartnerQuotesController {
  constructor(private readonly deliveries: PartnerDeliveriesService) {}

  @Post()
  @HttpCode(HttpStatus.OK)
  @Header('Cache-Control', 'no-store')
  @PartnerScopes('quotes:read')
  quote(
    @CurrentPartner() partner: AuthenticatedPartnerContext,
    @Body(new ZodValidationPipe(quotePartnerDeliverySchema)) body: QuotePartnerDeliveryPayload,
  ): Promise<PartnerDeliveryQuote> {
    return this.deliveries.quote(partner, body);
  }
}
