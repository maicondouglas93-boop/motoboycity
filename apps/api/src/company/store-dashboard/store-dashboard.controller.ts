import { Controller, Get, Header, Query, Res, UseGuards } from '@nestjs/common';
import type { DashboardDaLoja } from '@motoboycity/types';
import {
  storeDashboardExportQuerySchema,
  storeDashboardQuerySchema,
  type StoreDashboardExportQuery,
  type StoreDashboardQuery,
} from '@motoboycity/validation';
import type { User } from '@prisma/client';
import type { Response } from 'express';
import { CompanyOnlyGuard } from '../../auth/company-only.guard';
import { CurrentUser } from '../../auth/current-user.decorator';
import { JwtAuthGuard } from '../../auth/jwt-auth.guard';
import { ZodValidationPipe } from '../../common/pipes/zod-validation.pipe';
import { StoreDashboardService } from './store-dashboard.service';

/** Dashboard analítico e exportação CSV da loja online no painel da empresa. */
@Controller('company/store/dashboard')
@UseGuards(JwtAuthGuard, CompanyOnlyGuard)
export class StoreDashboardController {
  constructor(private readonly storeDashboardService: StoreDashboardService) {}

  @Get()
  @Header('Cache-Control', 'no-store')
  overview(
    @CurrentUser() user: User,
    @Query(new ZodValidationPipe(storeDashboardQuerySchema)) query: StoreDashboardQuery,
  ): Promise<DashboardDaLoja> {
    return this.storeDashboardService.overview(user, query);
  }

  @Get('export')
  @Header('Cache-Control', 'no-store')
  async exportCsv(
    @CurrentUser() user: User,
    @Query(new ZodValidationPipe(storeDashboardExportQuerySchema))
    query: StoreDashboardExportQuery,
    @Res() res: Response,
  ): Promise<void> {
    const { filename, content } = await this.storeDashboardService.exportCsv(user, query);
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    res.send(content);
  }
}
