import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type pg from 'pg';
import type {
  AuthenticatedUser,
  EmploymentType,
  StaffDepartment,
  UserRole,
} from '../auth/auth.types.js';
import { DatabaseService } from '../database/database.module.js';
import type {
  CreateEmployeeProfileDto,
  CreateScheduleDto,
  CreateShiftTemplateDto,
  CreateSwapRequestDto,
  ListSchedulesQueryDto,
  ListShiftsQueryDto,
  ListSwapsQueryDto,
  ReplaceAvailabilityDto,
  UpdateEmployeeProfileDto,
} from './staff.schemas.js';
import {
  SCHEDULE_STATUS_LABELS_AR,
  SHIFT_STATUS_LABELS_AR,
  SWAP_STATUS_LABELS_AR,
  type EmployeeAvailabilitySlotDto,
  type ScheduleLifecycleStatus,
  type SchedulePeriodType,
  type ShiftDto,
  type ShiftLifecycleStatus,
  type ShiftSwapRequestDto,
  type ShiftTemplateDto,
  type StaffMemberDto,
  type StaffPeerSummaryDto,
  type StaffScheduleDto,
  type SwapRequestStatus,
} from './staff.types.js';
import type {
  ExistingShiftWindow,
  HistoricalHourlyDemandPoint,
} from './smart-scheduler.engine.js';

export const STAFF_REPOSITORY = Symbol('STAFF_REPOSITORY');

export interface ShiftWindowRuleConfig {
  maxDailyShiftHours: number;
  minRestHoursBetweenShifts: number;
}

export interface CreateShiftPersistenceInput {
  scheduleId: string;
  employeeId: string;
  shiftDate: string;
  startAtIso: string;
  endAtIso: string;
  assignedRole?: UserRole;
  station?: string | null;
  notes?: string | null;
  rules: ShiftWindowRuleConfig;
}

export interface UpdateShiftPersistenceInput {
  shiftId: string;
  employeeId?: string;
  shiftDate?: string;
  startAtIso?: string;
  endAtIso?: string;
  assignedRole?: UserRole;
  station?: string | null;
  status?: ShiftLifecycleStatus;
  notes?: string | null;
  rules: ShiftWindowRuleConfig;
}

export interface StaffRepository {
  listEmployees(): Promise<StaffMemberDto[]>;
  listActivePeers(): Promise<StaffPeerSummaryDto[]>;
  findEmployeeById(employeeId: string): Promise<StaffMemberDto | null>;
  findEmployeeByUserId(userId: string): Promise<StaffMemberDto | null>;
  createEmployeeProfile(dto: CreateEmployeeProfileDto): Promise<StaffMemberDto>;
  updateEmployeeProfile(
    employeeId: string,
    dto: UpdateEmployeeProfileDto,
  ): Promise<StaffMemberDto>;
  listAvailability(employeeId: string): Promise<EmployeeAvailabilitySlotDto[]>;
  replaceAvailability(
    employeeId: string,
    dto: ReplaceAvailabilityDto,
  ): Promise<EmployeeAvailabilitySlotDto[]>;
  listCustomTemplates(): Promise<ShiftTemplateDto[]>;
  saveCustomTemplate(
    actorId: string,
    dto: CreateShiftTemplateDto,
  ): Promise<ShiftTemplateDto>;
  listSchedules(query: ListSchedulesQueryDto): Promise<StaffScheduleDto[]>;
  findScheduleById(scheduleId: string): Promise<StaffScheduleDto | null>;
  createSchedule(
    actorId: string,
    dto: CreateScheduleDto,
  ): Promise<StaffScheduleDto>;
  publishScheduleAtomic(
    actorId: string,
    scheduleId: string,
  ): Promise<{ schedule: StaffScheduleDto; assignedUserIds: string[] }>;
  listShifts(params: {
    actor: AuthenticatedUser;
    query: ListShiftsQueryDto;
  }): Promise<ShiftDto[]>;
  findShiftById(shiftId: string): Promise<ShiftDto | null>;
  createShiftAtomic(input: CreateShiftPersistenceInput): Promise<ShiftDto>;
  updateShiftAtomic(input: UpdateShiftPersistenceInput): Promise<ShiftDto>;
  cancelShiftAtomic(shiftId: string, reason?: string): Promise<ShiftDto>;
  listAllAvailabilities?(): Promise<EmployeeAvailabilitySlotDto[]>;
  listExistingShiftWindows?(
    periodStart: string,
    periodEnd: string,
  ): Promise<ExistingShiftWindow[]>;
  listHistoricalHourlyDemand?(
    timezone: string,
  ): Promise<HistoricalHourlyDemandPoint[]>;
  saveSmartScheduleDraftAtomic?(params: {
    actorId: string;
    title: string;
    periodStart: string;
    periodEnd: string;
    scheduleType: SchedulePeriodType;
    notes?: string | null;
    peakForecastSummary: Record<string, unknown>;
    shifts: {
      employeeId: string;
      shiftDate: string;
      startAtIso: string;
      endAtIso: string;
      assignedRole: UserRole;
      station: string | null;
      expectedWorkloadScore: number;
      notes: string | null;
    }[];
    rules: ShiftWindowRuleConfig;
  }): Promise<{ schedule: StaffScheduleDto; persistedShiftsCount: number }>;
  listSwapRequests(params: {
    actor: AuthenticatedUser;
    query: ListSwapsQueryDto;
  }): Promise<ShiftSwapRequestDto[]>;
  createSwapRequestAtomic(params: {
    actor: AuthenticatedUser;
    dto: CreateSwapRequestDto;
  }): Promise<ShiftSwapRequestDto>;
  respondToSwapAsPeerAtomic(params: {
    actor: AuthenticatedUser;
    swapId: string;
    decision: 'accept' | 'reject';
    note?: string;
  }): Promise<ShiftSwapRequestDto>;
  reviewSwapAsManagerAtomic(params: {
    actor: AuthenticatedUser;
    swapId: string;
    decision: 'approve' | 'reject';
    reviewNotes?: string;
    rules: ShiftWindowRuleConfig;
  }): Promise<ShiftSwapRequestDto>;
  cancelSwapRequestAtomic(params: {
    actor: AuthenticatedUser;
    swapId: string;
  }): Promise<ShiftSwapRequestDto>;
}

interface QueryableClient {
  query<T extends pg.QueryResultRow = pg.QueryResultRow>(
    text: string,
    values?: unknown[],
  ): Promise<pg.QueryResult<T>>;
}

function toIso(v: Date | string | null | undefined): string | null {
  if (!v) return null;
  return v instanceof Date ? v.toISOString() : new Date(v).toISOString();
}

