import type { EmploymentType, StaffDepartment, UserRole } from './auth'

// ==================== Notifications Center ====================

export type NotificationCategory =
  | 'order_update'
  | 'order_delay_sla'
  | 'kitchen_alert'
  | 'low_stock_alert'
  | 'stockout_alert'
  | 'reservation_confirmation'
  | 'reservation_reminder'
  | 'waitlist_alert'
  | 'payment_receipt'
  | 'negative_review_alert'
  | 'shift_published'
  | 'shift_swap_update'
  | 'system_alert'

export type NotificationPriority = 'low' | 'normal' | 'high' | 'urgent'

export const NOTIFICATION_CATEGORY_OPTIONS: Array<{
  value: NotificationCategory
  labelAr: string
}> = [
  { value: 'low_stock_alert', labelAr: 'انخفاض المخزون' },
  { value: 'stockout_alert', labelAr: 'نفاد المخزون' },
  { value: 'kitchen_alert', labelAr: 'تنبيه المطبخ' },
  { value: 'order_update', labelAr: 'تحديث طلب' },
  { value: 'order_delay_sla', labelAr: 'تأخير طلب (SLA)' },
  { value: 'reservation_confirmation', labelAr: 'تأكيد / تحديث حجز' },
  { value: 'reservation_reminder', labelAr: 'تذكير بحجز' },
  { value: 'waitlist_alert', labelAr: 'قائمة الانتظار' },
  { value: 'payment_receipt', labelAr: 'الفواتير والمدفوعات' },
  { value: 'shift_published', labelAr: 'جدول الورديات' },
  { value: 'shift_swap_update', labelAr: 'تبديل الورديات' },
  { value: 'negative_review_alert', labelAr: 'تقييم سلبي' },
  { value: 'system_alert', labelAr: 'تنبيه إداري / نظام' },
]

export interface NotificationItem {
  id: string
  userId: string
  type: NotificationCategory
  typeLabelAr: string
  channel: 'in_app' | 'email' | 'push'
  titleAr: string
  messageAr: string
  actionUrl: string | null
  relatedEntityType: string | null
  relatedEntityId: string | null
  priority: NotificationPriority
  priorityLabelAr: string
  domainEvent: string | null
  deliveryStatus: 'queued' | 'sent' | 'failed' | 'suppressed'
  deliveryStatusLabelAr: string
  isRead: boolean
  readAt: string | null
  expiresAt: string | null
  sentAt: string | null
  createdAt: string
  metadata: Record<string, unknown>
}

export interface PaginatedNotifications {
  items: NotificationItem[]
  total: number
  unreadCount: number
  urgentUnreadCount: number
  page: number
  pageSize: number
  totalPages: number
}

export interface UnreadCountResponse {
  unreadCount: number
  urgentUnreadCount: number
}

export interface NotificationPreferences {
  userId: string
  notificationsEnabled: boolean
  inAppEnabled: boolean
  mutedTypes: NotificationCategory[]
  minPriority: NotificationPriority
  externalConsentGranted: boolean
  channels: Array<{
    channel: 'in_app' | 'email' | 'sms' | 'telegram'
    labelAr: string
    status: 'active' | 'not_configured'
    descriptionAr: string
  }>
  updatedAt: string | null
}

// ==================== n8n Automation ====================

export interface AutomationWorkflowDescriptor {
  id: string
  nameAr: string
  fileName: string
  triggerType: 'webhook' | 'schedule'
  webhookPath: string | null
  events: string[]
  descriptionAr: string
}

export interface AutomationStatus {
  enabled: boolean
  n8nBaseUrl: string
  webhookBaseUrl: string
  webhookSecretConfigured: boolean
  n8nStatus: 'up' | 'down' | 'not_configured'
  retryLimit: number
  retryDelayMs: number
  webhookTimeoutMs: number
  stats: {
    totalExecutions: number
    succeededCount: number
    failedCount: number
    last24hCount: number
  }
  workflows: AutomationWorkflowDescriptor[]
}

