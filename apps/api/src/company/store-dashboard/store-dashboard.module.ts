import { Module } from '@nestjs/common';
import { RealtimeModule } from '../../realtime/realtime.module';
import { StoreCatalogModule } from '../store-catalog/store-catalog.module';
import { StoreDashboardController } from './store-dashboard.controller';
import { StoreDashboardService } from './store-dashboard.service';

@Module({
  imports: [StoreCatalogModule, RealtimeModule],
  controllers: [StoreDashboardController],
  providers: [StoreDashboardService],
  exports: [StoreDashboardService],
})
export class StoreDashboardModule {}
