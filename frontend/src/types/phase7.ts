import type { TableZone } from './auth'

export type { TableZone }

export interface PaginatedResult<T> {
  items: T[]
  total: number
  page: number
  pageSize: number
  totalPages: number
}

// ============================================================================
// Tables & Floor Plan
// ============================================================================

export type TableStatus =
  | 'available'
  | 'reserved'
  | 'occupied'
  | 'cleaning'
  | 'out_of_service'

export type TableShape = 'rectangle' | 'round' | 'square' | 'booth'

export const TABLE_STATUS_LABELS_AR: Record<TableStatus, string> = {
  available: 'متاحة',
  reserved: 'محجوزة',
  occupied: 'مشغولة',
  cleaning: 'قيد التنظيف',
  out_of_service: 'غير متاحة / خارج الخدمة',
}

export const TABLE_ZONE_LABELS_AR: Record<TableZone, string> = {
  indoor: 'الصالة الداخلية',
  outdoor: 'الجلسة الخارجية / التراس',
}

export const TABLE_SHAPE_LABELS_AR: Record<TableShape, string> = {
  rectangle: 'مستطيلة',
  round: 'دائرية',
  square: 'مربعة',
  booth: 'جلسة جانبية',
}

export interface TableSummary {
  id: string
  tableNumber: number
  label: string
  capacity: number
  zone: TableZone
  zoneLabelAr: string
  status: TableStatus
  statusLabelAr: string
  isActive: boolean
  description: string | null
  section: string | null
  floorX: number
  floorY: number
  shape: TableShape
  shapeLabelAr: string
  activeOrderCount: number
  activeOrderNumber: string | null
  nextReservationId: string | null
  nextReservationCode: string | null
  nextReservationFrom: string | null
  nextReservationUntil: string | null
  nextReservationPartySize: number | null
  createdAt: string
  updatedAt: string
}

export interface TableDetail extends TableSummary {
  todayReservations: Array<{
    id: string
    confirmationCode: string
    customerName: string
    partySize: number
    status: string
    reservedFrom: string
    reservedUntil: string
  }>
  activeOrders: Array<{
    id: string
    orderNumber: string
    orderStatus: string
    paymentStatus: string
    totalAmount: number
    placedAt: string
  }>
}

export interface TableAvailabilityCandidate extends TableSummary {
  isAvailableForWindow: boolean
  conflictReasons: string[]
  fitScore: number
}

export interface NearestAvailableSlot {
  reservedFrom: string
  reservedUntil: string
  localDate: string
  localStartTime: string
  localEndTime: string
  availableCount: number
  recommendedTableId: string | null
}

export interface TableAvailabilityResponse {
  reservedFrom: string
  reservedUntil: string
  durationMinutes: number
  partySize: number
  preferredZone: TableZone | null
  restaurantTimezone: string
  localDate: string
  localStartTime: string
  localEndTime: string
  crossesMidnight: boolean
  availableTables: TableAvailabilityCandidate[]
  unavailableTables: TableAvailabilityCandidate[]
  recommendedTableId: string | null
  nearestAvailableSlots?: NearestAvailableSlot[]
}

// ============================================================================
// Reservations
// ============================================================================

export type ReservationStatus =
  | 'pending'
  | 'confirmed'
  | 'reminded'
  | 'seated'
  | 'completed'
  | 'cancelled'
  | 'no_show'

export const RESERVATION_STATUS_LABELS_AR: Record<ReservationStatus, string> = {
  pending: 'قيد الانتظار',
  confirmed: 'مؤكد',
  reminded: 'تم التذكير',
  seated: 'جالس على الطاولة',
  completed: 'مكتمل',
  cancelled: 'ملغي',
  no_show: 'عدم حضور (No-Show)',
}

export interface ReservationAuditEvent {
  id: string
  eventType: string
  titleAr: string
  messageAr: string
  actorName: string | null
  createdAt: string
}

export interface ReservationSummary {
  id: string
  confirmationCode: string
  customerId: string | null
  isGuestReservation: boolean
  customerName: string
  customerPhone: string | null
  customerEmail: string | null
  tableId: string | null
  tableNumber: number | null
  tableLabel: string | null
  tableCapacity: number | null
  tableZone: TableZone | null
  partySize: number
  preferredZone: TableZone
  preferredZoneLabelAr: string
  reservedFrom: string
  reservedUntil: string
  durationMinutes: number
  localDate: string
  localStartTime: string
  localEndTime: string
  crossesMidnight: boolean
  gracePeriodMinutes: number
  status: ReservationStatus
  statusLabelAr: string
  specialRequests: string | null
  reservationNotes: string | null
  cancellationReason: string | null
  reminderSentAt: string | null
  seatedAt: string | null
  cancelledAt: string | null
  createdBy: string | null
  createdByName: string | null
  createdAt: string
  updatedAt: string
}

