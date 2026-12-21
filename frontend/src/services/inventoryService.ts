import type {
  HistoricalInventoryBalances,
  IngredientStockDetail,
  InventoryAlertHistoryItem,
  InventoryAlertItem,
  InventoryDashboard,
  InventoryMovement,
  InventoryStockItem,
  InventoryTxType,
  InventoryValuationReport,
  MeasurementUnit,
  MenuBomAvailabilityItem,
  OperationalMovementSubtype,
  PaginatedResult,
  PhysicalCountReconciliationResult,
  PurchaseSuggestion,
  StockLevelStatus,
  SuggestionStatus,
  SupplierDetail,
  SupplierSummary,
} from '../types/inventory'
import { apiPatch, apiPost, apiRequest } from './api'

export function generateClientIdempotencyKey(prefix: string): string {
  const rand =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID().replace(/-/g, '').slice(0, 16)
      : `${Date.now()}_${Math.random().toString(36).slice(2, 10)}`
  return `${prefix}_${rand}`
}

export function fetchInventoryDashboardApi(): Promise<InventoryDashboard> {
  return apiRequest<InventoryDashboard>('/inventory/dashboard')
}

export function fetchInventoryStockApi(params?: {
  search?: string
  stockStatus?: StockLevelStatus
  supplierName?: string
  isActive?: boolean
  expiringOnly?: boolean
  page?: number
  pageSize?: number
}): Promise<PaginatedResult<InventoryStockItem>> {
  const qs = new URLSearchParams()
  if (params?.search) qs.set('search', params.search)
  if (params?.stockStatus) qs.set('stockStatus', params.stockStatus)
  if (params?.supplierName) qs.set('supplierName', params.supplierName)
  if (params?.isActive !== undefined) qs.set('isActive', String(params.isActive))
  if (params?.expiringOnly) qs.set('expiringOnly', 'true')
  if (params?.page) qs.set('page', String(params.page))
  if (params?.pageSize) qs.set('pageSize', String(params.pageSize))
  const suffix = qs.toString()
  return apiRequest<PaginatedResult<InventoryStockItem>>(
    `/inventory/stock${suffix ? `?${suffix}` : ''}`,
  )
}

export function fetchIngredientStockDetailApi(
  ingredientId: string,
): Promise<IngredientStockDetail> {
  return apiRequest<IngredientStockDetail>(`/inventory/stock/${ingredientId}`)
}

export function updateStockThresholdsApi(
  ingredientId: string,
  payload: {
    minThreshold: number
    criticalThreshold: number
    targetParLevel: number
  },
): Promise<InventoryStockItem> {
  return apiPatch<InventoryStockItem>(
    `/inventory/stock/${ingredientId}/thresholds`,
    payload,
  )
}

export function receiveStockApi(payload: {
  ingredientId: string
  quantity: number
  unit?: MeasurementUnit
  unitCost?: number | null
  updateStandardCost?: boolean
  isInitialStock?: boolean
  supplierName?: string | null
  invoiceReference?: string | null
  reason?: string | null
  idempotencyKey?: string
}): Promise<{ stock: InventoryStockItem; movement: InventoryMovement }> {
  return apiPost<{ stock: InventoryStockItem; movement: InventoryMovement }>(
    '/inventory/movements/receive',
    payload,
  )
}

export function issueStockApi(payload: {
  ingredientId: string
  quantity: number
  unit?: MeasurementUnit
  destinationStation?: string | null
  reason: string
  idempotencyKey?: string
}): Promise<{ stock: InventoryStockItem; movement: InventoryMovement }> {
  return apiPost<{ stock: InventoryStockItem; movement: InventoryMovement }>(
    '/inventory/movements/issue',
    payload,
  )
}

export function recordWasteOrDamageApi(payload: {
  ingredientId: string
  classification: 'waste' | 'damage'
  quantity: number
  unit?: MeasurementUnit
  reason: string
  idempotencyKey?: string
}): Promise<{ stock: InventoryStockItem; movement: InventoryMovement }> {
  return apiPost<{ stock: InventoryStockItem; movement: InventoryMovement }>(
    '/inventory/movements/waste-damage',
    payload,
  )
}

export function adjustStockManuallyApi(payload: {
  ingredientId: string
  direction: 'increase' | 'decrease'
  quantity: number
  unit?: MeasurementUnit
  reason: string
  idempotencyKey?: string
}): Promise<{ stock: InventoryStockItem; movement: InventoryMovement }> {
  return apiPost<{ stock: InventoryStockItem; movement: InventoryMovement }>(
    '/inventory/movements/adjust',
    payload,
  )
}

export function reconcilePhysicalCountApi(payload: {
  ingredientId: string
  countedQty: number
  unit?: MeasurementUnit
  reason?: string
  idempotencyKey?: string
}): Promise<PhysicalCountReconciliationResult> {
  return apiPost<PhysicalCountReconciliationResult>(
    '/inventory/movements/physical-count',
    payload,
  )
}

