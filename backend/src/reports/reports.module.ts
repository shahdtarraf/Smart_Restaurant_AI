import { Module } from '@nestjs/common';
import { AnalyticsModule } from '../analytics/analytics.module.js';
import { ReportExportGenerator } from './report-export.generator.js';
import { ReportsController } from './reports.controller.js';
import { ReportsService } from './reports.service.js';

@Module({
  imports: [AnalyticsModule],
  controllers: [ReportsController],
  providers: [ReportExportGenerator, ReportsService],
  exports: [ReportsService, ReportExportGenerator],
})
export class ReportsModule {}
