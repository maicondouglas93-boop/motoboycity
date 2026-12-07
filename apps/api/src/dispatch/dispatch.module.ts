import { Module } from '@nestjs/common';
import { AdminPlatformSettingsModule } from '../admin/platform-settings/admin-platform-settings.module';
import { RealtimeModule } from '../realtime/realtime.module';
import { LivePresenceModule } from '../live-presence/live-presence.module';
import { PushModule } from '../push/push.module';
import { registerManagedQueue } from '../queue/queue.module';
import { DISPATCH_QUEUE, DispatchService } from './dispatch.service';
import { DispatchProcessor } from './dispatch.processor';
import { DispatchScheduler } from './dispatch.scheduler';
import { IntegrationEventsModule } from '../integrations/integration-events.module';
import { DriverPunishmentModule } from '../driver-punishment/driver-punishment.module';
import { DriverScheduleModule } from '../driver-schedule/driver-schedule.module';

@Module({
  imports: [
    registerManagedQueue(DISPATCH_QUEUE),
    AdminPlatformSettingsModule,
    RealtimeModule,
    LivePresenceModule,
    PushModule,
    IntegrationEventsModule,
    DriverPunishmentModule,
    DriverScheduleModule,
  ],
  providers: [DispatchService, DispatchProcessor, DispatchScheduler],
  exports: [DispatchService],
})
export class DispatchModule {}
