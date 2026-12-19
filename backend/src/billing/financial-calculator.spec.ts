import { BadRequestException, ConflictException } from '@nestjs/common';
import { describe, expect, it } from 'vitest';
import {
  applyRoundingPolicy,
  assertPaymentAmountAllowed,
  calculateInvoiceBalance,
  calculateInvoiceTotals,
} from './financial-calculator.js';

describe('financial-calculator', () => {
  it('يحسب إجمالي الفاتورة والخصم والضريبة بدقة عشرية كاملة دون انحراف Floating Point', () => {
    const res = calculateInvoiceTotals({
      items: [
        { quantity: 3, unitPrice: 33.33 },
        { quantity: 1, unitPrice: 0.01 },
      ],
      discountAmount: 10.0,
      taxRatePct: 10,
      pricesIncludeTax: false,
      roundingPolicy: 'half_up',
      precision: 2,
      maxDiscountPct: 50,
    });

    expect(res.subtotal).toBe(100);
    expect(res.discountAmount).toBe(10);
    expect(res.taxAmount).toBe(9);
    expect(res.totalAmount).toBe(99);
    expect(res.subtotal - res.discountAmount + res.taxAmount).toBe(
      res.totalAmount,
    );
  });

  it('يدعم التسعير الشامل للضريبة (pricesIncludeTax=true) ويحافظ على معادلة قاعدة البيانات', () => {
    const res = calculateInvoiceTotals({
      items: [{ quantity: 2, unitPrice: 55 }],
      discountAmount: 0,
      taxRatePct: 10,
      pricesIncludeTax: true,
      roundingPolicy: 'half_up',
      precision: 2,
      maxDiscountPct: 50,
    });

    expect(res.totalAmount).toBe(110);
    expect(res.subtotal).toBe(100);
    expect(res.taxAmount).toBe(10);
    expect(res.subtotal - res.discountAmount + res.taxAmount).toBe(
      res.totalAmount,
    );
  });

  it('يطبق سياسات التقريب المختلفة بدقة (half_up, nearest_50, nearest_100, floor, ceil)', () => {
    expect(applyRoundingPolicy(1234.56, 'nearest_50', 2)).toBe(1250);
    expect(applyRoundingPolicy(1234.56, 'nearest_100', 2)).toBe(1200);
    expect(applyRoundingPolicy(10.129, 'floor', 2)).toBe(10.12);
    expect(applyRoundingPolicy(10.121, 'ceil', 2)).toBe(10.13);
  });

  it('يرفض الخصم الذي يتجاوز سقف سياسة المطعم', () => {
    expect(() =>
      calculateInvoiceTotals({
        items: [{ quantity: 1, unitPrice: 1000 }],
        discountAmount: 600,
        taxRatePct: 0,
        pricesIncludeTax: false,
        roundingPolicy: 'half_up',
        precision: 2,
        maxDiscountPct: 50,
      }),
    ).toThrow(BadRequestException);
  });

  it('يحسب الدفعات الجزئية والاسترجاع والرصيد المتبقي بدقة (مثال 100,000 ← 40,000 ← 30,000 ← متبقي 30,000)', () => {
    const partial = calculateInvoiceBalance({
      totalAmount: 100_000,
      invoiceStatus: 'issued',
      payments: [
        { status: 'succeeded', amount: 40_000 },
        { status: 'succeeded', amount: 30_000 },
      ],
    });
    expect(partial.grossPaidAmount).toBe(70_000);
    expect(partial.netPaidAmount).toBe(70_000);
    expect(partial.remainingBalance).toBe(30_000);
    expect(partial.paymentStatus).toBe('partially_paid');

    const withRefund = calculateInvoiceBalance({
      totalAmount: 100_000,
      invoiceStatus: 'issued',
      payments: [
        { status: 'succeeded', amount: 100_000 },
        { status: 'refunded', amount: 25_000 },
      ],
    });
    expect(withRefund.netPaidAmount).toBe(75_000);
    expect(withRefund.remainingBalance).toBe(25_000);
    expect(withRefund.paymentStatus).toBe('partially_paid');

    const fullRefund = calculateInvoiceBalance({
      totalAmount: 100_000,
      invoiceStatus: 'refunded',
      payments: [
        { status: 'succeeded', amount: 100_000 },
        { status: 'refunded', amount: 100_000 },
      ],
    });
    expect(fullRefund.remainingBalance).toBe(0);
    expect(fullRefund.paymentStatus).toBe('refunded');
  });

  it('يمنع الدفع الزائد عن الرصيد المتبقي أو الدفع على فاتورة مسددة بالكامل', () => {
    expect(() =>
      assertPaymentAmountAllowed({
        amount: 35_000,
        remainingBalance: 30_000,
        succeeded: true,
        currencyCode: 'SYP',
      }),
    ).toThrow(ConflictException);

    expect(() =>
      assertPaymentAmountAllowed({
        amount: 1000,
        remainingBalance: 0,
        succeeded: true,
        currencyCode: 'SYP',
      }),
    ).toThrow(ConflictException);
  });
});
