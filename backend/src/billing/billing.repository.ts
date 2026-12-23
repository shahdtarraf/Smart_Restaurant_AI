import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type pg from 'pg';
import type { AuthenticatedUser } from '../auth/auth.types.js';
import {
  getRestaurantDateString,
  getRestaurantDayBoundsUtc,
} from '../common/timezone.helper.js';
import type {
  BillingRoundingPolicy,
  ConfigurablePaymentMethod,
} from '../config/configuration.js';
import { DatabaseService } from '../database/database.module.js';
import {
  assertPaymentAmountAllowed,
  calculateInvoiceBalance,
  calculateInvoiceTotals,
  fromMinorUnits,
  toMinorUnits,
} from './financial-calculator.js';
import type {
  CreateInvoiceDto,
  ListInvoicesQueryDto,
  ListPaymentsQueryDto,
  RecordPaymentDto,
  RefundPaymentDto,
} from './billing.schemas.js';
import {
  DERIVED_PAYMENT_STATUS_LABELS_AR,
  INVOICE_DB_STATUS_LABELS_AR,
  mapMethodToDbEnum,
  PAYMENT_METHOD_LABELS_AR,
  PAYMENT_METHODS,
  PAYMENT_TX_STATUS_LABELS_AR,
  type BillingAuditEventDto,
  type BillingSummaryKpisDto,
  type DbPaymentMethod,
  type EligibleOrderForInvoiceDto,
  type InvoiceBalanceDto,
  type InvoiceCustomerSnapshotDto,
  type InvoiceDbStatus,
  type InvoiceDetailDto,
  type InvoiceLineSnapshotDto,
  type InvoiceRestaurantSnapshotDto,
  type InvoiceSummaryDto,
  type PaginatedResult,
  type PaymentRecordDto,
  type PaymentTxStatus,
  type RecordPaymentResultDto,
} from './billing.types.js';

export const BILLING_REPOSITORY = Symbol('BILLING_REPOSITORY');

export interface BillingPolicyConfig {
  restaurant: InvoiceRestaurantSnapshotDto;
  timeZone: string;
  currencyCode: string;
  currencyPrecision: number;
  taxRatePct: number;
  pricesIncludeTax: boolean;
  roundingPolicy: BillingRoundingPolicy;
  maxDiscountPct: number;
  enabledPaymentMethods: ConfigurablePaymentMethod[];
}

export interface BillingRepository {
  listEligibleOrders(params: {
    search?: string;
    includeInvoiced?: boolean;
    limit?: number;
  }): Promise<EligibleOrderForInvoiceDto[]>;
  createInvoiceAtomic(params: {
    actor: AuthenticatedUser;
    dto: CreateInvoiceDto;
    policy: BillingPolicyConfig;
  }): Promise<InvoiceDetailDto & { createdNew?: boolean }>;
  listInvoices(params: {
    actor: AuthenticatedUser;
    query: ListInvoicesQueryDto;
    timeZone: string;
  }): Promise<PaginatedResult<InvoiceSummaryDto>>;
  getInvoiceDetail(params: {
    actor: AuthenticatedUser;
    invoiceId: string;
    policy: BillingPolicyConfig;
  }): Promise<InvoiceDetailDto | null>;
  getInvoiceByOrderId(params: {
    actor: AuthenticatedUser;
    orderId: string;
    policy: BillingPolicyConfig;
  }): Promise<InvoiceDetailDto | null>;
  voidInvoiceAtomic(params: {
    actor: AuthenticatedUser;
    invoiceId: string;
    reason: string;
    policy: BillingPolicyConfig;
  }): Promise<InvoiceDetailDto>;
  recordPaymentAtomic(params: {
    actor: AuthenticatedUser;
    dto: RecordPaymentDto;
    policy: BillingPolicyConfig;
  }): Promise<RecordPaymentResultDto>;
  refundPaymentAtomic(params: {
    actor: AuthenticatedUser;
    paymentId: string;
    dto: RefundPaymentDto;
    policy: BillingPolicyConfig;
  }): Promise<RecordPaymentResultDto>;
  listPayments(params: {
    actor: AuthenticatedUser;
    query: ListPaymentsQueryDto;
    timeZone: string;
  }): Promise<PaginatedResult<PaymentRecordDto>>;
  getPaymentDetail(params: {
    actor: AuthenticatedUser;
    paymentId: string;
  }): Promise<PaymentRecordDto | null>;
  getInvoiceBalance(params: {
    actor: AuthenticatedUser;
    invoiceId: string;
  }): Promise<InvoiceBalanceDto | null>;
  getBillingSummaryKpis(params: {
    currencyCode: string;
  }): Promise<BillingSummaryKpisDto>;
  findOrderForBillRequest?(orderId: string): Promise<{
    id: string;
    orderNumber: string;
    customerId: string | null;
    orderStatus: string;
    tableLabel: string | null;
  } | null>;
}

interface QueryableClient {
  query<T extends pg.QueryResultRow = pg.QueryResultRow>(
    text: string,
    values?: unknown[],
  ): Promise<pg.QueryResult<T>>;
}

interface InvoiceSnapshotPayload {
  restaurant?: InvoiceRestaurantSnapshotDto;
  customer?: InvoiceCustomerSnapshotDto;
  items?: InvoiceLineSnapshotDto[];
  notes?: string | null;
}

interface InvoiceJoinRow extends pg.QueryResultRow {
  id: string;
  invoice_number: string;
  order_id: string;
  order_number: string;
  order_type: string;
  order_status: string;
  table_label: string | null;
  customer_id: string | null;
  customer_name: string | null;
  customer_phone: string | null;
  customer_email: string | null;
  issued_by: string | null;
  issued_by_name: string | null;
  subtotal: string | number;
  discount_amount: string | number;
  tax_rate_pct: string | number;
  tax_amount: string | number;
  total_amount: string | number;
  currency_code: string;
  status: InvoiceDbStatus;
  issued_at: Date | string;
  paid_at: Date | string | null;
  created_at: Date | string;
  updated_at: Date | string;
  gross_paid: string | number;
  refunded_sum: string | number;
}

interface PaymentJoinRow extends pg.QueryResultRow {
  id: string;
  invoice_id: string;
  invoice_number: string;
  order_id: string;
  order_number: string;
  order_customer_id: string | null;
  processed_by: string | null;
  processed_by_name: string | null;
  payment_method: DbPaymentMethod;
  amount: string | number;
  status: PaymentTxStatus;
  attempt_number: number;
  external_reference: string | null;
  failure_reason: string | null;
  paid_at: Date | string | null;
  created_at: Date | string;
  audit_payload?: {
    paymentMethod?: ConfigurablePaymentMethod;
    notes?: string | null;
    reference?: string | null;
    originalPaymentId?: string | null;
  } | null;
}

function toIso(val: Date | string | null | undefined): string | null {
  if (!val) return null;
  return val instanceof Date ? val.toISOString() : new Date(val).toISOString();
}

function parseOriginalPaymentIdFromRef(
  externalRef: string | null | undefined,
): string | null {
  if (!externalRef) return null;
  const match = /^REFUND:([0-9a-fA-F-]{36})$/.exec(externalRef.trim());
  return match ? match[1] : null;
}

function resolveConfigurableMethod(
  dbMethod: DbPaymentMethod,
  payloadMethod?: string | null,
): ConfigurablePaymentMethod {
  if (
    payloadMethod &&
    (PAYMENT_METHODS as readonly string[]).includes(payloadMethod)
  ) {
    return payloadMethod as ConfigurablePaymentMethod;
  }
  return dbMethod;
}

function mapInvoiceSummary(row: InvoiceJoinRow): InvoiceSummaryDto {
  const totalAmount = Number(row.total_amount);
  const grossPaid = Number(row.gross_paid ?? 0);
  const refunded = Number(row.refunded_sum ?? 0);
  const bal = calculateInvoiceBalance({
    totalAmount,
    invoiceStatus: row.status,
    payments: [
      ...(grossPaid > 0 ? [{ status: 'succeeded', amount: grossPaid }] : []),
      ...(refunded > 0 ? [{ status: 'refunded', amount: refunded }] : []),
    ],
  });

  return {
    id: row.id,
    invoiceNumber: row.invoice_number,
    orderId: row.order_id,
    orderNumber: row.order_number,
    orderType: row.order_type,
    orderStatus: row.order_status,
    tableLabel: row.table_label,
    customerId: row.customer_id,
    customerName: row.customer_name ?? 'زبون مباشر',
    customerPhone: row.customer_phone,
    subtotal: Number(row.subtotal),
    discountAmount: Number(row.discount_amount),
    taxRatePct: Number(row.tax_rate_pct),
    taxAmount: Number(row.tax_amount),
    totalAmount: bal.totalAmount,
    grossPaidAmount: bal.grossPaidAmount,
    refundedAmount: bal.refundedAmount,
    netPaidAmount: bal.netPaidAmount,
    remainingBalance: bal.remainingBalance,
    currencyCode: row.currency_code.trim(),
    invoiceStatus: row.status,
    invoiceStatusLabelAr: INVOICE_DB_STATUS_LABELS_AR[row.status],
    paymentStatus: bal.paymentStatus,
    paymentStatusLabelAr: DERIVED_PAYMENT_STATUS_LABELS_AR[bal.paymentStatus],
    issuedBy: row.issued_by,
    issuedByName: row.issued_by_name,
    issuedAt: toIso(row.issued_at) ?? new Date().toISOString(),
    paidAt: toIso(row.paid_at),
    createdAt: toIso(row.created_at) ?? new Date().toISOString(),
    updatedAt: toIso(row.updated_at) ?? new Date().toISOString(),
  };
}

