import type { StaffDepartment, UserRole } from '../auth/auth.types.js';
import type {
  EmployeeAvailabilitySlotDto,
  SmartScheduleAlternativeDto,
  SmartScheduleConflictDto,
  SmartScheduleEmployeeSummaryDto,
  SmartSchedulePeakSummaryDto,
  SmartScheduleProposalShiftDto,
  StaffMemberDto,
} from './staff.types.js';

export interface HistoricalHourlyDemandPoint {
  dayOfWeek: number; // 0 (Sun) .. 6 (Sat)
  hour: number; // 0..23
  avgOrders: number;
}

export interface ExistingShiftWindow {
  shiftId: string;
  employeeId: string;
  shiftDate: string;
  startAtMs: number;
  endAtMs: number;
}

export interface SmartSchedulerInput {
  periodStart: string; // YYYY-MM-DD
  periodEnd: string; // YYYY-MM-DD
  employees: StaffMemberDto[];
  availabilities: EmployeeAvailabilitySlotDto[];
  existingShifts: ExistingShiftWindow[];
  hourlyDemand: HistoricalHourlyDemandPoint[];
  rules: {
    maxDailyShiftHours: number;
    minRestHoursBetweenShifts: number;
  };
  /** Converts local date + HH:mm to UTC ISO window */
  resolveWindow: (params: {
    shiftDate: string;
    startTime: string;
    endTime: string;
    crossesMidnight: boolean;
  }) => { startAtIso: string; endAtIso: string; durationHours: number };
}

export interface SmartSchedulerOutput {
  peakForecastSummary: SmartSchedulePeakSummaryDto;
  proposedShifts: SmartScheduleProposalShiftDto[];
  conflicts: SmartScheduleConflictDto[];
  employeeSummaries: SmartScheduleEmployeeSummaryDto[];
}

interface ShiftSlotSpec {
  slotKey: 'morning' | 'evening_peak';
  labelAr: string;
  startTime: string;
  endTime: string;
  crossesMidnight: boolean;
  hours: number[];
  departments: {
    department: StaffDepartment;
    role: UserRole;
    baseHeadcount: number;
    peakBonusHeadcount: number;
    station: string | null;
  }[];
}

const DAILY_SLOTS: ShiftSlotSpec[] = [
  {
    slotKey: 'morning',
    labelAr: 'الوردية الصباحية والغداء',
    startTime: '08:00',
    endTime: '16:00',
    crossesMidnight: false,
    hours: [8, 9, 10, 11, 12, 13, 14, 15],
    departments: [
      {
        department: 'kitchen',
        role: 'kitchen_staff',
        baseHeadcount: 1,
        peakBonusHeadcount: 1,
        station: 'hot_kitchen',
      },
      {
        department: 'front_desk',
        role: 'receptionist',
        baseHeadcount: 1,
        peakBonusHeadcount: 1,
        station: 'front_desk',
      },
      {
        department: 'inventory',
        role: 'inventory_officer',
        baseHeadcount: 1,
        peakBonusHeadcount: 0,
        station: 'warehouse',
      },
    ],
  },
  {
    slotKey: 'evening_peak',
    labelAr: 'وردية المساء والذروة',
    startTime: '16:00',
    endTime: '23:30',
    crossesMidnight: false,
    hours: [16, 17, 18, 19, 20, 21, 22, 23],
    departments: [
      {
        department: 'kitchen',
        role: 'kitchen_staff',
        baseHeadcount: 2,
        peakBonusHeadcount: 1,
        station: 'grill',
      },
      {
        department: 'front_desk',
        role: 'receptionist',
        baseHeadcount: 1,
        peakBonusHeadcount: 1,
        station: 'front_desk',
      },
    ],
  },
];

const DAY_NAMES_AR = [
  'الأحد',
  'الاثنين',
  'الثلاثاء',
  'الأربعاء',
  'الخميس',
  'الجمعة',
  'السبت',
];

