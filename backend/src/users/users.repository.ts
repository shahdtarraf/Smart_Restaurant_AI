import { ConflictException, Injectable } from '@nestjs/common';
import type pg from 'pg';
import {
  type AccountStatus,
  type CustomerProfileDto,
  type EmployeeProfileDto,
  type EmploymentType,
  ROLE_CAPABILITIES,
  ROLE_DEFAULT_DEPARTMENT,
  ROLE_LABELS_AR,
  type StaffDepartment,
  type StaffRole,
  type TableZone,
  type UserDetailDto,
  type UserRole,
} from '../auth/auth.types.js';
import { DatabaseService } from '../database/database.module.js';

export const USERS_REPOSITORY = Symbol('USERS_REPOSITORY');

export interface CreateCustomerAccountParams {
  authUserId: string;
  email: string;
  fullName: string;
  phone: string | null;
  preferredLanguage: string;
  defaultSeatingZone: TableZone;
  dietaryPreferences: string[];
  allergies: string[];
}

export interface CreateStaffAccountParams {
  authUserId: string;
  email: string;
  fullName: string;
  phone: string | null;
  role: StaffRole;
  employeeCode: string;
  jobTitle: string;
  department: StaffDepartment;
  kitchenStation: string | null;
  employmentType: EmploymentType;
  salaryMonthly: number;
  hourlyRate: number;
  maxWeeklyHours: number;
  skills: string[];
}

export interface UpdateSelfProfileParams {
  fullName?: string;
  phone?: string | null;
  notificationsEnabled?: boolean;
  preferredLanguage?: string;
  dietaryPreferences?: string[];
  allergies?: string[];
  defaultSeatingZone?: TableZone;
  notes?: string | null;
}

export interface AdminUpdateUserParams {
  fullName?: string;
  phone?: string | null;
  notificationsEnabled?: boolean;
  preferredLanguage?: string;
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

export interface ListUsersFilter {
  role?: UserRole;
  accountStatus?: AccountStatus;
}

export interface UsersRepository {
  findById(id: string): Promise<UserDetailDto | null>;
  findByAuthUserId(authUserId: string): Promise<UserDetailDto | null>;
  findByEmail(email: string): Promise<UserDetailDto | null>;
  listUsers(filter?: ListUsersFilter): Promise<UserDetailDto[]>;
  createCustomerWithProfile(
    params: CreateCustomerAccountParams,
  ): Promise<UserDetailDto>;
  createStaffWithEmployeeProfile(
    params: CreateStaffAccountParams,
  ): Promise<UserDetailDto>;
  recordFailedLoginAttempt(
    userId: string,
    maxAttempts: number,
    lockoutMinutes: number,
  ): Promise<UserDetailDto>;
  recordSuccessfulLogin(userId: string): Promise<UserDetailDto>;
  clearTemporaryLockout(userId: string): Promise<UserDetailDto>;
  updateSelfProfile(
    userId: string,
    params: UpdateSelfProfileParams,
  ): Promise<UserDetailDto>;
  adminUpdateUser(
    userId: string,
    params: AdminUpdateUserParams,
  ): Promise<UserDetailDto>;
  updateUserRole(
    userId: string,
    newRole: UserRole,
    employeeDefaults?: {
      employeeCode?: string;
      jobTitle?: string;
      department?: StaffDepartment;
    },
  ): Promise<UserDetailDto>;
  updateAccountStatus(
    userId: string,
    status: AccountStatus,
    lockDurationMinutes?: number | null,
  ): Promise<UserDetailDto>;
}

interface JoinedUserRow extends pg.QueryResultRow {
  id: string;
  auth_user_id: string | null;
  email: string;
  phone: string | null;
  full_name: string;
  role: UserRole;
  account_status: AccountStatus;
  failed_login_attempts: number;
  locked_until: Date | string | null;
  notifications_enabled: boolean;
  preferred_language: string;
  last_login_at: Date | string | null;
  created_at: Date | string;
  updated_at: Date | string;

  cp_user_id: string | null;
  cp_joined_at: Date | string | null;
  cp_favorite_category_id: string | null;
  cp_dietary_preferences: string[] | null;
  cp_allergies: string[] | null;
  cp_default_seating_zone: TableZone | null;
  cp_loyalty_points: number | null;
  cp_total_orders_count: number | null;
  cp_total_spent: string | number | null;
  cp_notes: string | null;