function mapPaymentRows(rows: PaymentJoinRow[]): PaymentRecordDto[] {
  const refundedByOriginalMinor = new Map<string, number>();
  for (const r of rows) {
    if (r.status === 'refunded') {
      const origId =
        r.audit_payload?.originalPaymentId ??
        parseOriginalPaymentIdFromRef(r.external_reference);
      if (origId) {
        refundedByOriginalMinor.set(
          origId,
          (refundedByOriginalMinor.get(origId) ?? 0) +
            toMinorUnits(Number(r.amount)),
        );
      }
    }
  }

  return rows.map((r) => {
    const isRefund = r.status === 'refunded';
    const originalPaymentId = isRefund
      ? (r.audit_payload?.originalPaymentId ??
        parseOriginalPaymentIdFromRef(r.external_reference))
      : null;
    const method = resolveConfigurableMethod(
      r.payment_method,
      r.audit_payload?.paymentMethod,
    );
    const amountMinor = toMinorUnits(Number(r.amount));
    const refundedForThisMinor =
      r.status === 'succeeded' ? (refundedByOriginalMinor.get(r.id) ?? 0) : 0;
    const refundableRemainingMinor =
      r.status === 'succeeded'
        ? Math.max(0, amountMinor - refundedForThisMinor)
        : 0;

    return {
      id: r.id,
      invoiceId: r.invoice_id,
      invoiceNumber: r.invoice_number,
      orderId: r.order_id,
      orderNumber: r.order_number,
      paymentMethod: method,
      paymentMethodLabelAr: PAYMENT_METHOD_LABELS_AR[method],
      dbPaymentMethod: r.payment_method,
      amount: fromMinorUnits(amountMinor),
      status: r.status,
      statusLabelAr: PAYMENT_TX_STATUS_LABELS_AR[r.status],
      isRefund,
      originalPaymentId,
      refundedAmountForThisPayment: fromMinorUnits(refundedForThisMinor),
      refundableRemainingAmount: fromMinorUnits(refundableRemainingMinor),
      attemptNumber: Number(r.attempt_number),
      reference: isRefund
        ? (r.audit_payload?.reference ?? r.external_reference)
        : (r.external_reference ?? r.audit_payload?.reference ?? null),
      notes: r.audit_payload?.notes ?? null,
      failureReason: r.failure_reason,
      processedBy: r.processed_by,
      processedByName: r.processed_by_name,
      paidAt: toIso(r.paid_at),
      createdAt: toIso(r.created_at) ?? new Date().toISOString(),
    };
  });
}

const INVOICE_SUMMARY_SELECT_SQL = `
  SELECT
    inv.id,
    inv.invoice_number,
    inv.order_id,
    o.order_number,
    o.order_type::text AS order_type,
    o.order_status::text AS order_status,
    rt.label AS table_label,
    inv.customer_id,
    cu.full_name AS customer_name,
    cu.phone AS customer_phone,
    cu.email AS customer_email,
    inv.issued_by,
    ib.full_name AS issued_by_name,
    inv.subtotal,
    inv.discount_amount,
    inv.tax_rate_pct,
    inv.tax_amount,
    inv.total_amount,
    inv.currency_code,
    inv.status,
    inv.issued_at,
    inv.paid_at,
    inv.created_at,
    inv.updated_at,
    COALESCE(pay.gross_paid, 0.00)::numeric(12,2) AS gross_paid,
    COALESCE(pay.refunded_sum, 0.00)::numeric(12,2) AS refunded_sum
  FROM public.invoices inv
  JOIN public.orders o ON o.id = inv.order_id
  LEFT JOIN public.restaurant_tables rt ON rt.id = o.table_id
  LEFT JOIN public.users cu ON cu.id = inv.customer_id
  LEFT JOIN public.users ib ON ib.id = inv.issued_by
  LEFT JOIN LATERAL (
    SELECT
      COALESCE(SUM(CASE WHEN p.status = 'succeeded' THEN p.amount ELSE 0 END), 0.00) AS gross_paid,
      COALESCE(SUM(CASE WHEN p.status = 'refunded' THEN p.amount ELSE 0 END), 0.00) AS refunded_sum
    FROM public.payments p
    WHERE p.invoice_id = inv.id
  ) pay ON true
`;

const PAYMENT_SELECT_SQL = `
  SELECT
    p.id,
    p.invoice_id,
    inv.invoice_number,
    p.order_id,
    o.order_number,
    o.customer_id AS order_customer_id,
    p.processed_by,
    pb.full_name AS processed_by_name,
    p.payment_method,
    p.amount,
    p.status,
    p.attempt_number,
    p.external_reference,
    p.failure_reason,
    p.paid_at,
    p.created_at,
    aud.payload AS audit_payload
  FROM public.payments p
  JOIN public.invoices inv ON inv.id = p.invoice_id
  JOIN public.orders o ON o.id = p.order_id
  LEFT JOIN public.users pb ON pb.id = p.processed_by
  LEFT JOIN LATERAL (
    SELECT n.payload
    FROM public.notifications n
    WHERE n.related_entity_type = 'payment'
      AND n.related_entity_id = p.id
    ORDER BY n.created_at DESC
    LIMIT 1
  ) aud ON true
`;

@Injectable()
export class PgBillingRepository implements BillingRepository {
  constructor(private readonly database: DatabaseService) {}

  private async recordAuditNotification(
    client: QueryableClient,
    params: {
      recipientUserId: string | null;
      actor: AuthenticatedUser;
      entityType: 'invoice' | 'payment';
      entityId: string;
      actionUrl: string;
      titleAr: string;
      messageAr: string;
      eventType: string;
      extraPayload?: Record<string, unknown>;
    },
  ): Promise<void> {
    const targetUserId = params.recipientUserId ?? params.actor.id;
    await client.query(
      `
        INSERT INTO public.notifications (
          user_id,
          type,
          channel,
          title_ar,
          message_ar,
          action_url,
          related_entity_type,
          related_entity_id,
          payload,
          delivery_status,
          is_read,
          sent_at
        ) VALUES (
          $1,
          'payment_receipt',
          'in_app',
          $2,
          $3,
          $4,
          $5,
          $6,
          $7::jsonb,
          'sent',
          false,
          clock_timestamp()
        )
      `,
      [
        targetUserId,
        params.titleAr,
        params.messageAr,
        params.actionUrl,
        params.entityType,
        params.entityId,
        JSON.stringify({
          recordKind: 'audit_only',
          auditTrail: true,
          eventType: params.eventType,
          actorId: params.actor.id,
          actorName: params.actor.fullName,
          ...params.extraPayload,
        }),
      ],
    );
  }

  /**
   * توليد رقم فاتورة متسلسل فريد وآمن تحت التزامن عبر قفل استشاري على مستوى المعاملة (`pg_advisory_xact_lock`).
   */
  private async generateSequentialInvoiceNumberLocked(
    client: QueryableClient,
    timeZone: string,
  ): Promise<string> {
    const localDate = getRestaurantDateString(new Date(), timeZone);
    const yyyymmdd = localDate.replace(/-/g, '');
    await client.query(`SELECT pg_advisory_xact_lock(hashtext($1))`, [
      `invoice_seq:${yyyymmdd}`,
    ]);

    const prefix = `INV-${yyyymmdd}-`;
    const res = await client.query<{ max_seq: number | null }>(
      `
        SELECT MAX(
          CASE
            WHEN substring(invoice_number from length($1) + 1) ~ '^[0-9]+$'
            THEN substring(invoice_number from length($1) + 1)::integer
            ELSE NULL
          END
        ) AS max_seq
        FROM public.invoices
        WHERE invoice_number LIKE $2
      `,
      [prefix, `${prefix}%`],
    );

    const nextSeq = Number(res.rows[0]?.max_seq ?? 0) + 1;
    return `${prefix}${String(nextSeq).padStart(4, '0')}`;
  }

  private async buildOrderItemsSnapshot(
    client: QueryableClient,
    orderId: string,
  ): Promise<InvoiceLineSnapshotDto[]> {
    const itemsRes = await client.query<{
      id: string;
      menu_item_id: string;
      sku: string;
      name_ar: string;
      name_en: string | null;
      quantity: number;
      unit_price: string | number;
      line_total: string | number;
    }>(
      `
        SELECT
          oi.id,
          oi.menu_item_id,
          mi.sku,
          mi.name_ar,
          mi.name_en,
          oi.quantity,
          oi.unit_price,
          oi.line_total
        FROM public.order_items oi
        JOIN public.menu_items mi ON mi.id = oi.menu_item_id
        WHERE oi.order_id = $1
        ORDER BY oi.created_at ASC, oi.id ASC
      `,
      [orderId],
    );
    const orderAuditRes = await client.query<{
      payload: {
        itemSnapshots?: Array<{
          orderItemId: string;
          menuItemId: string;
          sku: string;
          nameAr: string;
          nameEn: string | null;
          unitPrice: number;
          quantity: number;
        }>;
      } | null;
    }>(
      `
        SELECT payload
        FROM public.notifications
        WHERE related_entity_type = 'order'
          AND related_entity_id = $1
          AND payload ->> 'eventType' = 'order_created'
        ORDER BY created_at ASC
        LIMIT 1
      `,
      [orderId],
    );

    const orderSnapMap = new Map<
      string,
      { sku: string; nameAr: string; nameEn: string | null }
    >();
    const rawSnaps = orderAuditRes.rows[0]?.payload?.itemSnapshots ?? [];
    for (const s of rawSnaps) {
      orderSnapMap.set(s.orderItemId, {
        sku: s.sku,
        nameAr: s.nameAr,
        nameEn: s.nameEn ?? null,
      });
    }

    return itemsRes.rows.map((r) => {
      const snap = orderSnapMap.get(r.id);
      const qty = Number(r.quantity);
      const unitPrice = Number(r.unit_price);
      return {
        orderItemId: r.id,
        menuItemId: r.menu_item_id,
        sku: snap?.sku ?? r.sku,
        nameAr: snap?.nameAr ?? r.name_ar,
        nameEn: snap ? snap.nameEn : r.name_en,
        quantity: qty,
        unitPrice,
        lineTotal: fromMinorUnits(toMinorUnits(unitPrice) * qty),
      };
    });
  }

