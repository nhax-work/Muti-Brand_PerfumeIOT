import { Module } from '@nestjs/common';
import { RfqModule } from '../rfq/index.js';
import { SltCompensationModule, SltModule } from '../slt/index.js';
import {
  BottlesController,
  InventoryAdjustmentsController,
  InventoryBatchesController,
  RefillSessionsController,
  RefillWorklistController,
  ShipmentDeclarationsController,
  SlotBottleController,
} from './inv.http.js';
import { BatchExpiryService } from './batch-expiry.service.js';
import { InvQueries } from './inv.queries.js';
import { InvService } from './inv.service.js';
import { ShipmentPhotoService } from './shipment-photo.service.js';

@Module({
  // Chai hư hỏng sinh khoản bồi thường; phiếu nạp nối yêu cầu bổ sung và kích hoạt hóa đơn khi lắp
  // chai đầu tiên (FR-SLT-24) — cùng transaction (ADR-0018).
  imports: [SltModule, SltCompensationModule, RfqModule],
  controllers: [
    ShipmentDeclarationsController,
    InventoryBatchesController,
    BottlesController,
    RefillSessionsController,
    SlotBottleController,
    InventoryAdjustmentsController,
    RefillWorklistController,
  ],
  providers: [InvQueries, InvService, ShipmentPhotoService, BatchExpiryService],
  exports: [InvService, BatchExpiryService],
})
export class InvModule {}
