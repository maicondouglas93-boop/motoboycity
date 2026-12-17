import { Body, Controller, Get, HttpCode, Post, Query, UseGuards } from '@nestjs/common';
import type { FechamentoDeCaixaLoja, JobImpressaoLoja } from '@motoboycity/types';
import {
  storeCashClosingPrintSchema,
  storeCashClosingQuerySchema,
  type StoreCashClosingPrintPayload,
  type StoreCashClosingQuery,
} from '@motoboycity/validation';
import type { User } from '@prisma/client';
import { CompanyOnlyGuard } from '../../auth/company-only.guard';
import { CurrentUser } from '../../auth/current-user.decorator';
import { JwtAuthGuard } from '../../auth/jwt-auth.guard';
import { ZodValidationPipe } from '../../common/pipes/zod-validation.pipe';
import { StoreCashClosingService } from './store-cash-closing.service';

@Controller('company/store/cash-closing')
@UseGuards(JwtAuthGuard, CompanyOnlyGuard)
export class StoreCashClosingController {
  constructor(private readonly cashClosingService: StoreCashClosingService) {}

  @Get()
  getClosing(
    @CurrentUser() user: User,
    @Query(new ZodValidationPipe(storeCashClosingQuerySchema)) query: StoreCashClosingQuery,
  ): Promise<FechamentoDeCaixaLoja> {
    return this.cashClosingService.getClosing(user, query);
  }

  @Post('print')
  @HttpCode(201)
  printClosing(
    @CurrentUser() user: User,
    @Body(new ZodValidationPipe(storeCashClosingPrintSchema)) body: StoreCashClosingPrintPayload,
  ): Promise<JobImpressaoLoja> {
    return this.cashClosingService.enqueueClosingPrint(user, body);
  }
}