  private async issueInvoiceInsideLockedTx(
    client: QueryableClient,
    params: {
      actor: AuthenticatedUser;
      orderId: string;
      discountOverride?: number;
      notes?: string | null;
      idempotencyKey?: string;
      policy: BillingPolicyConfig;
    },
  ): Promise<{ invoiceId: string; invoiceNumber: string; createdNew: boolean }> {
    const { actor, orderId, discountOverride, notes, idempotencyKey, policy } =
      params;

    const orderRes = await client.query<{
      id: string;
      order_number: string;
      customer_id: string | null;
      customer_name: string | null;
      customer_phone: string | null;
      customer_email: string | null;
      order_status: string;
      subtotal: string | number;
      discount_amount: string | number;
      tax_amount: string | number;
      total_amount: string | number;
    }>(
      `
        SELECT
          o.id,
          o.order_number,
          o.customer_id,
          u.full_name AS customer_name,
          u.phone AS customer_phone,
          u.email AS customer_email,
          o.order_status::text AS order_status,
          o.subtotal,
          o.discount_amount,
          o.tax_amount,
          o.total_amount
        FROM public.orders o
        LEFT JOIN public.users u ON u.id = o.customer_id
        WHERE o.id = $1
        FOR UPDATE OF o
      `,
      [orderId],
    );
    const order = orderRes.rows[0];
    if (!order) {
      throw new NotFoundException({
        statusCode: 404,
        errorCode: 'ORDER_NOT_FOUND',
        message: 'الطلب المطلوب إصدار فاتورة له غير موجود',
      });
    }

    if (order.order_status === 'cancelled') {
      throw new ConflictException({
        statusCode: 409,
        errorCode: 'CANNOT_INVOICE_CANCELLED_ORDER',
        message: 'لا يمكن إصدار فاتورة لطلب ملغي',
      });
    }

    const existingInvRes = await client.query<{
      id: string;
      invoice_number: string;
      status: InvoiceDbStatus;
    }>(
      `SELECT id, invoice_number, status FROM public.invoices WHERE order_id = $1 FOR UPDATE`,
      [orderId],
    );
    if (existingInvRes.rows[0]) {
      if (idempotencyKey) {
        const idemRes = await client.query<{ id: string }>(
          `
            SELECT id
            FROM public.notifications
            WHERE related_entity_type = 'invoice'
              AND related_entity_id = $1
              AND payload ->> 'eventType' = 'invoice_created'
              AND payload ->> 'idempotencyKey' = $2
            LIMIT 1
          `,
          [existingInvRes.rows[0].id, idempotencyKey],
        );
        if (idemRes.rows[0]) {
          return {
            invoiceId: existingInvRes.rows[0].id,
            invoiceNumber: existingInvRes.rows[0].invoice_number,
            createdNew: false,
          };
        }
      }
      throw new ConflictException({
        statusCode: 409,
        errorCode: 'INVOICE_ALREADY_EXISTS',
        message: `يوجد فاتورة صادرة مسبقاً لهذا الطلب برقم (${existingInvRes.rows[0].invoice_number})`,
      });
    }

    if (
      discountOverride !== undefined &&
      actor.role !== 'manager' &&
      actor.role !== 'owner'
    ) {
      throw new ForbiddenException({
        statusCode: 403,
        errorCode: 'INVOICE_DISCOUNT_OVERRIDE_FORBIDDEN',
        message:
          'تعديل خصم الفاتورة يدوياً مقتصر على المدير أو المالك فقط وفق صلاحيات النظام',
      });
    }

    const itemsSnapshot = await this.buildOrderItemsSnapshot(client, orderId);
    if (itemsSnapshot.length === 0) {
      throw new BadRequestException({
        statusCode: 400,
        errorCode: 'EMPTY_ORDER_ITEMS',
        message: 'الطلب لا يحتوي على أصناف صالحة لإصدار فاتورة',
      });
    }

    const effectiveDiscount =
      discountOverride !== undefined
        ? discountOverride
        : Number(order.discount_amount ?? 0);

    // إذا لم يُجرَ تعديل على الخصم وكان الطلب محسوباً سلفاً بضريبة متوافقة، نحافظ على تطابق قيم الطلب أو نحسب وفق سياسة الضريبة
    const orderSubMinor = toMinorUnits(Number(order.subtotal));
    const orderDiscMinor = toMinorUnits(Number(order.discount_amount));
    const orderTaxMinor = toMinorUnits(Number(order.tax_amount));
    const derivedOrderTaxRate =
      orderSubMinor - orderDiscMinor > 0 && orderTaxMinor > 0
        ? Math.round((orderTaxMinor / (orderSubMinor - orderDiscMinor)) * 10000) /
          100
        : policy.taxRatePct;

    const totals = calculateInvoiceTotals({
      items: itemsSnapshot.map((i) => ({
        quantity: i.quantity,
        unitPrice: i.unitPrice,
      })),
      discountAmount: effectiveDiscount,
      taxRatePct:
        discountOverride === undefined && orderTaxMinor > 0
          ? derivedOrderTaxRate
          : policy.taxRatePct,
      pricesIncludeTax: policy.pricesIncludeTax,
      roundingPolicy: policy.roundingPolicy,
      precision: policy.currencyPrecision,
      maxDiscountPct: policy.maxDiscountPct,
    });

    const invoiceNumber = await this.generateSequentialInvoiceNumberLocked(
      client,
      policy.timeZone,
    );

    const insertRes = await client.query<{ id: string }>(
      `
        INSERT INTO public.invoices (
          invoice_number,
          order_id,
          customer_id,
          issued_by,
          subtotal,
          discount_amount,
          tax_rate_pct,
          tax_amount,
          total_amount,
          currency_code,
          status,
          issued_at
        ) VALUES (
          $1,
          $2,
          $3,
          $4,
          $5::numeric(12,2),
          $6::numeric(12,2),
          $7::numeric(5,2),
          $8::numeric(12,2),
          $9::numeric(12,2),
          $10,
          'issued'::public.invoice_lifecycle_status,
          clock_timestamp()
        )
        RETURNING id
      `,
      [
        invoiceNumber,
        orderId,
        order.customer_id,
        actor.id,
        totals.subtotal,
        totals.discountAmount,
        totals.taxRatePct,
        totals.taxAmount,
        totals.totalAmount,
        policy.currencyCode,
      ],
    );

    const invoiceId = insertRes.rows[0].id;
    const customerSnapshot: InvoiceCustomerSnapshotDto = {
      id: order.customer_id,
      name: order.customer_name ?? 'زبون مباشر',
      phone: order.customer_phone,
      email: order.customer_email,
    };

    const snapshotPayload: InvoiceSnapshotPayload = {
      restaurant: policy.restaurant,
      customer: customerSnapshot,
      items: itemsSnapshot,
      notes: notes?.trim() || null,
    };

    await this.recordAuditNotification(client, {
      recipientUserId: order.customer_id,
      actor,
      entityType: 'invoice',
      entityId: invoiceId,
      actionUrl: `/billing/${invoiceId}`,
      titleAr: `إصدار الفاتورة ${invoiceNumber}`,
      messageAr: `أُصدرت الفاتورة للطلب ${order.order_number} بإجمالي ${totals.totalAmount.toFixed(2)} ${policy.currencyCode}.`,
      eventType: 'invoice_created',
      extraPayload: {
        invoiceNumber,
        orderId,
        orderNumber: order.order_number,
        idempotencyKey: idempotencyKey ?? null,
        snapshot: snapshotPayload,
      },
    });

    return { invoiceId, invoiceNumber, createdNew: true };
  }

  private async fetchInvoiceDetailWithClient(
    client: QueryableClient,
    invoiceId: string,
    policy: BillingPolicyConfig,
  ): Promise<InvoiceDetailDto | null> {
    const headerRes = await client.query<InvoiceJoinRow>(
      `${INVOICE_SUMMARY_SELECT_SQL} WHERE inv.id = $1 LIMIT 1`,
      [invoiceId],
    );
    const header = headerRes.rows[0];
    if (!header) return null;

    const paymentsRes = await client.query<PaymentJoinRow>(
      `${PAYMENT_SELECT_SQL} WHERE p.invoice_id = $1 ORDER BY p.created_at DESC, p.attempt_number DESC, p.id DESC`,
      [invoiceId],
    );
    const auditRes = await client.query<{
      id: string;
      type: string;
      title_ar: string;
      message_ar: string;
      payload: {
        eventType?: string;
        actorName?: string;
        snapshot?: InvoiceSnapshotPayload;
        voidReason?: string;
      } | null;
      created_at: Date | string;
    }>(
      `
        SELECT id, type, title_ar, message_ar, payload, created_at
        FROM public.notifications
        WHERE related_entity_type = 'invoice'
          AND related_entity_id = $1
          AND payload ? 'eventType'
        ORDER BY created_at DESC, id DESC
      `,
      [invoiceId],
    );

    let snapshot: InvoiceSnapshotPayload | null = null;
    let voidReason: string | null = null;
    let voidedAt: string | null = null;
    let voidedByName: string | null = null;

    for (const ev of auditRes.rows) {
      if (
        !snapshot &&
        ev.payload?.eventType === 'invoice_created' &&
        ev.payload.snapshot
      ) {
        snapshot = ev.payload.snapshot;
      }
      if (!voidReason && ev.payload?.eventType === 'invoice_voided') {
        voidReason = ev.payload.voidReason ?? ev.message_ar;
        voidedAt = toIso(ev.created_at);
        voidedByName = ev.payload.actorName ?? null;
      }
    }

    const items =
      snapshot?.items && snapshot.items.length > 0
        ? snapshot.items
        : await this.buildOrderItemsSnapshot(client, header.order_id);

    const restaurant: InvoiceRestaurantSnapshotDto =
      snapshot?.restaurant ?? policy.restaurant;

    const customer: InvoiceCustomerSnapshotDto = snapshot?.customer ?? {
      id: header.customer_id,
      name: header.customer_name ?? 'زبون مباشر',
      phone: header.customer_phone,
      email: header.customer_email,
    };

    const summary = mapInvoiceSummary(header);
    const payments = mapPaymentRows(paymentsRes.rows);
    const auditEvents: BillingAuditEventDto[] = auditRes.rows.map((a) => ({
      id: a.id,
      eventType: a.payload?.eventType ?? a.type,
      titleAr: a.title_ar,
      messageAr: a.message_ar,
      actorName: a.payload?.actorName ?? null,
      createdAt: toIso(a.created_at) ?? new Date().toISOString(),
    }));

    return {
      ...summary,
      customerName: customer.name,
      customerPhone: customer.phone,
      restaurant,
      customer,
      items,
      payments,
      auditEvents,
      voidReason,
      voidedAt,
      voidedByName,
      notes: snapshot?.notes ?? null,
    };
  }

