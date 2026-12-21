import { Injectable } from '@nestjs/common';
import {
  getRestaurantDateString,
  getRestaurantDayBoundsUtc,
} from '../common/timezone.helper.js';
import { DatabaseService } from '../database/database.module.js';
import type {
  AnalyticsGranularity,
  AnalyticsPeriodDto,
  BillingAnalyticsDto,
  CustomerSatisfactionSummaryDto,
  DemandForecastDto,
  IngredientDemandForecastDto,
  IngredientDemandRecommendationDto,
  InventoryAnalyticsDto,
  KitchenWorkloadSummaryDto,
  MenuPerformanceAnalyticsDto,
  MenuPerformanceItemDto,
  PeriodComparisonMetricDto,
  ReservationsAnalyticsDto,
  SalesAnalyticsDto,
  WorkflowExecutionSummaryDto,
} from './analytics.types.js';
import {
  ARABIC_DAY_NAMES,
  MIN_DAYS_FOR_BASIC_FORECAST,
  addUtcDays,
  runStatisticalTimeSeriesForecast,
} from './forecasting.engine.js';

export const ANALYTICS_REPOSITORY = Symbol('ANALYTICS_REPOSITORY');

const PAYMENT_METHOD_LABELS_AR: Record<string, string> = {
  cash: 'نقدي',
  card: 'بطاقة بنكية',
  electronic: 'دفع إلكتروني',
  bank_transfer: 'تحويل مصرفي',
  other: 'أخرى',
};

const ACCOUNTING_DISCLAIMER_AR =
  'الأرقام المعروضة تمثّل المبيعات والإيرادات المفوترة والمقبوضات النقدية الفعلية وهامش المساهمة الإجمالي المبني على تكلفة الوصفات (BOM) فقط، ولا تُعد صافي ربح محاسبي لعدم شمول المصاريف التشغيلية الثابتة (الإيجار، الطاقة، الصيانة، إلخ).';

export interface ResolvedRange {
  startDate: string;
  endDate: string;
  startIso: string;
  endExclusiveIso: string;
  prevStartDate: string;
  prevEndDate: string;
  prevStartIso: string;
  prevEndExclusiveIso: string;
  daysCount: number;
  timeZone: string;
  currencyCode: string;
}

export interface AnalyticsRepository {
  getSalesAnalytics(
    range: ResolvedRange,
    granularity: AnalyticsGranularity,
  ): Promise<SalesAnalyticsDto>;
  getInventoryAnalytics(range: ResolvedRange): Promise<InventoryAnalyticsDto>;
  getMenuPerformance(range: ResolvedRange): Promise<MenuPerformanceAnalyticsDto>;
  getReservationsAnalytics(
    range: ResolvedRange,
  ): Promise<ReservationsAnalyticsDto>;
  getBillingAnalytics(range: ResolvedRange): Promise<BillingAnalyticsDto>;
  getDemandForecast(params: {
    horizonDays: number;
    lookbackDays: number;
    timeZone: string;
    currencyCode: string;
    triggeredBy?: string | null;
  }): Promise<DemandForecastDto>;
  getIngredientDemandForecast(params: {
    horizonDays: number;
    lookbackDays: number;
    timeZone: string;
    currencyCode: string;
    triggeredBy?: string | null;
  }): Promise<IngredientDemandForecastDto>;
  getOperationalOverviewExtras?(range: ResolvedRange): Promise<{
    customerSatisfaction: CustomerSatisfactionSummaryDto;
    kitchenWorkload: KitchenWorkloadSummaryDto;
    workflowSummary: WorkflowExecutionSummaryDto;
  }>;
}

function round2(val: number): number {
  return Math.round(val * 100) / 100;
}

function round3(val: number): number {
  return Math.round(val * 1000) / 1000;
}

function buildComparison(
  currentValue: number,
  previousValue: number,
): PeriodComparisonMetricDto {
  const cur = round2(currentValue);
  const prev = round2(previousValue);
  const delta = round2(cur - prev);
  const pct = prev > 0 ? round2((delta / prev) * 100) : null;
  return {
    currentValue: cur,
    previousValue: prev,
    absoluteDelta: delta,
    percentChange: pct,
  };
}

function toPeriodDto(range: ResolvedRange): AnalyticsPeriodDto {
  return {
    startDate: range.startDate,
    endDate: range.endDate,
    daysCount: range.daysCount,
    timeZone: range.timeZone,
    currencyCode: range.currencyCode,
  };
}

@Injectable()
export class PgAnalyticsRepository implements AnalyticsRepository {
  constructor(private readonly database: DatabaseService) {}

