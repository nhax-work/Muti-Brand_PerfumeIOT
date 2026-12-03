import { Module } from '@nestjs/common';
import { MchModule } from '../mch/index.js';
import {
  RentalPackagesController,
  SlotRentPriceController,
  StoragePlansController,
} from './catalog.http.js';
import { CatalogQueries } from './catalog.queries.js';
import { CatalogService } from './catalog.service.js';
import {
  AgreementsController,
  RentalCheckoutsController,
  SlotRentalQuoteController,
  SltController,
} from './slt.http.js';
import { MachineOutagesController } from './outage.http.js';
import { OutageQueries } from './outage.queries.js';
import { OutageService } from './outage.service.js';
import { MachineDecommissionController, RentalRelocationsController } from './relocation.http.js';
import { RelocationQueries } from './relocation.queries.js';
import { RelocationService } from './relocation.service.js';
import { SltJobs } from './slt.jobs.js';
import { SltQueries } from './slt.queries.js';
import { SltService } from './slt.service.js';

@Module({
  // MchModule: PUT /slots/{id}/rent-price trả MachineSlot dựng bằng MchService (FR-SLT-32).
  imports: [MchModule],
  controllers: [
    AgreementsController,
    SltController,
    RentalCheckoutsController,
    SlotRentalQuoteController,
    RentalPackagesController,
    StoragePlansController,
    SlotRentPriceController,
    MachineOutagesController,
    MachineDecommissionController,
    RentalRelocationsController,
  ],
  providers: [
    SltService,
    SltQueries,
    CatalogService,
    CatalogQueries,
    SltJobs,
    OutageQueries,
    OutageService,
    RelocationQueries,
    RelocationService,
  ],
  exports: [SltService, CatalogService, SltJobs, OutageService, RelocationService],
})
export class SltModule {}
