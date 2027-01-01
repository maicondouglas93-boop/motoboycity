import { Controller, Get, UseGuards } from '@nestjs/common';
import type { CompanySeasonalThemeState } from '@motoboycity/types';
import { CompanyOnlyGuard } from '../../auth/company-only.guard';
import { JwtAuthGuard } from '../../auth/jwt-auth.guard';
import { CompanySeasonalThemeService } from './company-seasonal-theme.service';

@Controller('company/seasonal-theme')
@UseGuards(JwtAuthGuard, CompanyOnlyGuard)
export class CompanySeasonalThemeController {
  constructor(private readonly service: CompanySeasonalThemeService) {}

  @Get()
  get(): Promise<CompanySeasonalThemeState> {
    return this.service.getCurrent();
  }
}
