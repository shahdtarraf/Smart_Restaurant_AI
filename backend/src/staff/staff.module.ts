import { Module } from '@nestjs/common';
import { StaffController } from './staff.controller.js';
import { PgStaffRepository, STAFF_REPOSITORY } from './staff.repository.js';
import { StaffSchedulingService } from './staff.service.js';

@Module({
  controllers: [StaffController],
  providers: [
    PgStaffRepository,
    {
      provide: STAFF_REPOSITORY,
      useExisting: PgStaffRepository,
    },
    StaffSchedulingService,
  ],
  exports: [StaffSchedulingService, STAFF_REPOSITORY],
})
export class StaffModule {}
