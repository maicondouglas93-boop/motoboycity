import {
  Body,
  Controller,
  Get,
  Headers,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
  Res,
  UseFilters,
  UseGuards,
} from '@nestjs/common';
import { SkipThrottle } from '@nestjs/throttler';
import type { PartnerDeliveryListResponse, PartnerDeliveryResponse } from '@motoboycity/types';
import {
  cancelPartnerDeliverySchema,
  createPartnerDeliverySchema,
  listPartnerDeliveriesQuerySchema,
  partnerExternalOrderIdParamSchema,
  type CancelPartnerDeliveryPayload,
  type CreatePartnerDeliveryPayload,
  type ListPartnerDeliveriesQuery,
} from '@motoboycity/validation';
import type { Response } from 'express';
import { ZodValidationPipe } from '../common/pipes/zod-validation.pipe';
import { CurrentPartner } from './decorators/current-partner.decorator';
import { PartnerScopes } from './decorators/partner-scopes.decorator';
import { PartnerApiKeyGuard } from './guards/partner-api-key.guard';
import { PartnerRateLimitGuard } from './guards/partner-rate-limit.guard';
import { PartnerScopesGuard } from './guards/partner-scopes.guard';
import { PartnerApiException, PartnerExceptionFilter } from './partner-api.exception';
import type { AuthenticatedPartnerContext } from './partner-api.types';
import { PartnerDeliveriesService } from './partner-deliveries.service';

function createDeliveryUuidPipe(): ParseUUIDPipe {
  return new ParseUUIDPipe({
    exceptionFactory: () =>
      new PartnerApiException({
        status: HttpStatus.BAD_REQUEST,
        code: 'VALIDATION_ERROR',
        message: 'Identificador de entrega inválido.',
        details: [{ field: 'id', message: 'Informe um UUID válido.' }],
      }),
  });
}

@Controller('partner/v1/deliveries')
@SkipThrottle()
@UseFilters(PartnerExceptionFilter)
@UseGuards(PartnerApiKeyGuard, PartnerRateLimitGuard, PartnerScopesGuard)
export class PartnerDeliveriesController {
  constructor(private readonly partnerDeliveriesService: PartnerDeliveriesService) {}

  @Post()
  @PartnerScopes('deliveries:create')
  async create(
    @CurrentPartner() partner: AuthenticatedPartnerContext,
    @Body(new ZodValidationPipe(createPartnerDeliverySchema)) body: CreatePartnerDeliveryPayload,
    @Headers('idempotency-key') idempotencyKey: string | string[] | undefined,
    @Res({ passthrough: true }) response: Response,
  ): Promise<PartnerDeliveryResponse> {
    const result = await this.partnerDeliveriesService.create(partner, body, idempotencyKey);
    response.setHeader('X-Idempotency-Replayed', result.replayed ? 'true' : 'false');
    response.status(result.replayed ? HttpStatus.OK : HttpStatus.CREATED);
    return result.delivery;
  }

  @Get()
  @PartnerScopes('deliveries:read')
  list(
    @CurrentPartner() partner: AuthenticatedPartnerContext,
    @Query(new ZodValidationPipe(listPartnerDeliveriesQuerySchema)) query: ListPartnerDeliveriesQuery,
  ): Promise<PartnerDeliveryListResponse> {
    return this.partnerDeliveriesService.list(partner, query);
  }

  // Declarado explicitamente antes de `:id` para evitar colisão de rota no NestJS.
  @Get('by-external-id/:externalOrderId')
  @PartnerScopes('deliveries:read')
  getByExternalId(
    @CurrentPartner() partner: AuthenticatedPartnerContext,
    @Param('externalOrderId', new ZodValidationPipe(partnerExternalOrderIdParamSchema))
    externalOrderId: string,
  ): Promise<PartnerDeliveryResponse> {
    return this.partnerDeliveriesService.getByExternalOrderId(partner, externalOrderId);
  }

  @Get(':id')
  @PartnerScopes('deliveries:read')
  getById(
    @CurrentPartner() partner: AuthenticatedPartnerContext,
    @Param('id', createDeliveryUuidPipe()) id: string,
  ): Promise<PartnerDeliveryResponse> {
    return this.partnerDeliveriesService.getById(partner, id);
  }

  @Post(':id/cancel')
  @HttpCode(HttpStatus.OK)
  @PartnerScopes('deliveries:cancel')
  cancel(
    @CurrentPartner() partner: AuthenticatedPartnerContext,
    @Param('id', createDeliveryUuidPipe()) id: string,
    @Body(new ZodValidationPipe(cancelPartnerDeliverySchema)) body: CancelPartnerDeliveryPayload,
  ): Promise<PartnerDeliveryResponse> {
    return this.partnerDeliveriesService.cancel(partner, id, body);
  }
}
