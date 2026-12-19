import { Module } from '@nestjs/common';
import { ReservationsModule } from '../reservations/reservations.module.js';
import { WaitlistModule } from '../waitlist/waitlist.module.js';
import { BillingController } from './billing.controller.js';
import {
  BILLING_REPOSITORY,
  PgBillingRepository,
} from './billing.repository.js';
import { BillingService } from './billing.service.js';
import { InvoicePdfGenerator } from './invoice-pdf.generator.js';
import { PaymentsController } from './payments.controller.js';

@Module({
  imports: [ReservationsModule, WaitlistModule],
  controllers: [BillingController, PaymentsController],
  providers: [
    PgBillingRepository,
    {
      provide: BILLING_REPOSITORY,
      useExisting: PgBillingRepository,
    },
    InvoicePdfGenerator,
    BillingService,
  ],
  exports: [BillingService, BILLING_REPOSITORY],
})
export class BillingModule {}
