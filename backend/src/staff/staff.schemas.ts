import Joi from 'joi';
import {
  EMPLOYMENT_TYPES,
  STAFF_DEPARTMENTS,
  STAFF_ROLES,
  type EmploymentType,
  type StaffDepartment,
  type StaffRole,
} from '../auth/auth.types.js';
import {
  SCHEDULE_LIFECYCLE_STATUSES,
  SCHEDULE_PERIOD_TYPES,
  SHIFT_LIFECYCLE_STATUSES,
  SWAP_REQUEST_STATUSES,
  type ScheduleLifecycleStatus,
  type SchedulePeriodType,
  type ShiftLifecycleStatus,
  type SwapRequestStatus,
} from './staff.types.js';

export interface CreateEmployeeProfileDto {
  userId: string;
  employeeCode: string;
  jobTitle: string;
  department: StaffDepartment;
  kitchenStation?: string | null;
  employmentType: EmploymentType;
  maxWeeklyHours: number;
  skills: string[];
  hireDate?: string;
}

export const createEmployeeProfileSchema = Joi.object<CreateEmployeeProfileDto>({
  userId: Joi.string().uuid().required(),
  employeeCode: Joi.string()
    .trim()
    .min(2)
    .max(24)
    .pattern(/^[A-Za-z0-9_-]+$/)
    .required(),
  jobTitle: Joi.string().trim().min(2).max(100).required(),
  department: Joi.string()
    .valid(...STAFF_DEPARTMENTS)
    .required(),
  kitchenStation: Joi.string().trim().max(80).optional().allow(null, ''),
  employmentType: Joi.string()
    .valid(...EMPLOYMENT_TYPES)
    .default('full_time'),
  maxWeeklyHours: Joi.number().min(4).max(84).default(48),
  skills: Joi.array().items(Joi.string().trim().max(50)).max(20).default([]),
  hireDate: Joi.string()
    .pattern(/^\d{4}-\d{2}-\d{2}$/)
    .optional(),
});

export interface UpdateEmployeeProfileDto {
  jobTitle?: string;
  department?: StaffDepartment;
  kitchenStation?: string | null;
  employmentType?: EmploymentType;
  maxWeeklyHours?: number;
  skills?: string[];
  isActive?: boolean;
}

export const updateEmployeeProfileSchema = Joi.object<UpdateEmployeeProfileDto>({
  jobTitle: Joi.string().trim().min(2).max(100).optional(),
  department: Joi.string()
    .valid(...STAFF_DEPARTMENTS)
    .optional(),
  kitchenStation: Joi.string().trim().max(80).optional().allow(null, ''),
  employmentType: Joi.string()
    .valid(...EMPLOYMENT_TYPES)
    .optional(),
  maxWeeklyHours: Joi.number().min(4).max(84).optional(),
  skills: Joi.array().items(Joi.string().trim().max(50)).max(20).optional(),
  isActive: Joi.boolean().optional(),
}).min(1);

export interface AvailabilitySlotInputDto {
  dayOfWeek?: number | null;
  specificDate?: string | null;
  startTime: string;
  endTime: string;
  isAvailable: boolean;
  preferenceWeight?: number;
  notes?: string | null;
}

export interface ReplaceAvailabilityDto {
  slots: AvailabilitySlotInputDto[];
}

export const replaceAvailabilitySchema = Joi.object<ReplaceAvailabilityDto>({
  slots: Joi.array()
    .items(
      Joi.object<AvailabilitySlotInputDto>({
        dayOfWeek: Joi.number().integer().min(0).max(6).optional().allow(null),
        specificDate: Joi.string()
          .pattern(/^\d{4}-\d{2}-\d{2}$/)
          .optional()
          .allow(null, ''),
        startTime: Joi.string()
          .pattern(/^([01]\d|2[0-3]):[0-5]\d(:[0-5]\d)?$/)
          .required(),
        endTime: Joi.string()
          .pattern(/^([01]\d|2[0-3]):[0-5]\d(:[0-5]\d)?$/)
          .required(),
        isAvailable: Joi.boolean().default(true),
        preferenceWeight: Joi.number().integer().min(1).max(5).default(3),
        notes: Joi.string().trim().max(240).optional().allow(null, ''),
      }).xor('dayOfWeek', 'specificDate'),
    )
    .max(35)
    .required(),
});

export interface CreateShiftTemplateDto {
  nameAr: string;
  startTime: string;
  endTime: string;
  crossesMidnight?: boolean;
  department: StaffDepartment;
  defaultRole: StaffRole;
  station?: string | null;
}

