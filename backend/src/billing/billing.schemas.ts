import Joi from 'joi';
import {
  DERIVED_INVOICE_PAYMENT_STATUSES,
  INVOICE_DB_STATUSES,
  PAYMENT_METHODS,
  PAYMENT_TX_STATUSES,
  type ConfigurablePaymentMethod,
  type DerivedInvoicePaymentStatus,
  type InvoiceDbStatus,
  type PaymentTxStatus,
} from './billing.types.js';

export interface RequestBillDto {
  orderId: string;
  preferredPaymentMethod?: ConfigurablePaymentMethod;
  notes?: string | null;
}

export interface CreateInvoiceDto {
  orderId: string;
  discountAmount?: number;
  notes?: string | null;
  idempotencyKey?: string;
}

export interface VoidInvoiceDto {
  reason: string;
}

export interface ListInvoicesQueryDto {
  status?: InvoiceDbStatus;
  paymentStatus?: DerivedInvoicePaymentStatus;
  fromDate?: string;
  toDate?: string;
  search?: string;
  page?: number;
  pageSize?: number;
}

export interface RecordPaymentDto {
  invoiceId?: string;
  orderId?: string;
  amount: number;
  paymentMethod: ConfigurablePaymentMethod;
  reference?: string | null;
  notes?: string | null;
  succeeded?: boolean;
  failureReason?: string | null;
  idempotencyKey?: string;
}

export interface RefundPaymentDto {
  amount?: number;
  reason: string;
  idempotencyKey?: string;
}

export interface ListPaymentsQueryDto {
  invoiceId?: string;
  orderId?: string;
  paymentMethod?: ConfigurablePaymentMethod;
  status?: PaymentTxStatus;
  fromDate?: string;
  toDate?: string;
  search?: string;
  page?: number;
  pageSize?: number;
}

const idempotencyKeySchema = Joi.string()
  .trim()
  .pattern(/^[A-Za-z0-9_:-]{8,128}$/)
  .messages({
    'string.pattern.base':
      'مفتاح منع التكرار (Idempotency Key) يجب أن يتكون من 8 إلى 128 محرفاً',
  });

const isoDateOnly = Joi.string().pattern(/^\d{4}-\d{2}-\d{2}$/);

export const createInvoiceSchema = Joi.object<CreateInvoiceDto>({
  orderId: Joi.string().uuid().required(),
  discountAmount: Joi.number().min(0).max(100_000_000).precision(2).optional(),
  notes: Joi.string().trim().max(500).allow(null, '').optional(),
  idempotencyKey: idempotencyKeySchema.optional(),
});

export const voidInvoiceSchema = Joi.object<VoidInvoiceDto>({
  reason: Joi.string().trim().min(5).max(400).required().messages({
    'string.min': 'يجب توثيق سبب إلغاء الفاتورة (5 محارف على الأقل)',
    'any.required': 'سبب إلغاء الفاتورة مطلوب',
  }),
});

export const listInvoicesQuerySchema = Joi.object<ListInvoicesQueryDto>({
  status: Joi.string()
    .valid(...INVOICE_DB_STATUSES)
    .optional(),
  paymentStatus: Joi.string()
    .valid(...DERIVED_INVOICE_PAYMENT_STATUSES)
    .optional(),
  fromDate: isoDateOnly.optional(),
  toDate: isoDateOnly.optional(),
  search: Joi.string().trim().max(120).allow('').optional(),
  page: Joi.number().integer().min(1).max(10_000).default(1),
  pageSize: Joi.number().integer().min(1).max(100).default(20),
});

export const recordPaymentSchema = Joi.object<RecordPaymentDto>({
  invoiceId: Joi.string().uuid().optional(),
  orderId: Joi.string().uuid().optional(),
  amount: Joi.number().positive().max(1_000_000_000).precision(2).required(),
  paymentMethod: Joi.string()
    .valid(...PAYMENT_METHODS)
    .required(),
  reference: Joi.string().trim().max(120).allow(null, '').optional(),
  notes: Joi.string().trim().max(400).allow(null, '').optional(),
  succeeded: Joi.boolean().default(true),
  failureReason: Joi.string().trim().max(300).allow(null, '').optional(),
  idempotencyKey: idempotencyKeySchema.optional(),
}).custom((val: RecordPaymentDto, helpers) => {
  if (!val.invoiceId && !val.orderId) {
    return helpers.error('any.custom', {
      message: 'يجب تحديد رقم الفاتورة (invoiceId) أو رقم الطلب (orderId)',
    });
  }
  return val;
});

export const refundPaymentSchema = Joi.object<RefundPaymentDto>({
  amount: Joi.number().positive().max(1_000_000_000).precision(2).optional(),
  reason: Joi.string().trim().min(5).max(400).required().messages({
    'string.min': 'يجب توثيق سبب الاسترجاع المالي (5 محارف على الأقل)',
    'any.required': 'سبب الاسترجاع المالي مطلوب',
  }),
  idempotencyKey: idempotencyKeySchema.optional(),
});

export const requestBillSchema = Joi.object<RequestBillDto>({
  orderId: Joi.string().uuid().required(),
  preferredPaymentMethod: Joi.string()
    .valid(...PAYMENT_METHODS)
    .optional(),
  notes: Joi.string().trim().max(300).allow(null, '').optional(),
});

export const listPaymentsQuerySchema = Joi.object<ListPaymentsQueryDto>({
  invoiceId: Joi.string().uuid().optional(),
  orderId: Joi.string().uuid().optional(),
  paymentMethod: Joi.string()
    .valid(...PAYMENT_METHODS)
    .optional(),
  status: Joi.string()
    .valid(...PAYMENT_TX_STATUSES)
    .optional(),
  fromDate: isoDateOnly.optional(),
  toDate: isoDateOnly.optional(),
  search: Joi.string().trim().max(120).allow('').optional(),
  page: Joi.number().integer().min(1).max(10_000).default(1),
  pageSize: Joi.number().integer().min(1).max(100).default(20),
});
