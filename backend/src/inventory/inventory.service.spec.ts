import { NotFoundException } from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';
import type { AuthenticatedUser } from '../auth/auth.types.js';
import {
  buildStructuredTransactionNotes,
  type InventoryRepository,
  parseStructuredTransactionNotes,
} from './inventory.repository.js';
import { InventoryService } from './inventory.service.js';
import type {
  IngredientStockDetailDto,
  InventoryMovementDto,
  InventoryStockItemDto,
} from './inventory.types.js';

function makeActor(role: AuthenticatedUser['role']): AuthenticatedUser {
  return {
    id: `actor-${role}`,
    authUserId: `auth-${role}`,
    email: `${role}@restaurant.test`,
    fullName: `موظف ${role}`,
    role,
    accountStatus: 'active',
    accessToken: 'tok',
  };
}

function sampleStockItem(): InventoryStockItemDto {
  return {
    ingredientId: '11111111-1111-4111-8111-111111111111',
    code: 'ING-FLOUR',
    nameAr: 'دقيق أبيض فاخر',
    nameEn: 'Flour',
    unit: 'kg',
    unitLabelAr: 'كيلوغرام (kg)',
    storageCategory: 'dry',
    supplierName: 'مطاحن الشام',
    allergenInfo: 'غلوتين',
    isPerishable: true,
    shelfLifeDays: 180,
    isActive: true,
    onHandQty: 50,
    reservedQty: 0,
    availableQty: 50,
    minThreshold: 10,
    criticalThreshold: 4,
    targetParLevel: 60,
    stockStatus: 'normal',
    stockStatusLabelAr: 'طبيعي',
    lastRestockedAt: '2026-12-13T10:00:00.000Z',
    lastCountedAt: null,
    estimatedExpiryDate: '2027-06-11T10:00:00.000Z',
    daysUntilEstimatedExpiry: 180,
    shelfLifeState: 'healthy',
    usedInRecipesCount: 2,
    unitCost: 12.5,
    totalValuation: 625,
    updatedAt: '2026-12-13T10:00:00.000Z',
  };
}

function sampleMovement(): InventoryMovementDto {
  return {
    id: '22222222-2222-4222-8222-222222222222',
    ingredientId: '11111111-1111-4111-8111-111111111111',
    ingredientCode: 'ING-FLOUR',
    ingredientNameAr: 'دقيق أبيض فاخر',
    unit: 'kg',
    unitLabelAr: 'كيلوغرام (kg)',
    transactionType: 'restock',
    transactionTypeLabelAr: 'توريد واستلام مخزني',
    operationalSubtype: 'restock',
    operationalSubtypeLabelAr: 'توريد واستلام مخزني',
    quantityDelta: 50,
    onHandBefore: 0,
    onHandAfter: 50,
    reservedBefore: 0,
    reservedAfter: 0,
    unitCostSnapshot: 12.5,
    totalMovementCost: 625,
    supplierName: 'مطاحن الشام',
    invoiceReference: 'INV-100',
    reason: 'توريد دقيق',
    idempotencyKey: 'idem_0001',
    performedByUserId: 'actor-inventory_officer',
    performedByName: 'موظف مخزون',
    createdAt: '2026-12-13T10:00:00.000Z',
  };
}

