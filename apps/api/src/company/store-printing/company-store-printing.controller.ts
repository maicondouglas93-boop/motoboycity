import { Body, Controller, Delete, Get, HttpCode, Post, Put, UseGuards } from '@nestjs/common';
import type {
  ConfiguracaoImpressaoLoja,
  JobImpressaoLoja,
  NovaChaveAgenteImpressao,
  ResumoImpressaoLoja,
} from '@motoboycity/types';
import {
  createStorePrintAgentSchema,
  storePrintConfigSchema,
  type CreateStorePrintAgentPayload,
  type StorePrintConfigPayload,
} from '@motoboycity/validation';
import type { User } from '@prisma/client';
import { CompanyOnlyGuard } from '../../auth/company-only.guard';
import { CurrentUser } from '../../auth/current-user.decorator';
import { JwtAuthGuard } from '../../auth/jwt-auth.guard';
import { ZodValidationPipe } from '../../common/pipes/zod-validation.pipe';
import { StorePrintingService } from './store-printing.service';

@Controller('company/store/printing')
@UseGuards(JwtAuthGuard, CompanyOnlyGuard)
export class CompanyStorePrintingController {
  constructor(private readonly storePrintingService: StorePrintingService) {}

  @Get()
  overview(@CurrentUser() user: User): Promise<ResumoImpressaoLoja> {
    return this.storePrintingService.overview(user);
  }

  @Put('config')
  updateConfig(
    @CurrentUser() user: User,
    @Body(new ZodValidationPipe(storePrintConfigSchema)) body: StorePrintConfigPayload,
  ): Promise<ConfiguracaoImpressaoLoja> {
    return this.storePrintingService.updateConfig(user, body);
  }

  @Post('agent/token')
  issueAgentKey(
    @CurrentUser() user: User,
    @Body(new ZodValidationPipe(createStorePrintAgentSchema)) body: CreateStorePrintAgentPayload,
  ): Promise<NovaChaveAgenteImpressao> {
    return this.storePrintingService.issueAgentKey(user, body);
  }

  @Delete('agent/token')
  @HttpCode(204)
  async revokeAgentKey(@CurrentUser() user: User): Promise<void> {
    await this.storePrintingService.revokeAgentKey(user);
  }

  @Post('test')
  @HttpCode(201)
  enqueueTestPrint(@CurrentUser() user: User): Promise<JobImpressaoLoja> {
    return this.storePrintingService.enqueueTestPrint(user);
  }
}
