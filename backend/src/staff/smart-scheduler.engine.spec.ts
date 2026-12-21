import { describe, expect, it } from 'vitest';
import { generateSmartScheduleProposal } from './smart-scheduler.engine.js';
import type { EmployeeAvailabilitySlotDto, StaffMemberDto } from './staff.types.js';

function makeEmployee(overrides: Partial<StaffMemberDto>): StaffMemberDto {
  return {
    employeeId: '00000000-0000-0000-0000-000000000001',
    userId: '10000000-0000-0000-0000-000000000001',
    fullName: 'طاهي أول',
    email: 'chef1@example.com',
    role: 'kitchen_staff',
    accountStatus: 'active',
    employeeCode: 'EMP-01',
    jobTitle: 'طاهي مشويات',
    department: 'kitchen',
    kitchenStation: 'grill',
    employmentType: 'full_time',
    maxWeeklyHours: 48,
    skills: ['grill'],
    hireDate: '2026-01-01',
    isActive: true,
    availabilitySlotsCount: 1,
    ...overrides,
  };
}

const resolveWindow = ({
  shiftDate,
  startTime,
  endTime,
}: {
  shiftDate: string;
  startTime: string;
  endTime: string;
  crossesMidnight: boolean;
}) => {
  const startAtIso = `${shiftDate}T${startTime}:00.000Z`;
  const endAtIso = `${shiftDate}T${endTime}:00.000Z`;
  const durationHours =
    (Date.parse(endAtIso) - Date.parse(startAtIso)) / 3_600_000;
  return { startAtIso, endAtIso, durationHours };
};

describe('generateSmartScheduleProposal', () => {
  it('assigns qualified available staff based on demand & peak hours and balances workload', () => {
    const employees: StaffMemberDto[] = [
      makeEmployee({
        employeeId: '00000000-0000-0000-0000-000000000001',
        fullName: 'طاهي أ',
        role: 'kitchen_staff',
        department: 'kitchen',
      }),
      makeEmployee({
        employeeId: '00000000-0000-0000-0000-000000000002',
        userId: '10000000-0000-0000-0000-000000000002',
        fullName: 'طاهي ب',
        employeeCode: 'EMP-02',
        role: 'kitchen_staff',
        department: 'kitchen',
      }),
      makeEmployee({
        employeeId: '00000000-0000-0000-0000-000000000003',
        userId: '10000000-0000-0000-0000-000000000003',
        fullName: 'موظف استقبال',
        employeeCode: 'EMP-03',
        role: 'receptionist',
        department: 'front_desk',
        kitchenStation: null,
      }),
      makeEmployee({
        employeeId: '00000000-0000-0000-0000-000000000004',
        userId: '10000000-0000-0000-0000-000000000004',
        fullName: 'مسؤول مخزون',
        employeeCode: 'EMP-04',
        role: 'inventory_officer',
        department: 'inventory',
        kitchenStation: null,
      }),
    ];

    const res = generateSmartScheduleProposal({
      periodStart: '2026-12-21',
      periodEnd: '2026-12-22',
      employees,
      availabilities: [],
      existingShifts: [],
      hourlyDemand: [
        { dayOfWeek: 1, hour: 13, avgOrders: 12 },
        { dayOfWeek: 1, hour: 20, avgOrders: 24 },
        { dayOfWeek: 2, hour: 21, avgOrders: 20 },
      ],
      rules: { maxDailyShiftHours: 12, minRestHoursBetweenShifts: 8 },
      resolveWindow,
    });

    expect(res.peakForecastSummary.dataBasis).toBe('historical_orders');
    expect(res.peakForecastSummary.peakHours).toContain(20);
    expect(res.proposedShifts.length).toBeGreaterThanOrEqual(4);
    expect(
      res.proposedShifts.every((s) => s.expectedWorkloadScore >= 20),
    ).toBe(true);
  });

  it('detects availability and overlap conflicts and proposes actionable alternatives', () => {
    const emp1 = makeEmployee({
      employeeId: '00000000-0000-0000-0000-000000000001',
      fullName: 'طاهي مشغول',
    });
    const availabilities: EmployeeAvailabilitySlotDto[] = [
      {
        id: 'a1',
        employeeId: emp1.employeeId,
        dayOfWeek: null,
        specificDate: '2026-12-21',
        startTime: '08:00',
        endTime: '23:30',
        isAvailable: false,
        preferenceWeight: 1,
        notes: 'إجازة',
      },
    ];

    const res = generateSmartScheduleProposal({
      periodStart: '2026-12-21',
      periodEnd: '2026-12-21',
      employees: [emp1],
      availabilities,
      existingShifts: [],
      hourlyDemand: [],
      rules: { maxDailyShiftHours: 12, minRestHoursBetweenShifts: 8 },
      resolveWindow,
    });

    expect(res.conflicts.length).toBeGreaterThan(0);
    expect(res.conflicts[0].alternatives.length).toBeGreaterThan(0);
    expect(
      res.conflicts.some((c) => c.conflictType === 'availability_mismatch'),
    ).toBe(true);
  });
});
