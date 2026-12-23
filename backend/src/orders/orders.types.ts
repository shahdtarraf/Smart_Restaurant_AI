import type { InventoryTxType } from '../inventory/inventory.types.js';
import type { MeasurementUnit, PaginatedResult } from '../menu/menu.types.js';

export type { PaginatedResult };

export const ORDER_TYPES = ['dine_in', 'takeaway'] as const;
export type OrderType = (typeof ORDER_TYPES)[number];

export const ORDER_TYPE_LABELS_AR: Record<OrderType, string> = {
  dine_in: 'داخل الصالة (Dine-in)',
  takeaway: 'سفري / استلام (Takeaway)',
};

export const ORDER_LIFECYCLE_STATUSES = [
  'pending',
  'confirmed',
  'preparing',
  'ready',
  'served',
  'completed',
  'cancelled',
] as const;

export type OrderLifecycleStatus = (typeof ORDER_LIFECYCLE_STATUSES)[number];

export const ORDER_STATUS_LABELS_AR: Record<OrderLifecycleStatus, string> = {
  pending: 'قيد الانتظار',
  confirmed: 'مؤكد للمطبخ',
  preparing: 'قيد التحضير',
  ready: 'جاهز للتقديم',
  served: 'تم التقديم / التسليم',
  completed: 'مكتمل',
  cancelled: 'ملغي',
};

export const ORDER_PAYMENT_STATUSES = [
  'unpaid',
  'pending',
  'partially_paid',
  'paid',
  'failed',
  'refunded',
] as const;

export type OrderPaymentStatus = (typeof ORDER_PAYMENT_STATUSES)[number];

export const ORDER_PAYMENT_LABELS_AR: Record<OrderPaymentStatus, string> = {
  unpaid: 'غير مدفوع',
  pending: 'بانتظار الدفع',
  partially_paid: 'مدفوع جزئياً',
  paid: 'مدفوع',
  failed: 'فشل الدفع',
  refunded: 'مسترد',
};

export const ORDER_ITEM_STATUSES = [
  'pending',
  'preparing',
  'ready',
  'served',
  'cancelled',
] as const;

export type OrderItemStatus = (typeof ORDER_ITEM_STATUSES)[number];

export const ORDER_ITEM_STATUS_LABELS_AR: Record<OrderItemStatus, string> = {
  pending: 'بانتظار التحضير',
  preparing: 'قيد التحضير',
  ready: 'جاهز',
  served: 'مُسلَّم',
  cancelled: 'ملغي',
};

export const INVENTORY_COMMITMENT_STATES = [
  'none',
  'reserved',
  'consumed',
  'released',
] as const;

export type InventoryCommitmentState =
  (typeof INVENTORY_COMMITMENT_STATES)[number];

export const INVENTORY_COMMITMENT_LABELS_AR: Record<
  InventoryCommitmentState,
  string
> = {
  none: 'لا توجد مكونات محجوزة',
  reserved: 'تم حجز المكونات',
  consumed: 'تم خصم الاستهلاك الفعلي',
  released: 'تم تحرير الحجز بعد الإلغاء',
};

export const KITCHEN_STATIONS = [
  'hot_kitchen',
  'cold_kitchen',
  'grill',
  'bakery',
  'drinks',
  'desserts',
] as const;

export type KitchenStation = (typeof KITCHEN_STATIONS)[number];

export const KITCHEN_STATION_LABELS_AR: Record<KitchenStation, string> = {
  hot_kitchen: 'المطبخ الساخن',
  cold_kitchen: 'المطبخ البارد والمقبلات',
  grill: 'قسم المشويات',
  bakery: 'الفرن والمعجنات',
  drinks: 'المشروبات والعصائر',
  desserts: 'الحلويات',
};

export type SlaStatus = 'on_time' | 'warning' | 'delayed';

export const SLA_STATUS_LABELS_AR: Record<SlaStatus, string> = {
  on_time: 'ضمن الوقت',
  warning: 'يقترب من التأخير',
  delayed: 'متأخر عن الوقت المستهدف',
};

export interface DiningTableDto {
  id: string;
  tableNumber: number;
  label: string;
  capacity: number;
  zone: 'indoor' | 'outdoor';
  status: string;
  isActive: boolean;
}

export interface OrderItemDto {
  id: string;
  orderId: string;
  menuItemId: string;
  menuItemSku: string;
  menuItemNameAr: string;
  menuItemNameEn: string | null;
  quantity: number;
  unitPrice: number;
  lineTotal: number;
  itemStatus: OrderItemStatus;
  itemStatusLabelAr: string;
  station: KitchenStation;
  stationLabelAr: string;
  specialInstructions: string | null;
  preparedByEmployeeId: string | null;
  preparedByName: string | null;
  startedAt: string | null;
  readyAt: string | null;
  createdAt: string;
}

export interface OrderInventoryMovementDto {
  id: string;
  ingredientId: string;
  ingredientCode: string;
  ingredientNameAr: string;
  unit: MeasurementUnit;
  transactionType: InventoryTxType;
  quantityDelta: number;
  onHandBefore: number;
  onHandAfter: number;
  reservedBefore: number;
  reservedAfter: number;
  unitCostSnapshot: number | null;
  notes: string | null;
  performedByName: string | null;
  createdAt: string;
}

export interface OrderAuditEventDto {
  id: string;
  eventType: string;
  titleAr: string;
  messageAr: string;
  actorName: string | null;
  createdAt: string;
}

