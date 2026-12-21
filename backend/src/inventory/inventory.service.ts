import { Inject, Injectable, NotFoundException, Optional } from '@nestjs/common';
import type { AuthenticatedUser } from '../auth/auth.types.js';
import { AutomationService } from '../automation/automation.service.js';
import { NotificationsService } from '../notifications/notifications.service.js';
import {
  INVENTORY_REPOSITORY,
  type InventoryRepository,
} from './inventory.repository.js';
import type {
  AcknowledgeAlertDto,
  AssignSupplierDto,
  HistoricalBalancesQueryDto,
  IssueStockDto,
  KitchenShortageReportDto,
  ListMovementsQueryDto,
  ListStockQueryDto,
  ListSuggestionsQueryDto,
  ManualAdjustmentDto,
  PhysicalCountDto,
  ReceiveStockDto,
  ReviewSuggestionDto,
  SaveInventoryReportDto,
  UpdateThresholdsDto,
  ValuationReportQueryDto,
  WasteOrDamageStockDto,
} from './inventory.schemas.js';
import type {
  HistoricalInventoryBalancesDto,
  IngredientStockDetailDto,
  InventoryAlertHistoryItemDto,
  InventoryAlertItemDto,
  InventoryDashboardDto,
  InventoryMovementDto,
  InventoryStockItemDto,
  InventoryValuationReportDto,
  MenuBomAvailabilityItemDto,
  PaginatedResult,
  PhysicalCountReconciliationResultDto,
  PurchaseSuggestionDto,
  SupplierDetailDto,
  SupplierSummaryDto,
} from './inventory.types.js';

@Injectable()
export class InventoryService {
  constructor(
    @Inject(INVENTORY_REPOSITORY)
    private readonly inventoryRepo: InventoryRepository,
    @Optional()
    private readonly notifications?: NotificationsService,
    @Optional()
    private readonly automation?: AutomationService,
  ) {}

  private notifyAndEmitIfLowStock(
    actor: AuthenticatedUser,
    stock: InventoryStockItemDto,
  ): void {
    if (
      stock.stockStatus !== 'low' &&
      stock.stockStatus !== 'critical' &&
      stock.stockStatus !== 'out_of_stock'
    ) {
      return;
    }

    const isOut = stock.stockStatus === 'out_of_stock';
    const eventType = isOut ? 'inventory.out_of_stock' : 'inventory.low_stock';

    if (this.notifications) {
      const notifSvc = this.notifications;
      void notifSvc.notifySafely(() =>
        notifSvc.dispatchToRoles({
          roles: ['inventory_officer', 'manager', 'owner'],
          type: isOut ? 'stockout_alert' : 'low_stock_alert',
          titleAr: isOut
            ? `نفاد مكون من المخزون: ${stock.nameAr}`
            : `انخفاض مخزون مكون: ${stock.nameAr}`,
          messageAr: `الكمية المتاحة حالياً (${stock.availableQty} ${stock.unit}) أقل من الحد الأدنى (${stock.minThreshold} ${stock.unit}).`,
          priority: isOut ? 'urgent' : 'high',
          actionUrl: `/inventory/stock/${stock.ingredientId}`,
          relatedEntityType: 'ingredient',
          relatedEntityId: stock.ingredientId,
          domainEvent: eventType,
          dedupKey: `low-stock:${stock.ingredientId}:${stock.stockStatus}`,
          dedupWindowMinutes: 30,
        }),
      );
    }

    this.automation?.emitDomainEventSafely({
      eventType,
      entityType: 'ingredient',
      entityId: stock.ingredientId,
      triggeredBy: actor.id,
      payload: {
        ingredientNameAr: stock.nameAr,
        availableQty: stock.availableQty,
        minThreshold: stock.minThreshold,
        unit: stock.unit,
        stockStatus: stock.stockStatus,
      },
    });
  }

  private redactStockForActor(
    actor: AuthenticatedUser,
    item: InventoryStockItemDto,
  ): InventoryStockItemDto {
    if (actor.role === 'kitchen_staff') {
      return {
        ...item,
        unitCost: null,
        totalValuation: null,
      };
    }
    return item;
  }

  async getDashboard(): Promise<InventoryDashboardDto> {
    return this.inventoryRepo.getDashboard();
  }

  async listStock(
    actor: AuthenticatedUser,
    query: ListStockQueryDto,
  ): Promise<PaginatedResult<InventoryStockItemDto>> {
    const result = await this.inventoryRepo.listStock(query);
    if (actor.role !== 'kitchen_staff') {
      return result;
    }
    return {
      ...result,
      items: result.items.map((item) => this.redactStockForActor(actor, item)),
    };
  }

  async getStockDetail(
    actor: AuthenticatedUser,
    ingredientId: string,
  ): Promise<IngredientStockDetailDto> {
    const detail = await this.inventoryRepo.getStockDetail(ingredientId);
    if (!detail) {
      throw new NotFoundException({
        statusCode: 404,
        errorCode: 'INGREDIENT_NOT_FOUND',
        message: 'المكون المطلوب غير موجود في سجلات المستودع',
      });
    }

    if (actor.role === 'kitchen_staff') {
      return {
        stock: this.redactStockForActor(actor, detail.stock),
        recentMovements: [],
        dependentMenuItems: detail.dependentMenuItems,
      };
    }

    return detail;
  }

