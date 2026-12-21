export type AnalyticsGranularity = 'day' | 'week' | 'month';
export type DataSufficiencyLevel = 'insufficient' | 'limited' | 'sufficient';

export interface AnalyticsPeriodDto {
  startDate: string;
  endDate: string;
  daysCount: number;
  timeZone: string;
  currencyCode: string;
}

export interface PeriodComparisonMetricDto {
  currentValue: number;
  previousValue: number;
  absoluteDelta: number;
  percentChange: number | null;
}

export interface SalesTrendPointDto {
  bucket: string;
  ordersCount: number;
  completedOrdersCount: number;
  cancelledOrdersCount: number;
  grossOrderSales: number;
  averageOrderValue: number;
}

export interface CategorySalesItemDto {
  categoryId: string;
  categoryNameAr: string;
  itemsSold: number;
  grossSales: number;
  sharePct: number;
}

export interface MenuItemSalesStatDto {
  menuItemId: string;
  sku: string;
  nameAr: string;
  categoryNameAr: string;
  currentPrice: number;
  quantitySold: number;
  grossSales: number;
  previousPeriodQty: number;
  qtyDeltaPct: number | null;
}

export interface DayOfWeekTrafficDto {
  dayOfWeek: number;
  dayLabelAr: string;
  ordersCount: number;
  grossSales: number;
  averageOrderValue: number;
}

export interface PeakHourTrafficDto {
  hour: number;
  hourLabelAr: string;
  ordersCount: number;
  grossSales: number;
  averageOrderValue: number;
}

export interface SalesAnalyticsDto {
  period: AnalyticsPeriodDto;
  granularity: AnalyticsGranularity;
  totals: {
    ordersCount: number;
    nonCancelledOrdersCount: number;
    completedOrdersCount: number;
    cancelledOrdersCount: number;
    grossOrderSales: number;
    averageOrderValue: number;
  };
  comparisonWithPreviousPeriod: {
    previousStartDate: string;
    previousEndDate: string;
    grossOrderSales: PeriodComparisonMetricDto;
    nonCancelledOrders: PeriodComparisonMetricDto;
    averageOrderValue: PeriodComparisonMetricDto;
  };
  trends: SalesTrendPointDto[];
  salesByCategory: CategorySalesItemDto[];
  salesByMenuItem: MenuItemSalesStatDto[];
  busiestDaysOfWeek: DayOfWeekTrafficDto[];
  peakHours?: PeakHourTrafficDto[];
  accountingNoteAr: string;
}

export interface InventoryConsumptionStatDto {
  ingredientId: string;
  code: string;
  nameAr: string;
  unit: string;
  consumedQty: number;
  consumedCostEstimate: number;
  wasteQty: number;
  wasteCostEstimate: number;
  currentOnHandQty: number;
  currentReservedQty: number;
  currentAvailableQty: number;
  minThreshold: number;
  stockStatus: string;
  turnoverRatio: number | null;
}

export interface InventoryAnalyticsDto {
  period: AnalyticsPeriodDto;
  summary: {
    activeIngredientsCount: number;
    ingredientsWithCostCount: number;
    valuationComplete: boolean;
    totalCurrentValuation: number;
    totalConsumedCost: number;
    totalWasteCost: number;
    wasteToConsumptionRatioPct: number | null;
    lowStockCount: number;
    criticalStockCount: number;
    outOfStockCount: number;
  };
  consumptionByIngredient: InventoryConsumptionStatDto[];
  wasteTrends: Array<{
    date: string;
    wasteEventsCount: number;
    wasteCost: number;
  }>;
  lowStockWatchlist: Array<{
    ingredientId: string;
    nameAr: string;
    unit: string;
    availableQty: number;
    reservedQty: number;
    minThreshold: number;
    criticalThreshold: number;
    stockStatus: string;
  }>;
}

export interface MenuPerformanceItemDto {
  menuItemId: string;
  sku: string;
  nameAr: string;
  categoryNameAr: string;
  price: number;
  quantitySold: number;
  grossSales: number;
  previousPeriodQty: number;
  qtyDeltaPct: number | null;
  hasRecipe: boolean;
  hasZeroCostIngredient: boolean;
  recipeCost: number | null;
  grossMarginPerUnit: number | null;
  grossMarginPct: number | null;
  totalMenuContribution: number | null;
}

export interface MenuPerformanceAnalyticsDto {
  period: AnalyticsPeriodDto;
  topSellingItems: MenuPerformanceItemDto[];
  leastSellingItems: MenuPerformanceItemDto[];
  decliningItems: MenuPerformanceItemDto[];
  lowestMarginItems: MenuPerformanceItemDto[];
  allItems: MenuPerformanceItemDto[];
  accountingDisclaimerAr: string;
}

export interface ReservationsAnalyticsDto {
  period: AnalyticsPeriodDto;
  summary: {
    totalReservations: number;
    confirmedOrRemindedCount: number;
    seatedOrCompletedCount: number;
    cancelledCount: number;
    noShowCount: number;
    cancellationRatePct: number;
    noShowRatePct: number;
    averagePartySize: number;
    activeTablesCount: number;
    totalActiveSeats: number;
    tableUtilizationPct: number;
  };
  byDay: Array<{
    date: string;
    totalCount: number;
    seatedOrCompletedCount: number;
    cancelledCount: number;
    noShowCount: number;
    totalGuests: number;
  }>;
  waitlist: {
    totalEntries: number;
    waitingCount: number;
    notifiedCount: number;
    seatedCount: number;
    cancelledCount: number;
    expiredCount: number;
    conversionRatePct: number;
    averageEstimatedWaitMinutes: number;
  };
}

