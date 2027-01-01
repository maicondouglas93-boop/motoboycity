import { Module } from '@nestjs/common';
import { AdminPlatformSettingsModule } from '../../admin/platform-settings/admin-platform-settings.module';
import { RealtimeModule } from '../../realtime/realtime.module';
import { CompanySeasonalThemeController } from './company-seasonal-theme.controller';
import { CompanySeasonalThemeService } from './company-seasonal-theme.service';

@Module({
  imports: [AdminPlatformSettingsModule, RealtimeModule],
  controllers: [CompanySeasonalThemeController],
  providers: [CompanySeasonalThemeService],
})
export class CompanySeasonalThemeModule {}
