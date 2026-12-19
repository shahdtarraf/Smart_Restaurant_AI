import { Controller, Get, Query } from '@nestjs/common';
import { CurrentUser, Roles } from '../auth/auth.decorators.js';
import type { AuthenticatedUser } from '../auth/auth.types.js';
import { JoiValidationPipe } from '../common/joi-validation.pipe.js';
import {
  type AnalyticsRangeQueryDto,
  analyticsRangeQuerySchema,
  type ForecastQueryDto,
  forecastQuerySchema,
} from './analytics.schemas.js';
import { AnalyticsService } from './analytics.service.js';

@Controller('analytics')
export class AnalyticsController {
  constructor(private readonly analyticsService: AnalyticsService) {}

  @Get('overview')
  @Roles('manager', 'owner')
  getOverview(
    @Query(new JoiValidationPipe(analyticsRangeQuerySchema))
    query: AnalyticsRangeQueryDto,
  ) {
    return this.analyticsService.getOverview(query);
  }

  @Get('sales')
  @Roles('manager', 'owner')
  getSales(
    @Query(new JoiValidationPipe(analyticsRangeQuerySchema))
    query: AnalyticsRangeQueryDto,
  ) {
    return this.analyticsService.getSalesAnalytics(query);
  }

  @Get('inventory')
  @Roles('inventory_officer', 'manager', 'owner')
  getInventory(
    @Query(new JoiValidationPipe(analyticsRangeQuerySchema))
    query: AnalyticsRangeQueryDto,
  ) {
    return this.analyticsService.getInventoryAnalytics(query);
  }

  @Get('menu-performance')
  @Roles('manager', 'owner')
  getMenuPerformance(
    @Query(new JoiValidationPipe(analyticsRangeQuerySchema))
    query: AnalyticsRangeQueryDto,
  ) {
    return this.analyticsService.getMenuPerformance(query);
  }

  @Get('reservations')
  @Roles('receptionist', 'manager', 'owner')
  getReservations(
    @Query(new JoiValidationPipe(analyticsRangeQuerySchema))
    query: AnalyticsRangeQueryDto,
  ) {
    return this.analyticsService.getReservationsAnalytics(query);
  }

  @Get('billing')
  @Roles('manager', 'owner')
  getBilling(
    @Query(new JoiValidationPipe(analyticsRangeQuerySchema))
    query: AnalyticsRangeQueryDto,
  ) {
    return this.analyticsService.getBillingAnalytics(query);
  }

  @Get('forecasts/demand')
  @Roles('manager', 'owner')
  getDemandForecast(
    @CurrentUser() actor: AuthenticatedUser,
    @Query(new JoiValidationPipe(forecastQuerySchema)) query: ForecastQueryDto,
  ) {
    return this.analyticsService.getDemandForecast(actor, query);
  }

  @Get('forecasts/ingredients')
  @Roles('inventory_officer', 'manager', 'owner')
  getIngredientForecast(
    @CurrentUser() actor: AuthenticatedUser,
    @Query(new JoiValidationPipe(forecastQuerySchema)) query: ForecastQueryDto,
  ) {
    return this.analyticsService.getIngredientDemandForecast(actor, query);
  }
}
