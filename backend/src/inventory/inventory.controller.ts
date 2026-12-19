import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
} from '@nestjs/common';
import { CurrentUser, Roles } from '../auth/auth.decorators.js';
import type { AuthenticatedUser } from '../auth/auth.types.js';
import { JoiValidationPipe } from '../common/joi-validation.pipe.js';
import {
  type AcknowledgeAlertDto,
  acknowledgeAlertSchema,
  type AssignSupplierDto,
  assignSupplierSchema,
  type HistoricalBalancesQueryDto,
  historicalBalancesQuerySchema,
  type IssueStockDto,
  issueStockSchema,
  type KitchenShortageReportDto,
  kitchenShortageReportSchema,
  type ListMovementsQueryDto,
  listMovementsQuerySchema,
  type ListStockQueryDto,
  listStockQuerySchema,
  type ListSuggestionsQueryDto,
  listSuggestionsQuerySchema,
  type ManualAdjustmentDto,
  manualAdjustmentSchema,
  type PhysicalCountDto,
  physicalCountSchema,
  type ReceiveStockDto,
  receiveStockSchema,
  type ReviewSuggestionDto,
  reviewSuggestionSchema,
  type SaveInventoryReportDto,
  saveInventoryReportSchema,
  type UpdateThresholdsDto,
  updateThresholdsSchema,
  type ValuationReportQueryDto,
  valuationReportQuerySchema,
  type WasteOrDamageStockDto,
  wasteOrDamageStockSchema,
} from './inventory.schemas.js';
import { InventoryService } from './inventory.service.js';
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

@Controller('inventory')
export class InventoryController {
  constructor(private readonly inventoryService: InventoryService) {}

  // =========================================================================
  // 1. لوحة المخزون الرئيسية (Inventory Dashboard)
  // =========================================================================

  @Get('dashboard')
  @Roles('inventory_officer', 'manager', 'owner')
  getDashboard(): Promise<InventoryDashboardDto> {
    return this.inventoryService.getDashboard();
  }

  // =========================================================================
  // 2. أرصدة المكونات الحية وحدود التنبيه (Stock Levels & Thresholds)
  // =========================================================================

  @Get('stock')
  @Roles('kitchen_staff', 'inventory_officer', 'manager', 'owner')
  listStock(
    @CurrentUser() actor: AuthenticatedUser,
    @Query(new JoiValidationPipe(listStockQuerySchema))
    query: ListStockQueryDto,
  ): Promise<PaginatedResult<InventoryStockItemDto>> {
    return this.inventoryService.listStock(actor, query);
  }

  @Get('stock/:ingredientId')
  @Roles('kitchen_staff', 'inventory_officer', 'manager', 'owner')
  getStockDetail(
    @CurrentUser() actor: AuthenticatedUser,
    @Param('ingredientId', new ParseUUIDPipe()) ingredientId: string,
  ): Promise<IngredientStockDetailDto> {
    return this.inventoryService.getStockDetail(actor, ingredientId);
  }

  @Patch('stock/:ingredientId/thresholds')
  @Roles('inventory_officer', 'manager', 'owner')
  updateThresholds(
    @CurrentUser() actor: AuthenticatedUser,
    @Param('ingredientId', new ParseUUIDPipe()) ingredientId: string,
    @Body(new JoiValidationPipe(updateThresholdsSchema))
    body: UpdateThresholdsDto,
  ): Promise<InventoryStockItemDto> {
    return this.inventoryService.updateThresholds(actor, ingredientId, body);
  }

  // =========================================================================
  // 3. العمليات والحركات المخزنية الذرية (Atomic Stock Operations)
  // =========================================================================

  @Post('movements/receive')
  @Roles('inventory_officer', 'manager', 'owner')
  @HttpCode(HttpStatus.CREATED)
  receiveStock(
    @CurrentUser() actor: AuthenticatedUser,
    @Body(new JoiValidationPipe(receiveStockSchema)) body: ReceiveStockDto,
  ): Promise<{ stock: InventoryStockItemDto; movement: InventoryMovementDto }> {
    return this.inventoryService.receiveStock(actor, body);
  }

