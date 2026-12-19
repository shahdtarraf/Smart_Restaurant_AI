import { Global, Module } from '@nestjs/common';
import { NotificationsController } from './notifications.controller.js';
import {
  NOTIFICATIONS_REPOSITORY,
  PgNotificationsRepository,
} from './notifications.repository.js';
import { NotificationsService } from './notifications.service.js';

@Global()
@Module({
  controllers: [NotificationsController],
  providers: [
    PgNotificationsRepository,
    {
      provide: NOTIFICATIONS_REPOSITORY,
      useExisting: PgNotificationsRepository,
    },
    NotificationsService,
  ],
  exports: [NotificationsService, NOTIFICATIONS_REPOSITORY],
})
export class NotificationsModule {}
