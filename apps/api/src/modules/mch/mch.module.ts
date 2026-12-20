import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/index.js';
import { DspModule } from '../dsp/index.js';
import { EvdModule } from '../evd/index.js';
import { OrdModule } from '../ord/index.js';
import { BottleCheckService } from './bottle-check.service.js';
import { BottleEventsQueries } from './bottle-events.queries.js';
import { MachineModeService } from './machine-mode.service.js';
import { MachineStaffQueries } from './machine-staff.queries.js';
import { MachineStaffService } from './machine-staff.service.js';
import {
  AvailableSlotsController,
  BottleEventPhotosController,
  LocationsController,
  MachineSalesStopsController,
  MachinesController,
  RentalBottleEventsController,
  SlotsController,
} from './mch.http.js';
import { MchQueries } from './mch.queries.js';
import { MchService } from './mch.service.js';
import { SalesStopsService } from './sales-stops.service.js';

@Module({
  // ORD, DSP và EVD không import MCH, nên không tạo vòng phụ thuộc module.
  imports: [AuthModule, OrdModule, DspModule, EvdModule],
  // AvailableSlotsController đứng trước SlotsController: `/slots/available` phải khớp trước `/slots/:id`.
  controllers: [
    LocationsController,
    MachinesController,
    AvailableSlotsController,
    SlotsController,
    MachineSalesStopsController,
    RentalBottleEventsController,
    BottleEventPhotosController,
  ],
  providers: [
    MchQueries,
    MchService,
    MachineModeService,
    SalesStopsService,
    BottleCheckService,
    BottleEventsQueries,
    MachineStaffQueries,
    MachineStaffService,
  ],
  exports: [MchService, MchQueries, MachineModeService, BottleCheckService],
})
export class MchModule {}