  emp_id: string | null;
  emp_code: string | null;
  emp_job_title: string | null;
  emp_department: StaffDepartment | null;
  emp_kitchen_station: string | null;
  emp_employment_type: EmploymentType | null;
  emp_salary_monthly: string | number | null;
  emp_hourly_rate: string | number | null;
  emp_max_weekly_hours: string | number | null;
  emp_skills: string[] | null;
  emp_hire_date: Date | string | null;
  emp_is_active: boolean | null;
}

const USER_DETAIL_SELECT_SQL = `
  SELECT
    u.id,
    u.auth_user_id,
    u.email,
    u.phone,
    u.full_name,
    u.role,
    u.account_status,
    u.failed_login_attempts,
    u.locked_until,
    u.notifications_enabled,
    u.preferred_language,
    u.last_login_at,
    u.created_at,
    u.updated_at,
    cp.user_id AS cp_user_id,
    cp.joined_at AS cp_joined_at,
    cp.favorite_category_id AS cp_favorite_category_id,
    cp.dietary_preferences AS cp_dietary_preferences,
    cp.allergies AS cp_allergies,
    cp.default_seating_zone AS cp_default_seating_zone,
    cp.loyalty_points AS cp_loyalty_points,
    cp.total_orders_count AS cp_total_orders_count,
    cp.total_spent AS cp_total_spent,
    cp.notes AS cp_notes,
    e.id AS emp_id,
    e.employee_code AS emp_code,
    e.job_title AS emp_job_title,
    e.department AS emp_department,
    e.kitchen_station AS emp_kitchen_station,
    e.employment_type AS emp_employment_type,
    e.salary_monthly AS emp_salary_monthly,
    e.hourly_rate AS emp_hourly_rate,
    e.max_weekly_hours AS emp_max_weekly_hours,
    e.skills AS emp_skills,
    e.hire_date AS emp_hire_date,
    e.is_active AS emp_is_active
  FROM public.users u
  LEFT JOIN public.customer_profiles cp ON cp.user_id = u.id
  LEFT JOIN public.employees e ON e.user_id = u.id
`;

function toIso(val: Date | string | null | undefined): string | null {
  if (!val) return null;
  return val instanceof Date ? val.toISOString() : new Date(val).toISOString();
}

function toDateOnly(val: Date | string | null | undefined): string {
  if (!val) return new Date().toISOString().slice(0, 10);
  if (typeof val === 'string') return val.slice(0, 10);
  return val.toISOString().slice(0, 10);
}

function mapRowToUserDetail(row: JoinedUserRow): UserDetailDto {
  const customerProfile: CustomerProfileDto | null = row.cp_user_id
    ? {
        joinedAt: toIso(row.cp_joined_at) ?? new Date().toISOString(),
        favoriteCategoryId: row.cp_favorite_category_id,
        dietaryPreferences: row.cp_dietary_preferences ?? [],
        allergies: row.cp_allergies ?? [],
        defaultSeatingZone: row.cp_default_seating_zone ?? 'indoor',
        loyaltyPoints: Number(row.cp_loyalty_points ?? 0),
        totalOrdersCount: Number(row.cp_total_orders_count ?? 0),
        totalSpent: Number(row.cp_total_spent ?? 0),
        notes: row.cp_notes ?? null,
      }
    : null;

  const employeeProfile: EmployeeProfileDto | null = row.emp_id
    ? {
        id: row.emp_id,
        employeeCode: row.emp_code ?? '',
        jobTitle: row.emp_job_title ?? '',
        department: row.emp_department ?? 'front_desk',
        kitchenStation: row.emp_kitchen_station ?? null,
        employmentType: row.emp_employment_type ?? 'full_time',
        salaryMonthly: Number(row.emp_salary_monthly ?? 0),
        hourlyRate: Number(row.emp_hourly_rate ?? 0),
        maxWeeklyHours: Number(row.emp_max_weekly_hours ?? 48),
        skills: row.emp_skills ?? [],
        hireDate: toDateOnly(row.emp_hire_date),
        isActive: Boolean(row.emp_is_active ?? true),
      }
    : null;

  return {
    id: row.id,
    authUserId: row.auth_user_id,
    email: row.email,
    phone: row.phone,
    fullName: row.full_name,
    role: row.role,
    roleLabelAr: ROLE_LABELS_AR[row.role],
    accountStatus: row.account_status,
    failedLoginAttempts: Number(row.failed_login_attempts ?? 0),
    lockedUntil: toIso(row.locked_until),
    notificationsEnabled: Boolean(row.notifications_enabled),
    preferredLanguage: row.preferred_language ?? 'ar',
    lastLoginAt: toIso(row.last_login_at),
    createdAt: toIso(row.created_at) ?? new Date().toISOString(),
    updatedAt: toIso(row.updated_at) ?? new Date().toISOString(),
    capabilities: ROLE_CAPABILITIES[row.role],
    customerProfile,
    employeeProfile,
  };
}

function translatePgUniqueConflict(error: unknown): never {
  const pgErr = error as { code?: string; constraint?: string; detail?: string };
  if (pgErr?.code === '23505') {
    const constraint = pgErr.constraint ?? pgErr.detail ?? '';
    if (constraint.includes('employee_code')) {
      throw new ConflictException({
        statusCode: 409,
        errorCode: 'EMPLOYEE_CODE_ALREADY_EXISTS',
        message: 'الرقم الوظيفي للموظف مستخدم مسبقاً',
      });
    }
    throw new ConflictException({
      statusCode: 409,
      errorCode: 'EMAIL_ALREADY_REGISTERED',
      message: 'البريد الإلكتروني مسجل مسبقاً في النظام',
    });
  }
  throw error;
}

interface QueryableClient {
  query<T extends pg.QueryResultRow = pg.QueryResultRow>(
    text: string,
    values?: unknown[],
  ): Promise<pg.QueryResult<T>>;
}

@Injectable()
export class PgUsersRepository implements UsersRepository {
  constructor(private readonly database: DatabaseService) {}