  async listEligibleOrders(params: {
    search?: string;
    includeInvoiced?: boolean;
    limit?: number;
  }): Promise<EligibleOrderForInvoiceDto[]> {
    const conditions: string[] = [`o.order_status <> 'cancelled'`];
    const values: unknown[] = [];

    if (!params.includeInvoiced) {
      conditions.push(`inv.id IS NULL`);
    }
    if (params.search && params.search.trim() !== '') {
      values.push(`%${params.search.trim()}%`);
      conditions.push(
        `(o.order_number ILIKE $${values.length} OR COALESCE(u.full_name, '') ILIKE $${values.length})`,
      );
    }

    values.push(params.limit ?? 50);

    const res = await this.database.query<{
      id: string;
      order_number: string;
      order_type: string;
      order_status: string;
      payment_status: string;
      customer_id: string | null;
      customer_name: string | null;
      table_label: string | null;
      subtotal: string | number;
      discount_amount: string | number;
      tax_amount: string | number;
      total_amount: string | number;
      items_count: number;
      placed_at: Date | string;
      existing_invoice_id: string | null;
      existing_invoice_number: string | null;
    }>(
      `
        SELECT
          o.id,
          o.order_number,
          o.order_type::text AS order_type,
          o.order_status::text AS order_status,
          o.payment_status::text AS payment_status,
          o.customer_id,
          u.full_name AS customer_name,
          rt.label AS table_label,
          o.subtotal,
          o.discount_amount,
          o.tax_amount,
          o.total_amount,
          COUNT(oi.id)::int AS items_count,
          o.placed_at,
          inv.id AS existing_invoice_id,
          inv.invoice_number AS existing_invoice_number
        FROM public.orders o
        LEFT JOIN public.users u ON u.id = o.customer_id
        LEFT JOIN public.restaurant_tables rt ON rt.id = o.table_id
        LEFT JOIN public.order_items oi ON oi.order_id = o.id
        LEFT JOIN public.invoices inv ON inv.order_id = o.id
        WHERE ${conditions.join(' AND ')}
        GROUP BY o.id, u.full_name, rt.label, inv.id, inv.invoice_number
        ORDER BY o.placed_at DESC
        LIMIT $${values.length}
      `,
      values,
    );

    return res.rows.map((r) => ({
      id: r.id,
      orderNumber: r.order_number,
      orderType: r.order_type,
      orderStatus: r.order_status,
      paymentStatus: r.payment_status,
      customerId: r.customer_id,
      customerName: r.customer_name,
      tableLabel: r.table_label,
      subtotal: Number(r.subtotal),
      discountAmount: Number(r.discount_amount),
      taxAmount: Number(r.tax_amount),
      totalAmount: Number(r.total_amount),
      itemsCount: Number(r.items_count),
      placedAt: toIso(r.placed_at) ?? new Date().toISOString(),
      existingInvoiceId: r.existing_invoice_id,
      existingInvoiceNumber: r.existing_invoice_number,
    }));
  }

  async createInvoiceAtomic(params: {
    actor: AuthenticatedUser;
    dto: CreateInvoiceDto;
    policy: BillingPolicyConfig;
  }): Promise<InvoiceDetailDto & { createdNew?: boolean }> {
    const { actor, dto, policy } = params;

    let invoiceId = '';
    let createdNew = false;
    const maxAttempts = 3;
    for (let attempt = 1; attempt <= maxAttempts; attempt++) {
      try {
        const res = await this.database.withTransaction((client) =>
          this.issueInvoiceInsideLockedTx(client, {
            actor,
            orderId: dto.orderId,
            discountOverride: dto.discountAmount,
            notes: dto.notes,
            idempotencyKey: dto.idempotencyKey,
            policy,
          }),
        );
        invoiceId = res.invoiceId;
        createdNew = res.createdNew;
        break;
      } catch (err) {
        const pgErr = err as { code?: string; constraint?: string };
        if (
          pgErr?.code === '23505' &&
          pgErr.constraint === 'invoices_invoice_number_key' &&
          attempt < maxAttempts
        ) {
          continue;
        }
        if (
          pgErr?.code === '23505' &&
          pgErr.constraint === 'invoices_order_id_key'
        ) {
          throw new ConflictException({
            statusCode: 409,
            errorCode: 'INVOICE_ALREADY_EXISTS',
            message: 'يوجد فاتورة صادرة مسبقاً لهذا الطلب',
          });
        }
        throw err;
      }
    }

    const detail = await this.fetchInvoiceDetailWithClient(
      this.database,
      invoiceId,
      policy,
    );
    if (!detail) throw new Error('Created invoice disappeared after commit');
    return { ...detail, createdNew };
  }

  async listInvoices(params: {
    actor: AuthenticatedUser;
    query: ListInvoicesQueryDto;
    timeZone: string;
  }): Promise<PaginatedResult<InvoiceSummaryDto>> {
    const { actor, query, timeZone } = params;
    const page = query.page ?? 1;
    const pageSize = query.pageSize ?? 20;
    const offset = (page - 1) * pageSize;

    const conditions: string[] = [];
    const values: unknown[] = [];

    if (actor.role === 'customer') {
      values.push(actor.id);
      conditions.push(`inv.customer_id = $${values.length}`);
    }
    if (query.status) {
      values.push(query.status);
      conditions.push(
        `inv.status = $${values.length}::public.invoice_lifecycle_status`,
      );
    }
    if (query.paymentStatus) {
      if (query.paymentStatus === 'voided') {
        conditions.push(`inv.status = 'void'`);
      } else if (query.paymentStatus === 'refunded') {
        conditions.push(`inv.status = 'refunded'`);
      } else if (query.paymentStatus === 'paid') {
        conditions.push(
          `inv.status NOT IN ('void', 'refunded') AND (COALESCE(pay.gross_paid, 0) - COALESCE(pay.refunded_sum, 0)) >= inv.total_amount`,
        );
      } else if (query.paymentStatus === 'partially_paid') {
        conditions.push(
          `inv.status NOT IN ('void', 'refunded') AND (COALESCE(pay.gross_paid, 0) - COALESCE(pay.refunded_sum, 0)) > 0 AND (COALESCE(pay.gross_paid, 0) - COALESCE(pay.refunded_sum, 0)) < inv.total_amount`,
        );
      } else if (query.paymentStatus === 'unpaid') {
        conditions.push(
          `inv.status NOT IN ('void', 'refunded') AND (COALESCE(pay.gross_paid, 0) - COALESCE(pay.refunded_sum, 0)) <= 0 AND inv.total_amount > 0`,
        );
      }
    }
    if (query.fromDate) {
      const bounds = getRestaurantDayBoundsUtc(query.fromDate, timeZone);
      values.push(bounds.startIso);
      conditions.push(`inv.issued_at >= $${values.length}::timestamptz`);
    }
    if (query.toDate) {
      const bounds = getRestaurantDayBoundsUtc(query.toDate, timeZone);
      values.push(bounds.endExclusiveIso);
      conditions.push(`inv.issued_at < $${values.length}::timestamptz`);
    }
    if (query.search && query.search.trim() !== '') {
      values.push(`%${query.search.trim()}%`);
      const p = `$${values.length}`;
      conditions.push(
        `(inv.invoice_number ILIKE ${p} OR o.order_number ILIKE ${p} OR COALESCE(cu.full_name, '') ILIKE ${p})`,
      );
    }

    const whereClause =
      conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
    const countVals = [...values];
    values.push(pageSize, offset);

    const [countRes, rowsRes] = await Promise.all([
      this.database.query<{ total: number }>(
        `
          SELECT COUNT(*)::int AS total
          FROM public.invoices inv
          JOIN public.orders o ON o.id = inv.order_id
          LEFT JOIN public.users cu ON cu.id = inv.customer_id
          LEFT JOIN LATERAL (
            SELECT
              COALESCE(SUM(CASE WHEN p.status = 'succeeded' THEN p.amount ELSE 0 END), 0.00) AS gross_paid,
              COALESCE(SUM(CASE WHEN p.status = 'refunded' THEN p.amount ELSE 0 END), 0.00) AS refunded_sum
            FROM public.payments p
            WHERE p.invoice_id = inv.id
          ) pay ON true
          ${whereClause}
        `,
        countVals,
      ),
      this.database.query<InvoiceJoinRow>(
        `
          ${INVOICE_SUMMARY_SELECT_SQL}
          ${whereClause}
          ORDER BY inv.issued_at DESC, inv.created_at DESC, inv.id DESC
          LIMIT $${values.length - 1} OFFSET $${values.length}
        `,
        values,
      ),
    ]);

    const total = Number(countRes.rows[0]?.total ?? 0);
    return {
      items: rowsRes.rows.map(mapInvoiceSummary),
      total,
      page,
      pageSize,
      totalPages: Math.max(1, Math.ceil(total / pageSize)),
    };
  }

  async getInvoiceDetail(params: {
    actor: AuthenticatedUser;
    invoiceId: string;
    policy: BillingPolicyConfig;
  }): Promise<InvoiceDetailDto | null> {
    const detail = await this.fetchInvoiceDetailWithClient(
      this.database,
      params.invoiceId,
      params.policy,
    );
    if (!detail) return null;
    if (
      params.actor.role === 'customer' &&
      detail.customerId !== params.actor.id
    ) {
      throw new ForbiddenException({
        statusCode: 403,
        errorCode: 'BILLING_ACCESS_DENIED',
        message: 'لا تملك صلاحية الاطلاع على فاتورة لا تخص حسابك',
      });
    }
    return detail;
  }

