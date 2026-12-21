import {
  MEASUREMENT_UNITS,
  type MeasurementUnit,
  type PaginatedResult,
} from '../menu/menu.types.js';

export { MEASUREMENT_UNITS, type MeasurementUnit, type PaginatedResult };

export const STOCK_LEVEL_STATUSES = [
  'normal',
  'low',
  'critical',
  'out_of_stock',
] as const;

export type StockLevelStatus = (typeof STOCK_LEVEL_STATUSES)[number];

export const STOCK_STATUS_LABELS_AR: Record<StockLevelStatus, string> = {
  normal: 'طبيعي',
  low: 'منخفض',
  critical: 'حرج',
  out_of_stock: 'نافد تماماً',
};

export const INVENTORY_TX_TYPES = [
  'initial_stock',
  'restock',
  'reservation',
  'consumption',
  'release',
  'waste',
  'adjustment',
] as const;

export type InventoryTxType = (typeof INVENTORY_TX_TYPES)[number];

export const INVENTORY_TX_LABELS_AR: Record<InventoryTxType, string> = {
  initial_stock: 'رصيد افتتاحي',
  restock: 'توريد واستلام مخزني',
  reservation: 'حجز لطلب',
  consumption: 'استهلاك فعلي',
  release: 'تحرير حجز ملغى',
  waste: 'هدر / تلف مخزني',
  adjustment: 'تسوية / صرف تشغيلي / جرد',
};

export const OPERATIONAL_MOVEMENT_SUBTYPES = [
  'restock',
  'initial_stock',
  'issuance',
  'waste',
  'damage',
  'manual_adjustment',
  'physical_count',
  'order_lifecycle',
] as const;

export type OperationalMovementSubtype =
  (typeof OPERATIONAL_MOVEMENT_SUBTYPES)[number];

export const OPERATIONAL_SUBTYPE_LABELS_AR: Record<
  OperationalMovementSubtype,
  string
> = {
  restock: 'توريد واستلام مخزني',
  initial_stock: 'رصيد افتتاحي',
  issuance: 'صرف تشغيلي للمطبخ',
  waste: 'هدر تشغيلي',
  damage: 'تلف مواد مخزنية',
  manual_adjustment: 'تسوية مخزنية يدوية',
  physical_count: 'تسوية جرد فعلي',
  order_lifecycle: 'حركة مرتبطة بدورة طلب',
};

export const SUGGESTION_STATUSES = [
  'pending',
  'approved',
  'ordered',
  'received',
  'rejected',
] as const;

export type SuggestionStatus = (typeof SUGGESTION_STATUSES)[number];

export type ShelfLifeAlertState = 'healthy' | 'expiring_soon' | 'expired' | 'not_applicable';

export interface InventoryStockItemDto {
  ingredientId: string;
  code: string;
  nameAr: string;
  nameEn: string | null;
  unit: MeasurementUnit;
  unitLabelAr: string;
  storageCategory: string;
  supplierName: string | null;
  allergenInfo: string | null;
  isPerishable: boolean;
  shelfLifeDays: number | null;
  isActive: boolean;
  onHandQty: number;
  reservedQty: number;
  availableQty: number;
  minThreshold: number;
  criticalThreshold: number;
  targetParLevel: number;
  stockStatus: StockLevelStatus;
  stockStatusLabelAr: string;
  lastRestockedAt: string | null;
  lastCountedAt: string | null;
  estimatedExpiryDate: string | null;
  daysUntilEstimatedExpiry: number | null;
  shelfLifeState: ShelfLifeAlertState;
  usedInRecipesCount: number;
  /** يُحجب (null) عن طاقم المطبخ لعدم كشف بيانات التقييم المالي للمستودع */
  unitCost: number | null;
  totalValuation: number | null;
  updatedAt: string;
}

