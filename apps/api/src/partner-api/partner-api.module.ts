import { Logger, Module } from '@nestjs/common';
import Redis from 'ioredis';
import { buildRedisConnectionOptions } from '../common/redis-connection';
import { isRedisEnabled } from '../common/runtime-environment';
import { DeliveriesModule } from '../deliveries/deliveries.module';
import { AdminPartnerKeysController } from './controllers/admin-partner-keys.controller';
import { PartnerMeController } from './controllers/partner-me.controller';
import { PartnerQuotesController } from './controllers/partner-quotes.controller';
import { PartnerDocsController } from './docs/partner-docs.controller';
import { PartnerApiKeyGuard } from './guards/partner-api-key.guard';
import { PartnerRateLimitGuard } from './guards/partner-rate-limit.guard';
import { PartnerScopesGuard } from './guards/partner-scopes.guard';
import {
  PARTNER_API_REDIS,
  PARTNER_REDIS_COMMAND_TIMEOUT_MS,
  PARTNER_REDIS_CONNECT_TIMEOUT_MS,
  PARTNER_REDIS_LOG_COOLDOWN_MS,
} from './partner-api.constants';
import { PartnerExceptionFilter } from './partner-api.exception';
import { PartnerDeliveriesController } from './partner-deliveries.controller';
import { PartnerDeliveriesService } from './partner-deliveries.service';
import { PartnerQuoteTokenService } from './partner-quote-token.service';
import { PartnerApiKeysService } from './services/partner-api-keys.service';
import { PartnerRateLimitService } from './services/partner-rate-limit.service';

@Module({
  imports: [DeliveriesModule],
  controllers: [
    AdminPartnerKeysController,
    PartnerMeController,
    PartnerDeliveriesController,
    PartnerQuotesController,
    PartnerDocsController,
  ],
  providers: [
    PartnerApiKeysService,
    PartnerRateLimitService,
    PartnerDeliveriesService,
    PartnerQuoteTokenService,
    PartnerApiKeyGuard,
    PartnerScopesGuard,
    PartnerRateLimitGuard,
    PartnerExceptionFilter,
    {
      provide: PARTNER_API_REDIS,
      useFactory: () => {
        if (!isRedisEnabled()) {
          return null;
        }
        const logger = new Logger('PartnerApiRedis');
        let lastErrorLogAt = 0;
        const client = new Redis({
          ...buildRedisConnectionOptions(),
          lazyConnect: true,
          enableOfflineQueue: false,
          maxRetriesPerRequest: 1,
          connectTimeout: PARTNER_REDIS_CONNECT_TIMEOUT_MS,
          commandTimeout: PARTNER_REDIS_COMMAND_TIMEOUT_MS,
        });
        client.on('error', (error: Error) => {
          const now = Date.now();
          if (now - lastErrorLogAt >= PARTNER_REDIS_LOG_COOLDOWN_MS) {
            lastErrorLogAt = now;
            logger.warn(
              `Erro na conexão Redis dedicada da Partner API (${error.name || 'Error'}).`,
            );
          }
        });
        return client;
      },
    },
  ],
  exports: [
    PartnerApiKeysService,
    PartnerRateLimitService,
    PartnerDeliveriesService,
    PartnerApiKeyGuard,
    PartnerScopesGuard,
    PartnerRateLimitGuard,
    PartnerExceptionFilter,
  ],
})
export class PartnerApiModule {}