  private async fetchByIdWithClient(
    client: QueryableClient,
    id: string,
  ): Promise<UserDetailDto | null> {
    const res = await client.query<JoinedUserRow>(
      `${USER_DETAIL_SELECT_SQL} WHERE u.id = $1 LIMIT 1`,
      [id],
    );
    return res.rows[0] ? mapRowToUserDetail(res.rows[0]) : null;
  }

  async findById(id: string): Promise<UserDetailDto | null> {
    return this.fetchByIdWithClient(this.database, id);
  }

  async findByAuthUserId(authUserId: string): Promise<UserDetailDto | null> {
    const res = await this.database.query<JoinedUserRow>(
      `${USER_DETAIL_SELECT_SQL} WHERE u.auth_user_id = $1 OR u.id = $1 LIMIT 1`,
      [authUserId],
    );
    return res.rows[0] ? mapRowToUserDetail(res.rows[0]) : null;
  }

  async findByEmail(email: string): Promise<UserDetailDto | null> {
    const normalized = email.trim().toLowerCase();
    const res = await this.database.query<JoinedUserRow>(
      `${USER_DETAIL_SELECT_SQL} WHERE LOWER(u.email) = $1 LIMIT 1`,
      [normalized],
    );
    return res.rows[0] ? mapRowToUserDetail(res.rows[0]) : null;
  }

  async listUsers(filter?: ListUsersFilter): Promise<UserDetailDto[]> {
    const conditions: string[] = [];
    const values: unknown[] = [];

    if (filter?.role) {
      values.push(filter.role);
      conditions.push(`u.role = $${values.length}`);
    }
    if (filter?.accountStatus) {
      values.push(filter.accountStatus);
      conditions.push(`u.account_status = $${values.length}`);
    }

    const whereClause =
      conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
    const res = await this.database.query<JoinedUserRow>(
      `${USER_DETAIL_SELECT_SQL} ${whereClause} ORDER BY u.created_at DESC LIMIT 200`,
      values,
    );
    return res.rows.map(mapRowToUserDetail);
  }