function enumerateDates(startDate: string, endDate: string): string[] {
  const dates: string[] = [];
  const cur = new Date(`${startDate}T00:00:00Z`);
  const end = new Date(`${endDate}T00:00:00Z`);
  while (cur.getTime() <= end.getTime() && dates.length < 35) {
    dates.push(cur.toISOString().slice(0, 10));
    cur.setUTCDate(cur.getUTCDate() + 1);
  }
  return dates;
}

function timeToMinutes(hhmm: string): number {
  const parts = hhmm.split(':');
  return Number(parts[0] ?? 0) * 60 + Number(parts[1] ?? 0);
}

function getIsoWeekKey(dateStr: string): string {
  const d = new Date(`${dateStr}T00:00:00Z`);
  const day = d.getUTCDay();
  // Monday-based week start
  const diff = (day + 6) % 7;
  d.setUTCDate(d.getUTCDate() - diff);
  return d.toISOString().slice(0, 10);
}

function checkAvailabilityForSlot(
  empAvailability: EmployeeAvailabilitySlotDto[],
  shiftDate: string,
  dayOfWeek: number,
  startTime: string,
  endTime: string,
): {
  status: 'available_match' | 'explicit_unavailable' | 'unspecified';
  preferenceWeight: number;
} {
  if (empAvailability.length === 0) {
    return { status: 'unspecified', preferenceWeight: 3 };
  }

  const slotStart = timeToMinutes(startTime);
  const slotEnd = timeToMinutes(endTime);

  const dateOverrides = empAvailability.filter(
    (a) => a.specificDate === shiftDate,
  );
  const relevant =
    dateOverrides.length > 0
      ? dateOverrides
      : empAvailability.filter(
          (a) => a.specificDate === null && a.dayOfWeek === dayOfWeek,
        );

  if (relevant.length === 0) {
    return { status: 'explicit_unavailable', preferenceWeight: 1 };
  }

  const blocked = relevant.some((a) => {
    if (a.isAvailable) return false;
    const aStart = timeToMinutes(a.startTime);
    const aEnd = timeToMinutes(a.endTime);
    return aStart < slotEnd && aEnd > slotStart;
  });
  if (blocked) {
    return { status: 'explicit_unavailable', preferenceWeight: 1 };
  }

  const matchingAvailable = relevant.filter((a) => {
    if (!a.isAvailable) return false;
    const aStart = timeToMinutes(a.startTime);
    const aEnd = timeToMinutes(a.endTime);
    // يتقاطع بشكل كافٍ (يغطي على الأقل 50% من الوردية)
    const overlap = Math.min(slotEnd, aEnd) - Math.max(slotStart, aStart);
    return overlap >= (slotEnd - slotStart) * 0.5;
  });

  if (matchingAvailable.length > 0) {
    const bestPref = Math.max(
      ...matchingAvailable.map((a) => a.preferenceWeight),
    );
    return { status: 'available_match', preferenceWeight: bestPref };
  }

  return { status: 'explicit_unavailable', preferenceWeight: 1 };
}

/**
 * محرك جدولة الموظفين الذكي (UC-10 / AD-7 / Seq-10):
 * يحلل أوقات الذروة وتوقعات الطلب، يطابق مؤهلات وتوفر الموظفين، يوازن عبء العمل،
 * يكتشف التعارضات (تداخل/ساعات أسبوعية/راحة/توفر/نقص كادر) ويقترح بدائل عملية واضحة.
 */
