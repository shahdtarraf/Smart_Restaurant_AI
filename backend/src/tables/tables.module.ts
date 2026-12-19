import { Module } from '@nestjs/common';
import { TablesController } from './tables.controller.js';
import { PgTablesRepository, TABLES_REPOSITORY } from './tables.repository.js';
import { TablesService } from './tables.service.js';

@Module({
  controllers: [TablesController],
  providers: [
    PgTablesRepository,
    {
      provide: TABLES_REPOSITORY,
      useExisting: PgTablesRepository,
    },
    TablesService,
  ],
  exports: [TablesService, TABLES_REPOSITORY],
})
export class TablesModule {}
