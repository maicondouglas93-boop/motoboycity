import { Module } from '@nestjs/common';
import { StoreCatalogModule } from '../store-catalog/store-catalog.module';
import { StorePrintingModule } from '../store-printing/store-printing.module';
import { StoreCashClosingController } from './store-cash-closing.controller';
import { StoreCashClosingService } from './store-cash-closing.service';

@Module({
  imports: [StoreCatalogModule, StorePrintingModule],
  controllers: [StoreCashClosingController],
  providers: [StoreCashClosingService],
  exports: [StoreCashClosingService],
})
export class StoreCashClosingModule {}
