import { describe, expect, it, vi } from 'vitest';
import type { AuthenticatedUser } from '../auth/auth.types.js';
import type { RecommendationsRepository } from './recommendations.repository.js';
import { RecommendationsService } from './recommendations.service.js';

const customerActor: AuthenticatedUser = {
  id: '00000000-0000-0000-0000-000000000099',
  authUserId: '00000000-0000-0000-0000-000000000099',
  email: 'cust@example.com',
  fullName: 'زبون',
  phone: null,
  role: 'customer',
  accountStatus: 'active',
  notificationsEnabled: true,
  preferredLanguage: 'ar',
};

describe('RecommendationsService', () => {
  it('enforces customer self-scoping even if customerId query param is spoofed', async () => {
    const getPersonalizedForCustomer = vi.fn().mockResolvedValue({
      customerId: customerActor.id,
      mode: 'cold_start',
      basedOnOrdersCount: 0,
      basedOnReviewsCount: 0,
      items: [],
      generatedAt: new Date().toISOString(),
    });
    const repo = {
      getPersonalizedForCustomer,
    } as unknown as RecommendationsRepository;

    const service = new RecommendationsService(repo);
    await service.getForActor(customerActor, {
      limit: 5,
      customerId: '11111111-1111-1111-1111-111111111111',
    });

    expect(getPersonalizedForCustomer).toHaveBeenCalledWith(
      expect.objectContaining({
        customerId: customerActor.id,
        limit: 5,
      }),
    );
  });

  it('filters invalid UUIDs out of excludeItemIds', async () => {
    const getPublicPopular = vi.fn().mockResolvedValue({
      customerId: null,
      mode: 'cold_start',
      basedOnOrdersCount: 0,
      basedOnReviewsCount: 0,
      items: [],
      generatedAt: new Date().toISOString(),
    });
    const repo = { getPublicPopular } as unknown as RecommendationsRepository;
    const service = new RecommendationsService(repo);

    await service.getPublicPopular({
      limit: 6,
      excludeItemIds:
        '11111111-1111-1111-1111-111111111111,not-a-uuid,22222222-2222-2222-2222-222222222222',
    });

    expect(getPublicPopular).toHaveBeenCalledWith(
      expect.objectContaining({
        excludeIds: [
          '11111111-1111-1111-1111-111111111111',
          '22222222-2222-2222-2222-222222222222',
        ],
      }),
    );
  });
});
