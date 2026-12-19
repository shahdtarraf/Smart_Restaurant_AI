import { Module } from '@nestjs/common';
import { TablesModule } from '../tables/tables.module.js';
import { ReservationsController } from './reservations.controller.js';
import {
  PgReservationsRepository,
  RESERVATIONS_REPOSITORY,
} from './reservations.repository.js';
import { ReservationsService } from './reservations.service.js';

@Module({
  imports: [TablesModule],
  controllers: [ReservationsController],
  providers: [
    PgReservationsRepository,
    {
      provide: RESERVATIONS_REPOSITORY,
      useExisting: PgReservationsRepository,
    },
    ReservationsService,
  ],
  exports: [ReservationsService, RESERVATIONS_REPOSITORY],
})
export class ReservationsModule {}