export const createShiftTemplateSchema = Joi.object<CreateShiftTemplateDto>({
  nameAr: Joi.string().trim().min(2).max(100).required(),
  startTime: Joi.string()
    .pattern(/^([01]\d|2[0-3]):[0-5]\d$/)
    .required(),
  endTime: Joi.string()
    .pattern(/^([01]\d|2[0-3]):[0-5]\d$/)
    .required(),
  crossesMidnight: Joi.boolean().default(false),
  department: Joi.string()
    .valid(...STAFF_DEPARTMENTS)
    .required(),
  defaultRole: Joi.string()
    .valid(...STAFF_ROLES)
    .required(),
  station: Joi.string().trim().max(80).optional().allow(null, ''),
});

export interface GenerateSmartScheduleDto {
  title?: string;
  periodStart: string;
  periodEnd: string;
  scheduleType: SchedulePeriodType;
  saveAsDraft?: boolean;
  notes?: string | null;
}

export const generateSmartScheduleSchema =
  Joi.object<GenerateSmartScheduleDto>({
    title: Joi.string().trim().min(3).max(140).optional(),
    periodStart: Joi.string()
      .pattern(/^\d{4}-\d{2}-\d{2}$/)
      .required(),
    periodEnd: Joi.string()
      .pattern(/^\d{4}-\d{2}-\d{2}$/)
      .required(),
    scheduleType: Joi.string()
      .valid(...SCHEDULE_PERIOD_TYPES)
      .default('weekly'),
    saveAsDraft: Joi.boolean().default(false),
    notes: Joi.string().trim().max(500).optional().allow(null, ''),
  });

export interface CheckShiftConflictDto {
  employeeId: string;
  shiftDate: string;
  startTime: string;
  endTime: string;
  crossesMidnight?: boolean;
  department?: StaffDepartment;
}

export const checkShiftConflictSchema = Joi.object<CheckShiftConflictDto>({
  employeeId: Joi.string().uuid().required(),
  shiftDate: Joi.string()
    .pattern(/^\d{4}-\d{2}-\d{2}$/)
    .required(),
  startTime: Joi.string()
    .pattern(/^([01]\d|2[0-3]):[0-5]\d$/)
    .required(),
  endTime: Joi.string()
    .pattern(/^([01]\d|2[0-3]):[0-5]\d$/)
    .required(),
  crossesMidnight: Joi.boolean().default(false),
  department: Joi.string()
    .valid(...STAFF_DEPARTMENTS)
    .optional(),
});

export interface CreateScheduleDto {
  title: string;
  periodStart: string;
  periodEnd: string;
  scheduleType: SchedulePeriodType;
  notes?: string | null;
}

export const createScheduleSchema = Joi.object<CreateScheduleDto>({
  title: Joi.string().trim().min(3).max(140).required(),
  periodStart: Joi.string()
    .pattern(/^\d{4}-\d{2}-\d{2}$/)
    .required(),
  periodEnd: Joi.string()
    .pattern(/^\d{4}-\d{2}-\d{2}$/)
    .required(),
  scheduleType: Joi.string()
    .valid(...SCHEDULE_PERIOD_TYPES)
    .default('weekly'),
  notes: Joi.string().trim().max(500).optional().allow(null, ''),
});

export interface ListSchedulesQueryDto {
  status?: ScheduleLifecycleStatus;
  scheduleType?: SchedulePeriodType;
}

export const listSchedulesQuerySchema = Joi.object<ListSchedulesQueryDto>({
  status: Joi.string()
    .valid(...SCHEDULE_LIFECYCLE_STATUSES)
    .optional()
    .empty(''),
  scheduleType: Joi.string()
    .valid(...SCHEDULE_PERIOD_TYPES)
    .optional()
    .empty(''),
});

export interface ListShiftsQueryDto {
  scheduleId?: string;
  employeeId?: string;
  department?: StaffDepartment;
  status?: ShiftLifecycleStatus;
  startDate?: string;
  endDate?: string;
}

export const listShiftsQuerySchema = Joi.object<ListShiftsQueryDto>({
  scheduleId: Joi.string().uuid().optional().empty(''),
  employeeId: Joi.string().uuid().optional().empty(''),
  department: Joi.string()
    .valid(...STAFF_DEPARTMENTS)
    .optional()
    .empty(''),
  status: Joi.string()
    .valid(...SHIFT_LIFECYCLE_STATUSES)
    .optional()
    .empty(''),
  startDate: Joi.string()
    .pattern(/^\d{4}-\d{2}-\d{2}$/)
    .optional()
    .empty(''),
  endDate: Joi.string()
    .pattern(/^\d{4}-\d{2}-\d{2}$/)
    .optional()
    .empty(''),
});

