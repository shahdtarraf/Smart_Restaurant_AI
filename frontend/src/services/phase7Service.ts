import { apiFetchBlob, apiGet, apiPatch, apiPost } from './api'
import type {
  BillingSettings,
  BillingSummaryKpis,
  DerivedInvoicePaymentStatus,
  EligibleOrderForInvoice,
  InvoiceDbStatus,
  InvoiceDetail,
  InvoiceSummary,
  OperationsFinancialReport,
  PaginatedResult,
  PaymentMethod,
  PaymentRecord,
  PaymentTxStatus,
  RecordPaymentResult,
  ReservationCalendarResponse,
  ReservationDetail,
  ReservationStatus,
  ReservationSummary,
  ReservationSummaryKpis,
  TableAvailabilityResponse,
  TableDetail,
  TableShape,
  TableStatus,
  TableSummary,
  TableZone,
  WaitlistCandidatesForTable,
  WaitlistDetail,
  WaitlistEffectiveStatus,
  WaitlistEntry,
  WaitlistSummary,
} from '../types/phase7'

function buildQuery(params: Record<string, unknown>): string {
  const qs = new URLSearchParams()
  for (const [k, v] of Object.entries(params)) {
    if (v !== undefined && v !== null && v !== '') {
      qs.set(k, String(v))
    }
  }
  const str = qs.toString()
  return str ? `?${str}` : ''
}

// ============================================================================
// Tables & Floor Plan APIs
// ============================================================================

export function fetchTablesApi(
  query: {
    zone?: TableZone
    status?: TableStatus
    isActive?: boolean
    minCapacity?: number
    search?: string
  } = {},
): Promise<TableSummary[]> {
  return apiGet<TableSummary[]>(`/tables${buildQuery(query)}`, 15_000)
}

export function fetchTableDetailApi(tableId: string): Promise<TableDetail> {
  return apiGet<TableDetail>(`/tables/${tableId}`, 15_000)
}

export function createTableApi(payload: {
  tableNumber: number
  label: string
  capacity: number
  zone: TableZone
  section?: string | null
  description?: string | null
  floorX?: number
  floorY?: number
  shape?: TableShape
}): Promise<TableSummary> {
  return apiPost<TableSummary>('/tables', payload)
}

export function updateTableApi(
  tableId: string,
  payload: {
    tableNumber?: number
    label?: string
    capacity?: number
    zone?: TableZone
    isActive?: boolean
    section?: string | null
    description?: string | null
    floorX?: number
    floorY?: number
    shape?: TableShape
  },
): Promise<TableSummary> {
  return apiPatch<TableSummary>(`/tables/${tableId}`, payload)
}

export function updateTableStatusApi(
  tableId: string,
  status: TableStatus,
  reason?: string | null,
): Promise<TableSummary> {
  return apiPatch<TableSummary>(`/tables/${tableId}/status`, {
    status,
    reason: reason ?? null,
  })
}

export function deactivateTableApi(tableId: string): Promise<TableSummary> {
  return apiPost<TableSummary>(`/tables/${tableId}/deactivate`, {})
}

export function saveFloorPlanLayoutApi(
  items: Array<{
    tableId: string
    floorX: number
    floorY: number
    shape?: TableShape
    section?: string | null
  }>,
): Promise<TableSummary[]> {
  return apiPatch<TableSummary[]>('/tables/floor-plan', { items })
}

export function checkTableAvailabilityApi(query: {
  date?: string
  startTime?: string
  durationMinutes?: number
  reservedFrom?: string
  reservedUntil?: string
  partySize: number
  zone?: TableZone
  excludeReservationId?: string
}): Promise<TableAvailabilityResponse> {
  return apiGet<TableAvailabilityResponse>(
    `/tables/availability${buildQuery(query)}`,
    15_000,
  )
}

// ============================================================================
// Reservations APIs
// ============================================================================

export function fetchReservationSummaryKpisApi(): Promise<ReservationSummaryKpis> {
  return apiGet<ReservationSummaryKpis>('/reservations/summary', 15_000)
}

export function fetchReservationsApi(
  query: {
    view?: 'all' | 'daily' | 'upcoming' | 'cancelled' | 'no_show' | 'history'
    date?: string
    fromDate?: string
    toDate?: string
    status?: ReservationStatus
    tableId?: string
    partySize?: number
    search?: string
    page?: number
    pageSize?: number
  } = {},
): Promise<PaginatedResult<ReservationSummary>> {
  return apiGet<PaginatedResult<ReservationSummary>>(
    `/reservations${buildQuery(query)}`,
    15_000,
  )
}

export function fetchReservationCalendarApi(query: {
  fromDate: string
  toDate: string
  zone?: TableZone
  tableId?: string
  status?: ReservationStatus
}): Promise<ReservationCalendarResponse> {
  return apiGet<ReservationCalendarResponse>(
    `/reservations/calendar${buildQuery(query)}`,
    15_000,
  )
}