  async getInvoiceByOrderId(params: {
    actor: AuthenticatedUser;
    orderId: string;
    policy: BillingPolicyConfig;
  }): Promise<InvoiceDetailDto | null> {
    const idRes = await this.database.query<{ id: string }>(
      `SELECT id FROM public.invoices WHERE order_id = $1 LIMIT 1`,
      [params.orderId],
    );
    if (!idRes.rows[0]) return null;
    return this.getInvoiceDetail({
      actor: params.actor,
      invoiceId: idRes.rows[0].id,
      policy: params.policy,
    });
  }

  async voidInvoiceAtomic(params: {
    actor: AuthenticatedUser;
    invoiceId: string;
    reason: string;
    policy: BillingPolicyConfig;
  }): Promise<InvoiceDetailDto> {
    const { actor, invoiceId, reason, policy } = params;

    await this.database.withTransaction(async (client) => {
      const lookupRes = await client.query<{ order_id: string }>(
        `SELECT order_id FROM public.invoices WHERE id = $1`,
        [invoiceId],
      );
      if (!lookupRes.rows[0]) {
        throw new NotFoundException({
          statusCode: 404,
          errorCode: 'INVOICE_NOT_FOUND',
          message: 'الفاتورة المطلوبة غير موجودة',
        });
      }

      await client.query(
        `SELECT id FROM public.orders WHERE id = $1 FOR UPDATE`,
        [lookupRes.rows[0].order_id],
      );
      const invRes = await client.query<{
        id: string;
        invoice_number: string;
        order_id: string;
        customer_id: string | null;
        status: InvoiceDbStatus;
        total_amount: string | number;
      }>(`SELECT * FROM public.invoices WHERE id = $1 FOR UPDATE`, [invoiceId]);
      const inv = invRes.rows[0];
      if (!inv) {
        throw new NotFoundException({
          statusCode: 404,
          errorCode: 'INVOICE_NOT_FOUND',
          message: 'الفاتورة المطلوبة غير موجودة',
        });
      }

      if (inv.status === 'void') {
        throw new ConflictException({
          statusCode: 409,
          errorCode: 'INVOICE_ALREADY_VOIDED',
          message: 'تم إلغاء (Void) هذه الفاتورة مسبقاً',
        });
      }
      if (inv.status === 'refunded') {
        throw new ConflictException({
          statusCode: 409,
          errorCode: 'INVOICE_ALREADY_REFUNDED',
          message: 'هذه الفاتورة مستردة بالكامل بالفعل ولا يمكن إلغاؤها مجدداً',
        });
      }

      const paySumRes = await client.query<{
        gross_paid: string | number;
        refunded_sum: string | number;
      }>(
        `
          SELECT
            COALESCE(SUM(CASE WHEN status = 'succeeded' THEN amount ELSE 0 END), 0.00) AS gross_paid,
            COALESCE(SUM(CASE WHEN status = 'refunded' THEN amount ELSE 0 END), 0.00) AS refunded_sum
          FROM public.payments
          WHERE invoice_id = $1
        `,
        [invoiceId],
      );
      const netPaidMinor =
        toMinorUnits(Number(paySumRes.rows[0]?.gross_paid ?? 0)) -
        toMinorUnits(Number(paySumRes.rows[0]?.refunded_sum ?? 0));

      if (netPaidMinor > 0) {
        throw new ConflictException({
          statusCode: 409,
          errorCode: 'CANNOT_VOID_PAID_INVOICE',
          message:
            'لا يمكن إلغاء (Void) فاتورة عليها دفعات مالية نشطة؛ يجب استرجاع الدفعات أولاً للحفاظ على سلامة السجل المحاسبي',
        });
      }

      await client.query(
        `UPDATE public.invoices SET status = 'void'::public.invoice_lifecycle_status WHERE id = $1`,
        [invoiceId],
      );
      await client.query(
        `UPDATE public.orders SET payment_status = 'unpaid'::public.order_payment_status WHERE id = $1`,
        [inv.order_id],
      );

      await this.recordAuditNotification(client, {
        recipientUserId: inv.customer_id,
        actor,
        entityType: 'invoice',
        entityId: invoiceId,
        actionUrl: `/billing/${invoiceId}`,
        titleAr: `إلغاء محاسبي (Void) للفاتورة ${inv.invoice_number}`,
        messageAr: `أُلغيت الفاتورة محاسبياً دون حذفها التاريخي بواسطة ${actor.fullName}. السبب: ${reason.trim()}`,
        eventType: 'invoice_voided',
        extraPayload: {
          invoiceNumber: inv.invoice_number,
          voidReason: reason.trim(),
        },
      });
    });

    const detail = await this.fetchInvoiceDetailWithClient(
      this.database,
      invoiceId,
      policy,
    );
    if (!detail) throw new Error('Voided invoice disappeared');
    return detail;
  }