export interface AutomationExecutionLog {
  id: string
  workflowName: string
  n8nExecutionId: string | null
  featureKey: string
  decisionSource: string
  succeeded: boolean
  latencyMs: number | null
  errorMessage: string | null
  inputSummary: Record<string, unknown>
  outputPayload: Record<string, unknown>
  triggeredBy: string | null
  createdAt: string
}

export interface PaginatedAutomationLogs {
  items: AutomationExecutionLog[]
  total: number
  page: number
  pageSize: number
  totalPages: number
}

// ==================== Gemini AI Assistant ====================

export interface AiSuggestedQuestion {
  id: string
  categoryAr: string
  questionAr: string
}

export interface AiAssistantStatus {
  configured: boolean
  model: string
  requestTimeoutMs: number
  maxOutputTokens: number
  dailyLimit: number
  dailyUsed: number
  remainingToday: number
  perUserMinuteLimit: number
  suggestedQuestions: AiSuggestedQuestion[]
}

export interface AiToolExecutionSummary {
  toolName: string
  args: Record<string, unknown>
  succeeded: boolean
}

export interface AiChatResponse {
  id: string
  sessionId: string
  questionAr: string
  answerAr: string
  modelUsed: string
  decisionSource: 'gemini'
  toolsUsed: AiToolExecutionSummary[]
  dataPeriodNoteAr: string | null
  promptTokens: number | null
  completionTokens: number | null
  latencyMs: number
  createdAt: string
}

export interface AiConversationTurn {
  id: string
  sessionId: string
  questionAr: string
  answerAr: string
  modelUsed: string | null
  toolsUsed: AiToolExecutionSummary[]
  succeeded: boolean
  errorMessage: string | null
  createdAt: string
}

export interface AiConversationHistory {
  sessionId: string | null
  sessions: Array<{
    sessionId: string
    lastQuestionAr: string
    turnsCount: number
    lastActivityAt: string
  }>
  turns: AiConversationTurn[]
}

// ==================== Analytics & Forecasting ====================

export type AnalyticsGranularity = 'day' | 'week' | 'month'
export type DataSufficiencyLevel = 'insufficient' | 'limited' | 'sufficient'

export interface AnalyticsPeriod {
  startDate: string
  endDate: string
  daysCount: number
  timeZone: string
  currencyCode: string
}

export interface PeriodComparisonMetric {
  currentValue: number
  previousValue: number
  absoluteDelta: number
  percentChange: number | null
}

export interface SalesAnalytics {
  period: AnalyticsPeriod
  granularity: AnalyticsGranularity
  totals: {
    ordersCount: number
    nonCancelledOrdersCount: number
    completedOrdersCount: number
    cancelledOrdersCount: number
    grossOrderSales: number
    averageOrderValue: number
  }
  comparisonWithPreviousPeriod: {
    previousStartDate: string
    previousEndDate: string
    grossOrderSales: PeriodComparisonMetric
    nonCancelledOrders: PeriodComparisonMetric
    averageOrderValue: PeriodComparisonMetric
  }
  trends: Array<{
    bucket: string
    ordersCount: number
    completedOrdersCount: number
    cancelledOrdersCount: number
    grossOrderSales: number
    averageOrderValue: number
  }>
  salesByCategory: Array<{
    categoryId: string
    categoryNameAr: string
    itemsSold: number
    grossSales: number
    sharePct: number
  }>
  salesByMenuItem: Array<{
    menuItemId: string
    sku: string
    nameAr: string
    categoryNameAr: string
    currentPrice: number
    quantitySold: number
    grossSales: number
    previousPeriodQty: number
    qtyDeltaPct: number | null
  }>
  busiestDaysOfWeek: Array<{
    dayOfWeek: number
    dayLabelAr: string
    ordersCount: number
    grossSales: number
    averageOrderValue: number
  }>
  peakHours?: Array<{
    hour: number
    hourLabelAr: string
    ordersCount: number
    grossSales: number
    averageOrderValue: number
  }>
  accountingNoteAr: string
}

