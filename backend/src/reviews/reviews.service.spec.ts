import { describe, expect, it, vi } from 'vitest';
import type { AuthenticatedUser } from '../auth/auth.types.js';
import type { NotificationsService } from '../notifications/notifications.service.js';
import type { ReviewsRepository } from './reviews.repository.js';
import { ReviewsService } from './reviews.service.js';
import type { OrderReviewDto } from './reviews.types.js';

const customerActor: AuthenticatedUser = {
  id: '00000000-0000-0000-0000-000000000010',
  authUserId: '00000000-0000-0000-0000-000000000010',
  email: 'cust@example.com',
  fullName: 'زبون تجريبي',
  phone: null,
  role: 'customer',
  accountStatus: 'active',
  notificationsEnabled: true,
  preferredLanguage: 'ar',
};

function makeReviewDto(overrides?: Partial<OrderReviewDto>): OrderReviewDto {
  return {
    id: '11111111-1111-1111-1111-111111111111',
    orderId: '22222222-2222-2222-2222-222222222222',
    orderNumber: 'ORD-20261220-ABCDEF',
    customerId: customerActor.id,
    customerName: customerActor.fullName,
    serviceRating: 1,
    overallRating: 1,
    comment: 'الطعام بارد ومتأخر',
    sentimentLabel: 'negative',
    sentimentScore: -0.9,
    requiresManagerFollowup: true,
    followedUpBy: null,
    followedUpByName: null,
    followedUpAt: null,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
    itemReviews: [],
    ...overrides,
  };
}

describe('ReviewsService', () => {
  it('dispatches negative_review_alert to manager and owner on negative review', async () => {
    const repo: Partial<ReviewsRepository> = {
      submitOrderReviewAtomic: vi.fn().mockResolvedValue(makeReviewDto()),
    };
    const dispatchToRoles = vi.fn().mockResolvedValue({
      createdCount: 2,
      deduplicatedCount: 0,
      suppressedCount: 0,
      recipientIds: [],
    });
    const notifications = {
      dispatchToRoles,
    } as unknown as NotificationsService;

    const service = new ReviewsService(
      repo as ReviewsRepository,
      notifications,
    );

    const res = await service.submitOrderReview(
      customerActor,
      '22222222-2222-2222-2222-222222222222',
      {
        serviceRating: 1,
        overallRating: 1,
        comment: 'الطعام بارد ومتأخر',
        itemRatings: [
          {
            orderItemId: '33333333-3333-3333-3333-333333333333',
            rating: 1,
          },
        ],
      },
    );

    expect(res.requiresManagerFollowup).toBe(true);
    expect(dispatchToRoles).toHaveBeenCalledTimes(1);
    expect(dispatchToRoles).toHaveBeenCalledWith(
      expect.objectContaining({
        roles: ['manager', 'owner'],
        type: 'negative_review_alert',
        priority: 'high',
      }),
    );
  });

  it('does not alert manager when review is positive', async () => {
    const repo: Partial<ReviewsRepository> = {
      submitOrderReviewAtomic: vi.fn().mockResolvedValue(
        makeReviewDto({
          serviceRating: 5,
          overallRating: 5,
          comment: 'ممتاز ولذيذ',
          sentimentLabel: 'positive',
          sentimentScore: 0.95,
          requiresManagerFollowup: false,
        }),
      ),
    };
    const dispatchToRoles = vi.fn();
    const notifications = {
      dispatchToRoles,
    } as unknown as NotificationsService;

    const service = new ReviewsService(
      repo as ReviewsRepository,
      notifications,
    );

    await service.submitOrderReview(
      customerActor,
      '22222222-2222-2222-2222-222222222222',
      {
        serviceRating: 5,
        overallRating: 5,
        comment: 'ممتاز ولذيذ',
        itemRatings: [
          {
            orderItemId: '33333333-3333-3333-3333-333333333333',
            rating: 5,
          },
        ],
      },
    );

    expect(dispatchToRoles).not.toHaveBeenCalled();
  });
});
