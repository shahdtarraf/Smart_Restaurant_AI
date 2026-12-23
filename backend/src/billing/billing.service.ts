import {
  ConflictException,
  ForbiddenException,
  Inject,
  Injectable,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { AuthenticatedUser } from '../auth/auth.types.js';
import { AutomationService } from '../automation/automation.service.js';
import { OperationsRealtimePublisher } from '../common/operations-realtime.service.js';
import type { AppConfig } from '../config/configuration.js';
import { NotificationsService } from '../notifications/notifications.service.js';
import { ReservationsService } from '../reservations/reservations.service.js';
import { WaitlistService } from '../waitlist/waitlist.service.js';
import {
  BILLING_REPOSITORY,
  type BillingPolicyConfig,
  type BillingRepository,
} from './billing.repository.js';
import type {
  CreateInvoiceDto,
  ListInvoicesQueryDto,
  ListPaymentsQueryDto,
  RecordPaymentDto,
  RefundPaymentDto,
  RequestBillDto,
  VoidInvoiceDto,
} from './billing.schemas.js';
import {
  PAYMENT_METHOD_LABELS_AR,
  type BillingSettingsDto,
  type BillingSummaryKpisDto,
  type EligibleOrderForInvoiceDto,
  type InvoiceBalanceDto,
  type InvoiceDetailDto,
  type InvoiceSummaryDto,
  type OperationsFinancialReportDto,
  type PaginatedResult,
  type PaymentRecordDto,
  type RecordPaymentResultDto,
  type RequestBillResultDto,
} from './billing.types.js';
import { InvoicePdfGenerator } from './invoice-pdf.generator.js';

@Injectable()
export class BillingService {
  constructor(
    @Inject(BILLING_REPOSITORY)
    private readonly billingRepo: BillingRepository,
    private readonly pdfGenerator: InvoicePdfGenerator,
    private readonly realtime: OperationsRealtimePublisher,
    private readonly reservationsService: ReservationsService,
    private readonly waitlistService: WaitlistService,
    @Optional()
    private readonly configService?: ConfigService<AppConfig, true>,
    @Optional()
    private readonly notifications?: NotificationsService,
    @Optional()
    private readonly automation?: AutomationService,
  ) {}

  getPolicyConfig(): BillingPolicyConfig {
    const restaurant = this.configService?.get('restaurant', { infer: true });
    const billing = this.configService?.get('billing', { infer: true });

    return {
      restaurant: {
        nameAr: restaurant?.nameAr ?? 'مطعم الذكاء المتكامل',
        nameEn: restaurant?.nameEn ?? 'Smart Restaurant AI',
        addressAr:
          restaurant?.addressAr ?? 'دمشق — الجمهورية العربية السورية',
        phone: restaurant?.phone ?? '+963-11-0000000',
        taxNumber: restaurant?.taxNumber ?? null,
      },
      timeZone: restaurant?.timezone ?? 'Asia/Damascus',
      currencyCode: billing?.currencyCode ?? 'SYP',
      currencyPrecision: billing?.currencyPrecision ?? 2,
      taxRatePct: billing?.taxRatePct ?? 0,
      pricesIncludeTax: billing?.pricesIncludeTax ?? false,
      roundingPolicy: billing?.roundingPolicy ?? 'half_up',
      maxDiscountPct: billing?.maxDiscountPct ?? 50,
      enabledPaymentMethods: billing?.enabledPaymentMethods ?? [
        'cash',
        'card',
        'electronic',
        'bank_transfer',
        'other',
      ],
    };
  }

  getSettings(): BillingSettingsDto {
    const p = this.getPolicyConfig();
    return {
      restaurantNameAr: p.restaurant.nameAr,
      restaurantNameEn: p.restaurant.nameEn,
      restaurantAddressAr: p.restaurant.addressAr,
      restaurantPhone: p.restaurant.phone,
      restaurantTaxNumber: p.restaurant.taxNumber,
      restaurantTimezone: p.timeZone,
      currencyCode: p.currencyCode,
      currencyPrecision: p.currencyPrecision,
      taxRatePct: p.taxRatePct,
      pricesIncludeTax: p.pricesIncludeTax,
      roundingPolicy: p.roundingPolicy,
      maxDiscountPct: p.maxDiscountPct,
      enabledPaymentMethods: p.enabledPaymentMethods.map((code) => ({
        code,
        labelAr: PAYMENT_METHOD_LABELS_AR[code],
      })),
      gatewayStatus: 'internal_pos_only',
      externalGatewayConfigured: false,
      externalGatewayNoteAr:
        'المدفوعات النقدية والبطاقة والإلكترونية تُسجّل داخلياً عبر نقطة البيع (POS)؛ لا توجد بوابة دفع إلكتروني خارجية مهيأة حالياً.',
    };
  }

  async requestBill(
    actor: AuthenticatedUser,
    dto: RequestBillDto,
  ): Promise<RequestBillResultDto> {
    const policy = this.getPolicyConfig();
    if (!this.billingRepo.findOrderForBillRequest) {
      throw new NotFoundException({
        statusCode: 404,
        errorCode: 'ORDER_NOT_FOUND',
        message: 'الطلب المطلوب غير موجود',
      });
    }

    const order = await this.billingRepo.findOrderForBillRequest(dto.orderId);
    if (!order) {
      throw new NotFoundException({
        statusCode: 404,
        errorCode: 'ORDER_NOT_FOUND',
        message: 'الطلب المطلوب غير موجود',
      });
    }
    if (actor.role === 'customer' && order.customerId !== actor.id) {
      throw new ForbiddenException({
        statusCode: 403,
        errorCode: 'BILLING_ACCESS_DENIED',
        message: 'لا يمكنك طلب الحساب لطلب لا يعود لحسابك',
      });
    }
    if (order.orderStatus === 'cancelled') {
      throw new ConflictException({
        statusCode: 409,
        errorCode: 'ORDER_CANCELLED',
        message: 'لا يمكن طلب الحساب لطلب ملغى',
      });
    }

    const existing = await this.billingRepo.getInvoiceByOrderId({
      actor,
      orderId: dto.orderId,
      policy,
    });

    if (existing) {
      return {
        status: 'invoice_ready',
        orderId: order.id,
        orderNumber: order.orderNumber,
        invoice: existing,
        messageAr: `الفاتورة الإلكترونية (${existing.invoiceNumber}) جاهزة للعرض والتحميل.`,
      };
    }

    const preferredLabel = dto.preferredPaymentMethod
      ? PAYMENT_METHOD_LABELS_AR[dto.preferredPaymentMethod]
      : 'غير محدد';

    // إذا كان الطلب جاهزاً أو مُسلّماً أو مكتملاً، نُصدر الفاتورة الإلكترونية تلقائياً للزبون
    if (['ready', 'served', 'completed'].includes(order.orderStatus)) {
      const { invoice: created, createdNew } = await this.issueInvoice(actor, {
        orderId: dto.orderId,
        notes: dto.notes ?? `طلب حساب من الزبون (وسيلة الدفع المفضلة: ${preferredLabel})`,
        idempotencyKey: `request-bill:${dto.orderId}`,
      });
      if (createdNew && this.notifications) {
        const notifSvc = this.notifications;
        void notifSvc.notifySafely(() =>
          notifSvc.dispatchToRoles({
            roles: ['receptionist', 'manager'],
            type: 'payment_receipt',
            titleAr: `طلب حساب للطلب ${order.orderNumber}`,
            messageAr: `طلب الزبون الحساب للطلب ${order.orderNumber}${order.tableLabel ? ` (${order.tableLabel})` : ''} وأُصدرت الفاتورة ${created.invoiceNumber} (أسلوب الدفع المفضل: ${preferredLabel}).`,
            priority: 'high',
            actionUrl: `/billing/${created.id}`,
            relatedEntityType: 'invoice',
            relatedEntityId: created.id,
            dedupKey: `bill-req:${order.id}`,
          }),
        );
      }
      return {
        status: 'invoice_ready',
        orderId: order.id,
        orderNumber: order.orderNumber,
        invoice: created,
        messageAr: `تم إصدار الفاتورة الإلكترونية (${created.invoiceNumber}) وإشعار موظف الاستقبال لإتمام الدفع.`,
      };
    }

    if (this.notifications) {
      const notifSvc = this.notifications;
      void notifSvc.notifySafely(() =>
        notifSvc.dispatchToRoles({
          roles: ['receptionist', 'manager'],
          type: 'order_update',
          titleAr: `طلب حساب مبكر للطلب ${order.orderNumber}`,
          messageAr: `طلب الزبون تجهيز الحساب للطلب ${order.orderNumber}${order.tableLabel ? ` (${order.tableLabel})` : ''} (أسلوب الدفع المفضل: ${preferredLabel}).`,
          priority: 'high',
          actionUrl: `/orders/${order.id}`,
          relatedEntityType: 'order',
          relatedEntityId: order.id,
          dedupKey: `bill-req-early:${order.id}`,
        }),
      );
    }

    return {
      status: 'bill_requested',
      orderId: order.id,
      orderNumber: order.orderNumber,
      invoice: null,
      messageAr:
        'تم إرسال طلب الحساب إلى موظف الاستقبال، وستظهر الفاتورة الإلكترونية فور جاهزية الطلب.',
    };
  }

  async listEligibleOrders(params: {
    search?: string;
    includeInvoiced?: boolean;
  }): Promise<EligibleOrderForInvoiceDto[]> {
    return this.billingRepo.listEligibleOrders(params);
  }

  async createInvoice(
    actor: AuthenticatedUser,
    dto: CreateInvoiceDto,
  ): Promise<InvoiceDetailDto> {
    return (await this.issueInvoice(actor, dto)).invoice;
  }

  /**
   * إصدار فاتورة مع بثّ أحداث الإصدار مرة واحدة فقط لكل فاتورة:
   * إعادة تنفيذ الطلب نفسه (idempotent replay) تُعيد الفاتورة القائمة دون أي أحداث جديدة.
   */
  private async issueInvoice(
    actor: AuthenticatedUser,
    dto: CreateInvoiceDto,
  ): Promise<{ invoice: InvoiceDetailDto; createdNew: boolean }> {
    const policy = this.getPolicyConfig();
    const { createdNew: createdFlag, ...created } =
      await this.billingRepo.createInvoiceAtomic({
        actor,
        dto,
        policy,
      });
    const createdNew = createdFlag !== false;
    if (!createdNew) {
      return { invoice: created, createdNew: false };
    }
    await this.realtime.publish({
      domain: 'billing',
      eventType: 'invoice_created',
      entityId: created.id,
      referenceCode: created.invoiceNumber,
      status: created.paymentStatus,
      customerId: created.customerId,
    });
    if (this.notifications) {
      const notifSvc = this.notifications;
      void notifSvc.notifySafely(async () => {
        if (created.customerId) {
          await notifSvc.createNotification({
            userId: created.customerId,
            type: 'payment_receipt',
            titleAr: `إصدار الفاتورة ${created.invoiceNumber}`,
            messageAr: `تم إصدار فاتورة جديدة بمبلغ إجمالي ${created.totalAmount} ${created.currencyCode}.`,
            priority: 'normal',
            actionUrl: `/billing/${created.id}`,
            relatedEntityType: 'invoice',
            relatedEntityId: created.id,
            domainEvent: 'invoice.created',
            dedupKey: `inv-created:${created.id}`,
          });
        }
      });
    }
    this.automation?.emitDomainEventSafely({
      eventType: 'invoice.created',
      entityType: 'invoice',
      entityId: created.id,
      idempotencyKey: `invoice.created:${created.id}`,
      triggeredBy: actor.id,
      payload: {
        invoiceId: created.id,
        invoiceNumber: created.invoiceNumber,
        totalAmount: created.totalAmount,
        currencyCode: created.currencyCode,
      },
    });
    return { invoice: created, createdNew: true };
  }

  async listInvoices(
    actor: AuthenticatedUser,
    query: ListInvoicesQueryDto,
  ): Promise<PaginatedResult<InvoiceSummaryDto>> {
    return this.billingRepo.listInvoices({
      actor,
      query,
      timeZone: this.getPolicyConfig().timeZone,
    });
  }

  async getInvoiceDetail(
    actor: AuthenticatedUser,
    invoiceId: string,
  ): Promise<InvoiceDetailDto> {
    const detail = await this.billingRepo.getInvoiceDetail({
      actor,
      invoiceId,
      policy: this.getPolicyConfig(),
    });
    if (!detail) {
      throw new NotFoundException({
        statusCode: 404,
        errorCode: 'INVOICE_NOT_FOUND',
        message: 'الفاتورة المطلوبة غير موجودة',
      });
    }
    return detail;
  }

  async getInvoiceByOrder(
    actor: AuthenticatedUser,
    orderId: string,
  ): Promise<InvoiceDetailDto> {
    const detail = await this.billingRepo.getInvoiceByOrderId({
      actor,
      orderId,
      policy: this.getPolicyConfig(),
    });
    if (!detail) {
      throw new NotFoundException({
        statusCode: 404,
        errorCode: 'INVOICE_NOT_FOUND_FOR_ORDER',
        message: 'لا توجد فاتورة صادرة لهذا الطلب بعد',
      });
    }
    return detail;
  }

  async voidInvoice(
    actor: AuthenticatedUser,
    invoiceId: string,
    dto: VoidInvoiceDto,
  ): Promise<InvoiceDetailDto> {
    const voided = await this.billingRepo.voidInvoiceAtomic({
      actor,
      invoiceId,
      reason: dto.reason,
      policy: this.getPolicyConfig(),
    });
    await this.realtime.publish({
      domain: 'billing',
      eventType: 'invoice_voided',
      entityId: voided.id,
      referenceCode: voided.invoiceNumber,
      status: voided.paymentStatus,
      customerId: voided.customerId,
    });
    return voided;
  }

  async generateInvoicePdf(
    actor: AuthenticatedUser,
    invoiceId: string,
  ): Promise<{ buffer: Buffer; filename: string; invoice: InvoiceDetailDto }> {
    const invoice = await this.getInvoiceDetail(actor, invoiceId);
    const policy = this.getPolicyConfig();
    const buffer = await this.pdfGenerator.generate(invoice, {
      timeZone: policy.timeZone,
      currencyPrecision: policy.currencyPrecision,
    });
    const safeNum = invoice.invoiceNumber.replace(/[^A-Za-z0-9_-]/g, '_');
    return {
      buffer,
      filename: `invoice-${safeNum}.pdf`,
      invoice,
    };
  }

  async recordPayment(
    actor: AuthenticatedUser,
    dto: RecordPaymentDto,
  ): Promise<RecordPaymentResultDto> {
    const policy = this.getPolicyConfig();
    const result = await this.billingRepo.recordPaymentAtomic({
      actor,
      dto,
      policy,
    });

    const isFailed = result.payment.status === 'failed';
    const alternativeMethods = isFailed
      ? policy.enabledPaymentMethods
          .filter((code) => code !== dto.paymentMethod)
          .map((code) => ({
            code,
            labelAr: PAYMENT_METHOD_LABELS_AR[code],
          }))
      : undefined;

    if (!result.idempotentReplay) {
      if (isFailed) {
        await this.realtime.publish({
          domain: 'billing',
          eventType: 'payment_failed',
          entityId: result.invoice.id,
          referenceCode: result.invoice.invoiceNumber,
          status: result.invoice.paymentStatus,
          customerId: result.invoice.customerId,
        });
        if (this.notifications) {
          const notifSvc = this.notifications;
          void notifSvc.notifySafely(async () => {
            if (result.invoice.customerId) {
              await notifSvc.createNotification({
                userId: result.invoice.customerId,
                type: 'payment_receipt',
                titleAr: `تعذر إتمام عملية الدفع للفاتورة ${result.invoice.invoiceNumber}`,
                messageAr: `لم تكتمل محاولة الدفع (${PAYMENT_METHOD_LABELS_AR[dto.paymentMethod]}): ${result.payment.failureReason ?? 'خطأ من وسيلة الدفع'}. يمكنك إعادة المحاولة أو اختيار أسلوب دفع بديل.`,
                priority: 'high',
                actionUrl: `/billing/${result.invoice.id}`,
                relatedEntityType: 'invoice',
                relatedEntityId: result.invoice.id,
                domainEvent: 'payment.failed',
                dedupKey: `pay-failed:${result.payment.id}`,
              });
            }
          });
        }
      } else {
        const isPaid = result.invoice.paymentStatus === 'paid';
        await this.realtime.publish({
          domain: 'billing',
          eventType: isPaid ? 'invoice_paid' : 'payment_recorded',
          entityId: result.invoice.id,
          referenceCode: result.invoice.invoiceNumber,
          status: result.invoice.paymentStatus,
          customerId: result.invoice.customerId,
        });
        if (this.notifications) {
          const notifSvc = this.notifications;
          void notifSvc.notifySafely(async () => {
            if (result.invoice.customerId) {
              await notifSvc.createNotification({
                userId: result.invoice.customerId,
                type: 'payment_receipt',
                titleAr: isPaid
                  ? `تم سداد الفاتورة ${result.invoice.invoiceNumber} بالكامل`
                  : `تم تسجيل دفعة على الفاتورة ${result.invoice.invoiceNumber}`,
                messageAr: `تم قيد دفعة بمبلغ ${result.payment.amount} ${result.invoice.currencyCode}. المتبقي: ${result.invoice.remainingBalance} ${result.invoice.currencyCode}.`,
                priority: 'normal',
                actionUrl: `/billing/${result.invoice.id}`,
                relatedEntityType: 'invoice',
                relatedEntityId: result.invoice.id,
                domainEvent: isPaid ? 'invoice.paid' : 'payment.recorded',
                dedupKey: `pay:${result.payment.id}`,
              });
            }
          });
        }
        this.automation?.emitDomainEventSafely({
          eventType: isPaid ? 'invoice.paid' : 'payment.recorded',
          entityType: 'payment',
          entityId: result.payment.id,
          idempotencyKey: `payment:${result.payment.id}`,
          triggeredBy: actor.id,
          payload: {
            invoiceId: result.invoice.id,
            invoiceNumber: result.invoice.invoiceNumber,
            amount: result.payment.amount,
            currencyCode: result.invoice.currencyCode,
            remainingBalance: result.invoice.remainingBalance,
          },
        });
      }
    }

    return {
      ...result,
      canRetry: isFailed,
      alternativeMethods,
    };
  }

  async refundPayment(
    actor: AuthenticatedUser,
    paymentId: string,
    dto: RefundPaymentDto,
  ): Promise<RecordPaymentResultDto> {
    const policy = this.getPolicyConfig();
    const result = await this.billingRepo.refundPaymentAtomic({
      actor,
      paymentId,
      dto,
      policy,
    });

    if (!result.idempotentReplay) {
      await this.realtime.publish({
        domain: 'billing',
        eventType: 'payment_refunded',
        entityId: result.invoice.id,
        referenceCode: result.invoice.invoiceNumber,
        status: result.invoice.paymentStatus,
        customerId: result.invoice.customerId,
      });
    }

    return result;
  }

  async listPayments(
    actor: AuthenticatedUser,
    query: ListPaymentsQueryDto,
  ): Promise<PaginatedResult<PaymentRecordDto>> {
    return this.billingRepo.listPayments({
      actor,
      query,
      timeZone: this.getPolicyConfig().timeZone,
    });
  }

  async getPaymentDetail(
    actor: AuthenticatedUser,
    paymentId: string,
  ): Promise<PaymentRecordDto> {
    const detail = await this.billingRepo.getPaymentDetail({
      actor,
      paymentId,
    });
    if (!detail) {
      throw new NotFoundException({
        statusCode: 404,
        errorCode: 'PAYMENT_NOT_FOUND',
        message: 'سجل الدفع المطلوب غير موجود',
      });
    }
    return detail;
  }

  async getInvoiceBalance(
    actor: AuthenticatedUser,
    invoiceId: string,
  ): Promise<InvoiceBalanceDto> {
    const balance = await this.billingRepo.getInvoiceBalance({
      actor,
      invoiceId,
    });
    if (!balance) {
      throw new NotFoundException({
        statusCode: 404,
        errorCode: 'INVOICE_NOT_FOUND',
        message: 'الفاتورة المطلوبة غير موجودة',
      });
    }
    return balance;
  }

  async getBillingSummary(): Promise<BillingSummaryKpisDto> {
    return this.billingRepo.getBillingSummaryKpis({
      currencyCode: this.getPolicyConfig().currencyCode,
    });
  }

  async getOperationsFinancialReport(): Promise<OperationsFinancialReportDto> {
    const policy = this.getPolicyConfig();
    const [reservations, waitlist, billing] = await Promise.all([
      this.reservationsService.getSummaryKpis(),
      this.waitlistService.getSummary(),
      this.getBillingSummary(),
    ]);
    return {
      generatedAt: new Date().toISOString(),
      restaurantTimezone: policy.timeZone,
      reservations,
      waitlist,
      billing,
    };
  }
}
