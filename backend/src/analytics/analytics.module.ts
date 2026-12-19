import { Module } from '@nestjs/common';
import { AnalyticsController } from './analytics.controller.js';
import {
  ANALYTICS_REPOSITORY,
  PgAnalyticsRepository,
} from './analytics.repository.js';
import { AnalyticsService } from './analytics.service.js';

@Module({
  controllers: [AnalyticsController],
  providers: [
    PgAnalyticsRepository,
    {
      provide: ANALYTICS_REPOSITORY,
      useExisting: PgAnalyticsRepository,
    },
    AnalyticsService,
  ],
  exports: [AnalyticsService, ANALYTICS_REPOSITORY],
})
export class AnalyticsModule {}