  async getSalesAnalytics(
    range: ResolvedRange,
    granularity: AnalyticsGranularity,
  ): Promise<SalesAnalyticsDto> {
    const bucketSql =
      granularity === 'month'
        ? `to_char(date_trunc('month', o.placed_at AT TIME ZONE $3), 'YYYY-MM')`
        : granularity === 'week'
          ? `to_char(date_trunc('week', o.placed_at AT TIME ZONE $3), 'YYYY-MM-DD')`
          : `to_char(date_trunc('day', o.placed_at AT TIME ZONE $3), 'YYYY-MM-DD')`;

    const [
      curTotalsRes,
      prevTotalsRes,
      trendsRes,
      catRes,
      itemRes,
      dowRes,
      peakHoursRes,
    ] = await Promise.all([
      this.database.query<{
        total_cnt: number;
        non_cancelled_cnt: number;
        completed_cnt: number;
        cancelled_cnt: number;
        gross_sales: string | number;
      }>(
        `
          SELECT
            COUNT(*)::int AS total_cnt,
            COUNT(*) FILTER (WHERE order_status <> 'cancelled')::int AS non_cancelled_cnt,
            COUNT(*) FILTER (WHERE order_status IN ('served', 'completed'))::int AS completed_cnt,
            COUNT(*) FILTER (WHERE order_status = 'cancelled')::int AS cancelled_cnt,
            COALESCE(SUM(CASE WHEN order_status <> 'cancelled' THEN total_amount ELSE 0 END), 0)::numeric(14,2) AS gross_sales
          FROM public.orders
          WHERE placed_at >= $1::timestamptz AND placed_at < $2::timestamptz
        `,
        [range.startIso, range.endExclusiveIso],
      ),
      this.database.query<{
        non_cancelled_cnt: number;
        gross_sales: string | number;
      }>(
        `
          SELECT
            COUNT(*) FILTER (WHERE order_status <> 'cancelled')::int AS non_cancelled_cnt,
            COALESCE(SUM(CASE WHEN order_status <> 'cancelled' THEN total_amount ELSE 0 END), 0)::numeric(14,2) AS gross_sales
          FROM public.orders
          WHERE placed_at >= $1::timestamptz AND placed_at < $2::timestamptz
        `,
        [range.prevStartIso, range.prevEndExclusiveIso],
      ),
      this.database.query<{
        bucket: string;
        orders_cnt: number;
        completed_cnt: number;
        cancelled_cnt: number;
        gross_sales: string | number;
      }>(
        `
          SELECT
            ${bucketSql} AS bucket,
            COUNT(*)::int AS orders_cnt,
            COUNT(*) FILTER (WHERE o.order_status IN ('served', 'completed'))::int AS completed_cnt,
            COUNT(*) FILTER (WHERE o.order_status = 'cancelled')::int AS cancelled_cnt,
            COALESCE(SUM(CASE WHEN o.order_status <> 'cancelled' THEN o.total_amount ELSE 0 END), 0)::numeric(14,2) AS gross_sales
          FROM public.orders o
          WHERE o.placed_at >= $1::timestamptz AND o.placed_at < $2::timestamptz
          GROUP BY 1
          ORDER BY 1 ASC
        `,
        [range.startIso, range.endExclusiveIso, range.timeZone],
      ),
      this.database.query<{
        category_id: string;
        category_name_ar: string;
        items_sold: number;
        gross_sales: string | number;
      }>(
        `
          SELECT
            mc.id AS category_id,
            mc.name_ar AS category_name_ar,
            COALESCE(SUM(oi.quantity), 0)::int AS items_sold,
            COALESCE(SUM(oi.line_total), 0)::numeric(14,2) AS gross_sales
          FROM public.order_items oi
          JOIN public.orders o ON o.id = oi.order_id
          JOIN public.menu_items mi ON mi.id = oi.menu_item_id
          JOIN public.menu_categories mc ON mc.id = mi.category_id
          WHERE o.placed_at >= $1::timestamptz
            AND o.placed_at < $2::timestamptz
            AND o.order_status <> 'cancelled'
            AND oi.item_status <> 'cancelled'
          GROUP BY mc.id, mc.name_ar
          ORDER BY gross_sales DESC, items_sold DESC
        `,
        [range.startIso, range.endExclusiveIso],
      ),
      this.database.query<{
        menu_item_id: string;
        sku: string;
        name_ar: string;
        category_name_ar: string;
        current_price: string | number;
        qty_sold: number;
        gross_sales: string | number;
        prev_qty_sold: number;
      }>(
        `
          WITH cur_sales AS (
            SELECT
              oi.menu_item_id,
              COALESCE(SUM(oi.quantity), 0)::int AS qty_sold,
              COALESCE(SUM(oi.line_total), 0)::numeric(14,2) AS gross_sales
            FROM public.order_items oi
            JOIN public.orders o ON o.id = oi.order_id
            WHERE o.placed_at >= $1::timestamptz
              AND o.placed_at < $2::timestamptz
              AND o.order_status <> 'cancelled'
              AND oi.item_status <> 'cancelled'
            GROUP BY oi.menu_item_id
          ),
          prev_sales AS (
            SELECT
              oi.menu_item_id,
              COALESCE(SUM(oi.quantity), 0)::int AS qty_sold
            FROM public.order_items oi
            JOIN public.orders o ON o.id = oi.order_id
            WHERE o.placed_at >= $3::timestamptz
              AND o.placed_at < $4::timestamptz
              AND o.order_status <> 'cancelled'
              AND oi.item_status <> 'cancelled'
            GROUP BY oi.menu_item_id
          )
          SELECT
            mi.id AS menu_item_id,
            mi.sku,
            mi.name_ar,
            mc.name_ar AS category_name_ar,
            mi.price AS current_price,
            COALESCE(cs.qty_sold, 0)::int AS qty_sold,
            COALESCE(cs.gross_sales, 0)::numeric(14,2) AS gross_sales,
            COALESCE(ps.qty_sold, 0)::int AS prev_qty_sold
          FROM public.menu_items mi
          JOIN public.menu_categories mc ON mc.id = mi.category_id
          LEFT JOIN cur_sales cs ON cs.menu_item_id = mi.id
          LEFT JOIN prev_sales ps ON ps.menu_item_id = mi.id
          WHERE COALESCE(cs.qty_sold, 0) > 0 OR COALESCE(ps.qty_sold, 0) > 0
          ORDER BY gross_sales DESC, qty_sold DESC
          LIMIT 50
        `,
        [
          range.startIso,
          range.endExclusiveIso,
          range.prevStartIso,
          range.prevEndExclusiveIso,
        ],
      ),
      this.database.query<{
        dow: number;
        orders_cnt: number;
        gross_sales: string | number;
      }>(
        `
          SELECT
            EXTRACT(DOW FROM (o.placed_at AT TIME ZONE $3))::int AS dow,
            COUNT(*)::int AS orders_cnt,
            COALESCE(SUM(o.total_amount), 0)::numeric(14,2) AS gross_sales
          FROM public.orders o
          WHERE o.placed_at >= $1::timestamptz
            AND o.placed_at < $2::timestamptz
            AND o.order_status <> 'cancelled'
          GROUP BY 1
          ORDER BY orders_cnt DESC, gross_sales DESC
        `,
        [range.startIso, range.endExclusiveIso, range.timeZone],
      ),
      this.database.query<{
        hr: number;
        orders_cnt: number;
        gross_sales: string | number;
      }>(
        `
          SELECT
            EXTRACT(HOUR FROM (o.placed_at AT TIME ZONE $3))::int AS hr,
            COUNT(*)::int AS orders_cnt,
            COALESCE(SUM(o.total_amount), 0)::numeric(14,2) AS gross_sales
          FROM public.orders o
          WHERE o.placed_at >= $1::timestamptz
            AND o.placed_at < $2::timestamptz
            AND o.order_status <> 'cancelled'
          GROUP BY 1
          ORDER BY hr ASC
        `,
        [range.startIso, range.endExclusiveIso, range.timeZone],
      ),
    ]);

    const cur = curTotalsRes.rows[0];
    const curOrders = Number(cur?.total_cnt ?? 0);
    const curNonCancelled = Number(cur?.non_cancelled_cnt ?? 0);
    const curGrossSales = round2(Number(cur?.gross_sales ?? 0));
    const curAov =
      curNonCancelled > 0 ? round2(curGrossSales / curNonCancelled) : 0;

    const prev = prevTotalsRes.rows[0];
    const prevNonCancelled = Number(prev?.non_cancelled_cnt ?? 0);
    const prevGrossSales = round2(Number(prev?.gross_sales ?? 0));
    const prevAov =
      prevNonCancelled > 0 ? round2(prevGrossSales / prevNonCancelled) : 0;

    const totalCatSales = catRes.rows.reduce(
      (acc, r) => acc + Number(r.gross_sales),
      0,
    );

    return {
      period: toPeriodDto(range),
      granularity,
      totals: {
        ordersCount: curOrders,
        nonCancelledOrdersCount: curNonCancelled,
        completedOrdersCount: Number(cur?.completed_cnt ?? 0),
        cancelledOrdersCount: Number(cur?.cancelled_cnt ?? 0),
        grossOrderSales: curGrossSales,
        averageOrderValue: curAov,
      },
      comparisonWithPreviousPeriod: {
        previousStartDate: range.prevStartDate,
        previousEndDate: range.prevEndDate,
        grossOrderSales: buildComparison(curGrossSales, prevGrossSales),
        nonCancelledOrders: buildComparison(curNonCancelled, prevNonCancelled),
        averageOrderValue: buildComparison(curAov, prevAov),
      },
      trends: trendsRes.rows.map((r) => {
        const nonCanc = Number(r.orders_cnt) - Number(r.cancelled_cnt);
        const sales = round2(Number(r.gross_sales));
        return {
          bucket: r.bucket,
          ordersCount: Number(r.orders_cnt),
          completedOrdersCount: Number(r.completed_cnt),
          cancelledOrdersCount: Number(r.cancelled_cnt),
          grossOrderSales: sales,
          averageOrderValue: nonCanc > 0 ? round2(sales / nonCanc) : 0,
        };
      }),
      salesByCategory: catRes.rows.map((r) => {
        const sales = round2(Number(r.gross_sales));
        return {
          categoryId: r.category_id,
          categoryNameAr: r.category_name_ar,
          itemsSold: Number(r.items_sold),
          grossSales: sales,
          sharePct:
            totalCatSales > 0 ? round2((sales / totalCatSales) * 100) : 0,
        };
      }),
      salesByMenuItem: itemRes.rows.map((r) => {
        const qty = Number(r.qty_sold);
        const prevQty = Number(r.prev_qty_sold);
        return {
          menuItemId: r.menu_item_id,
          sku: r.sku,
          nameAr: r.name_ar,
          categoryNameAr: r.category_name_ar,
          currentPrice: round2(Number(r.current_price)),
          quantitySold: qty,
          grossSales: round2(Number(r.gross_sales)),
          previousPeriodQty: prevQty,
          qtyDeltaPct:
            prevQty > 0 ? round2(((qty - prevQty) / prevQty) * 100) : null,
        };
      }),
      busiestDaysOfWeek: dowRes.rows.map((r) => {
        const dow = Number(r.dow);
        const cnt = Number(r.orders_cnt);
        const sales = round2(Number(r.gross_sales));
        return {
          dayOfWeek: dow,
          dayLabelAr: ARABIC_DAY_NAMES[dow] ?? String(dow),
          ordersCount: cnt,
          grossSales: sales,
          averageOrderValue: cnt > 0 ? round2(sales / cnt) : 0,
        };
      }),
      peakHours: peakHoursRes.rows.map((r) => {
        const hr = Number(r.hr);
        const cnt = Number(r.orders_cnt);
        const sales = round2(Number(r.gross_sales));
        const padded = String(hr).padStart(2, '0');
        return {
          hour: hr,
          hourLabelAr: `${padded}:00`,
          ordersCount: cnt,
          grossSales: sales,
          averageOrderValue: cnt > 0 ? round2(sales / cnt) : 0,
        };
      }),
      accountingNoteAr:
        'إجمالي مبيعات الطلبات يمثّل قيمة الطلبات غير الملغاة المسجلة في النظام، وقد يختلف عن النقد المقبوض الفعلي بسبب الفواتير غير المسددة أو الدفعات الجزئية أو الاسترجاعات.',
    };
  }

