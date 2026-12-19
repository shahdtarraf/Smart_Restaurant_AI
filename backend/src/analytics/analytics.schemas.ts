import Joi from 'joi';
import type { AnalyticsGranularity } from './analytics.types.js';

export interface AnalyticsRangeQueryDto {
  startDate?: string;
  endDate?: string;
  granularity: AnalyticsGranularity;
}

export const analyticsRangeQuerySchema = Joi.object<AnalyticsRangeQueryDto>({
  startDate: Joi.string()
    .pattern(/^\d{4}-\d{2}-\d{2}$/)
    .optional()
    .empty(''),
  endDate: Joi.string()
    .pattern(/^\d{4}-\d{2}-\d{2}$/)
    .optional()
    .empty(''),
  granularity: Joi.string().valid('day', 'week', 'month').default('day'),
});

export interface ForecastQueryDto {
  horizonDays: number;
  lookbackDays: number;
}

export const forecastQuerySchema = Joi.object<ForecastQueryDto>({
  horizonDays: Joi.number().integer().min(1).max(30).default(7),
  lookbackDays: Joi.number().integer().min(7).max(180).default(60),
});