function toDateStr(v: Date | string): string {
  if (v instanceof Date) {
    const y = v.getFullYear();
    const m = String(v.getMonth() + 1).padStart(2, '0');
    const d = String(v.getDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
  }
  return String(v).slice(0, 10);
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

const EMPLOYEE_SELECT_SQL = `
  SELECT
    e.id AS employee_id,
    e.user_id,
    u.full_name,
    u.email,
    u.role,
    u.account_status,
    e.employee_code,
    e.job_title,
    e.department,
    e.kitchen_station,
    e.employment_type,
    e.max_weekly_hours,
    e.skills,
    e.hire_date,
    e.is_active,
    (SELECT COUNT(*)::int FROM public.employee_availability ea WHERE ea.employee_id = e.id) AS avail_cnt
  FROM public.employees e
  JOIN public.users u ON u.id = e.user_id
`;

interface EmployeeJoinedRow extends pg.QueryResultRow {
  employee_id: string;
  user_id: string;
  full_name: string;
  email: string;
  role: UserRole;
  account_status: string;
  employee_code: string;
  job_title: string;
  department: StaffDepartment;
  kitchen_station: string | null;
  employment_type: EmploymentType;
  max_weekly_hours: string | number;
  skills: string[] | null;
  hire_date: Date | string;
  is_active: boolean;
  avail_cnt: number;
}

function mapEmployeeRow(r: EmployeeJoinedRow): StaffMemberDto {
  return {
    employeeId: r.employee_id,
    userId: r.user_id,
    fullName: r.full_name,
    email: r.email,
    role: r.role,
    accountStatus: r.account_status,
    employeeCode: r.employee_code,
    jobTitle: r.job_title,
    department: r.department,
    kitchenStation: r.kitchen_station,
    employmentType: r.employment_type,
    maxWeeklyHours: Number(r.max_weekly_hours),
    skills: r.skills ?? [],
    hireDate: toDateStr(r.hire_date),
    isActive: Boolean(r.is_active),
    availabilitySlotsCount: Number(r.avail_cnt ?? 0),
  };
}

const SHIFT_SELECT_SQL = `
  SELECT
    s.id,
    s.schedule_id,
    sc.title AS schedule_title,
    sc.status AS schedule_status,
    s.employee_id,
    e.user_id AS employee_user_id,
    u.full_name AS employee_name,
    e.employee_code,
    e.department,
    s.shift_date,
    s.start_at,
    s.end_at,
    s.assigned_role,
    s.station,
    s.expected_workload_score,
    s.status,
    s.notes,
    s.created_at
  FROM public.shifts s
  JOIN public.staff_schedules sc ON sc.id = s.schedule_id
  JOIN public.employees e ON e.id = s.employee_id
  JOIN public.users u ON u.id = e.user_id
`;

interface ShiftJoinedRow extends pg.QueryResultRow {
  id: string;
  schedule_id: string;
  schedule_title: string;
  schedule_status: ScheduleLifecycleStatus;
  employee_id: string;
  employee_user_id: string;
  employee_name: string;
  employee_code: string;
  department: StaffDepartment;
  shift_date: Date | string;
  start_at: Date | string;
  end_at: Date | string;
  assigned_role: UserRole;
  station: string | null;
  expected_workload_score: string | number | null;
  status: ShiftLifecycleStatus;
  notes: string | null;
  created_at: Date | string;
}

function mapShiftRow(r: ShiftJoinedRow): ShiftDto {
  const startIso = toIso(r.start_at) ?? new Date().toISOString();
  const endIso = toIso(r.end_at) ?? startIso;
  const durationHours = round2(
    Math.max(0, (Date.parse(endIso) - Date.parse(startIso)) / 3_600_000),
  );
  return {
    id: r.id,
    scheduleId: r.schedule_id,
    scheduleTitle: r.schedule_title,
    scheduleStatus: r.schedule_status,
    employeeId: r.employee_id,
    employeeUserId: r.employee_user_id,
    employeeName: r.employee_name,
    employeeCode: r.employee_code,
    department: r.department,
    shiftDate: toDateStr(r.shift_date),
    startAt: startIso,
    endAt: endIso,
    durationHours,
    assignedRole: r.assigned_role,
    station: r.station,
    expectedWorkloadScore:
      r.expected_workload_score !== null &&
      r.expected_workload_score !== undefined
        ? Number(r.expected_workload_score)
        : null,
    status: r.status,
    statusLabelAr: SHIFT_STATUS_LABELS_AR[r.status] ?? r.status,
    notes: r.notes,
    createdAt: toIso(r.created_at) ?? new Date().toISOString(),
  };
}

const SWAP_SELECT_SQL = `
  SELECT
    sw.id,
    sw.requester_shift_id,
    rs.shift_date AS requester_shift_date,
    rs.start_at AS requester_shift_start_at,
    rs.end_at AS requester_shift_end_at,
    sw.requester_employee_id,
    re.user_id AS requester_user_id,
    ru.full_name AS requester_name,
    sw.target_employee_id,
    te.user_id AS target_user_id,
    tu.full_name AS target_name,
    sw.target_shift_id,
    ts.start_at AS target_shift_start_at,
    ts.end_at AS target_shift_end_at,
    sw.reason,
    sw.status,
    sw.peer_responded_at,
    sw.reviewed_by,
    rev.full_name AS reviewer_name,
    sw.reviewed_at,
    sw.review_notes,
    sw.created_at
  FROM public.shift_swap_requests sw
  JOIN public.shifts rs ON rs.id = sw.requester_shift_id
  JOIN public.employees re ON re.id = sw.requester_employee_id
  JOIN public.users ru ON ru.id = re.user_id
  JOIN public.employees te ON te.id = sw.target_employee_id
  JOIN public.users tu ON tu.id = te.user_id
  LEFT JOIN public.shifts ts ON ts.id = sw.target_shift_id
  LEFT JOIN public.users rev ON rev.id = sw.reviewed_by
`;

interface SwapJoinedRow extends pg.QueryResultRow {
  id: string;
  requester_shift_id: string;
  requester_shift_date: Date | string;
  requester_shift_start_at: Date | string;
  requester_shift_end_at: Date | string;
  requester_employee_id: string;
  requester_user_id: string;
  requester_name: string;
  target_employee_id: string;
  target_user_id: string;
  target_name: string;
  target_shift_id: string | null;
  target_shift_start_at: Date | string | null;
  target_shift_end_at: Date | string | null;
  reason: string;
  status: SwapRequestStatus;
  peer_responded_at: Date | string | null;
  reviewed_by: string | null;
  reviewer_name: string | null;
  reviewed_at: Date | string | null;
  review_notes: string | null;
  created_at: Date | string;
}

function mapSwapRow(r: SwapJoinedRow): ShiftSwapRequestDto {
  return {
    id: r.id,
    requesterShiftId: r.requester_shift_id,
    requesterShiftDate: toDateStr(r.requester_shift_date),
    requesterShiftStartAt: toIso(r.requester_shift_start_at) ?? '',
    requesterShiftEndAt: toIso(r.requester_shift_end_at) ?? '',
    requesterEmployeeId: r.requester_employee_id,
    requesterUserId: r.requester_user_id,
    requesterName: r.requester_name,
    targetEmployeeId: r.target_employee_id,
    targetUserId: r.target_user_id,
    targetName: r.target_name,
    targetShiftId: r.target_shift_id,
    targetShiftStartAt: toIso(r.target_shift_start_at),
    targetShiftEndAt: toIso(r.target_shift_end_at),
    reason: r.reason,
    status: r.status,
    statusLabelAr: SWAP_STATUS_LABELS_AR[r.status] ?? r.status,
    peerRespondedAt: toIso(r.peer_responded_at),
    reviewedBy: r.reviewed_by,
    reviewerName: r.reviewer_name,
    reviewedAt: toIso(r.reviewed_at),
    reviewNotes: r.review_notes,
    createdAt: toIso(r.created_at) ?? new Date().toISOString(),
  };
}

@Injectable()
export class PgStaffRepository implements StaffRepository {
  constructor(private readonly database: DatabaseService) {}

  private async fetchEmployeeWithClient(
    client: QueryableClient,
    employeeId: string,
  ): Promise<StaffMemberDto | null> {
    const res = await client.query<EmployeeJoinedRow>(
      `${EMPLOYEE_SELECT_SQL} WHERE e.id = $1 LIMIT 1`,
      [employeeId],
    );
    return res.rows[0] ? mapEmployeeRow(res.rows[0]) : null;
  }

  private async fetchShiftWithClient(
    client: QueryableClient,
    shiftId: string,
  ): Promise<ShiftDto | null> {
    const res = await client.query<ShiftJoinedRow>(
      `${SHIFT_SELECT_SQL} WHERE s.id = $1 LIMIT 1`,
      [shiftId],
    );
    return res.rows[0] ? mapShiftRow(res.rows[0]) : null;
  }

  private async fetchSwapWithClient(
    client: QueryableClient,
    swapId: string,
  ): Promise<ShiftSwapRequestDto | null> {
    const res = await client.query<SwapJoinedRow>(
      `${SWAP_SELECT_SQL} WHERE sw.id = $1 LIMIT 1`,
      [swapId],
    );
    return res.rows[0] ? mapSwapRow(res.rows[0]) : null;
  }

  /**
   * التحقق الذري الكامل لتعيين وردية لموظف داخل معاملة مقفلة:
   * - منع تعيين موظف غير فعّال.
   * - منع التداخل الزمني (مع دعم قيد GiST في PostgreSQL).
   * - التحقق من الحد اليومي لساعات الوردية والحد الأسبوعي لساعات العمل للموظف.
   * - التحقق من الحد الأدنى لفترة الراحة بين الورديات.
   */
  private async assertShiftAssignmentValidTx(
    client: QueryableClient,
    params: {
      employeeId: string;
      startAtIso: string;
      endAtIso: string;
      excludeShiftIds?: string[];
      rules: ShiftWindowRuleConfig;
    },
  ): Promise<{ userRole: UserRole; userId: string }> {
    await client.query(`SELECT pg_advisory_xact_lock(hashtext($1))`, [
      `shift_emp:${params.employeeId}`,
    ]);

    const empRes = await client.query<{
      id: string;
      user_id: string;
      is_active: boolean;
      max_weekly_hours: string | number;
      role: UserRole;
      account_status: string;
    }>(
      `
        SELECT e.id, e.user_id, e.is_active, e.max_weekly_hours, u.role, u.account_status
        FROM public.employees e
        JOIN public.users u ON u.id = e.user_id
        WHERE e.id = $1
        FOR UPDATE OF e
      `,
      [params.employeeId],
    );

    const emp = empRes.rows[0];
    if (!emp) {
      throw new NotFoundException({
        statusCode: 404,
        errorCode: 'EMPLOYEE_NOT_FOUND',
        message: 'ملف الموظف المحدد غير موجود',
      });
    }

    if (!emp.is_active || emp.account_status !== 'active') {
      throw new ConflictException({
        statusCode: 409,
        errorCode: 'EMPLOYEE_INACTIVE',
        message: 'لا يمكن تعيين وردية لموظف غير فعّال أو حسابه غير نشط',
      });
    }

    const startMs = Date.parse(params.startAtIso);
    const endMs = Date.parse(params.endAtIso);
    const shiftHours = (endMs - startMs) / 3_600_000;

    if (!Number.isFinite(shiftHours) || shiftHours <= 0) {
      throw new BadRequestException({
        statusCode: 400,
        errorCode: 'INVALID_SHIFT_WINDOW',
        message: 'وقت انتهاء الوردية يجب أن يكون بعد وقت بدايتها',
      });
    }

    if (shiftHours > params.rules.maxDailyShiftHours) {
      throw new BadRequestException({
        statusCode: 400,
        errorCode: 'SHIFT_EXCEEDS_MAX_DAILY_HOURS',
        message: `مدة الوردية (${round2(shiftHours)} ساعة) تتجاوز الحد اليومي المسموح (${params.rules.maxDailyShiftHours} ساعة)`,
      });
    }

    const excludeIds = params.excludeShiftIds ?? [];

    // 1. فحص التداخل الصريح
    const overlapRes = await client.query<{ id: string }>(
      `
        SELECT id
        FROM public.shifts
        WHERE employee_id = $1
          AND status IN ('scheduled', 'confirmed', 'in_progress')
          AND NOT (id = ANY($2::uuid[]))
          AND tstzrange(start_at, end_at, '[)') && tstzrange($3::timestamptz, $4::timestamptz, '[)')
        LIMIT 1
      `,
      [params.employeeId, excludeIds, params.startAtIso, params.endAtIso],
    );
    if (overlapRes.rows[0]) {
      throw new ConflictException({
        statusCode: 409,
        errorCode: 'SHIFT_OVERLAP_CONFLICT',
        message: 'يوجد تداخل زمني مع وردية أخرى مجدولة لهذا الموظف',
      });
    }

    // 2. فحص الحد الأسبوعي للساعات
    const weeklyRes = await client.query<{ scheduled_hours: string | number }>(
      `
        SELECT COALESCE(SUM(EXTRACT(EPOCH FROM (end_at - start_at)) / 3600.0), 0)::numeric(10,2) AS scheduled_hours
        FROM public.shifts
        WHERE employee_id = $1
          AND status IN ('scheduled', 'confirmed', 'in_progress', 'completed')
          AND NOT (id = ANY($2::uuid[]))
          AND date_trunc('week', start_at) = date_trunc('week', $3::timestamptz)
      `,
      [params.employeeId, excludeIds, params.startAtIso],
    );
    const currentWeeklyHours = Number(weeklyRes.rows[0]?.scheduled_hours ?? 0);
    const maxWeekly = Number(emp.max_weekly_hours);
    if (currentWeeklyHours + shiftHours > maxWeekly + 0.01) {
      throw new ConflictException({
        statusCode: 409,
        errorCode: 'WEEKLY_HOURS_LIMIT_EXCEEDED',
        message: `تعيين هذه الوردية (${round2(shiftHours)} س) سيتجاوز الحد الأسبوعي للموظف (${maxWeekly} س؛ المجدول حالياً ${round2(currentWeeklyHours)} س)`,
      });
    }

    // 3. فحص فترة الراحة الدنيا بين الورديات المتجاورة
    if (params.rules.minRestHoursBetweenShifts > 0) {
      const restRes = await client.query<{ id: string }>(
        `
          SELECT id
          FROM public.shifts
          WHERE employee_id = $1
            AND status IN ('scheduled', 'confirmed', 'in_progress')
            AND NOT (id = ANY($2::uuid[]))
            AND (
              (end_at <= $3::timestamptz AND EXTRACT(EPOCH FROM ($3::timestamptz - end_at)) / 3600.0 < $5)
              OR
              (start_at >= $4::timestamptz AND EXTRACT(EPOCH FROM (start_at - $4::timestamptz)) / 3600.0 < $5)
            )
          LIMIT 1
        `,
        [
          params.employeeId,
          excludeIds,
          params.startAtIso,
          params.endAtIso,
          params.rules.minRestHoursBetweenShifts,
        ],
      );
      if (restRes.rows[0]) {
        throw new ConflictException({
          statusCode: 409,
          errorCode: 'INSUFFICIENT_REST_BETWEEN_SHIFTS',
          message: `يجب ترك فترة راحة لا تقل عن ${params.rules.minRestHoursBetweenShifts} ساعات بين الورديات المتتالية للموظف`,
        });
      }
    }

    return { userRole: emp.role, userId: emp.user_id };
  }

  async listEmployees(): Promise<StaffMemberDto[]> {
    const res = await this.database.query<EmployeeJoinedRow>(
      `${EMPLOYEE_SELECT_SQL} ORDER BY e.is_active DESC, e.department ASC, u.full_name ASC`,
    );
    return res.rows.map(mapEmployeeRow);
  }

  async listActivePeers(): Promise<StaffPeerSummaryDto[]> {
    const res = await this.database.query<{
      employee_id: string;
      user_id: string;
      full_name: string;
      role: UserRole;
      department: StaffDepartment;
      job_title: string;
      kitchen_station: string | null;
    }>(`
      SELECT
        e.id AS employee_id,
        e.user_id,
        u.full_name,
        u.role,
        e.department,
        e.job_title,
        e.kitchen_station
      FROM public.employees e
      JOIN public.users u ON u.id = e.user_id
      WHERE e.is_active = true
        AND u.account_status = 'active'
      ORDER BY e.department ASC, u.full_name ASC
    `);

    return res.rows.map((r) => ({
      employeeId: r.employee_id,
      userId: r.user_id,
      fullName: r.full_name,
      role: r.role,
      department: r.department,
      jobTitle: r.job_title,
      kitchenStation: r.kitchen_station,
    }));
  }

  async findEmployeeById(employeeId: string): Promise<StaffMemberDto | null> {
    return this.fetchEmployeeWithClient(this.database, employeeId);
  }

  async findEmployeeByUserId(userId: string): Promise<StaffMemberDto | null> {
    const res = await this.database.query<EmployeeJoinedRow>(
      `${EMPLOYEE_SELECT_SQL} WHERE e.user_id = $1 LIMIT 1`,
      [userId],
    );
    return res.rows[0] ? mapEmployeeRow(res.rows[0]) : null;
  }

  async createEmployeeProfile(
    dto: CreateEmployeeProfileDto,
  ): Promise<StaffMemberDto> {
    try {
      return await this.database.withTransaction(async (client) => {
        const userRes = await client.query<{ id: string; role: UserRole }>(
          `SELECT id, role FROM public.users WHERE id = $1 LIMIT 1`,
          [dto.userId],
        );
        if (!userRes.rows[0]) {
          throw new NotFoundException({
            statusCode: 404,
            errorCode: 'USER_NOT_FOUND',
            message: 'حساب المستخدم المطلوب ربطه بملف موظف غير موجود',
          });
        }
        if (userRes.rows[0].role === 'customer') {
          throw new BadRequestException({
            statusCode: 400,
            errorCode: 'CUSTOMER_CANNOT_BE_STAFF',
            message:
              'لا يمكن إنشاء ملف موظف لحساب بدور زبون؛ يرجى ترقية الدور أولاً من إدارة المستخدمين',
          });
        }

        const ins = await client.query<{ id: string }>(
          `
            INSERT INTO public.employees (
              user_id,
              employee_code,
              job_title,
              department,
              kitchen_station,
              employment_type,
              max_weekly_hours,
              skills,
              hire_date,
              is_active
            ) VALUES ($1, $2, $3, $4::public.staff_department, $5, $6::public.employment_type, $7, $8, COALESCE($9::date, CURRENT_DATE), true)
            RETURNING id
          `,
          [
            dto.userId,
            dto.employeeCode.trim().toUpperCase(),
            dto.jobTitle.trim(),
            dto.department,
            dto.kitchenStation?.trim() || null,
            dto.employmentType,
            dto.maxWeeklyHours,
            dto.skills,
            dto.hireDate ?? null,
          ],
        );

        const created = await this.fetchEmployeeWithClient(
          client,
          ins.rows[0].id,
        );
        if (!created) throw new Error('Failed to load created employee profile');
        return created;
      });
    } catch (err) {
      const pgErr = err as { code?: string; constraint?: string };
      if (pgErr.code === '23505') {
        throw new ConflictException({
          statusCode: 409,
          errorCode: 'EMPLOYEE_PROFILE_CONFLICT',
          message:
            pgErr.constraint?.includes('employee_code')
              ? 'الرقم الوظيفي مستخدم مسبقاً لموظف آخر'
              : 'هذا الحساب مرتبط بالفعل بملف موظف موجود',
        });
      }
      throw err;
    }
  }

  async updateEmployeeProfile(
    employeeId: string,
    dto: UpdateEmployeeProfileDto,
  ): Promise<StaffMemberDto> {
    const sets: string[] = [];
    const values: unknown[] = [];

    if (dto.jobTitle !== undefined) {
      values.push(dto.jobTitle.trim());
      sets.push(`job_title = $${values.length}`);
    }
    if (dto.department !== undefined) {
      values.push(dto.department);
      sets.push(`department = $${values.length}::public.staff_department`);
    }
    if (dto.kitchenStation !== undefined) {
      values.push(dto.kitchenStation?.trim() || null);
      sets.push(`kitchen_station = $${values.length}`);
    }
    if (dto.employmentType !== undefined) {
      values.push(dto.employmentType);
      sets.push(`employment_type = $${values.length}::public.employment_type`);
    }
    if (dto.maxWeeklyHours !== undefined) {
      values.push(dto.maxWeeklyHours);
      sets.push(`max_weekly_hours = $${values.length}`);
    }
    if (dto.skills !== undefined) {
      values.push(dto.skills);
      sets.push(`skills = $${values.length}`);
    }
    if (dto.isActive !== undefined) {
      values.push(dto.isActive);
      sets.push(`is_active = $${values.length}`);
    }

    values.push(employeeId);
    const res = await this.database.query<{ id: string }>(
      `UPDATE public.employees SET ${sets.join(', ')} WHERE id = $${values.length} RETURNING id`,
      values,
    );
    if (!res.rows[0]) {
      throw new NotFoundException({
        statusCode: 404,
        errorCode: 'EMPLOYEE_NOT_FOUND',
        message: 'ملف الموظف المطلوب تعديله غير موجود',
      });
    }

    const updated = await this.fetchEmployeeWithClient(
      this.database,
      employeeId,
    );
    if (!updated) throw new NotFoundException('EMPLOYEE_NOT_FOUND');
    return updated;
  }

  async listAvailability(
    employeeId: string,
  ): Promise<EmployeeAvailabilitySlotDto[]> {
    const res = await this.database.query<{
      id: string;
      employee_id: string;
      day_of_week: number | null;
      specific_date: Date | string | null;
      start_time: string;
      end_time: string;
      is_available: boolean;
      preference_weight: number;
      notes: string | null;
    }>(
      `
        SELECT
          id,
          employee_id,
          day_of_week,
          specific_date,
          start_time::text AS start_time,
          end_time::text AS end_time,
          is_available,
          preference_weight,
          notes
        FROM public.employee_availability
        WHERE employee_id = $1
        ORDER BY day_of_week ASC NULLS LAST, specific_date ASC NULLS LAST, start_time ASC
      `,
      [employeeId],
    );

    return res.rows.map((r) => ({
      id: r.id,
      employeeId: r.employee_id,
      dayOfWeek: r.day_of_week === null ? null : Number(r.day_of_week),
      specificDate: r.specific_date ? toDateStr(r.specific_date) : null,
      startTime: r.start_time.slice(0, 5),
      endTime: r.end_time.slice(0, 5),
      isAvailable: Boolean(r.is_available),
      preferenceWeight: Number(r.preference_weight),
      notes: r.notes,
    }));
  }

  async replaceAvailability(
    employeeId: string,
    dto: ReplaceAvailabilityDto,
  ): Promise<EmployeeAvailabilitySlotDto[]> {
    return this.database.withTransaction(async (client) => {
      const empCheck = await client.query<{ id: string }>(
        `SELECT id FROM public.employees WHERE id = $1 FOR UPDATE`,
        [employeeId],
      );
      if (!empCheck.rows[0]) {
        throw new NotFoundException({
          statusCode: 404,
          errorCode: 'EMPLOYEE_NOT_FOUND',
          message: 'ملف الموظف غير موجود',
        });
      }

      for (const slot of dto.slots) {
        if (slot.endTime <= slot.startTime) {
          throw new BadRequestException({
            statusCode: 400,
            errorCode: 'INVALID_AVAILABILITY_WINDOW',
            message: 'وقت نهاية التوفر يجب أن يكون بعد وقت البداية',
          });
        }
      }

      await client.query(
        `DELETE FROM public.employee_availability WHERE employee_id = $1`,
        [employeeId],
      );

      for (const slot of dto.slots) {
        await client.query(
          `
            INSERT INTO public.employee_availability (
              employee_id,
              day_of_week,
              specific_date,
              start_time,
              end_time,
              is_available,
              preference_weight,
              notes
            ) VALUES ($1, $2, $3::date, $4::time, $5::time, $6, $7, $8)
          `,
          [
            employeeId,
            slot.dayOfWeek ?? null,
            slot.specificDate || null,
            slot.startTime,
            slot.endTime,
            slot.isAvailable,
            slot.preferenceWeight ?? 3,
            slot.notes?.trim() || null,
          ],
        );
      }

      const res = await client.query<{
        id: string;
        employee_id: string;
        day_of_week: number | null;
        specific_date: Date | string | null;
        start_time: string;
        end_time: string;
        is_available: boolean;
        preference_weight: number;
        notes: string | null;
      }>(
        `
          SELECT
            id,
            employee_id,
            day_of_week,
            specific_date,
            start_time::text AS start_time,
            end_time::text AS end_time,
            is_available,
            preference_weight,
            notes
          FROM public.employee_availability
          WHERE employee_id = $1
          ORDER BY day_of_week ASC NULLS LAST, specific_date ASC NULLS LAST, start_time ASC
        `,
        [employeeId],
      );

      return res.rows.map((r) => ({
        id: r.id,
        employeeId: r.employee_id,
        dayOfWeek: r.day_of_week === null ? null : Number(r.day_of_week),
        specificDate: r.specific_date ? toDateStr(r.specific_date) : null,
        startTime: r.start_time.slice(0, 5),
        endTime: r.end_time.slice(0, 5),
        isAvailable: Boolean(r.is_available),
        preferenceWeight: Number(r.preference_weight),
        notes: r.notes,
      }));
    });
  }

  async listCustomTemplates(): Promise<ShiftTemplateDto[]> {
    const res = await this.database.query<{
      id: string;
      output_payload: Partial<ShiftTemplateDto> | null;
    }>(`
      SELECT id, output_payload
      FROM public.ai_workflow_logs
      WHERE feature_key = 'staff_shift_template'
        AND succeeded = true
      ORDER BY created_at DESC
      LIMIT 30
    `);

    return res.rows
      .map((r) => {
        const p = r.output_payload;
        if (!p || !p.nameAr || !p.startTime || !p.endTime || !p.department || !p.defaultRole) {
          return null;
        }
        return {
          id: r.id,
          nameAr: p.nameAr,
          startTime: p.startTime,
          endTime: p.endTime,
          crossesMidnight: Boolean(p.crossesMidnight),
          department: p.department,
          defaultRole: p.defaultRole,
          station: p.station ?? null,
          isBuiltIn: false,
        };
      })
      .filter((t): t is ShiftTemplateDto => t !== null);
  }

  async saveCustomTemplate(
    actorId: string,
    dto: CreateShiftTemplateDto,
  ): Promise<ShiftTemplateDto> {
    const payload = {
      nameAr: dto.nameAr.trim(),
      startTime: dto.startTime,
      endTime: dto.endTime,
      crossesMidnight: Boolean(dto.crossesMidnight),
      department: dto.department,
      defaultRole: dto.defaultRole,
      station: dto.station?.trim() || null,
    };

    const res = await this.database.query<{ id: string }>(
      `
        INSERT INTO public.ai_workflow_logs (
          workflow_name,
          feature_key,
          decision_source,
          fallback_used,
          input_summary,
          output_payload,
          succeeded,
          triggered_by
        ) VALUES (
          'staff_shift_template',
          'staff_shift_template',
          'statistical_rule',
          false,
          $1::jsonb,
          $2::jsonb,
          true,
          $3
        )
        RETURNING id
      `,
      [JSON.stringify({ action: 'create_template' }), JSON.stringify(payload), actorId],
    );

    return {
      id: res.rows[0].id,
      ...payload,
      isBuiltIn: false,
    };
  }

  async listSchedules(
    query: ListSchedulesQueryDto,
  ): Promise<StaffScheduleDto[]> {
    const conditions: string[] = [];
    const values: unknown[] = [];

    if (query.status) {
      values.push(query.status);
      conditions.push(`sc.status = $${values.length}::public.schedule_lifecycle_status`);
    }
    if (query.scheduleType) {
      values.push(query.scheduleType);
      conditions.push(`sc.schedule_type = $${values.length}::public.schedule_period_type`);
    }

    const whereSql =
      conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';

    const res = await this.database.query<{
      id: string;
      title: string;
      period_start: Date | string;
      period_end: Date | string;
      schedule_type: SchedulePeriodType;
      status: ScheduleLifecycleStatus;
      generated_by_ai: boolean;
      peak_forecast_summary: Record<string, unknown> | null;
      notes: string | null;
      published_at: Date | string | null;
      created_at: Date | string;
      shifts_cnt: number;
      total_hours: string | number;
    }>(
      `
        SELECT
          sc.id,
          sc.title,
          sc.period_start,
          sc.period_end,
          sc.schedule_type,
          sc.status,
          sc.generated_by_ai,
          sc.peak_forecast_summary,
          sc.notes,
          sc.published_at,
          sc.created_at,
          COUNT(s.id) FILTER (WHERE s.status <> 'cancelled')::int AS shifts_cnt,
          COALESCE(SUM(CASE WHEN s.status <> 'cancelled' THEN EXTRACT(EPOCH FROM (s.end_at - s.start_at)) / 3600.0 ELSE 0 END), 0)::numeric(10,2) AS total_hours
        FROM public.staff_schedules sc
        LEFT JOIN public.shifts s ON s.schedule_id = sc.id
        ${whereSql}
        GROUP BY sc.id
        ORDER BY sc.period_start DESC, sc.created_at DESC
        LIMIT 60
      `,
      values,
    );

    return res.rows.map((r) => ({
      id: r.id,
      title: r.title,
      periodStart: toDateStr(r.period_start),
      periodEnd: toDateStr(r.period_end),
      scheduleType: r.schedule_type,
      status: r.status,
      statusLabelAr: SCHEDULE_STATUS_LABELS_AR[r.status] ?? r.status,
      generatedByAi: Boolean(r.generated_by_ai),
      peakForecastSummary: r.peak_forecast_summary ?? {},
      notes: r.notes,
      shiftsCount: Number(r.shifts_cnt ?? 0),
      totalScheduledHours: round2(Number(r.total_hours ?? 0)),
      publishedAt: toIso(r.published_at),
      createdAt: toIso(r.created_at) ?? new Date().toISOString(),
    }));
  }

  async findScheduleById(scheduleId: string): Promise<StaffScheduleDto | null> {
    const all = await this.database.query<{
      id: string;
      title: string;
      period_start: Date | string;
      period_end: Date | string;
      schedule_type: SchedulePeriodType;
      status: ScheduleLifecycleStatus;
      generated_by_ai: boolean;
      peak_forecast_summary: Record<string, unknown> | null;
      notes: string | null;
      published_at: Date | string | null;
      created_at: Date | string;
      shifts_cnt: number;
      total_hours: string | number;
    }>(
      `
        SELECT
          sc.id,
          sc.title,
          sc.period_start,
          sc.period_end,
          sc.schedule_type,
          sc.status,
          sc.generated_by_ai,
          sc.peak_forecast_summary,
          sc.notes,
          sc.published_at,
          sc.created_at,
          COUNT(s.id) FILTER (WHERE s.status <> 'cancelled')::int AS shifts_cnt,
          COALESCE(SUM(CASE WHEN s.status <> 'cancelled' THEN EXTRACT(EPOCH FROM (s.end_at - s.start_at)) / 3600.0 ELSE 0 END), 0)::numeric(10,2) AS total_hours
        FROM public.staff_schedules sc
        LEFT JOIN public.shifts s ON s.schedule_id = sc.id
        WHERE sc.id = $1
        GROUP BY sc.id
      `,
      [scheduleId],
    );
    const r = all.rows[0];
    if (!r) return null;
    return {
      id: r.id,
      title: r.title,
      periodStart: toDateStr(r.period_start),
      periodEnd: toDateStr(r.period_end),
      scheduleType: r.schedule_type,
      status: r.status,
      statusLabelAr: SCHEDULE_STATUS_LABELS_AR[r.status] ?? r.status,
      generatedByAi: Boolean(r.generated_by_ai),
      peakForecastSummary: r.peak_forecast_summary ?? {},
      notes: r.notes,
      shiftsCount: Number(r.shifts_cnt ?? 0),
      totalScheduledHours: round2(Number(r.total_hours ?? 0)),
      publishedAt: toIso(r.published_at),
      createdAt: toIso(r.created_at) ?? new Date().toISOString(),
    };
  }

  async createSchedule(
    actorId: string,
    dto: CreateScheduleDto,
  ): Promise<StaffScheduleDto> {
    if (dto.periodEnd < dto.periodStart) {
      throw new BadRequestException({
        statusCode: 400,
        errorCode: 'INVALID_SCHEDULE_PERIOD',
        message: 'تاريخ نهاية الجدول يجب أن يكون مساوياً أو بعد تاريخ البداية',
      });
    }

    const res = await this.database.query<{ id: string }>(
      `
        INSERT INTO public.staff_schedules (
          title,
          period_start,
          period_end,
          schedule_type,
          status,
          notes,
          created_by
        ) VALUES ($1, $2::date, $3::date, $4::public.schedule_period_type, 'draft', $5, $6)
        RETURNING id
      `,
      [
        dto.title.trim(),
        dto.periodStart,
        dto.periodEnd,
        dto.scheduleType,
        dto.notes?.trim() || null,
        actorId,
      ],
    );

    const created = await this.findScheduleById(res.rows[0].id);
    if (!created) throw new Error('Failed to load created schedule');
    return created;
  }

  async publishScheduleAtomic(
    actorId: string,
    scheduleId: string,
  ): Promise<{ schedule: StaffScheduleDto; assignedUserIds: string[] }> {
    return this.database.withTransaction(async (client) => {
      const check = await client.query<{ id: string; status: string }>(
        `SELECT id, status FROM public.staff_schedules WHERE id = $1 FOR UPDATE`,
        [scheduleId],
      );
      if (!check.rows[0]) {
        throw new NotFoundException({
          statusCode: 404,
          errorCode: 'SCHEDULE_NOT_FOUND',
          message: 'جدول الورديات المطلوب نشره غير موجود',
        });
      }

      await client.query(
        `
          UPDATE public.staff_schedules
             SET status = 'published',
                 approved_by = $2,
                 published_at = COALESCE(published_at, clock_timestamp())
           WHERE id = $1
        `,
        [scheduleId, actorId],
      );

      const usersRes = await client.query<{ user_id: string }>(
        `
          SELECT DISTINCT e.user_id
          FROM public.shifts s
          JOIN public.employees e ON e.id = s.employee_id
          WHERE s.schedule_id = $1
            AND s.status IN ('scheduled', 'confirmed')
        `,
        [scheduleId],
      );

      const scheduleRes = await client.query<{
        id: string;
        title: string;
        period_start: Date | string;
        period_end: Date | string;
        schedule_type: SchedulePeriodType;
        status: ScheduleLifecycleStatus;
        notes: string | null;
        published_at: Date | string | null;
        created_at: Date | string;
        shifts_cnt: number;
        total_hours: string | number;
      }>(
        `
          SELECT
            sc.id,
            sc.title,
            sc.period_start,
            sc.period_end,
            sc.schedule_type,
            sc.status,
            sc.notes,
            sc.published_at,
            sc.created_at,
            COUNT(s.id) FILTER (WHERE s.status <> 'cancelled')::int AS shifts_cnt,
            COALESCE(SUM(CASE WHEN s.status <> 'cancelled' THEN EXTRACT(EPOCH FROM (s.end_at - s.start_at)) / 3600.0 ELSE 0 END), 0)::numeric(10,2) AS total_hours
          FROM public.staff_schedules sc
          LEFT JOIN public.shifts s ON s.schedule_id = sc.id
          WHERE sc.id = $1
          GROUP BY sc.id
        `,
        [scheduleId],
      );

      const r = scheduleRes.rows[0];
      return {
        schedule: {
          id: r.id,
          title: r.title,
          periodStart: toDateStr(r.period_start),
          periodEnd: toDateStr(r.period_end),
          scheduleType: r.schedule_type,
          status: r.status,
          statusLabelAr: SCHEDULE_STATUS_LABELS_AR[r.status] ?? r.status,
          notes: r.notes,
          shiftsCount: Number(r.shifts_cnt ?? 0),
          totalScheduledHours: round2(Number(r.total_hours ?? 0)),
          publishedAt: toIso(r.published_at),
          createdAt: toIso(r.created_at) ?? new Date().toISOString(),
        },
        assignedUserIds: usersRes.rows.map((u) => u.user_id),
      };
    });
  }

  async listShifts(params: {
    actor: AuthenticatedUser;
    query: ListShiftsQueryDto;
  }): Promise<ShiftDto[]> {
    const isManager =
      params.actor.role === 'manager' || params.actor.role === 'owner';
    const conditions: string[] = [];
    const values: unknown[] = [];

    if (!isManager) {
      values.push(params.actor.id);
      conditions.push(`e.user_id = $${values.length}`);
    } else if (params.query.employeeId) {
      values.push(params.query.employeeId);
      conditions.push(`s.employee_id = $${values.length}`);
    }

    if (params.query.scheduleId) {
      values.push(params.query.scheduleId);
      conditions.push(`s.schedule_id = $${values.length}`);
    }
    if (params.query.department) {
      values.push(params.query.department);
      conditions.push(
        `e.department = $${values.length}::public.staff_department`,
      );
    }
    if (params.query.status) {
      values.push(params.query.status);
      conditions.push(
        `s.status = $${values.length}::public.shift_lifecycle_status`,
      );
    }
    if (params.query.startDate) {
      values.push(params.query.startDate);
      conditions.push(`s.shift_date >= $${values.length}::date`);
    }
    if (params.query.endDate) {
      values.push(params.query.endDate);
      conditions.push(`s.shift_date <= $${values.length}::date`);
    }

    const whereSql =
      conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';

    const res = await this.database.query<ShiftJoinedRow>(
      `${SHIFT_SELECT_SQL} ${whereSql} ORDER BY s.start_at ASC LIMIT 300`,
      values,
    );
    return res.rows.map(mapShiftRow);
  }

  async findShiftById(shiftId: string): Promise<ShiftDto | null> {
    return this.fetchShiftWithClient(this.database, shiftId);
  }

  async createShiftAtomic(
    input: CreateShiftPersistenceInput,
  ): Promise<ShiftDto> {
    try {
      return await this.database.withTransaction(async (client) => {
        const schedRes = await client.query<{
          id: string;
          period_start: Date | string;
          period_end: Date | string;
          status: string;
        }>(
          `SELECT id, period_start, period_end, status FROM public.staff_schedules WHERE id = $1`,
          [input.scheduleId],
        );
        const sched = schedRes.rows[0];
        if (!sched) {
          throw new NotFoundException({
            statusCode: 404,
            errorCode: 'SCHEDULE_NOT_FOUND',
            message: 'جدول الورديات المحدد غير موجود',
          });
        }
        if (sched.status === 'archived') {
          throw new BadRequestException({
            statusCode: 400,
            errorCode: 'SCHEDULE_ARCHIVED',
            message: 'لا يمكن إضافة ورديات إلى جدول مؤرشف',
          });
        }

        const pStart = toDateStr(sched.period_start);
        const pEnd = toDateStr(sched.period_end);
        if (input.shiftDate < pStart || input.shiftDate > pEnd) {
          throw new BadRequestException({
            statusCode: 400,
            errorCode: 'SHIFT_DATE_OUTSIDE_SCHEDULE',
            message: `تاريخ الوردية (${input.shiftDate}) خارج نطاق الجدول (${pStart} إلى ${pEnd})`,
          });
        }

        const empMeta = await this.assertShiftAssignmentValidTx(client, {
          employeeId: input.employeeId,
          startAtIso: input.startAtIso,
          endAtIso: input.endAtIso,
          rules: input.rules,
        });

        const ins = await client.query<{ id: string }>(
          `
            INSERT INTO public.shifts (
              schedule_id,
              employee_id,
              shift_date,
              start_at,
              end_at,
              assigned_role,
              station,
              status,
              notes
            ) VALUES (
              $1,
              $2,
              $3::date,
              $4::timestamptz,
              $5::timestamptz,
              $6::public.user_role,
              $7,
              'scheduled',
              $8
            )
            RETURNING id
          `,
          [
            input.scheduleId,
            input.employeeId,
            input.shiftDate,
            input.startAtIso,
            input.endAtIso,
            input.assignedRole ?? empMeta.userRole,
            input.station?.trim() || null,
            input.notes?.trim() || null,
          ],
        );

        const created = await this.fetchShiftWithClient(client, ins.rows[0].id);
        if (!created) throw new Error('Failed to fetch newly created shift');
        return created;
      });
    } catch (err) {
      const pgErr = err as { code?: string; constraint?: string };
      if (
        pgErr.code === '23P01' ||
        pgErr.constraint === 'excl_shifts_no_employee_overlap'
      ) {
        throw new ConflictException({
          statusCode: 409,
          errorCode: 'SHIFT_OVERLAP_CONFLICT',
          message:
            'تم منع التداخل بواسطة قيد قاعدة البيانات: للموظف وردية متداخلة في نفس الوقت',
        });
      }
      throw err;
    }
  }

  async updateShiftAtomic(
    input: UpdateShiftPersistenceInput,
  ): Promise<ShiftDto> {
    try {
      return await this.database.withTransaction(async (client) => {
        const curRes = await client.query<{
          id: string;
          employee_id: string;
          shift_date: Date | string;
          start_at: Date | string;
          end_at: Date | string;
          assigned_role: UserRole;
          station: string | null;
          status: ShiftLifecycleStatus;
          notes: string | null;
        }>(`SELECT * FROM public.shifts WHERE id = $1 FOR UPDATE`, [
          input.shiftId,
        ]);
        const cur = curRes.rows[0];
        if (!cur) {
          throw new NotFoundException({
            statusCode: 404,
            errorCode: 'SHIFT_NOT_FOUND',
            message: 'الوردية المطلوبة غير موجودة',
          });
        }

        const nextEmployeeId = input.employeeId ?? cur.employee_id;
        const nextShiftDate = input.shiftDate ?? toDateStr(cur.shift_date);
        const nextStartAt =
          input.startAtIso ?? toIso(cur.start_at) ?? new Date().toISOString();
        const nextEndAt = input.endAtIso ?? toIso(cur.end_at) ?? nextStartAt;
        const nextStatus = input.status ?? cur.status;

        if (['scheduled', 'confirmed', 'in_progress'].includes(nextStatus)) {
          await this.assertShiftAssignmentValidTx(client, {
            employeeId: nextEmployeeId,
            startAtIso: nextStartAt,
            endAtIso: nextEndAt,
            excludeShiftIds: [cur.id],
            rules: input.rules,
          });
        }

        await client.query(
          `
            UPDATE public.shifts
               SET employee_id = $2,
                   shift_date = $3::date,
                   start_at = $4::timestamptz,
                   end_at = $5::timestamptz,
                   assigned_role = $6::public.user_role,
                   station = $7,
                   status = $8::public.shift_lifecycle_status,
                   notes = $9
             WHERE id = $1
          `,
          [
            cur.id,
            nextEmployeeId,
            nextShiftDate,
            nextStartAt,
            nextEndAt,
            input.assignedRole ?? cur.assigned_role,
            input.station !== undefined
              ? input.station?.trim() || null
              : cur.station,
            nextStatus,
            input.notes !== undefined ? input.notes?.trim() || null : cur.notes,
          ],
        );

        const updated = await this.fetchShiftWithClient(client, cur.id);
        if (!updated) throw new NotFoundException('SHIFT_NOT_FOUND');
        return updated;
      });
    } catch (err) {
      const pgErr = err as { code?: string; constraint?: string };
      if (
        pgErr.code === '23P01' ||
        pgErr.constraint === 'excl_shifts_no_employee_overlap'
      ) {
        throw new ConflictException({
          statusCode: 409,
          errorCode: 'SHIFT_OVERLAP_CONFLICT',
          message: 'يوجد تداخل زمني مع وردية أخرى مجدولة لهذا الموظف',
        });
      }
      throw err;
    }
  }

  async cancelShiftAtomic(shiftId: string, reason?: string): Promise<ShiftDto> {
    return this.database.withTransaction(async (client) => {
      const cur = await client.query<{ id: string; notes: string | null }>(
        `SELECT id, notes FROM public.shifts WHERE id = $1 FOR UPDATE`,
        [shiftId],
      );
      if (!cur.rows[0]) {
        throw new NotFoundException({
          statusCode: 404,
          errorCode: 'SHIFT_NOT_FOUND',
          message: 'الوردية المطلوبة غير موجودة',
        });
      }

      const nextNotes =
        reason && reason.trim() !== ''
          ? [cur.rows[0].notes, `سبب الإلغاء: ${reason.trim()}`]
              .filter(Boolean)
              .join(' | ')
          : cur.rows[0].notes;

      await client.query(
        `UPDATE public.shifts SET status = 'cancelled', notes = $2 WHERE id = $1`,
        [shiftId, nextNotes],
      );

      // إلغاء أي طلبات تبديل معلقة مرتبطة بهذه الوردية
      await client.query(
        `
          UPDATE public.shift_swap_requests
             SET status = 'cancelled'
           WHERE (requester_shift_id = $1 OR target_shift_id = $1)
             AND status IN ('pending_peer', 'pending_manager')
        `,
        [shiftId],
      );

      const cancelled = await this.fetchShiftWithClient(client, shiftId);
      if (!cancelled) throw new NotFoundException('SHIFT_NOT_FOUND');
      return cancelled;
    });
  }

  async listSwapRequests(params: {
    actor: AuthenticatedUser;
    query: ListSwapsQueryDto;
  }): Promise<ShiftSwapRequestDto[]> {
    const isManager =
      params.actor.role === 'manager' || params.actor.role === 'owner';
    const conditions: string[] = [];
    const values: unknown[] = [];

    if (!isManager) {
      values.push(params.actor.id);
      conditions.push(
        `(re.user_id = $${values.length} OR te.user_id = $${values.length})`,
      );
    }
    if (params.query.status) {
      values.push(params.query.status);
      conditions.push(`sw.status = $${values.length}::public.swap_request_status`);
    }

    const whereSql =
      conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
    const res = await this.database.query<SwapJoinedRow>(
      `${SWAP_SELECT_SQL} ${whereSql} ORDER BY sw.created_at DESC LIMIT 100`,
      values,
    );
    return res.rows.map(mapSwapRow);
  }

  async createSwapRequestAtomic(params: {
    actor: AuthenticatedUser;
    dto: CreateSwapRequestDto;
  }): Promise<ShiftSwapRequestDto> {
    return this.database.withTransaction(async (client) => {
      const reqShift = await client.query<{
        id: string;
        employee_id: string;
        user_id: string;
        status: ShiftLifecycleStatus;
      }>(
        `
          SELECT s.id, s.employee_id, e.user_id, s.status
          FROM public.shifts s
          JOIN public.employees e ON e.id = s.employee_id
          WHERE s.id = $1
          FOR UPDATE OF s
        `,
        [params.dto.requesterShiftId],
      );
      const shift = reqShift.rows[0];
      if (!shift) {
        throw new NotFoundException({
          statusCode: 404,
          errorCode: 'SHIFT_NOT_FOUND',
          message: 'الوردية المطلوب تبديلها غير موجودة',
        });
      }

      const isManager =
        params.actor.role === 'manager' || params.actor.role === 'owner';
      if (!isManager && shift.user_id !== params.actor.id) {
        throw new ForbiddenException({
          statusCode: 403,
          errorCode: 'SWAP_NOT_SHIFT_OWNER',
          message: 'يمكنك طلب تبديل وردياتك المخصصة لك فقط',
        });
      }

      if (!['scheduled', 'confirmed'].includes(shift.status)) {
        throw new BadRequestException({
          statusCode: 400,
          errorCode: 'SHIFT_NOT_SWAPPABLE',
          message: 'لا يمكن طلب تبديل وردية ليست في حالة مجدولة أو مؤكدة',
        });
      }

      if (shift.employee_id === params.dto.targetEmployeeId) {
        throw new BadRequestException({
          statusCode: 400,
          errorCode: 'SWAP_SAME_EMPLOYEE',
          message: 'لا يمكن طلب تبديل الوردية مع نفس الموظف',
        });
      }

      const targetEmp = await client.query<{ id: string; is_active: boolean }>(
        `SELECT id, is_active FROM public.employees WHERE id = $1`,
        [params.dto.targetEmployeeId],
      );
      if (!targetEmp.rows[0] || !targetEmp.rows[0].is_active) {
        throw new BadRequestException({
          statusCode: 400,
          errorCode: 'TARGET_EMPLOYEE_INACTIVE',
          message: 'الموظف البديل غير موجود أو غير فعّال حالياً',
        });
      }

      if (params.dto.targetShiftId) {
        const tShift = await client.query<{
          id: string;
          employee_id: string;
          status: string;
        }>(
          `SELECT id, employee_id, status FROM public.shifts WHERE id = $1`,
          [params.dto.targetShiftId],
        );
        if (
          !tShift.rows[0] ||
          tShift.rows[0].employee_id !== params.dto.targetEmployeeId ||
          !['scheduled', 'confirmed'].includes(tShift.rows[0].status)
        ) {
          throw new BadRequestException({
            statusCode: 400,
            errorCode: 'INVALID_TARGET_SHIFT',
            message: 'الوردية البديلة المحددة لا تتبع للموظف البديل أو غير قابلة للتبديل',
          });
        }
      }

      const dup = await client.query<{ id: string }>(
        `
          SELECT id FROM public.shift_swap_requests
          WHERE requester_shift_id = $1
            AND status IN ('pending_peer', 'pending_manager')
          LIMIT 1
        `,
        [shift.id],
      );
      if (dup.rows[0]) {
        throw new ConflictException({
          statusCode: 409,
          errorCode: 'SWAP_ALREADY_PENDING',
          message: 'يوجد بالفعل طلب تبديل معلق لهذه الوردية',
        });
      }

      const ins = await client.query<{ id: string }>(
        `
          INSERT INTO public.shift_swap_requests (
            requester_shift_id,
            requester_employee_id,
            target_employee_id,
            target_shift_id,
            reason,
            status
          ) VALUES ($1, $2, $3, $4, $5, 'pending_peer')
          RETURNING id
        `,
        [
          shift.id,
          shift.employee_id,
          params.dto.targetEmployeeId,
          params.dto.targetShiftId || null,
          params.dto.reason.trim(),
        ],
      );

      const created = await this.fetchSwapWithClient(client, ins.rows[0].id);
      if (!created) throw new Error('Failed to fetch created swap request');
      return created;
    });
  }

  async respondToSwapAsPeerAtomic(params: {
    actor: AuthenticatedUser;
    swapId: string;
    decision: 'accept' | 'reject';
    note?: string;
  }): Promise<ShiftSwapRequestDto> {
    return this.database.withTransaction(async (client) => {
      const swapRes = await client.query<{
        id: string;
        status: SwapRequestStatus;
        target_user_id: string;
      }>(
        `
          SELECT sw.id, sw.status, te.user_id AS target_user_id
          FROM public.shift_swap_requests sw
          JOIN public.employees te ON te.id = sw.target_employee_id
          WHERE sw.id = $1
          FOR UPDATE OF sw
        `,
        [params.swapId],
      );
      const sw = swapRes.rows[0];
      if (!sw) {
        throw new NotFoundException({
          statusCode: 404,
          errorCode: 'SWAP_NOT_FOUND',
          message: 'طلب التبديل غير موجود',
        });
      }

      const isManager =
        params.actor.role === 'manager' || params.actor.role === 'owner';
      if (!isManager && sw.target_user_id !== params.actor.id) {
        throw new ForbiddenException({
          statusCode: 403,
          errorCode: 'SWAP_NOT_TARGET_PEER',
          message: 'فقط الموظف البديل المستهدف يمكنه الرد على طلب التبديل',
        });
      }

      if (sw.status !== 'pending_peer') {
        throw new ConflictException({
          statusCode: 409,
          errorCode: 'SWAP_INVALID_STATE',
          message: 'طلب التبديل ليس بانتظار موافقة الزميل حالياً',
        });
      }

      const nextStatus: SwapRequestStatus =
        params.decision === 'accept' ? 'pending_manager' : 'rejected';

      await client.query(
        `
          UPDATE public.shift_swap_requests
             SET status = $2::public.swap_request_status,
                 peer_responded_at = clock_timestamp(),
                 review_notes = COALESCE($3, review_notes)
           WHERE id = $1
        `,
        [sw.id, nextStatus, params.note?.trim() || null],
      );

      const updated = await this.fetchSwapWithClient(client, sw.id);
      if (!updated) throw new NotFoundException('SWAP_NOT_FOUND');
      return updated;
    });
  }

  async reviewSwapAsManagerAtomic(params: {
    actor: AuthenticatedUser;
    swapId: string;
    decision: 'approve' | 'reject';
    reviewNotes?: string;
    rules: ShiftWindowRuleConfig;
  }): Promise<ShiftSwapRequestDto> {
    return this.database.withTransaction(async (client) => {
      const swapRes = await client.query<{
        id: string;
        requester_shift_id: string;
        requester_employee_id: string;
        target_employee_id: string;
        target_shift_id: string | null;
        status: SwapRequestStatus;
      }>(
        `
          SELECT
            id,
            requester_shift_id,
            requester_employee_id,
            target_employee_id,
            target_shift_id,
            status
          FROM public.shift_swap_requests
          WHERE id = $1
          FOR UPDATE
        `,
        [params.swapId],
      );

      const sw = swapRes.rows[0];
      if (!sw) {
        throw new NotFoundException({
          statusCode: 404,
          errorCode: 'SWAP_NOT_FOUND',
          message: 'طلب التبديل غير موجود',
        });
      }

      if (sw.status !== 'pending_manager') {
        throw new ConflictException({
          statusCode: 409,
          errorCode: 'SWAP_NOT_PENDING_MANAGER',
          message:
            'لا يمكن اعتماد أو رفض طلب التبديل إلا بعد موافقة الزميل ووصوله لمرحلة اعتماد المدير',
        });
      }

      if (params.decision === 'reject') {
        await client.query(
          `
            UPDATE public.shift_swap_requests
               SET status = 'rejected',
                   reviewed_by = $2,
                   reviewed_at = clock_timestamp(),
                   review_notes = $3
             WHERE id = $1
          `,
          [sw.id, params.actor.id, params.reviewNotes?.trim() || null],
        );
        const rejected = await this.fetchSwapWithClient(client, sw.id);
        if (!rejected) throw new NotFoundException('SWAP_NOT_FOUND');
        return rejected;
      }

      // قفل الورديات المعنية بترتيب UUID حتمي لتفادي Deadlock
      const shiftIdsToLock = sw.target_shift_id
        ? [sw.requester_shift_id, sw.target_shift_id].sort()
        : [sw.requester_shift_id];

      const lockedShiftsRes = await client.query<{
        id: string;
        employee_id: string;
        start_at: Date | string;
        end_at: Date | string;
        status: ShiftLifecycleStatus;
      }>(
        `
          SELECT id, employee_id, start_at, end_at, status
          FROM public.shifts
          WHERE id = ANY($1::uuid[])
          ORDER BY id ASC
          FOR UPDATE
        `,
        [shiftIdsToLock],
      );

      const reqShift = lockedShiftsRes.rows.find(
        (s) => s.id === sw.requester_shift_id,
      );
      if (!reqShift || !['scheduled', 'confirmed'].includes(reqShift.status)) {
        throw new ConflictException({
          statusCode: 409,
          errorCode: 'SWAP_SHIFT_NO_LONGER_ACTIVE',
          message: 'الوردية الأصلية لم تعد مجدولة أو قابلة للتبديل',
        });
      }

      const targetShift = sw.target_shift_id
        ? lockedShiftsRes.rows.find((s) => s.id === sw.target_shift_id)
        : null;
      if (
        sw.target_shift_id &&
        (!targetShift ||
          !['scheduled', 'confirmed'].includes(targetShift.status))
      ) {
        throw new ConflictException({
          statusCode: 409,
          errorCode: 'SWAP_TARGET_SHIFT_NO_LONGER_ACTIVE',
          message: 'الوردية البديلة لم تعد مجدولة أو قابلة للتبديل',
        });
      }

      const excludeBoth = sw.target_shift_id
        ? [sw.requester_shift_id, sw.target_shift_id]
        : [sw.requester_shift_id];

      // التحقق من أهلية الموظف البديل لاستلام وردية الطالب (ترتيب قفل حتمي على الموظفين)
      const orderedChecks =
        sw.requester_employee_id < sw.target_employee_id
          ? ['requester', 'target']
          : ['target', 'requester'];

      for (const who of orderedChecks) {
        if (who === 'target') {
          await this.assertShiftAssignmentValidTx(client, {
            employeeId: sw.target_employee_id,
            startAtIso: toIso(reqShift.start_at) ?? '',
            endAtIso: toIso(reqShift.end_at) ?? '',
            excludeShiftIds: excludeBoth,
            rules: params.rules,
          });
        } else if (targetShift) {
          await this.assertShiftAssignmentValidTx(client, {
            employeeId: sw.requester_employee_id,
            startAtIso: toIso(targetShift.start_at) ?? '',
            endAtIso: toIso(targetShift.end_at) ?? '',
            excludeShiftIds: excludeBoth,
            rules: params.rules,
          });
        }
      }

      // تنفيذ التبديل الذري مع تفادي التداخل اللحظي المؤقت في قيد GiST أثناء تبديل ورديتين متداخلتين
      if (targetShift) {
        await client.query(
          `UPDATE public.shifts SET status = 'swapped' WHERE id = ANY($1::uuid[])`,
          [excludeBoth],
        );
        await client.query(
          `UPDATE public.shifts SET employee_id = $2, status = 'confirmed' WHERE id = $1`,
          [reqShift.id, sw.target_employee_id],
        );
        await client.query(
          `UPDATE public.shifts SET employee_id = $2, status = 'confirmed' WHERE id = $1`,
          [targetShift.id, sw.requester_employee_id],
        );
      } else {
        await client.query(
          `UPDATE public.shifts SET employee_id = $2, status = 'confirmed' WHERE id = $1`,
          [reqShift.id, sw.target_employee_id],
        );
      }

      await client.query(
        `
          UPDATE public.shift_swap_requests
             SET status = 'approved',
                 reviewed_by = $2,
                 reviewed_at = clock_timestamp(),
                 review_notes = $3
           WHERE id = $1
        `,
        [sw.id, params.actor.id, params.reviewNotes?.trim() || null],
      );

      const approved = await this.fetchSwapWithClient(client, sw.id);
      if (!approved) throw new NotFoundException('SWAP_NOT_FOUND');
      return approved;
    });
  }

  async cancelSwapRequestAtomic(params: {
    actor: AuthenticatedUser;
    swapId: string;
  }): Promise<ShiftSwapRequestDto> {
    return this.database.withTransaction(async (client) => {
      const swRes = await client.query<{
        id: string;
        status: SwapRequestStatus;
        requester_user_id: string;
      }>(
        `
          SELECT sw.id, sw.status, re.user_id AS requester_user_id
          FROM public.shift_swap_requests sw
          JOIN public.employees re ON re.id = sw.requester_employee_id
          WHERE sw.id = $1
          FOR UPDATE OF sw
        `,
        [params.swapId],
      );
      const sw = swRes.rows[0];
      if (!sw) {
        throw new NotFoundException({
          statusCode: 404,
          errorCode: 'SWAP_NOT_FOUND',
          message: 'طلب التبديل غير موجود',
        });
      }

      const isManager =
        params.actor.role === 'manager' || params.actor.role === 'owner';
      if (!isManager && sw.requester_user_id !== params.actor.id) {
        throw new ForbiddenException({
          statusCode: 403,
          errorCode: 'SWAP_CANCEL_FORBIDDEN',
          message: 'فقط صاحب الطلب أو الإدارة يمكنه إلغاء طلب التبديل',
        });
      }

      if (!['pending_peer', 'pending_manager'].includes(sw.status)) {
        throw new ConflictException({
          statusCode: 409,
          errorCode: 'SWAP_ALREADY_FINALIZED',
          message: 'لا يمكن إلغاء طلب تبديل تمت معالجته مسبقاً',
        });
      }

      await client.query(
        `UPDATE public.shift_swap_requests SET status = 'cancelled' WHERE id = $1`,
        [sw.id],
      );

      const cancelled = await this.fetchSwapWithClient(client, sw.id);
      if (!cancelled) throw new NotFoundException('SWAP_NOT_FOUND');
      return cancelled;
    });
  }

  async listAllAvailabilities(): Promise<EmployeeAvailabilitySlotDto[]> {
    const res = await this.database.query<{
      id: string;
      employee_id: string;
      day_of_week: number | null;
      specific_date: Date | string | null;
      start_time: string;
      end_time: string;
      is_available: boolean;
      preference_weight: number;
      notes: string | null;
    }>(
      `
        SELECT
          id,
          employee_id,
          day_of_week,
          specific_date::text AS specific_date,
          start_time::text,
          end_time::text,
          is_available,
          preference_weight,
          notes
        FROM public.employee_availability
        ORDER BY employee_id ASC, specific_date ASC NULLS FIRST, day_of_week ASC NULLS FIRST, start_time ASC
      `,
    );

    return res.rows.map((r) => ({
      id: r.id,
      employeeId: r.employee_id,
      dayOfWeek: r.day_of_week !== null ? Number(r.day_of_week) : null,
      specificDate: r.specific_date ? toDateStr(r.specific_date) : null,
      startTime: r.start_time.slice(0, 5),
      endTime: r.end_time.slice(0, 5),
      isAvailable: Boolean(r.is_available),
      preferenceWeight: Number(r.preference_weight ?? 1),
      notes: r.notes,
    }));
  }

  async listExistingShiftWindows(
    periodStart: string,
    periodEnd: string,
  ): Promise<ExistingShiftWindow[]> {
    const res = await this.database.query<{
      id: string;
      employee_id: string;
      shift_date: Date | string;
      start_at: Date | string;
      end_at: Date | string;
    }>(
      `
        SELECT id, employee_id, shift_date, start_at, end_at
        FROM public.shifts
        WHERE status IN ('scheduled', 'confirmed', 'in_progress')
          AND shift_date >= ($1::date - interval '7 days')::date
          AND shift_date <= ($2::date + interval '7 days')::date
      `,
      [periodStart, periodEnd],
    );

    return res.rows.map((r) => ({
      shiftId: r.id,
      employeeId: r.employee_id,
      shiftDate: toDateStr(r.shift_date),
      startAtMs: Date.parse(toIso(r.start_at) ?? new Date().toISOString()),
      endAtMs: Date.parse(toIso(r.end_at) ?? new Date().toISOString()),
    }));
  }

  async listHistoricalHourlyDemand(
    timezone: string,
  ): Promise<HistoricalHourlyDemandPoint[]> {
    const res = await this.database.query<{
      dow: number;
      hr: number;
      avg_orders: string | number;
    }>(
      `
        WITH daily_hourly AS (
          SELECT
            DATE(placed_at AT TIME ZONE $1) AS local_date,
            EXTRACT(DOW FROM placed_at AT TIME ZONE $1)::int AS dow,
            EXTRACT(HOUR FROM placed_at AT TIME ZONE $1)::int AS hr,
            COUNT(*)::numeric AS orders_cnt
          FROM public.orders
          WHERE order_status <> 'cancelled'
            AND placed_at >= now() - interval '60 days'
          GROUP BY 1, 2, 3
        )
        SELECT
          dow,
          hr,
          ROUND(AVG(orders_cnt)::numeric, 2) AS avg_orders
        FROM daily_hourly
        GROUP BY dow, hr
        ORDER BY dow ASC, hr ASC
      `,
      [timezone],
    );

    return res.rows.map((r) => ({
      dayOfWeek: Number(r.dow),
      hour: Number(r.hr),
      avgOrders: Number(r.avg_orders),
    }));
  }

  async saveSmartScheduleDraftAtomic(params: {
    actorId: string;
    title: string;
    periodStart: string;
    periodEnd: string;
    scheduleType: SchedulePeriodType;
    notes?: string | null;
    peakForecastSummary: Record<string, unknown>;
    shifts: {
      employeeId: string;
      shiftDate: string;
      startAtIso: string;
      endAtIso: string;
      assignedRole: UserRole;
      station: string | null;
      expectedWorkloadScore: number;
      notes: string | null;
    }[];
    rules: ShiftWindowRuleConfig;
  }): Promise<{ schedule: StaffScheduleDto; persistedShiftsCount: number }> {
    const scheduleId = await this.database.withTransaction(async (client) => {
      const schedRes = await client.query<{ id: string }>(
        `
          INSERT INTO public.staff_schedules (
            title,
            period_start,
            period_end,
            schedule_type,
            status,
            generated_by_ai,
            peak_forecast_summary,
            notes,
            created_by
          )
          VALUES (
            $1,
            $2::date,
            $3::date,
            $4::public.schedule_period_type,
            'draft',
            true,
            $5::jsonb,
            $6,
            $7
          )
          RETURNING id
        `,
        [
          params.title.trim(),
          params.periodStart,
          params.periodEnd,
          params.scheduleType,
          JSON.stringify(params.peakForecastSummary),
          params.notes?.trim() || null,
          params.actorId,
        ],
      );

      const newScheduleId = schedRes.rows[0].id;
      let persisted = 0;

      for (const s of params.shifts) {
        try {
          await client.query('SAVEPOINT sp_smart_shift');
          await this.assertShiftAssignmentValidTx(client, {
            employeeId: s.employeeId,
            startAtIso: s.startAtIso,
            endAtIso: s.endAtIso,
            rules: params.rules,
          });
          await client.query(
            `
              INSERT INTO public.shifts (
                schedule_id,
                employee_id,
                shift_date,
                start_at,
                end_at,
                assigned_role,
                station,
                expected_workload_score,
                status,
                notes
              )
              VALUES (
                $1,
                $2,
                $3::date,
                $4::timestamptz,
                $5::timestamptz,
                $6::public.user_role,
                $7,
                $8,
                'scheduled',
                $9
              )
            `,
            [
              newScheduleId,
              s.employeeId,
              s.shiftDate,
              s.startAtIso,
              s.endAtIso,
              s.assignedRole,
              s.station,
              s.expectedWorkloadScore,
              s.notes,
            ],
          );
          await client.query('RELEASE SAVEPOINT sp_smart_shift');
          persisted += 1;
        } catch {
          await client.query('ROLLBACK TO SAVEPOINT sp_smart_shift');
        }
      }

      return { id: newScheduleId, persisted };
    });

    const loaded = await this.findScheduleById(scheduleId.id);
    if (!loaded) throw new Error('Failed to load smart draft schedule');
    return {
      schedule: loaded,
      persistedShiftsCount: scheduleId.persisted,
    };
  }
}
