import { Module } from '@nestjs/common';
import {
  MENU_STORAGE_GATEWAY,
  SupabaseMenuStorageGateway,
} from './menu-storage.gateway.js';
import { MenuController } from './menu.controller.js';
import { MENU_REPOSITORY, PgMenuRepository } from './menu.repository.js';
import { MenuService } from './menu.service.js';

@Module({
  controllers: [MenuController],
  providers: [
    MenuService,
    {
      provide: MENU_REPOSITORY,
      useClass: PgMenuRepository,
    },
    {
      provide: MENU_STORAGE_GATEWAY,
      useClass: SupabaseMenuStorageGateway,
    },
  ],
  exports: [MenuService, MENU_REPOSITORY, MENU_STORAGE_GATEWAY],
})
export class MenuModule {}
