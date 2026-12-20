import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/index.js';
import { IdentityQueries } from './identity.queries.js';
import { StaffIdentityService } from './identity.service.js';
import { IdentityFilesController, UsrController } from './usr.http.js';
import { UsrQueries } from './usr.queries.js';
import { UsrService } from './usr.service.js';

@Module({
  imports: [AuthModule],
  controllers: [UsrController, IdentityFilesController],
  providers: [UsrQueries, UsrService, IdentityQueries, StaffIdentityService],
  exports: [StaffIdentityService],
})
export class UsrModule {}