  async getInventoryAnalytics(
    range: ResolvedRange,
  ): Promise<InventoryAnalyticsDto> {
    const [stockRes, txAggRes, wasteTrendRes] = await Promise.all([
      this.database.query<{
        ingredient_id: string;
        code: string;
        name_ar: string;
        unit: string;
        unit_cost: string | number;
        on_hand_qty: string | number;
        reserved_qty: string | number;
        available_qty: string | number;
        min_threshold: string | number;
        critical_threshold: string | number;
        stock_status: string;
      }>(`
        SELECT
          i.id AS ingredient_id,
          i.code,
          i.name_ar,
          i.unit::text AS unit,
          i.unit_cost,
          COALESCE(s.on_hand_qty, 0) AS on_hand_qty,
          COALESCE(s.reserved_qty, 0) AS reserved_qty,
          COALESCE(s.available_qty, 0) AS available_qty,
          COALESCE(s.min_threshold, 0) AS min_threshold,
          COALESCE(s.critical_threshold, 0) AS critical_threshold,
          COALESCE(s.stock_status::text, 'out_of_stock') AS stock_status
        FROM public.ingredients i
        LEFT JOIN public.inventory_stock s ON s.ingredient_id = i.id
        WHERE i.is_active = true
        ORDER BY i.name_ar ASC
      `),
      this.database.query<{
        ingredient_id: string;
        consumed_qty: string | number;
        consumed_cost: string | number;
        waste_qty: string | number;
        waste_cost: string | number;
      }>(
        `
          SELECT
            t.ingredient_id,
            COALESCE(SUM(CASE WHEN t.transaction_type = 'consumption' THEN ABS(t.quantity_delta) ELSE 0 END), 0)::numeric(14,3) AS consumed_qty,
            COALESCE(SUM(CASE WHEN t.transaction_type = 'consumption' THEN ABS(t.quantity_delta) * COALESCE(t.unit_cost_snapshot, i.unit_cost, 0) ELSE 0 END), 0)::numeric(14,2) AS consumed_cost,
            COALESCE(SUM(CASE WHEN t.transaction_type = 'waste' THEN ABS(t.quantity_delta) ELSE 0 END), 0)::numeric(14,3) AS waste_qty,
            COALESCE(SUM(CASE WHEN t.transaction_type = 'waste' THEN ABS(t.quantity_delta) * COALESCE(t.unit_cost_snapshot, i.unit_cost, 0) ELSE 0 END), 0)::numeric(14,2) AS waste_cost
          FROM public.inventory_transactions t
          JOIN public.ingredients i ON i.id = t.ingredient_id
          WHERE t.created_at >= $1::timestamptz
            AND t.created_at < $2::timestamptz
            AND t.transaction_type IN ('consumption', 'waste')
          GROUP BY t.ingredient_id
        `,
        [range.startIso, range.endExclusiveIso],
      ),
      this.database.query<{
        day: string;
        events_cnt: number;
        waste_cost: string | number;
      }>(
        `
          SELECT
            to_char(date_trunc('day', t.created_at AT TIME ZONE $3), 'YYYY-MM-DD') AS day,
            COUNT(*)::int AS events_cnt,
            COALESCE(SUM(ABS(t.quantity_delta) * COALESCE(t.unit_cost_snapshot, i.unit_cost, 0)), 0)::numeric(14,2) AS waste_cost
          FROM public.inventory_transactions t
          JOIN public.ingredients i ON i.id = t.ingredient_id
          WHERE t.created_at >= $1::timestamptz
            AND t.created_at < $2::timestamptz
            AND t.transaction_type = 'waste'
          GROUP BY 1
          ORDER BY 1 ASC
        `,
        [range.startIso, range.endExclusiveIso, range.timeZone],
      ),
    ]);

    const txByIng = new Map(txAggRes.rows.map((r) => [r.ingredient_id, r]));

    let ingredientsWithCostCount = 0;
    let totalCurrentValuation = 0;
    let totalConsumedCost = 0;
    let totalWasteCost = 0;
    let lowStockCount = 0;
    let criticalStockCount = 0;
    let outOfStockCount = 0;

    const consumptionByIngredient = stockRes.rows.map((s) => {
      const unitCost = Number(s.unit_cost);
      const onHand = Number(s.on_hand_qty);
      if (unitCost > 0) ingredientsWithCostCount += 1;
      totalCurrentValuation += onHand * unitCost;

      if (s.stock_status === 'low') lowStockCount += 1;
      if (s.stock_status === 'critical') criticalStockCount += 1;
      if (s.stock_status === 'out_of_stock') outOfStockCount += 1;

      const tx = txByIng.get(s.ingredient_id);
      const consumedQty = round3(Number(tx?.consumed_qty ?? 0));
      const consumedCost = round2(Number(tx?.consumed_cost ?? 0));
      const wasteQty = round3(Number(tx?.waste_qty ?? 0));
      const wasteCost = round2(Number(tx?.waste_cost ?? 0));
      totalConsumedCost += consumedCost;
      totalWasteCost += wasteCost;

      const avgStockBase = onHand + consumedQty / 2;
      const turnoverRatio =
        avgStockBase > 0 ? round2(consumedQty / avgStockBase) : null;

      return {
        ingredientId: s.ingredient_id,
        code: s.code,
        nameAr: s.name_ar,
        unit: s.unit,
        consumedQty,
        consumedCostEstimate: consumedCost,
        wasteQty,
        wasteCostEstimate: wasteCost,
        currentOnHandQty: round3(onHand),
        currentReservedQty: round3(Number(s.reserved_qty)),
        currentAvailableQty: round3(Number(s.available_qty)),
        minThreshold: round3(Number(s.min_threshold)),
        stockStatus: s.stock_status,
        turnoverRatio,
      };
    });

    consumptionByIngredient.sort(
      (a, b) =>
        b.consumedCostEstimate - a.consumedCostEstimate ||
        b.consumedQty - a.consumedQty,
    );

    const lowStockWatchlist = stockRes.rows
      .filter((s) =>
        ['low', 'critical', 'out_of_stock'].includes(s.stock_status),
      )
      .sort((a, b) => Number(a.available_qty) - Number(b.available_qty))
      .map((s) => ({
        ingredientId: s.ingredient_id,
        nameAr: s.name_ar,
        unit: s.unit,
        availableQty: round3(Number(s.available_qty)),
        reservedQty: round3(Number(s.reserved_qty)),
        minThreshold: round3(Number(s.min_threshold)),
        criticalThreshold: round3(Number(s.critical_threshold)),
        stockStatus: s.stock_status,
      }));

    return {
      period: toPeriodDto(range),
      summary: {
        activeIngredientsCount: stockRes.rows.length,
        ingredientsWithCostCount,
        valuationComplete:
          stockRes.rows.length > 0 &&
          ingredientsWithCostCount === stockRes.rows.length,
        totalCurrentValuation: round2(totalCurrentValuation),
        totalConsumedCost: round2(totalConsumedCost),
        totalWasteCost: round2(totalWasteCost),
        wasteToConsumptionRatioPct:
          totalConsumedCost > 0
            ? round2((totalWasteCost / totalConsumedCost) * 100)
            : null,
        lowStockCount,
        criticalStockCount,
        outOfStockCount,
      },
      consumptionByIngredient: consumptionByIngredient.slice(0, 50),
      wasteTrends: wasteTrendRes.rows.map((r) => ({
        date: r.day,
        wasteEventsCount: Number(r.events_cnt),
        wasteCost: round2(Number(r.waste_cost)),
      })),
      lowStockWatchlist,
    };
  }

