import { BadRequestException, Inject, Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { AuthenticatedUser } from '../auth/auth.types.js';
import {
  getRestaurantDateString,
  getRestaurantDayBoundsUtc,
} from '../common/timezone.helper.js';
import type { AppConfig } from '../config/configuration.js';
import {
  ANALYTICS_REPOSITORY,
  type AnalyticsRepository,
  type ResolvedRange,
} from './analytics.repository.js';
import type {
  AnalyticsRangeQueryDto,
  ForecastQueryDto,
} from './analytics.schemas.js';
import type {
  AnalyticsOverviewDto,
  BillingAnalyticsDto,
  DemandForecastDto,
  IngredientDemandForecastDto,
  InventoryAnalyticsDto,
  MenuPerformanceAnalyticsDto,
  ReservationsAnalyticsDto,
  SalesAnalyticsDto,
} from './analytics.types.js';
import { addUtcDays } from './forecasting.engine.js';

@Injectable()
export class AnalyticsService {
  constructor(
    @Inject(ANALYTICS_REPOSITORY)
    private readonly repo: AnalyticsRepository,
    private readonly config: ConfigService<AppConfig, true>,
  ) {}

  resolveRange(query: Partial<AnalyticsRangeQueryDto>): ResolvedRange {
    const timeZone = this.config.get('restaurant.timezone', { infer: true });
    const currencyCode = this.config.get('billing.currencyCode', {
      infer: true,
    });
    const today = getRestaurantDateString(new Date(), timeZone);
    const endDate = query.endDate?.trim() || today;
    const startDate = query.startDate?.trim() || addUtcDays(endDate, -29);

    if (startDate > endDate) {
      throw new BadRequestException({
        statusCode: 400,
        errorCode: 'INVALID_ANALYTICS_DATE_RANGE',
        message: 'تاريخ البداية يجب أن يسبق أو يساوي تاريخ النهاية',
      });
    }

    const msPerDay = 86_400_000;
    const startUtc = Date.parse(`${startDate}T00:00:00Z`);
    const endUtc = Date.parse(`${endDate}T00:00:00Z`);
    const daysCount = Math.floor((endUtc - startUtc) / msPerDay) + 1;

    if (daysCount > 366) {
      throw new BadRequestException({
        statusCode: 400,
        errorCode: 'ANALYTICS_RANGE_TOO_LARGE',
        message: 'الحد الأقصى لفترة التحليل هو 366 يوماً',
      });
    }

    const { startIso } = getRestaurantDayBoundsUtc(startDate, timeZone);
    const { endExclusiveIso } = getRestaurantDayBoundsUtc(endDate, timeZone);

    const prevEndDate = addUtcDays(startDate, -1);
    const prevStartDate = addUtcDays(prevEndDate, -(daysCount - 1));
    const { startIso: prevStartIso } = getRestaurantDayBoundsUtc(
      prevStartDate,
      timeZone,
    );
    const { endExclusiveIso: prevEndExclusiveIso } = getRestaurantDayBoundsUtc(
      prevEndDate,
      timeZone,
    );

    return {
      startDate,
      endDate,
      startIso,
      endExclusiveIso,
      prevStartDate,
      prevEndDate,
      prevStartIso,
      prevEndExclusiveIso,
      daysCount,
      timeZone,
      currencyCode,
    };
  }

  async getSalesAnalytics(
    query: AnalyticsRangeQueryDto,
  ): Promise<SalesAnalyticsDto> {
    const range = this.resolveRange(query);
    return this.repo.getSalesAnalytics(range, query.granularity ?? 'day');
  }

  async getInventoryAnalytics(
    query: AnalyticsRangeQueryDto,
  ): Promise<InventoryAnalyticsDto> {
    const range = this.resolveRange(query);
    return this.repo.getInventoryAnalytics(range);
  }

  async getMenuPerformance(
    query: AnalyticsRangeQueryDto,
  ): Promise<MenuPerformanceAnalyticsDto> {
    const range = this.resolveRange(query);
    return this.repo.getMenuPerformance(range);
  }

  async getReservationsAnalytics(
    query: AnalyticsRangeQueryDto,
  ): Promise<ReservationsAnalyticsDto> {
    const range = this.resolveRange(query);
    return this.repo.getReservationsAnalytics(range);
  }

  async getBillingAnalytics(
    query: AnalyticsRangeQueryDto,
  ): Promise<BillingAnalyticsDto> {
    const range = this.resolveRange(query);
    return this.repo.getBillingAnalytics(range);
  }

  async getOverview(
    query: AnalyticsRangeQueryDto,
  ): Promise<AnalyticsOverviewDto> {
    const range = this.resolveRange(query);
    const [sales, inventory, menuPerformance, reservations, billing, extras] =
      await Promise.all([
        this.repo.getSalesAnalytics(range, query.granularity ?? 'day'),
        this.repo.getInventoryAnalytics(range),
        this.repo.getMenuPerformance(range),
        this.repo.getReservationsAnalytics(range),
        this.repo.getBillingAnalytics(range),
        this.repo.getOperationalOverviewExtras
          ? this.repo.getOperationalOverviewExtras(range)
          : Promise.resolve(undefined),
      ]);

    return {
      generatedAt: new Date().toISOString(),
      period: sales.period,
      sales,
      inventory,
      menuPerformance,
      reservations,
      billing,
      customerSatisfaction: extras?.customerSatisfaction,
      kitchenWorkload: extras?.kitchenWorkload,
      workflowSummary: extras?.workflowSummary,
      accountingDisclaimerAr: menuPerformance.accountingDisclaimerAr,
    };
  }

  async getDemandForecast(
    actor: AuthenticatedUser | null,
    query: ForecastQueryDto,
  ): Promise<DemandForecastDto> {
    return this.repo.getDemandForecast({
      horizonDays: query.horizonDays ?? 7,
      lookbackDays: query.lookbackDays ?? 60,
      timeZone: this.config.get('restaurant.timezone', { infer: true }),
      currencyCode: this.config.get('billing.currencyCode', { infer: true }),
      triggeredBy: actor?.id ?? null,
    });
  }

  async getIngredientDemandForecast(
    actor: AuthenticatedUser | null,
    query: ForecastQueryDto,
  ): Promise<IngredientDemandForecastDto> {
    return this.repo.getIngredientDemandForecast({
      horizonDays: query.horizonDays ?? 7,
      lookbackDays: query.lookbackDays ?? 60,
      timeZone: this.config.get('restaurant.timezone', { infer: true }),
      currencyCode: this.config.get('billing.currencyCode', { infer: true }),
      triggeredBy: actor?.id ?? null,
    });
  }
}
