import Joi from 'joi';
import {
  ACCOUNT_STATUSES,
  type AccountStatus,
  EMPLOYMENT_TYPES,
  type EmploymentType,
  STAFF_DEPARTMENTS,
  STAFF_ROLES,
  type StaffDepartment,
  type StaffRole,
  TABLE_ZONES,
  type TableZone,
  USER_ROLES,
  type UserRole,
} from '../auth/auth.types.js';

export interface UpdateSelfProfileDto {
  fullName?: string;
  phone?: string | null;
  notificationsEnabled?: boolean;
  preferredLanguage?: 'ar' | 'en';
  dietaryPreferences?: string[];
  allergies?: string[];
  defaultSeatingZone?: TableZone;
  notes?: string | null;
}

export interface ListUsersQueryDto {
  role?: UserRole;
  accountStatus?: AccountStatus;
}

export interface CreateStaffDto {
  email: string;
  fullName: string;
  phone?: string | null;
  role: StaffRole;
  provisioningMode?: 'password' | 'invite';
  password?: string;
  employeeCode?: string;
  jobTitle?: string;
  department?: StaffDepartment;
  kitchenStation?: string | null;
  employmentType?: EmploymentType;
  salaryMonthly?: number;
  hourlyRate?: number;
  maxWeeklyHours?: number;
  skills?: string[];
}

export interface AdminUpdateUserDto {
  fullName?: string;
  phone?: string | null;
  notificationsEnabled?: boolean;
  preferredLanguage?: 'ar' | 'en';
  jobTitle?: string;
  department?: StaffDepartment;
  kitchenStation?: string | null;
  employmentType?: EmploymentType;
  salaryMonthly?: number;
  hourlyRate?: number;
  maxWeeklyHours?: number;
  skills?: string[];
  isActive?: boolean;
}

export interface UpdateUserRoleDto {
  role: UserRole;
  employeeCode?: string;
  jobTitle?: string;
  department?: StaffDepartment;
}

export interface UpdateAccountStatusDto {
  accountStatus: AccountStatus;
  lockDurationMinutes?: number | null;
}

const strongPasswordOptionalSchema = Joi.string()
  .min(8)
  .max(128)
  .pattern(/^(?=.*[A-Za-z])(?=.*\d).+$/)
  .messages({
    'string.min': 'يجب ألا تقل كلمة المرور عن 8 محارف',
    'string.pattern.base':
      'يجب أن تحتوي كلمة المرور على حرف واحد ورقم واحد على الأقل',
  });

export const updateSelfProfileSchema = Joi.object<UpdateSelfProfileDto>({
  fullName: Joi.string().trim().min(2).max(120).optional(),
  phone: Joi.string()
    .trim()
    .pattern(/^[0-9+\-\s()]{7,32}$/)
    .allow(null, '')
    .optional(),
  notificationsEnabled: Joi.boolean().optional(),
  preferredLanguage: Joi.string().valid('ar', 'en').optional(),
  dietaryPreferences: Joi.array()
    .items(Joi.string().trim().min(1).max(64))
    .max(20)
    .optional(),
  allergies: Joi.array()
    .items(Joi.string().trim().min(1).max(64))
    .max(20)
    .optional(),
  defaultSeatingZone: Joi.string()
    .valid(...TABLE_ZONES)
    .optional(),
  notes: Joi.string().trim().max(500).allow(null, '').optional(),
}).min(1);

export const listUsersQuerySchema = Joi.object<ListUsersQueryDto>({
  role: Joi.string()
    .valid(...USER_ROLES)
    .optional(),
  accountStatus: Joi.string()
    .valid(...ACCOUNT_STATUSES)
    .optional(),
});