export function fetchReservationDetailApi(
  reservationId: string,
): Promise<ReservationDetail> {
  return apiGet<ReservationDetail>(`/reservations/${reservationId}`, 15_000)
}

export function createReservationApi(payload: {
  customerId?: string | null
  customerName?: string | null
  customerPhone?: string | null
  customerEmail?: string | null
  partySize: number
  preferredZone?: TableZone
  tableId?: string | null
  autoAssignTable?: boolean
  reservationDate?: string
  startTime?: string
  durationMinutes?: number
  gracePeriodMinutes?: number
  specialRequests?: string | null
  reservationNotes?: string | null
  initialStatus?: 'pending' | 'confirmed'
  idempotencyKey?: string
}): Promise<ReservationDetail> {
  return apiPost<ReservationDetail>('/reservations', payload)
}

export function updateReservationApi(
  reservationId: string,
  payload: {
    customerName?: string | null
    customerPhone?: string | null
    customerEmail?: string | null
    partySize?: number
    preferredZone?: TableZone
    tableId?: string | null
    reservationDate?: string
    startTime?: string
    durationMinutes?: number
    gracePeriodMinutes?: number
    specialRequests?: string | null
    reservationNotes?: string | null
  },
): Promise<ReservationDetail> {
  return apiPatch<ReservationDetail>(`/reservations/${reservationId}`, payload)
}

export function confirmReservationApi(
  reservationId: string,
): Promise<ReservationDetail> {
  return apiPost<ReservationDetail>(
    `/reservations/${reservationId}/confirm`,
    {},
  )
}

export function assignReservationTableApi(
  reservationId: string,
  tableId: string,
): Promise<ReservationDetail> {
  return apiPost<ReservationDetail>(
    `/reservations/${reservationId}/assign-table`,
    { tableId },
  )
}

export function seatReservationApi(
  reservationId: string,
  tableId?: string | null,
): Promise<ReservationDetail> {
  return apiPost<ReservationDetail>(`/reservations/${reservationId}/seat`, {
    tableId: tableId ?? null,
  })
}

export function completeReservationApi(
  reservationId: string,
): Promise<ReservationDetail> {
  return apiPost<ReservationDetail>(
    `/reservations/${reservationId}/complete`,
    {},
  )
}

export function cancelReservationApi(
  reservationId: string,
  reason: string,
): Promise<ReservationDetail> {
  return apiPost<ReservationDetail>(`/reservations/${reservationId}/cancel`, {
    reason,
  })
}

export function markReservationNoShowApi(
  reservationId: string,
  reason?: string | null,
): Promise<ReservationDetail> {
  return apiPost<ReservationDetail>(`/reservations/${reservationId}/no-show`, {
    reason: reason ?? null,
  })
}

// ============================================================================
// Waitlist APIs
// ============================================================================

export function fetchWaitlistSummaryApi(): Promise<WaitlistSummary> {
  return apiGet<WaitlistSummary>('/waitlist/summary', 15_000)
}

export function fetchWaitlistApi(
  query: {
    status?: WaitlistEffectiveStatus
    preferredZone?: TableZone
    activeOnly?: boolean
    search?: string
    page?: number
    pageSize?: number
  } = {},
): Promise<PaginatedResult<WaitlistEntry>> {
  return apiGet<PaginatedResult<WaitlistEntry>>(
    `/waitlist${buildQuery(query)}`,
    15_000,
  )
}

export function fetchWaitlistDetailApi(entryId: string): Promise<WaitlistDetail> {
  return apiGet<WaitlistDetail>(`/waitlist/${entryId}`, 15_000)
}

export function fetchWaitlistCandidatesForTableApi(
  tableId: string,
): Promise<WaitlistCandidatesForTable> {
  return apiGet<WaitlistCandidatesForTable>(
    `/waitlist/candidates/${tableId}`,
    15_000,
  )
}

export function createWaitlistEntryApi(payload: {
  customerId?: string | null
  customerName?: string | null
  customerPhone?: string | null
  partySize: number
  preferredZone?: TableZone
  preferredArea?: string | null
  notes?: string | null
  idempotencyKey?: string
}): Promise<WaitlistDetail> {
  return apiPost<WaitlistDetail>('/waitlist', payload)
}

export function updateWaitlistEntryApi(
  entryId: string,
  payload: {
    partySize?: number
    preferredZone?: TableZone
    preferredArea?: string | null
    notes?: string | null
    priorityLevel?: 0 | 1
    priorityReason?: string | null
  },
): Promise<WaitlistDetail> {
  return apiPatch<WaitlistDetail>(`/waitlist/${entryId}`, payload)
}

export function notifyWaitlistEntryApi(
  entryId: string,
  payload: { tableId?: string | null; expiryMinutes?: number; message?: string | null } = {},
): Promise<WaitlistDetail> {
  return apiPost<WaitlistDetail>(`/waitlist/${entryId}/notify`, payload)
}