  async getMenuPerformance(
    range: ResolvedRange,
  ): Promise<MenuPerformanceAnalyticsDto> {
    const res = await this.database.query<{
      menu_item_id: string;
      sku: string;
      name_ar: string;
      category_name_ar: string;
      price: string | number;
      qty_sold: number;
      gross_sales: string | number;
      prev_qty_sold: number;
      recipe_ingredients_count: number;
      zero_cost_ingredients_count: number;
      recipe_cost: string | number;
    }>(
      `
        WITH cur_sales AS (
          SELECT
            oi.menu_item_id,
            COALESCE(SUM(oi.quantity), 0)::int AS qty_sold,
            COALESCE(SUM(oi.line_total), 0)::numeric(14,2) AS gross_sales
          FROM public.order_items oi
          JOIN public.orders o ON o.id = oi.order_id
          WHERE o.placed_at >= $1::timestamptz
            AND o.placed_at < $2::timestamptz
            AND o.order_status <> 'cancelled'
            AND oi.item_status <> 'cancelled'
          GROUP BY oi.menu_item_id
        ),
        prev_sales AS (
          SELECT
            oi.menu_item_id,
            COALESCE(SUM(oi.quantity), 0)::int AS qty_sold
          FROM public.order_items oi
          JOIN public.orders o ON o.id = oi.order_id
          WHERE o.placed_at >= $3::timestamptz
            AND o.placed_at < $4::timestamptz
            AND o.order_status <> 'cancelled'
            AND oi.item_status <> 'cancelled'
          GROUP BY oi.menu_item_id
        ),
        bom_cost AS (
          SELECT
            mii.menu_item_id,
            COUNT(*)::int AS recipe_ingredients_count,
            COUNT(*) FILTER (WHERE ing.unit_cost <= 0)::int AS zero_cost_ingredients_count,
            COALESCE(SUM(mii.quantity_required * (1 + mii.waste_factor_pct / 100.0) * ing.unit_cost), 0)::numeric(14,2) AS recipe_cost
          FROM public.menu_item_ingredients mii
          JOIN public.ingredients ing ON ing.id = mii.ingredient_id
          WHERE mii.is_optional = false
          GROUP BY mii.menu_item_id
        )
        SELECT
          mi.id AS menu_item_id,
          mi.sku,
          mi.name_ar,
          mc.name_ar AS category_name_ar,
          mi.price,
          COALESCE(cs.qty_sold, 0)::int AS qty_sold,
          COALESCE(cs.gross_sales, 0)::numeric(14,2) AS gross_sales,
          COALESCE(ps.qty_sold, 0)::int AS prev_qty_sold,
          COALESCE(bc.recipe_ingredients_count, 0)::int AS recipe_ingredients_count,
          COALESCE(bc.zero_cost_ingredients_count, 0)::int AS zero_cost_ingredients_count,
          COALESCE(bc.recipe_cost, 0)::numeric(14,2) AS recipe_cost
        FROM public.menu_items mi
        JOIN public.menu_categories mc ON mc.id = mi.category_id
        LEFT JOIN cur_sales cs ON cs.menu_item_id = mi.id
        LEFT JOIN prev_sales ps ON ps.menu_item_id = mi.id
        LEFT JOIN bom_cost bc ON bc.menu_item_id = mi.id
        ORDER BY qty_sold DESC, gross_sales DESC, mi.name_ar ASC
      `,
      [
        range.startIso,
        range.endExclusiveIso,
        range.prevStartIso,
        range.prevEndExclusiveIso,
      ],
    );

    const allItems: MenuPerformanceItemDto[] = res.rows.map((r) => {
      const price = round2(Number(r.price));
      const qtySold = Number(r.qty_sold);
      const grossSales = round2(Number(r.gross_sales));
      const prevQty = Number(r.prev_qty_sold);
      const hasRecipe = Number(r.recipe_ingredients_count) > 0;
      const hasZeroCostIngredient = Number(r.zero_cost_ingredients_count) > 0;
      const recipeCost = hasRecipe ? round2(Number(r.recipe_cost)) : null;
      const grossMarginPerUnit =
        recipeCost !== null ? round2(price - recipeCost) : null;
      const grossMarginPct =
        grossMarginPerUnit !== null && price > 0
          ? round2((grossMarginPerUnit / price) * 100)
          : null;
      const totalMenuContribution =
        grossMarginPerUnit !== null
          ? round2(grossMarginPerUnit * qtySold)
          : null;

      return {
        menuItemId: r.menu_item_id,
        sku: r.sku,
        nameAr: r.name_ar,
        categoryNameAr: r.category_name_ar,
        price,
        quantitySold: qtySold,
        grossSales,
        previousPeriodQty: prevQty,
        qtyDeltaPct:
          prevQty > 0 ? round2(((qtySold - prevQty) / prevQty) * 100) : null,
        hasRecipe,
        hasZeroCostIngredient,
        recipeCost,
        grossMarginPerUnit,
        grossMarginPct,
        totalMenuContribution,
      };
    });

    const topSellingItems = [...allItems]
      .filter((i) => i.quantitySold > 0)
      .sort((a, b) => b.quantitySold - a.quantitySold || b.grossSales - a.grossSales)
      .slice(0, 10);

    const leastSellingItems = [...allItems]
      .sort((a, b) => a.quantitySold - b.quantitySold || a.grossSales - b.grossSales)
      .slice(0, 10);

    const decliningItems = [...allItems]
      .filter((i) => i.previousPeriodQty > 0 && i.quantitySold < i.previousPeriodQty)
      .sort((a, b) => (a.qtyDeltaPct ?? 0) - (b.qtyDeltaPct ?? 0))
      .slice(0, 10);

    const lowestMarginItems = [...allItems]
      .filter((i) => i.hasRecipe && i.grossMarginPct !== null)
      .sort((a, b) => (a.grossMarginPct ?? 100) - (b.grossMarginPct ?? 100))
      .slice(0, 10);

    return {
      period: toPeriodDto(range),
      topSellingItems,
      leastSellingItems,
      decliningItems,
      lowestMarginItems,
      allItems,
      accountingDisclaimerAr: ACCOUNTING_DISCLAIMER_AR,
    };
  }

  async getReservationsAnalytics(
    range: ResolvedRange,
  ): Promise<ReservationsAnalyticsDto> {
    const [summaryRes, byDayRes, tablesRes, waitlistRes] = await Promise.all([
      this.database.query<{
        total_cnt: number;
        confirmed_cnt: number;
        seated_completed_cnt: number;
        cancelled_cnt: number;
        no_show_cnt: number;
        avg_party: string | number;
        booked_hours: string | number;
      }>(
        `
          SELECT
            COUNT(*)::int AS total_cnt,
            COUNT(*) FILTER (WHERE status IN ('pending', 'confirmed', 'reminded'))::int AS confirmed_cnt,
            COUNT(*) FILTER (WHERE status IN ('seated', 'completed'))::int AS seated_completed_cnt,
            COUNT(*) FILTER (WHERE status = 'cancelled')::int AS cancelled_cnt,
            COUNT(*) FILTER (WHERE status = 'no_show')::int AS no_show_cnt,
            COALESCE(AVG(party_size), 0)::numeric(8,2) AS avg_party,
            COALESCE(SUM(
              CASE WHEN status IN ('confirmed', 'reminded', 'seated', 'completed') AND table_id IS NOT NULL
              THEN EXTRACT(EPOCH FROM (reserved_until - reserved_from)) / 3600.0
              ELSE 0 END
            ), 0)::numeric(12,2) AS booked_hours
          FROM public.reservations
          WHERE reserved_from >= $1::timestamptz AND reserved_from < $2::timestamptz
        `,
        [range.startIso, range.endExclusiveIso],
      ),
      this.database.query<{
        day: string;
        total_cnt: number;
        seated_completed_cnt: number;
        cancelled_cnt: number;
        no_show_cnt: number;
        total_guests: number;
      }>(
        `
          SELECT
            to_char(date_trunc('day', reserved_from AT TIME ZONE $3), 'YYYY-MM-DD') AS day,
            COUNT(*)::int AS total_cnt,
            COUNT(*) FILTER (WHERE status IN ('seated', 'completed'))::int AS seated_completed_cnt,
            COUNT(*) FILTER (WHERE status = 'cancelled')::int AS cancelled_cnt,
            COUNT(*) FILTER (WHERE status = 'no_show')::int AS no_show_cnt,
            COALESCE(SUM(party_size), 0)::int AS total_guests
          FROM public.reservations
          WHERE reserved_from >= $1::timestamptz AND reserved_from < $2::timestamptz
          GROUP BY 1
          ORDER BY 1 ASC
        `,
        [range.startIso, range.endExclusiveIso, range.timeZone],
      ),
      this.database.query<{
        active_tables: number;
        total_seats: number;
      }>(`
        SELECT
          COUNT(*)::int AS active_tables,
          COALESCE(SUM(capacity), 0)::int AS total_seats
        FROM public.restaurant_tables
        WHERE is_active = true
      `),
      this.database.query<{
        total_cnt: number;
        waiting_cnt: number;
        notified_cnt: number;
        seated_cnt: number;
        cancelled_cnt: number;
        expired_cnt: number;
        avg_wait: string | number;
      }>(
        `
          SELECT
            COUNT(*)::int AS total_cnt,
            COUNT(*) FILTER (WHERE status = 'waiting')::int AS waiting_cnt,
            COUNT(*) FILTER (WHERE status = 'notified')::int AS notified_cnt,
            COUNT(*) FILTER (WHERE status = 'seated')::int AS seated_cnt,
            COUNT(*) FILTER (WHERE status = 'cancelled')::int AS cancelled_cnt,
            COUNT(*) FILTER (WHERE status = 'expired')::int AS expired_cnt,
            COALESCE(AVG(estimated_wait_minutes), 0)::numeric(8,2) AS avg_wait
          FROM public.waitlist_entries
          WHERE requested_for >= $1::timestamptz AND requested_for < $2::timestamptz
        `,
        [range.startIso, range.endExclusiveIso],
      ),
    ]);

    const s = summaryRes.rows[0];
    const total = Number(s?.total_cnt ?? 0);
    const cancelled = Number(s?.cancelled_cnt ?? 0);
    const noShow = Number(s?.no_show_cnt ?? 0);
    const activeTables = Number(tablesRes.rows[0]?.active_tables ?? 0);
    const totalSeats = Number(tablesRes.rows[0]?.total_seats ?? 0);
    // افتراض تشغيلي شفاف: 12 ساعة تشغيل يومياً لكل طاولة نشطة
    const availableTableHours = activeTables * range.daysCount * 12;
    const bookedHours = Number(s?.booked_hours ?? 0);
    const utilizationPct =
      availableTableHours > 0
        ? Math.min(100, round2((bookedHours / availableTableHours) * 100))
        : 0;

    const w = waitlistRes.rows[0];
    const wTotal = Number(w?.total_cnt ?? 0);
    const wSeated = Number(w?.seated_cnt ?? 0);

    return {
      period: toPeriodDto(range),
      summary: {
        totalReservations: total,
        confirmedOrRemindedCount: Number(s?.confirmed_cnt ?? 0),
        seatedOrCompletedCount: Number(s?.seated_completed_cnt ?? 0),
        cancelledCount: cancelled,
        noShowCount: noShow,
        cancellationRatePct: total > 0 ? round2((cancelled / total) * 100) : 0,
        noShowRatePct: total > 0 ? round2((noShow / total) * 100) : 0,
        averagePartySize: round2(Number(s?.avg_party ?? 0)),
        activeTablesCount: activeTables,
        totalActiveSeats: totalSeats,
        tableUtilizationPct: utilizationPct,
      },
      byDay: byDayRes.rows.map((r) => ({
        date: r.day,
        totalCount: Number(r.total_cnt),
        seatedOrCompletedCount: Number(r.seated_completed_cnt),
        cancelledCount: Number(r.cancelled_cnt),
        noShowCount: Number(r.no_show_cnt),
        totalGuests: Number(r.total_guests),
      })),
      waitlist: {
        totalEntries: wTotal,
        waitingCount: Number(w?.waiting_cnt ?? 0),
        notifiedCount: Number(w?.notified_cnt ?? 0),
        seatedCount: wSeated,
        cancelledCount: Number(w?.cancelled_cnt ?? 0),
        expiredCount: Number(w?.expired_cnt ?? 0),
        conversionRatePct: wTotal > 0 ? round2((wSeated / wTotal) * 100) : 0,
        averageEstimatedWaitMinutes: round2(Number(w?.avg_wait ?? 0)),
      },
    };
  }