export interface BillingAnalyticsDto {
  period: AnalyticsPeriodDto;
  summary: {
    totalInvoicesCount: number;
    issuedOrOpenCount: number;
    paidInvoicesCount: number;
    voidInvoicesCount: number;
    refundedInvoicesCount: number;
    totalInvoicedAmount: number;
    totalGrossCollectedCash: number;
    totalRefundedAmount: number;
    netCollectedCashflow: number;
    outstandingBalance: number;
  };
  paymentMethods: Array<{
    method: string;
    labelAr: string;
    paymentsCount: number;
    totalAmount: number;
    sharePct: number;
  }>;
  dailyCashflowVsInvoiced: Array<{
    date: string;
    invoicedAmount: number;
    netCollectedAmount: number;
  }>;
  accountingNoteAr: string;
}

export interface CustomerSatisfactionSummaryDto {
  totalReviews: number;
  avgOverallRating: number;
  avgServiceRating: number;
  positiveCount: number;
  neutralCount: number;
  negativeCount: number;
  satisfactionPct: number;
  pendingFollowupsCount: number;
}

export interface KitchenWorkloadSummaryDto {
  activeOrdersCount: number;
  pendingCount: number;
  confirmedCount: number;
  preparingCount: number;
  readyCount: number;
  delayedCount: number;
  avgActualPrepMinutes: number;
  onTimeRatePct: number;
  capacityLimit: number;
  utilizationPct: number;
}

export interface WorkflowExecutionSummaryDto {
  totalExecutions: number;
  succeededCount: number;
  failedCount: number;
  successRatePct: number;
  recentLogs: Array<{
    id: string;
    workflowName: string;
    featureKey: string;
    decisionSource: string;
    succeeded: boolean;
    latencyMs: number | null;
    createdAt: string;
  }>;
}

export interface AnalyticsOverviewDto {
  generatedAt: string;
  period: AnalyticsPeriodDto;
  sales: SalesAnalyticsDto;
  inventory: InventoryAnalyticsDto;
  menuPerformance: MenuPerformanceAnalyticsDto;
  reservations: ReservationsAnalyticsDto;
  billing: BillingAnalyticsDto;
  customerSatisfaction?: CustomerSatisfactionSummaryDto;
  kitchenWorkload?: KitchenWorkloadSummaryDto;
  workflowSummary?: WorkflowExecutionSummaryDto;
  accountingDisclaimerAr: string;
}

export interface ForecastPointDto {
  date: string;
  dayOfWeek: number;
  dayLabelAr: string;
  forecastValue: number;
  lowerBound: number;
  upperBound: number;
}

export interface ForecastBacktestMetricsDto {
  holdoutSampleSize: number;
  mae: number;
  rmse: number;
  wapePct: number | null;
}

export interface DemandForecastDto {
  generatedAt: string;
  horizonDays: number;
  lookbackDays: number;
  currencyCode: string;
  timeZone: string;
  historicalRange: {
    startDate: string | null;
    endDate: string | null;
    totalCalendarDays: number;
    daysWithOrders: number;
    totalObservedOrders: number;
    totalObservedSales: number;
    averageDailySales: number;
    averageDailyOrders: number;
  };
  dataSufficiency: DataSufficiencyLevel;
  minimumDaysRequired: number;
  forecastAvailable: boolean;
  modelUsed: string;
  modelLabelAr: string;
  explanationAr: string;
  salesForecast: {
    totalForecastValue: number | null;
    dailyAverageForecast: number | null;
    errorMetrics: ForecastBacktestMetricsDto | null;
    points: ForecastPointDto[];
  };
  ordersForecast: {
    totalForecastCount: number | null;
    dailyAverageForecast: number | null;
    errorMetrics: ForecastBacktestMetricsDto | null;
    points: ForecastPointDto[];
  };
  historicalSeries: Array<{
    date: string;
    ordersCount: number;
    grossSales: number;
  }>;
}

export interface IngredientDemandRecommendationDto {
  ingredientId: string;
  code: string;
  nameAr: string;
  unit: string;
  projectedConsumptionQty: number | null;
  currentOnHandQty: number;
  currentReservedQty: number;
  currentAvailableQty: number;
  minThreshold: number;
  targetParLevel: number;
  projectedRemainingQty: number | null;
  recommendedOrderQty: number;
  estimatedUnitCost: number;
  estimatedOrderCost: number;
  shortageRisk: 'none' | 'low' | 'high' | 'critical' | 'unknown';
  drivingMenuItems: Array<{
    menuItemId: string;
    nameAr: string;
    forecastedItemUnits: number;
    requiredIngredientQty: number;
  }>;
  rationaleAr: string;
}

export interface IngredientDemandForecastDto {
  generatedAt: string;
  horizonDays: number;
  lookbackDays: number;
  currencyCode: string;
  dataSufficiency: DataSufficiencyLevel;
  forecastAvailable: boolean;
  modelUsed: string;
  explanationAr: string;
  approvalNoticeAr: string;
  recommendations: IngredientDemandRecommendationDto[];
}
