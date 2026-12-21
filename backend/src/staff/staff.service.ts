import {
  BadRequestException,
  ForbiddenException,
  Inject,
  Injectable,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { AuthenticatedUser } from '../auth/auth.types.js';
import { AutomationService } from '../automation/automation.service.js';
import { OperationsRealtimePublisher } from '../common/operations-realtime.service.js';
import { restaurantLocalToUtcDate } from '../common/timezone.helper.js';
import type { AppConfig } from '../config/configuration.js';
import { NotificationsService } from '../notifications/notifications.service.js';
import { addUtcDays } from '../analytics/forecasting.engine.js';
import {
  STAFF_REPOSITORY,
  type ShiftWindowRuleConfig,
  type StaffRepository,
} from './staff.repository.js';
import type {
  CancelShiftDto,
  CheckShiftConflictDto,
  CreateEmployeeProfileDto,
  CreateScheduleDto,
  CreateShiftDto,
  CreateShiftTemplateDto,
  CreateSwapRequestDto,
  GenerateSmartScheduleDto,
  ListSchedulesQueryDto,
  ListShiftsQueryDto,
  ListSwapsQueryDto,
  ManagerSwapDecisionDto,
  PeerSwapDecisionDto,
  ReplaceAvailabilityDto,
  UpdateEmployeeProfileDto,
  UpdateShiftDto,
} from './staff.schemas.js';
import type {
  EmployeeAvailabilitySlotDto,
  MyScheduleDto,
  ShiftConflictCheckResponseDto,
  ShiftDto,
  ShiftSwapRequestDto,
  ShiftTemplateDto,
  SmartScheduleAlternativeDto,
  SmartScheduleProposalResponseDto,
  StaffMemberDto,
  StaffPeerSummaryDto,
  StaffScheduleDto,
} from './staff.types.js';
import { generateSmartScheduleProposal } from './smart-scheduler.engine.js';

export const BUILT_IN_SHIFT_TEMPLATES: readonly ShiftTemplateDto[] = [
  {
    id: 'builtin-morning-front',
    nameAr: 'وردية الصباح — الاستقبال والصالة',
    startTime: '08:00',
    endTime: '16:00',
    crossesMidnight: false,
    department: 'front_desk',
    defaultRole: 'receptionist',
    station: 'الاستقبال الرئيسي',
    isBuiltIn: true,
  },
  {
    id: 'builtin-evening-front',
    nameAr: 'وردية المساء — الاستقبال والصالة',
    startTime: '16:00',
    endTime: '23:30',
    crossesMidnight: false,
    department: 'front_desk',
    defaultRole: 'receptionist',
    station: 'صالة الطعام',
    isBuiltIn: true,
  },
  {
    id: 'builtin-morning-kitchen',
    nameAr: 'وردية تجهيز المطبخ الصباحية',
    startTime: '07:30',
    endTime: '15:30',
    crossesMidnight: false,
    department: 'kitchen',
    defaultRole: 'kitchen_staff',
    station: 'المطبخ الساخن',
    isBuiltIn: true,
  },
  {
    id: 'builtin-evening-kitchen',
    nameAr: 'وردية ذروة العشاء — المطبخ',
    startTime: '15:30',
    endTime: '23:30',
    crossesMidnight: false,
    department: 'kitchen',
    defaultRole: 'kitchen_staff',
    station: 'الشواية والساخن',
    isBuiltIn: true,
  },
  {
    id: 'builtin-inventory-day',
    nameAr: 'وردية استلام وجرد المستودع',
    startTime: '08:00',
    endTime: '16:00',
    crossesMidnight: false,
    department: 'inventory',
    defaultRole: 'inventory_officer',
    station: 'المستودع المركزي',
    isBuiltIn: true,
  },
];

@Injectable()
export class StaffSchedulingService {
  constructor(
    @Inject(STAFF_REPOSITORY)
    private readonly repo: StaffRepository,
    private readonly notifications: NotificationsService,
    private readonly automation: AutomationService,
    private readonly realtime: OperationsRealtimePublisher,
    private readonly config: ConfigService<AppConfig, true>,
  ) {}

  private assertEnabled(): void {
    if (!this.config.get('scheduling.enabled', { infer: true })) {
      throw new ServiceUnavailableException({
        statusCode: 503,
        errorCode: 'STAFF_SCHEDULING_DISABLED',
        message: 'وحدة جدولة الموظفين معطّلة حالياً في إعدادات النظام',
      });
    }
  }

  private getRules(): ShiftWindowRuleConfig {
    return {
      maxDailyShiftHours: this.config.get('scheduling.maxDailyShiftHours', {
        infer: true,
      }),
      minRestHoursBetweenShifts: this.config.get(
        'scheduling.minRestHoursBetweenShifts',
        { infer: true },
      ),
    };
  }

  private getTimeZone(): string {
    return this.config.get('restaurant.timezone', { infer: true });
  }

  resolveShiftWindow(params: {
    shiftDate: string;
    startTime?: string;
    endTime?: string;
    crossesMidnight?: boolean;
    startAt?: string;
    endAt?: string;
  }): { startAtIso: string; endAtIso: string } {
    if (params.startAt && params.endAt) {
      const s = new Date(params.startAt);
      const e = new Date(params.endAt);
      if (Number.isNaN(s.getTime()) || Number.isNaN(e.getTime()) || e <= s) {
        throw new BadRequestException({
          statusCode: 400,
          errorCode: 'INVALID_SHIFT_WINDOW',
          message: 'نطاق وقت الوردية غير صالح',
        });
      }
      return { startAtIso: s.toISOString(), endAtIso: e.toISOString() };
    }

    if (!params.startTime || !params.endTime) {
      throw new BadRequestException({
        statusCode: 400,
        errorCode: 'MISSING_SHIFT_TIME',
        message: 'يجب تحديد وقت البداية والنهاية للوردية',
      });
    }

    const tz = this.getTimeZone();
    const startUtc = restaurantLocalToUtcDate(
      params.shiftDate,
      params.startTime,
      tz,
    );
    const endDateStr =
      params.crossesMidnight || params.endTime <= params.startTime
        ? addUtcDays(params.shiftDate, 1)
        : params.shiftDate;
    const endUtc = restaurantLocalToUtcDate(endDateStr, params.endTime, tz);

    if (endUtc <= startUtc) {
      throw new BadRequestException({
        statusCode: 400,
        errorCode: 'INVALID_SHIFT_WINDOW',
        message: 'وقت نهاية الوردية يجب أن يكون بعد وقت بدايتها',
      });
    }

    return {
      startAtIso: startUtc.toISOString(),
      endAtIso: endUtc.toISOString(),
    };
  }

  async listEmployees(): Promise<StaffMemberDto[]> {
    this.assertEnabled();
    return this.repo.listEmployees();
  }

  async listActivePeers(): Promise<StaffPeerSummaryDto[]> {
    this.assertEnabled();
    return this.repo.listActivePeers();
  }

  async createEmployeeProfile(
    dto: CreateEmployeeProfileDto,
  ): Promise<StaffMemberDto> {
    this.assertEnabled();
    return this.repo.createEmployeeProfile(dto);
  }

  async updateEmployeeProfile(
    employeeId: string,
    dto: UpdateEmployeeProfileDto,
  ): Promise<StaffMemberDto> {
    this.assertEnabled();
    return this.repo.updateEmployeeProfile(employeeId, dto);
  }

  async getEmployeeAvailability(
    actor: AuthenticatedUser,
    employeeId: string,
  ): Promise<EmployeeAvailabilitySlotDto[]> {
    this.assertEnabled();
    const emp = await this.repo.findEmployeeById(employeeId);
    if (!emp) {
      throw new NotFoundException({
        statusCode: 404,
        errorCode: 'EMPLOYEE_NOT_FOUND',
        message: 'ملف الموظف غير موجود',
      });
    }
    const isManager = actor.role === 'manager' || actor.role === 'owner';
    if (!isManager && emp.userId !== actor.id) {
      throw new ForbiddenException({
        statusCode: 403,
        errorCode: 'AVAILABILITY_ACCESS_DENIED',
        message: 'لا تملك صلاحية عرض توفر موظف آخر',
      });
    }
    return this.repo.listAvailability(employeeId);
  }

  async replaceEmployeeAvailability(
    actor: AuthenticatedUser,
    employeeId: string,
    dto: ReplaceAvailabilityDto,
  ): Promise<EmployeeAvailabilitySlotDto[]> {
    this.assertEnabled();
    const emp = await this.repo.findEmployeeById(employeeId);
    if (!emp) {
      throw new NotFoundException({
        statusCode: 404,
        errorCode: 'EMPLOYEE_NOT_FOUND',
        message: 'ملف الموظف غير موجود',
      });
    }
    const isManager = actor.role === 'manager' || actor.role === 'owner';
    if (!isManager && emp.userId !== actor.id) {
      throw new ForbiddenException({
        statusCode: 403,
        errorCode: 'AVAILABILITY_UPDATE_DENIED',
        message: 'يمكنك تعديل أوقات توفرك الشخصي فقط',
      });
    }
    return this.repo.replaceAvailability(employeeId, dto);
  }

  async listTemplates(): Promise<ShiftTemplateDto[]> {
    this.assertEnabled();
    const custom = await this.repo.listCustomTemplates();
    return [...BUILT_IN_SHIFT_TEMPLATES, ...custom];
  }

  async createTemplate(
    actor: AuthenticatedUser,
    dto: CreateShiftTemplateDto,
  ): Promise<ShiftTemplateDto> {
    this.assertEnabled();
    return this.repo.saveCustomTemplate(actor.id, dto);
  }

  async listSchedules(
    query: ListSchedulesQueryDto,
  ): Promise<StaffScheduleDto[]> {
    this.assertEnabled();
    return this.repo.listSchedules(query);
  }

  async createSchedule(
    actor: AuthenticatedUser,
    dto: CreateScheduleDto,
  ): Promise<StaffScheduleDto> {
    this.assertEnabled();
    return this.repo.createSchedule(actor.id, dto);
  }

  async generateSmartScheduleProposal(
    actor: AuthenticatedUser,
    dto: GenerateSmartScheduleDto,
  ): Promise<SmartScheduleProposalResponseDto> {
    this.assertEnabled();
    if (dto.periodEnd < dto.periodStart) {
      throw new BadRequestException({
        statusCode: 400,
        errorCode: 'INVALID_SCHEDULE_PERIOD',
        message: 'تاريخ نهاية الجدول يجب أن يكون مساوياً أو بعد تاريخ البداية',
      });
    }

    const timezone = this.config.get('restaurant.timezone', { infer: true });
    const rules = this.getRules();
    const [employees, availabilities, existingShifts, hourlyDemand] =
      await Promise.all([
        this.repo.listEmployees(),
        this.repo.listAllAvailabilities
          ? this.repo.listAllAvailabilities()
          : Promise.resolve([]),
        this.repo.listExistingShiftWindows
          ? this.repo.listExistingShiftWindows(dto.periodStart, dto.periodEnd)
          : Promise.resolve([]),
        this.repo.listHistoricalHourlyDemand
          ? this.repo.listHistoricalHourlyDemand(timezone)
          : Promise.resolve([]),
      ]);

    const proposal = generateSmartScheduleProposal({
      periodStart: dto.periodStart,
      periodEnd: dto.periodEnd,
      employees,
      availabilities,
      existingShifts,
      hourlyDemand,
      rules,
      resolveWindow: ({ shiftDate, startTime, endTime, crossesMidnight }) => {
        const w = this.resolveShiftWindow({
          shiftDate,
          startTime,
          endTime,
          crossesMidnight,
        });
        const durationHours = Number(
          (
            (Date.parse(w.endAtIso) - Date.parse(w.startAtIso)) /
            3_600_000
          ).toFixed(2),
        );
        return { ...w, durationHours };
      },
    });

    const title =
      dto.title?.trim() ||
      `جدول ذكي مقترح (${dto.periodStart} → ${dto.periodEnd})`;

    let savedSchedule: StaffScheduleDto | null = null;
    let persistedShiftsCount = 0;

    if (dto.saveAsDraft && this.repo.saveSmartScheduleDraftAtomic) {
      const saved = await this.repo.saveSmartScheduleDraftAtomic({
        actorId: actor.id,
        title,
        periodStart: dto.periodStart,
        periodEnd: dto.periodEnd,
        scheduleType: dto.scheduleType,
        notes:
          dto.notes?.trim() ||
          `تم التوليد بالمحرك الذكي اعتماداً على تحليل الذروة (${proposal.peakForecastSummary.peakHours.join('، ')}).`,
        peakForecastSummary: proposal.peakForecastSummary as unknown as Record<
          string,
          unknown
        >,
        shifts: proposal.proposedShifts.map((s) => ({
          employeeId: s.employeeId,
          shiftDate: s.shiftDate,
          startAtIso: s.startAt,
          endAtIso: s.endAt,
          assignedRole: s.assignedRole,
          station: s.station,
          expectedWorkloadScore: s.expectedWorkloadScore,
          notes: s.rationaleAr,
        })),
        rules,
      });
      savedSchedule = saved.schedule;
      persistedShiftsCount = saved.persistedShiftsCount;
    }

    return {
      title,
      periodStart: dto.periodStart,
      periodEnd: dto.periodEnd,
      scheduleType: dto.scheduleType,
      savedSchedule,
      persistedShiftsCount,
      peakForecastSummary: proposal.peakForecastSummary,
      proposedShifts: proposal.proposedShifts,
      conflicts: proposal.conflicts,
      employeeSummaries: proposal.employeeSummaries,
    };
  }

  async checkShiftConflicts(
    dto: CheckShiftConflictDto,
  ): Promise<ShiftConflictCheckResponseDto> {
    this.assertEnabled();
    const rules = this.getRules();
    const window = this.resolveShiftWindow({
      shiftDate: dto.shiftDate,
      startTime: dto.startTime,
      endTime: dto.endTime,
      crossesMidnight: dto.crossesMidnight,
    });
    const startMs = Date.parse(window.startAtIso);
    const endMs = Date.parse(window.endAtIso);
    const durationHours = (endMs - startMs) / 3_600_000;

    const [employees, allAvail, existingShifts] = await Promise.all([
      this.repo.listEmployees(),
      this.repo.listAllAvailabilities
        ? this.repo.listAllAvailabilities()
        : Promise.resolve([]),
      this.repo.listExistingShiftWindows
        ? this.repo.listExistingShiftWindows(dto.shiftDate, dto.shiftDate)
        : Promise.resolve([]),
    ]);

    const target = employees.find((e) => e.employeeId === dto.employeeId);
    const conflicts: { code: string; messageAr: string }[] = [];
    if (!target) {
      conflicts.push({
        code: 'EMPLOYEE_NOT_FOUND',
        messageAr: 'الموظف المحدد غير موجود',
      });
      return { hasConflicts: true, conflicts, alternatives: [] };
    }
    if (!target.isActive || target.accountStatus !== 'active') {
      conflicts.push({
        code: 'EMPLOYEE_INACTIVE',
        messageAr: `الموظف ${target.fullName} غير نشط حالياً`,
      });
    }
    if (durationHours > rules.maxDailyShiftHours) {
      conflicts.push({
        code: 'SHIFT_EXCEEDS_MAX_DAILY_HOURS',
        messageAr: `مدة الوردية (${durationHours.toFixed(1)} س) تتجاوز الحد اليومي (${rules.maxDailyShiftHours} س)`,
      });
    }

    const empWindows = existingShifts.filter(
      (w) => w.employeeId === target.employeeId,
    );
    if (empWindows.some((w) => w.startAtMs < endMs && w.endAtMs > startMs)) {
      conflicts.push({
        code: 'SHIFT_OVERLAP_CONFLICT',
        messageAr: `يوجد تداخل زمني مع وردية قائمة للموظف ${target.fullName}`,
      });
    }

    const minRestMs = rules.minRestHoursBetweenShifts * 3_600_000;
    if (
      empWindows.some(
        (w) =>
          (startMs >= w.endAtMs && startMs - w.endAtMs < minRestMs) ||
          (w.startAtMs >= endMs && w.startAtMs - endMs < minRestMs),
      )
    ) {
      conflicts.push({
        code: 'INSUFFICIENT_REST_BETWEEN_SHIFTS',
        messageAr: `فترة الراحة أقل من الحد الأدنى (${rules.minRestHoursBetweenShifts} ساعات) للموظف ${target.fullName}`,
      });
    }

    const dow = new Date(`${dto.shiftDate}T00:00:00Z`).getUTCDay();
    const empAvail = allAvail.filter((a) => a.employeeId === target.employeeId);
    const explicitBlocked = empAvail.some(
      (a) =>
        !a.isAvailable &&
        (a.specificDate === dto.shiftDate ||
          (a.specificDate === null && a.dayOfWeek === dow)) &&
        a.startTime < dto.endTime &&
        a.endTime > dto.startTime,
    );
    if (explicitBlocked) {
      conflicts.push({
        code: 'AVAILABILITY_MISMATCH',
        messageAr: `الموظف ${target.fullName} سجّل عدم توفره في هذا الوقت`,
      });
    }

    const alternatives: SmartScheduleAlternativeDto[] = [];
    if (conflicts.length > 0) {
      const targetDept = dto.department ?? target.department;
      const altEmployees = employees
        .filter((e) => {
          if (
            e.employeeId === target.employeeId ||
            !e.isActive ||
            e.accountStatus !== 'active'
          ) {
            return false;
          }
          const ws = existingShifts.filter(
            (w) => w.employeeId === e.employeeId,
          );
          const overlaps = ws.some(
            (w) => w.startAtMs < endMs && w.endAtMs > startMs,
          );
          const restBad = ws.some(
            (w) =>
              (startMs >= w.endAtMs && startMs - w.endAtMs < minRestMs) ||
              (w.startAtMs >= endMs && w.startAtMs - endMs < minRestMs),
          );
          return !overlaps && !restBad;
        })
        .sort((a, b) => {
          const aSame = a.department === targetDept ? 1 : 0;
          const bSame = b.department === targetDept ? 1 : 0;
          return bSame - aSame;
        })
        .slice(0, 3);

      for (const alt of altEmployees) {
        alternatives.push({
          type: 'reassign_employee',
          labelAr: `ترشيح البديل ${alt.fullName} (${alt.jobTitle}) — لا توجد تعارضات في هذه الفترة`,
          candidateEmployeeId: alt.employeeId,
          candidateEmployeeName: alt.fullName,
        });
      }

      if (alternatives.length === 0) {
        alternatives.push({
          type: 'adjust_window',
          labelAr:
            'لا يوجد موظف بديل متاح بالكامل في نفس النافذة؛ يُقترح تقسيم الوردية أو إزاحتها إلى فترة غير متداخلة (مثلاً 18:00–22:00).',
          suggestedStartTime: '18:00',
          suggestedEndTime: '22:00',
        });
      }
    }

    return {
      hasConflicts: conflicts.length > 0,
      conflicts,
      alternatives,
    };
  }

  async publishSchedule(
    actor: AuthenticatedUser,
    scheduleId: string,
  ): Promise<StaffScheduleDto> {
    this.assertEnabled();
    const { schedule, assignedUserIds } = await this.repo.publishScheduleAtomic(
      actor.id,
      scheduleId,
    );

    await this.notifications.notifySafely(() =>
      this.notifications.dispatchToUsers(assignedUserIds, {
        type: 'shift_published',
        titleAr: `نشر جدول ورديات: ${schedule.title}`,
        messageAr: `تم نشر جدول الورديات للفترة من ${schedule.periodStart} إلى ${schedule.periodEnd}. يرجى مراجعة وردياتك المخصصة في "جدول وردياتي".`,
        priority: 'normal',
        actionUrl: '/staff/my-schedule',
        relatedEntityType: 'staff_schedule',
        relatedEntityId: schedule.id,
        domainEvent: 'shift.changed',
        dedupKey: `schedule-published:${schedule.id}`,
        dedupWindowMinutes: 60,
      }),
    );

    await this.realtime
      .publish({
        domain: 'staff',
        eventType: 'schedule_published',
        entityId: schedule.id,
        referenceCode: schedule.title,
        status: schedule.status,
      })
      .catch(() => undefined);

    return schedule;
  }

  async listShifts(
    actor: AuthenticatedUser,
    query: ListShiftsQueryDto,
  ): Promise<ShiftDto[]> {
    this.assertEnabled();
    return this.repo.listShifts({ actor, query });
  }

  async getMySchedule(actor: AuthenticatedUser): Promise<MyScheduleDto> {
    this.assertEnabled();
    const employee = await this.repo.findEmployeeByUserId(actor.id);
    if (!employee) {
      return {
        employee: null,
        shifts: [],
        upcomingHoursTotal: 0,
        availability: [],
        swapRequests: [],
      };
    }

    const [shifts, availability, swapRequests] = await Promise.all([
      this.repo.listShifts({
        actor: { ...actor, role: 'receptionist' }, // يضمن حصر النتائج بورديات المستخدم نفسه فقط
        query: {},
      }),
      this.repo.listAvailability(employee.employeeId),
      this.repo.listSwapRequests({
        actor: { ...actor, role: 'receptionist' },
        query: {},
      }),
    ]);

    const nowMs = Date.now();
    const upcomingHoursTotal = Math.round(
      shifts
        .filter(
          (s) =>
            ['scheduled', 'confirmed', 'in_progress'].includes(s.status) &&
            Date.parse(s.endAt) >= nowMs,
        )
        .reduce((acc, s) => acc + s.durationHours, 0) * 100,
    ) / 100;

    return {
      employee,
      shifts,
      upcomingHoursTotal,
      availability,
      swapRequests,
    };
  }

  async createShift(
    actor: AuthenticatedUser,
    dto: CreateShiftDto,
  ): Promise<ShiftDto> {
    this.assertEnabled();
    const window = this.resolveShiftWindow({
      shiftDate: dto.shiftDate,
      startTime: dto.startTime,
      endTime: dto.endTime,
      crossesMidnight: dto.crossesMidnight,
      startAt: dto.startAt,
      endAt: dto.endAt,
    });

    const created = await this.repo.createShiftAtomic({
      scheduleId: dto.scheduleId,
      employeeId: dto.employeeId,
      shiftDate: dto.shiftDate,
      startAtIso: window.startAtIso,
      endAtIso: window.endAtIso,
      assignedRole: dto.assignedRole,
      station: dto.station,
      notes: dto.notes,
      rules: this.getRules(),
    });

    await this.notifications.notifySafely(() =>
      this.notifications.createNotification({
        userId: created.employeeUserId,
        type: 'shift_published',
        titleAr: `تعيين وردية جديدة بتاريخ ${created.shiftDate}`,
        messageAr: `تم تعيينك في وردية ضمن "${created.scheduleTitle}" (${created.durationHours} ساعة${created.station ? ` — المحطة: ${created.station}` : ''}).`,
        priority: 'normal',
        actionUrl: '/staff/my-schedule',
        relatedEntityType: 'shift',
        relatedEntityId: created.id,
        domainEvent: 'shift.created',
        dedupKey: `shift-created:${created.id}`,
      }),
    );

    this.automation.emitDomainEventSafely({
      eventType: 'shift.created',
      entityType: 'shift',
      entityId: created.id,
      idempotencyKey: `shift.created:${created.id}`,
      triggeredBy: actor.id,
      payload: {
        shiftDate: created.shiftDate,
        department: created.department,
        durationHours: created.durationHours,
      },
    });

    await this.realtime
      .publish({
        domain: 'staff',
        eventType: 'shift_created',
        entityId: created.id,
        referenceCode: created.shiftDate,
        status: created.status,
        customerId: created.employeeUserId,
      })
      .catch(() => undefined);

    return created;
  }

  async updateShift(
    actor: AuthenticatedUser,
    shiftId: string,
    dto: UpdateShiftDto,
  ): Promise<ShiftDto> {
    this.assertEnabled();
    const existing = await this.repo.findShiftById(shiftId);
    if (!existing) {
      throw new NotFoundException({
        statusCode: 404,
        errorCode: 'SHIFT_NOT_FOUND',
        message: 'الوردية المطلوبة غير موجودة',
      });
    }

    let startAtIso: string | undefined;
    let endAtIso: string | undefined;
    if (dto.startAt || dto.endAt || dto.startTime || dto.endTime) {
      const win = this.resolveShiftWindow({
        shiftDate: dto.shiftDate ?? existing.shiftDate,
        startTime: dto.startTime,
        endTime: dto.endTime,
        crossesMidnight: dto.crossesMidnight,
        startAt: dto.startAt,
        endAt: dto.endAt,
      });
      startAtIso = win.startAtIso;
      endAtIso = win.endAtIso;
    }

    const updated = await this.repo.updateShiftAtomic({
      shiftId,
      employeeId: dto.employeeId,
      shiftDate: dto.shiftDate,
      startAtIso,
      endAtIso,
      assignedRole: dto.assignedRole,
      station: dto.station,
      status: dto.status,
      notes: dto.notes,
      rules: this.getRules(),
    });

    await this.notifications.notifySafely(() =>
      this.notifications.createNotification({
        userId: updated.employeeUserId,
        type: 'shift_published',
        titleAr: `تحديث وردية بتاريخ ${updated.shiftDate}`,
        messageAr: `تم تحديث تفاصيل ورديتك ضمن "${updated.scheduleTitle}" (الحالة: ${updated.statusLabelAr}).`,
        priority: 'normal',
        actionUrl: '/staff/my-schedule',
        relatedEntityType: 'shift',
        relatedEntityId: updated.id,
        domainEvent: 'shift.changed',
      }),
    );

    this.automation.emitDomainEventSafely({
      eventType: 'shift.changed',
      entityType: 'shift',
      entityId: updated.id,
      triggeredBy: actor.id,
      payload: {
        shiftDate: updated.shiftDate,
        status: updated.status,
        department: updated.department,
      },
    });

    await this.realtime
      .publish({
        domain: 'staff',
        eventType: 'shift_updated',
        entityId: updated.id,
        referenceCode: updated.shiftDate,
        status: updated.status,
        customerId: updated.employeeUserId,
      })
      .catch(() => undefined);

    return updated;
  }

  async cancelShift(
    actor: AuthenticatedUser,
    shiftId: string,
    dto: CancelShiftDto,
  ): Promise<ShiftDto> {
    this.assertEnabled();
    const cancelled = await this.repo.cancelShiftAtomic(shiftId, dto.reason);

    await this.notifications.notifySafely(() =>
      this.notifications.createNotification({
        userId: cancelled.employeeUserId,
        type: 'shift_published',
        titleAr: `إلغاء وردية بتاريخ ${cancelled.shiftDate}`,
        messageAr: `تم إلغاء ورديتك ضمن "${cancelled.scheduleTitle}"${dto.reason ? ` — السبب: ${dto.reason}` : ''}.`,
        priority: 'high',
        actionUrl: '/staff/my-schedule',
        relatedEntityType: 'shift',
        relatedEntityId: cancelled.id,
        domainEvent: 'shift.changed',
        dedupKey: `shift-cancelled:${cancelled.id}`,
      }),
    );

    this.automation.emitDomainEventSafely({
      eventType: 'shift.changed',
      entityType: 'shift',
      entityId: cancelled.id,
      triggeredBy: actor.id,
      payload: { shiftDate: cancelled.shiftDate, status: 'cancelled' },
    });

    await this.realtime
      .publish({
        domain: 'staff',
        eventType: 'shift_cancelled',
        entityId: cancelled.id,
        status: 'cancelled',
        customerId: cancelled.employeeUserId,
      })
      .catch(() => undefined);

    return cancelled;
  }

  async listSwapRequests(
    actor: AuthenticatedUser,
    query: ListSwapsQueryDto,
  ): Promise<ShiftSwapRequestDto[]> {
    this.assertEnabled();
    return this.repo.listSwapRequests({ actor, query });
  }

  async createSwapRequest(
    actor: AuthenticatedUser,
    dto: CreateSwapRequestDto,
  ): Promise<ShiftSwapRequestDto> {
    this.assertEnabled();
    const swap = await this.repo.createSwapRequestAtomic({ actor, dto });

    await this.notifications.notifySafely(() =>
      this.notifications.createNotification({
        userId: swap.targetUserId,
        type: 'shift_swap_update',
        titleAr: `طلب تبديل وردية من ${swap.requesterName}`,
        messageAr: `يرغب ${swap.requesterName} في تبديل وردية تاريخ ${swap.requesterShiftDate}. السبب: ${swap.reason}`,
        priority: 'high',
        actionUrl: '/staff/my-schedule',
        relatedEntityType: 'shift_swap',
        relatedEntityId: swap.id,
        domainEvent: 'shift.swap_requested',
        dedupKey: `swap-req:${swap.id}`,
      }),
    );

    await this.realtime
      .publish({
        domain: 'staff',
        eventType: 'shift_swap_requested',
        entityId: swap.id,
        status: swap.status,
        customerId: swap.targetUserId,
      })
      .catch(() => undefined);

    return swap;
  }

  async respondToSwapAsPeer(
    actor: AuthenticatedUser,
    swapId: string,
    dto: PeerSwapDecisionDto,
  ): Promise<ShiftSwapRequestDto> {
    this.assertEnabled();
    const updated = await this.repo.respondToSwapAsPeerAtomic({
      actor,
      swapId,
      decision: dto.decision,
      note: dto.note,
    });

    if (dto.decision === 'accept') {
      await this.notifications.notifySafely(() =>
        this.notifications.dispatchToRoles({
          roles: ['manager', 'owner'],
          type: 'shift_swap_update',
          titleAr: `طلب تبديل وردية بانتظار اعتماد الإدارة`,
          messageAr: `وافق ${updated.targetName} على طلب تبديل وردية ${updated.requesterShiftDate} المقدّم من ${updated.requesterName}، وهو بانتظار موافقة المدير.`,
          priority: 'high',
          actionUrl: '/staff/swaps',
          relatedEntityType: 'shift_swap',
          relatedEntityId: updated.id,
          domainEvent: 'shift.swap_pending_manager',
          dedupKey: `swap-mgr:${updated.id}`,
        }),
      );
    }

    await this.notifications.notifySafely(() =>
      this.notifications.createNotification({
        userId: updated.requesterUserId,
        type: 'shift_swap_update',
        titleAr:
          dto.decision === 'accept'
            ? `وافق زميلك ${updated.targetName} على طلب التبديل`
            : `رفض زميلك ${updated.targetName} طلب التبديل`,
        messageAr:
          dto.decision === 'accept'
            ? `تم رفع طلب تبديل وردية ${updated.requesterShiftDate} إلى الإدارة للاعتماد النهائي.`
            : `لم يوافق الزميل على طلب تبديل وردية ${updated.requesterShiftDate}.`,
        priority: 'normal',
        actionUrl: '/staff/my-schedule',
        relatedEntityType: 'shift_swap',
        relatedEntityId: updated.id,
        domainEvent: 'shift.swap_peer_responded',
      }),
    );

    await this.realtime
      .publish({
        domain: 'staff',
        eventType: 'shift_swap_updated',
        entityId: updated.id,
        status: updated.status,
        customerId: updated.requesterUserId,
      })
      .catch(() => undefined);

    return updated;
  }

  async reviewSwapAsManager(
    actor: AuthenticatedUser,
    swapId: string,
    dto: ManagerSwapDecisionDto,
  ): Promise<ShiftSwapRequestDto> {
    this.assertEnabled();
    const updated = await this.repo.reviewSwapAsManagerAtomic({
      actor,
      swapId,
      decision: dto.decision,
      reviewNotes: dto.reviewNotes,
      rules: this.getRules(),
    });

    const approved = dto.decision === 'approve';
    await this.notifications.notifySafely(() =>
      this.notifications.dispatchToUsers(
        [updated.requesterUserId, updated.targetUserId],
        {
          type: 'shift_swap_update',
          titleAr: approved
            ? `اعتماد وتنفيذ تبديل وردية ${updated.requesterShiftDate}`
            : `رفض إداري لطلب تبديل وردية ${updated.requesterShiftDate}`,
          messageAr: approved
            ? `وافقت الإدارة على تبديل الوردية بين ${updated.requesterName} و${updated.targetName} وتم تحديث الجدول تلقائياً.`
            : `رفضت الإدارة طلب تبديل الوردية${dto.reviewNotes ? ` — ملاحظة: ${dto.reviewNotes}` : ''}.`,
          priority: 'high',
          actionUrl: '/staff/my-schedule',
          relatedEntityType: 'shift_swap',
          relatedEntityId: updated.id,
          domainEvent: approved ? 'shift.swap_approved' : 'shift.swap_rejected',
          dedupKey: `swap-decision:${updated.id}:${dto.decision}`,
        },
      ),
    );

    if (approved) {
      this.automation.emitDomainEventSafely({
        eventType: 'shift.changed',
        entityType: 'shift_swap',
        entityId: updated.id,
        triggeredBy: actor.id,
        payload: {
          swapId: updated.id,
          requesterShiftDate: updated.requesterShiftDate,
          status: 'approved',
        },
      });
    }

    await this.realtime
      .publish({
        domain: 'staff',
        eventType: 'shift_swap_updated',
        entityId: updated.id,
        status: updated.status,
        customerId: updated.requesterUserId,
      })
      .catch(() => undefined);

    return updated;
  }

  async cancelSwapRequest(
    actor: AuthenticatedUser,
    swapId: string,
  ): Promise<ShiftSwapRequestDto> {
    this.assertEnabled();
    return this.repo.cancelSwapRequestAtomic({ actor, swapId });
  }
}
