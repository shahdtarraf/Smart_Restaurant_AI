import {
  MEASUREMENT_UNIT_LABELS_AR,
  MEASUREMENT_UNITS,
  type MeasurementUnit,
  type PaginatedResult,
} from './menu'

export {
  MEASUREMENT_UNIT_LABELS_AR,
  MEASUREMENT_UNITS,
  type MeasurementUnit,
  type PaginatedResult,
}

export type StockLevelStatus = 'normal' | 'low' | 'critical' | 'out_of_stock'

export const STOCK_STATUS_LABELS_AR: Record<StockLevelStatus, string> = {
  normal: 'طبيعي',
  low: 'منخفض',
  critical: 'حرج',
  out_of_stock: 'نافد تماماً',
}

export type InventoryTxType =
  | 'initial_stock'
  | 'restock'
  | 'reservation'
  | 'consumption'
  | 'release'
  | 'waste'
  | 'adjustment'

export const INVENTORY_TX_LABELS_AR: Record<InventoryTxType, string> = {
  initial_stock: 'رصيد افتتاحي',
  restock: 'توريد واستلام مخزني',
  reservation: 'حجز لطلب',
  consumption: 'استهلاك فعلي',
  release: 'تحرير حجز ملغى',
  waste: 'هدر / تلف مخزني',
  adjustment: 'تسوية / صرف تشغيلي / جرد',
}

export type OperationalMovementSubtype =
  | 'restock'
  | 'initial_stock'
  | 'issuance'
  | 'waste'
  | 'damage'
  | 'manual_adjustment'
  | 'physical_count'
  | 'order_lifecycle'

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
}

export type SuggestionStatus =
  | 'pending'
  | 'approved'
  | 'ordered'
  | 'received'
  | 'rejected'

export const SUGGESTION_STATUS_LABELS_AR: Record<SuggestionStatus, string> = {
  pending: 'قيد المراجعة',
  approved: 'معتمد للشراء',
  ordered: 'تم الطلب من المورّد',
  received: 'تم الاستلام',
  rejected: 'مرفوض',
}

export type ShelfLifeAlertState =
  | 'healthy'
  | 'expiring_soon'
  | 'expired'
  | 'not_applicable'

export const SHELF_LIFE_STATE_LABELS_AR: Record<ShelfLifeAlertState, string> = {
  healthy: 'صلاحية سليمة',
  expiring_soon: 'قرب انتهاء الصلاحية',
  expired: 'تجاوز الصلاحية التقديرية',
  not_applicable: 'غير خاضع لتتبع الصلاحية',
}

export function getCompatibleUnitsForIngredient(
  baseUnit: MeasurementUnit,
): MeasurementUnit[] {
  if (baseUnit === 'kg' || baseUnit === 'g') return ['kg', 'g']
  if (baseUnit === 'liter' || baseUnit === 'ml') return ['liter', 'ml']
  return [baseUnit]
}

export interface InventoryStockItem {
  ingredientId: string
  code: string
  nameAr: string
  nameEn: string | null
  unit: MeasurementUnit
  unitLabelAr: string
  storageCategory: string
  supplierName: string | null
  allergenInfo: string | null
  isPerishable: boolean
  shelfLifeDays: number | null
  isActive: boolean
  onHandQty: number
  reservedQty: number
  availableQty: number
  minThreshold: number
  criticalThreshold: number
  targetParLevel: number
  stockStatus: StockLevelStatus
  stockStatusLabelAr: string
  lastRestockedAt: string | null
  lastCountedAt: string | null
  estimatedExpiryDate: string | null
  daysUntilEstimatedExpiry: number | null
  shelfLifeState: ShelfLifeAlertState
  usedInRecipesCount: number
  unitCost: number | null
  totalValuation: number | null
  updatedAt: string
}

export interface InventoryMovement {
  id: string
  ingredientId: string
  ingredientCode: string
  ingredientNameAr: string
  unit: MeasurementUnit
  unitLabelAr: string
  transactionType: InventoryTxType
  transactionTypeLabelAr: string
  operationalSubtype: OperationalMovementSubtype
  operationalSubtypeLabelAr: string
  quantityDelta: number
  onHandBefore: number
  onHandAfter: number
  reservedBefore: number
  reservedAfter: number
  unitCostSnapshot: number | null
  totalMovementCost: number | null
  supplierName: string | null
  invoiceReference: string | null
  reason: string
  idempotencyKey: string | null
  performedByUserId: string | null
  performedByName: string | null
  createdAt: string
}

export interface IngredientStockDetail {
  stock: InventoryStockItem
  recentMovements: InventoryMovement[]
  dependentMenuItems: Array<{
    menuItemId: string
    sku: string
    nameAr: string
    isAvailable: boolean
    quantityRequired: number
    wasteFactorPct: number
    effectiveQuantityPerPortion: number
    isOptional: boolean
    preparablePortionsFromThisIngredient: number
  }>
}

export interface PhysicalCountReconciliationResult {
  reconciled: true
  ingredientId: string
  previousOnHandQty: number
  countedQty: number
  varianceDelta: number
  stock: InventoryStockItem
  movement: InventoryMovement | null
}

export interface HistoricalInventoryBalanceItem {
  ingredientId: string
  code: string
  nameAr: string
  unit: MeasurementUnit
  unitLabelAr: string
  isActive: boolean
  onHandQtyAtTimestamp: number
  reservedQtyAtTimestamp: number
  availableQtyAtTimestamp: number
  unitCostSnapshot: number
  valuationAtTimestamp: number
  lastMovementAtOrBefore: string | null
  reconstructionSource:
    | 'ledger_at_or_before'
    | 'ledger_before_first_subsequent'
    | 'current_baseline'
    | 'not_yet_created'
}

