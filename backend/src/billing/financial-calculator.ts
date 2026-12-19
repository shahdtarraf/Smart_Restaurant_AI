import { BadRequestException, ConflictException } from '@nestjs/common';
import type { BillingRoundingPolicy } from '../config/configuration.js';
import type {
  DerivedInvoicePaymentStatus,
  InvoiceDbStatus,
} from './billing.types.js';

/**
 * حسابات مالية دقيقة بوحدة السنت/الفلس الصحيحة (Integer Minor Units) لتجنب أخطاء IEEE 754 Floating Point،
 * وتتكامل مع دقة PostgreSQL `NUMERIC(12,2)` والقيد الهيكلي `total_amount = subtotal - discount_amount + tax_amount`.
 */
export function toMinorUnits(amount: number): number {
  return Math.round((amount + Number.EPSILON) * 100);
}

export function fromMinorUnits(minor: number): number {
  return Math.round(minor) / 100;
}

export function applyRoundingPolicy(
  amount: number,
  policy: BillingRoundingPolicy,
  precision: number,
): number {
  const safePrecision = precision === 0 ? 0 : 2;
  if (policy === 'nearest_50') {
    return Math.round(amount / 50) * 50;
  }
  if (policy === 'nearest_100') {
    return Math.round(amount / 100) * 100;
  }
  const factor = 10 ** safePrecision;
  if (policy === 'floor') {
    return Math.floor(amount * factor + 1e-9) / factor;
  }
  if (policy === 'ceil') {
    return Math.ceil(amount * factor - 1e-9) / factor;
  }
  // half_up
  return Math.round((amount + Number.EPSILON) * factor) / factor;
}

export interface CalculateInvoiceTotalsInput {
  items: Array<{ quantity: number; unitPrice: number }>;
  discountAmount?: number;
  taxRatePct: number;
  pricesIncludeTax: boolean;
  roundingPolicy: BillingRoundingPolicy;
  precision: number;
  maxDiscountPct: number;
}

export interface CalculatedInvoiceTotals {
  subtotal: number;
  discountAmount: number;
  taxRatePct: number;
  taxAmount: number;
  totalAmount: number;
}

export function calculateInvoiceTotals(
  input: CalculateInvoiceTotalsInput,
): CalculatedInvoiceTotals {
  if (!input.items || input.items.length === 0) {
    throw new BadRequestException({
      statusCode: 400,
      errorCode: 'EMPTY_INVOICE_ITEMS',
      message: 'لا يمكن إصدار فاتورة لطلب لا يحتوي على أصناف',
    });
  }

  let rawSubtotalMinor = 0;
  for (const item of input.items) {
    const lineMinor = toMinorUnits(item.unitPrice) * item.quantity;
    rawSubtotalMinor += lineMinor;
  }

  const requestedDiscount = fromMinorUnits(
    toMinorUnits(input.discountAmount ?? 0),
  );

  if (requestedDiscount < 0 || toMinorUnits(requestedDiscount) > rawSubtotalMinor) {
    throw new BadRequestException({
      statusCode: 400,
      errorCode: 'INVALID_DISCOUNT_AMOUNT',
      message: 'قيمة الخصم يجب أن تكون بين 0 والمجموع الفرعي للفاتورة',
    });
  }

  const maxAllowedDiscountMinor = Math.round(
    (rawSubtotalMinor * input.maxDiscountPct) / 100,
  );
  if (toMinorUnits(requestedDiscount) > maxAllowedDiscountMinor) {
    throw new BadRequestException({
      statusCode: 400,
      errorCode: 'DISCOUNT_EXCEEDS_POLICY_LIMIT',
      message: `الخصم المطلوب يتجاوز الحد الأقصى المسموح به وفق سياسة المطعم (${input.maxDiscountPct}%)`,
    });
  }

  const taxRatePct = Math.max(0, Math.min(100, input.taxRatePct));

  if (!input.pricesIncludeTax) {
    const subtotal = fromMinorUnits(rawSubtotalMinor);
    const discountAmount = requestedDiscount;
    const taxableMinor = rawSubtotalMinor - toMinorUnits(discountAmount);
    const rawTax = (fromMinorUnits(taxableMinor) * taxRatePct) / 100;
    const taxAmount = applyRoundingPolicy(
      rawTax,
      input.roundingPolicy,
      input.precision,
    );
    const totalMinor = taxableMinor + toMinorUnits(taxAmount);
    return {
      subtotal,
      discountAmount,
      taxRatePct,
      taxAmount,
      totalAmount: fromMinorUnits(totalMinor),
    };
  }

  // الأسعار شاملة الضريبة: نستخرج صافي القيمة والضريبة مع ضمان exact invariant (total = subtotal - discount + tax)
  const grossAfterDiscount = fromMinorUnits(
    rawSubtotalMinor - toMinorUnits(requestedDiscount),
  );
  const roundedGrossTotal = applyRoundingPolicy(
    grossAfterDiscount,
    input.roundingPolicy,
    input.precision,
  );
  const divisor = 1 + taxRatePct / 100;
  const netBase =
    taxRatePct > 0
      ? applyRoundingPolicy(
          roundedGrossTotal / divisor,
          'half_up',
          input.precision,
        )
      : roundedGrossTotal;
  const taxMinor = Math.max(0, toMinorUnits(roundedGrossTotal) - toMinorUnits(netBase));
  const netSubtotalMinor = toMinorUnits(netBase) + toMinorUnits(requestedDiscount);

  return {
    subtotal: fromMinorUnits(netSubtotalMinor),
    discountAmount: requestedDiscount,
    taxRatePct,
    taxAmount: fromMinorUnits(taxMinor),
    totalAmount: fromMinorUnits(netSubtotalMinor - toMinorUnits(requestedDiscount) + taxMinor),
  };
}

