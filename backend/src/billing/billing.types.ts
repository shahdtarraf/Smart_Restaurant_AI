import type {
  BillingRoundingPolicy,
  ConfigurablePaymentMethod,
} from '../config/configuration.js';
import type { PaginatedResult } from '../menu/menu.types.js';
import type { ReservationSummaryKpisDto } from '../reservations/reservations.types.js';
import type { WaitlistSummaryDto } from '../waitlist/waitlist.types.js';

export type { BillingRoundingPolicy, ConfigurablePaymentMethod, PaginatedResult };

/**
 * حالات الفاتورة المتوافقة مع النوع المنشور `public.invoice_lifecycle_status`.
 */
export const INVOICE_DB_STATUSES = [
  'draft',
  'issued',
  'paid',
  'void',
  'refunded',
] as const;

export type InvoiceDbStatus = (typeof INVOICE_DB_STATUSES)[number];

export const INVOICE_DB_STATUS_LABELS_AR: Record<InvoiceDbStatus, string> = {
  draft: 'مسودة',
  issued: 'صادرة',
  paid: 'مدفوعة بالكامل',
  void: 'ملغاة (Void)',
  refunded: 'مستردة',
};

/**
 * الحالة المالية المشتقة للفاتورة بناءً على سجلات الدفع والاسترجاع الفعلية في قاعدة البيانات.
 */
export const DERIVED_INVOICE_PAYMENT_STATUSES = [
  'unpaid',
  'partially_paid',
  'paid',
  'voided',
  'refunded',
] as const;

export type DerivedInvoicePaymentStatus =
  (typeof DERIVED_INVOICE_PAYMENT_STATUSES)[number];

export const DERIVED_PAYMENT_STATUS_LABELS_AR: Record<
  DerivedInvoicePaymentStatus,
  string
> = {
  unpaid: 'غير مدفوعة',
  partially_paid: 'مدفوعة جزئياً',
  paid: 'مدفوعة بالكامل',
  voided: 'ملغاة (Voided)',
  refunded: 'مستردة',
};

export const PAYMENT_METHODS: readonly ConfigurablePaymentMethod[] = [
  'cash',
  'card',
  'electronic',
  'bank_transfer',
  'other',
] as const;

export type DbPaymentMethod = 'cash' | 'card' | 'electronic';

export const PAYMENT_METHOD_LABELS_AR: Record<
  ConfigurablePaymentMethod,
  string
> = {
  cash: 'نقداً (Cash)',
  card: 'بطاقة بنكية (Card)',
  electronic: 'دفع إلكتروني (Electronic)',
  bank_transfer: 'تحويل بنكي (Bank Transfer)',
  other: 'طريقة أخرى (Other)',
};

export function mapMethodToDbEnum(
  method: ConfigurablePaymentMethod,
): DbPaymentMethod {
  if (method === 'card') return 'card';
  if (method === 'electronic' || method === 'bank_transfer') {
    return 'electronic';
  }
  return 'cash';
}

export const PAYMENT_TX_STATUSES = [
  'pending',
  'succeeded',
  'failed',
  'refunded',
] as const;

export type PaymentTxStatus = (typeof PAYMENT_TX_STATUSES)[number];

export const PAYMENT_TX_STATUS_LABELS_AR: Record<PaymentTxStatus, string> = {
  pending: 'قيد المعالجة',
  succeeded: 'ناجحة',
  failed: 'فاشلة',
  refunded: 'استرجاع مالي (Refund)',
};

export interface BillingSettingsDto {
  restaurantNameAr: string;
  restaurantNameEn: string;
  restaurantAddressAr: string;
  restaurantPhone: string;
  restaurantTaxNumber: string | null;
  restaurantTimezone: string;
  currencyCode: string;
  currencyPrecision: number;
  taxRatePct: number;
  pricesIncludeTax: boolean;
  roundingPolicy: BillingRoundingPolicy;
  maxDiscountPct: number;
  enabledPaymentMethods: Array<{
    code: ConfigurablePaymentMethod;
    labelAr: string;
  }>;
  gatewayStatus?: 'internal_pos_only' | 'external_configured';
  externalGatewayConfigured?: boolean;
  externalGatewayNoteAr?: string;
}

export interface InvoiceLineSnapshotDto {
  orderItemId: string;
  menuItemId: string;
  sku: string;
  nameAr: string;
  nameEn: string | null;
  quantity: number;
  unitPrice: number;
  lineTotal: number;
}

export interface InvoiceRestaurantSnapshotDto {
  nameAr: string;
  nameEn: string;
  addressAr: string;
  phone: string;
  taxNumber: string | null;
}

