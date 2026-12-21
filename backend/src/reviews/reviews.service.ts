import { Inject, Injectable, Logger } from '@nestjs/common';
import type { AuthenticatedUser } from '../auth/auth.types.js';
import { NotificationsService } from '../notifications/notifications.service.js';
import {
  REVIEWS_REPOSITORY,
  type ReviewsRepository,
} from './reviews.repository.js';
import type {
  FollowUpReviewDto,
  ListReviewsQueryDto,
  SubmitOrderReviewDto,
} from './reviews.schemas.js';
import type {
  OrderReviewDto,
  PaginatedReviewsDto,
  PublicMenuItemReviewsDto,
  ReviewEligibleOrderDto,
  ReviewsSummaryDto,
} from './reviews.types.js';
import { analyzeReviewSentiment } from './sentiment.analyzer.js';

@Injectable()
export class ReviewsService {
  private readonly logger = new Logger(ReviewsService.name);

  constructor(
    @Inject(REVIEWS_REPOSITORY)
    private readonly repo: ReviewsRepository,
    private readonly notifications: NotificationsService,
  ) {}

  async listEligibleOrders(
    actor: AuthenticatedUser,
  ): Promise<ReviewEligibleOrderDto[]> {
    return this.repo.listEligibleOrdersForCustomer(actor.id);
  }

  async getOrderReview(
    actor: AuthenticatedUser,
    orderId: string,
  ): Promise<OrderReviewDto | null> {
    return this.repo.findOrderReviewByOrderId(actor, orderId);
  }

  async submitOrderReview(
    actor: AuthenticatedUser,
    orderId: string,
    dto: SubmitOrderReviewDto,
  ): Promise<OrderReviewDto> {
    const avgItems =
      dto.itemRatings.reduce((acc, r) => acc + r.rating, 0) /
      dto.itemRatings.length;
    const effectiveOverall =
      dto.overallRating ??
      Math.max(1, Math.min(5, Math.round((dto.serviceRating + avgItems) / 2)));

    const sentiment = analyzeReviewSentiment({
      overallRating: effectiveOverall,
      serviceRating: dto.serviceRating,
      itemRatings: dto.itemRatings.map((r) => r.rating),
      comment: dto.comment,
      itemComments: dto.itemRatings.map((r) => r.comment),
    });

    const created = await this.repo.submitOrderReviewAtomic(
      actor,
      orderId,
      { ...dto, overallRating: effectiveOverall },
      sentiment,
    );

    if (created.requiresManagerFollowup) {
      await this.notifications
        .dispatchToRoles({
          roles: ['manager', 'owner'],
          type: 'negative_review_alert',
          priority: 'high',
          titleAr: `تنبيه تقييم سلبي للطلب ${created.orderNumber}`,
          messageAr: `سجّل الزبون ${created.customerName} تقييماً منخفضاً (${created.overallRating}/5 عام، ${created.serviceRating}/5 للخدمة)${created.comment ? ` — "${created.comment.slice(0, 120)}"` : ''}. يرجى المتابعة الإدارية.`,
          actionUrl: `/orders/${created.orderId}`,
          relatedEntityType: 'order_review',
          relatedEntityId: created.id,
          dedupKey: `negative-review:${created.id}`,
          metadata: {
            reviewId: created.id,
            orderId: created.orderId,
            orderNumber: created.orderNumber,
            overallRating: created.overallRating,
            serviceRating: created.serviceRating,
            sentimentLabel: created.sentimentLabel,
            sentimentScore: created.sentimentScore,
          },
        })
        .catch((err: unknown) => {
          this.logger.warn(
            `Non-fatal negative review alert failure: ${err instanceof Error ? err.message : String(err)}`,
          );
        });
    }

    return created;
  }

  async listReviews(query: ListReviewsQueryDto): Promise<PaginatedReviewsDto> {
    return this.repo.listReviews(query);
  }

  async getSummary(): Promise<ReviewsSummaryDto> {
    return this.repo.getReviewsSummary();
  }

  async markFollowedUp(
    actor: AuthenticatedUser,
    reviewId: string,
    dto: FollowUpReviewDto,
  ): Promise<OrderReviewDto> {
    return this.repo.markReviewFollowedUp(actor, reviewId, dto.notes);
  }

  async getPublicItemReviews(
    menuItemId: string,
  ): Promise<PublicMenuItemReviewsDto> {
    return this.repo.getPublicMenuItemReviews(menuItemId);
  }
}
