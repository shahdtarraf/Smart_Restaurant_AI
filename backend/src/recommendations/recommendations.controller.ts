import {
  Body,
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
} from '@nestjs/common';
import { CurrentUser, Public, Roles } from '../auth/auth.decorators.js';
import type { AuthenticatedUser } from '../auth/auth.types.js';
import { JoiValidationPipe } from '../common/joi-validation.pipe.js';
import {
  getRecommendationsQuerySchema,
  recordRecommendationEventSchema,
  type GetRecommendationsQueryDto,
  type RecordRecommendationEventDto,
} from './recommendations.schemas.js';
import { RecommendationsService } from './recommendations.service.js';

@Controller('recommendations')
export class RecommendationsController {
  constructor(
    private readonly recommendationsService: RecommendationsService,
  ) {}

  @Public()
  @Get('public')
  getPublicPopular(
    @Query(new JoiValidationPipe(getRecommendationsQuerySchema))
    query: GetRecommendationsQueryDto,
  ) {
    return this.recommendationsService.getPublicPopular(query);
  }

  @Get('me')
  @Roles('customer', 'receptionist', 'manager', 'owner')
  getPersonalized(
    @CurrentUser() actor: AuthenticatedUser,
    @Query(new JoiValidationPipe(getRecommendationsQuerySchema))
    query: GetRecommendationsQueryDto,
  ) {
    return this.recommendationsService.getForActor(actor, query);
  }

  @Public()
  @Get('substitutes/:menuItemId')
  getSubstitutes(
    @Param('menuItemId', ParseUUIDPipe) menuItemId: string,
    @Query('limit') limitRaw?: string,
  ) {
    const parsed = limitRaw ? Number(limitRaw) : 4;
    const limit = Number.isFinite(parsed) && parsed > 0 ? Math.floor(parsed) : 4;
    return this.recommendationsService.getSubstitutes(menuItemId, limit);
  }

  @Post('events')
  @Roles('customer', 'receptionist', 'manager', 'owner')
  recordEvent(
    @CurrentUser() actor: AuthenticatedUser,
    @Body(new JoiValidationPipe(recordRecommendationEventSchema))
    body: RecordRecommendationEventDto,
  ) {
    return this.recommendationsService.recordEvent(actor, body);
  }
}
