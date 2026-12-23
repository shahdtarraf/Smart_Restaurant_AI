import { NotFoundException } from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';
import type { AuthenticatedUser } from '../auth/auth.types.js';
import type { OperationsRealtimePublisher } from '../common/operations-realtime.service.js';
import type { ReservationsService } from '../reservations/reservations.service.js';
import type { WaitlistService } from '../waitlist/waitlist.service.js';
import type { BillingRepository } from './billing.repository.js';
import { BillingService } from './billing.service.js';
import type { InvoiceDetailDto, PaymentRecordDto } from './billing.types.js';
import type { InvoicePdfGenerator } from './invoice-pdf.generator.js';

const recActor: AuthenticatedUser = {
  id: '00000000-0000-0000-0000-000000000004',
  authUserId: '00000000-0000-0000-0000-000000000004',
  email: 'rec@test.local',
  fullName: 'موظف استقبال',
  role: 'receptionist',
  accountStatus: 'active',
  accessToken: 'tok',
};

const sampleInvoice: InvoiceDetailDto = {
  id: '11111111-1111-1111-1111-111111111111',
  invoiceNumber: 'INV-20261219-0001',
  orderId: '22222222-2222-2222-2222-222222222222',
  orderNumber: 'ORD-20261219-AAA111',
  orderType: 'dine_in',
  orderStatus: 'completed',
  tableLabel: 'طاولة 1',
  customerId: '33333333-3333-3333-3333-333333333333',
  customerName: 'عميل اختبار',
  customerPhone: null,
  subtotal: 100_000,
  discountAmount: 0,
  taxRatePct: 0,
  taxAmount: 0,
  totalAmount: 100_000,
  grossPaidAmount: 100_000,
  refundedAmount: 0,
  netPaidAmount: 100_000,
  remainingBalance: 0,
  currencyCode: 'SYP',
  invoiceStatus: 'paid',
  invoiceStatusLabelAr: 'مدفوعة بالكامل',
  paymentStatus: 'paid',
  paymentStatusLabelAr: 'مدفوعة بالكامل',
  issuedBy: recActor.id,
  issuedByName: recActor.fullName,
  issuedAt: '2026-12-19T12:00:00.000Z',
  paidAt: '2026-12-19T12:05:00.000Z',
  createdAt: '2026-12-19T12:00:00.000Z',
  updatedAt: '2026-12-19T12:05:00.000Z',
  restaurant: {
    nameAr: 'مطعم الذكاء المتكامل',
    nameEn: 'Smart Restaurant AI',
    addressAr: 'دمشق',
    phone: '+963-11-0000000',
    taxNumber: null,
  },
  customer: {
    id: '33333333-3333-3333-3333-333333333333',
    name: 'عميل اختبار',
    phone: null,
    email: null,
  },
  items: [],
  payments: [],
  auditEvents: [],
  voidReason: null,
  voidedAt: null,
  voidedByName: null,
  notes: null,
};

const samplePayment: PaymentRecordDto = {
  id: '44444444-4444-4444-4444-444444444444',
  invoiceId: sampleInvoice.id,
  invoiceNumber: sampleInvoice.invoiceNumber,
  orderId: sampleInvoice.orderId,
  orderNumber: sampleInvoice.orderNumber,
  paymentMethod: 'cash',
  paymentMethodLabelAr: 'نقداً (Cash)',
  dbPaymentMethod: 'cash',
  amount: 100_000,
  status: 'succeeded',
  statusLabelAr: 'ناجحة',
  isRefund: false,
  originalPaymentId: null,
  refundedAmountForThisPayment: 0,
  refundableRemainingAmount: 100_000,
  attemptNumber: 1,
  reference: null,
  notes: null,
  failureReason: null,
  processedBy: recActor.id,
  processedByName: recActor.fullName,
  paidAt: '2026-12-19T12:05:00.000Z',
  createdAt: '2026-12-19T12:05:00.000Z',
};

