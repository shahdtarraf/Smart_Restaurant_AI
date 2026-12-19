import type {
  EmploymentType,
  StaffDepartment,
  UserRole,
} from '../auth/auth.types.js';

export const SCHEDULE_PERIOD_TYPES = ['daily', 'weekly', 'monthly'] as const;
export type SchedulePeriodType = (typeof SCHEDULE_PERIOD_TYPES)[number];

export const SCHEDULE_LIFECYCLE_STATUSES = [
  'draft',
  'published',
  'archived',
] as const;
export type ScheduleLifecycleStatus =
  (typeof SCHEDULE_LIFECYCLE_STATUSES)[number];

export const SHIFT_LIFECYCLE_STATUSES = [
  'scheduled',
  'confirmed',
  'in_progress',
  'completed',
  'absent',
  'swapped',
  'cancelled',
] as const;
export type ShiftLifecycleStatus = (typeof SHIFT_LIFECYCLE_STATUSES)[number];

export const SWAP_REQUEST_STATUSES = [
  'pending_peer',
  'pending_manager',
  'approved',
  'rejected',
  'cancelled',
] as const;
export type SwapRequestStatus = (typeof SWAP_REQUEST_STATUSES)[number];

export const SHIFT_STATUS_LABELS_AR: Record<ShiftLifecycleStatus, string> = {
  scheduled: 'مجدولة',
  confirmed: 'مؤكدة',
  in_progress: 'قيد العمل',
  completed: 'مكتملة',
  absent: 'غياب',
  swapped: 'مُبدّلة',
  cancelled: 'ملغاة',
};

export const SWAP_STATUS_LABELS_AR: Record<SwapRequestStatus, string> = {
  pending_peer: 'بانتظار موافقة الزميل',
  pending_manager: 'بانتظار اعتماد المدير',
  approved: 'معتمدة ومنفّذة',
  rejected: 'مرفوضة',
  cancelled: 'ملغاة',
};

export const SCHEDULE_STATUS_LABELS_AR: Record<ScheduleLifecycleStatus, string> =
  {
    draft: 'مسودة',
    published: 'منشور',
    archived: 'مؤرشف',
  };

export interface StaffMemberDto {
  employeeId: string;
  userId: string;
  fullName: string;
  email: string;
  role: UserRole;
  accountStatus: string;
  employeeCode: string;
  jobTitle: string;
  department: StaffDepartment;
  kitchenStation: string | null;
  employmentType: EmploymentType;
  maxWeeklyHours: number;
  skills: string[];
  hireDate: string;
  isActive: boolean;
  availabilitySlotsCount: number;
}

export interface StaffPeerSummaryDto {
  employeeId: string;
  userId: string;
  fullName: string;
  role: UserRole;
  department: StaffDepartment;
  jobTitle: string;
  kitchenStation: string | null;
}

export interface EmployeeAvailabilitySlotDto {
  id: string;
  employeeId: string;
  dayOfWeek: number | null;
  specificDate: string | null;
  startTime: string;
  endTime: string;
  isAvailable: boolean;
  preferenceWeight: number;
  notes: string | null;
}

export interface ShiftTemplateDto {
  id: string;
  nameAr: string;
  startTime: string; // HH:mm
  endTime: string; // HH:mm
  crossesMidnight: boolean;
  department: StaffDepartment;
  defaultRole: UserRole;
  station: string | null;
  isBuiltIn: boolean;
}

export interface StaffScheduleDto {
  id: string;
  title: string;
  periodStart: string;
  periodEnd: string;
  scheduleType: SchedulePeriodType;
  status: ScheduleLifecycleStatus;
  statusLabelAr: string;
  notes: string | null;
  shiftsCount: number;
  totalScheduledHours: number;
  publishedAt: string | null;
  createdAt: string;
}

export interface ShiftDto {
  id: string;
  scheduleId: string;
  scheduleTitle: string;
  scheduleStatus: ScheduleLifecycleStatus;
  employeeId: string;
  employeeUserId: string;
  employeeName: string;
  employeeCode: string;
  department: StaffDepartment;
  shiftDate: string;
  startAt: string;
  endAt: string;
  durationHours: number;
  assignedRole: UserRole;
  station: string | null;
  status: ShiftLifecycleStatus;
  statusLabelAr: string;
  notes: string | null;
  createdAt: string;
}

export interface ShiftSwapRequestDto {
  id: string;
  requesterShiftId: string;
  requesterShiftDate: string;
  requesterShiftStartAt: string;
  requesterShiftEndAt: string;
  requesterEmployeeId: string;
  requesterUserId: string;
  requesterName: string;
  targetEmployeeId: string;
  targetUserId: string;
  targetName: string;
  targetShiftId: string | null;
  targetShiftStartAt: string | null;
  targetShiftEndAt: string | null;
  reason: string;
  status: SwapRequestStatus;
  statusLabelAr: string;
  peerRespondedAt: string | null;
  reviewedBy: string | null;
  reviewerName: string | null;
  reviewedAt: string | null;
  reviewNotes: string | null;
  createdAt: string;
}

export interface MyScheduleDto {
  employee: StaffMemberDto | null;
  shifts: ShiftDto[];
  upcomingHoursTotal: number;
  availability: EmployeeAvailabilitySlotDto[];
  swapRequests: ShiftSwapRequestDto[];
}
