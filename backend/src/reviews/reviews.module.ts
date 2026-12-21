import { Module } from '@nestjs/common';
import { ReviewsController } from './reviews.controller.js';
import { PgReviewsRepository, REVIEWS_REPOSITORY } from './reviews.repository.js';
import { ReviewsService } from './reviews.service.js';

@Module({
  controllers: [ReviewsController],
  providers: [
    {
      provide: REVIEWS_REPOSITORY,
      useClass: PgReviewsRepository,
    },
    ReviewsService,
  ],
  exports: [ReviewsService],
})
export class ReviewsModule {}
