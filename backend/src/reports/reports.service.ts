import { randomUUID } from 'node:crypto';
import {
  BadRequestException,
  ForbiddenException,
  Injectable,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { AnalyticsService } from '../analytics/analytics.service.js';
import type { AuthenticatedUser } from '../auth/auth.types.js';
import { AutomationService } from '../automation/automation.service.js';
import type { AppConfig } from '../config/configuration.js';
import { DatabaseService } from '../database/database.module.js';
import { ReportExportGenerator } from './report-export.generator.js';
import {
  isValidReportKind,
  type ExportReportQueryDto,
  type GenerateReportQueryDto,
} from './reports.schemas.js';
import {
  REPORT_CATALOG,
  type GeneratedReportDocumentDto,
  type ReportAuditHistoryItemDto,
  type ReportKind,
} from './reports.types.js';

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

@Injectable()
export class ReportsService {
  constructor(
    private readonly analytics: AnalyticsService,
    private readonly automation: AutomationService,
    private readonly database: DatabaseService,
    private readonly exporter: ReportExportGenerator,
    private readonly config: ConfigService<AppConfig, true>,
  ) {}

  private assertReportAccess(actor: AuthenticatedUser, rawKind: string): ReportKind {
    if (!isValidReportKind(rawKind)) {
      throw new BadRequestException({
        statusCode: 400,
        errorCode: 'INVALID_REPORT_KIND',
        message: 'نوع التقرير المطلوب غير مدعوم',
      });
    }
    const meta = REPORT_CATALOG[rawKind];
    if (
      !(meta.allowedRoles as readonly string[]).includes(actor.role)
    ) {
      throw new ForbiddenException({
        statusCode: 403,
        errorCode: 'REPORT_ACCESS_DENIED',
        message: 'لا تملك الصلاحية المطلوبة للوصول إلى هذا التقرير',
      });
    }
    return rawKind;
  }

  getCatalog(actor: AuthenticatedUser) {
    return Object.entries(REPORT_CATALOG)
      .filter(([, meta]) =>
        (meta.allowedRoles as readonly string[]).includes(actor.role),
      )
      .map(([kind, meta]) => ({
        kind: kind as ReportKind,
        titleAr: meta.titleAr,
        descriptionAr: meta.descriptionAr,
        dbCategory: meta.dbCategory,
      }));
  }

  private getMetaHeader() {
    return {
      restaurantNameAr: this.config.get('restaurant.nameAr', { infer: true }),
      restaurantNameEn: this.config.get('restaurant.nameEn', { infer: true }),
      timeZone: this.config.get('restaurant.timezone', { infer: true }),
      currencyCode: this.config.get('billing.currencyCode', { infer: true }),
    };
  }

  async generateReport(
    actor: AuthenticatedUser,
    rawKind: string,
    query: GenerateReportQueryDto,
  ): Promise<GeneratedReportDocumentDto> {
    const kind = this.assertReportAccess(actor, rawKind);
    const meta = REPORT_CATALOG[kind];
    const hdr = this.getMetaHeader();
    const range = this.analytics.resolveRange({
      startDate: query.startDate,
      endDate: query.endDate,
      granularity: 'day',
    });
    const base = {
      reportKind: kind,
      titleAr: meta.titleAr,
      dbCategory: meta.dbCategory,
      referenceId: randomUUID(),
      generatedAt: new Date().toISOString(),
      restaurantNameAr: hdr.restaurantNameAr,
      restaurantNameEn: hdr.restaurantNameEn,
      timeZone: hdr.timeZone,
      currencyCode: hdr.currencyCode,
      periodStart: range.startDate,
      periodEnd: range.endDate,
    };

    if (kind === 'sales') {
      const sales = await this.analytics.getSalesAnalytics({
        startDate: range.startDate,
        endDate: range.endDate,
        granularity: 'day',
      });
      return {
        ...base,
        kpis: [
          {
            labelAr: 'إجمالي مبيعات الطلبات',
            value: `${sales.totals.grossOrderSales.toFixed(2)} ${hdr.currencyCode}`,
          },
          {
            labelAr: 'عدد الطلبات غير الملغاة',
            value: String(sales.totals.nonCancelledOrdersCount),
          },
          {
            labelAr: 'متوسط قيمة الطلب',
            value: `${sales.totals.averageOrderValue.toFixed(2)} ${hdr.currencyCode}`,
          },
        ],
        sections: [
          {
            titleAr: 'المبيعات اليومية',
            columns: [
              { key: 'bucket', labelAr: 'التاريخ' },
              { key: 'ordersCount', labelAr: 'عدد الطلبات', isNumber: true },
              { key: 'completedOrdersCount', labelAr: 'المكتملة', isNumber: true },
              { key: 'cancelledOrdersCount', labelAr: 'الملغاة', isNumber: true },
              { key: 'grossOrderSales', labelAr: 'إجمالي المبيعات', isCurrency: true },
              { key: 'averageOrderValue', labelAr: 'متوسط الطلب', isCurrency: true },
            ],
            rows: sales.trends.map((t) => ({ ...t })),
            totalsRow: {
              bucket: 'الإجمالي',
              ordersCount: sales.totals.ordersCount,
              completedOrdersCount: sales.totals.completedOrdersCount,
              cancelledOrdersCount: sales.totals.cancelledOrdersCount,
              grossOrderSales: sales.totals.grossOrderSales,
              averageOrderValue: sales.totals.averageOrderValue,
            },
          },
          {
            titleAr: 'المبيعات حسب الفئة',
            columns: [
              { key: 'categoryNameAr', labelAr: 'الفئة' },
              { key: 'itemsSold', labelAr: 'الوحدات المباعة', isNumber: true },
              { key: 'grossSales', labelAr: 'المبيعات', isCurrency: true },
              { key: 'sharePct', labelAr: 'الحصة %', isNumber: true },
            ],
            rows: sales.salesByCategory.map((c) => ({ ...c })),
          },
        ],
        notesAr: [sales.accountingNoteAr],
      };
    }

    if (kind === 'profitability') {
      const menuPerf = await this.analytics.getMenuPerformance({
        startDate: range.startDate,
        endDate: range.endDate,
        granularity: 'day',
      });
      const totalSales = round2(
        menuPerf.allItems.reduce((a, b) => a + b.grossSales, 0),
      );
      const totalContrib = round2(
        menuPerf.allItems.reduce(
          (a, b) => a + (b.totalMenuContribution ?? 0),
          0,
        ),
      );
      const coveredRecipes = menuPerf.allItems.filter((i) => i.hasRecipe).length;

      return {
        ...base,
        kpis: [
          {
            labelAr: 'إجمالي مبيعات الأصناف',
            value: `${totalSales.toFixed(2)} ${hdr.currencyCode}`,
          },
          {
            labelAr: 'إجمالي هامش المساهمة (BOM)',
            value: `${totalContrib.toFixed(2)} ${hdr.currencyCode}`,
          },
          {
            labelAr: 'الأصناف المغطاة بوصفات',
            value: `${coveredRecipes} / ${menuPerf.allItems.length}`,
          },
        ],
        sections: [
          {
            titleAr: 'ربحية الأصناف وتكلفة الوصفات (BOM)',
            columns: [
              { key: 'nameAr', labelAr: 'الصنف' },
              { key: 'quantitySold', labelAr: 'الكمية', isNumber: true },
              { key: 'price', labelAr: 'السعر', isCurrency: true },
              { key: 'recipeCost', labelAr: 'تكلفة الوصفة', isCurrency: true },
              { key: 'grossMarginPct', labelAr: 'الهامش %', isNumber: true },
              {
                key: 'totalMenuContribution',
                labelAr: 'إجمالي المساهمة',
                isCurrency: true,
              },
            ],
            rows: menuPerf.allItems.map((i) => ({
              nameAr: i.nameAr,
              quantitySold: i.quantitySold,
              price: i.price,
              recipeCost: i.recipeCost,
              grossMarginPct: i.grossMarginPct,
              totalMenuContribution: i.totalMenuContribution,
            })),
            totalsRow: {
              nameAr: 'الإجمالي',
              quantitySold: menuPerf.allItems.reduce(
                (a, b) => a + b.quantitySold,
                0,
              ),
              price: null,
              recipeCost: null,
              grossMarginPct: null,
              totalMenuContribution: totalContrib,
            },
          },
        ],
        notesAr: [menuPerf.accountingDisclaimerAr],
      };
    }

    if (kind === 'inventory_consumption') {
      const inv = await this.analytics.getInventoryAnalytics({
        startDate: range.startDate,
        endDate: range.endDate,
        granularity: 'day',
      });
      return {
        ...base,
        kpis: [
          {
            labelAr: 'قيمة المخزون الحالية',
            value: `${inv.summary.totalCurrentValuation.toFixed(2)} ${hdr.currencyCode}`,
          },
          {
            labelAr: 'تكلفة الاستهلاك للفترة',
            value: `${inv.summary.totalConsumedCost.toFixed(2)} ${hdr.currencyCode}`,
          },
          {
            labelAr: 'مواد منخفضة / حرجة / نافدة',
            value: String(
              inv.summary.lowStockCount +
                inv.summary.criticalStockCount +
                inv.summary.outOfStockCount,
            ),
          },
        ],
        sections: [
          {
            titleAr: 'تفاصيل استهلاك المكونات ومعدل الدوران',
            columns: [
              { key: 'nameAr', labelAr: 'المكون' },
              { key: 'unit', labelAr: 'الوحدة' },
              { key: 'consumedQty', labelAr: 'المستهلك', isNumber: true },
              {
                key: 'consumedCostEstimate',
                labelAr: 'تكلفة الاستهلاك',
                isCurrency: true,
              },
              { key: 'currentAvailableQty', labelAr: 'المتاح حالياً', isNumber: true },
              { key: 'turnoverRatio', labelAr: 'معدل الدوران', isNumber: true },
            ],
            rows: inv.consumptionByIngredient.map((c) => ({ ...c })),
            totalsRow: {
              nameAr: 'الإجمالي',
              unit: '',
              consumedQty: null,
              consumedCostEstimate: inv.summary.totalConsumedCost,
              currentAvailableQty: null,
              turnoverRatio: null,
            },
          },
        ],
        notesAr: [
          inv.summary.valuationComplete
            ? 'جميع المكونات النشطة تحتوي على تكلفة وحدة معرّفة.'
            : `تنبيه دقة: ${inv.summary.ingredientsWithCostCount} من أصل ${inv.summary.activeIngredientsCount} مكوناً نشطاً تحتوي على تكلفة وحدة (> 0).`,
        ],
      };
    }

    if (kind === 'waste') {
      const inv = await this.analytics.getInventoryAnalytics({
        startDate: range.startDate,
        endDate: range.endDate,
        granularity: 'day',
      });
      const wastedIngredients = inv.consumptionByIngredient.filter(
        (c) => c.wasteQty > 0,
      );
      return {
        ...base,
        kpis: [
          {
            labelAr: 'إجمالي تكلفة الهدر',
            value: `${inv.summary.totalWasteCost.toFixed(2)} ${hdr.currencyCode}`,
          },
          {
            labelAr: 'نسبة الهدر إلى الاستهلاك',
            value:
              inv.summary.wasteToConsumptionRatioPct !== null
                ? `${inv.summary.wasteToConsumptionRatioPct}%`
                : 'غير متوفر',
          },
          {
            labelAr: 'عدد المكونات المتأثرة',
            value: String(wastedIngredients.length),
          },
        ],
        sections: [
          {
            titleAr: 'الهدر حسب المكون',
            columns: [
              { key: 'nameAr', labelAr: 'المكون' },
              { key: 'unit', labelAr: 'الوحدة' },
              { key: 'wasteQty', labelAr: 'كمية الهدر', isNumber: true },
              { key: 'wasteCostEstimate', labelAr: 'تكلفة الهدر', isCurrency: true },
              { key: 'consumedQty', labelAr: 'الاستهلاك الفعلي', isNumber: true },
            ],
            rows: wastedIngredients.map((c) => ({ ...c })),
            totalsRow: {
              nameAr: 'الإجمالي',
              unit: '',
              wasteQty: null,
              wasteCostEstimate: inv.summary.totalWasteCost,
              consumedQty: null,
            },
          },
          {
            titleAr: 'التوزيع اليومي للهدر',
            columns: [
              { key: 'date', labelAr: 'التاريخ' },
              { key: 'wasteEventsCount', labelAr: 'عدد الحركات', isNumber: true },
              { key: 'wasteCost', labelAr: 'تكلفة الهدر', isCurrency: true },
            ],
            rows: inv.wasteTrends.map((w) => ({ ...w })),
          },
        ],
        notesAr: [
          'تُحسب تكاليف الهدر من حركات inventory_transactions ذات النوع waste باستخدام لقطة التكلفة التاريخية unit_cost_snapshot.',
        ],
      };
    }

    if (kind === 'reservations') {
      const resv = await this.analytics.getReservationsAnalytics({
        startDate: range.startDate,
        endDate: range.endDate,
        granularity: 'day',
      });
      return {
        ...base,
        kpis: [
          {
            labelAr: 'إجمالي الحجوزات',
            value: String(resv.summary.totalReservations),
          },
          {
            labelAr: 'نسبة الإلغاء / عدم الحضور',
            value: `${resv.summary.cancellationRatePct}% / ${resv.summary.noShowRatePct}%`,
          },
          {
            labelAr: 'معدل إشغال الطاولات',
            value: `${resv.summary.tableUtilizationPct}%`,
          },
        ],
        sections: [
          {
            titleAr: 'ملخص الحجوزات اليومي',
            columns: [
              { key: 'date', labelAr: 'التاريخ' },
              { key: 'totalCount', labelAr: 'الإجمالي', isNumber: true },
              {
                key: 'seatedOrCompletedCount',
                labelAr: 'حضر / مكتمل',
                isNumber: true,
              },
              { key: 'cancelledCount', labelAr: 'ملغى', isNumber: true },
              { key: 'noShowCount', labelAr: 'عدم حضور', isNumber: true },
              { key: 'totalGuests', labelAr: 'إجمالي الضيوف', isNumber: true },
            ],
            rows: resv.byDay.map((d) => ({ ...d })),
            totalsRow: {
              date: 'الإجمالي',
              totalCount: resv.summary.totalReservations,
              seatedOrCompletedCount: resv.summary.seatedOrCompletedCount,
              cancelledCount: resv.summary.cancelledCount,
              noShowCount: resv.summary.noShowCount,
              totalGuests: resv.byDay.reduce((a, b) => a + b.totalGuests, 0),
            },
          },
        ],
        notesAr: [
          `قائمة الانتظار: ${resv.waitlist.totalEntries} طلب، تم إجلاس ${resv.waitlist.seatedCount} (نسبة التحويل ${resv.waitlist.conversionRatePct}%) بمتوسط انتظار تقديري ${resv.waitlist.averageEstimatedWaitMinutes} دقيقة.`,
        ],
      };
    }

    if (kind === 'orders_performance') {
      const res = await this.database.query<{
        order_status: string;
        cnt: number;
        avg_est_min: string | number;
        avg_act_min: string | number;
        sla_breached_cnt: number;
        total_amount: string | number;
      }>(
        `
          SELECT
            order_status::text AS order_status,
            COUNT(*)::int AS cnt,
            COALESCE(AVG(estimated_prep_minutes), 0)::numeric(8,2) AS avg_est_min,
            COALESCE(AVG(COALESCE(actual_prep_minutes, CASE WHEN ready_at IS NOT NULL AND prep_started_at IS NOT NULL THEN EXTRACT(EPOCH FROM (ready_at - prep_started_at)) / 60.0 END)), 0)::numeric(8,2) AS avg_act_min,
            COUNT(*) FILTER (WHERE sla_breached_at IS NOT NULL)::int AS sla_breached_cnt,
            COALESCE(SUM(total_amount), 0)::numeric(14,2) AS total_amount
          FROM public.orders
          WHERE placed_at >= $1::timestamptz AND placed_at < $2::timestamptz
          GROUP BY order_status
          ORDER BY cnt DESC
        `,
        [range.startIso, range.endExclusiveIso],
      );

      const totalOrders = res.rows.reduce((a, r) => a + Number(r.cnt), 0);
      const totalBreaches = res.rows.reduce(
        (a, r) => a + Number(r.sla_breached_cnt),
        0,
      );
      const totalSales = round2(
        res.rows.reduce(
          (a, r) =>
            a + (r.order_status !== 'cancelled' ? Number(r.total_amount) : 0),
          0,
        ),
      );

      return {
        ...base,
        kpis: [
          { labelAr: 'إجمالي الطلبات', value: String(totalOrders) },
          { labelAr: 'تجاوزات SLA المسجلة', value: String(totalBreaches) },
          {
            labelAr: 'قيمة الطلبات غير الملغاة',
            value: `${totalSales.toFixed(2)} ${hdr.currencyCode}`,
          },
        ],
        sections: [
          {
            titleAr: 'توزيع الطلبات وأداء التحضير حسب الحالة',
            columns: [
              { key: 'orderStatus', labelAr: 'حالة الطلب' },
              { key: 'count', labelAr: 'العدد', isNumber: true },
              { key: 'avgEstimatedMin', labelAr: 'متوسط المقدر (د)', isNumber: true },
              { key: 'avgActualMin', labelAr: 'متوسط الفعلي (د)', isNumber: true },
              { key: 'slaBreachedCount', labelAr: 'تجاوز SLA', isNumber: true },
              { key: 'totalAmount', labelAr: 'القيمة', isCurrency: true },
            ],
            rows: res.rows.map((r) => ({
              orderStatus: r.order_status,
              count: Number(r.cnt),
              avgEstimatedMin: Number(r.avg_est_min),
              avgActualMin: Number(r.avg_act_min),
              slaBreachedCount: Number(r.sla_breached_cnt),
              totalAmount: Number(r.total_amount),
            })),
            totalsRow: {
              orderStatus: 'الإجمالي',
              count: totalOrders,
              avgEstimatedMin: null,
              avgActualMin: null,
              slaBreachedCount: totalBreaches,
              totalAmount: totalSales,
            },
          },
        ],
        notesAr: [
          'أزمنة التحضير الفعلية تُحتسب من الطوابع الزمنية المسجلة على الخادم (prep_started_at إلى ready_at).',
        ],
      };
    }

    if (kind === 'staff_schedule') {
      const res = await this.database.query<{
        employee_code: string;
        full_name: string;
        department: string;
        shifts_cnt: number;
        cancelled_cnt: number;
        scheduled_hours: string | number;
        max_weekly_hours: string | number;
      }>(
        `
          SELECT
            e.employee_code,
            u.full_name,
            e.department::text AS department,
            COUNT(s.id) FILTER (WHERE s.status <> 'cancelled')::int AS shifts_cnt,
            COUNT(s.id) FILTER (WHERE s.status = 'cancelled')::int AS cancelled_cnt,
            COALESCE(SUM(CASE WHEN s.status <> 'cancelled' THEN EXTRACT(EPOCH FROM (s.end_at - s.start_at)) / 3600.0 ELSE 0 END), 0)::numeric(10,2) AS scheduled_hours,
            e.max_weekly_hours
          FROM public.employees e
          JOIN public.users u ON u.id = e.user_id
          LEFT JOIN public.shifts s
            ON s.employee_id = e.id
           AND s.shift_date >= $1::date
           AND s.shift_date <= $2::date
          GROUP BY e.id, u.full_name
          ORDER BY scheduled_hours DESC, u.full_name ASC
        `,
        [range.startDate, range.endDate],
      );

      const totalShifts = res.rows.reduce((a, r) => a + Number(r.shifts_cnt), 0);
      const totalHours = round2(
        res.rows.reduce((a, r) => a + Number(r.scheduled_hours), 0),
      );

      return {
        ...base,
        kpis: [
          { labelAr: 'عدد الموظفين المدرجين', value: String(res.rows.length) },
          { labelAr: 'إجمالي الورديات الفعالة', value: String(totalShifts) },
          { labelAr: 'إجمالي الساعات المجدولة', value: `${totalHours} ساعة` },
        ],
        sections: [
          {
            titleAr: 'ساعات وورديات الموظفين خلال الفترة',
            columns: [
              { key: 'employeeCode', labelAr: 'الرمز الوظيفي' },
              { key: 'fullName', labelAr: 'اسم الموظف' },
              { key: 'department', labelAr: 'القسم' },
              { key: 'shiftsCount', labelAr: 'الورديات', isNumber: true },
              { key: 'cancelledCount', labelAr: 'الملغاة', isNumber: true },
              { key: 'scheduledHours', labelAr: 'الساعات المجدولة', isNumber: true },
            ],
            rows: res.rows.map((r) => ({
              employeeCode: r.employee_code,
              fullName: r.full_name,
              department: r.department,
              shiftsCount: Number(r.shifts_cnt),
              cancelledCount: Number(r.cancelled_cnt),
              scheduledHours: Number(r.scheduled_hours),
            })),
            totalsRow: {
              employeeCode: 'الإجمالي',
              fullName: '',
              department: '',
              shiftsCount: totalShifts,
              cancelledCount: res.rows.reduce(
                (a, r) => a + Number(r.cancelled_cnt),
                0,
              ),
              scheduledHours: totalHours,
            },
          },
        ],
        notesAr: [
          'يشمل التقرير جميع الورديات غير الملغاة المسجلة في جدول shifts ضمن الفترة المحددة.',
        ],
      };
    }

    if (kind === 'payments') {
      const bil = await this.analytics.getBillingAnalytics({
        startDate: range.startDate,
        endDate: range.endDate,
        granularity: 'day',
      });
      return {
        ...base,
        kpis: [
          {
            labelAr: 'إجمالي المفوتر',
            value: `${bil.summary.totalInvoicedAmount.toFixed(2)} ${hdr.currencyCode}`,
          },
          {
            labelAr: 'صافي النقد المقبوض',
            value: `${bil.summary.netCollectedCashflow.toFixed(2)} ${hdr.currencyCode}`,
          },
          {
            labelAr: 'الأرصدة غير المسددة',
            value: `${bil.summary.outstandingBalance.toFixed(2)} ${hdr.currencyCode}`,
          },
        ],
        sections: [
          {
            titleAr: 'توزيع المدفوعات حسب وسيلة الدفع',
            columns: [
              { key: 'labelAr', labelAr: 'وسيلة الدفع' },
              { key: 'paymentsCount', labelAr: 'عدد العمليات', isNumber: true },
              { key: 'totalAmount', labelAr: 'المبلغ المقبوض', isCurrency: true },
              { key: 'sharePct', labelAr: 'النسبة %', isNumber: true },
            ],
            rows: bil.paymentMethods.map((m) => ({ ...m })),
            totalsRow: {
              labelAr: 'الإجمالي المقبوض',
              paymentsCount: bil.paymentMethods.reduce(
                (a, b) => a + b.paymentsCount,
                0,
              ),
              totalAmount: bil.summary.totalGrossCollectedCash,
              sharePct: bil.paymentMethods.length > 0 ? 100 : 0,
            },
          },
          {
            titleAr: 'المفوتر مقابل المقبوض اليومي',
            columns: [
              { key: 'date', labelAr: 'التاريخ' },
              { key: 'invoicedAmount', labelAr: 'المفوتر', isCurrency: true },
              {
                key: 'netCollectedAmount',
                labelAr: 'صافي المقبوض',
                isCurrency: true,
              },
            ],
            rows: bil.dailyCashflowVsInvoiced.map((d) => ({ ...d })),
          },
        ],
        notesAr: [
          bil.accountingNoteAr,
          `إجمالي الاسترجاعات خلال الفترة: ${bil.summary.totalRefundedAmount.toFixed(2)} ${hdr.currencyCode}.`,
        ],
      };
    }

    if (kind === 'forecast') {
      const horizonDays = query.horizonDays ?? 7;
      const [demand, ingredients] = await Promise.all([
        this.analytics.getDemandForecast(actor, {
          horizonDays,
          lookbackDays: 60,
        }),
        this.analytics.getIngredientDemandForecast(actor, {
          horizonDays,
          lookbackDays: 60,
        }),
      ]);

      return {
        ...base,
        kpis: [
          {
            labelAr: 'كفاية البيانات التاريخية',
            value:
              demand.dataSufficiency === 'sufficient'
                ? 'كافية'
                : demand.dataSufficiency === 'limited'
                  ? 'محدودة'
                  : 'غير كافية',
          },
          {
            labelAr: `توقع المبيعات (${horizonDays} أيام)`,
            value:
              demand.salesForecast.totalForecastValue !== null
                ? `${demand.salesForecast.totalForecastValue.toFixed(2)} ${hdr.currencyCode}`
                : 'غير متاح (نقص بيانات)',
          },
          {
            labelAr: 'مكونات ذات خطر نقص مرتفع/حرج',
            value: String(
              ingredients.recommendations.filter(
                (r) => r.shortageRisk === 'critical' || r.shortageRisk === 'high',
              ).length,
            ),
          },
        ],
        sections: [
          {
            titleAr: `التوقعات اليومية للطلب (${demand.modelLabelAr})`,
            columns: [
              { key: 'date', labelAr: 'التاريخ' },
              { key: 'dayLabelAr', labelAr: 'اليوم' },
              { key: 'forecastValue', labelAr: 'توقع المبيعات', isCurrency: true },
              { key: 'lowerBound', labelAr: 'الحد الأدنى', isCurrency: true },
              { key: 'upperBound', labelAr: 'الحد الأعلى', isCurrency: true },
            ],
            rows: demand.salesForecast.points.map((p) => ({ ...p })),
          },
          {
            titleAr: 'توقعات استهلاك المكونات والتوصيات الاسترشادية (BOM)',
            columns: [
              { key: 'nameAr', labelAr: 'المكون' },
              { key: 'unit', labelAr: 'الوحدة' },
              { key: 'currentAvailableQty', labelAr: 'المتاح حالياً', isNumber: true },
              {
                key: 'projectedConsumptionQty',
                labelAr: 'الاستهلاك المتوقع',
                isNumber: true,
              },
              {
                key: 'recommendedOrderQty',
                labelAr: 'الكمية المقترحة',
                isNumber: true,
              },
              { key: 'shortageRisk', labelAr: 'مستوى الخطر' },
            ],
            rows: ingredients.recommendations.slice(0, 30).map((r) => ({
              nameAr: r.nameAr,
              unit: r.unit,
              currentAvailableQty: r.currentAvailableQty,
              projectedConsumptionQty: r.projectedConsumptionQty,
              recommendedOrderQty: r.recommendedOrderQty,
              shortageRisk: r.shortageRisk,
            })),
          },
        ],
        notesAr: [
          demand.explanationAr,
          ingredients.approvalNoticeAr,
        ],
      };
    }

    // daily_summary
    const daily = await this.automation.getDailySummary(range.endDate);
    return {
      ...base,
      periodStart: daily.date,
      periodEnd: daily.date,
      kpis: [
        {
          labelAr: 'مبيعات الطلبات اليوم',
          value: `${daily.orders.grossOrderSales.toFixed(2)} ${hdr.currencyCode}`,
        },
        {
          labelAr: 'صافي المقبوضات النقدية',
          value: `${daily.billing.netCollectedCashflow.toFixed(2)} ${hdr.currencyCode}`,
        },
        {
          labelAr: 'الطلبات / الحجوزات',
          value: `${daily.orders.totalCount} / ${daily.reservations.totalCount}`,
        },
      ],
      sections: [
        {
          titleAr: 'الأصناف الأكثر مبيعاً اليوم',
          columns: [
            { key: 'nameAr', labelAr: 'الصنف' },
            { key: 'quantitySold', labelAr: 'الكمية المباعة', isNumber: true },
            { key: 'grossSales', labelAr: 'إجمالي المبيعات', isCurrency: true },
          ],
          rows: daily.topSellingItems.map((i) => ({ ...i })),
        },
        {
          titleAr: 'تنبيهات المخزون الحرجة والمنخفضة',
          columns: [
            { key: 'nameAr', labelAr: 'المكون' },
            { key: 'availableQty', labelAr: 'المتاح', isNumber: true },
            { key: 'minThreshold', labelAr: 'الحد الأدنى', isNumber: true },
            { key: 'unit', labelAr: 'الوحدة' },
            { key: 'stockStatus', labelAr: 'الحالة' },
          ],
          rows: daily.inventoryAlerts.criticalItems.map((i) => ({ ...i })),
        },
      ],
      notesAr: [
        `الأرصدة غير المسددة ليوم ${daily.date}: ${daily.billing.outstandingBalance.toFixed(2)} ${hdr.currencyCode}.`,
      ],
    };
  }

  async exportReport(
    actor: AuthenticatedUser,
    rawKind: string,
    query: ExportReportQueryDto,
  ): Promise<{
    buffer: Buffer;
    contentType: string;
    filename: string;
    auditId: string;
  }> {
    const report = await this.generateReport(actor, rawKind, query);

    let buffer: Buffer;
    let contentType: string;
    let ext: string;
    let dbFormat: 'pdf' | 'excel' | 'json';

    if (query.format === 'pdf') {
      buffer = await this.exporter.generatePdf(report);
      contentType = 'application/pdf';
      ext = 'pdf';
      dbFormat = 'pdf';
    } else if (query.format === 'xlsx') {
      buffer = await this.exporter.generateExcel(report);
      contentType =
        'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
      ext = 'xlsx';
      dbFormat = 'excel';
    } else {
      buffer = this.exporter.generateCsv(report);
      contentType = 'text/csv; charset=utf-8';
      ext = 'csv';
      dbFormat = 'excel';
    }

    let auditId = report.referenceId;
    if (this.database.pool) {
      const ins = await this.database.query<{ id: string }>(
        `
          INSERT INTO public.reports (
            title_ar,
            report_type,
            period_start,
            period_end,
            filters,
            summary_payload,
            export_format,
            generated_by
          ) VALUES (
            $1,
            $2::public.report_category,
            $3::date,
            $4::date,
            $5::jsonb,
            $6::jsonb,
            $7::public.report_export_format,
            $8
          )
          RETURNING id
        `,
        [
          report.titleAr,
          report.dbCategory,
          report.periodStart,
          report.periodEnd,
          JSON.stringify({
            reportKind: report.reportKind,
            requestedFormat: query.format,
            horizonDays: query.horizonDays ?? null,
          }),
          JSON.stringify({
            referenceId: report.referenceId,
            kpis: report.kpis,
            rowsCount: report.sections.reduce((a, s) => a + s.rows.length, 0),
          }),
          dbFormat,
          actor.id,
        ],
      );
      if (ins.rows[0]?.id) auditId = ins.rows[0].id;
    }

    const safePeriod = `${report.periodStart}_${report.periodEnd}`;
    return {
      buffer,
      contentType,
      filename: `report-${report.reportKind}-${safePeriod}.${ext}`,
      auditId,
    };
  }

  async listAuditHistory(
    actor: AuthenticatedUser,
  ): Promise<ReportAuditHistoryItemDto[]> {
    const isInventoryOnly = actor.role === 'inventory_officer';
    const whereSql = isInventoryOnly
      ? `WHERE r.report_type IN ('inventory', 'ai_insights')`
      : '';

    const res = await this.database.query<{
      id: string;
      title_ar: string;
      report_type: ReportAuditHistoryItemDto['reportType'];
      filters: { reportKind?: string; requestedFormat?: string } | null;
      period_start: Date | string;
      period_end: Date | string;
      export_format: string;
      generated_by_name: string | null;
      created_at: Date | string;
    }>(`
      SELECT
        r.id,
        r.title_ar,
        r.report_type,
        r.filters,
        r.period_start,
        r.period_end,
        r.export_format::text AS export_format,
        u.full_name AS generated_by_name,
        r.created_at
      FROM public.reports r
      LEFT JOIN public.users u ON u.id = r.generated_by
      ${whereSql}
      ORDER BY r.created_at DESC
      LIMIT 40
    `);

    return res.rows.map((r) => ({
      id: r.id,
      titleAr: r.title_ar,
      reportType: r.report_type,
      reportKind: r.filters?.reportKind ?? null,
      periodStart:
        r.period_start instanceof Date
          ? r.period_start.toISOString().slice(0, 10)
          : String(r.period_start).slice(0, 10),
      periodEnd:
        r.period_end instanceof Date
          ? r.period_end.toISOString().slice(0, 10)
          : String(r.period_end).slice(0, 10),
      exportFormat: r.filters?.requestedFormat ?? r.export_format,
      generatedByName: r.generated_by_name,
      createdAt:
        r.created_at instanceof Date
          ? r.created_at.toISOString()
          : new Date(r.created_at).toISOString(),
    }));
  }
}
