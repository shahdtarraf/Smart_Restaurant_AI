import { BadRequestException, NotFoundException } from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';
import type { AuthenticatedUser } from '../auth/auth.types.js';
import type { OperationsRealtimePublisher } from '../common/operations-realtime.service.js';
import type { TablesRepository } from './tables.repository.js';
import { TablesService } from './tables.service.js';
import type { TableSummaryDto } from './tables.types.js';

const managerActor: AuthenticatedUser = {
  id: '00000000-0000-0000-0000-000000000002',
  authUserId: '00000000-0000-0000-0000-000000000002',
  email: 'mgr@test.local',
  fullName: 'مدير الصالة',
  role: 'manager',
  accountStatus: 'active',
  accessToken: 'tok',
};

const customerActor: AuthenticatedUser = {
  ...managerActor,
  id: '00000000-0000-0000-0000-000000000099',
  role: 'customer',
};

const sampleTable: TableSummaryDto = {
  id: '11111111-1111-1111-1111-111111111111',
  tableNumber: 7,
  label: 'طاولة 7',
  capacity: 4,
  zone: 'indoor',
  zoneLabelAr: 'الصالة الداخلية',
  status: 'available',
  statusLabelAr: 'متاحة',
  isActive: true,
  description: null,
  section: null,
  floorX: 225,
  floorY: 40,
  shape: 'rectangle',
  shapeLabelAr: 'مستطيلة',
  activeOrderCount: 1,
  activeOrderNumber: 'ORD-20261219-ABC123',
  nextReservationId: '22222222-2222-2222-2222-222222222222',
  nextReservationCode: 'RES-999',
  nextReservationFrom: '2026-12-20T18:00:00.000Z',
  nextReservationUntil: '2026-12-20T19:30:00.000Z',
  nextReservationPartySize: 4,
  createdAt: '2026-12-19T10:00:00.000Z',
  updatedAt: '2026-12-19T10:00:00.000Z',
};

function makeService(overrides: Partial<TablesRepository> = {}) {
  const repo: TablesRepository = {
    listTables: vi.fn().mockResolvedValue([sampleTable]),
    getTableDetail: vi.fn().mockResolvedValue(null),
    createTable: vi.fn().mockResolvedValue(sampleTable),
    updateTable: vi.fn().mockResolvedValue(sampleTable),
    updateTableStatus: vi
      .fn()
      .mockResolvedValue({ ...sampleTable, status: 'cleaning' }),
    deactivateTable: vi
      .fn()
      .mockResolvedValue({ ...sampleTable, isActive: false, status: 'out_of_service' }),
    saveFloorPlanLayout: vi.fn().mockResolvedValue([sampleTable]),
    evaluateAvailability: vi.fn().mockResolvedValue({
      availableTables: [
        {
          ...sampleTable,
          isAvailableForWindow: true,
          conflictReasons: [],
          fitScore: 135,
        },
      ],
      unavailableTables: [
        {
          ...sampleTable,
          id: '33333333-3333-3333-3333-333333333333',
          tableNumber: 8,
          isAvailableForWindow: false,
          conflictReasons: ['محجوزة في الفترة المتداخلة (RES-SECRET)'],
          fitScore: 0,
        },
      ],
      recommendedTableId: sampleTable.id,
    }),
    ...overrides,
  };
  const publishMock = vi.fn().mockResolvedValue(undefined);
  const realtime = {
    publish: publishMock,
  } as unknown as OperationsRealtimePublisher;
  return { service: new TablesService(repo, realtime), repo, publishMock };
}

describe('TablesService', () => {
  it('ينشئ طاولة ويصدر حدث البث اللحظي table_created', async () => {
    const { service, publishMock } = makeService();
    const res = await service.createTable(managerActor, {
      tableNumber: 7,
      label: 'طاولة 7',
      capacity: 4,
      zone: 'indoor',
    });
    expect(res.tableNumber).toBe(7);
    expect(publishMock).toHaveBeenCalledWith(
      expect.objectContaining({
        domain: 'tables',
        eventType: 'table_created',
        entityId: sampleTable.id,
      }),
    );
  });

  it('يرفض استعلام التوفر عند تمرير مدة غير صالحة خارج النطاق', async () => {
    const { service } = makeService();
    await expect(
      service.checkAvailability(managerActor, {
        date: '2026-12-20',
        startTime: '20:00',
        durationMinutes: 10,
        partySize: 4,
      }),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('يحجب رموز الحجوزات وأرقام الطلبات التشغيلية عن دور customer في نتائج التوفر', async () => {
    const { service } = makeService();
    const res = await service.checkAvailability(customerActor, {
      date: '2026-12-20',
      startTime: '20:00',
      durationMinutes: 90,
      partySize: 4,
      zone: 'indoor',
    });
    expect(res.availableTables[0].activeOrderNumber).toBeNull();
    expect(res.availableTables[0].nextReservationCode).toBeNull();
    expect(res.unavailableTables[0].conflictReasons[0]).not.toContain('RES-SECRET');
  });

  it('يرمي NotFoundException عند طلب تفاصيل طاولة غير موجودة', async () => {
    const { service } = makeService();
    await expect(
      service.getTableDetail(managerActor, sampleTable.id),
    ).rejects.toBeInstanceOf(NotFoundException);
  });
});
