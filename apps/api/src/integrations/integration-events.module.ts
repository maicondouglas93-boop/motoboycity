import { Module } from '@nestjs/common';
import { registerManagedQueue } from '../queue/queue.module';
import { IntegrationOutboxRecorder } from './integration-outbox-recorder.service';

export const INTEGRATION_OUTBOUND_QUEUE = 'integration-outbound';
const outboundQueueModule = registerManagedQueue(INTEGRATION_OUTBOUND_QUEUE);

@Module({
  imports: [outboundQueueModule],
  providers: [IntegrationOutboxRecorder],
  exports: [IntegrationOutboxRecorder, outboundQueueModule],
})
export class IntegrationEventsModule {}
