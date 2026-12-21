import type { EmploymentType, StaffDepartment, UserRole } from '../types/auth'
import type {
  AiAssistantStatus,
  AiChatResponse,
  AiConversationHistory,
  AnalyticsGranularity,
  AnalyticsOverview,
  AutomationStatus,
  DemandForecast,
  EmployeeAvailabilitySlot,
  GeneratedReportDocument,
  IngredientDemandForecast,
  MyScheduleData,
  NotificationCategory,
  NotificationItem,
  NotificationPreferences,
  NotificationPriority,
  PaginatedAutomationLogs,
  PaginatedNotifications,
  ReportAuditHistoryItem,
  ReportCatalogItem,
  ReportKind,
  ShiftRecord,
  ShiftSwapRequest,
  ShiftTemplate,
  StaffMember,
  StaffPeerSummary,
  StaffSchedule,
  UnreadCountResponse,
} from '../types/phase8'
import { apiFetchBlob, apiPatch, apiPost, apiPut, apiRequest } from './api'

function toQueryString(
  params: Record<string, string | number | boolean | undefined | null>,
): string {
  const sp = new URLSearchParams()
  for (const [k, v] of Object.entries(params)) {
    if (v !== undefined && v !== null && String(v).trim() !== '') {
      sp.set(k, String(v))
    }
  }
  const qs = sp.toString()
  return qs ? `?${qs}` : ''
}

// ==================== Notifications Center ====================

export const notificationsApi = {
  list(params: {
    status?: 'all' | 'unread' | 'read'
    type?: NotificationCategory | ''
    priority?: NotificationPriority | ''
    search?: string
    page?: number
    pageSize?: number
  }): Promise<PaginatedNotifications> {
    return apiRequest<PaginatedNotifications>(
      `/notifications${toQueryString(params)}`,
    )
  },

  getUnreadCount(): Promise<UnreadCountResponse> {
    return apiRequest<UnreadCountResponse>('/notifications/unread-count')
  },

  getDetail(notificationId: string): Promise<NotificationItem> {
    return apiRequest<NotificationItem>(`/notifications/${notificationId}`)
  },

  markAsRead(notificationId: string): Promise<NotificationItem> {
    return apiPatch<NotificationItem>(`/notifications/${notificationId}/read`, {})
  },

  markAllAsRead(type?: NotificationCategory): Promise<{ updatedCount: number }> {
    return apiPost<{ updatedCount: number }>(
      '/notifications/mark-all-read',
      type ? { type } : {},
    )
  },

  getPreferences(): Promise<NotificationPreferences> {
    return apiRequest<NotificationPreferences>('/notifications/preferences')
  },

  updatePreferences(payload: {
    notificationsEnabled?: boolean
    inAppEnabled?: boolean
    mutedTypes?: NotificationCategory[]
    minPriority?: NotificationPriority
  }): Promise<NotificationPreferences> {
    return apiPatch<NotificationPreferences>(
      '/notifications/preferences',
      payload,
    )
  },

  dispatchManual(payload: {
    roles?: UserRole[]
    recipientUserIds?: string[]
    type: NotificationCategory
    titleAr: string
    messageAr: string
    priority?: NotificationPriority
    actionUrl?: string
  }) {
    return apiPost<{
      targetedUsersCount: number
      createdCount: number
      deduplicatedCount: number
      suppressedCount: number
    }>('/notifications/dispatch', payload)
  },
}

// ==================== n8n Automation ====================

export const automationApi = {
  getStatus(): Promise<AutomationStatus> {
    return apiRequest<AutomationStatus>('/automation/status')
  },

  listLogs(params: {
    featureKey?: string
    succeeded?: boolean
    page?: number
    pageSize?: number
  }): Promise<PaginatedAutomationLogs> {
    return apiRequest<PaginatedAutomationLogs>(
      `/automation/logs${toQueryString(params)}`,
    )
  },

  retryEvent(logId: string) {
    return apiPost<{
      eventId: string
      status: string
      attempts: number
      errorMessage: string | null
    }>(`/automation/events/${logId}/retry`, {})
  },

  runOperationalCheck(payload: {
    checkType:
      | 'low_stock'
      | 'delayed_orders'
      | 'upcoming_reservations'
      | 'reservation_no_shows'
      | 'waitlist_expiries'
      | 'unread_notifications'
      | 'failed_notifications'
      | 'daily_summary'
    windowMinutes?: number
    date?: string
  }) {
    return apiPost<Record<string, unknown>>(
      '/automation/triggers/run-check',
      payload,
    )
  },
}

