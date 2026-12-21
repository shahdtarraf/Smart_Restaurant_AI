import Joi from 'joi';
import type { SentimentLabel } from './reviews.types.js';

export interface SubmitItemRatingInput {
  orderItemId: string;
  rating: number;
  comment?: string | null;
}

export interface SubmitOrderReviewDto {
  serviceRating: number;
  overallRating?: number;
  comment?: string | null;
  itemRatings: SubmitItemRatingInput[];
}

export interface ListReviewsQueryDto {
  sentiment?: SentimentLabel;
  requiresFollowup?: boolean;
  pendingFollowupOnly?: boolean;
  minRating?: number;
  maxRating?: number;
  page: number;
  pageSize: number;
}

export interface FollowUpReviewDto {
  notes?: string | null;
}

export const submitOrderReviewSchema = Joi.object<SubmitOrderReviewDto>({
  serviceRating: Joi.number().integer().min(1).max(5).required(),
  overallRating: Joi.number().integer().min(1).max(5).optional(),
  comment: Joi.string().trim().max(1000).allow('', null).optional(),
  itemRatings: Joi.array()
    .items(
      Joi.object<SubmitItemRatingInput>({
        orderItemId: Joi.string().uuid().required(),
        rating: Joi.number().integer().min(1).max(5).required(),
        comment: Joi.string().trim().max(500).allow('', null).optional(),
      }),
    )
    .min(1)
    .max(100)
    .required(),
});

export const listReviewsQuerySchema = Joi.object<ListReviewsQueryDto>({
  sentiment: Joi.string().valid('positive', 'neutral', 'negative').optional(),
  requiresFollowup: Joi.boolean().optional(),
  pendingFollowupOnly: Joi.boolean().optional(),
  minRating: Joi.number().integer().min(1).max(5).optional(),
  maxRating: Joi.number().integer().min(1).max(5).optional(),
  page: Joi.number().integer().min(1).default(1),
  pageSize: Joi.number().integer().min(1).max(100).default(20),
});

export const followUpReviewSchema = Joi.object<FollowUpReviewDto>({
  notes: Joi.string().trim().max(500).allow('', null).optional(),
});
