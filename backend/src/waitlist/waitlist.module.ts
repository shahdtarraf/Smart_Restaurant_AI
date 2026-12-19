import { Module } from '@nestjs/common';
import { WaitlistController } from './waitlist.controller.js';
import {
  PgWaitlistRepository,
  WAITLIST_REPOSITORY,
} from './waitlist.repository.js';
import { WaitlistService } from './waitlist.service.js';

@Module({
  controllers: [WaitlistController],
  providers: [
    PgWaitlistRepository,
    {
      provide: WAITLIST_REPOSITORY,
      useExisting: PgWaitlistRepository,
    },
    WaitlistService,
  ],
  exports: [WaitlistService, WAITLIST_REPOSITORY],
})
export class WaitlistModule {}