export interface CreateShiftDto {
  scheduleId: string;
  employeeId: string;
  shiftDate: string;
  startTime?: string;
  endTime?: string;
  crossesMidnight?: boolean;
  startAt?: string;
  endAt?: string;
  assignedRole?: StaffRole;
  station?: string | null;
  notes?: string | null;
}

export const createShiftSchema = Joi.object<CreateShiftDto>({
  scheduleId: Joi.string().uuid().required(),
  employeeId: Joi.string().uuid().required(),
  shiftDate: Joi.string()
    .pattern(/^\d{4}-\d{2}-\d{2}$/)
    .required(),
  startTime: Joi.string()
    .pattern(/^([01]\d|2[0-3]):[0-5]\d$/)
    .optional(),
  endTime: Joi.string()
    .pattern(/^([01]\d|2[0-3]):[0-5]\d$/)
    .optional(),
  crossesMidnight: Joi.boolean().default(false),
  startAt: Joi.string().isoDate().optional(),
  endAt: Joi.string().isoDate().optional(),
  assignedRole: Joi.string()
    .valid(...STAFF_ROLES)
    .optional(),
  station: Joi.string().trim().max(80).optional().allow(null, ''),
  notes: Joi.string().trim().max(400).optional().allow(null, ''),
}).custom((val: CreateShiftDto, helpers) => {
  const hasIso = Boolean(val.startAt && val.endAt);
  const hasLocal = Boolean(val.startTime && val.endTime);
  if (!hasIso && !hasLocal) {
    return helpers.error('any.invalid');
  }
  return val;
});

export interface UpdateShiftDto {
  employeeId?: string;
  shiftDate?: string;
  startTime?: string;
  endTime?: string;
  crossesMidnight?: boolean;
  startAt?: string;
  endAt?: string;
  assignedRole?: StaffRole;
  station?: string | null;
  status?: ShiftLifecycleStatus;
  notes?: string | null;
}

export const updateShiftSchema = Joi.object<UpdateShiftDto>({
  employeeId: Joi.string().uuid().optional(),
  shiftDate: Joi.string()
    .pattern(/^\d{4}-\d{2}-\d{2}$/)
    .optional(),
  startTime: Joi.string()
    .pattern(/^([01]\d|2[0-3]):[0-5]\d$/)
    .optional(),
  endTime: Joi.string()
    .pattern(/^([01]\d|2[0-3]):[0-5]\d$/)
    .optional(),
  crossesMidnight: Joi.boolean().optional(),
  startAt: Joi.string().isoDate().optional(),
  endAt: Joi.string().isoDate().optional(),
  assignedRole: Joi.string()
    .valid(...STAFF_ROLES)
    .optional(),
  station: Joi.string().trim().max(80).optional().allow(null, ''),
  status: Joi.string()
    .valid(...SHIFT_LIFECYCLE_STATUSES)
    .optional(),
  notes: Joi.string().trim().max(400).optional().allow(null, ''),
}).min(1);

export interface CancelShiftDto {
  reason?: string;
}

export const cancelShiftSchema = Joi.object<CancelShiftDto>({
  reason: Joi.string().trim().max(300).optional().allow(''),
});

export interface CreateSwapRequestDto {
  requesterShiftId: string;
  targetEmployeeId: string;
  targetShiftId?: string | null;
  reason: string;
}

export const createSwapRequestSchema = Joi.object<CreateSwapRequestDto>({
  requesterShiftId: Joi.string().uuid().required(),
  targetEmployeeId: Joi.string().uuid().required(),
  targetShiftId: Joi.string().uuid().optional().allow(null, ''),
  reason: Joi.string().trim().min(4).max(400).required(),
});

export interface PeerSwapDecisionDto {
  decision: 'accept' | 'reject';
  note?: string;
}

export const peerSwapDecisionSchema = Joi.object<PeerSwapDecisionDto>({
  decision: Joi.string().valid('accept', 'reject').required(),
  note: Joi.string().trim().max(300).optional().allow(''),
});

export interface ManagerSwapDecisionDto {
  decision: 'approve' | 'reject';
  reviewNotes?: string;
}

export const managerSwapDecisionSchema = Joi.object<ManagerSwapDecisionDto>({
  decision: Joi.string().valid('approve', 'reject').required(),
  reviewNotes: Joi.string().trim().max(400).optional().allow(''),
});

export interface ListSwapsQueryDto {
  status?: SwapRequestStatus;
}

export const listSwapsQuerySchema = Joi.object<ListSwapsQueryDto>({
  status: Joi.string()
    .valid(...SWAP_REQUEST_STATUSES)
    .optional()
    .empty(''),
});
