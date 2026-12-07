import { Module } from '@nestjs/common';
import { registerManagedQueue } from '../queue/queue.module';
import { AdminPlatformSettingsModule } from '../admin/platform-settings/admin-platform-settings.module';
import { PushModule } from '../push/push.module';
import { RealtimeModule } from '../realtime/realtime.module';
import { LocationSilenceService } from './location-silence.service';
import { DeliveryTrackingController } from './delivery-tracking.controller';
import { DeliveryTrackingService } from './delivery-tracking.service';
import { PickupArrivalService } from './pickup-arrival.service';
import { PublicDeliveryTrackingController } from './public-delivery-tracking.controller';
import { TRACKING_QUEUE, TrackingRetentionProcessor } from './tracking-retention.processor';
import { TrackingRetentionScheduler } from './tracking-retention.scheduler';

@Module({
  imports: [
    RealtimeModule,
    AdminPlatformSettingsModule,
    PushModule,
    registerManagedQueue(TRACKING_QUEUE),
  ],
  controllers: [DeliveryTrackingController, PublicDeliveryTrackingController],
  providers: [
    DeliveryTrackingService,
    PickupArrivalService,
    LocationSilenceService,
    TrackingRetentionProcessor,
    TrackingRetentionScheduler,
  ],
  exports: [DeliveryTrackingService, LocationSilenceService],
})
export class TrackingModule {}