  async getBillingAnalytics(
    range: ResolvedRange,
  ): Promise<BillingAnalyticsDto> {
    const [invRes, payRes, methodsRes, dailyRes] = await Promise.all([
      this.database.query<{
        total_cnt: number;
        issued_open_cnt: number;
        paid_cnt: number;
        void_cnt: number;
        refunded_cnt: number;
        total_invoiced: string | number;
        outstanding: string | number;
      }>(
        `
          WITH inv_period AS (
            SELECT
              inv.id,
              inv.status,
              inv.total_amount,
              COALESCE(SUM(CASE WHEN p.status = 'succeeded' THEN p.amount ELSE 0 END), 0)::numeric(14,2) AS gross_paid,
              COALESCE(SUM(CASE WHEN p.status = 'refunded' THEN p.amount ELSE 0 END), 0)::numeric(14,2) AS refunded_sum
            FROM public.invoices inv
            LEFT JOIN public.payments p ON p.invoice_id = inv.id
            WHERE inv.issued_at >= $1::timestamptz AND inv.issued_at < $2::timestamptz
            GROUP BY inv.id
          )
          SELECT
            COUNT(*)::int AS total_cnt,
            COUNT(*) FILTER (WHERE status = 'issued')::int AS issued_open_cnt,
            COUNT(*) FILTER (WHERE status = 'paid')::int AS paid_cnt,
            COUNT(*) FILTER (WHERE status = 'void')::int AS void_cnt,
            COUNT(*) FILTER (WHERE status = 'refunded')::int AS refunded_cnt,
            COALESCE(SUM(CASE WHEN status <> 'void' THEN total_amount ELSE 0 END), 0)::numeric(14,2) AS total_invoiced,
            COALESCE(SUM(
              CASE WHEN status IN ('void', 'refunded') THEN 0
              ELSE GREATEST(0, total_amount - GREATEST(0, gross_paid - refunded_sum)) END
            ), 0)::numeric(14,2) AS outstanding
          FROM inv_period
        `,
        [range.startIso, range.endExclusiveIso],
      ),
      this.database.query<{
        gross_collected: string | number;
        total_refunded: string | number;
      }>(
        `
          SELECT
            COALESCE(SUM(CASE WHEN status = 'succeeded' THEN amount ELSE 0 END), 0)::numeric(14,2) AS gross_collected,
            COALESCE(SUM(CASE WHEN status = 'refunded' THEN amount ELSE 0 END), 0)::numeric(14,2) AS total_refunded
          FROM public.payments
          WHERE COALESCE(paid_at, created_at) >= $1::timestamptz
            AND COALESCE(paid_at, created_at) < $2::timestamptz
        `,
        [range.startIso, range.endExclusiveIso],
      ),
      this.database.query<{
        method_key: string;
        cnt: number;
        total_amount: string | number;
      }>(
        `
          SELECT
            COALESCE(aud.payload ->> 'paymentMethod', p.payment_method::text) AS method_key,
            COUNT(*)::int AS cnt,
            COALESCE(SUM(p.amount), 0)::numeric(14,2) AS total_amount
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
            AND COALESCE(p.paid_at, p.created_at) >= $1::timestamptz
            AND COALESCE(p.paid_at, p.created_at) < $2::timestamptz
          GROUP BY 1
          ORDER BY total_amount DESC
        `,
        [range.startIso, range.endExclusiveIso],
      ),
      this.database.query<{
        day: string;
        invoiced_amt: string | number;
        net_collected_amt: string | number;
      }>(
        `
          WITH inv_days AS (
            SELECT
              to_char(date_trunc('day', issued_at AT TIME ZONE $3), 'YYYY-MM-DD') AS day,
              COALESCE(SUM(CASE WHEN status <> 'void' THEN total_amount ELSE 0 END), 0)::numeric(14,2) AS invoiced_amt
            FROM public.invoices
            WHERE issued_at >= $1::timestamptz AND issued_at < $2::timestamptz
            GROUP BY 1
          ),
          pay_days AS (
            SELECT
              to_char(date_trunc('day', COALESCE(paid_at, created_at) AT TIME ZONE $3), 'YYYY-MM-DD') AS day,
              COALESCE(SUM(CASE WHEN status = 'succeeded' THEN amount WHEN status = 'refunded' THEN -amount ELSE 0 END), 0)::numeric(14,2) AS net_collected_amt
            FROM public.payments
            WHERE COALESCE(paid_at, created_at) >= $1::timestamptz
              AND COALESCE(paid_at, created_at) < $2::timestamptz
            GROUP BY 1
          )
          SELECT
            COALESCE(i.day, p.day) AS day,
            COALESCE(i.invoiced_amt, 0)::numeric(14,2) AS invoiced_amt,
            COALESCE(p.net_collected_amt, 0)::numeric(14,2) AS net_collected_amt
          FROM inv_days i
          FULL OUTER JOIN pay_days p ON p.day = i.day
          ORDER BY 1 ASC
        `,
        [range.startIso, range.endExclusiveIso, range.timeZone],
      ),
    ]);

    const inv = invRes.rows[0];
    const pay = payRes.rows[0];
    const grossCollected = round2(Number(pay?.gross_collected ?? 0));
    const totalRefunded = round2(Number(pay?.total_refunded ?? 0));
    const netCollected = round2(Math.max(0, grossCollected - totalRefunded));

    const totalMethods = methodsRes.rows.reduce(
      (acc, m) => acc + Number(m.total_amount),
      0,
    );

    return {
      period: toPeriodDto(range),
      summary: {
        totalInvoicesCount: Number(inv?.total_cnt ?? 0),
        issuedOrOpenCount: Number(inv?.issued_open_cnt ?? 0),
        paidInvoicesCount: Number(inv?.paid_cnt ?? 0),
        voidInvoicesCount: Number(inv?.void_cnt ?? 0),
        refundedInvoicesCount: Number(inv?.refunded_cnt ?? 0),
        totalInvoicedAmount: round2(Number(inv?.total_invoiced ?? 0)),
        totalGrossCollectedCash: grossCollected,
        totalRefundedAmount: totalRefunded,
        netCollectedCashflow: netCollected,
        outstandingBalance: round2(Number(inv?.outstanding ?? 0)),
      },
      paymentMethods: methodsRes.rows.map((m) => {
        const amt = round2(Number(m.total_amount));
        return {
          method: m.method_key,
          labelAr: PAYMENT_METHOD_LABELS_AR[m.method_key] ?? m.method_key,
          paymentsCount: Number(m.cnt),
          totalAmount: amt,
          sharePct: totalMethods > 0 ? round2((amt / totalMethods) * 100) : 0,
        };
      }),
      dailyCashflowVsInvoiced: dailyRes.rows.map((r) => ({
        date: r.day,
        invoicedAmount: round2(Number(r.invoiced_amt)),
        netCollectedAmount: round2(Number(r.net_collected_amt)),
      })),
      accountingNoteAr:
        'يُفصل بشكل صارم بين الإيرادات المفوترة (إجمالي الفواتير الصادرة غير الملغاة) والتدفق النقدي المقبوض الفعلي (صافي المدفوعات الناجحة مطروحاً منها الاسترجاعات) والرصيد المستحق غير المحصّل.',
    };
  }

