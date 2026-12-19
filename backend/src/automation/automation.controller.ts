import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { CurrentUser, Public, Roles } from '../auth/auth.decorators.js';
import type { AuthenticatedUser } from '../auth/auth.types.js';
import { JoiValidationPipe } from '../common/joi-validation.pipe.js';
import {
  type ListAutomationLogsQueryDto,
  listAutomationLogsQuerySchema,
  type MarkReservationRemindedDto,
  markReservationRemindedSchema,
  type N8nNotifyActionDto,
  n8nNotifyActionSchema,
  type ReportN8nExecutionDto,
  reportN8nExecutionSchema,
  type RunOperationalCheckDto,
  runOperationalCheckSchema,
} from './automation.schemas.js';
import { AutomationService } from './automation.service.js';
import { N8nWebhookGuard } from './n8n-webhook.guard.js';

@Controller('automation')
export class AutomationController {
  constructor(private readonly automationService: AutomationService) {}

  @Get('status')
  @Roles('manager', 'owner')
  getStatus() {
    return this.automationService.getStatus();
  }

  @Get('logs')
  @Roles('manager', 'owner')
  listLogs(
    @Query(new JoiValidationPipe(listAutomationLogsQuerySchema))
    query: ListAutomationLogsQueryDto,
  ) {
    return this.automationService.listLogs(query);
  }

  @Post('events/:logId/retry')
  @Roles('manager', 'owner')
  @HttpCode(HttpStatus.OK)
  retryEvent(
    @CurrentUser() actor: AuthenticatedUser,
    @Param('logId', new ParseUUIDPipe()) logId: string,
  ) {
    return this.automationService.retryFailedOutboundEvent(actor, logId);
  }

  @Post('triggers/run-check')
  @Roles('manager', 'owner')
  @HttpCode(HttpStatus.OK)
  runOperationalCheck(
    @CurrentUser() actor: AuthenticatedUser,
    @Body(new JoiValidationPipe(runOperationalCheckSchema))
    body: RunOperationalCheckDto,
  ) {
    return this.automationService.runOperationalCheck(actor, body);
  }
}

/**
 * نقاط التكامل الداخلية المحمية بـ HMAC-SHA256 والتحقق من الطابع الزمني لمحرك n8n فقط.
 * لا يُسمح لـ n8n بالاتصال المباشر بقاعدة البيانات أو تعديل السجلات المالية/المخزنية مباشرة.
 */
@Public()
@UseGuards(N8nWebhookGuard)
@Controller('internal/n8n')
export class N8nInternalController {
  constructor(private readonly automationService: AutomationService) {}

  @Post('actions/notify')
  @HttpCode(HttpStatus.OK)
  notifyAction(
    @Body(new JoiValidationPipe(n8nNotifyActionSchema))
    body: N8nNotifyActionDto,
  ) {
    return this.automationService.handleInboundNotifyAction(body);
  }

  @Get('queries/due-reservation-reminders')
  getDueReservationReminders(@Query('windowMinutes') windowMinutes?: string) {
    const parsed = Number(windowMinutes ?? 60);
    return this.automationService.getDueReservationReminders(
      Number.isFinite(parsed) ? parsed : 60,
    );
  }

  @Post('actions/mark-reservation-reminded')
  @HttpCode(HttpStatus.OK)
  markReservationReminded(
    @Body(new JoiValidationPipe(markReservationRemindedSchema))
    body: MarkReservationRemindedDto,
  ) {
    return this.automationService.markReservationReminded(body);
  }

  @Get('queries/delayed-orders')
  getDelayedOrders() {
    return this.automationService.getDelayedOrders();
  }

  @Get('queries/daily-summary')
  getDailySummary(@Query('date') date?: string) {
    const cleanDate =
      date && /^\d{4}-\d{2}-\d{2}$/.test(date) ? date : undefined;
    return this.automationService.getDailySummary(cleanDate);
  }

  @Get('queries/waitlist-next')
  getNextWaitlistCandidate(
    @Query('tableCapacity') tableCapacity?: string,
    @Query('preferredZone') preferredZone?: string,
  ) {
    const cap = Number(tableCapacity ?? 4);
    const zone =
      preferredZone === 'indoor' || preferredZone === 'outdoor'
        ? preferredZone
        : undefined;
    return this.automationService.getNextWaitlistCandidate({
      tableCapacity: Number.isFinite(cap) && cap > 0 ? cap : 4,
      preferredZone: zone,
    });
  }

  @Post('executions/report')
  @HttpCode(HttpStatus.OK)
  reportExecution(
    @Body(new JoiValidationPipe(reportN8nExecutionSchema))
    body: ReportN8nExecutionDto,
  ) {
    return this.automationService.recordInboundExecutionReport(body);
  }
}
