import { Module } from '@nestjs/common';
import { ExpModule } from '../exp/index.js';
import { SltModule } from '../slt/index.js';
import { BndController } from './bnd.http.js';
import { BndQueries } from './bnd.queries.js';
import { BndService } from './bnd.service.js';
import { BrandLogoService } from './brand-logo.service.js';
import { BrandComplaintsController } from './complaint.http.js';
import { ComplaintQueries } from './complaint.queries.js';
import { BrandComplaintService } from './complaint.service.js';

@Module({
  // Gỡ đình chỉ dời hạn ân hạn và hạn nhận hàng (FR-BND-11). SLT và EXP không import BND.
  imports: [SltModule, ExpModule],
  controllers: [BndController, BrandComplaintsController],
  providers: [BndService, BrandLogoService, BndQueries, BrandComplaintService, ComplaintQueries],
  exports: [BndService],
})
export class BndModule {}
