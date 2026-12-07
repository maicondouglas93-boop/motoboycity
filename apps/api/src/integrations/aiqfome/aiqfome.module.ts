import { Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import Redis from 'ioredis';
import { buildRedisConnectionOptions } from '../../common/redis-connection';
import { isRedisEnabled } from '../../common/runtime-environment';
import { registerManagedQueue } from '../../queue/queue.module';
import { AiqfomeClient } from './aiqfome-client';
import { AiqfomeCredentialsService } from './aiqfome-credentials.service';
import { CompanyAiqfomeController, PublicAiqfomeController } from './aiqfome.controller';
import { AIQFOME_REDIS, AiqfomeOAuthStateService } from './aiqfome-oauth-state.service';
import { AiqfomeService } from './aiqfome.service';
import { AiqfomeTokenService } from './aiqfome-token.service';
import { DeliveriesModule } from '../../deliveries/deliveries.module';
import { AiqfomeInboundProcessor } from './aiqfome-inbound.processor';
import { AIQFOME_INBOUND_QUEUE, AiqfomeWebhookService } from './aiqfome-webhook.service';
import { IntegrationEventsModule } from '../integration-events.module';
import { AiqfomeOutboundService } from './aiqfome-outbound.service';
import { AiqfomeOutboundProcessor } from './aiqfome-outbound.processor';

@Module({
  imports: [
    DeliveriesModule,
    IntegrationEventsModule,
    registerManagedQueue(AIQFOME_INBOUND_QUEUE),
  ],
  controllers: [CompanyAiqfomeController, PublicAiqfomeController],
  providers: [
    ConfigService,
    AiqfomeClient,
    AiqfomeCredentialsService,
    AiqfomeOAuthStateService,
    AiqfomeService,
    AiqfomeTokenService,
    AiqfomeWebhookService,
    AiqfomeInboundProcessor,
    AiqfomeOutboundService,
    AiqfomeOutboundProcessor,
    {
      provide: AIQFOME_REDIS,
      useFactory: () =>
        isRedisEnabled()
          ? new Redis({
              ...buildRedisConnectionOptions(),
              maxRetriesPerRequest: 1,
            })
          : null,
    },
  ],
})
export class AiqfomeModule {}