export function generateSmartScheduleProposal(
  input: SmartSchedulerInput,
): SmartSchedulerOutput {
  const dates = enumerateDates(input.periodStart, input.periodEnd);
  const activeEmployees = input.employees.filter(
    (e) => e.isActive && e.accountStatus === 'active',
  );

  // 1. بناء خريطة الطلب بالساعة واليوم
  const hasHistoricalData = input.hourlyDemand.length > 0;
  const demandByDowHour = new Map<string, number>();
  const totalsByHour = new Map<number, number>();
  const totalsByDow = new Map<number, number>();

  for (const pt of input.hourlyDemand) {
    demandByDowHour.set(`${pt.dayOfWeek}:${pt.hour}`, pt.avgOrders);
    totalsByHour.set(pt.hour, (totalsByHour.get(pt.hour) ?? 0) + pt.avgOrders);
    totalsByDow.set(
      pt.dayOfWeek,
      (totalsByDow.get(pt.dayOfWeek) ?? 0) + pt.avgOrders,
    );
  }

  // ساعات الذروة (أعلى 4 ساعات طلباً أو ساعات الذروة الافتراضية للمطعم 13, 19, 20, 21)
  const peakHours: number[] = hasHistoricalData
    ? [...totalsByHour.entries()]
        .sort((a, b) => b[1] - a[1])
        .slice(0, 4)
        .map(([h]) => h)
        .sort((a, b) => a - b)
    : [13, 19, 20, 21];

  const peakDaysOfWeek: string[] = hasHistoricalData
    ? [...totalsByDow.entries()]
        .sort((a, b) => b[1] - a[1])
        .slice(0, 2)
        .map(([dow]) => DAY_NAMES_AR[dow] ?? String(dow))
    : ['الخميس', 'الجمعة'];

  const avgDailyHistorical = hasHistoricalData
    ? [...totalsByDow.values()].reduce((s, v) => s + v, 0) /
      Math.max(1, totalsByDow.size)
    : 28;

  // تجميع التوفر والورديات الحالية لكل موظف
  const availByEmp = new Map<string, EmployeeAvailabilitySlotDto[]>();
  for (const slot of input.availabilities) {
    const arr = availByEmp.get(slot.employeeId) ?? [];
    arr.push(slot);
    availByEmp.set(slot.employeeId, arr);
  }

  const assignedWindowsByEmp = new Map<
    string,
    { startAtMs: number; endAtMs: number; weekKey: string; hours: number }[]
  >();
  for (const emp of activeEmployees) {
    assignedWindowsByEmp.set(emp.employeeId, []);
  }
  for (const ex of input.existingShifts) {
    const arr = assignedWindowsByEmp.get(ex.employeeId) ?? [];
    const hours = (ex.endAtMs - ex.startAtMs) / 3_600_000;
    arr.push({
      startAtMs: ex.startAtMs,
      endAtMs: ex.endAtMs,
      weekKey: getIsoWeekKey(ex.shiftDate),
      hours,
    });
    assignedWindowsByEmp.set(ex.employeeId, arr);
  }

  const proposedShifts: SmartScheduleProposalShiftDto[] = [];
  const conflicts: SmartScheduleConflictDto[] = [];
  const dailyForecasts: SmartSchedulePeakSummaryDto['dailyForecasts'] = [];

  const minRestMs = input.rules.minRestHoursBetweenShifts * 3_600_000;

  for (const shiftDate of dates) {
    const dow = new Date(`${shiftDate}T00:00:00Z`).getUTCDay();
    const isWeekendPeak = dow === 4 || dow === 5 || dow === 6;

    const expectedOrdersForDay = hasHistoricalData
      ? Math.max(
          5,
          Math.round(totalsByDow.get(dow) ?? avgDailyHistorical),
        )
      : isWeekendPeak
        ? 42
        : 24;

    const isPeakDay = expectedOrdersForDay >= avgDailyHistorical * 1.1;

    dailyForecasts.push({
      date: shiftDate,
      dayNameAr: DAY_NAMES_AR[dow] ?? shiftDate,
      expectedOrders: expectedOrdersForDay,
      isPeakDay,
    });

    for (const slot of DAILY_SLOTS) {
      const slotExpectedOrders = hasHistoricalData
        ? Math.round(
            slot.hours.reduce(
              (sum, h) => sum + (demandByDowHour.get(`${dow}:${h}`) ?? 0),
              0,
            ),
          )
        : Math.round(
            expectedOrdersForDay *
              (slot.slotKey === 'evening_peak' ? 0.62 : 0.38),
          );

      const isPeakSlot =
        slot.slotKey === 'evening_peak' ||
        isPeakDay ||
        slotExpectedOrders >= Math.max(15, avgDailyHistorical * 0.55);

      const resolvedWin = input.resolveWindow({
        shiftDate,
        startTime: slot.startTime,
        endTime: slot.endTime,
        crossesMidnight: slot.crossesMidnight,
      });
      const startAtMs = Date.parse(resolvedWin.startAtIso);
      const endAtMs = Date.parse(resolvedWin.endAtIso);
      const weekKey = getIsoWeekKey(shiftDate);

      for (const req of slot.departments) {
        const requiredCount =
          req.baseHeadcount + (isPeakSlot ? req.peakBonusHeadcount : 0);

        const qualifiedPool = activeEmployees.filter(
          (e) =>
            e.department === req.department ||
            e.role === req.role ||
            (req.department === 'kitchen' && e.role === 'kitchen_staff') ||
            (req.department === 'front_desk' && e.role === 'receptionist') ||
            (req.department === 'inventory' && e.role === 'inventory_officer'),
        );

        const chosenThisSlot = new Set<string>();
        let assignedCount = 0;

        for (let seatIdx = 0; seatIdx < requiredCount; seatIdx++) {
          const candidates: {
            emp: StaffMemberDto;
            score: number;
            availStatus: 'available_match' | 'unspecified';
            prefWeight: number;
            weeklyHoursUsed: number;
          }[] = [];

          const rejectedReasons: {
            emp: StaffMemberDto;
            reason:
              | 'overlap_conflict'
              | 'weekly_hours_limit'
              | 'insufficient_rest'
              | 'availability_mismatch';
            detailAr: string;
          }[] = [];

          for (const emp of qualifiedPool) {
            if (chosenThisSlot.has(emp.employeeId)) continue;

            const windows = assignedWindowsByEmp.get(emp.employeeId) ?? [];
            const hasOverlap = windows.some(
              (w) => w.startAtMs < endAtMs && w.endAtMs > startAtMs,
            );
            if (hasOverlap) {
              rejectedReasons.push({
                emp,
                reason: 'overlap_conflict',
                detailAr: `الموظف ${emp.fullName} لديه وردية متداخلة في نفس التوقيت`,
              });
              continue;
            }

            const hasRestViolation = windows.some(
              (w) =>
                (startAtMs >= w.endAtMs && startAtMs - w.endAtMs < minRestMs) ||
                (w.startAtMs >= endAtMs && w.startAtMs - endAtMs < minRestMs),
            );
            if (hasRestViolation) {
              rejectedReasons.push({
                emp,
                reason: 'insufficient_rest',
                detailAr: `الموظف ${emp.fullName} لا يملك فترة راحة كافية (${input.rules.minRestHoursBetweenShifts} ساعات)`,
              });
              continue;
            }

            const weeklyHoursUsed = windows
              .filter((w) => w.weekKey === weekKey)
              .reduce((sum, w) => sum + w.hours, 0);
            if (
              weeklyHoursUsed + resolvedWin.durationHours >
              emp.maxWeeklyHours
            ) {
              rejectedReasons.push({
                emp,
                reason: 'weekly_hours_limit',
                detailAr: `الموظف ${emp.fullName} سيبلغ الحد الأسبوعي (${emp.maxWeeklyHours} ساعة)`,
              });
              continue;
            }

            const avail = checkAvailabilityForSlot(
              availByEmp.get(emp.employeeId) ?? [],
              shiftDate,
              dow,
              slot.startTime,
              slot.endTime,
            );
            if (avail.status === 'explicit_unavailable') {
              rejectedReasons.push({
                emp,
                reason: 'availability_mismatch',
                detailAr: `الموظف ${emp.fullName} غير متاح في ${DAY_NAMES_AR[dow]} (${slot.startTime}–${slot.endTime})`,
              });
              continue;
            }

            // حساب درجة الترشح: تطابق الدور والمحطة + التوفر + التفضيل + موازنة عبء العمل
            const exactDeptBonus = emp.department === req.department ? 25 : 10;
            const availBonus = avail.status === 'available_match' ? 20 : 8;
            const prefBonus = avail.preferenceWeight * 4;
            const stationBonus =
              req.station &&
              emp.kitchenStation &&
              emp.kitchenStation.toLowerCase().includes(req.station)
                ? 10
                : 0;
            const utilizationRatio =
              weeklyHoursUsed / Math.max(1, emp.maxWeeklyHours);
            const balanceBonus = Math.max(0, (1 - utilizationRatio) * 35);

            candidates.push({
              emp,
              score:
                exactDeptBonus +
                availBonus +
                prefBonus +
                stationBonus +
                balanceBonus,
              availStatus: avail.status,
              prefWeight: avail.preferenceWeight,
              weeklyHoursUsed,
            });
          }

          candidates.sort((a, b) => b.score - a.score);
          const best = candidates[0];

          if (best) {
            chosenThisSlot.add(best.emp.employeeId);
            assignedCount += 1;

            const windows =
              assignedWindowsByEmp.get(best.emp.employeeId) ?? [];
            windows.push({
              startAtMs,
              endAtMs,
              weekKey,
              hours: resolvedWin.durationHours,
            });
            assignedWindowsByEmp.set(best.emp.employeeId, windows);

            const expectedWorkloadScore = Math.min(
              100,
              Math.max(
                20,
                Math.round(
                  (slotExpectedOrders / Math.max(1, requiredCount)) * 4.5 +
                    (isPeakSlot ? 20 : 0),
                ),
              ),
            );

            proposedShifts.push({
              employeeId: best.emp.employeeId,
              employeeName: best.emp.fullName,
              employeeCode: best.emp.employeeCode,
              department: best.emp.department,
              assignedRole: req.role,
              station: best.emp.kitchenStation ?? req.station,
              shiftDate,
              startTime: slot.startTime,
              endTime: slot.endTime,
              startAt: resolvedWin.startAtIso,
              endAt: resolvedWin.endAtIso,
              durationHours: resolvedWin.durationHours,
              expectedWorkloadScore,
              slotLabelAr: slot.labelAr,
              rationaleAr:
                best.availStatus === 'available_match'
                  ? `متطابق مع التوفر والمؤهل (${slot.labelAr}) مع توازن ساعات العمل (${Math.round(best.weeklyHoursUsed + resolvedWin.durationHours)}/${best.emp.maxWeeklyHours} س)`
                  : `متاح تشغيلياً ومؤهل لقسم ${req.department} (توازن الساعات ${Math.round(best.weeklyHoursUsed + resolvedWin.durationHours)}/${best.emp.maxWeeklyHours} س)`,
            });
          } else {
            // كشف التعارض واقتراح حلول بديلة واضحة
            const primaryReason =
              rejectedReasons[0]?.reason ??
              (qualifiedPool.length === 0
                ? 'role_skill_gap'
                : 'understaffed_peak');

            const alternatives: SmartScheduleAlternativeDto[] = [];

            // بديل 1: ترشيح موظف من قسم مجاور متاح في نفس التوقيت
            const crossDeptCandidates = activeEmployees.filter((e) => {
              if (chosenThisSlot.has(e.employeeId)) return false;
              if (qualifiedPool.some((q) => q.employeeId === e.employeeId)) {
                return false;
              }
              if (e.role === 'owner') return false;
              const ws = assignedWindowsByEmp.get(e.employeeId) ?? [];
              const ov = ws.some(
                (w) => w.startAtMs < endAtMs && w.endAtMs > startAtMs,
              );
              const hrs = ws
                .filter((w) => w.weekKey === weekKey)
                .reduce((s, w) => s + w.hours, 0);
              return !ov && hrs + resolvedWin.durationHours <= e.maxWeeklyHours;
            });

            if (crossDeptCandidates[0]) {
              alternatives.push({
                type: 'reassign_employee',
                labelAr: `تغطية مؤقتة عبر الموظف ${crossDeptCandidates[0].fullName} (${crossDeptCandidates[0].jobTitle}) المتاح في نفس الفترة`,
                candidateEmployeeId: crossDeptCandidates[0].employeeId,
                candidateEmployeeName: crossDeptCandidates[0].fullName,
              });
            }

            // بديل 2: تقسيم الوردية أو تعديل نافذة الذروة
            if (slot.slotKey === 'evening_peak') {
              alternatives.push({
                type: 'split_shift',
                labelAr: `تغطية ذروة المساء فقط بنافذة قصيرة (18:00–22:00) لتقليل الضغط على الحد الأسبوعي وفترة الراحة`,
                suggestedStartTime: '18:00',
                suggestedEndTime: '22:00',
              });
            } else {
              alternatives.push({
                type: 'adjust_window',
                labelAr: `تعديل بداية الوردية الصباحية إلى (10:00–16:00) لتأمين ساعات الراحة القانونية`,
                suggestedStartTime: '10:00',
                suggestedEndTime: '16:00',
              });
            }

            // بديل 3: مراجعة توفر الموظف المرفوض
            if (rejectedReasons[0]) {
              alternatives.push({
                type: 'overtime_review',
                labelAr: `مراجعة استثناء إداري أو تحديث توفر ${rejectedReasons[0].emp.fullName} (${rejectedReasons[0].detailAr})`,
                candidateEmployeeId: rejectedReasons[0].emp.employeeId,
                candidateEmployeeName: rejectedReasons[0].emp.fullName,
              });
            }

            conflicts.push({
              conflictType: primaryReason,
              severity: isPeakSlot ? 'high' : 'medium',
              shiftDate,
              slotLabelAr: slot.labelAr,
              department: req.department,
              assignedRole: req.role,
              requiredHeadcount: requiredCount,
              assignedHeadcount: assignedCount,
              messageAr:
                qualifiedPool.length === 0
                  ? `لا يوجد موظفون نشطون مؤهلون لقسم (${req.department}) لتغطية ${slot.labelAr} بتاريخ ${shiftDate}.`
                  : `تعذّر تغطية المقعد ${seatIdx + 1}/${requiredCount} في ${slot.labelAr} بتاريخ ${shiftDate} (${rejectedReasons[0]?.detailAr ?? 'نقص توفر الكادر'}).`,
              alternatives,
            });
            break;
          }
        }
      }
    }
  }

  // 3. ملخص توزيع عبء العمل لكل موظف
  const employeeSummaries: SmartScheduleEmployeeSummaryDto[] =
    activeEmployees.map((emp) => {
      const empProposed = proposedShifts.filter(
        (s) => s.employeeId === emp.employeeId,
      );
      const proposedHours = Number(
        empProposed.reduce((s, x) => s + x.durationHours, 0).toFixed(2),
      );
      const avgWorkload =
        empProposed.length > 0
          ? Math.round(
              empProposed.reduce((s, x) => s + x.expectedWorkloadScore, 0) /
                empProposed.length,
            )
          : 0;
      const periodWeeks = Math.max(1, dates.length / 7);
      const maxPeriodHours = emp.maxWeeklyHours * periodWeeks;
      return {
        employeeId: emp.employeeId,
        employeeName: emp.fullName,
        department: emp.department,
        role: emp.role,
        proposedShiftsCount: empProposed.length,
        proposedHours,
        maxWeeklyHours: emp.maxWeeklyHours,
        utilizationPct: Number(
          Math.min(100, (proposedHours / Math.max(1, maxPeriodHours)) * 100).toFixed(
            1,
          ),
        ),
        avgWorkloadScore: avgWorkload,
      };
    });

  return {
    peakForecastSummary: {
      dataBasis: hasHistoricalData ? 'historical_orders' : 'baseline_defaults',
      peakHours,
      peakDaysOfWeek,
      avgExpectedDailyOrders: Math.round(avgDailyHistorical),
      dailyForecasts,
    },
    proposedShifts,
    conflicts,
    employeeSummaries,
  };
}
