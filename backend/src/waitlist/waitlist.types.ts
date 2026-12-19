import type { PaginatedResult } from '../menu/menu.types.js';
import type { TableSummaryDto, TableZone } from '../tables/tables.types.js';

export type { PaginatedResult };

/**
 * حالات قائمة الانتظار المتوافقة مع النوع المنشور `public.waitlist_status`.
 */
export const WAITLIST_DB_STATUSES = [
  'waiting',
  'notified',
  'seated',
  'expired',
  'cancelled',
] as const;

export type WaitlistDbStatus = (typeof WAITLIST_DB_STATUSES)[number];

export const WAITLIST_EFFECTIVE_STATUSES = [
  'waiting',
  'notified',
  'seated',
  'expired',
  'cancelled',
  'no_show',
] as const;

export type WaitlistEffectiveStatus =
  (typeof WAITLIST_EFFECTIVE_STATUSES)[number];

export const WAITLIST_STATUS_LABELS_AR: Record<
  WaitlistEffectiveStatus,
  string
> = {
  waiting: 'في الانتظار',
  notified: 'تم الاستدعاء',
  seated: 'جالس على الطاولة',
  expired: 'منتهي المهلة',
  cancelled: 'ملغي',
  no_show: 'عدم حضور (No-Show)',
};

export interface WaitlistAuditEventDto {
  id: string;
  eventType: string;
  titleAr: string;
  messageAr: string;
  actorName: string | null;
  createdAt: string;
}

export interface WaitlistEntryDto {
  id: string;
  customerId: string | null;
  isGuestEntry: boolean;
  customerName: string;
  customerPhone: string | null;
  partySize: number;
  preferredZone: TableZone;
  preferredZoneLabelAr: string;
  preferredArea: string | null;
  requestedFor: string;
  queuePosition: number | null;
  estimatedWaitMinutes: number | null;
  isWaitTimeEstimate: true;
  estimationDisclaimerAr: string;
  estimationBasisAr: string | null;
  priorityLevel: 0 | 1;
  priorityReason: string | null;
  status: WaitlistDbStatus;
  effectiveStatus: WaitlistEffectiveStatus;
  statusLabelAr: string;
  assignedTableId: string | null;
  assignedTableNumber: number | null;
  assignedTableLabel: string | null;
  promotedReservationId: string | null;
  notifiedAt: string | null;
  expiresAt: string | null;
  notes: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface WaitlistDetailDto extends WaitlistEntryDto {
  auditEvents: WaitlistAuditEventDto[];
}

export interface WaitlistSummaryDto {
  waitingCount: number;
  notifiedCount: number;
  totalActiveCount: number;
  seatedTodayCount: number;
  cancelledTodayCount: number;
  noShowTodayCount: number;
  averageEstimatedWaitMinutes: number;
}

export interface WaitlistCandidatesForTableDto {
  table: TableSummaryDto;
  candidates: Array<{
    entry: WaitlistEntryDto;
    zoneMatched: boolean;
    capacityFitScore: number;
  }>;
}