export function assignWaitlistTableApi(
  entryId: string,
  tableId: string,
  expiryMinutes?: number,
): Promise<WaitlistDetail> {
  return apiPost<WaitlistDetail>(`/waitlist/${entryId}/assign-table`, {
    tableId,
    ...(expiryMinutes !== undefined ? { expiryMinutes } : {}),
  })
}

export function seatWaitlistEntryApi(
  entryId: string,
  tableId?: string | null,
): Promise<WaitlistDetail> {
  return apiPost<WaitlistDetail>(`/waitlist/${entryId}/seat`, {
    tableId: tableId ?? null,
  })
}

export function cancelWaitlistEntryApi(
  entryId: string,
  reason: string,
): Promise<WaitlistDetail> {
  return apiPost<WaitlistDetail>(`/waitlist/${entryId}/cancel`, { reason })
}

export function markWaitlistNoShowApi(
  entryId: string,
  reason?: string | null,
): Promise<WaitlistDetail> {
  return apiPost<WaitlistDetail>(`/waitlist/${entryId}/no-show`, {
    reason: reason ?? null,
  })
}

// ============================================================================
// Billing & Payments APIs
// ============================================================================

export function fetchBillingSettingsApi(): Promise<BillingSettings> {
  return apiGet<BillingSettings>('/billing/settings', 15_000)
}

export function fetchBillingSummaryApi(): Promise<BillingSummaryKpis> {
  return apiGet<BillingSummaryKpis>('/billing/summary', 15_000)
}

export function fetchOperationsFinancialReportApi(): Promise<OperationsFinancialReport> {
  return apiGet<OperationsFinancialReport>('/billing/reports', 15_000)
}

export function fetchEligibleOrdersForInvoiceApi(
  query: { search?: string; includeInvoiced?: boolean } = {},
): Promise<EligibleOrderForInvoice[]> {
  return apiGet<EligibleOrderForInvoice[]>(
    `/billing/eligible-orders${buildQuery(query)}`,
    15_000,
  )
}

export function createInvoiceApi(payload: {
  orderId: string
  discountAmount?: number
  notes?: string | null
  idempotencyKey?: string
}): Promise<InvoiceDetail> {
  return apiPost<InvoiceDetail>('/billing/invoices', payload)
}

export function fetchInvoicesApi(
  query: {
    status?: InvoiceDbStatus
    paymentStatus?: DerivedInvoicePaymentStatus
    fromDate?: string
    toDate?: string
    search?: string
    page?: number
    pageSize?: number
  } = {},
): Promise<PaginatedResult<InvoiceSummary>> {
  return apiGet<PaginatedResult<InvoiceSummary>>(
    `/billing/invoices${buildQuery(query)}`,
    15_000,
  )
}

export function fetchInvoiceDetailApi(
  invoiceId: string,
): Promise<InvoiceDetail> {
  return apiGet<InvoiceDetail>(`/billing/invoices/${invoiceId}`, 15_000)
}

export function fetchInvoiceByOrderApi(
  orderId: string,
): Promise<InvoiceDetail> {
  return apiGet<InvoiceDetail>(`/billing/invoices/by-order/${orderId}`, 15_000)
}

export function voidInvoiceApi(
  invoiceId: string,
  reason: string,
): Promise<InvoiceDetail> {
  return apiPost<InvoiceDetail>(`/billing/invoices/${invoiceId}/void`, {
    reason,
  })
}

export function fetchInvoicePdfBlobApi(
  invoiceId: string,
  download = false,
): Promise<Blob> {
  return apiFetchBlob(
    `/billing/invoices/${invoiceId}/pdf${download ? '?download=true' : ''}`,
    { timeoutMs: 25_000 },
  )
}

export function recordPaymentApi(payload: {
  invoiceId?: string
  orderId?: string
  amount: number
  paymentMethod: PaymentMethod
  reference?: string | null
  notes?: string | null
  succeeded?: boolean
  failureReason?: string | null
  idempotencyKey?: string
}): Promise<RecordPaymentResult> {
  return apiPost<RecordPaymentResult>('/payments', payload)
}

export function refundPaymentApi(
  paymentId: string,
  payload: { amount?: number; reason: string; idempotencyKey?: string },
): Promise<RecordPaymentResult> {
  return apiPost<RecordPaymentResult>(`/payments/${paymentId}/refund`, payload)
}

export function fetchPaymentsApi(
  query: {
    invoiceId?: string
    orderId?: string
    paymentMethod?: PaymentMethod
    status?: PaymentTxStatus
    fromDate?: string
    toDate?: string
    search?: string
    page?: number
    pageSize?: number
  } = {},
): Promise<PaginatedResult<PaymentRecord>> {
  return apiGet<PaginatedResult<PaymentRecord>>(
    `/payments${buildQuery(query)}`,
    15_000,
  )
}