function makeService(overrides: Partial<BillingRepository> = {}) {
  const recordPaymentAtomic = vi.fn().mockResolvedValue({
    payment: samplePayment,
    invoice: sampleInvoice,
    idempotentReplay: false,
  });
  const repo: BillingRepository = {
    listEligibleOrders: vi.fn().mockResolvedValue([]),
    createInvoiceAtomic: vi.fn().mockResolvedValue(sampleInvoice),
    listInvoices: vi.fn().mockResolvedValue({
      items: [sampleInvoice],
      total: 1,
      page: 1,
      pageSize: 20,
      totalPages: 1,
    }),
    getInvoiceDetail: vi.fn().mockResolvedValue(sampleInvoice),
    getInvoiceByOrderId: vi.fn().mockResolvedValue(sampleInvoice),
    voidInvoiceAtomic: vi
      .fn()
      .mockResolvedValue({ ...sampleInvoice, invoiceStatus: 'void', paymentStatus: 'voided' }),
    recordPaymentAtomic,
    refundPaymentAtomic: vi.fn().mockResolvedValue({
      payment: { ...samplePayment, status: 'refunded', isRefund: true },
      invoice: { ...sampleInvoice, invoiceStatus: 'refunded', paymentStatus: 'refunded' },
      idempotentReplay: false,
    }),
    listPayments: vi.fn().mockResolvedValue({
      items: [samplePayment],
      total: 1,
      page: 1,
      pageSize: 20,
      totalPages: 1,
    }),
    getPaymentDetail: vi.fn().mockResolvedValue(samplePayment),
    getInvoiceBalance: vi.fn().mockResolvedValue(null),
    getBillingSummaryKpis: vi.fn().mockResolvedValue({
      currencyCode: 'SYP',
      totalInvoicesCount: 1,
      paidInvoicesCount: 1,
      partiallyPaidInvoicesCount: 0,
      unpaidInvoicesCount: 0,
      voidedInvoicesCount: 0,
      refundedInvoicesCount: 0,
      totalBilledAmount: 100_000,
      totalGrossCollectedAmount: 100_000,
      totalRefundedAmount: 0,
      netCollectedAmount: 100_000,
      totalOutstandingBalance: 0,
      paymentMethodBreakdown: [],
    }),
    ...overrides,
  };
  const pdfGen = {
    generate: vi.fn().mockResolvedValue(Buffer.from('%PDF-1.4\n%%EOF')),
  } as unknown as InvoicePdfGenerator;
  const publishMock = vi.fn().mockResolvedValue(undefined);
  const realtime = {
    publish: publishMock,
  } as unknown as OperationsRealtimePublisher;
  const reservationsService = {
    getSummaryKpis: vi.fn().mockResolvedValue({ todayTotal: 0 }),
  } as unknown as ReservationsService;
  const waitlistService = {
    getSummary: vi.fn().mockResolvedValue({ totalActiveCount: 0 }),
  } as unknown as WaitlistService;

  return {
    service: new BillingService(
      repo,
      pdfGen,
      realtime,
      reservationsService,
      waitlistService,
    ),
    recordPaymentAtomic,
    publishMock,
  };
}

describe('BillingService', () => {
  it('يصـدر حدث invoice_paid عند سداد الفاتورة بالكامل ولا يعيد بثه في حال idempotentReplay', async () => {
    const { service, publishMock, recordPaymentAtomic } = makeService();
    await service.recordPayment(recActor, {
      invoiceId: sampleInvoice.id,
      amount: 100_000,
      paymentMethod: 'cash',
      idempotencyKey: 'idem-pay-0001',
    });
    expect(publishMock).toHaveBeenCalledWith(
      expect.objectContaining({
        domain: 'billing',
        eventType: 'invoice_paid',
      }),
    );

    publishMock.mockClear();
    recordPaymentAtomic.mockResolvedValueOnce({
      payment: samplePayment,
      invoice: sampleInvoice,
      idempotentReplay: true,
    });
    await service.recordPayment(recActor, {
      invoiceId: sampleInvoice.id,
      amount: 100_000,
      paymentMethod: 'cash',
      idempotencyKey: 'idem-pay-0001',
    });
    expect(publishMock).not.toHaveBeenCalled();
  });

  it('يرمي NotFoundException عند طلب رصيد فاتورة غير موجودة', async () => {
    const { service } = makeService();
    await expect(
      service.getInvoiceBalance(recActor, sampleInvoice.id),
    ).rejects.toBeInstanceOf(NotFoundException);
  });

  it('يبث حدث invoice_created مرة واحدة فقط ولا يكرره عند إعادة المحاولة (idempotent replay)', async () => {
    const createInvoiceAtomic = vi
      .fn()
      .mockResolvedValueOnce({ ...sampleInvoice, createdNew: true })
      .mockResolvedValueOnce({ ...sampleInvoice, createdNew: false });
    const { service, publishMock } = makeService({ createInvoiceAtomic });

    await service.createInvoice(recActor, {
      orderId: sampleInvoice.orderId,
      idempotencyKey: 'idem-inv-0001',
    });
    expect(publishMock).toHaveBeenCalledTimes(1);
    expect(publishMock).toHaveBeenCalledWith(
      expect.objectContaining({
        domain: 'billing',
        eventType: 'invoice_created',
        entityId: sampleInvoice.id,
      }),
    );

    publishMock.mockClear();
    await service.createInvoice(recActor, {
      orderId: sampleInvoice.orderId,
      idempotencyKey: 'idem-inv-0001',
    });
    expect(publishMock).not.toHaveBeenCalled();
  });
});