  async receiveStock(
    actor: AuthenticatedUser,
    dto: ReceiveStockDto,
  ): Promise<{ stock: InventoryStockItemDto; movement: InventoryMovementDto }> {
    const isInitial = Boolean(dto.isInitialStock);
    const defaultReason = isInitial
      ? 'إثبات رصيد افتتاحي للمستودع'
      : 'استلام وتوريد مخزني';

    return this.inventoryRepo.executeAtomicStockMovement({
      actorId: actor.id,
      ingredientId: dto.ingredientId,
      txType: isInitial ? 'initial_stock' : 'restock',
      operationalSubtype: isInitial ? 'initial_stock' : 'restock',
      direction: 'in',
      quantity: dto.quantity,
      unit: dto.unit,
      unitCostPerUnit: dto.unitCost,
      updateStandardCost: dto.updateStandardCost ?? true,
      supplierName: dto.supplierName,
      invoiceReference: dto.invoiceReference,
      reason:
        dto.reason && dto.reason.trim().length > 0
          ? dto.reason.trim()
          : defaultReason,
      idempotencyKey: dto.idempotencyKey,
    });
  }

  async issueStock(
    actor: AuthenticatedUser,
    dto: IssueStockDto,
  ): Promise<{ stock: InventoryStockItemDto; movement: InventoryMovementDto }> {
    const stationPrefix =
      dto.destinationStation && dto.destinationStation.trim().length > 0
        ? `صرف إلى (${dto.destinationStation.trim()}): `
        : '';

    const result = await this.inventoryRepo.executeAtomicStockMovement({
      actorId: actor.id,
      ingredientId: dto.ingredientId,
      txType: 'adjustment',
      operationalSubtype: 'issuance',
      direction: 'out',
      quantity: dto.quantity,
      unit: dto.unit,
      updateStandardCost: false,
      reason: `${stationPrefix}${dto.reason.trim()}`,
      idempotencyKey: dto.idempotencyKey,
    });
    this.notifyAndEmitIfLowStock(actor, result.stock);
    return result;
  }

  async recordWasteOrDamage(
    actor: AuthenticatedUser,
    dto: WasteOrDamageStockDto,
  ): Promise<{ stock: InventoryStockItemDto; movement: InventoryMovementDto }> {
    const prefix =
      dto.classification === 'damage' ? 'تلف مواد مخزنية: ' : 'هدر تشغيلي: ';

    const result = await this.inventoryRepo.executeAtomicStockMovement({
      actorId: actor.id,
      ingredientId: dto.ingredientId,
      txType: 'waste',
      operationalSubtype: dto.classification,
      direction: 'out',
      quantity: dto.quantity,
      unit: dto.unit,
      updateStandardCost: false,
      reason: `${prefix}${dto.reason.trim()}`,
      idempotencyKey: dto.idempotencyKey,
    });
    this.notifyAndEmitIfLowStock(actor, result.stock);
    return result;
  }

  async adjustStockManually(
    actor: AuthenticatedUser,
    dto: ManualAdjustmentDto,
  ): Promise<{ stock: InventoryStockItemDto; movement: InventoryMovementDto }> {
    const result = await this.inventoryRepo.executeAtomicStockMovement({
      actorId: actor.id,
      ingredientId: dto.ingredientId,
      txType: 'adjustment',
      operationalSubtype: 'manual_adjustment',
      direction: dto.direction === 'increase' ? 'in' : 'out',
      quantity: dto.quantity,
      unit: dto.unit,
      updateStandardCost: false,
      reason: dto.reason.trim(),
      idempotencyKey: dto.idempotencyKey,
    });
    this.notifyAndEmitIfLowStock(actor, result.stock);
    return result;
  }

  async reconcilePhysicalCount(
    actor: AuthenticatedUser,
    dto: PhysicalCountDto,
  ): Promise<PhysicalCountReconciliationResultDto> {
    const result = await this.inventoryRepo.reconcilePhysicalCountAtomic({
      actorId: actor.id,
      ingredientId: dto.ingredientId,
      countedQty: dto.countedQty,
      unit: dto.unit,
      reason:
        dto.reason && dto.reason.trim().length > 0
          ? dto.reason.trim()
          : 'جرد فعلي للمستودع ومطابقة الرصيد',
      idempotencyKey: dto.idempotencyKey,
    });
    this.notifyAndEmitIfLowStock(actor, result.stock);
    return result;
  }

  async updateThresholds(
    actor: AuthenticatedUser,
    ingredientId: string,
    dto: UpdateThresholdsDto,
  ): Promise<InventoryStockItemDto> {
    const updated = await this.inventoryRepo.updateThresholds(
      actor.id,
      ingredientId,
      dto,
    );
    this.notifyAndEmitIfLowStock(actor, updated);
    return updated;
  }