  @Post('movements/issue')
  @Roles('inventory_officer', 'manager', 'owner')
  @HttpCode(HttpStatus.CREATED)
  issueStock(
    @CurrentUser() actor: AuthenticatedUser,
    @Body(new JoiValidationPipe(issueStockSchema)) body: IssueStockDto,
  ): Promise<{ stock: InventoryStockItemDto; movement: InventoryMovementDto }> {
    return this.inventoryService.issueStock(actor, body);
  }

  @Post('movements/waste-damage')
  @Roles('inventory_officer', 'manager', 'owner')
  @HttpCode(HttpStatus.CREATED)
  recordWasteOrDamage(
    @CurrentUser() actor: AuthenticatedUser,
    @Body(new JoiValidationPipe(wasteOrDamageStockSchema))
    body: WasteOrDamageStockDto,
  ): Promise<{ stock: InventoryStockItemDto; movement: InventoryMovementDto }> {
    return this.inventoryService.recordWasteOrDamage(actor, body);
  }

  @Post('movements/adjust')
  @Roles('inventory_officer', 'manager', 'owner')
  @HttpCode(HttpStatus.CREATED)
  adjustStockManually(
    @CurrentUser() actor: AuthenticatedUser,
    @Body(new JoiValidationPipe(manualAdjustmentSchema))
    body: ManualAdjustmentDto,
  ): Promise<{ stock: InventoryStockItemDto; movement: InventoryMovementDto }> {
    return this.inventoryService.adjustStockManually(actor, body);
  }

  @Post('movements/physical-count')
  @Roles('inventory_officer', 'manager', 'owner')
  @HttpCode(HttpStatus.OK)
  reconcilePhysicalCount(
    @CurrentUser() actor: AuthenticatedUser,
    @Body(new JoiValidationPipe(physicalCountSchema)) body: PhysicalCountDto,
  ): Promise<PhysicalCountReconciliationResultDto> {
    return this.inventoryService.reconcilePhysicalCount(actor, body);
  }

  // =========================================================================
  // 4. سجل الحركات غير القابل للتعديل والأرصدة التاريخية (Ledger & Historical)
  // =========================================================================

  @Get('movements')
  @Roles('inventory_officer', 'manager', 'owner')
  listMovements(
    @Query(new JoiValidationPipe(listMovementsQuerySchema))
    query: ListMovementsQueryDto,
  ): Promise<PaginatedResult<InventoryMovementDto>> {
    return this.inventoryService.listMovements(query);
  }

  @Get('historical-balances')
  @Roles('inventory_officer', 'manager', 'owner')
  getHistoricalBalances(
    @Query(new JoiValidationPipe(historicalBalancesQuerySchema))
    query: HistoricalBalancesQueryDto,
  ): Promise<HistoricalInventoryBalancesDto> {
    return this.inventoryService.getHistoricalBalances(query);
  }

  // =========================================================================
  // 5. التنبيهات وبلاغات النقص من المطبخ (Alerts & Kitchen Shortage Reports)
  // =========================================================================

  @Get('alerts')
  @Roles('kitchen_staff', 'inventory_officer', 'manager', 'owner')
  listActiveAlerts(): Promise<InventoryAlertItemDto[]> {
    return this.inventoryService.listActiveAlerts();
  }

  @Get('alerts/history')
  @Roles('inventory_officer', 'manager', 'owner')
  listAlertHistory(): Promise<InventoryAlertHistoryItemDto[]> {
    return this.inventoryService.listAlertHistory();
  }

  @Post('alerts/:ingredientId/acknowledge')
  @Roles('inventory_officer', 'manager', 'owner')
  @HttpCode(HttpStatus.OK)
  acknowledgeAlert(
    @CurrentUser() actor: AuthenticatedUser,
    @Param('ingredientId', new ParseUUIDPipe()) ingredientId: string,
    @Body(new JoiValidationPipe(acknowledgeAlertSchema))
    body: AcknowledgeAlertDto,
  ): Promise<InventoryAlertHistoryItemDto> {
    return this.inventoryService.acknowledgeAlert(actor, ingredientId, body);
  }

