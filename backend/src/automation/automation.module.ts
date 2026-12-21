import { Global, Module } from '@nestjs/common';
import {
  AutomationController,
  N8nInternalController,
} from './automation.controller.js';
import {
  AUTOMATION_REPOSITORY,
  PgAutomationRepository,
} from './automation.repository.js';
import { AutomationService } from './automation.service.js';
import { N8nWebhookGuard } from './n8n-webhook.guard.js';
import { OperationalSchedulerService } from './operational-scheduler.service.js';

@Global()
@Module({
  controllers: [AutomationController, N8nInternalController],
  providers: [
    PgAutomationRepository,
    {
      provide: AUTOMATION_REPOSITORY,
      useExisting: PgAutomationRepository,
    },
    N8nWebhookGuard,
    AutomationService,
    OperationalSchedulerService,
  ],
  exports: [AutomationService, AUTOMATION_REPOSITORY],
})
export class AutomationModule {}