  async createCustomerWithProfile(
    params: CreateCustomerAccountParams,
  ): Promise<UserDetailDto> {
    try {
      return await this.database.withTransaction(async (client) => {
        const userInsert = await client.query<{ id: string }>(
          `
            INSERT INTO public.users (
              auth_user_id,
              email,
              phone,
              full_name,
              role,
              account_status,
              preferred_language
            ) VALUES ($1, $2, $3, $4, 'customer', 'active', $5)
            RETURNING id
          `,
          [
            params.authUserId,
            params.email.trim().toLowerCase(),
            params.phone,
            params.fullName.trim(),
            params.preferredLanguage,
          ],
        );

        const userId = userInsert.rows[0].id;
        await client.query(
          `
            INSERT INTO public.customer_profiles (
              user_id,
              default_seating_zone,
              dietary_preferences,
              allergies
            ) VALUES ($1, $2, $3, $4)
          `,
          [
            userId,
            params.defaultSeatingZone,
            params.dietaryPreferences,
            params.allergies,
          ],
        );

        const created = await this.fetchByIdWithClient(client, userId);
        if (!created) {
          throw new Error('Failed to load newly created customer profile');
        }
        return created;
      });
    } catch (error) {
      translatePgUniqueConflict(error);
    }
  }

  async createStaffWithEmployeeProfile(
    params: CreateStaffAccountParams,
  ): Promise<UserDetailDto> {
    try {
      return await this.database.withTransaction(async (client) => {
        const userInsert = await client.query<{ id: string }>(
          `
            INSERT INTO public.users (
              auth_user_id,
              email,
              phone,
              full_name,
              role,
              account_status
            ) VALUES ($1, $2, $3, $4, $5, 'active')
            RETURNING id
          `,
          [
            params.authUserId,
            params.email.trim().toLowerCase(),
            params.phone,
            params.fullName.trim(),
            params.role,
          ],
        );

        const userId = userInsert.rows[0].id;
        await client.query(
          `
            INSERT INTO public.employees (
              user_id,
              employee_code,
              job_title,
              department,
              kitchen_station,
              employment_type,
              salary_monthly,
              hourly_rate,
              max_weekly_hours,
              skills
            ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
          `,
          [
            userId,
            params.employeeCode.trim(),
            params.jobTitle.trim(),
            params.department,
            params.kitchenStation,
            params.employmentType,
            params.salaryMonthly,
            params.hourlyRate,
            params.maxWeeklyHours,
            params.skills,
          ],
        );

        const created = await this.fetchByIdWithClient(client, userId);
        if (!created) {
          throw new Error('Failed to load newly created staff account');
        }
        return created;
      });
    } catch (error) {
      translatePgUniqueConflict(error);
    }
  }

  async recordFailedLoginAttempt(
    userId: string,
    maxAttempts: number,
    lockoutMinutes: number,
  ): Promise<UserDetailDto> {
    await this.database.query(
      `
        UPDATE public.users
           SET failed_login_attempts = failed_login_attempts + 1,
               account_status = CASE
                 WHEN failed_login_attempts + 1 >= $2 THEN 'locked'::public.account_status
                 ELSE account_status
               END,
               locked_until = CASE
                 WHEN failed_login_attempts + 1 >= $2 THEN now() + ($3 * interval '1 minute')
                 ELSE locked_until
               END
         WHERE id = $1
      `,
      [userId, maxAttempts, lockoutMinutes],
    );
    const updated = await this.findById(userId);
    if (!updated) throw new Error('User disappeared during failed login update');
    return updated;
  }

  async recordSuccessfulLogin(userId: string): Promise<UserDetailDto> {
    await this.database.query(
      `
        UPDATE public.users
           SET failed_login_attempts = 0,
               locked_until = NULL,
               account_status = CASE
                 WHEN account_status = 'locked' THEN 'active'::public.account_status
                 ELSE account_status
               END,
               last_login_at = now()
         WHERE id = $1
      `,
      [userId],
    );
    const updated = await this.findById(userId);
    if (!updated) throw new Error('User disappeared during login update');
    return updated;
  }

  async clearTemporaryLockout(userId: string): Promise<UserDetailDto> {
    await this.database.query(
      `
        UPDATE public.users
           SET failed_login_attempts = 0,
               locked_until = NULL,
               account_status = CASE
                 WHEN account_status = 'locked' THEN 'active'::public.account_status
                 ELSE account_status
               END
         WHERE id = $1
      `,
      [userId],
    );
    const updated = await this.findById(userId);
    if (!updated) throw new Error('User not found after clearing lockout');
    return updated;
  }

