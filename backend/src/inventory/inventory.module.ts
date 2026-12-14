import { Module } from '@nestjs/common';
import { InventoryController } from './inventory.controller.js';
import {
  INVENTORY_REPOSITORY,
  PgInventoryRepository,
} from './inventory.repository.js';
import { InventoryService } from './inventory.service.js';

@Module({
  controllers: [InventoryController],
  providers: [
    InventoryService,
    {
      provide: INVENTORY_REPOSITORY,
      useClass: PgInventoryRepository,
    },
  ],
  exports: [InventoryService, INVENTORY_REPOSITORY],
})
export class InventoryModule {}
