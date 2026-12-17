import { Module } from '@nestjs/common';
import { RealtimeModule } from '../../realtime/realtime.module';
import { StoreCatalogModule } from '../store-catalog/store-catalog.module';
import { CompanyStorePrintingController } from './company-store-printing.controller';
import { PrintAgentController } from './print-agent.controller';
import { StorePrintAgentGuard } from './store-print-agent.guard';
import { StorePrintingService } from './store-printing.service';

@Module({
  imports: [StoreCatalogModule, RealtimeModule],
  controllers: [CompanyStorePrintingController, PrintAgentController],
  providers: [StorePrintingService, StorePrintAgentGuard],
  exports: [StorePrintingService],
})
export class StorePrintingModule {}
