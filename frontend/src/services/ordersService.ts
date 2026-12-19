import type {
  CartValidationResponse,
  DiningTable,
  KdsQueueResponse,
  KitchenStation,
  OrderAuditEvent,
  OrderDetail,
  OrderInventoryMovement,
  OrderLifecycleStatus,
  OrderSummary,
  OrderType,
  PaginatedResult,
} from '../types/orders'
import { apiPatch, apiPost, apiRequest } from './api'

export function generateOrderIdempotencyKey(): string {
  const rand =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID().replace(/-/g, '').slice(0, 18)
      : `${Date.now()}_${Math.random().toString(36).slice(2, 10)}`
  return `ord_${rand}`
}

export function fetchOrderTablesApi(): Promise<DiningTable[]> {
  return apiRequest<DiningTable[]>('/orders/tables')
}

export function validateCartApi(payload: {
  orderType?: OrderType
  tableId?: string | null
  items: Array<{
    menuItemId: string
    quantity: number
    specialInstructions?: string | null
  }>
}): Promise<CartValidationResponse> {
  return apiPost<CartValidationResponse>('/orders/validate-cart', payload)
}

export function createOrderApi(payload: {
  orderType: OrderType
  tableId?: string | null
  customerId?: string | null
  discountAmount?: number
  customerNotes?: string | null
  idempotencyKey?: string
  items: Array<{
    menuItemId: string
    quantity: number
    specialInstructions?: string | null
  }>
}): Promise<OrderDetail> {
  return apiPost<OrderDetail>('/orders', payload)
}

export function fetchOrdersApi(params?: {
  status?: OrderLifecycleStatus
  orderType?: OrderType
  activeOnly?: boolean
  search?: string
  fromDate?: string
  toDate?: string
  page?: number
  pageSize?: number
}): Promise<PaginatedResult<OrderSummary>> {
  const qs = new URLSearchParams()
  if (params?.status) qs.set('status', params.status)
  if (params?.orderType) qs.set('orderType', params.orderType)
  if (params?.activeOnly) qs.set('activeOnly', 'true')
  if (params?.search) qs.set('search', params.search)
  if (params?.fromDate) qs.set('fromDate', params.fromDate)
  if (params?.toDate) qs.set('toDate', params.toDate)
  if (params?.page) qs.set('page', String(params.page))
  if (params?.pageSize) qs.set('pageSize', String(params.pageSize))
  const suffix = qs.toString()
  return apiRequest<PaginatedResult<OrderSummary>>(
    `/orders${suffix ? `?${suffix}` : ''}`,
  )
}

export function fetchOrderDetailApi(orderId: string): Promise<OrderDetail> {
  return apiRequest<OrderDetail>(`/orders/${orderId}`)
}

export function fetchOrderAuditApi(orderId: string): Promise<{
  orderId: string
  orderNumber: string
  auditEvents: OrderAuditEvent[]
  inventoryMovements: OrderInventoryMovement[]
}> {
  return apiRequest(`/orders/${orderId}/audit`)
}

export function updatePendingOrderApi(
  orderId: string,
  payload: { tableId?: string | null; customerNotes?: string | null },
): Promise<OrderDetail> {
  return apiPatch<OrderDetail>(`/orders/${orderId}`, payload)
}

export function confirmOrderApi(orderId: string): Promise<OrderDetail> {
  return apiPost<OrderDetail>(`/orders/${orderId}/confirm`)
}

export function startOrderPreparationApi(
  orderId: string,
  assignedChefId?: string | null,
): Promise<OrderDetail> {
  return apiPost<OrderDetail>(`/orders/${orderId}/start-preparation`, {
    assignedChefId: assignedChefId ?? undefined,
  })
}

export function markOrderReadyApi(orderId: string): Promise<OrderDetail> {
  return apiPost<OrderDetail>(`/orders/${orderId}/ready`)
}

export function serveOrderApi(orderId: string): Promise<OrderDetail> {
  return apiPost<OrderDetail>(`/orders/${orderId}/serve`)
}

export function completeOrderApi(orderId: string): Promise<OrderDetail> {
  return apiPost<OrderDetail>(`/orders/${orderId}/complete`)
}

export function cancelOrderApi(
  orderId: string,
  reason: string,
): Promise<OrderDetail> {
  return apiPost<OrderDetail>(`/orders/${orderId}/cancel`, { reason })
}

export function fetchKdsQueueApi(params?: {
  station?: KitchenStation
  status?: Extract<
    OrderLifecycleStatus,
    'pending' | 'confirmed' | 'preparing' | 'ready'
  >
  delayedOnly?: boolean
  includeRecentCompleted?: boolean
}): Promise<KdsQueueResponse> {
  const qs = new URLSearchParams()
  if (params?.station) qs.set('station', params.station)
  if (params?.status) qs.set('status', params.status)
  if (params?.delayedOnly) qs.set('delayedOnly', 'true')
  if (params?.includeRecentCompleted) qs.set('includeRecentCompleted', 'true')
  const suffix = qs.toString()
  return apiRequest<KdsQueueResponse>(`/kds/orders${suffix ? `?${suffix}` : ''}`)
}

export function updateKdsItemStatusApi(
  orderId: string,
  itemId: string,
  status: 'preparing' | 'ready' | 'served',
): Promise<OrderDetail> {
  return apiPatch<OrderDetail>(
    `/kds/orders/${orderId}/items/${itemId}/status`,
    { status },
  )
}
