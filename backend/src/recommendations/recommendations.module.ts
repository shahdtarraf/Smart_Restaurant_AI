import { Module } from '@nestjs/common';
import { RecommendationsController } from './recommendations.controller.js';
import {
  PgRecommendationsRepository,
  RECOMMENDATIONS_REPOSITORY,
} from './recommendations.repository.js';
import { RecommendationsService } from './recommendations.service.js';

@Module({
  controllers: [RecommendationsController],
  providers: [
    {
      provide: RECOMMENDATIONS_REPOSITORY,
      useClass: PgRecommendationsRepository,
    },
    RecommendationsService,
  ],
  exports: [RecommendationsService],
})
export class RecommendationsModule {}