// ==================== Gemini AI Assistant ====================

export const aiAssistantApi = {
  getStatus(): Promise<AiAssistantStatus> {
    return apiRequest<AiAssistantStatus>('/ai/status')
  },

  chat(payload: {
    message: string
    sessionId?: string
  }): Promise<AiChatResponse> {
    return apiPost<AiChatResponse>('/ai/chat', payload, { timeoutMs: 45_000 })
  },

  getHistory(params?: {
    sessionId?: string
    limit?: number
  }): Promise<AiConversationHistory> {
    return apiRequest<AiConversationHistory>(
      `/ai/history${toQueryString(params ?? {})}`,
    )
  },

  clearSession(sessionId: string): Promise<{ cleared: true; sessionId: string }> {
    return apiPost<{ cleared: true; sessionId: string }>(
      `/ai/sessions/${sessionId}/clear`,
      {},
    )
  },
}

// ==================== Analytics & Forecasting ====================

export const analyticsApi = {
  getOverview(params: {
    startDate?: string
    endDate?: string
    granularity?: AnalyticsGranularity
  }): Promise<AnalyticsOverview> {
    return apiRequest<AnalyticsOverview>(
      `/analytics/overview${toQueryString(params)}`,
      { timeoutMs: 25_000 },
    )
  },

  getDemandForecast(params: {
    horizonDays?: number
    lookbackDays?: number
  }): Promise<DemandForecast> {
    return apiRequest<DemandForecast>(
      `/analytics/forecasts/demand${toQueryString(params)}`,
      { timeoutMs: 25_000 },
    )
  },

  getIngredientForecast(params: {
    horizonDays?: number
    lookbackDays?: number
  }): Promise<IngredientDemandForecast> {
    return apiRequest<IngredientDemandForecast>(
      `/analytics/forecasts/ingredients${toQueryString(params)}`,
      { timeoutMs: 25_000 },
    )
  },
}

// ==================== Staff Scheduling ====================

