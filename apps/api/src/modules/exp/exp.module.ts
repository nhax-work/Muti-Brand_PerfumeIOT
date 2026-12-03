/**
 * Module EXP — Trả hàng (FR-EXP-26 ÷ 28, ADR-0014) và hàng hỏng khi vận chuyển (FR-EXP-29 ÷ 31,
 * ADR-0037).
 */

import { Module } from '@nestjs/common';
import { InvModule } from '../inv/index.js';
import { ExpHttp, ReturnDamageReportsController } from './exp.http.js';
import { ExpJobs } from './exp.jobs.js';
import { ExpQueries } from './exp.queries.js';
import { ExpService } from './exp.service.js';
import { ReturnShipmentQueries } from './return-shipment.queries.js';
import { ReturnShipmentService } from './return-shipment.service.js';

@Module({
  // Duyệt báo hỏng ghi chai DAMAGED qua INV trong cùng transaction (FR-EXP-31). INV không import EXP.
  imports: [InvModule],
  controllers: [ExpHttp, ReturnDamageReportsController],
  providers: [ExpQueries, ExpService, ExpJobs, ReturnShipmentQueries, ReturnShipmentService],
  exports: [ExpQueries, ExpService, ExpJobs, ReturnShipmentService],
})
export class ExpModule {}