export interface OrderSummaryDto {
  id: string;
  orderNumber: string;
  orderType: OrderType;
  orderTypeLabelAr: string;
  orderStatus: OrderLifecycleStatus;
  orderStatusLabelAr: string;
  paymentStatus: OrderPaymentStatus;
  paymentStatusLabelAr: string;
  inventoryState: InventoryCommitmentState;
  inventoryStateLabelAr: string;
  customerId: string | null;
  customerName: string | null;
  tableId: string | null;
  tableNumber: number | null;
  tableLabel: string | null;
  priorityScore: number;
  subtotal: number;
  discountAmount: number;
  taxAmount: number;
  totalAmount: number;
  estimatedPrepMinutes: number;
  actualPrepMinutes: number | null;
  elapsedMinutes: number;
  delayMinutes: number;
  slaStatus: SlaStatus;
  itemsCount: number;
  totalUnitsCount: number;
  customerNotes: string | null;
  cancellationReason: string | null;
  placedAt: string;
  confirmedAt: string | null;
  prepStartedAt: string | null;
  readyAt: string | null;
  servedAt: string | null;
  completedAt: string | null;
  cancelledAt: string | null;
  slaBreachedAt: string | null;
}

export interface OrderDetailDto extends OrderSummaryDto {
  items: OrderItemDto[];
  recipeWarnings: string[];
  inventoryMovements: OrderInventoryMovementDto[];
  auditEvents: OrderAuditEventDto[];
}

export interface CartSubstituteSuggestionDto {
  menuItemId: string;
  nameAr: string;
  categoryNameAr: string;
  price: number;
  prepTimeMinutes: number;
  averageRating: number;
  imageUrl: string | null;
}

export interface CartKitchenLoadDto {
  activeOrdersCount: number;
  capacityLimit: number;
  isOverloaded: boolean;
  extraPrepMinutes: number;
  warningMessageAr: string | null;
}

export interface CartValidationItemDto {
  menuItemId: string;
  sku: string;
  nameAr: string;
  unitPrice: number;
  quantity: number;
  lineTotal: number;
  prepTimeMinutes: number;
  station: KitchenStation;
  stationLabelAr: string;
  hasRecipe: boolean;
  isAvailable: boolean;
  canFulfillStock: boolean;
  shortageReason: string | null;
  suggestedSubstitutes?: CartSubstituteSuggestionDto[];
}

export interface CartValidationResponseDto {
  valid: boolean;
  items: CartValidationItemDto[];
  subtotal: number;
  taxRatePct: number;
  estimatedTaxAmount: number;
  estimatedTotal: number;
  estimatedPrepMinutes: number;
  kitchenLoad?: CartKitchenLoadDto;
  blockingIssues: string[];
  recipeWarnings: string[];
}

export interface KdsItemIngredientDto {
  ingredientId: string;
  nameAr: string;
  /** الكمية الإجمالية = كمية الوصفة × عدد الحصص المطلوبة */
  quantityRequired: number;
  /** كمية الحصة الواحدة */
  perPortionQuantity?: number;
  unit: string;
  isOptional: boolean;
  availableQty: number;
  stockStatus: 'normal' | 'low' | 'critical' | 'out_of_stock';
}

export type KdsPriorityLevel = 'normal' | 'high' | 'critical';

export const KDS_PRIORITY_LABELS_AR: Record<KdsPriorityLevel, string> = {
  normal: 'عادي',
  high: 'أولوية مرتفعة',
  critical: 'عاجل',
};

export interface KdsOrderItemDto {
  id: string;
  menuItemId: string;
  menuItemSku: string;
  menuItemNameAr: string;
  quantity: number;
  itemStatus: OrderItemStatus;
  itemStatusLabelAr: string;
  station: KitchenStation;
  stationLabelAr: string;
  specialInstructions: string | null;
  preparedByName: string | null;
  startedAt: string | null;
  readyAt: string | null;
  ingredients?: KdsItemIngredientDto[];
}

/**
 * بطاقة الطلب في شاشة المطبخ (KDS):
 * تُحجب عنها بيانات الزبون الحساسة (البريد/الهاتف) والتفاصيل المالية غير التشغيلية.
 */
export interface KdsOrderDto {
  id: string;
  orderNumber: string;
  orderType: OrderType;
  orderTypeLabelAr: string;
  tableNumber: number | null;
  tableLabel: string | null;
  orderStatus: OrderLifecycleStatus;
  orderStatusLabelAr: string;
  inventoryState: InventoryCommitmentState;
  priorityScore: number;
  smartPriorityScore?: number;
  priorityLevel?: KdsPriorityLevel;
  priorityLabelAr?: string;
  estimatedPrepMinutes: number;
  actualPrepMinutes?: number | null;
  elapsedMinutes: number;
  delayMinutes: number;
  slaStatus: SlaStatus;
  slaStatusLabelAr: string;
  customerNotes: string | null;
  placedAt: string;
  confirmedAt: string | null;
  prepStartedAt: string | null;
  readyAt: string | null;
  slaBreachedAt: string | null;
  stationsPresent: KitchenStation[];
  allItemsReady: boolean;
  items: KdsOrderItemDto[];
}

export interface KdsQueueResponseDto {
  serverTimestamp: string;
  slaConfig: {
    warningThresholdPct: number;
    criticalDelayMinutes: number;
  };
  summary: {
    pendingCount: number;
    confirmedCount: number;
    preparingCount: number;
    readyCount: number;
    delayedCount: number;
    totalActiveCount: number;
  };
  orders: KdsOrderDto[];
}
