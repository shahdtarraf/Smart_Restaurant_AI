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
} from '@nestjs/common';
import { CurrentUser, Roles } from '../auth/auth.decorators.js';
import type { AuthenticatedUser } from '../auth/auth.types.js';
import { JoiValidationPipe } from '../common/joi-validation.pipe.js';
import {
  type AiChatRequestDto,
  aiChatRequestSchema,
  type AiHistoryQueryDto,
  aiHistoryQuerySchema,
} from './ai.schemas.js';
import { AiAssistantService } from './ai.service.js';

@Controller('ai')
@Roles('manager', 'owner')
export class AiController {
  constructor(private readonly aiService: AiAssistantService) {}

  @Get('status')
  getStatus(@CurrentUser() actor: AuthenticatedUser) {
    return this.aiService.getStatus(actor);
  }

  @Post('chat')
  @HttpCode(HttpStatus.OK)
  chat(
    @CurrentUser() actor: AuthenticatedUser,
    @Body(new JoiValidationPipe(aiChatRequestSchema)) body: AiChatRequestDto,
  ) {
    return this.aiService.chat(actor, body);
  }

  @Get('history')
  getHistory(
    @CurrentUser() actor: AuthenticatedUser,
    @Query(new JoiValidationPipe(aiHistoryQuerySchema)) query: AiHistoryQueryDto,
  ) {
    return this.aiService.getHistory(actor, query);
  }

  @Post('sessions/:sessionId/clear')
  @HttpCode(HttpStatus.OK)
  clearSession(
    @CurrentUser() actor: AuthenticatedUser,
    @Param('sessionId', new ParseUUIDPipe()) sessionId: string,
  ) {
    return this.aiService.clearSession(actor, sessionId);
  }
}
