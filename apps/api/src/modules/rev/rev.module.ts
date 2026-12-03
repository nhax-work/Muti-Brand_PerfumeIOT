import { Module } from '@nestjs/common';
import { SltModule } from '../slt/index.js';
import { BrandPayoutsController, RevenueController } from './rev.http.js';
import { RevQueries } from './rev.queries.js';
import { RevService } from './rev.service.js';

@Module({
  imports: [SltModule],
  controllers: [BrandPayoutsController, RevenueController],
  providers: [RevQueries, RevService],
  exports: [RevService],
})
export class RevModule {}
