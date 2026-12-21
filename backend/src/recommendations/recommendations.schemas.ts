import Joi from 'joi';
import type {
  RecommendationAction,
  RecommendationStrategy,
} from './recommendations.types.js';

export interface GetRecommendationsQueryDto {
  limit: number;
  customerId?: string;
  categoryId?: string;
  excludeItemIds?: string;
}

export interface RecordRecommendationEventDto {
  menuItemId: string;
  eventType: RecommendationAction;
  strategy?: RecommendationStrategy;
  substitutedForItemId?: string | null;
  orderId?: string | null;
  score?: number;
  rankPosition?: number;
  contextPayload?: Record<string, unknown>;
}

export const getRecommendationsQuerySchema =
  Joi.object<GetRecommendationsQueryDto>({
    limit: Joi.number().integer().min(1).max(20).default(6),
    customerId: Joi.string().uuid().optional(),
    categoryId: Joi.string().uuid().optional(),
    excludeItemIds: Joi.string().max(1000).allow('').optional(),
  });

export const recordRecommendationEventSchema =
  Joi.object<RecordRecommendationEventDto>({
    menuItemId: Joi.string().uuid().required(),
    eventType: Joi.string()
      .valid('impression', 'clicked', 'added_to_cart', 'ordered', 'dismissed')
      .required(),
    strategy: Joi.string()
      .valid(
        'personalized_history',
        'popular_fallback',
        'out_of_stock_substitute',
        'category_affinity',
      )
      .default('personalized_history'),
    substitutedForItemId: Joi.string().uuid().allow(null).optional(),
    orderId: Joi.string().uuid().allow(null).optional(),
    score: Joi.number().min(0).max(999.999).default(0),
    rankPosition: Joi.number().integer().min(1).max(100).default(1),
    contextPayload: Joi.object().default({}),
  });
