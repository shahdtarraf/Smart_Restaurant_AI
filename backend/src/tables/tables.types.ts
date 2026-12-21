export const TABLE_ZONES = ['indoor', 'outdoor'] as const;
export type TableZone = (typeof TABLE_ZONES)[number];

export const TABLE_ZONE_LABELS_AR: Record<TableZone, string> = {
  indoor: 'الصالة الداخلية',
  outdoor: 'الجلسة الخارجية / التراس',
};

/**
 * حالات الطاولة التشغيلية المتوافقة بالكامل مع النوع المنشور `public.restaurant_table_status`.
 */
export const TABLE_STATUSES = [
  'available',
  'reserved',
  'occupied',
  'cleaning',
  'out_of_service',
] as const;

export type TableStatus = (typeof TABLE_STATUSES)[number];

export const TABLE_STATUS_LABELS_AR: Record<TableStatus, string> = {
  available: 'متاحة',
  reserved: 'محجوزة',
  occupied: 'مشغولة',
  cleaning: 'قيد التنظيف',
  out_of_service: 'غير متاحة / خارج الخدمة',
};

export const TABLE_SHAPES = ['rectangle', 'round', 'square', 'booth'] as const;
export type TableShape = (typeof TABLE_SHAPES)[number];

export const TABLE_SHAPE_LABELS_AR: Record<TableShape, string> = {
  rectangle: 'مستطيلة',
  round: 'دائرية',
  square: 'مربعة',
  booth: 'جلسة جانبية (Booth)',
};

export interface TableFloorLayoutMeta {
  floorX: number;
  floorY: number;
  shape: TableShape;
  section: string | null;
}

export interface TableSummaryDto {
  id: string;
  tableNumber: number;
  label: string;
  capacity: number;
  zone: TableZone;
  zoneLabelAr: string;
  status: TableStatus;
  statusLabelAr: string;
  isActive: boolean;
  description: string | null;
  section: string | null;
  floorX: number;
  floorY: number;
  shape: TableShape;
  shapeLabelAr: string;
  activeOrderCount: number;
  activeOrderNumber: string | null;
  nextReservationId: string | null;
  nextReservationCode: string | null;
  nextReservationFrom: string | null;
  nextReservationUntil: string | null;
  nextReservationPartySize: number | null;
  createdAt: string;
  updatedAt: string;
}

export interface TableReservationSlotDto {
  id: string;
  confirmationCode: string;
  customerName: string;
  partySize: number;
  status: string;
  reservedFrom: string;
  reservedUntil: string;
}

export interface TableActiveOrderDto {
  id: string;
  orderNumber: string;
  orderStatus: string;
  paymentStatus: string;
  totalAmount: number;
  placedAt: string;
}

export interface TableDetailDto extends TableSummaryDto {
  todayReservations: TableReservationSlotDto[];
  activeOrders: TableActiveOrderDto[];
}

export interface TableAvailabilityCandidateDto extends TableSummaryDto {
  isAvailableForWindow: boolean;
  conflictReasons: string[];
  fitScore: number;
}

export interface NearestAvailableSlotDto {
  reservedFrom: string;
  reservedUntil: string;
  localDate: string;
  localStartTime: string;
  localEndTime: string;
  availableCount: number;
  recommendedTableId: string | null;
}

export interface TableAvailabilityResponseDto {
  reservedFrom: string;
  reservedUntil: string;
  durationMinutes: number;
  partySize: number;
  preferredZone: TableZone | null;
  restaurantTimezone: string;
  localDate: string;
  localStartTime: string;
  localEndTime: string;
  crossesMidnight: boolean;
  availableTables: TableAvailabilityCandidateDto[];
  unavailableTables: TableAvailabilityCandidateDto[];
  recommendedTableId: string | null;
  nearestAvailableSlots?: NearestAvailableSlotDto[];
}
