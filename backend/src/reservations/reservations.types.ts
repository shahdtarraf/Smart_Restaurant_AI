import type { PaginatedResult } from '../menu/menu.types.js';
import type { TableZone } from '../tables/tables.types.js';

export type { PaginatedResult };

/**
 * حالات الحجز المتوافقة بالكامل مع النوع المنشور `public.reservation_status`.
 */
export const RESERVATION_STATUSES = [
  'pending',
  'confirmed',
  'reminded',
  'seated',
  'completed',
  'cancelled',
  'no_show',
] as const;

export type ReservationStatus = (typeof RESERVATION_STATUSES)[number];

export const ACTIVE_RESERVATION_STATUSES: readonly ReservationStatus[] = [
  'pending',
  'confirmed',
  'reminded',
  'seated',
];

export const RESERVATION_STATUS_LABELS_AR: Record<ReservationStatus, string> = {
  pending: 'قيد الانتظار',
  confirmed: 'مؤكد',
  reminded: 'تم التذكير',
  seated: 'جالس على الطاولة',
  completed: 'مكتمل',
  cancelled: 'ملغي',
  no_show: 'عدم حضور (No-Show)',
};

export interface ReservationAuditEventDto {
  id: string;
  eventType: string;
  titleAr: string;
  messageAr: string;
  actorName: string | null;
  createdAt: string;
}

export interface ReservationLinkedOrderDto {
  id: string;
  orderNumber: string;
  orderStatus: string;
  paymentStatus: string;
  totalAmount: number;
  placedAt: string;
}

export interface ReservationSummaryDto {
  id: string;
  confirmationCode: string;
  customerId: string | null;
  isGuestReservation: boolean;
  customerName: string;
  customerPhone: string | null;
  customerEmail: string | null;
  tableId: string | null;
  tableNumber: number | null;
  tableLabel: string | null;
  tableCapacity: number | null;
  tableZone: TableZone | null;
  partySize: number;
  preferredZone: TableZone;
  preferredZoneLabelAr: string;
  reservedFrom: string;
  reservedUntil: string;
  durationMinutes: number;
  localDate: string;
  localStartTime: string;
  localEndTime: string;
  crossesMidnight: boolean;
  gracePeriodMinutes: number;
  status: ReservationStatus;
  statusLabelAr: string;
  specialRequests: string | null;
  reservationNotes: string | null;
  cancellationReason: string | null;
  reminderSentAt: string | null;
  seatedAt: string | null;
  cancelledAt: string | null;
  createdBy: string | null;
  createdByName: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface ReservationDetailDto extends ReservationSummaryDto {
  auditEvents: ReservationAuditEventDto[];
  linkedOrders: ReservationLinkedOrderDto[];
}

export interface ReservationSummaryKpisDto {
  restaurantDate: string;
  restaurantTimezone: string;
  todayTotal: number;
  upcomingCount: number;
  pendingCount: number;
  confirmedCount: number;
  seatedCount: number;
  completedTodayCount: number;
  cancelledCount: number;
  noShowCount: number;
  noShowRatePct: number;
  totalGuestsToday: number;
}

export interface ReservationCalendarResponseDto {
  fromDate: string;
  toDate: string;
  restaurantTimezone: string;
  items: ReservationSummaryDto[];
}