describe('Inventory Ledger Structured Notes & Service Orchestration', () => {
  it('يرمّز ويفكّك وسوم دفتر الأستاذ (SUBTYPE, IDEMPOTENCY, SUPPLIER, REF) بدقة ويزيل المحارف المحجوزة', () => {
    const encoded = buildStructuredTransactionNotes({
      subtype: 'damage',
      idempotencyKey: 'dmg_key_2026_01',
      supplierName: 'مورّد [تجريبي]',
      invoiceReference: 'REF-77\n88',
      reason: 'تلف عبوة بسبب الرطوبة',
    });

    const parsed = parseStructuredTransactionNotes(encoded, 'waste');
    expect(parsed.operationalSubtype).toBe('damage');
    expect(parsed.idempotencyKey).toBe('dmg_key_2026_01');
    expect(parsed.supplierName).toBe('مورّد  تجريبي');
    expect(parsed.invoiceReference).toBe('REF-77 88');
    expect(parsed.reason).toBe('تلف عبوة بسبب الرطوبة');
  });

  it('يحجب تكلفة الوحدة والتقييم المالي وسجل الحركات المحاسبي عن طاقم المطبخ مع إبقائها لمسؤول المخزون والمدير والمالك', async () => {
    const detail: IngredientStockDetailDto = {
      stock: sampleStockItem(),
      recentMovements: [sampleMovement()],
      dependentMenuItems: [
        {
          menuItemId: '33333333-3333-4333-8333-333333333333',
          sku: 'MNQ-01',
          nameAr: 'منقوشة زعتر',
          isAvailable: true,
          quantityRequired: 0.2,
          wasteFactorPct: 0,
          effectiveQuantityPerPortion: 0.2,
          isOptional: false,
          preparablePortionsFromThisIngredient: 250,
        },
      ],
    };

    const repoMock = {
      listStock: vi.fn().mockResolvedValue({
        items: [sampleStockItem()],
        total: 1,
        page: 1,
        pageSize: 15,
        totalPages: 1,
      }),
      getStockDetail: vi.fn().mockResolvedValue(detail),
    } as unknown as InventoryRepository;

    const service = new InventoryService(repoMock);

    // 1. طاقم المطبخ يرى الكميات التشغيلية والحصص دون التكاليف أو حركات الدفتر
    const kitchenList = await service.listStock(makeActor('kitchen_staff'), {});
    expect(kitchenList.items[0].availableQty).toBe(50);
    expect(kitchenList.items[0].unitCost).toBeNull();
    expect(kitchenList.items[0].totalValuation).toBeNull();

    const kitchenDetail = await service.getStockDetail(
      makeActor('kitchen_staff'),
      detail.stock.ingredientId,
    );
    expect(kitchenDetail.stock.unitCost).toBeNull();
    expect(kitchenDetail.stock.totalValuation).toBeNull();
    expect(kitchenDetail.recentMovements).toEqual([]);
    expect(kitchenDetail.dependentMenuItems).toHaveLength(1);

    // 2. مسؤول المخزون يرى التقييم المالي الكامل وسجل الحركات
    const officerDetail = await service.getStockDetail(
      makeActor('inventory_officer'),
      detail.stock.ingredientId,
    );
    expect(officerDetail.stock.unitCost).toBe(12.5);
    expect(officerDetail.stock.totalValuation).toBe(625);
    expect(officerDetail.recentMovements).toHaveLength(1);
  });

  it('يوجّه عمليات التوريد والصرف والتلف والهدر والتسويات اليدوية بالأنواع والاتجاهات الصحيحة', async () => {
    const executeSpy = vi.fn().mockResolvedValue({
      stock: sampleStockItem(),
      movement: sampleMovement(),
    });
    const repoMock = {
      executeAtomicStockMovement: executeSpy,
      getStockDetail: vi.fn().mockResolvedValue(null),
      getSupplierDetail: vi.fn().mockResolvedValue(null),
    } as unknown as InventoryRepository;

    const service = new InventoryService(repoMock);
    const officer = makeActor('inventory_officer');

    await service.receiveStock(officer, {
      ingredientId: '11111111-1111-4111-8111-111111111111',
      quantity: 50,
      unit: 'kg',
      supplierName: 'مطاحن الشام',
      idempotencyKey: 'rx_flour_50kg',
    });
    expect(executeSpy).toHaveBeenLastCalledWith(
      expect.objectContaining({
        txType: 'restock',
        operationalSubtype: 'restock',
        direction: 'in',
        quantity: 50,
        idempotencyKey: 'rx_flour_50kg',
      }),
    );

    await service.issueStock(officer, {
      ingredientId: '11111111-1111-4111-8111-111111111111',
      quantity: 5,
      destinationStation: 'الفرن',
      reason: 'تحضير عجين',
    });
    expect(executeSpy).toHaveBeenLastCalledWith(
      expect.objectContaining({
        txType: 'adjustment',
        operationalSubtype: 'issuance',
        direction: 'out',
        quantity: 5,
        reason: 'صرف إلى (الفرن): تحضير عجين',
      }),
    );

    await service.recordWasteOrDamage(officer, {
      ingredientId: '11111111-1111-4111-8111-111111111111',
      classification: 'damage',
      quantity: 2,
      reason: 'تمزق الكيس',
    });
    expect(executeSpy).toHaveBeenLastCalledWith(
      expect.objectContaining({
        txType: 'waste',
        operationalSubtype: 'damage',
        direction: 'out',
        quantity: 2,
      }),
    );

    await service.adjustStockManually(officer, {
      ingredientId: '11111111-1111-4111-8111-111111111111',
      direction: 'decrease',
      quantity: 1,
      reason: 'قيد تعويضي',
    });
    expect(executeSpy).toHaveBeenLastCalledWith(
      expect.objectContaining({
        txType: 'adjustment',
        operationalSubtype: 'manual_adjustment',
        direction: 'out',
        quantity: 1,
      }),
    );

    await expect(
      service.getStockDetail(officer, '99999999-9999-4999-8999-999999999999'),
    ).rejects.toBeInstanceOf(NotFoundException);

    await expect(
      service.getSupplierDetail('مورّد غير موجود'),
    ).rejects.toBeInstanceOf(NotFoundException);
  });
});