  async updateSelfProfile(
    userId: string,
    params: UpdateSelfProfileParams,
  ): Promise<UserDetailDto> {
    return this.database.withTransaction(async (client) => {
      const userSets: string[] = [];
      const userValues: unknown[] = [];

      if (params.fullName !== undefined) {
        userValues.push(params.fullName.trim());
        userSets.push(`full_name = $${userValues.length}`);
      }
      if (params.phone !== undefined) {
        userValues.push(params.phone);
        userSets.push(`phone = $${userValues.length}`);
      }
      if (params.notificationsEnabled !== undefined) {
        userValues.push(params.notificationsEnabled);
        userSets.push(`notifications_enabled = $${userValues.length}`);
      }
      if (params.preferredLanguage !== undefined) {
        userValues.push(params.preferredLanguage);
        userSets.push(`preferred_language = $${userValues.length}`);
      }

      if (userSets.length > 0) {
        userValues.push(userId);
        await client.query(
          `UPDATE public.users SET ${userSets.join(', ')} WHERE id = $${userValues.length}`,
          userValues,
        );
      }

      const current = await this.fetchByIdWithClient(client, userId);
      if (!current) {
        throw new Error('User not found');
      }

      const hasCustomerFields =
        params.dietaryPreferences !== undefined ||
        params.allergies !== undefined ||
        params.defaultSeatingZone !== undefined ||
        params.notes !== undefined;

      if (current.role === 'customer' && hasCustomerFields) {
        await client.query(
          `
            INSERT INTO public.customer_profiles (
              user_id,
              dietary_preferences,
              allergies,
              default_seating_zone,
              notes
            ) VALUES ($1, $2, $3, $4, $5)
            ON CONFLICT (user_id) DO UPDATE
               SET dietary_preferences = COALESCE($2, public.customer_profiles.dietary_preferences),
                   allergies = COALESCE($3, public.customer_profiles.allergies),
                   default_seating_zone = COALESCE($4, public.customer_profiles.default_seating_zone),
                   notes = CASE WHEN $6::boolean THEN $5 ELSE public.customer_profiles.notes END
          `,
          [
            userId,
            params.dietaryPreferences ??
              current.customerProfile?.dietaryPreferences ??
              [],
            params.allergies ?? current.customerProfile?.allergies ?? [],
            params.defaultSeatingZone ??
              current.customerProfile?.defaultSeatingZone ??
              'indoor',
            params.notes ?? null,
            params.notes !== undefined,
          ],
        );
      }

      const updated = await this.fetchByIdWithClient(client, userId);
      if (!updated) throw new Error('User not found after profile update');
      return updated;
    });
  }

  async adminUpdateUser(
    userId: string,
    params: AdminUpdateUserParams,
  ): Promise<UserDetailDto> {
    return this.database.withTransaction(async (client) => {
      const userSets: string[] = [];
      const userVals: unknown[] = [];

      if (params.fullName !== undefined) {
        userVals.push(params.fullName.trim());
        userSets.push(`full_name = $${userVals.length}`);
      }
      if (params.phone !== undefined) {
        userVals.push(params.phone);
        userSets.push(`phone = $${userVals.length}`);
      }
      if (params.notificationsEnabled !== undefined) {
        userVals.push(params.notificationsEnabled);
        userSets.push(`notifications_enabled = $${userVals.length}`);
      }
      if (params.preferredLanguage !== undefined) {
        userVals.push(params.preferredLanguage);
        userSets.push(`preferred_language = $${userVals.length}`);
      }

      if (userSets.length > 0) {
        userVals.push(userId);
        await client.query(
          `UPDATE public.users SET ${userSets.join(', ')} WHERE id = $${userVals.length}`,
          userVals,
        );
      }

      const empSets: string[] = [];
      const empVals: unknown[] = [];
      if (params.jobTitle !== undefined) {
        empVals.push(params.jobTitle.trim());
        empSets.push(`job_title = $${empVals.length}`);
      }
      if (params.department !== undefined) {
        empVals.push(params.department);
        empSets.push(`department = $${empVals.length}`);
      }
      if (params.kitchenStation !== undefined) {
        empVals.push(params.kitchenStation);
        empSets.push(`kitchen_station = $${empVals.length}`);
      }
      if (params.employmentType !== undefined) {
        empVals.push(params.employmentType);
        empSets.push(`employment_type = $${empVals.length}`);
      }
      if (params.salaryMonthly !== undefined) {
        empVals.push(params.salaryMonthly);
        empSets.push(`salary_monthly = $${empVals.length}`);
      }
      if (params.hourlyRate !== undefined) {
        empVals.push(params.hourlyRate);
        empSets.push(`hourly_rate = $${empVals.length}`);
      }
      if (params.maxWeeklyHours !== undefined) {
        empVals.push(params.maxWeeklyHours);
        empSets.push(`max_weekly_hours = $${empVals.length}`);
      }
      if (params.skills !== undefined) {
        empVals.push(params.skills);
        empSets.push(`skills = $${empVals.length}`);
      }
      if (params.isActive !== undefined) {
        empVals.push(params.isActive);
        empSets.push(`is_active = $${empVals.length}`);
      }

      if (empSets.length > 0) {
        empVals.push(userId);
        await client.query(
          `UPDATE public.employees SET ${empSets.join(', ')} WHERE user_id = $${empVals.length}`,
          empVals,
        );
      }

      const updated = await this.fetchByIdWithClient(client, userId);
      if (!updated) throw new Error('User not found after admin update');
      return updated;
    });
  }