export interface InventoryMovementDto {
  id: string;
  ingredientId: string;
  ingredientCode: string;
  ingredientNameAr: string;
  unit: MeasurementUnit;
  unitLabelAr: string;
  transactionType: InventoryTxType;
  transactionTypeLabelAr: string;
  operationalSubtype: OperationalMovementSubtype;
  operationalSubtypeLabelAr: string;
  quantityDelta: number;
  onHandBefore: number;
  onHandAfter: number;
  reservedBefore: number;
  reservedAfter: number;
  unitCostSnapshot: number | null;
  totalMovementCost: number | null;
  supplierName: string | null;
  invoiceReference: string | null;
  reason: string;
  idempotencyKey: string | null;
  performedByUserId: string | null;
  performedByName: string | null;
  createdAt: string;
}

export interface IngredientStockDetailDto {
  stock: InventoryStockItemDto;
  recentMovements: InventoryMovementDto[];
  dependentMenuItems: Array<{
    menuItemId: string;
    sku: string;
    nameAr: string;
    isAvailable: boolean;
    quantityRequired: number;
    wasteFactorPct: number;
    effectiveQuantityPerPortion: number;
    isOptional: boolean;
    preparablePortionsFromThisIngredient: number;
  }>;
}

export interface PhysicalCountReconciliationResultDto {
  reconciled: true;
  ingredientId: string;
  previousOnHandQty: number;
  countedQty: number;
  varianceDelta: number;
  stock: InventoryStockItemDto;
  movement: InventoryMovementDto | null;
}

export interface InventoryAlertItemDto {
  alertKey: string;
  ingredientId: string;
  ingredientCode: string;
  ingredientNameAr: string;
  unit: MeasurementUnit;
  unitLabelAr: string;
  alertType:
    | 'out_of_stock'
    | 'critical_stock'
    | 'low_stock'
    | 'shelf_life_expired'
    | 'shelf_life_expiring_soon';
  severity: 'critical' | 'warning';
  titleAr: string;
  detailAr: string;
  availableQty: number;
  minThreshold: number;
  criticalThreshold: number;
  targetParLevel: number;
  estimatedExpiryDate: string | null;
  acknowledgedAt: string | null;
  acknowledgedByName: string | null;
}

export interface InventoryAlertHistoryItemDto {
  notificationId: string;
  ingredientId: string | null;
  ingredientNameAr: string | null;
  type: 'low_stock_alert' | 'stockout_alert' | 'kitchen_alert';
  titleAr: string;
  messageAr: string;
  source: 'kitchen_shortage_report' | 'threshold_acknowledgment' | 'system';
  reportedOrActedByName: string | null;
  isAcknowledged: boolean;
  acknowledgedAt: string | null;
  createdAt: string;
  disabledMenuItems?: { id: string; nameAr: string }[];
}

export interface SupplierEvaluationMetricsDto {
  score: number;
  ratingLabelAr: string;
  averageDeliveryValue: number;
  healthyStockRatioPct: number;
  lowOrOutIngredientsCount: number;
  wasteEventsCountOnSuppliedItems: number;
  daysSinceLastDelivery: number | null;
  evaluationNoteAr: string;
}

export interface SupplierSummaryDto {
  supplierName: string;
  ingredientsCount: number;
  activeIngredientsCount: number;
  totalReceivedTransactions: number;
  totalReceivedValuation: number;
  lastDeliveryAt: string | null;
  evaluation: SupplierEvaluationMetricsDto;
  ingredients: Array<{
    ingredientId: string;
    code: string;
    nameAr: string;
    unit: MeasurementUnit;
    unitCost: number;
    availableQty: number;
    stockStatus: StockLevelStatus;
  }>;
}

export interface SupplierDetailDto {
  summary: SupplierSummaryDto;
  recentDeliveries: InventoryMovementDto[];
  relatedPurchaseSuggestions: PurchaseSuggestionDto[];
}

export interface PurchaseSuggestionDto {
  id: string;
  ingredientId: string;
  ingredientCode: string;
  ingredientNameAr: string;
  unit: MeasurementUnit;
  supplierName: string | null;
  currentAvailableQty: number;
  suggestedQty: number;
  estimatedUnitCost: number;
  estimatedCost: number;
  urgencyScore: number;
  rationaleAr: string;
  status: SuggestionStatus;
  reviewedByName: string | null;
  reviewedAt: string | null;
  reviewNotes: string | null;
  createdAt: string;
}