  /**
   * تسجيل دفعة مالية ذرية عبر الدالة المنشورة `public.record_payment_atomic`
   * ضمن معاملة مقفلة (orders -> invoices) مع منع الدفع الزائد ومنع التكرار (Idempotency)
   * ومطابقة الرصيد المتبقي بعد أي استرجاعات سابقة.
   */
  async recordPaymentAtomic(params: {
    actor: AuthenticatedUser;
    dto: RecordPaymentDto;
    policy: BillingPolicyConfig;
  }): Promise<RecordPaymentResultDto> {
    const { actor, dto, policy } = params;
    const succeeded = dto.succeeded ?? true;

    if (!policy.enabledPaymentMethods.includes(dto.paymentMethod)) {
      throw new BadRequestException({
        statusCode: 400,
        errorCode: 'PAYMENT_METHOD_DISABLED',
        message: `طريقة الدفع (${PAYMENT_METHOD_LABELS_AR[dto.paymentMethod]}) غير مفعّلة في إعدادات المطعم الحالية`,
      });
    }

    const dbMethod = mapMethodToDbEnum(dto.paymentMethod);

    const txResult = await this.database.withTransaction(async (client) => {
      // 1. تحديد order_id أولاً ثم القفل الحتمي (orders ثم invoices) لمنع الجمود مع record_payment_atomic
      let targetOrderId = dto.orderId ?? null;
      let targetInvoiceId = dto.invoiceId ?? null;

      if (targetInvoiceId) {
        const invLookup = await client.query<{ order_id: string }>(
          `SELECT order_id FROM public.invoices WHERE id = $1`,
          [targetInvoiceId],
        );
        if (!invLookup.rows[0]) {
          throw new NotFoundException({
            statusCode: 404,
            errorCode: 'INVOICE_NOT_FOUND',
            message: 'الفاتورة المطلوبة غير موجودة',
          });
        }
        if (targetOrderId && targetOrderId !== invLookup.rows[0].order_id) {
          throw new BadRequestException({
            statusCode: 400,
            errorCode: 'INVOICE_ORDER_MISMATCH',
            message: 'رقم الطلب لا يطابق الفاتورة المحددة',
          });
        }
        targetOrderId = invLookup.rows[0].order_id;
      }

      if (!targetOrderId) {
        throw new BadRequestException({
          statusCode: 400,
          errorCode: 'ORDER_OR_INVOICE_REQUIRED',
          message: 'يجب تحديد رقم الفاتورة أو رقم الطلب',
        });
      }

      // قفل الطلب أولاً (نفس ترتيب القفل داخل public.record_payment_atomic)
      const orderLock = await client.query<{
        id: string;
        order_number: string;
        customer_id: string | null;
        order_status: string;
      }>(
        `SELECT id, order_number, customer_id, order_status::text AS order_status FROM public.orders WHERE id = $1 FOR UPDATE`,
        [targetOrderId],
      );
      const order = orderLock.rows[0];
      if (!order) {
        throw new NotFoundException({
          statusCode: 404,
          errorCode: 'ORDER_NOT_FOUND',
          message: 'الطلب المرتبط غير موجود',
        });
      }
      if (order.order_status === 'cancelled') {
        throw new ConflictException({
          statusCode: 409,
          errorCode: 'CANNOT_PAY_CANCELLED_ORDER',
          message: 'لا يمكن تسجيل دفعة لطلب ملغي',
        });
      }

      // 2. قفل الفاتورة أو إصدارها مع Snapshot كامل إذا مُرر orderId فقط
      let invLock = await client.query<{
        id: string;
        invoice_number: string;
        customer_id: string | null;
        total_amount: string | number;
        currency_code: string;
        status: InvoiceDbStatus;
      }>(
        `SELECT id, invoice_number, customer_id, total_amount, currency_code, status FROM public.invoices WHERE order_id = $1 FOR UPDATE`,
        [targetOrderId],
      );
      if (!invLock.rows[0]) {
        await this.issueInvoiceInsideLockedTx(client, {
          actor,
          orderId: targetOrderId,
          policy,
        });
        invLock = await client.query<{
          id: string;
          invoice_number: string;
          customer_id: string | null;
          total_amount: string | number;
          currency_code: string;
          status: InvoiceDbStatus;
        }>(
          `SELECT id, invoice_number, customer_id, total_amount, currency_code, status FROM public.invoices WHERE order_id = $1 FOR UPDATE`,
          [targetOrderId],
        );
      }

      const invoice = invLock.rows[0];
      targetInvoiceId = invoice.id;

      // 3. فحص Idempotency داخل القفل الحصري للفاتورة لمنع تكرار الدفع عند إعادة المحاولة
      if (dto.idempotencyKey) {
        await client.query(`SELECT pg_advisory_xact_lock(hashtext($1))`, [
          `pay_idem:${invoice.id}:${dto.idempotencyKey}`,
        ]);
        const replayRes = await client.query<{ payment_id: string }>(
          `
            SELECT p.id AS payment_id
            FROM public.notifications n
            JOIN public.payments p ON p.id = n.related_entity_id
            WHERE n.related_entity_type = 'payment'
              AND n.payload ->> 'invoiceId' = $1
              AND n.payload ->> 'idempotencyKey' = $2
            ORDER BY n.created_at DESC
            LIMIT 1
          `,
          [invoice.id, dto.idempotencyKey],
        );
        if (replayRes.rows[0]) {
          return {
            paymentId: replayRes.rows[0].payment_id,
            invoiceId: invoice.id,
            idempotentReplay: true,
          };
        }
      }

      if (invoice.status === 'void') {
        throw new ConflictException({
          statusCode: 409,
          errorCode: 'CANNOT_PAY_VOID_INVOICE',
          message: 'لا يمكن تسجيل دفعة على فاتورة ملغاة (Void)',
        });
      }
      if (invoice.status === 'refunded') {
        throw new ConflictException({
          statusCode: 409,
          errorCode: 'CANNOT_PAY_REFUNDED_INVOICE',
          message: 'لا يمكن تسجيل دفعة على فاتورة مستردة بالكامل',
        });
      }

      // 4. حساب الرصيد المتبقي بدقة PostgreSQL NUMERIC قبل التسجيل
      const paymentsSnap = await client.query<{
        status: string;
        amount: string | number;
      }>(`SELECT status::text AS status, amount FROM public.payments WHERE invoice_id = $1`, [
        invoice.id,
      ]);

      const currentBalance = calculateInvoiceBalance({
        totalAmount: Number(invoice.total_amount),
        invoiceStatus: invoice.status,
        payments: paymentsSnap.rows.map((p) => ({
          status: p.status,
          amount: Number(p.amount),
        })),
      });

      assertPaymentAmountAllowed({
        amount: dto.amount,
        remainingBalance: currentBalance.remainingBalance,
        succeeded,
        currencyCode: invoice.currency_code.trim(),
      });

      // 5. تنفيذ الدالة الذرية المنشورة في PostgreSQL
      const rpcRes = await client.query<{
        result: {
          payment_id: string;
          invoice_id: string;
          invoice_number: string;
          attempt_number: number;
          payment_tx_status: string;
          order_payment_status: string;
          total_paid: number;
        };
      }>(
        `
          SELECT public.record_payment_atomic(
            $1::uuid,
            $2::public.payment_method_type,
            $3::numeric,
            $4::boolean,
            $5::uuid,
            $6::varchar,
            $7::text
          ) AS result
        `,
        [
          targetOrderId,
          dbMethod,
          dto.amount,
          succeeded,
          actor.id,
          dto.reference?.trim() || null,
          dto.failureReason?.trim() || null,
        ],
      );

      const paymentId = rpcRes.rows[0].result.payment_id;

      // 6. مطابقة صافي الرصيد بعد أخذ أي استرجاعات جزئية سابقة بالحسبان ضمن نفس المعاملة الذرية
      const afterPaymentsSnap = await client.query<{
        status: string;
        amount: string | number;
      }>(`SELECT status::text AS status, amount FROM public.payments WHERE invoice_id = $1`, [
        invoice.id,
      ]);
      const nextBalance = calculateInvoiceBalance({
        totalAmount: Number(invoice.total_amount),
        invoiceStatus: 'issued',
        payments: afterPaymentsSnap.rows.map((p) => ({
          status: p.status,
          amount: Number(p.amount),
        })),
      });

      const nextInvoiceStatus: InvoiceDbStatus =
        nextBalance.paymentStatus === 'paid' ? 'paid' : 'issued';
      const nextOrderPayStatus =
        nextBalance.paymentStatus === 'paid'
          ? 'paid'
          : nextBalance.paymentStatus === 'partially_paid'
            ? 'partially_paid'
            : !succeeded
              ? 'failed'
              : 'unpaid';

      await client.query(
        `
          UPDATE public.invoices
             SET status = $2::public.invoice_lifecycle_status,
                 paid_at = CASE WHEN $2 = 'paid' THEN COALESCE(paid_at, clock_timestamp()) ELSE NULL END
           WHERE id = $1
        `,
        [invoice.id, nextInvoiceStatus],
      );
      await client.query(
        `UPDATE public.orders SET payment_status = $2::public.order_payment_status WHERE id = $1`,
        [targetOrderId, nextOrderPayStatus],
      );

      // 7. توثيق السجل المالي والتدقيقي للدفعة والفاتورة
      const payPayload = {
        invoiceId: invoice.id,
        invoiceNumber: invoice.invoice_number,
        orderId: targetOrderId,
        paymentId,
        paymentMethod: dto.paymentMethod,
        dbPaymentMethod: dbMethod,
        amount: dto.amount,
        succeeded,
        reference: dto.reference?.trim() || null,
        notes: dto.notes?.trim() || null,
        idempotencyKey: dto.idempotencyKey ?? null,
        remainingBalanceAfter: nextBalance.remainingBalance,
      };

      await this.recordAuditNotification(client, {
        recipientUserId: invoice.customer_id,
        actor,
        entityType: 'payment',
        entityId: paymentId,
        actionUrl: `/billing/${invoice.id}`,
        titleAr: succeeded
          ? `تسجيل دفعة مالية للفاتورة ${invoice.invoice_number}`
          : `محاولة دفع فاشلة للفاتورة ${invoice.invoice_number}`,
        messageAr: succeeded
          ? `تم استلام ${dto.amount.toFixed(2)} ${invoice.currency_code.trim()} عبر ${PAYMENT_METHOD_LABELS_AR[dto.paymentMethod]}. المتبقي: ${nextBalance.remainingBalance.toFixed(2)} ${invoice.currency_code.trim()}.`
          : `فشلت محاولة الدفع بمبلغ ${dto.amount.toFixed(2)} ${invoice.currency_code.trim()}: ${dto.failureReason?.trim() || 'تعذر إتمام العملية'}.`,
        eventType: succeeded ? 'payment_recorded' : 'payment_failed',
        extraPayload: payPayload,
      });

      await this.recordAuditNotification(client, {
        recipientUserId: invoice.customer_id,
        actor,
        entityType: 'invoice',
        entityId: invoice.id,
        actionUrl: `/billing/${invoice.id}`,
        titleAr: !succeeded
          ? `تعذر إتمام عملية الدفع للفاتورة ${invoice.invoice_number}`
          : nextInvoiceStatus === 'paid'
            ? `سداد الفاتورة ${invoice.invoice_number} بالكامل`
            : `دفعة مسجلة على الفاتورة ${invoice.invoice_number}`,
        messageAr: succeeded
          ? `سُجّلت دفعة بقيمة ${dto.amount.toFixed(2)} ${invoice.currency_code.trim()} (${PAYMENT_METHOD_LABELS_AR[dto.paymentMethod]}). الرصيد المتبقي: ${nextBalance.remainingBalance.toFixed(2)} ${invoice.currency_code.trim()}.`
          : `تعذر إتمام عملية الدفع بمبلغ ${dto.amount.toFixed(2)} ${invoice.currency_code.trim()} (${PAYMENT_METHOD_LABELS_AR[dto.paymentMethod]}): ${dto.failureReason?.trim() || 'يرجى إعادة المحاولة أو اختيار أسلوب دفع بديل'}.`,
        eventType: !succeeded
          ? 'payment_failed'
          : nextInvoiceStatus === 'paid'
            ? 'invoice_paid'
            : 'payment_recorded',
        extraPayload: payPayload,
      });

      return {
        paymentId,
        invoiceId: invoice.id,
        idempotentReplay: false,
      };
    });

    const invoiceDetail = await this.fetchInvoiceDetailWithClient(
      this.database,
      txResult.invoiceId,
      policy,
    );

    if (!invoiceDetail) {
      throw new Error('Invoice disappeared after payment recording');
    }
    const payment = invoiceDetail.payments.find(
      (p) => p.id === txResult.paymentId,
    );
    if (!payment) {
      throw new Error('Recorded payment disappeared after commit');
    }

    return {
      payment,
      invoice: invoiceDetail,
      idempotentReplay: txResult.idempotentReplay,
    };
  }