  async getDemandForecast(params: {
    horizonDays: number;
    lookbackDays: number;
    timeZone: string;
    currencyCode: string;
    triggeredBy?: string | null;
  }): Promise<DemandForecastDto> {
    const todayStr = getRestaurantDateString(new Date(), params.timeZone);
    const startStr = addUtcDays(todayStr, -(params.lookbackDays - 1));
    const { startIso } = getRestaurantDayBoundsUtc(startStr, params.timeZone);
    const { endExclusiveIso } = getRestaurantDayBoundsUtc(
      todayStr,
      params.timeZone,
    );

    const res = await this.database.query<{
      day: string;
      orders_cnt: number;
      gross_sales: string | number;
    }>(
      `
        SELECT
          to_char(date_trunc('day', placed_at AT TIME ZONE $3), 'YYYY-MM-DD') AS day,
          COUNT(*)::int AS orders_cnt,
          COALESCE(SUM(total_amount), 0)::numeric(14,2) AS gross_sales
        FROM public.orders
        WHERE placed_at >= $1::timestamptz
          AND placed_at < $2::timestamptz
          AND order_status <> 'cancelled'
        GROUP BY 1
        ORDER BY 1 ASC
      `,
      [startIso, endExclusiveIso, params.timeZone],
    );

    const historicalSeries = res.rows.map((r) => ({
      date: r.day,
      ordersCount: Number(r.orders_cnt),
      grossSales: round2(Number(r.gross_sales)),
    }));

    const salesForecastOut = runStatisticalTimeSeriesForecast({
      observations: historicalSeries.map((h) => ({
        date: h.date,
        value: h.grossSales,
      })),
      horizonDays: params.horizonDays,
      referenceEndDate: todayStr,
      roundToInteger: false,
    });

    const ordersForecastOut = runStatisticalTimeSeriesForecast({
      observations: historicalSeries.map((h) => ({
        date: h.date,
        value: h.ordersCount,
      })),
      horizonDays: params.horizonDays,
      referenceEndDate: todayStr,
      roundToInteger: true,
    });

    const totalObservedOrders = historicalSeries.reduce(
      (a, b) => a + b.ordersCount,
      0,
    );
    const totalObservedSales = round2(
      historicalSeries.reduce((a, b) => a + b.grossSales, 0),
    );
    const daysWithOrders = historicalSeries.length;

    const result: DemandForecastDto = {
      generatedAt: new Date().toISOString(),
      horizonDays: params.horizonDays,
      lookbackDays: params.lookbackDays,
      currencyCode: params.currencyCode,
      timeZone: params.timeZone,
      historicalRange: {
        startDate: historicalSeries[0]?.date ?? null,
        endDate: historicalSeries[historicalSeries.length - 1]?.date ?? null,
        totalCalendarDays: params.lookbackDays,
        daysWithOrders,
        totalObservedOrders,
        totalObservedSales,
        averageDailySales:
          daysWithOrders > 0 ? round2(totalObservedSales / daysWithOrders) : 0,
        averageDailyOrders:
          daysWithOrders > 0
            ? round2(totalObservedOrders / daysWithOrders)
            : 0,
      },
      dataSufficiency: salesForecastOut.dataSufficiency,
      minimumDaysRequired: MIN_DAYS_FOR_BASIC_FORECAST,
      forecastAvailable: salesForecastOut.forecastAvailable,
      modelUsed: salesForecastOut.modelUsed,
      modelLabelAr: salesForecastOut.modelLabelAr,
      explanationAr: salesForecastOut.explanationAr,
      salesForecast: {
        totalForecastValue: salesForecastOut.totalForecastValue,
        dailyAverageForecast: salesForecastOut.dailyAverageForecast,
        errorMetrics: salesForecastOut.errorMetrics,
        points: salesForecastOut.points,
      },
      ordersForecast: {
        totalForecastCount: ordersForecastOut.totalForecastValue,
        dailyAverageForecast: ordersForecastOut.dailyAverageForecast,
        errorMetrics: ordersForecastOut.errorMetrics,
        points: ordersForecastOut.points,
      },
      historicalSeries,
    };

    // تسجيل تدقيق توليد التوقع دون تعطيل القراءة إن تعذر السجل
    await this.database
      .query(
        `
          INSERT INTO public.ai_workflow_logs (
            workflow_name,
            feature_key,
            decision_source,
            fallback_used,
            input_summary,
            output_payload,
            succeeded,
            triggered_by
          ) VALUES (
            'statistical_demand_forecast',
            'demand_forecast',
            'statistical_rule',
            false,
            $1::jsonb,
            $2::jsonb,
            true,
            $3
          )
        `,
        [
          JSON.stringify({
            horizonDays: params.horizonDays,
            lookbackDays: params.lookbackDays,
          }),
          JSON.stringify({
            dataSufficiency: result.dataSufficiency,
            modelUsed: result.modelUsed,
            totalSalesForecast: result.salesForecast.totalForecastValue,
            totalOrdersForecast: result.ordersForecast.totalForecastCount,
          }),
          params.triggeredBy ?? null,
        ],
      )
      .catch(() => undefined);

    return result;
  }

