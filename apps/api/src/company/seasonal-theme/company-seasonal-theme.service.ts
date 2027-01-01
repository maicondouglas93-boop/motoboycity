import { Injectable } from '@nestjs/common';
import type { CompanySeasonalThemeState } from '@motoboycity/types';
import { resolveActiveSeasonalHoliday } from '@motoboycity/validation';
import { AdminPlatformSettingsService } from '../../admin/platform-settings/admin-platform-settings.service';

@Injectable()
export class CompanySeasonalThemeService {
  constructor(private readonly platformSettings: AdminPlatformSettingsService) {}

  async getCurrent(now: Date = new Date()): Promise<CompanySeasonalThemeState> {
    const settings = await this.platformSettings.get();
    const setting = settings.companyHomeTheme;
    return {
      setting,
      activeTheme: resolveActiveSeasonalHoliday(setting, now),
      animationsEnabled: settings.companyHomeThemeAnimations,
      customMessage: settings.companyHomeThemeMessage,
    };
  }
}