export interface ReservationDetail extends ReservationSummary {
  auditEvents: ReservationAuditEvent[]
  linkedOrders: Array<{
    id: string
    orderNumber: string
    orderStatus: string
    paymentStatus: string
    totalAmount: number
    placedAt: string
  }>
}

export interface ReservationSummaryKpis {
  restaurantDate: string
  restaurantTimezone: string
  todayTotal: number
  upcomingCount: number
  pendingCount: number
  confirmedCount: number
  seatedCount: number
  completedTodayCount: number
  cancelledCount: number
  noShowCount: number
  noShowRatePct: number
  totalGuestsToday: number
}

export interface ReservationCalendarResponse {
  fromDate: string
  toDate: string
  restaurantTimezone: string
  items: ReservationSummary[]
}

// ============================================================================
// Waitlist
// ============================================================================

export type WaitlistEffectiveStatus =
  | 'waiting'
  | 'notified'
  | 'seated'
  | 'expired'
  | 'cancelled'
  | 'no_show'

export const WAITLIST_STATUS_LABELS_AR: Record<WaitlistEffectiveStatus, string> =
  {
    waiting: 'في الانتظار',
    notified: 'تم الاستدعاء',
    seated: 'جالس على الطاولة',
    expired: 'منتهي المهلة',
    cancelled: 'ملغي',
    no_show: 'عدم حضور (No-Show)',
  }

export interface WaitlistEntry {
  id: string
  customerId: string | null
  isGuestEntry: boolean
  customerName: string
  customerPhone: string | null
  partySize: number
  preferredZone: TableZone
  preferredZoneLabelAr: string
  preferredArea: string | null
  requestedFor: string
  queuePosition: number | null
  estimatedWaitMinutes: number | null
  isWaitTimeEstimate: true
  estimationDisclaimerAr: string
  estimationBasisAr: string | null
  priorityLevel: 0 | 1
  priorityReason: string | null
  status: string
  effectiveStatus: WaitlistEffectiveStatus
  statusLabelAr: string
  assignedTableId: string | null
  assignedTableNumber: number | null
  assignedTableLabel: string | null
  promotedReservationId: string | null
  notifiedAt: string | null
  expiresAt: string | null
  notes: string | null
  createdAt: string
  updatedAt: string
}

export interface WaitlistDetail extends WaitlistEntry {
  auditEvents: ReservationAuditEvent[]
}

export interface WaitlistSummary {
  waitingCount: number
  notifiedCount: number
  totalActiveCount: number
  seatedTodayCount: number
  cancelledTodayCount: number
  noShowTodayCount: number
  averageEstimatedWaitMinutes: number
}

export interface WaitlistCandidatesForTable {
  table: TableSummary
  candidates: Array<{
    entry: WaitlistEntry
    zoneMatched: boolean
    capacityFitScore: number
  }>
}

// ============================================================================
// Billing & Payments
// ============================================================================

export type InvoiceDbStatus = 'draft' | 'issued' | 'paid' | 'void' | 'refunded'

export type DerivedInvoicePaymentStatus =
  | 'unpaid'
  | 'partially_paid'
  | 'paid'
  | 'voided'
  | 'refunded'

export type PaymentMethod =
  | 'cash'
  | 'card'
  | 'electronic'
  | 'bank_transfer'
  | 'other'

export type PaymentTxStatus = 'pending' | 'succeeded' | 'failed' | 'refunded'

export const DERIVED_PAYMENT_STATUS_LABELS_AR: Record<
  DerivedInvoicePaymentStatus,
  string
> = {
  unpaid: 'غير مدفوعة',
  partially_paid: 'مدفوعة جزئياً',
  paid: 'مدفوعة بالكامل',
  voided: 'ملغاة (Voided)',
  refunded: 'مستردة',
}

export const PAYMENT_METHOD_LABELS_AR: Record<PaymentMethod, string> = {
  cash: 'نقداً (Cash)',
  card: 'بطاقة بنكية (Card)',
  electronic: 'دفع إلكتروني (Electronic)',
  bank_transfer: 'تحويل بنكي (Bank Transfer)',
  other: 'طريقة أخرى (Other)',
}