  /**
   * استرجاع مالي بسجل مستقل مرتبط بالدفعة الأصلية دون حذف أو تعديل الدفعة الأصلية أبداً.
   */
  async refundPaymentAtomic(params: {
    actor: AuthenticatedUser;
    paymentId: string;
    dto: RefundPaymentDto;
    policy: BillingPolicyConfig;
  }): Promise<RecordPaymentResultDto> {
    const { actor, paymentId, dto, policy } = params;

    const txResult = await this.database.withTransaction(async (client) => {
      const lookupRes = await client.query<{
        id: string;
        invoice_id: string;
        order_id: string;
      }>(
        `SELECT id, invoice_id, order_id FROM public.payments WHERE id = $1`,
        [paymentId],
      );
      if (!lookupRes.rows[0]) {
        throw new NotFoundException({
          statusCode: 404,
          errorCode: 'PAYMENT_NOT_FOUND',
          message: 'سجل الدفع المطلوب غير موجود',
        });
      }

      const { invoice_id: invoiceId, order_id: orderId } = lookupRes.rows[0];
      await client.query(
        `SELECT id FROM public.orders WHERE id = $1 FOR UPDATE`,
        [orderId],
      );
      const invLock = await client.query<{
        id: string;
        invoice_number: string;
        customer_id: string | null;
        total_amount: string | number;
        currency_code: string;
        status: InvoiceDbStatus;
      }>(
        `SELECT id, invoice_number, customer_id, total_amount, currency_code, status FROM public.invoices WHERE id = $1 FOR UPDATE`,
        [invoiceId],
      );
      const invoice = invLock.rows[0];

      if (dto.idempotencyKey) {
        await client.query(`SELECT pg_advisory_xact_lock(hashtext($1))`, [
          `refund_idem:${paymentId}:${dto.idempotencyKey}`,
        ]);
        const replayRes = await client.query<{ refund_id: string }>(
          `
            SELECT p.id AS refund_id
            FROM public.notifications n
            JOIN public.payments p ON p.id = n.related_entity_id
            WHERE n.related_entity_type = 'payment'
              AND n.payload ->> 'eventType' = 'payment_refunded'
              AND n.payload ->> 'originalPaymentId' = $1
              AND n.payload ->> 'idempotencyKey' = $2
            ORDER BY n.created_at DESC
            LIMIT 1
          `,
          [paymentId, dto.idempotencyKey],
        );
        if (replayRes.rows[0]) {
          return {
            refundPaymentId: replayRes.rows[0].refund_id,
            invoiceId,
            idempotentReplay: true,
          };
        }
      }

      const origLock = await client.query<{
        id: string;
        payment_method: DbPaymentMethod;
        amount: string | number;
        status: PaymentTxStatus;
      }>(
        `SELECT id, payment_method, amount, status FROM public.payments WHERE id = $1 FOR UPDATE`,
        [paymentId],
      );
      const orig = origLock.rows[0];
      if (!orig) {
        throw new NotFoundException({
          statusCode: 404,
          errorCode: 'PAYMENT_NOT_FOUND',
          message: 'سجل الدفع المطلوب غير موجود',
        });
      }
      if (orig.status !== 'succeeded') {
        throw new ConflictException({
          statusCode: 409,
          errorCode: 'PAYMENT_NOT_REFUNDABLE',
          message: 'يمكن إجراء الاسترجاع المالي فقط على الدفعات الناجحة (succeeded)',
        });
      }

      const refLink = `REFUND:${orig.id}`;
      const priorRefundsRes = await client.query<{ refunded_sum: string | number }>(
        `
          SELECT COALESCE(SUM(amount), 0.00) AS refunded_sum
          FROM public.payments
          WHERE invoice_id = $1
            AND status = 'refunded'
            AND external_reference = $2
        `,
        [invoiceId, refLink],
      );

      const origMinor = toMinorUnits(Number(orig.amount));
      const alreadyRefundedMinor = toMinorUnits(
        Number(priorRefundsRes.rows[0]?.refunded_sum ?? 0),
      );
      const refundableMinor = Math.max(0, origMinor - alreadyRefundedMinor);

      if (refundableMinor <= 0) {
        throw new ConflictException({
          statusCode: 409,
          errorCode: 'PAYMENT_ALREADY_REFUNDED',
          message:
            'تم استرجاع كامل قيمة هذه الدفعة مسبقاً ولا يمكن تكرار الاسترجاع',
        });
      }

      const refundMinor =
        dto.amount !== undefined ? toMinorUnits(dto.amount) : refundableMinor;
      if (refundMinor <= 0 || refundMinor > refundableMinor) {
        throw new ConflictException({
          statusCode: 409,
          errorCode: 'REFUND_EXCEEDS_PAYMENT_AMOUNT',
          message: `مبلغ الاسترجاع المطلوب يتجاوز الرصيد القابل للاسترجاع لهذه الدفعة (${fromMinorUnits(refundableMinor).toFixed(2)} ${invoice.currency_code.trim()})`,
        });
      }

      const nextAttemptRes = await client.query<{ next_attempt: number }>(
        `SELECT COALESCE(MAX(attempt_number), 0)::int + 1 AS next_attempt FROM public.payments WHERE invoice_id = $1`,
        [invoiceId],
      );
      const nextAttempt = Number(nextAttemptRes.rows[0]?.next_attempt ?? 1);
      const refundAmount = fromMinorUnits(refundMinor);

      // إدراج سجل استرجاع مستقل مع ربطه بالدفعة الأصلية دون أي تعديل على الدفعة الأصلية
      const insertRefund = await client.query<{ id: string }>(
        `
          INSERT INTO public.payments (
            invoice_id,
            order_id,
            processed_by,
            payment_method,
            amount,
            status,
            attempt_number,
            external_reference,
            failure_reason,
            paid_at
          ) VALUES (
            $1,
            $2,
            $3,
            $4::public.payment_method_type,
            $5::numeric(12,2),
            'refunded'::public.payment_tx_status,
            $6,
            $7,
            $8,
            clock_timestamp()
          )
          RETURNING id
        `,
        [
          invoiceId,
          orderId,
          actor.id,
          orig.payment_method,
          refundAmount,
          nextAttempt,
          refLink,
          dto.reason.trim(),
        ],
      );
      const refundPaymentId = insertRefund.rows[0].id;

      // إعادة احتساب حالة الفاتورة وحالة سداد الطلب
      const allPays = await client.query<{
        status: string;
        amount: string | number;
      }>(`SELECT status::text AS status, amount FROM public.payments WHERE invoice_id = $1`, [
        invoiceId,
      ]);

      const nextBalance = calculateInvoiceBalance({
        totalAmount: Number(invoice.total_amount),
        invoiceStatus: 'issued',
        payments: allPays.rows.map((p) => ({
          status: p.status,
          amount: Number(p.amount),
        })),
      });

      const nextInvStatus: InvoiceDbStatus =
        nextBalance.paymentStatus === 'refunded'
          ? 'refunded'
          : nextBalance.paymentStatus === 'paid'
            ? 'paid'
            : 'issued';
      const nextOrderStatus =
        nextBalance.paymentStatus === 'refunded'
          ? 'refunded'
          : nextBalance.paymentStatus === 'paid'
            ? 'paid'
            : nextBalance.paymentStatus === 'partially_paid'
              ? 'partially_paid'
              : 'unpaid';

      await client.query(
        `
          UPDATE public.invoices
             SET status = $2::public.invoice_lifecycle_status,
                 paid_at = CASE WHEN $2 = 'paid' THEN paid_at ELSE NULL END
           WHERE id = $1
        `,
        [invoiceId, nextInvStatus],
      );
      await client.query(
        `UPDATE public.orders SET payment_status = $2::public.order_payment_status WHERE id = $1`,
        [orderId, nextOrderStatus],
      );

      const origAudit = await client.query<{
        payload: { paymentMethod?: ConfigurablePaymentMethod } | null;
      }>(
        `SELECT payload FROM public.notifications WHERE related_entity_type = 'payment' AND related_entity_id = $1 ORDER BY created_at DESC LIMIT 1`,
        [orig.id],
      );
      const origMethod = resolveConfigurableMethod(
        orig.payment_method,
        origAudit.rows[0]?.payload?.paymentMethod,
      );

      const refundPayload = {
        invoiceId,
        invoiceNumber: invoice.invoice_number,
        orderId,
        originalPaymentId: orig.id,
        refundPaymentId,
        paymentMethod: origMethod,
        amount: refundAmount,
        reason: dto.reason.trim(),
        notes: `استرجاع مرتبط بالدفعة ${orig.id}: ${dto.reason.trim()}`,
        idempotencyKey: dto.idempotencyKey ?? null,
      };

      await this.recordAuditNotification(client, {
        recipientUserId: invoice.customer_id,
        actor,
        entityType: 'payment',
        entityId: refundPaymentId,
        actionUrl: `/billing/${invoiceId}`,
        titleAr: `سجل استرجاع مالي للفاتورة ${invoice.invoice_number}`,
        messageAr: `تم استرجاع ${refundAmount.toFixed(2)} ${invoice.currency_code.trim()} بواسطة ${actor.fullName}. السبب: ${dto.reason.trim()}`,
        eventType: 'payment_refunded',
        extraPayload: refundPayload,
      });

      await this.recordAuditNotification(client, {
        recipientUserId: invoice.customer_id,
        actor,
        entityType: 'invoice',
        entityId: invoiceId,
        actionUrl: `/billing/${invoiceId}`,
        titleAr: `استرجاع مالي على الفاتورة ${invoice.invoice_number}`,
        messageAr: `سُجل استرجاع مستقل بمبلغ ${refundAmount.toFixed(2)} ${invoice.currency_code.trim()} مرتبطاً بالدفعة الأصلية. السبب: ${dto.reason.trim()}`,
        eventType: 'payment_refunded',
        extraPayload: refundPayload,
      });

      return {
        refundPaymentId,
        invoiceId,
        idempotentReplay: false,
      };
    });

    const invoiceDetail = await this.fetchInvoiceDetailWithClient(
      this.database,
      txResult.invoiceId,
      policy,
    );

    if (!invoiceDetail) throw new Error('Invoice disappeared after refund');
    const refundPayment = invoiceDetail.payments.find(
      (p) => p.id === txResult.refundPaymentId,
    );
    if (!refundPayment) throw new Error('Refund row disappeared after commit');

    return {
      payment: refundPayment,
      invoice: invoiceDetail,
      idempotentReplay: txResult.idempotentReplay,
    };
  }

  async listPayments(params: {
    actor: AuthenticatedUser;
    query: ListPaymentsQueryDto;
    timeZone: string;
  }): Promise<PaginatedResult<PaymentRecordDto>> {
    const { actor, query, timeZone } = params;
    const page = query.page ?? 1;
    const pageSize = query.pageSize ?? 20;
    const offset = (page - 1) * pageSize;

    const conditions: string[] = [];
    const values: unknown[] = [];

    if (actor.role === 'customer') {
      values.push(actor.id);
      conditions.push(`o.customer_id = $${values.length}`);
    }
    if (query.invoiceId) {
      values.push(query.invoiceId);
      conditions.push(`p.invoice_id = $${values.length}::uuid`);
    }
    if (query.orderId) {
      values.push(query.orderId);
      conditions.push(`p.order_id = $${values.length}::uuid`);
    }
    if (query.status) {
      values.push(query.status);
      conditions.push(`p.status = $${values.length}::public.payment_tx_status`);
    }
    if (query.paymentMethod) {
      const dbMethod = mapMethodToDbEnum(query.paymentMethod);
      values.push(query.paymentMethod, dbMethod);
      conditions.push(
        `(COALESCE(aud.payload ->> 'paymentMethod', p.payment_method::text) = $${values.length - 1} OR ($${values.length - 1} = $${values.length} AND aud.payload ->> 'paymentMethod' IS NULL AND p.payment_method = $${values.length}::public.payment_method_type))`,
      );
    }
    if (query.fromDate) {
      const bounds = getRestaurantDayBoundsUtc(query.fromDate, timeZone);
      values.push(bounds.startIso);
      conditions.push(`p.created_at >= $${values.length}::timestamptz`);
    }
    if (query.toDate) {
      const bounds = getRestaurantDayBoundsUtc(query.toDate, timeZone);
      values.push(bounds.endExclusiveIso);
      conditions.push(`p.created_at < $${values.length}::timestamptz`);
    }
    if (query.search && query.search.trim() !== '') {
      values.push(`%${query.search.trim()}%`);
      const p = `$${values.length}`;
      conditions.push(
        `(inv.invoice_number ILIKE ${p} OR o.order_number ILIKE ${p} OR COALESCE(p.external_reference, '') ILIKE ${p})`,
      );
    }

    const whereClause =
      conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
    const countVals = [...values];
    values.push(pageSize, offset);

    const [countRes, rowsRes] = await Promise.all([
      this.database.query<{ total: number }>(
        `
          SELECT COUNT(*)::int AS total
          FROM public.payments p
          JOIN public.invoices inv ON inv.id = p.invoice_id
          JOIN public.orders o ON o.id = p.order_id
          LEFT JOIN LATERAL (
            SELECT n.payload
            FROM public.notifications n
            WHERE n.related_entity_type = 'payment'
              AND n.related_entity_id = p.id
            ORDER BY n.created_at DESC
            LIMIT 1
          ) aud ON true
          ${whereClause}
        `,
        countVals,
      ),
      this.database.query<PaymentJoinRow>(
        `
          ${PAYMENT_SELECT_SQL}
          ${whereClause}
          ORDER BY p.created_at DESC, p.attempt_number DESC, p.id DESC
          LIMIT $${values.length - 1} OFFSET $${values.length}
        `,
        values,
      ),
    ]);

    const total = Number(countRes.rows[0]?.total ?? 0);
    return {
      items: mapPaymentRows(rowsRes.rows),
      total,
      page,
      pageSize,
      totalPages: Math.max(1, Math.ceil(total / pageSize)),
    };
  }