export interface InvoiceCustomerSnapshotDto {
  id: string | null;
  name: string;
  phone: string | null;
  email: string | null;
}

export interface BillingAuditEventDto {
  id: string;
  eventType: string;
  titleAr: string;
  messageAr: string;
  actorName: string | null;
  createdAt: string;
}

export interface PaymentRecordDto {
  id: string;
  invoiceId: string;
  invoiceNumber: string;
  orderId: string;
  orderNumber: string;
  paymentMethod: ConfigurablePaymentMethod;
  paymentMethodLabelAr: string;
  dbPaymentMethod: DbPaymentMethod;
  amount: number;
  status: PaymentTxStatus;
  statusLabelAr: string;
  isRefund: boolean;
  originalPaymentId: string | null;
  refundedAmountForThisPayment: number;
  refundableRemainingAmount: number;
  attemptNumber: number;
  reference: string | null;
  notes: string | null;
  failureReason: string | null;
  processedBy: string | null;
  processedByName: string | null;
  paidAt: string | null;
  createdAt: string;
}

export interface InvoiceSummaryDto {
  id: string;
  invoiceNumber: string;
  orderId: string;
  orderNumber: string;
  orderType: string;
  orderStatus: string;
  tableLabel: string | null;
  customerId: string | null;
  customerName: string;
  customerPhone: string | null;
  subtotal: number;
  discountAmount: number;
  taxRatePct: number;
  taxAmount: number;
  totalAmount: number;
  grossPaidAmount: number;
  refundedAmount: number;
  netPaidAmount: number;
  remainingBalance: number;
  currencyCode: string;
  invoiceStatus: InvoiceDbStatus;
  invoiceStatusLabelAr: string;
  paymentStatus: DerivedInvoicePaymentStatus;
  paymentStatusLabelAr: string;
  issuedBy: string | null;
  issuedByName: string | null;
  issuedAt: string;
  paidAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface InvoiceDetailDto extends InvoiceSummaryDto {
  restaurant: InvoiceRestaurantSnapshotDto;
  customer: InvoiceCustomerSnapshotDto;
  items: InvoiceLineSnapshotDto[];
  payments: PaymentRecordDto[];
  auditEvents: BillingAuditEventDto[];
  voidReason: string | null;
  voidedAt: string | null;
  voidedByName: string | null;
  notes: string | null;
}

export interface InvoiceBalanceDto {
  invoiceId: string;
  invoiceNumber: string;
  orderId: string;
  currencyCode: string;
  totalAmount: number;
  grossPaidAmount: number;
  refundedAmount: number;
  netPaidAmount: number;
  remainingBalance: number;
  invoiceStatus: InvoiceDbStatus;
  invoiceStatusLabelAr: string;
  paymentStatus: DerivedInvoicePaymentStatus;
  paymentStatusLabelAr: string;
}

export interface RecordPaymentResultDto {
  payment: PaymentRecordDto;
  invoice: InvoiceDetailDto;
  idempotentReplay: boolean;
  canRetry?: boolean;
  alternativeMethods?: Array<{
    code: ConfigurablePaymentMethod;
    labelAr: string;
  }>;
}

export interface RequestBillResultDto {
  status: 'invoice_ready' | 'bill_requested';
  orderId: string;
  orderNumber: string;
  invoice: InvoiceDetailDto | null;
  messageAr: string;
}

export interface EligibleOrderForInvoiceDto {
  id: string;
  orderNumber: string;
  orderType: string;
  orderStatus: string;
  paymentStatus: string;
  customerId: string | null;
  customerName: string | null;
  tableLabel: string | null;
  subtotal: number;
  discountAmount: number;
  taxAmount: number;
  totalAmount: number;
  itemsCount: number;
  placedAt: string;
  existingInvoiceId: string | null;
  existingInvoiceNumber: string | null;
}

export interface BillingSummaryKpisDto {
  currencyCode: string;
  totalInvoicesCount: number;
  paidInvoicesCount: number;
  partiallyPaidInvoicesCount: number;
  unpaidInvoicesCount: number;
  voidedInvoicesCount: number;
  refundedInvoicesCount: number;
  totalBilledAmount: number;
  totalGrossCollectedAmount: number;
  totalRefundedAmount: number;
  netCollectedAmount: number;
  totalOutstandingBalance: number;
  paymentMethodBreakdown: Array<{
    method: ConfigurablePaymentMethod;
    labelAr: string;
    paymentsCount: number;
    totalAmount: number;
  }>;
}

export interface OperationsFinancialReportDto {
  generatedAt: string;
  restaurantTimezone: string;
  reservations: ReservationSummaryKpisDto;
  waitlist: WaitlistSummaryDto;
  billing: BillingSummaryKpisDto;
}
