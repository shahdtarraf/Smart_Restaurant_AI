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
  followUpReviewSchema,
  listReviewsQuerySchema,
  submitOrderReviewSchema,
  type FollowUpReviewDto,
  type ListReviewsQueryDto,
  type SubmitOrderReviewDto,
} from './reviews.schemas.js';
import { ReviewsService } from './reviews.service.js';

@Controller('reviews')
export class ReviewsController {
  constructor(private readonly reviewsService: ReviewsService) {}

  @Get('eligible-orders')
  @Roles('customer')
  listEligibleOrders(@CurrentUser() actor: AuthenticatedUser) {
    return this.reviewsService.listEligibleOrders(actor);
  }

  @Get('summary')
  @Roles('manager', 'owner')
  getSummary() {
    return this.reviewsService.getSummary();
  }

  @Get()
  @Roles('manager', 'owner')
  listReviews(
    @Query(new JoiValidationPipe(listReviewsQuerySchema))
    query: ListReviewsQueryDto,
  ) {
    return this.reviewsService.listReviews(query);
  }

  @Public()
  @Get('items/:menuItemId')
  getPublicItemReviews(
    @Param('menuItemId', ParseUUIDPipe) menuItemId: string,
  ) {
    return this.reviewsService.getPublicItemReviews(menuItemId);
  }

  @Get('orders/:orderId')
  @Roles('customer', 'receptionist', 'manager', 'owner')
  getOrderReview(
    @CurrentUser() actor: AuthenticatedUser,
    @Param('orderId', ParseUUIDPipe) orderId: string,
  ) {
    return this.reviewsService.getOrderReview(actor, orderId);
  }

  @Post('orders/:orderId')
  @Roles('customer')
  submitOrderReview(
    @CurrentUser() actor: AuthenticatedUser,
    @Param('orderId', ParseUUIDPipe) orderId: string,
    @Body(new JoiValidationPipe(submitOrderReviewSchema))
    body: SubmitOrderReviewDto,
  ) {
    return this.reviewsService.submitOrderReview(actor, orderId, body);
  }

  @Post(':reviewId/follow-up')
  @Roles('manager', 'owner')
  markFollowedUp(
    @CurrentUser() actor: AuthenticatedUser,
    @Param('reviewId', ParseUUIDPipe) reviewId: string,
    @Body(new JoiValidationPipe(followUpReviewSchema)) body: FollowUpReviewDto,
  ) {
    return this.reviewsService.markFollowedUp(actor, reviewId, body);
  }
}
