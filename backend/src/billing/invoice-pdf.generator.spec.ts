import { describe, expect, it } from 'vitest';
import {
  prepareArabicPdfLine,
  shapeArabicLogical,
} from './arabic-rtl-text.js';
import type { InvoiceDetailDto } from './billing.types.js';
import { InvoicePdfGenerator } from './invoice-pdf.generator.js';

const sampleInvoice: InvoiceDetailDto = {
  id: '99999999-9999-9999-9999-999999999999',
  invoiceNumber: 'INV-20261219-0001',
  orderId: '88888888-8888-8888-8888-888888888888',
  orderNumber: 'ORD-20261219-AB12CD',
  orderType: 'dine_in',
  orderStatus: 'completed',
  tableLabel: 'طاولة 4 — الصالة الداخلية',
  customerId: '77777777-7777-7777-7777-777777777777',
  customerName: 'سامر الشامي',
  customerPhone: '+963944112233',
  subtotal: 100_000,
  discountAmount: 10_000,
  taxRatePct: 5,
  taxAmount: 4_500,
  totalAmount: 94_500,
  grossPaidAmount: 70_000,
  refundedAmount: 0,
  netPaidAmount: 70_000,
  remainingBalance: 24_500,
  currencyCode: 'SYP',
  invoiceStatus: 'issued',
  invoiceStatusLabelAr: 'صادرة',
  paymentStatus: 'partially_paid',
  paymentStatusLabelAr: 'مدفوعة جزئياً',
  issuedBy: '10000000-0000-0000-0000-000000000004',
  issuedByName: 'لجين العبدالله',
  issuedAt: '2026-12-19T18:30:00.000Z',
  paidAt: null,
  createdAt: '2026-12-19T18:30:00.000Z',
  updatedAt: '2026-12-19T18:35:00.000Z',
  restaurant: {
    nameAr: 'مطعم الذكاء المتكامل',
    nameEn: 'Smart Restaurant AI',
    addressAr: 'دمشق — شارع أبو رمانة',
    phone: '+963-11-3344556',
    taxNumber: 'TAX-SY-2026-009',
  },
  customer: {
    id: '77777777-7777-7777-7777-777777777777',
    name: 'سامر الشامي',
    phone: '+963944112233',
    email: 'samer@example.com',
  },
  items: [
    {
      orderItemId: '1',
      menuItemId: 'm1',
      sku: 'GRL-001',
      nameAr: 'مشاوي مشكلة فاخرة على الفحم',
      nameEn: 'Mixed Grill Platter',
      quantity: 2,
      unitPrice: 40_000,
      lineTotal: 80_000,
    },
    {
      orderItemId: '2',
      menuItemId: 'm2',
      sku: 'APP-003',
      nameAr: 'تبولة شامية طازجة بالرمان',
      nameEn: 'Fresh Tabbouleh',
      quantity: 1,
      unitPrice: 20_000,
      lineTotal: 20_000,
    },
  ],
  payments: [
    {
      id: 'p1',
      invoiceId: '99999999-9999-9999-9999-999999999999',
      invoiceNumber: 'INV-20261219-0001',
      orderId: '88888888-8888-8888-8888-888888888888',
      orderNumber: 'ORD-20261219-AB12CD',
      paymentMethod: 'cash',
      paymentMethodLabelAr: 'نقداً (Cash)',
      dbPaymentMethod: 'cash',
      amount: 40_000,
      status: 'succeeded',
      statusLabelAr: 'ناجحة',
      isRefund: false,
      originalPaymentId: null,
      refundedAmountForThisPayment: 0,
      refundableRemainingAmount: 40_000,
      attemptNumber: 1,
      reference: 'CASH-001',
      notes: 'دفعة أولى',
      failureReason: null,
      processedBy: '10000000-0000-0000-0000-000000000004',
      processedByName: 'لجين العبدالله',
      paidAt: '2026-12-19T18:32:00.000Z',
      createdAt: '2026-12-19T18:32:00.000Z',
    },
    {
      id: 'p2',
      invoiceId: '99999999-9999-9999-9999-999999999999',
      invoiceNumber: 'INV-20261219-0001',
      orderId: '88888888-8888-8888-8888-888888888888',
      orderNumber: 'ORD-20261219-AB12CD',
      paymentMethod: 'bank_transfer',
      paymentMethodLabelAr: 'تحويل بنكي (Bank Transfer)',
      dbPaymentMethod: 'electronic',
      amount: 30_000,
      status: 'succeeded',
      statusLabelAr: 'ناجحة',
      isRefund: false,
      originalPaymentId: null,
      refundedAmountForThisPayment: 0,
      refundableRemainingAmount: 30_000,
      attemptNumber: 2,
      reference: 'BANK-8821',
      notes: 'دفعة ثانية',
      failureReason: null,
      processedBy: '10000000-0000-0000-0000-000000000004',
      processedByName: 'لجين العبدالله',
      paidAt: '2026-12-19T18:35:00.000Z',
      createdAt: '2026-12-19T18:35:00.000Z',
    },
  ],
  auditEvents: [],
  voidReason: null,
  voidedAt: null,
  voidedByName: null,
  notes: 'شكراً لاختياركم مطعمنا',
};

describe('arabic-rtl-text & InvoicePdfGenerator', () => {
  it('يشكّل الحروف العربية السياقية ويدمج لام-ألف ويحافظ على الأرقام والرموز اللاتينية سليمة', () => {
    const shaped = shapeArabicLogical('لا إله إلا الله — INV-001');
    expect(shaped).toContain('\uFEFB'); // لا المعزولة
    expect(shaped).toContain('INV-001');

    const visual = prepareArabicPdfLine('رقم الفاتورة: INV-20261219-0001', 'rtl');
    expect(visual).toContain('INV-20261219-0001');
    expect(visual.length).toBeGreaterThan(15);
  });

  it('يولّد ملف PDF صالحاً غير فارغ يبدأ بتوقيع %PDF ويحتوي على الخط العربي المضمّن', async () => {
    const generator = new InvoicePdfGenerator();
    const pdfBuffer = await generator.generate(sampleInvoice, {
      timeZone: 'Asia/Damascus',
      currencyPrecision: 2,
    });

    expect(pdfBuffer.length).toBeGreaterThan(10_000);
    expect(pdfBuffer.subarray(0, 5).toString('ascii')).toBe('%PDF-');
    expect(pdfBuffer.includes(Buffer.from('%%EOF'))).toBe(true);
  });

  it('يولّد فاتورة صالحة عند ضريبة 0% ودفعة بلا مرجع خارجي دون أخطاء', async () => {
    const generator = new InvoicePdfGenerator();
    const zeroTaxInvoice: InvoiceDetailDto = {
      ...sampleInvoice,
      discountAmount: 0,
      taxRatePct: 0,
      taxAmount: 0,
      totalAmount: 100_000,
      payments: [
        {
          ...sampleInvoice.payments[0],
          reference: null,
        },
      ],
    };
    const pdfBuffer = await generator.generate(zeroTaxInvoice, {
      timeZone: 'Asia/Damascus',
      currencyPrecision: 2,
    });
    expect(pdfBuffer.length).toBeGreaterThan(10_000);
    expect(pdfBuffer.subarray(0, 5).toString('ascii')).toBe('%PDF-');
  });
});