export interface InventoryAnalytics {
  period: AnalyticsPeriod
  summary: {
    activeIngredientsCount: number
    ingredientsWithCostCount: number
    valuationComplete: boolean
    totalCurrentValuation: number
    totalConsumedCost: number
    totalWasteCost: number
    wasteToConsumptionRatioPct: number | null
    lowStockCount: number
    criticalStockCount: number
    outOfStockCount: number
  }
  consumptionByIngredient: Array<{
    ingredientId: string
    code: string
    nameAr: string
    unit: string
    consumedQty: number
    consumedCostEstimate: number
    wasteQty: number
    wasteCostEstimate: number
    currentOnHandQty: number
    currentReservedQty: number
    currentAvailableQty: number
    minThreshold: number
    stockStatus: string
    turnoverRatio: number | null
  }>
  wasteTrends: Array<{
    date: string
    wasteEventsCount: number
    wasteCost: number
  }>
  lowStockWatchlist: Array<{
    ingredientId: string
    nameAr: string
    unit: string
    availableQty: number
    reservedQty: number
    minThreshold: number
    criticalThreshold: number
    stockStatus: string
  }>
}

export interface MenuPerformanceItem {
  menuItemId: string
  sku: string
  nameAr: string
  categoryNameAr: string
  price: number
  quantitySold: number
  grossSales: number
  previousPeriodQty: number
  qtyDeltaPct: number | null
  hasRecipe: boolean
  hasZeroCostIngredient: boolean
  recipeCost: number | null
  grossMarginPerUnit: number | null
  grossMarginPct: number | null
  totalMenuContribution: number | null
}

export interface MenuPerformanceAnalytics {
  period: AnalyticsPeriod
  topSellingItems: MenuPerformanceItem[]
  leastSellingItems: MenuPerformanceItem[]
  decliningItems: MenuPerformanceItem[]
  lowestMarginItems: MenuPerformanceItem[]
  allItems: MenuPerformanceItem[]
  accountingDisclaimerAr: string
}

export interface ReservationsAnalytics {
  period: AnalyticsPeriod
  summary: {
    totalReservations: number
    confirmedOrRemindedCount: number
    seatedOrCompletedCount: number
    cancelledCount: number
    noShowCount: number
    cancellationRatePct: number
    noShowRatePct: number
    averagePartySize: number
    activeTablesCount: number
    totalActiveSeats: number
    tableUtilizationPct: number
  }
  byDay: Array<{
    date: string
    totalCount: number
    seatedOrCompletedCount: number
    cancelledCount: number
    noShowCount: number
    totalGuests: number
  }>
  waitlist: {
    totalEntries: number
    waitingCount: number
    notifiedCount: number
    seatedCount: number
    cancelledCount: number
    expiredCount: number
    conversionRatePct: number
    averageEstimatedWaitMinutes: number
  }
}

export interface BillingAnalytics {
  period: AnalyticsPeriod
  summary: {
    totalInvoicesCount: number
    issuedOrOpenCount: number
    paidInvoicesCount: number
    voidInvoicesCount: number
    refundedInvoicesCount: number
    totalInvoicedAmount: number
    totalGrossCollectedCash: number
    totalRefundedAmount: number
    netCollectedCashflow: number
    outstandingBalance: number
  }
  paymentMethods: Array<{
    method: string
    labelAr: string
    paymentsCount: number
    totalAmount: number
    sharePct: number
  }>
  dailyCashflowVsInvoiced: Array<{
    date: string
    invoicedAmount: number
    netCollectedAmount: number
  }>
  accountingNoteAr: string
}

export interface CustomerSatisfactionSummary {
  totalReviews: number
  avgOverallRating: number
  avgServiceRating: number
  positiveCount: number
  neutralCount: number
  negativeCount: number
  satisfactionPct: number
  pendingFollowupsCount: number
}