export interface BillingSettings {
  restaurantNameAr: string
  restaurantNameEn: string
  restaurantAddressAr: string
  restaurantPhone: string
  restaurantTaxNumber: string | null
  restaurantTimezone: string
  currencyCode: string
  currencyPrecision: number
  taxRatePct: number
  pricesIncludeTax: boolean
  roundingPolicy: string
  maxDiscountPct: number
  enabledPaymentMethods: Array<{
    code: PaymentMethod
    labelAr: string
  }>
  gatewayStatus?: 'internal_pos_only' | 'external_configured'
  externalGatewayConfigured?: boolean
  externalGatewayNoteAr?: string
}

export interface InvoiceLineSnapshot {
  orderItemId: string
  menuItemId: string
  sku: string
  nameAr: string
  nameEn: string | null
  quantity: number
  unitPrice: number
  lineTotal: number
}

export interface PaymentRecord {
  id: string
  invoiceId: string
  invoiceNumber: string
  orderId: string
  orderNumber: string
  paymentMethod: PaymentMethod
  paymentMethodLabelAr: string
  dbPaymentMethod: string
  amount: number
  status: PaymentTxStatus
  statusLabelAr: string
  isRefund: boolean
  originalPaymentId: string | null
  refundedAmountForThisPayment: number
  refundableRemainingAmount: number
  attemptNumber: number
  reference: string | null
  notes: string | null
  failureReason: string | null
  processedBy: string | null
  processedByName: string | null
  paidAt: string | null
  createdAt: string
}

export interface InvoiceSummary {
  id: string
  invoiceNumber: string
  orderId: string
  orderNumber: string
  orderType: string
  orderStatus: string
  tableLabel: string | null
  customerId: string | null
  customerName: string
  customerPhone: string | null
  subtotal: number
  discountAmount: number
  taxRatePct: number
  taxAmount: number
  totalAmount: number
  grossPaidAmount: number
  refundedAmount: number
  netPaidAmount: number
  remainingBalance: number
  currencyCode: string
  invoiceStatus: InvoiceDbStatus
  invoiceStatusLabelAr: string
  paymentStatus: DerivedInvoicePaymentStatus
  paymentStatusLabelAr: string
  issuedBy: string | null
  issuedByName: string | null
  issuedAt: string
  paidAt: string | null
  createdAt: string
  updatedAt: string
}

export interface InvoiceDetail extends InvoiceSummary {
  restaurant: {
    nameAr: string
    nameEn: string
    addressAr: string
    phone: string
    taxNumber: string | null
  }
  customer: {
    id: string | null
    name: string
    phone: string | null
    email: string | null
  }
  items: InvoiceLineSnapshot[]
  payments: PaymentRecord[]
  auditEvents: ReservationAuditEvent[]
  voidReason: string | null
  voidedAt: string | null
  voidedByName: string | null
  notes: string | null
}

export interface RecordPaymentResult {
  payment: PaymentRecord
  invoice: InvoiceDetail
  idempotentReplay: boolean
  canRetry?: boolean
  alternativeMethods?: Array<{
    code: PaymentMethod
    labelAr: string
  }>
}

export interface EligibleOrderForInvoice {
  id: string
  orderNumber: string
  orderType: string
  orderStatus: string
  paymentStatus: string
  customerId: string | null
  customerName: string | null
  tableLabel: string | null
  subtotal: number
  discountAmount: number
  taxAmount: number
  totalAmount: number
  itemsCount: number
  placedAt: string
  existingInvoiceId: string | null
  existingInvoiceNumber: string | null
}

export interface BillingSummaryKpis {
  currencyCode: string
  totalInvoicesCount: number
  paidInvoicesCount: number
  partiallyPaidInvoicesCount: number
  unpaidInvoicesCount: number
  voidedInvoicesCount: number
  refundedInvoicesCount: number
  totalBilledAmount: number
  totalGrossCollectedAmount: number
  totalRefundedAmount: number
  netCollectedAmount: number
  totalOutstandingBalance: number
  paymentMethodBreakdown: Array<{
    method: PaymentMethod
    labelAr: string
    paymentsCount: number
    totalAmount: number
  }>
}

export interface OperationsFinancialReport {
  generatedAt: string
  restaurantTimezone: string
  reservations: ReservationSummaryKpis
  waitlist: WaitlistSummary
  billing: BillingSummaryKpis
}

export function formatCurrencyAmount(
  amount: number,
  currencyCode = 'SYP',
  precision = 2,
): string {
  const digits = precision === 0 ? 0 : 2
  const label = currencyCode === 'SYP' ? 'ل.س' : currencyCode
  return `${amount.toLocaleString('ar-SY', {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  })} ${label}`
}
