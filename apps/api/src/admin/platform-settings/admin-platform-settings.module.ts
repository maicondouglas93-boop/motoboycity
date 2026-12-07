import { Module } from '@nestjs/common';
import { FINANCE_QUEUE } from '../../finance/financial-payout.constants';
import { registerManagedQueue } from '../../queue/queue.module';
import { RealtimeModule } from '../../realtime/realtime.module';
import { AdminPlatformSettingsController } from './admin-platform-settings.controller';
import { AdminPlatformSettingsService } from './admin-platform-settings.service';

@Module({
  imports: [registerManagedQueue(FINANCE_QUEUE), RealtimeModule],
  controllers: [AdminPlatformSettingsController],
  providers: [AdminPlatformSettingsService],
  exports: [AdminPlatformSettingsService],
})
export class AdminPlatformSettingsModule {}