export function fetchInventoryMovementsApi(params?: {
  ingredientId?: string
  transactionType?: InventoryTxType
  operationalSubtype?: OperationalMovementSubtype
  supplierName?: string
  fromDate?: string
  toDate?: string
  page?: number
  pageSize?: number
}): Promise<PaginatedResult<InventoryMovement>> {
  const qs = new URLSearchParams()
  if (params?.ingredientId) qs.set('ingredientId', params.ingredientId)
  if (params?.transactionType) qs.set('transactionType', params.transactionType)
  if (params?.operationalSubtype) {
    qs.set('operationalSubtype', params.operationalSubtype)
  }
  if (params?.supplierName) qs.set('supplierName', params.supplierName)
  if (params?.fromDate) qs.set('fromDate', params.fromDate)
  if (params?.toDate) qs.set('toDate', params.toDate)
  if (params?.page) qs.set('page', String(params.page))
  if (params?.pageSize) qs.set('pageSize', String(params.pageSize))
  const suffix = qs.toString()
  return apiRequest<PaginatedResult<InventoryMovement>>(
    `/inventory/movements${suffix ? `?${suffix}` : ''}`,
  )
}

export function fetchHistoricalBalancesApi(params?: {
  asOf?: string
  ingredientId?: string
  search?: string
}): Promise<HistoricalInventoryBalances> {
  const qs = new URLSearchParams()
  if (params?.asOf) qs.set('asOf', params.asOf)
  if (params?.ingredientId) qs.set('ingredientId', params.ingredientId)
  if (params?.search) qs.set('search', params.search)
  const suffix = qs.toString()
  return apiRequest<HistoricalInventoryBalances>(
    `/inventory/historical-balances${suffix ? `?${suffix}` : ''}`,
  )
}

export function fetchInventoryAlertsApi(): Promise<InventoryAlertItem[]> {
  return apiRequest<InventoryAlertItem[]>('/inventory/alerts')
}

export function fetchInventoryAlertHistoryApi(): Promise<
  InventoryAlertHistoryItem[]
> {
  return apiRequest<InventoryAlertHistoryItem[]>('/inventory/alerts/history')
}

export function acknowledgeInventoryAlertApi(
  ingredientId: string,
  actionNote?: string | null,
): Promise<InventoryAlertHistoryItem> {
  return apiPost<InventoryAlertHistoryItem>(
    `/inventory/alerts/${ingredientId}/acknowledge`,
    { actionNote },
  )
}

export function submitKitchenShortageReportApi(payload: {
  ingredientId: string
  urgency?: 'low_stock' | 'out_of_stock'
  station?: string | null
  notes: string
  disableLinkedItems?: boolean
}): Promise<InventoryAlertHistoryItem> {
  return apiPost<InventoryAlertHistoryItem>(
    '/inventory/shortage-reports',
    payload,
  )
}

export function fetchSuppliersApi(): Promise<SupplierSummary[]> {
  return apiRequest<SupplierSummary[]>('/inventory/suppliers')
}

export function fetchSupplierDetailApi(
  supplierName: string,
): Promise<SupplierDetail> {
  return apiRequest<SupplierDetail>(
    `/inventory/suppliers/${encodeURIComponent(supplierName)}`,
  )
}

export function assignSupplierToIngredientsApi(payload: {
  supplierName: string
  ingredientIds: string[]
}): Promise<{ updatedCount: number; supplierName: string }> {
  return apiPost<{ updatedCount: number; supplierName: string }>(
    '/inventory/suppliers/assign',
    payload,
  )
}

export function fetchPurchaseSuggestionsApi(
  status?: SuggestionStatus,
): Promise<PurchaseSuggestion[]> {
  const suffix = status ? `?status=${encodeURIComponent(status)}` : ''
  return apiRequest<PurchaseSuggestion[]>(`/inventory/suggestions${suffix}`)
}

export function syncPurchaseSuggestionsApi(): Promise<PurchaseSuggestion[]> {
  return apiPost<PurchaseSuggestion[]>('/inventory/suggestions/sync')
}

export function reviewPurchaseSuggestionApi(
  suggestionId: string,
  payload: {
    status: 'approved' | 'ordered' | 'received' | 'rejected'
    reviewNotes?: string | null
  },
): Promise<PurchaseSuggestion> {
  return apiPatch<PurchaseSuggestion>(
    `/inventory/suggestions/${suggestionId}/review`,
    payload,
  )
}

export function fetchBomAvailabilityApi(): Promise<MenuBomAvailabilityItem[]> {
  return apiRequest<MenuBomAvailabilityItem[]>('/inventory/bom-availability')
}

export function fetchInventoryValuationReportApi(params?: {
  periodStart?: string
  periodEnd?: string
}): Promise<InventoryValuationReport> {
  const qs = new URLSearchParams()
  if (params?.periodStart) qs.set('periodStart', params.periodStart)
  if (params?.periodEnd) qs.set('periodEnd', params.periodEnd)
  const suffix = qs.toString()
  return apiRequest<InventoryValuationReport>(
    `/inventory/reports/valuation${suffix ? `?${suffix}` : ''}`,
  )
}

export function saveInventoryReportSnapshotApi(payload: {
  titleAr: string
  periodStart: string
  periodEnd: string
  exportFormat?: 'pdf' | 'excel' | 'json'
}): Promise<{ id: string; titleAr: string; createdAt: string }> {
  return apiPost<{ id: string; titleAr: string; createdAt: string }>(
    '/inventory/reports/snapshots',
    payload,
  )
}