export interface MenuBomAvailabilityItemDto {
  menuItemId: string;
  sku: string;
  nameAr: string;
  categoryNameAr: string;
  isMenuMarkedAvailable: boolean;
  autoDisabledReason: string | null;
  hasRecipe: boolean;
  theoreticalPreparablePortions: number | null;
  canPrepareAtLeastOne: boolean;
  limitingIngredient: {
    ingredientId: string;
    code: string;
    nameAr: string;
    availableQty: number;
    requiredPerPortion: number;
    unit: MeasurementUnit;
  } | null;
  unavailableIngredients: Array<{
    ingredientId: string;
    code: string;
    nameAr: string;
    availableQty: number;
    requiredPerPortion: number;
    unit: MeasurementUnit;
  }>;
  lowStockIngredients: Array<{
    ingredientId: string;
    code: string;
    nameAr: string;
    stockStatus: StockLevelStatus;
    availableQty: number;
    unit: MeasurementUnit;
  }>;
}

export interface BatchExpiryCapabilityDto {
  batchLotTrackingSupported: false;
  shelfLifeEstimationSupported: true;
  mode: 'ingredient_shelf_life_from_last_restock';
  explanationAr: string;
}

export interface HistoricalInventoryBalanceItemDto {
  ingredientId: string;
  code: string;
  nameAr: string;
  unit: MeasurementUnit;
  unitLabelAr: string;
  isActive: boolean;
  onHandQtyAtTimestamp: number;
  reservedQtyAtTimestamp: number;
  availableQtyAtTimestamp: number;
  unitCostSnapshot: number;
  valuationAtTimestamp: number;
  lastMovementAtOrBefore: string | null;
  reconstructionSource:
    | 'ledger_at_or_before'
    | 'ledger_before_first_subsequent'
    | 'current_baseline'
    | 'not_yet_created';
}

export interface HistoricalInventoryBalancesDto {
  asOfTimestamp: string;
  totalIngredients: number;
  totalOnHandValuation: number;
  totalAvailableValuation: number;
  items: HistoricalInventoryBalanceItemDto[];
}

export interface InventoryDashboardDto {
  totalActiveIngredients: number;
  totalTrackedIngredients: number;
  normalStockCount: number;
  lowStockCount: number;
  criticalStockCount: number;
  outOfStockCount: number;
  expiringSoonCount: number;
  expiredShelfLifeCount: number;
  pendingSuggestionsCount: number;
  totalStockValuation: number;
  reservedStockValuation: number;
  availableStockValuation: number;
  batchTrackingCapability: BatchExpiryCapabilityDto;
  movementSummaryLast30Days: Array<{
    transactionType: InventoryTxType;
    labelAr: string;
    transactionsCount: number;
    netQuantityDelta: number;
    totalValuationImpact: number;
  }>;
  recentMovements: InventoryMovementDto[];
  topAlerts: InventoryAlertItemDto[];
}

export interface InventoryValuationReportDto {
  periodStart: string;
  periodEnd: string;
  generatedAt: string;
  totals: {
    activeIngredients: number;
    totalOnHandValuation: number;
    totalAvailableValuation: number;
    totalReceivedCostInPeriod: number;
    totalWasteAndDamageCostInPeriod: number;
    lowOrOutCount: number;
  };
  movementBreakdown: Array<{
    transactionType: InventoryTxType;
    labelAr: string;
    count: number;
    totalAbsQuantity: number;
    totalValue: number;
  }>;
  stockValuationItems: Array<{
    ingredientId: string;
    code: string;
    nameAr: string;
    supplierName: string | null;
    unit: MeasurementUnit;
    onHandQty: number;
    reservedQty: number;
    availableQty: number;
    unitCost: number;
    totalValue: number;
    stockStatus: StockLevelStatus;
  }>;
  savedReportsHistory: Array<{
    id: string;
    titleAr: string;
    periodStart: string;
    periodEnd: string;
    exportFormat: 'pdf' | 'excel' | 'json';
    generatedByName: string | null;
    createdAt: string;
  }>;
}
