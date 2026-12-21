import { apiRequest } from './api'

// ============================================================================
// Recommendations Types & API (UC-07 / AD-3 / Seq-6)
// ============================================================================

export type RecommendationStrategy =
  | 'personalized_history'
  | 'popular_fallback'
  | 'out_of_stock_substitute'
  | 'category_affinity'

export type RecommendationAction =
  | 'impression'
  | 'clicked'
  | 'added_to_cart'
  | 'ordered'
  | 'dismissed'

export interface RecommendedMenuItem {
  menuItemId: string
  sku: string
  nameAr: string
  nameEn: string | null
  descriptionAr: string | null
  categoryId: string
  categoryNameAr: string
  price: number
  prepTimeMinutes: number
  calories: number | null
  imageUrl: string | null
  averageRating: number
  ratingsCount: number
  tags: string[]
  allergens: string[]
  strategy: RecommendationStrategy
  score: number
  rankPosition: number
  reasonAr: string
  isPurchasable: true
  maxProduciblePortions: number | null
}

export interface CustomerRecommendationsResponse {
  customerId: string | null
  mode: 'personalized' | 'cold_start'
  basedOnOrdersCount: number
  basedOnReviewsCount: number
  items: RecommendedMenuItem[]
  generatedAt: string
}

export interface SubstitutesResponse {
  unavailableMenuItemId: string
  unavailableMenuItemNameAr: string | null
  substitutes: RecommendedMenuItem[]
}

export const recommendationsApi = {
  getPublicPopular(limit = 6): Promise<CustomerRecommendationsResponse> {
    return apiRequest<CustomerRecommendationsResponse>(
      `/recommendations/public?limit=${limit}`,
      { skipAuth: true },
    )
  },

  getMyRecommendations(limit = 6): Promise<CustomerRecommendationsResponse> {
    return apiRequest<CustomerRecommendationsResponse>(
      `/recommendations/me?limit=${limit}`,
    )
  },

  getSubstitutes(menuItemId: string, limit = 4): Promise<SubstitutesResponse> {
    return apiRequest<SubstitutesResponse>(
      `/recommendations/substitutes/${menuItemId}?limit=${limit}`,
      { skipAuth: true },
    )
  },

  recordEvent(body: {
    menuItemId: string
    eventType: RecommendationAction
    strategy?: RecommendationStrategy
    substitutedForItemId?: string | null
    orderId?: string | null
    score?: number
    rankPosition?: number
  }): Promise<{ id: string }> {
    return apiRequest<{ id: string }>('/recommendations/events', {
      method: 'POST',
      body,
    })
  },
}

// ============================================================================
// Reviews & Ratings Types & API (UC-14 / AD-10 / Seq-9)
// ============================================================================

export type SentimentLabel = 'positive' | 'neutral' | 'negative'

export interface ItemReview {
  id: string
  orderReviewId: string
  orderItemId: string
  menuItemId: string
  menuItemNameAr: string
  customerId: string
  customerName?: string
  rating: number
  comment: string | null
  createdAt: string
}

export interface OrderReview {
  id: string
  orderId: string
  orderNumber: string
  customerId: string
  customerName: string
  serviceRating: number
  overallRating: number
  comment: string | null
  sentimentLabel: SentimentLabel | null
  sentimentScore: number | null
  requiresManagerFollowup: boolean
  followedUpBy: string | null
  followedUpByName: string | null
  followedUpAt: string | null
  createdAt: string
  updatedAt: string
  itemReviews: ItemReview[]
}

export interface ReviewEligibleOrder {
  orderId: string
  orderNumber: string
  orderStatus: string
  totalAmount: number
  placedAt: string
  deliveredAt: string | null
  isReviewed: boolean
  existingReviewId: string | null
  existingOverallRating: number | null
  items: Array<{
    orderItemId: string
    menuItemId: string
    nameAr: string
    imageUrl: string | null
    quantity: number
    unitPrice: number
  }>
}

export interface ReviewsSummary {
  totalReviews: number
  avgOverallRating: number
  avgServiceRating: number
  positiveCount: number
  neutralCount: number
  negativeCount: number
  satisfactionPct: number
  pendingFollowupsCount: number
  lowestRatedItems: Array<{
    menuItemId: string
    nameAr: string
    averageRating: number
    ratingsCount: number
  }>
  recentNegativeReviews: OrderReview[]
}

export interface PublicMenuItemReviews {
  menuItemId: string
  averageRating: number
  ratingsCount: number
  reviews: Array<{
    id: string
    rating: number
    comment: string | null
    reviewerFirstName: string
    createdAt: string
  }>
}

