import { Module } from '@nestjs/common';
import { MchModule } from '../mch/index.js';
import { MntController } from './mnt.http.js';
import { MntQueries } from './mnt.queries.js';
import { MntService } from './mnt.service.js';

@Module({
  // MCH không import MNT, nên không tạo vòng phụ thuộc module.
  imports: [MchModule],
  controllers: [MntController],
  providers: [MntQueries, MntService],
  exports: [MntQueries, MntService],
})
export class MntModule {}
