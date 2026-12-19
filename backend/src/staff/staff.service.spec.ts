import { ForbiddenException, ServiceUnavailableException } from '@nestjs/common';
import type { ConfigService } from '@nestjs/config';
import { describe, expect, it, vi } from 'vitest';
import type { AuthenticatedUser } from '../auth/auth.types.js';
import type { AutomationService } from '../automation/automation.service.js';
import type { OperationsRealtimePublisher } from '../common/operations-realtime.service.js';
import type { AppConfig } from '../config/configuration.js';
import type { NotificationsService } from '../notifications/notifications.service.js';
import type { StaffRepository } from './staff.repository.js';
import { StaffSchedulingService } from './staff.service.js';

function makeConfig(overrides: Record<string, unknown> = {}) {
  const map: Record<string, unknown> = {
    'scheduling.enabled': true,
    'scheduling.maxDailyShiftHours': 12,
    'scheduling.minRestHoursBetweenShifts': 8,
    'restaurant.timezone': 'Asia/Damascus',
    ...overrides,
  };
  return {
    get: vi.fn((k: string) => map[k]),
  } as unknown as ConfigService<AppConfig, true>;
}

function makeActor(
  role: AuthenticatedUser['role'] = 'manager',
  id = '11111111-1111-4111-8111-111111111111',
): AuthenticatedUser {
  return {
    id,
    authUserId: id,
    email: `${role}@smart-restaurant.test`,
    fullName: 'مستخدم اختبار',
    role,
    accountStatus: 'active',
  };
}

describe('StaffSchedulingService', () => {
  it('يحوّل نافذة الوردية المحلية (بما فيها العابرة لمنتصف الليل) إلى UTC بدقة توقيت المطعم', () => {
    const service = new StaffSchedulingService(
      {} as StaffRepository,
      {} as NotificationsService,
      {} as AutomationService,
      {} as OperationsRealtimePublisher,
      makeConfig(),
    );

    const dayShift = service.resolveShiftWindow({
      shiftDate: '2026-12-20',
      startTime: '08:00',
      endTime: '16:00',
    });
    expect(dayShift.startAtIso).toBe('2026-12-20T05:00:00.000Z');
    expect(dayShift.endAtIso).toBe('2026-12-20T13:00:00.000Z');

    const overnightShift = service.resolveShiftWindow({
      shiftDate: '2026-12-20',
      startTime: '20:00',
      endTime: '02:00',
      crossesMidnight: true,
    });
    expect(overnightShift.startAtIso).toBe('2026-12-20T17:00:00.000Z');
    expect(overnightShift.endAtIso).toBe('2026-12-20T23:00:00.000Z');
  });

  it('يمنع الموظف العادي من تعديل توفر موظف آخر ويرفع 403', async () => {
    const repo = {
      findEmployeeById: vi.fn().mockResolvedValue({
        employeeId: 'emp-other',
        userId: '22222222-2222-4222-8222-222222222222',
      }),
    } as unknown as StaffRepository;

    const service = new StaffSchedulingService(
      repo,
      {} as NotificationsService,
      {} as AutomationService,
      {} as OperationsRealtimePublisher,
      makeConfig(),
    );

    await expect(
      service.replaceEmployeeAvailability(
        makeActor('kitchen_staff', '11111111-1111-4111-8111-111111111111'),
        'emp-other',
        { slots: [] },
      ),
    ).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('يعيد 503 عند تعطيل STAFF_SCHEDULING_ENABLED في البيئة', async () => {
    const service = new StaffSchedulingService(
      {} as StaffRepository,
      {} as NotificationsService,
      {} as AutomationService,
      {} as OperationsRealtimePublisher,
      makeConfig({ 'scheduling.enabled': false }),
    );

    await expect(service.listEmployees()).rejects.toBeInstanceOf(
      ServiceUnavailableException,
    );
  });
});