export interface KitchenWorkloadSummary {
  activeOrdersCount: number
  pendingCount: number
  confirmedCount: number
  preparingCount: number
  readyCount: number
  delayedCount: number
  avgActualPrepMinutes: number
  onTimeRatePct: number
  capacityLimit: number
  utilizationPct: number
}

export interface WorkflowExecutionSummary {
  totalExecutions: number
  succeededCount: number
  failedCount: number
  successRatePct: number
  recentLogs: Array<{
    id: string
    workflowName: string
    featureKey: string
    decisionSource: string
    succeeded: boolean
    latencyMs: number | null
    createdAt: string
  }>
}

export interface AnalyticsOverview {
  generatedAt: string
  period: AnalyticsPeriod
  sales: SalesAnalytics
  inventory: InventoryAnalytics
  menuPerformance: MenuPerformanceAnalytics
  reservations: ReservationsAnalytics
  billing: BillingAnalytics
  customerSatisfaction?: CustomerSatisfactionSummary
  kitchenWorkload?: KitchenWorkloadSummary
  workflowSummary?: WorkflowExecutionSummary
  accountingDisclaimerAr: string
}

export interface ForecastPoint {
  date: string
  dayOfWeek: number
  dayLabelAr: string
  forecastValue: number
  lowerBound: number
  upperBound: number
}

export interface DemandForecast {
  generatedAt: string
  horizonDays: number
  lookbackDays: number
  currencyCode: string
  timeZone: string
  historicalRange: {
    startDate: string | null
    endDate: string | null
    totalCalendarDays: number
    daysWithOrders: number
    totalObservedOrders: number
    totalObservedSales: number
    averageDailySales: number
    averageDailyOrders: number
  }
  dataSufficiency: DataSufficiencyLevel
  minimumDaysRequired: number
  forecastAvailable: boolean
  modelUsed: string
  modelLabelAr: string
  explanationAr: string
  salesForecast: {
    totalForecastValue: number | null
    dailyAverageForecast: number | null
    errorMetrics: {
      holdoutSampleSize: number
      mae: number
      rmse: number
      wapePct: number | null
    } | null
    points: ForecastPoint[]
  }
  ordersForecast: {
    totalForecastCount: number | null
    dailyAverageForecast: number | null
    errorMetrics: {
      holdoutSampleSize: number
      mae: number
      rmse: number
      wapePct: number | null
    } | null
    points: ForecastPoint[]
  }
  historicalSeries: Array<{
    date: string
    ordersCount: number
    grossSales: number
  }>
}

export interface IngredientDemandForecast {
  generatedAt: string
  horizonDays: number
  lookbackDays: number
  currencyCode: string
  dataSufficiency: DataSufficiencyLevel
  forecastAvailable: boolean
  modelUsed: string
  explanationAr: string
  approvalNoticeAr: string
  recommendations: Array<{
    ingredientId: string
    code: string
    nameAr: string
    unit: string
    projectedConsumptionQty: number | null
    currentOnHandQty: number
    currentReservedQty: number
    currentAvailableQty: number
    minThreshold: number
    targetParLevel: number
    projectedRemainingQty: number | null
    recommendedOrderQty: number
    estimatedUnitCost: number
    estimatedOrderCost: number
    shortageRisk: 'none' | 'low' | 'high' | 'critical' | 'unknown'
    drivingMenuItems: Array<{
      menuItemId: string
      nameAr: string
      forecastedItemUnits: number
      requiredIngredientQty: number
    }>
    rationaleAr: string
  }>
}

// ==================== Staff Scheduling ====================

export interface StaffMember {
  employeeId: string
  userId: string
  fullName: string
  email: string
  role: UserRole
  accountStatus: string
  employeeCode: string
  jobTitle: string
  department: StaffDepartment
  kitchenStation: string | null
  employmentType: EmploymentType
  maxWeeklyHours: number
  skills: string[]
  hireDate: string
  isActive: boolean
  availabilitySlotsCount: number
}

export interface StaffPeerSummary {
  employeeId: string
  userId: string
  fullName: string
  role: UserRole
  department: StaffDepartment
  jobTitle: string
  kitchenStation: string | null
}