  async updateUserRole(
    userId: string,
    newRole: UserRole,
    employeeDefaults?: {
      employeeCode?: string;
      jobTitle?: string;
      department?: StaffDepartment;
    },
  ): Promise<UserDetailDto> {
    try {
      return await this.database.withTransaction(async (client) => {
        await client.query(`UPDATE public.users SET role = $2 WHERE id = $1`, [
          userId,
          newRole,
        ]);

        const current = await this.fetchByIdWithClient(client, userId);
        if (!current) throw new Error('User not found');

        if (newRole !== 'customer' && !current.employeeProfile) {
          const generatedCode =
            employeeDefaults?.employeeCode?.trim() ||
            `EMP-${userId.replace(/-/g, '').slice(0, 8).toUpperCase()}`;
          const jobTitle =
            employeeDefaults?.jobTitle?.trim() || ROLE_LABELS_AR[newRole];
          const department =
            employeeDefaults?.department ?? ROLE_DEFAULT_DEPARTMENT[newRole];

          await client.query(
            `
              INSERT INTO public.employees (
                user_id,
                employee_code,
                job_title,
                department
              ) VALUES ($1, $2, $3, $4)
            `,
            [userId, generatedCode, jobTitle, department],
          );
        } else if (newRole === 'customer' && !current.customerProfile) {
          await client.query(
            `INSERT INTO public.customer_profiles (user_id) VALUES ($1) ON CONFLICT (user_id) DO NOTHING`,
            [userId],
          );
        }

        const updated = await this.fetchByIdWithClient(client, userId);
        if (!updated) throw new Error('User not found after role change');
        return updated;
      });
    } catch (error) {
      translatePgUniqueConflict(error);
    }
  }

  async updateAccountStatus(
    userId: string,
    status: AccountStatus,
    lockDurationMinutes?: number | null,
  ): Promise<UserDetailDto> {
    if (status === 'active') {
      await this.database.query(
        `
          UPDATE public.users
             SET account_status = 'active',
                 failed_login_attempts = 0,
                 locked_until = NULL
           WHERE id = $1
        `,
        [userId],
      );
    } else if (status === 'locked' && lockDurationMinutes && lockDurationMinutes > 0) {
      await this.database.query(
        `
          UPDATE public.users
             SET account_status = 'locked',
                 locked_until = now() + ($2 * interval '1 minute')
           WHERE id = $1
        `,
        [userId, lockDurationMinutes],
      );
    } else {
      await this.database.query(
        `
          UPDATE public.users
             SET account_status = $2,
                 locked_until = CASE WHEN $2 = 'locked' THEN locked_until ELSE NULL END
           WHERE id = $1
        `,
        [userId, status],
      );
    }

    const updated = await this.findById(userId);
    if (!updated) throw new Error('User not found after status update');
    return updated;
  }
}
