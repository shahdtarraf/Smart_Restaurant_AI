import { BadRequestException, NotFoundException } from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';
import type { AuthenticatedUser } from '../auth/auth.types.js';
import type { OperationsRealtimePublisher } from '../common/operations-realtime.service.js';
import type { TablesService } from '../tables/tables.service.js';
import type { ReservationsRepository } from './reservations.repository.js';
import { ReservationsService } from './reservations.service.js';
import type { ReservationDetailDto } from './reservations.types.js';

const recActor: AuthenticatedUser = {
  id: '00000000-0000-0000-0000-000000000004',
  authUserId: '00000000-0000-0000-0000-000000000004',
  email: 'rec@test.local',
  fullName: 'موظف الاستقبال',
  role: 'receptionist',
  accountStatus: 'active',
  accessToken: 'tok',
};

const sampleDetail: ReservationDetailDto = {
  id: 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',
  confirmationCode: 'RES-261220-AB12C',
  customerId: 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb',
  isGuestReservation: false,
  customerName: 'سامر الشامي',
  customerPhone: '+963933001122',
  customerEmail: 'samer@test.local',
  tableId: '11111111-1111-1111-1111-111111111111',
  tableNumber: 4,
  tableLabel: 'طاولة 4',
  tableCapacity: 4,
  tableZone: 'indoor',
  partySize: 4,
  preferredZone: 'indoor',
  preferredZoneLabelAr: 'الصالة الداخلية',
  reservedFrom: '2026-12-20T17:00:00.000Z',
  reservedUntil: '2026-12-20T18:30:00.000Z',
  durationMinutes: 90,
  localDate: '2026-12-20',
  localStartTime: '20:00',
  localEndTime: '21:30',
  crossesMidnight: false,
  gracePeriodMinutes: 15,
  status: 'confirmed',
  statusLabelAr: 'مؤكد',
  specialRequests: null,
  reservationNotes: null,
  cancellationReason: null,
  reminderSentAt: null,
  seatedAt: null,
  cancelledAt: null,
  createdBy: recActor.id,
  createdByName: recActor.fullName,
  createdAt: '2026-12-19T12:00:00.000Z',
  updatedAt: '2026-12-19T12:00:00.000Z',
  auditEvents: [],
  linkedOrders: [],
};

function makeService(overrides: Partial<ReservationsRepository> = {}) {
  const createReservationAtomic = vi.fn().mockResolvedValue(sampleDetail);
  const repo: ReservationsRepository = {
    createReservationAtomic,
    listReservations: vi.fn().mockResolvedValue({
      items: [sampleDetail],
      total: 1,
      page: 1,
      pageSize: 20,
      totalPages: 1,
    }),
    getReservationCalendar: vi.fn().mockResolvedValue({
      fromDate: '2026-12-20',
      toDate: '2026-12-26',
      restaurantTimezone: 'Asia/Damascus',
      items: [sampleDetail],
    }),
    getReservationSummaryKpis: vi.fn().mockResolvedValue({
      restaurantDate: '2026-12-20',
      restaurantTimezone: 'Asia/Damascus',
      todayTotal: 1,
      upcomingCount: 1,
      pendingCount: 0,
      confirmedCount: 1,
      seatedCount: 0,
      completedTodayCount: 0,
      cancelledCount: 0,
      noShowCount: 0,
      noShowRatePct: 0,
      totalGuestsToday: 4,
    }),
    getReservationDetail: vi.fn().mockResolvedValue(sampleDetail),
    updateReservationAtomic: vi.fn().mockResolvedValue(sampleDetail),
    confirmReservationAtomic: vi.fn().mockResolvedValue(sampleDetail),
    assignTableAtomic: vi.fn().mockResolvedValue(sampleDetail),
    seatReservationAtomic: vi
      .fn()
      .mockResolvedValue({ ...sampleDetail, status: 'seated' }),
    completeReservationAtomic: vi
      .fn()
      .mockResolvedValue({ ...sampleDetail, status: 'completed' }),
    cancelReservationAtomic: vi
      .fn()
      .mockResolvedValue({ ...sampleDetail, status: 'cancelled' }),
    markNoShowAtomic: vi
      .fn()
      .mockResolvedValue({ ...sampleDetail, status: 'no_show' }),
    ...overrides,
  };
  const tablesService = {
    checkAvailability: vi.fn(),
  } as unknown as TablesService;
  const publishMock = vi.fn().mockResolvedValue(undefined);
  const realtime = {
    publish: publishMock,
  } as unknown as OperationsRealtimePublisher;
  return {
    service: new ReservationsService(repo, tablesService, realtime),
    createReservationAtomic,
    publishMock,
  };
}

describe('ReservationsService', () => {
  it('ينشئ حجزاً باستخدام تاريخ ووقت محليين للمطعم ويصدر حدث البث اللحظي', async () => {
    const { service, createReservationAtomic, publishMock } = makeService();
    const res = await service.createReservation(recActor, {
      customerId: sampleDetail.customerId,
      partySize: 4,
      preferredZone: 'indoor',
      reservationDate: '2026-12-20',
      startTime: '20:00',
      durationMinutes: 90,
    });
    expect(res.confirmationCode).toBe(sampleDetail.confirmationCode);
    expect(createReservationAtomic).toHaveBeenCalledWith(
      expect.objectContaining({
        reservedFromIso: '2026-12-20T17:00:00.000Z',
        reservedUntilIso: '2026-12-20T18:30:00.000Z',
      }),
    );
    expect(publishMock).toHaveBeenCalledWith(
      expect.objectContaining({
        domain: 'reservations',
        eventType: 'reservation_created',
      }),
    );
  });

  it('يرفض مدة حجز غير صالحة خارج النطاق المضبوط', async () => {
    const { service } = makeService();
    await expect(
      service.createReservation(recActor, {
        customerId: sampleDetail.customerId,
        partySize: 2,
        reservationDate: '2026-12-20',
        startTime: '20:00',
        durationMinutes: 500,
      }),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('يرمي NotFoundException عند عدم وجود الحجز', async () => {
    const { service } = makeService({
      getReservationDetail: vi.fn().mockResolvedValue(null),
    });
    await expect(
      service.getReservationDetail(recActor, sampleDetail.id),
    ).rejects.toBeInstanceOf(NotFoundException);
  });
});
