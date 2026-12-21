import { Inject, Injectable } from '@nestjs/common';
import type { AuthenticatedUser } from '../auth/auth.types.js';
import {
  RECOMMENDATIONS_REPOSITORY,
  type RecommendationsRepository,
} from './recommendations.repository.js';
import type {
  GetRecommendationsQueryDto,
  RecordRecommendationEventDto,
} from './recommendations.schemas.js';
import type {
  CustomerRecommendationsResponseDto,
  RecommendationEventResponseDto,
  SubstitutesResponseDto,
} from './recommendations.types.js';

function parseUuidList(raw?: string): string[] {
  if (!raw || raw.trim() === '') return [];
  const uuidRe =
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  return raw
    .split(',')
    .map((s) => s.trim())
    .filter((s) => uuidRe.test(s));
}

@Injectable()
export class RecommendationsService {
  constructor(
    @Inject(RECOMMENDATIONS_REPOSITORY)
    private readonly repo: RecommendationsRepository,
  ) {}

  async getForActor(
    actor: AuthenticatedUser,
    query: GetRecommendationsQueryDto,
  ): Promise<CustomerRecommendationsResponseDto> {
    const excludeIds = parseUuidList(query.excludeItemIds);
    const targetCustomerId =
      actor.role === 'customer' ? actor.id : (query.customerId ?? actor.id);

    return this.repo.getPersonalizedForCustomer({
      customerId: targetCustomerId,
      limit: query.limit,
      categoryId: query.categoryId,
      excludeIds,
    });
  }

  async getPublicPopular(
    query: GetRecommendationsQueryDto,
  ): Promise<CustomerRecommendationsResponseDto> {
    const excludeIds = parseUuidList(query.excludeItemIds);
    return this.repo.getPublicPopular({
      limit: query.limit,
      categoryId: query.categoryId,
      excludeIds,
    });
  }

  async getSubstitutes(
    menuItemId: string,
    limit = 4,
  ): Promise<SubstitutesResponseDto> {
    return this.repo.getSubstitutesForItem(
      menuItemId,
      Math.max(1, Math.min(10, limit)),
    );
  }

  async recordEvent(
    actor: AuthenticatedUser,
    dto: RecordRecommendationEventDto,
  ): Promise<RecommendationEventResponseDto> {
    return this.repo.recordInteractionEvent(actor.id, dto);
  }
}