export interface HistoricalInventoryBalances {
  asOfTimestamp: string
  totalIngredients: number
  totalOnHandValuation: number
  totalAvailableValuation: number
  items: HistoricalInventoryBalanceItem[]
}

export interface InventoryAlertItem {
  alertKey: string
  ingredientId: string
  ingredientCode: string
  ingredientNameAr: string
  unit: MeasurementUnit
  unitLabelAr: string
  alertType:
    | 'out_of_stock'
    | 'critical_stock'
    | 'low_stock'
    | 'shelf_life_expired'
    | 'shelf_life_expiring_soon'
  severity: 'critical' | 'warning'
  titleAr: string
  detailAr: string
  availableQty: number
  minThreshold: number
  criticalThreshold: number
  targetParLevel: number
  estimatedExpiryDate: string | null
  acknowledgedAt: string | null
  acknowledgedByName: string | null
}

export interface InventoryAlertHistoryItem {
  notificationId: string
  ingredientId: string | null
  ingredientNameAr: string | null
  type: 'low_stock_alert' | 'stockout_alert' | 'kitchen_alert'
  titleAr: string
  messageAr: string
  source: 'kitchen_shortage_report' | 'threshold_acknowledgment' | 'system'
  reportedOrActedByName: string | null
  isAcknowledged: boolean
  acknowledgedAt: string | null
  createdAt: string
  disabledMenuItems?: Array<{ id: string; nameAr: string }>
}

export interface SupplierEvaluationMetrics {
  score: number
  ratingLabelAr: string
  averageDeliveryValue: number
  healthyStockRatioPct: number
  lowOrOutIngredientsCount: number
  wasteEventsCountOnSuppliedItems: number
  daysSinceLastDelivery: number | null
  evaluationNoteAr: string
}

export interface SupplierSummary {
  supplierName: string
  ingredientsCount: number
  activeIngredientsCount: number
  totalReceivedTransactions: number
  totalReceivedValuation: number
  lastDeliveryAt: string | null
  evaluation: SupplierEvaluationMetrics
  ingredients: Array<{
    ingredientId: string
    code: string
    nameAr: string
    unit: MeasurementUnit
    unitCost: number
    availableQty: number
    stockStatus: StockLevelStatus
  }>
}

export interface SupplierDetail {
  summary: SupplierSummary
  recentDeliveries: InventoryMovement[]
  relatedPurchaseSuggestions: PurchaseSuggestion[]
}

export interface PurchaseSuggestion {
  id: string
  ingredientId: string
  ingredientCode: string
  ingredientNameAr: string
  unit: MeasurementUnit
  supplierName: string | null
  currentAvailableQty: number
  suggestedQty: number
  estimatedUnitCost: number
  estimatedCost: number
  urgencyScore: number
  rationaleAr: string
  status: SuggestionStatus
  reviewedByName: string | null
  reviewedAt: string | null
  reviewNotes: string | null
  createdAt: string
}

export interface MenuBomAvailabilityItem {
  menuItemId: string
  sku: string
  nameAr: string
  categoryNameAr: string
  isMenuMarkedAvailable: boolean
  autoDisabledReason: string | null
  hasRecipe: boolean
  theoreticalPreparablePortions: number | null
  canPrepareAtLeastOne: boolean
  limitingIngredient: {
    ingredientId: string
    code: string
    nameAr: string
    availableQty: number
    requiredPerPortion: number
    unit: MeasurementUnit
  } | null
  unavailableIngredients: Array<{
    ingredientId: string
    code: string
    nameAr: string
    availableQty: number
    requiredPerPortion: number
    unit: MeasurementUnit
  }>
  lowStockIngredients: Array<{
    ingredientId: string
    code: string
    nameAr: string
    stockStatus: StockLevelStatus
    availableQty: number
    unit: MeasurementUnit
  }>
}

export interface InventoryDashboard {
  totalActiveIngredients: number
  totalTrackedIngredients: number
  normalStockCount: number
  lowStockCount: number
  criticalStockCount: number
  outOfStockCount: number
  expiringSoonCount: number
  expiredShelfLifeCount: number
  pendingSuggestionsCount: number
  totalStockValuation: number
  reservedStockValuation: number
  availableStockValuation: number
  batchTrackingCapability: {
    batchLotTrackingSupported: false
    shelfLifeEstimationSupported: true
    mode: 'ingredient_shelf_life_from_last_restock'
    explanationAr: string
  }
  movementSummaryLast30Days: Array<{
    transactionType: InventoryTxType
    labelAr: string
    transactionsCount: number
    netQuantityDelta: number
    totalValuationImpact: number
  }>
  recentMovements: InventoryMovement[]
  topAlerts: InventoryAlertItem[]
}

export interface InventoryValuationReport {
  periodStart: string
  periodEnd: string
  generatedAt: string
  totals: {
    activeIngredients: number
    totalOnHandValuation: number
    totalAvailableValuation: number
    totalReceivedCostInPeriod: number
    totalWasteAndDamageCostInPeriod: number
    lowOrOutCount: number
  }
  movementBreakdown: Array<{
    transactionType: InventoryTxType
    labelAr: string
    count: number
    totalAbsQuantity: number
    totalValue: number
  }>
  stockValuationItems: Array<{
    ingredientId: string
    code: string
    nameAr: string
    supplierName: string | null
    unit: MeasurementUnit
    onHandQty: number
    reservedQty: number
    availableQty: number
    unitCost: number
    totalValue: number
    stockStatus: StockLevelStatus
  }>
  savedReportsHistory: Array<{
    id: string
    titleAr: string
    periodStart: string
    periodEnd: string
    exportFormat: 'pdf' | 'excel' | 'json'
    generatedByName: string | null
    createdAt: string
  }>
}