export const reviewsApi = {
  listEligibleOrders(): Promise<ReviewEligibleOrder[]> {
    return apiRequest<ReviewEligibleOrder[]>('/reviews/eligible-orders')
  },

  getOrderReview(orderId: string): Promise<OrderReview | null> {
    return apiRequest<OrderReview | null>(`/reviews/orders/${orderId}`)
  },

  submitOrderReview(
    orderId: string,
    body: {
      serviceRating: number
      overallRating?: number
      comment?: string | null
      itemRatings: Array<{
        orderItemId: string
        rating: number
        comment?: string | null
      }>
    },
  ): Promise<OrderReview> {
    return apiRequest<OrderReview>(`/reviews/orders/${orderId}`, {
      method: 'POST',
      body,
    })
  },

  getSummary(): Promise<ReviewsSummary> {
    return apiRequest<ReviewsSummary>('/reviews/summary')
  },

  listReviews(params?: {
    sentiment?: SentimentLabel
    pendingFollowupOnly?: boolean
    page?: number
    pageSize?: number
  }): Promise<{ items: OrderReview[]; total: number; page: number; pageSize: number }> {
    const qs = new URLSearchParams()
    if (params?.sentiment) qs.set('sentiment', params.sentiment)
    if (params?.pendingFollowupOnly) qs.set('pendingFollowupOnly', 'true')
    if (params?.page) qs.set('page', String(params.page))
    if (params?.pageSize) qs.set('pageSize', String(params.pageSize))
    const q = qs.toString()
    return apiRequest(`/reviews${q ? `?${q}` : ''}`)
  },

  markFollowedUp(reviewId: string, notes?: string): Promise<OrderReview> {
    return apiRequest<OrderReview>(`/reviews/${reviewId}/follow-up`, {
      method: 'POST',
      body: { notes: notes || null },
    })
  },

  getPublicItemReviews(menuItemId: string): Promise<PublicMenuItemReviews> {
    return apiRequest<PublicMenuItemReviews>(`/reviews/items/${menuItemId}`, {
      skipAuth: true,
    })
  },
}

// ============================================================================
// Smart Staff Scheduling API (UC-10 / AD-7)
// ============================================================================

export interface SmartScheduleProposal {
  title: string
  periodStart: string
  periodEnd: string
  scheduleType: 'daily' | 'weekly' | 'monthly'
  savedSchedule: { id: string; title: string; status: string } | null
  persistedShiftsCount: number
  peakForecastSummary: {
    dataBasis: 'historical_orders' | 'baseline_defaults'
    peakHours: number[]
    peakDaysOfWeek: string[]
    avgExpectedDailyOrders: number
    dailyForecasts: Array<{
      date: string
      dayNameAr: string
      expectedOrders: number
      isPeakDay: boolean
    }>
  }
  proposedShifts: Array<{
    employeeId: string
    employeeName: string
    employeeCode: string
    department: string
    assignedRole: string
    station: string | null
    shiftDate: string
    startTime: string
    endTime: string
    durationHours: number
    expectedWorkloadScore: number
    slotLabelAr: string
    rationaleAr: string
  }>
  conflicts: Array<{
    conflictType: string
    severity: 'high' | 'medium'
    shiftDate: string
    slotLabelAr: string
    department: string
    requiredHeadcount: number
    assignedHeadcount: number
    messageAr: string
    alternatives: Array<{
      type: string
      labelAr: string
      candidateEmployeeId?: string
      candidateEmployeeName?: string
      suggestedStartTime?: string
      suggestedEndTime?: string
    }>
  }>
  employeeSummaries: Array<{
    employeeId: string
    employeeName: string
    department: string
    role: string
    proposedShiftsCount: number
    proposedHours: number
    maxWeeklyHours: number
    utilizationPct: number
    avgWorkloadScore: number
  }>
}

export const smartStaffApi = {
  generateProposal(body: {
    title?: string
    periodStart: string
    periodEnd: string
    scheduleType: 'daily' | 'weekly' | 'monthly'
    saveAsDraft?: boolean
  }): Promise<SmartScheduleProposal> {
    return apiRequest<SmartScheduleProposal>(
      '/staff/schedules/generate-proposal',
      {
        method: 'POST',
        body,
      },
    )
  },

  checkConflicts(body: {
    employeeId: string
    shiftDate: string
    startTime: string
    endTime: string
    crossesMidnight?: boolean
    department?: string
  }): Promise<{
    hasConflicts: boolean
    conflicts: Array<{ code: string; messageAr: string }>
    alternatives: Array<{
      type: string
      labelAr: string
      candidateEmployeeId?: string
      candidateEmployeeName?: string
    }>
  }> {
    return apiRequest('/staff/shifts/check-conflicts', {
      method: 'POST',
      body,
    })
  },
}

// ============================================================================
// Customer Request Bill API (UC-11)
// ============================================================================

export const billingExtrasApi = {
  requestBill(body: {
    orderId: string
    preferredPaymentMethod?: string
    notes?: string
  }): Promise<{
    status: 'invoice_ready' | 'bill_requested'
    orderId: string
    orderNumber: string
    invoice: { id: string; invoiceNumber: string; totalAmount: number } | null
    messageAr: string
  }> {
    return apiRequest('/billing/request-bill', {
      method: 'POST',
      body,
    })
  },
}