export interface InvoiceBalanceCalculation {
  totalAmount: number;
  grossPaidAmount: number;
  refundedAmount: number;
  netPaidAmount: number;
  remainingBalance: number;
  paymentStatus: DerivedInvoicePaymentStatus;
}

export function calculateInvoiceBalance(params: {
  totalAmount: number;
  invoiceStatus: InvoiceDbStatus;
  payments: Array<{ status: string; amount: number }>;
}): InvoiceBalanceCalculation {
  const totalMinor = toMinorUnits(params.totalAmount);
  let grossPaidMinor = 0;
  let refundedMinor = 0;

  for (const p of params.payments) {
    const m = toMinorUnits(p.amount);
    if (p.status === 'succeeded') {
      grossPaidMinor += m;
    } else if (p.status === 'refunded') {
      refundedMinor += m;
    }
  }

  const netPaidMinor = Math.max(0, grossPaidMinor - refundedMinor);
  const remainingMinor =
    params.invoiceStatus === 'void' || params.invoiceStatus === 'refunded'
      ? 0
      : Math.max(0, totalMinor - netPaidMinor);

  let paymentStatus: DerivedInvoicePaymentStatus;
  if (params.invoiceStatus === 'void') {
    paymentStatus = 'voided';
  } else if (
    params.invoiceStatus === 'refunded' ||
    (grossPaidMinor > 0 && refundedMinor >= grossPaidMinor)
  ) {
    paymentStatus = 'refunded';
  } else if (totalMinor === 0 || netPaidMinor >= totalMinor) {
    paymentStatus = 'paid';
  } else if (netPaidMinor > 0) {
    paymentStatus = 'partially_paid';
  } else {
    paymentStatus = 'unpaid';
  }

  return {
    totalAmount: fromMinorUnits(totalMinor),
    grossPaidAmount: fromMinorUnits(grossPaidMinor),
    refundedAmount: fromMinorUnits(refundedMinor),
    netPaidAmount: fromMinorUnits(netPaidMinor),
    remainingBalance: fromMinorUnits(remainingMinor),
    paymentStatus,
  };
}

export function assertPaymentAmountAllowed(params: {
  amount: number;
  remainingBalance: number;
  succeeded: boolean;
  currencyCode: string;
}): void {
  const amountMinor = toMinorUnits(params.amount);
  const remainingMinor = toMinorUnits(params.remainingBalance);

  if (amountMinor <= 0) {
    throw new BadRequestException({
      statusCode: 400,
      errorCode: 'INVALID_PAYMENT_AMOUNT',
      message: 'مبلغ الدفع يجب أن يكون أكبر من صفر',
    });
  }

  if (remainingMinor <= 0) {
    throw new ConflictException({
      statusCode: 409,
      errorCode: 'INVOICE_ALREADY_PAID',
      message: 'هذه الفاتورة مسددة بالكامل ولا يوجد رصيد متبقٍ للدفع',
    });
  }

  if (params.succeeded && amountMinor > remainingMinor) {
    throw new ConflictException({
      statusCode: 409,
      errorCode: 'OVERPAYMENT_PREVENTED',
      message: `مبلغ الدفعة (${fromMinorUnits(amountMinor).toFixed(2)} ${params.currencyCode}) يتجاوز الرصيد المتبقي المستحق (${fromMinorUnits(remainingMinor).toFixed(2)} ${params.currencyCode})`,
    });
  }
}
