import { Module } from '@nestjs/common';
import { AnalyticsModule } from '../analytics/analytics.module.js';
import { AiController } from './ai.controller.js';
import { AiAssistantService } from './ai.service.js';
import {
  GEMINI_CLIENT_GATEWAY,
  GoogleGenAiGateway,
} from './gemini.gateway.js';

@Module({
  imports: [AnalyticsModule],
  controllers: [AiController],
  providers: [
    GoogleGenAiGateway,
    {
      provide: GEMINI_CLIENT_GATEWAY,
      useExisting: GoogleGenAiGateway,
    },
    AiAssistantService,
  ],
  exports: [AiAssistantService, GEMINI_CLIENT_GATEWAY],
})
export class AiModule {}