export interface EmployeeAvailabilitySlot {
  id?: string
  employeeId?: string
  dayOfWeek: number | null
  specificDate: string | null
  startTime: string
  endTime: string
  isAvailable: boolean
  preferenceWeight: number
  notes: string | null
}

export interface ShiftTemplate {
  id: string
  nameAr: string
  startTime: string
  endTime: string
  crossesMidnight: boolean
  department: StaffDepartment
  defaultRole: UserRole
  station: string | null
  isBuiltIn: boolean
}

export interface StaffSchedule {
  id: string
  title: string
  periodStart: string
  periodEnd: string
  scheduleType: 'daily' | 'weekly' | 'monthly'
  status: 'draft' | 'published' | 'archived'
  statusLabelAr: string
  notes: string | null
  shiftsCount: number
  totalScheduledHours: number
  generatedByAi?: boolean
  publishedAt: string | null
  createdAt: string
}

export interface ShiftRecord {
  id: string
  scheduleId: string
  scheduleTitle: string
  scheduleStatus: 'draft' | 'published' | 'archived'
  employeeId: string
  employeeUserId: string
  employeeName: string
  employeeCode: string
  department: StaffDepartment
  shiftDate: string
  startAt: string
  endAt: string
  durationHours: number
  assignedRole: UserRole
  station: string | null
  status:
    | 'scheduled'
    | 'confirmed'
    | 'in_progress'
    | 'completed'
    | 'absent'
    | 'swapped'
    | 'cancelled'
  statusLabelAr: string
  notes: string | null
  createdAt: string
}

export interface ShiftSwapRequest {
  id: string
  requesterShiftId: string
  requesterShiftDate: string
  requesterShiftStartAt: string
  requesterShiftEndAt: string
  requesterEmployeeId: string
  requesterUserId: string
  requesterName: string
  targetEmployeeId: string
  targetUserId: string
  targetName: string
  targetShiftId: string | null
  targetShiftStartAt: string | null
  targetShiftEndAt: string | null
  reason: string
  status:
    | 'pending_peer'
    | 'pending_manager'
    | 'approved'
    | 'rejected'
    | 'cancelled'
  statusLabelAr: string
  peerRespondedAt: string | null
  reviewedBy: string | null
  reviewerName: string | null
  reviewedAt: string | null
  reviewNotes: string | null
  createdAt: string
}

export interface MyScheduleData {
  employee: StaffMember | null
  shifts: ShiftRecord[]
  upcomingHoursTotal: number
  availability: EmployeeAvailabilitySlot[]
  swapRequests: ShiftSwapRequest[]
}

// ==================== Reports & Exports ====================

export type ReportKind =
  | 'sales'
  | 'profitability'
  | 'inventory_consumption'
  | 'waste'
  | 'reservations'
  | 'orders_performance'
  | 'staff_schedule'
  | 'payments'
  | 'forecast'
  | 'daily_summary'

export interface ReportCatalogItem {
  kind: ReportKind
  titleAr: string
  descriptionAr: string
  dbCategory: string
}

export interface GeneratedReportDocument {
  reportKind: ReportKind
  titleAr: string
  dbCategory: string
  referenceId: string
  generatedAt: string
  restaurantNameAr: string
  restaurantNameEn: string
  timeZone: string
  currencyCode: string
  periodStart: string
  periodEnd: string
  kpis: Array<{ labelAr: string; value: string }>
  sections: Array<{
    titleAr: string
    columns: Array<{
      key: string
      labelAr: string
      align?: 'right' | 'center' | 'left'
      isCurrency?: boolean
      isNumber?: boolean
    }>
    rows: Array<Record<string, string | number | null>>
    totalsRow?: Record<string, string | number | null>
  }>
  notesAr: string[]
}

export interface ReportAuditHistoryItem {
  id: string
  titleAr: string
  reportType: string
  reportKind: string | null
  periodStart: string
  periodEnd: string
  exportFormat: string
  generatedByName: string | null
  createdAt: string
}