  async getIngredientDemandForecast(params: {
    horizonDays: number;
    lookbackDays: number;
    timeZone: string;
    currencyCode: string;
    triggeredBy?: string | null;
  }): Promise<IngredientDemandForecastDto> {
    const todayStr = getRestaurantDateString(new Date(), params.timeZone);
    const startStr = addUtcDays(todayStr, -(params.lookbackDays - 1));
    const { startIso } = getRestaurantDayBoundsUtc(startStr, params.timeZone);
    const { endExclusiveIso } = getRestaurantDayBoundsUtc(
      todayStr,
      params.timeZone,
    );

    const [activeDaysRes, itemSalesRes, bomRes, stockRes] = await Promise.all([
      this.database.query<{
        active_days: number;
        span_days: number;
      }>(
        `
          SELECT
            COUNT(DISTINCT to_char(date_trunc('day', placed_at AT TIME ZONE $3), 'YYYY-MM-DD'))::int AS active_days,
            GREATEST(1, (MAX(placed_at::date) - MIN(placed_at::date) + 1))::int AS span_days
          FROM public.orders
          WHERE placed_at >= $1::timestamptz
            AND placed_at < $2::timestamptz
            AND order_status <> 'cancelled'
        `,
        [startIso, endExclusiveIso, params.timeZone],
      ),
      this.database.query<{
        menu_item_id: string;
        name_ar: string;
        qty_sold: number;
      }>(
        `
          SELECT
            oi.menu_item_id,
            mi.name_ar,
            COALESCE(SUM(oi.quantity), 0)::int AS qty_sold
          FROM public.order_items oi
          JOIN public.orders o ON o.id = oi.order_id
          JOIN public.menu_items mi ON mi.id = oi.menu_item_id
          WHERE o.placed_at >= $1::timestamptz
            AND o.placed_at < $2::timestamptz
            AND o.order_status <> 'cancelled'
            AND oi.item_status <> 'cancelled'
          GROUP BY oi.menu_item_id, mi.name_ar
        `,
        [startIso, endExclusiveIso],
      ),
      this.database.query<{
        menu_item_id: string;
        menu_item_name_ar: string;
        ingredient_id: string;
        quantity_required: string | number;
        waste_factor_pct: string | number;
      }>(`
        SELECT
          mii.menu_item_id,
          mi.name_ar AS menu_item_name_ar,
          mii.ingredient_id,
          mii.quantity_required,
          mii.waste_factor_pct
        FROM public.menu_item_ingredients mii
        JOIN public.menu_items mi ON mi.id = mii.menu_item_id
        WHERE mii.is_optional = false
      `),
      this.database.query<{
        ingredient_id: string;
        code: string;
        name_ar: string;
        unit: string;
        unit_cost: string | number;
        on_hand_qty: string | number;
        reserved_qty: string | number;
        available_qty: string | number;
        min_threshold: string | number;
        target_par_level: string | number;
      }>(`
        SELECT
          i.id AS ingredient_id,
          i.code,
          i.name_ar,
          i.unit::text AS unit,
          i.unit_cost,
          COALESCE(s.on_hand_qty, 0) AS on_hand_qty,
          COALESCE(s.reserved_qty, 0) AS reserved_qty,
          COALESCE(s.available_qty, 0) AS available_qty,
          COALESCE(s.min_threshold, 0) AS min_threshold,
          COALESCE(s.target_par_level, 0) AS target_par_level
        FROM public.ingredients i
        LEFT JOIN public.inventory_stock s ON s.ingredient_id = i.id
        WHERE i.is_active = true
        ORDER BY i.name_ar ASC
      `),
    ]);

    const activeDays = Number(activeDaysRes.rows[0]?.active_days ?? 0);
    const spanDays = Math.max(
      1,
      Number(activeDaysRes.rows[0]?.span_days ?? 0),
    );
    const sufficient = activeDays >= MIN_DAYS_FOR_BASIC_FORECAST;
    const dataSufficiency = !sufficient
      ? 'insufficient'
      : activeDays >= 14
        ? 'sufficient'
        : 'limited';

    const itemVelocityMap = new Map<
      string,
      { nameAr: string; forecastedUnits: number }
    >();
    if (sufficient) {
      const denomDays = Math.max(activeDays, Math.min(spanDays, params.lookbackDays));
      for (const row of itemSalesRes.rows) {
        const dailyRate = Number(row.qty_sold) / denomDays;
        itemVelocityMap.set(row.menu_item_id, {
          nameAr: row.name_ar,
          forecastedUnits: round2(dailyRate * params.horizonDays),
        });
      }
    }

    const bomByIngredient = new Map<
      string,
      Array<{
        menuItemId: string;
        menuItemNameAr: string;
        qtyPerUnitWithWaste: number;
      }>
    >();

    for (const row of bomRes.rows) {
      const effectiveQty =
        Number(row.quantity_required) *
        (1 + Number(row.waste_factor_pct) / 100);
      const list = bomByIngredient.get(row.ingredient_id) ?? [];
      list.push({
        menuItemId: row.menu_item_id,
        menuItemNameAr: row.menu_item_name_ar,
        qtyPerUnitWithWaste: effectiveQty,
      });
      bomByIngredient.set(row.ingredient_id, list);
    }

    const recommendations: IngredientDemandRecommendationDto[] =
      stockRes.rows.map((st) => {
        const onHand = round3(Number(st.on_hand_qty));
        const reserved = round3(Number(st.reserved_qty));
        const available = round3(Number(st.available_qty));
        const minThreshold = round3(Number(st.min_threshold));
        const parLevel = round3(Number(st.target_par_level));
        const unitCost = round2(Number(st.unit_cost));

        if (!sufficient) {
          const thresholdGap = Math.max(
            0,
            round3(Math.max(parLevel, minThreshold) - available),
          );
          const risk =
            available <= 0
              ? 'critical'
              : available <= minThreshold
                ? 'high'
                : 'unknown';
          return {
            ingredientId: st.ingredient_id,
            code: st.code,
            nameAr: st.name_ar,
            unit: st.unit,
            projectedConsumptionQty: null,
            currentOnHandQty: onHand,
            currentReservedQty: reserved,
            currentAvailableQty: available,
            minThreshold,
            targetParLevel: parLevel,
            projectedRemainingQty: null,
            recommendedOrderQty: available <= minThreshold ? thresholdGap : 0,
            estimatedUnitCost: unitCost,
            estimatedOrderCost: round2(
              (available <= minThreshold ? thresholdGap : 0) * unitCost,
            ),
            shortageRisk: risk,
            drivingMenuItems: [],
            rationaleAr:
              available <= minThreshold
                ? `البيانات التاريخية غير كافية للتنبؤ بالطلب (${activeDays} يوم فقط)، لكن الرصيد المتاح (${available} ${st.unit}) دون الحد الأدنى (${minThreshold} ${st.unit}).`
                : `البيانات التاريخية غير كافية لتقدير الاستهلاك المستقبلي (${activeDays} يوم فقط؛ المطلوب ${MIN_DAYS_FOR_BASIC_FORECAST} أيام على الأقل).`,
          };
        }

        const recipes = bomByIngredient.get(st.ingredient_id) ?? [];
        let projectedQty = 0;
        const drivingMenuItems: IngredientDemandRecommendationDto['drivingMenuItems'] =
          [];

        for (const r of recipes) {
          const vel = itemVelocityMap.get(r.menuItemId);
          if (!vel || vel.forecastedUnits <= 0) continue;
          const reqQty = round3(vel.forecastedUnits * r.qtyPerUnitWithWaste);
          projectedQty += reqQty;
          drivingMenuItems.push({
            menuItemId: r.menuItemId,
            nameAr: vel.nameAr,
            forecastedItemUnits: vel.forecastedUnits,
            requiredIngredientQty: reqQty,
          });
        }

        projectedQty = round3(projectedQty);
        const projectedRemaining = round3(available - projectedQty);
        const targetCover = Math.max(minThreshold, parLevel);
        const rawOrderQty = Math.max(0, round3(projectedQty + minThreshold - available));
        const recommendedOrderQty =
          rawOrderQty > 0
            ? round3(Math.max(rawOrderQty, targetCover - available))
            : 0;

        let shortageRisk: IngredientDemandRecommendationDto['shortageRisk'] =
          'none';
        if (projectedRemaining <= 0 && projectedQty > 0) {
          shortageRisk = 'critical';
        } else if (projectedRemaining < minThreshold) {
          shortageRisk = 'high';
        } else if (projectedQty > 0 && projectedRemaining < targetCover) {
          shortageRisk = 'low';
        }

        const rationaleAr =
          shortageRisk === 'critical'
            ? `الاستهلاك المتوقع خلال ${params.horizonDays} أيام (${projectedQty} ${st.unit} شاملاً معامل الهدر في الوصفات) يتجاوز المتاح حالياً (${available} ${st.unit}). يُقترح طلب ${recommendedOrderQty} ${st.unit} بعد المراجعة.`
            : shortageRisk === 'high'
              ? `الرصيد المتوقع بعد ${params.horizonDays} أيام (${projectedRemaining} ${st.unit}) سيهبط تحت الحد الأدنى (${minThreshold} ${st.unit}).`
              : `المخزون المتاح (${available} ${st.unit}) يغطي الاحتياج المتوقع (${projectedQty} ${st.unit}) للفترة المحددة.`;

        return {
          ingredientId: st.ingredient_id,
          code: st.code,
          nameAr: st.name_ar,
          unit: st.unit,
          projectedConsumptionQty: projectedQty,
          currentOnHandQty: onHand,
          currentReservedQty: reserved,
          currentAvailableQty: available,
          minThreshold,
          targetParLevel: parLevel,
          projectedRemainingQty: projectedRemaining,
          recommendedOrderQty,
          estimatedUnitCost: unitCost,
          estimatedOrderCost: round2(recommendedOrderQty * unitCost),
          shortageRisk,
          drivingMenuItems: drivingMenuItems
            .sort((a, b) => b.requiredIngredientQty - a.requiredIngredientQty)
            .slice(0, 5),
          rationaleAr,
        };
      });

    const riskRank = { critical: 1, high: 2, low: 3, unknown: 4, none: 5 };
    recommendations.sort(
      (a, b) =>
        riskRank[a.shortageRisk] - riskRank[b.shortageRisk] ||
        (b.projectedConsumptionQty ?? 0) - (a.projectedConsumptionQty ?? 0),
    );

    const output: IngredientDemandForecastDto = {
      generatedAt: new Date().toISOString(),
      horizonDays: params.horizonDays,
      lookbackDays: params.lookbackDays,
      currencyCode: params.currencyCode,
      dataSufficiency,
      forecastAvailable: sufficient,
      modelUsed: sufficient ? 'bom_velocity_projection' : 'insufficient_data',
      explanationAr: sufficient
        ? `تم حساب الاحتياج المتوقع للمكونات لـ ${params.horizonDays} أيام قادمة بربط معدل مبيعات الأصناف الحقيقي خلال ${activeDays} يوماً مع الوصفات المعتمدة (BOM) ومعاملات الهدر (Waste Factor) والكميات المحجوزة والمتاحة.`
        : `تتوفر بيانات مبيعات لـ ${activeDays} يوم فقط (المطلوب ${MIN_DAYS_FOR_BASIC_FORECAST} أيام على الأقل)؛ لا يتم احتساب توقع استهلاك مستقبلي مضلل وتُعرض مقارنة الرصيد الحالي بالحدود الدنيا فقط.`,
      approvalNoticeAr:
        'تنبيه حوكمة: جميع كميات الشراء المقترحة هي توصيات استرشادية تتطلب مراجعة وموافقة مسؤول المخزون أو المدير، ولا يتم إنشاء أو تنفيذ أوامر شراء تلقائياً.',
      recommendations,
    };

    await this.database
      .query(
        `
          INSERT INTO public.ai_workflow_logs (
            workflow_name,
            feature_key,
            decision_source,
            fallback_used,
            input_summary,
            output_payload,
            succeeded,
            triggered_by
          ) VALUES (
            'bom_ingredient_demand_forecast',
            'ingredient_forecast',
            'statistical_rule',
            false,
            $1::jsonb,
            $2::jsonb,
            true,
            $3
          )
        `,
        [
          JSON.stringify({
            horizonDays: params.horizonDays,
            lookbackDays: params.lookbackDays,
          }),
          JSON.stringify({
            dataSufficiency: output.dataSufficiency,
            criticalCount: recommendations.filter(
              (r) => r.shortageRisk === 'critical',
            ).length,
            highCount: recommendations.filter((r) => r.shortageRisk === 'high')
              .length,
          }),
          params.triggeredBy ?? null,
        ],
      )
      .catch(() => undefined);

    return output;
  }