  async listMovements(
    query: ListMovementsQueryDto,
  ): Promise<PaginatedResult<InventoryMovementDto>> {
    return this.inventoryRepo.listMovements(query);
  }

  async getHistoricalBalances(
    query: HistoricalBalancesQueryDto,
  ): Promise<HistoricalInventoryBalancesDto> {
    return this.inventoryRepo.getHistoricalBalances(query);
  }

  async listActiveAlerts(): Promise<InventoryAlertItemDto[]> {
    return this.inventoryRepo.listActiveAlerts();
  }

  async listAlertHistory(): Promise<InventoryAlertHistoryItemDto[]> {
    return this.inventoryRepo.listAlertHistory();
  }

  async acknowledgeAlert(
    actor: AuthenticatedUser,
    ingredientId: string,
    dto: AcknowledgeAlertDto,
  ): Promise<InventoryAlertHistoryItemDto> {
    return this.inventoryRepo.acknowledgeIngredientAlert(
      actor.id,
      actor.fullName,
      ingredientId,
      dto,
    );
  }

  async createKitchenShortageReport(
    actor: AuthenticatedUser,
    dto: KitchenShortageReportDto,
  ): Promise<InventoryAlertHistoryItemDto> {
    const report = await this.inventoryRepo.createKitchenShortageReport(
      actor.id,
      actor.fullName,
      dto,
    );

    const isOut = dto.urgency === 'out_of_stock';
    if (this.notifications) {
      const notifSvc = this.notifications;
      void notifSvc.notifySafely(() =>
        notifSvc.dispatchToRoles({
          roles: ['inventory_officer', 'manager', 'owner'],
          type: isOut ? 'stockout_alert' : 'low_stock_alert',
          titleAr: report.titleAr,
          messageAr: report.messageAr,
          priority: isOut ? 'urgent' : 'high',
          actionUrl: '/inventory/alerts',
          relatedEntityType: 'ingredient',
          relatedEntityId: dto.ingredientId,
          domainEvent: isOut
            ? 'inventory.out_of_stock'
            : 'inventory.low_stock',
          dedupKey: `kitchen-shortage:${dto.ingredientId}:${dto.urgency ?? 'low_stock'}`,
          dedupWindowMinutes: 10,
          metadata: {
            source: 'kitchen_shortage_report',
            disabledMenuItems: report.disabledMenuItems ?? [],
          },
        }),
      );
    }

    this.automation?.emitDomainEventSafely({
      eventType: isOut ? 'inventory.out_of_stock' : 'inventory.low_stock',
      entityType: 'ingredient',
      entityId: dto.ingredientId,
      triggeredBy: actor.id,
      payload: {
        source: 'kitchen_shortage_report',
        ingredientNameAr: report.ingredientNameAr,
        urgency: dto.urgency ?? 'low_stock',
        station: dto.station ?? null,
        disabledMenuItemsCount: report.disabledMenuItems?.length ?? 0,
      },
    });

    return report;
  }

  async listSuppliers(): Promise<SupplierSummaryDto[]> {
    return this.inventoryRepo.listSuppliers();
  }

  async getSupplierDetail(supplierName: string): Promise<SupplierDetailDto> {
    const cleaned = supplierName.trim();
    const detail = await this.inventoryRepo.getSupplierDetail(cleaned);
    if (!detail) {
      throw new NotFoundException({
        statusCode: 404,
        errorCode: 'SUPPLIER_NOT_FOUND',
        message: 'لم يتم العثور على المورّد المطلوب في سجلات المخزون',
      });
    }
    return detail;
  }

  async assignSupplier(
    dto: AssignSupplierDto,
  ): Promise<{ updatedCount: number; supplierName: string }> {
    return this.inventoryRepo.assignSupplierToIngredients(dto);
  }

  async listPurchaseSuggestions(
    query: ListSuggestionsQueryDto,
  ): Promise<PurchaseSuggestionDto[]> {
    return this.inventoryRepo.listPurchaseSuggestions(query.status);
  }

  async syncPurchaseSuggestions(): Promise<PurchaseSuggestionDto[]> {
    return this.inventoryRepo.syncDeterministicReplenishmentSuggestions();
  }

  async reviewPurchaseSuggestion(
    actor: AuthenticatedUser,
    suggestionId: string,
    dto: ReviewSuggestionDto,
  ): Promise<PurchaseSuggestionDto> {
    return this.inventoryRepo.reviewPurchaseSuggestion(
      actor.id,
      suggestionId,
      dto,
    );
  }

  async getBomAvailability(): Promise<MenuBomAvailabilityItemDto[]> {
    return this.inventoryRepo.getBomAvailability();
  }

  async getValuationReport(
    query: ValuationReportQueryDto,
  ): Promise<InventoryValuationReportDto> {
    return this.inventoryRepo.getValuationReport(query);
  }

  async saveInventoryReportSnapshot(
    actor: AuthenticatedUser,
    dto: SaveInventoryReportDto,
  ): Promise<{ id: string; titleAr: string; createdAt: string }> {
    return this.inventoryRepo.saveInventoryReportSnapshot(actor.id, dto);
  }
}