export const createStaffSchema = Joi.object<CreateStaffDto>({
  email: Joi.string()
    .trim()
    .lowercase()
    .email({ tlds: { allow: false } })
    .max(255)
    .required(),
  fullName: Joi.string().trim().min(2).max(120).required(),
  phone: Joi.string()
    .trim()
    .pattern(/^[0-9+\-\s()]{7,32}$/)
    .allow(null, '')
    .optional(),
  role: Joi.string()
    .valid(...STAFF_ROLES)
    .required(),
  provisioningMode: Joi.string()
    .valid('password', 'invite')
    .default('password'),
  password: strongPasswordOptionalSchema.optional(),
  employeeCode: Joi.string()
    .trim()
    .pattern(/^[A-Za-z0-9_-]{3,24}$/)
    .optional(),
  jobTitle: Joi.string().trim().min(2).max(120).optional(),
  department: Joi.string()
    .valid(...STAFF_DEPARTMENTS)
    .optional(),
  kitchenStation: Joi.string().trim().max(80).allow(null, '').optional(),
  employmentType: Joi.string()
    .valid(...EMPLOYMENT_TYPES)
    .default('full_time'),
  salaryMonthly: Joi.number().min(0).max(1_000_000).default(0),
  hourlyRate: Joi.number().min(0).max(10_000).default(0),
  maxWeeklyHours: Joi.number().greater(0).max(84).default(48),
  skills: Joi.array()
    .items(Joi.string().trim().min(1).max(64))
    .max(30)
    .default([]),
}).custom((val: CreateStaffDto, helpers) => {
  const mode = val.provisioningMode ?? 'password';
  if (mode === 'password' && !val.password) {
    return helpers.error('any.custom', {
      message: 'كلمة المرور مطلوبة عند إنشاء حساب موظف بوضع كلمة المرور المباشرة',
    });
  }
  if (mode === 'invite' && val.password !== undefined) {
    return helpers.error('any.custom', {
      message: 'لا يجوز إرسال كلمة مرور عند اختيار وضع الدعوة عبر البريد الإلكتروني',
    });
  }
  return val;
});

export const adminUpdateUserSchema = Joi.object<AdminUpdateUserDto>({
  fullName: Joi.string().trim().min(2).max(120).optional(),
  phone: Joi.string()
    .trim()
    .pattern(/^[0-9+\-\s()]{7,32}$/)
    .allow(null, '')
    .optional(),
  notificationsEnabled: Joi.boolean().optional(),
  preferredLanguage: Joi.string().valid('ar', 'en').optional(),
  jobTitle: Joi.string().trim().min(2).max(120).optional(),
  department: Joi.string()
    .valid(...STAFF_DEPARTMENTS)
    .optional(),
  kitchenStation: Joi.string().trim().max(80).allow(null, '').optional(),
  employmentType: Joi.string()
    .valid(...EMPLOYMENT_TYPES)
    .optional(),
  salaryMonthly: Joi.number().min(0).max(1_000_000).optional(),
  hourlyRate: Joi.number().min(0).max(10_000).optional(),
  maxWeeklyHours: Joi.number().greater(0).max(84).optional(),
  skills: Joi.array()
    .items(Joi.string().trim().min(1).max(64))
    .max(30)
    .optional(),
  isActive: Joi.boolean().optional(),
}).min(1);

export const updateUserRoleSchema = Joi.object<UpdateUserRoleDto>({
  role: Joi.string()
    .valid(...USER_ROLES)
    .required(),
  employeeCode: Joi.string()
    .trim()
    .pattern(/^[A-Za-z0-9_-]{3,24}$/)
    .optional(),
  jobTitle: Joi.string().trim().min(2).max(120).optional(),
  department: Joi.string()
    .valid(...STAFF_DEPARTMENTS)
    .optional(),
});

export const updateAccountStatusSchema = Joi.object<UpdateAccountStatusDto>({
  accountStatus: Joi.string()
    .valid(...ACCOUNT_STATUSES)
    .required(),
  lockDurationMinutes: Joi.number()
    .integer()
    .min(1)
    .max(43_200)
    .allow(null)
    .optional(),
});
