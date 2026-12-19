import { Controller, Get, Param, Query, Res } from '@nestjs/common';
import type { Response } from 'express';
import { CurrentUser, Roles } from '../auth/auth.decorators.js';
import type { AuthenticatedUser } from '../auth/auth.types.js';
import { JoiValidationPipe } from '../common/joi-validation.pipe.js';
import {
  type ExportReportQueryDto,
  exportReportQuerySchema,
  type GenerateReportQueryDto,
  generateReportQuerySchema,
} from './reports.schemas.js';
import { ReportsService } from './reports.service.js';

@Controller('reports')
@Roles('inventory_officer', 'manager', 'owner')
export class ReportsController {
  constructor(private readonly reportsService: ReportsService) {}

  @Get('catalog')
  getCatalog(@CurrentUser() actor: AuthenticatedUser) {
    return this.reportsService.getCatalog(actor);
  }

  @Get('history')
  listHistory(@CurrentUser() actor: AuthenticatedUser) {
    return this.reportsService.listAuditHistory(actor);
  }

  @Get(':reportKind')
  generateReport(
    @CurrentUser() actor: AuthenticatedUser,
    @Param('reportKind') reportKind: string,
    @Query(new JoiValidationPipe(generateReportQuerySchema))
    query: GenerateReportQueryDto,
  ) {
    return this.reportsService.generateReport(actor, reportKind, query);
  }

  @Get(':reportKind/export')
  async exportReport(
    @CurrentUser() actor: AuthenticatedUser,
    @Param('reportKind') reportKind: string,
    @Query(new JoiValidationPipe(exportReportQuerySchema))
    query: ExportReportQueryDto,
    @Res() res: Response,
  ): Promise<void> {
    const { buffer, contentType, filename } =
      await this.reportsService.exportReport(actor, reportKind, query);

    res.setHeader('Content-Type', contentType);
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="${filename}"`,
    );
    res.setHeader('Content-Length', buffer.length);
    res.setHeader('Cache-Control', 'no-store');
    res.end(buffer);
  }
}