export const staffApi = {
  getMySchedule(): Promise<MyScheduleData> {
    return apiRequest<MyScheduleData>('/staff/my-schedule')
  },

  listActivePeers(): Promise<StaffPeerSummary[]> {
    return apiRequest<StaffPeerSummary[]>('/staff/peers')
  },

  listEmployees(): Promise<StaffMember[]> {
    return apiRequest<StaffMember[]>('/staff/employees')
  },

  createEmployeeProfile(payload: {
    userId: string
    employeeCode: string
    jobTitle: string
    department: StaffDepartment
    kitchenStation?: string | null
    employmentType: EmploymentType
    maxWeeklyHours: number
    skills: string[]
  }): Promise<StaffMember> {
    return apiPost<StaffMember>('/staff/employees', payload)
  },

  updateEmployeeProfile(
    employeeId: string,
    payload: {
      jobTitle?: string
      department?: StaffDepartment
      kitchenStation?: string | null
      employmentType?: EmploymentType
      maxWeeklyHours?: number
      skills?: string[]
      isActive?: boolean
    },
  ): Promise<StaffMember> {
    return apiPatch<StaffMember>(`/staff/employees/${employeeId}`, payload)
  },

  getAvailability(employeeId: string): Promise<EmployeeAvailabilitySlot[]> {
    return apiRequest<EmployeeAvailabilitySlot[]>(
      `/staff/employees/${employeeId}/availability`,
    )
  },

  replaceAvailability(
    employeeId: string,
    slots: EmployeeAvailabilitySlot[],
  ): Promise<EmployeeAvailabilitySlot[]> {
    return apiPut<EmployeeAvailabilitySlot[]>(
      `/staff/employees/${employeeId}/availability`,
      { slots },
    )
  },

  listTemplates(): Promise<ShiftTemplate[]> {
    return apiRequest<ShiftTemplate[]>('/staff/templates')
  },

  createTemplate(payload: {
    nameAr: string
    startTime: string
    endTime: string
    crossesMidnight?: boolean
    department: StaffDepartment
    defaultRole: UserRole
    station?: string | null
  }): Promise<ShiftTemplate> {
    return apiPost<ShiftTemplate>('/staff/templates', payload)
  },

  listSchedules(params?: {
    status?: string
    scheduleType?: string
  }): Promise<StaffSchedule[]> {
    return apiRequest<StaffSchedule[]>(
      `/staff/schedules${toQueryString(params ?? {})}`,
    )
  },

  createSchedule(payload: {
    title: string
    periodStart: string
    periodEnd: string
    scheduleType: 'daily' | 'weekly' | 'monthly'
    notes?: string
  }): Promise<StaffSchedule> {
    return apiPost<StaffSchedule>('/staff/schedules', payload)
  },

  publishSchedule(scheduleId: string): Promise<StaffSchedule> {
    return apiPost<StaffSchedule>(`/staff/schedules/${scheduleId}/publish`, {})
  },

  listShifts(params?: {
    scheduleId?: string
    employeeId?: string
    department?: string
    status?: string
    startDate?: string
    endDate?: string
  }): Promise<ShiftRecord[]> {
    return apiRequest<ShiftRecord[]>(
      `/staff/shifts${toQueryString(params ?? {})}`,
    )
  },

  createShift(payload: {
    scheduleId: string
    employeeId: string
    shiftDate: string
    startTime: string
    endTime: string
    crossesMidnight?: boolean
    station?: string | null
    notes?: string | null
  }): Promise<ShiftRecord> {
    return apiPost<ShiftRecord>('/staff/shifts', payload)
  },

  updateShift(
    shiftId: string,
    payload: {
      employeeId?: string
      shiftDate?: string
      startTime?: string
      endTime?: string
      crossesMidnight?: boolean
      station?: string | null
      status?: ShiftRecord['status']
      notes?: string | null
    },
  ): Promise<ShiftRecord> {
    return apiPatch<ShiftRecord>(`/staff/shifts/${shiftId}`, payload)
  },

  cancelShift(shiftId: string, reason?: string): Promise<ShiftRecord> {
    return apiPost<ShiftRecord>(`/staff/shifts/${shiftId}/cancel`, { reason })
  },

  listSwaps(params?: { status?: string }): Promise<ShiftSwapRequest[]> {
    return apiRequest<ShiftSwapRequest[]>(
      `/staff/swaps${toQueryString(params ?? {})}`,
    )
  },

  createSwap(payload: {
    requesterShiftId: string
    targetEmployeeId: string
    targetShiftId?: string | null
    reason: string
  }): Promise<ShiftSwapRequest> {
    return apiPost<ShiftSwapRequest>('/staff/swaps', payload)
  },

  respondAsPeer(
    swapId: string,
    payload: { decision: 'accept' | 'reject'; note?: string },
  ): Promise<ShiftSwapRequest> {
    return apiPost<ShiftSwapRequest>(
      `/staff/swaps/${swapId}/peer-response`,
      payload,
    )
  },

  reviewAsManager(
    swapId: string,
    payload: { decision: 'approve' | 'reject'; reviewNotes?: string },
  ): Promise<ShiftSwapRequest> {
    return apiPost<ShiftSwapRequest>(
      `/staff/swaps/${swapId}/manager-decision`,
      payload,
    )
  },

  cancelSwap(swapId: string): Promise<ShiftSwapRequest> {
    return apiPost<ShiftSwapRequest>(`/staff/swaps/${swapId}/cancel`, {})
  },
}

// ==================== Reports & Exports ====================

export const reportsApi = {
  getCatalog(): Promise<ReportCatalogItem[]> {
    return apiRequest<ReportCatalogItem[]>('/reports/catalog')
  },

  getHistory(): Promise<ReportAuditHistoryItem[]> {
    return apiRequest<ReportAuditHistoryItem[]>('/reports/history')
  },

  generate(
    reportKind: ReportKind,
    params: { startDate?: string; endDate?: string; horizonDays?: number },
  ): Promise<GeneratedReportDocument> {
    return apiRequest<GeneratedReportDocument>(
      `/reports/${reportKind}${toQueryString(params)}`,
      { timeoutMs: 25_000 },
    )
  },

  async downloadExport(
    reportKind: ReportKind,
    params: {
      format: 'pdf' | 'xlsx' | 'csv'
      startDate?: string
      endDate?: string
      horizonDays?: number
    },
  ): Promise<void> {
    const blob = await apiFetchBlob(
      `/reports/${reportKind}/export${toQueryString(params)}`,
      { timeoutMs: 35_000 },
    )
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = `report-${reportKind}-${params.startDate ?? 'latest'}.${params.format}`
    document.body.appendChild(a)
    a.click()
    a.remove()
    setTimeout(() => URL.revokeObjectURL(url), 10_000)
  },
}