  async getPaymentDetail(params: {
    actor: AuthenticatedUser;
    paymentId: string;
  }): Promise<PaymentRecordDto | null> {
    const rowRes = await this.database.query<PaymentJoinRow>(
      `${PAYMENT_SELECT_SQL} WHERE p.id = $1 LIMIT 1`,
      [params.paymentId],
    );
    const row = rowRes.rows[0];
    if (!row) return null;

    if (
      params.actor.role === 'customer' &&
      row.order_customer_id !== params.actor.id
    ) {
      throw new ForbiddenException({
        statusCode: 403,
        errorCode: 'BILLING_ACCESS_DENIED',
        message: 'لا تملك صلاحية الاطلاع على دفعة مالية لا تخص حسابك',
      });
    }

    // نجلب دفعات نفس الفاتورة لحساب المبلغ المسترد والمتبقي بدقة لهذه الدفعة
    const invPaymentsRes = await this.database.query<PaymentJoinRow>(
      `${PAYMENT_SELECT_SQL} WHERE p.invoice_id = $1`,
      [row.invoice_id],
    );
    const mapped = mapPaymentRows(invPaymentsRes.rows);
    return mapped.find((p) => p.id === params.paymentId) ?? null;
  }

  async getInvoiceBalance(params: {
    actor: AuthenticatedUser;
    invoiceId: string;
  }): Promise<InvoiceBalanceDto | null> {
    const res = await this.database.query<InvoiceJoinRow>(
      `${INVOICE_SUMMARY_SELECT_SQL} WHERE inv.id = $1 LIMIT 1`,
      [params.invoiceId],
    );
    const row = res.rows[0];
    if (!row) return null;

    if (
      params.actor.role === 'customer' &&
      row.customer_id !== params.actor.id
    ) {
      throw new ForbiddenException({
        statusCode: 403,
        errorCode: 'BILLING_ACCESS_DENIED',
        message: 'لا تملك صلاحية الاطلاع على رصيد فاتورة لا تخص حسابك',
      });
    }

    const summary = mapInvoiceSummary(row);
    return {
      invoiceId: summary.id,
      invoiceNumber: summary.invoiceNumber,
      orderId: summary.orderId,
      currencyCode: summary.currencyCode,
      totalAmount: summary.totalAmount,
      grossPaidAmount: summary.grossPaidAmount,
      refundedAmount: summary.refundedAmount,
      netPaidAmount: summary.netPaidAmount,
      remainingBalance: summary.remainingBalance,
      invoiceStatus: summary.invoiceStatus,
      invoiceStatusLabelAr: summary.invoiceStatusLabelAr,
      paymentStatus: summary.paymentStatus,
      paymentStatusLabelAr: summary.paymentStatusLabelAr,
    };
  }

  async getBillingSummaryKpis(params: {
    currencyCode: string;
  }): Promise<BillingSummaryKpisDto> {
    const [invAggRes, methodAggRes] = await Promise.all([
      this.database.query<{
        total_invoices: number;
        paid_invoices: number;
        partially_paid_invoices: number;
        unpaid_invoices: number;
        voided_invoices: number;
        refunded_invoices: number;
        total_billed: string | number;
        total_gross_collected: string | number;
        total_refunded: string | number;
        total_outstanding: string | number;
      }>(`
        WITH inv_balances AS (
          SELECT
            inv.id,
            inv.status,
            inv.total_amount,
            COALESCE(SUM(CASE WHEN p.status = 'succeeded' THEN p.amount ELSE 0 END), 0.00)::numeric(12,2) AS gross_paid,
            COALESCE(SUM(CASE WHEN p.status = 'refunded' THEN p.amount ELSE 0 END), 0.00)::numeric(12,2) AS refunded_sum
          FROM public.invoices inv
          LEFT JOIN public.payments p ON p.invoice_id = inv.id
          GROUP BY inv.id
        )
        SELECT
          COUNT(*)::int AS total_invoices,
          COUNT(*) FILTER (
            WHERE status NOT IN ('void', 'refunded') AND (gross_paid - refunded_sum) >= total_amount
          )::int AS paid_invoices,
          COUNT(*) FILTER (
            WHERE status NOT IN ('void', 'refunded')
              AND (gross_paid - refunded_sum) > 0
              AND (gross_paid - refunded_sum) < total_amount
          )::int AS partially_paid_invoices,
          COUNT(*) FILTER (
            WHERE status NOT IN ('void', 'refunded')
              AND (gross_paid - refunded_sum) <= 0
              AND total_amount > 0
          )::int AS unpaid_invoices,
          COUNT(*) FILTER (WHERE status = 'void')::int AS voided_invoices,
          COUNT(*) FILTER (WHERE status = 'refunded')::int AS refunded_invoices,
          COALESCE(SUM(CASE WHEN status <> 'void' THEN total_amount ELSE 0 END), 0.00)::numeric(14,2) AS total_billed,
          COALESCE(SUM(gross_paid), 0.00)::numeric(14,2) AS total_gross_collected,
          COALESCE(SUM(refunded_sum), 0.00)::numeric(14,2) AS total_refunded,
          COALESCE(SUM(
            CASE
              WHEN status IN ('void', 'refunded') THEN 0
              ELSE GREATEST(0, total_amount - GREATEST(0, gross_paid - refunded_sum))
            END
          ), 0.00)::numeric(14,2) AS total_outstanding
        FROM inv_balances
      `),
      this.database.query<{
        method_key: string;
        cnt: number;
        total_amount: string | number;
      }>(`
        SELECT
          COALESCE(aud.payload ->> 'paymentMethod', p.payment_method::text) AS method_key,
          COUNT(*)::int AS cnt,
          COALESCE(SUM(p.amount), 0.00)::numeric(14,2) AS total_amount
        FROM public.payments p
        LEFT JOIN LATERAL (
          SELECT n.payload
          FROM public.notifications n
          WHERE n.related_entity_type = 'payment'
            AND n.related_entity_id = p.id
          ORDER BY n.created_at DESC
          LIMIT 1
        ) aud ON true
        WHERE p.status = 'succeeded'
        GROUP BY 1
        ORDER BY total_amount DESC
      `),
    ]);

    const r = invAggRes.rows[0];
    const grossCollected = Number(r?.total_gross_collected ?? 0);
    const totalRefunded = Number(r?.total_refunded ?? 0);
    const netCollected = fromMinorUnits(
      Math.max(0, toMinorUnits(grossCollected) - toMinorUnits(totalRefunded)),
    );

    const paymentMethodBreakdown = methodAggRes.rows.map((m) => {
      const code: ConfigurablePaymentMethod = (
        PAYMENT_METHODS as readonly string[]
      ).includes(m.method_key)
        ? (m.method_key as ConfigurablePaymentMethod)
        : 'other';
      return {
        method: code,
        labelAr: PAYMENT_METHOD_LABELS_AR[code],
        paymentsCount: Number(m.cnt),
        totalAmount: Number(m.total_amount),
      };
    });

    return {
      currencyCode: params.currencyCode,
      totalInvoicesCount: Number(r?.total_invoices ?? 0),
      paidInvoicesCount: Number(r?.paid_invoices ?? 0),
      partiallyPaidInvoicesCount: Number(r?.partially_paid_invoices ?? 0),
      unpaidInvoicesCount: Number(r?.unpaid_invoices ?? 0),
      voidedInvoicesCount: Number(r?.voided_invoices ?? 0),
      refundedInvoicesCount: Number(r?.refunded_invoices ?? 0),
      totalBilledAmount: Number(r?.total_billed ?? 0),
      totalGrossCollectedAmount: grossCollected,
      totalRefundedAmount: totalRefunded,
      netCollectedAmount: netCollected,
      totalOutstandingBalance: Number(r?.total_outstanding ?? 0),
      paymentMethodBreakdown,
    };
  }

  async findOrderForBillRequest(orderId: string): Promise<{
    id: string;
    orderNumber: string;
    customerId: string | null;
    orderStatus: string;
    tableLabel: string | null;
  } | null> {
    const res = await this.database.query<{
      id: string;
      order_number: string;
      customer_id: string | null;
      order_status: string;
      table_label: string | null;
    }>(
      `
        SELECT
          o.id,
          o.order_number,
          o.customer_id,
          o.order_status::text AS order_status,
          rt.label AS table_label
        FROM public.orders o
        LEFT JOIN public.restaurant_tables rt ON rt.id = o.table_id
        WHERE o.id = $1
      `,
      [orderId],
    );
    const r = res.rows[0];
    if (!r) return null;
    return {
      id: r.id,
      orderNumber: r.order_number,
      customerId: r.customer_id ?? null,
      orderStatus: r.order_status,
      tableLabel: r.table_label ?? null,
    };
  }
}
