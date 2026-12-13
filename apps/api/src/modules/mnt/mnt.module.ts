import { Module } from '@nestjs/common';
import { MchModule } from '../mch/index.js';
import { AutoTicketService } from './auto-ticket.service.js';
import { MntController } from './mnt.http.js';
import { MntQueries } from './mnt.queries.js';
import { MntService } from './mnt.service.js';
import { OperatorTicketService } from './operator-ticket.service.js';

@Module({
  // MCH không import MNT, nên không tạo vòng phụ thuộc module.
  imports: [MchModule],
  controllers: [MntController],
  // AutoTicketService tự đăng ký nhận cảnh báo mới với ALR lúc khởi động (FR-ALR-13, ADR-0038).
  // OperatorTicketService tự đăng ký với MCH để tạo phiếu khi nhân viên tự chuyển bảo trì (ADR-0050).
  providers: [MntQueries, MntService, AutoTicketService, OperatorTicketService],
  exports: [MntQueries, MntService, AutoTicketService],
})
export class MntModule {}
