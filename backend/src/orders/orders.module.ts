import { Module } from '@nestjs/common';
import { KdsController } from './kds.controller.js';
import { OrdersController } from './orders.controller.js';
import { OrdersRealtimePublisher } from './orders.realtime.js';
import { ORDERS_REPOSITORY, PgOrdersRepository } from './orders.repository.js';
import { OrdersService } from './orders.service.js';

@Module({
  controllers: [OrdersController, KdsController],
  providers: [
    OrdersService,
    OrdersRealtimePublisher,
    {
      provide: ORDERS_REPOSITORY,
      useClass: PgOrdersRepository,
    },
  ],
  exports: [OrdersService, ORDERS_REPOSITORY, OrdersRealtimePublisher],
})
export class OrdersModule {}
