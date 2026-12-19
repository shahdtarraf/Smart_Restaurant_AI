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
  ],
  exports: [AutomationService, AUTOMATION_REPOSITORY],
})
export class AutomationModule {}