  async getOperationalOverviewExtras(range: ResolvedRange): Promise<{
    customerSatisfaction: CustomerSatisfactionSummaryDto;
    kitchenWorkload: KitchenWorkloadSummaryDto;
    workflowSummary: WorkflowExecutionSummaryDto;
  }> {
    const [combinedRes, wfLogsRes] = await Promise.all([
      this.database.query<{
        total_reviews: string;
        avg_overall: string | null;
        avg_service: string | null;
        positive_cnt: string;
        neutral_cnt: string;
        negative_cnt: string;
        pending_followups: string;
        pending_cnt: string;
        confirmed_cnt: string;
        preparing_cnt: string;
        ready_cnt: string;
        delayed_cnt: string;
        avg_actual_prep: string | null;
        measured_cnt: string;
        on_time_cnt: string;
        total_exec: string;
        succeeded_cnt: string;
        failed_cnt: string;
      }>(
        `
          WITH rev AS (
            SELECT
              COUNT(*)::text AS total_reviews,
              ROUND(AVG(overall_rating)::numeric, 2)::text AS avg_overall,
              ROUND(AVG(service_rating)::numeric, 2)::text AS avg_service,
              COUNT(*) FILTER (WHERE sentiment_label = 'positive')::text AS positive_cnt,
              COUNT(*) FILTER (WHERE sentiment_label = 'neutral')::text AS neutral_cnt,
              COUNT(*) FILTER (WHERE sentiment_label = 'negative')::text AS negative_cnt,
              COUNT(*) FILTER (WHERE requires_manager_followup = true AND followed_up_at IS NULL)::text AS pending_followups
            FROM public.order_reviews
            WHERE created_at >= $1::timestamptz
              AND created_at < $2::timestamptz
          ),
          kds AS (
            SELECT
              COUNT(*) FILTER (WHERE order_status = 'pending')::text AS pending_cnt,
              COUNT(*) FILTER (WHERE order_status = 'confirmed')::text AS confirmed_cnt,
              COUNT(*) FILTER (WHERE order_status = 'preparing')::text AS preparing_cnt,
              COUNT(*) FILTER (WHERE order_status = 'ready')::text AS ready_cnt,
              COUNT(*) FILTER (
                WHERE order_status IN ('pending', 'confirmed', 'preparing')
                  AND (
                    sla_breached_at IS NOT NULL
                    OR EXTRACT(EPOCH FROM (clock_timestamp() - COALESCE(prep_started_at, placed_at))) / 60.0 > estimated_prep_minutes + 5
                  )
              )::text AS delayed_cnt
            FROM public.orders
            WHERE order_status IN ('pending', 'confirmed', 'preparing', 'ready')
          ),
          sla AS (
            SELECT
              ROUND(AVG(actual_prep_minutes)::numeric, 1)::text AS avg_actual_prep,
              COUNT(*) FILTER (WHERE actual_prep_minutes IS NOT NULL)::text AS measured_cnt,
              COUNT(*) FILTER (
                WHERE actual_prep_minutes IS NOT NULL
                  AND actual_prep_minutes <= estimated_prep_minutes
              )::text AS on_time_cnt
            FROM public.orders
            WHERE placed_at >= $1::timestamptz
              AND placed_at < $2::timestamptz
              AND order_status <> 'cancelled'
          ),
          wf AS (
            SELECT
              COUNT(*)::text AS total_exec,
              COUNT(*) FILTER (WHERE succeeded = true)::text AS succeeded_cnt,
              COUNT(*) FILTER (WHERE succeeded = false)::text AS failed_cnt
            FROM public.ai_workflow_logs
            WHERE created_at >= $1::timestamptz
              AND created_at < $2::timestamptz
          )
          SELECT rev.*, kds.*, sla.*, wf.*
          FROM rev, kds, sla, wf
        `,
        [range.startIso, range.endExclusiveIso],
      ),
      this.database.query<{
        id: string;
        workflow_name: string;
        feature_key: string;
        decision_source: string;
        succeeded: boolean;
        latency_ms: number | null;
        created_at: Date | string;
      }>(
        `
          SELECT
            id,
            workflow_name,
            feature_key,
            decision_source::text AS decision_source,
            succeeded,
            latency_ms,
            created_at
          FROM public.ai_workflow_logs
          ORDER BY created_at DESC
          LIMIT 10
        `,
      ),
    ]);

    const c = combinedRes.rows[0];
    const totalReviews = Number(c?.total_reviews ?? 0);
    const positiveCount = Number(c?.positive_cnt ?? 0);

    const pendingCount = Number(c?.pending_cnt ?? 0);
    const confirmedCount = Number(c?.confirmed_cnt ?? 0);
    const preparingCount = Number(c?.preparing_cnt ?? 0);
    const readyCount = Number(c?.ready_cnt ?? 0);
    const activeOrdersCount = pendingCount + confirmedCount + preparingCount;
    const capacityLimit = 12;

    const measuredCnt = Number(c?.measured_cnt ?? 0);
    const onTimeCnt = Number(c?.on_time_cnt ?? 0);

    const totalExecutions = Number(c?.total_exec ?? 0);
    const succeededCount = Number(c?.succeeded_cnt ?? 0);
    const failedCount = Number(c?.failed_cnt ?? 0);

    return {
      customerSatisfaction: {
        totalReviews,
        avgOverallRating: round2(Number(c?.avg_overall ?? 0)),
        avgServiceRating: round2(Number(c?.avg_service ?? 0)),
        positiveCount,
        neutralCount: Number(c?.neutral_cnt ?? 0),
        negativeCount: Number(c?.negative_cnt ?? 0),
        satisfactionPct:
          totalReviews > 0 ? round2((positiveCount / totalReviews) * 100) : 0,
        pendingFollowupsCount: Number(c?.pending_followups ?? 0),
      },
      kitchenWorkload: {
        activeOrdersCount,
        pendingCount,
        confirmedCount,
        preparingCount,
        readyCount,
        delayedCount: Number(c?.delayed_cnt ?? 0),
        avgActualPrepMinutes: round2(Number(c?.avg_actual_prep ?? 0)),
        onTimeRatePct:
          measuredCnt > 0 ? round2((onTimeCnt / measuredCnt) * 100) : 100,
        capacityLimit,
        utilizationPct: Math.min(
          100,
          round2((activeOrdersCount / capacityLimit) * 100),
        ),
      },
      workflowSummary: {
        totalExecutions,
        succeededCount,
        failedCount,
        successRatePct:
          totalExecutions > 0
            ? round2((succeededCount / totalExecutions) * 100)
            : 100,
        recentLogs: wfLogsRes.rows.map((l) => ({
          id: l.id,
          workflowName: l.workflow_name,
          featureKey: l.feature_key,
          decisionSource: l.decision_source,
          succeeded: Boolean(l.succeeded),
          latencyMs:
            l.latency_ms !== null && l.latency_ms !== undefined
              ? Number(l.latency_ms)
              : null,
          createdAt:
            l.created_at instanceof Date
              ? l.created_at.toISOString()
              : new Date(l.created_at).toISOString(),
        })),
      },
    };
  }
}