  @Post('shortage-reports')
  @Roles('kitchen_staff', 'inventory_officer', 'manager', 'owner')
  @HttpCode(HttpStatus.CREATED)
  createKitchenShortageReport(
    @CurrentUser() actor: AuthenticatedUser,
    @Body(new JoiValidationPipe(kitchenShortageReportSchema))
    body: KitchenShortageReportDto,
  ): Promise<InventoryAlertHistoryItemDto> {
    return this.inventoryService.createKitchenShortageReport(actor, body);
  }

  // =========================================================================
  // 6. المورّدون وتوصيات إعادة التوريد الحتمية (Suppliers & Replenishment)
  // =========================================================================

  @Get('suppliers')
  @Roles('inventory_officer', 'manager', 'owner')
  listSuppliers(): Promise<SupplierSummaryDto[]> {
    return this.inventoryService.listSuppliers();
  }

  @Get('suppliers/:supplierName')
  @Roles('inventory_officer', 'manager', 'owner')
  getSupplierDetail(
    @Param('supplierName') supplierName: string,
  ): Promise<SupplierDetailDto> {
    return this.inventoryService.getSupplierDetail(supplierName);
  }

  @Post('suppliers/assign')
  @Roles('inventory_officer', 'manager', 'owner')
  @HttpCode(HttpStatus.OK)
  assignSupplier(
    @Body(new JoiValidationPipe(assignSupplierSchema)) body: AssignSupplierDto,
  ): Promise<{ updatedCount: number; supplierName: string }> {
    return this.inventoryService.assignSupplier(body);
  }

  @Get('suggestions')
  @Roles('inventory_officer', 'manager', 'owner')
  listPurchaseSuggestions(
    @Query(new JoiValidationPipe(listSuggestionsQuerySchema))
    query: ListSuggestionsQueryDto,
  ): Promise<PurchaseSuggestionDto[]> {
    return this.inventoryService.listPurchaseSuggestions(query);
  }

  @Post('suggestions/sync')
  @Roles('inventory_officer', 'manager', 'owner')
  @HttpCode(HttpStatus.OK)
  syncPurchaseSuggestions(): Promise<PurchaseSuggestionDto[]> {
    return this.inventoryService.syncPurchaseSuggestions();
  }

  @Patch('suggestions/:suggestionId/review')
  @Roles('manager', 'owner')
  reviewPurchaseSuggestion(
    @CurrentUser() actor: AuthenticatedUser,
    @Param('suggestionId', new ParseUUIDPipe()) suggestionId: string,
    @Body(new JoiValidationPipe(reviewSuggestionSchema))
    body: ReviewSuggestionDto,
  ): Promise<PurchaseSuggestionDto> {
    return this.inventoryService.reviewPurchaseSuggestion(
      actor,
      suggestionId,
      body,
    );
  }

  // =========================================================================
  // 7. تكامل الوصفات وتوفر الحصص النظري (Recipe BOM Availability)
  // =========================================================================

  @Get('bom-availability')
  @Roles('kitchen_staff', 'inventory_officer', 'manager', 'owner')
  getBomAvailability(): Promise<MenuBomAvailabilityItemDto[]> {
    return this.inventoryService.getBomAvailability();
  }

  // =========================================================================
  // 8. تقارير التقييم المالي للمخزون (Inventory Valuation & Reports)
  // =========================================================================

  @Get('reports/valuation')
  @Roles('inventory_officer', 'manager', 'owner')
  getValuationReport(
    @Query(new JoiValidationPipe(valuationReportQuerySchema))
    query: ValuationReportQueryDto,
  ): Promise<InventoryValuationReportDto> {
    return this.inventoryService.getValuationReport(query);
  }

  @Post('reports/snapshots')
  @Roles('manager', 'owner')
  @HttpCode(HttpStatus.CREATED)
  saveInventoryReportSnapshot(
    @CurrentUser() actor: AuthenticatedUser,
    @Body(new JoiValidationPipe(saveInventoryReportSchema))
    body: SaveInventoryReportDto,
  ): Promise<{ id: string; titleAr: string; createdAt: string }> {
    return this.inventoryService.saveInventoryReportSnapshot(actor, body);
  }
}
