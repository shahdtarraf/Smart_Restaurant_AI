import { Injectable, NotFoundException } from '@nestjs/common';
import { DatabaseService } from '../database/database.module.js';
import type { RecordRecommendationEventDto } from './recommendations.schemas.js';
import type {
  CustomerRecommendationsResponseDto,
  RecommendationEventResponseDto,
  RecommendationStrategy,
  RecommendedMenuItemDto,
  SubstitutesResponseDto,
} from './recommendations.types.js';

export const RECOMMENDATIONS_REPOSITORY = Symbol('RECOMMENDATIONS_REPOSITORY');

export interface RecommendationsRepository {
  getPersonalizedForCustomer(params: {
    customerId: string;
    limit: number;
    categoryId?: string;
    excludeIds?: string[];
  }): Promise<CustomerRecommendationsResponseDto>;
  getPublicPopular(params: {
    limit: number;
    categoryId?: string;
    excludeIds?: string[];
  }): Promise<CustomerRecommendationsResponseDto>;
  getSubstitutesForItem(
    menuItemId: string,
    limit: number,
  ): Promise<SubstitutesResponseDto>;
  recordInteractionEvent(
    customerId: string | null,
    dto: RecordRecommendationEventDto,
  ): Promise<RecommendationEventResponseDto>;
}

interface PurchasableMenuRow {
  id: string;
  sku: string;
  name_ar: string;
  name_en: string | null;
  description_ar: string | null;
  category_id: string;
  category_name_ar: string;
  price: string | number;
  prep_time_minutes: number;
  calories: number | null;
  image_url: string | null;
  average_rating: string | number;
  ratings_count: number;
  popularity_score: string | number;
  tags: string[];
  allergens: string[];
  global_order_qty: string | number;
  max_producible_portions: number | null;
}

interface CustomerItemHistoryRow {
  menu_item_id: string;
  category_id: string;
  order_count: string | number;
  total_qty: string | number;
  last_ordered_at: Date | string;
}

interface CustomerRatingRow {
  menu_item_id: string;
  category_id: string;
  avg_rating: string | number;
  rating_count: string | number;
}

interface CustomerInteractionRow {
  menu_item_id: string;
  clicked_cnt: string | number;
  cart_cnt: string | number;
  ordered_cnt: string | number;
  dismissed_cnt: string | number;
}

function toNum(v: string | number | null | undefined): number {
  if (v === null || v === undefined) return 0;
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
}

@Injectable()
export class PgRecommendationsRepository implements RecommendationsRepository {
  constructor(private readonly database: DatabaseService) {}

  /**
   * يجلب الأصناف المتاحة والنشطة والقابلة للشراء فعلياً فقط بعد فحص توفر مكونات BOM في المخزون الحي.
   */
  private async fetchPurchasableItems(
    options?: { categoryId?: string; excludeIds?: string[] },
  ): Promise<PurchasableMenuRow[]> {
    const conditions: string[] = [
      'mi.is_available = true',
      'mc.is_active = true',
      // التحقق الصارم من توفر كافة المكونات الإلزامية في الوصفة بمخزون يكفي لتحضير حصة واحدة على الأقل
      `NOT EXISTS (
        SELECT 1
        FROM public.menu_item_ingredients req
        LEFT JOIN public.inventory_stock st ON st.ingredient_id = req.ingredient_id
        WHERE req.menu_item_id = mi.id
          AND req.is_optional = false
          AND COALESCE(st.on_hand_qty - st.reserved_qty, 0)
              < ROUND(req.quantity_required * (1 + req.waste_factor_pct / 100.0), 3)
      )`,
    ];
    const params: unknown[] = [];
    let idx = 1;

    if (options?.categoryId) {
      conditions.push(`mi.category_id = $${idx++}`);
      params.push(options.categoryId);
    }
    if (options?.excludeIds && options.excludeIds.length > 0) {
      conditions.push(`NOT (mi.id = ANY($${idx++}::uuid[]))`);
      params.push(options.excludeIds);
    }

    const res = await this.database.query<PurchasableMenuRow>(
      `
      WITH global_orders AS (
        SELECT
          oi.menu_item_id,
          COALESCE(SUM(oi.quantity), 0) AS global_order_qty
        FROM public.order_items oi
        JOIN public.orders o ON o.id = oi.order_id
        WHERE o.order_status <> 'cancelled'
          AND oi.item_status <> 'cancelled'
        GROUP BY oi.menu_item_id
      ),
      bom_capacity AS (
        SELECT
          mii.menu_item_id,
          MIN(
            FLOOR(
              COALESCE(st.on_hand_qty - st.reserved_qty, 0)
              / NULLIF(ROUND(mii.quantity_required * (1 + mii.waste_factor_pct / 100.0), 3), 0)
            )
          )::integer AS max_portions,
          ARRAY_REMOVE(ARRAY_AGG(DISTINCT NULLIF(btrim(ing.allergen_info), '')), NULL) AS allergens
        FROM public.menu_item_ingredients mii
        JOIN public.ingredients ing ON ing.id = mii.ingredient_id
        LEFT JOIN public.inventory_stock st ON st.ingredient_id = mii.ingredient_id
        WHERE mii.is_optional = false
        GROUP BY mii.menu_item_id
      )
      SELECT
        mi.id,
        mi.sku,
        mi.name_ar,
        mi.name_en,
        mi.description_ar,
        mi.category_id,
        mc.name_ar AS category_name_ar,
        mi.price,
        mi.prep_time_minutes,
        mi.calories,
        mi.image_url,
        mi.average_rating,
        mi.ratings_count,
        mi.popularity_score,
        mi.tags,
        COALESCE(bc.allergens, '{}'::text[]) AS allergens,
        COALESCE(go.global_order_qty, 0) AS global_order_qty,
        bc.max_portions AS max_producible_portions
      FROM public.menu_items mi
      JOIN public.menu_categories mc ON mc.id = mi.category_id
      LEFT JOIN global_orders go ON go.menu_item_id = mi.id
      LEFT JOIN bom_capacity bc ON bc.menu_item_id = mi.id
      WHERE ${conditions.join(' AND ')}
      `,
      params,
    );

    return res.rows;
  }

  private filterOutCustomerAllergies(
    rows: PurchasableMenuRow[],
    allergies: string[],
  ): PurchasableMenuRow[] {
    if (allergies.length === 0) return rows;
    const normalizedAllergies = allergies
      .map((a) => a.trim().toLowerCase())
      .filter((a) => a.length > 0);
    if (normalizedAllergies.length === 0) return rows;

    return rows.filter((row) => {
      const itemAllergens = (row.allergens ?? []).map((a) => a.toLowerCase());
      return !normalizedAllergies.some((allergy) =>
        itemAllergens.some((ia) => ia.includes(allergy) || allergy.includes(ia)),
      );
    });
  }

  private toDto(
    row: PurchasableMenuRow,
    strategy: RecommendationStrategy,
    score: number,
    rankPosition: number,
    reasonAr: string,
  ): RecommendedMenuItemDto {
    return {
      menuItemId: row.id,
      sku: row.sku,
      nameAr: row.name_ar,
      nameEn: row.name_en ?? null,
      descriptionAr: row.description_ar ?? null,
      categoryId: row.category_id,
      categoryNameAr: row.category_name_ar,
      price: toNum(row.price),
      prepTimeMinutes: Number(row.prep_time_minutes),
      calories:
        row.calories !== null && row.calories !== undefined
          ? Number(row.calories)
          : null,
      imageUrl: row.image_url ?? null,
      averageRating: toNum(row.average_rating),
      ratingsCount: Number(row.ratings_count),
      tags: Array.isArray(row.tags) ? row.tags : [],
      allergens: Array.isArray(row.allergens) ? row.allergens : [],
      strategy,
      score: Number(Math.max(0, Math.min(999.999, score)).toFixed(3)),
      rankPosition,
      reasonAr,
      isPurchasable: true,
      maxProduciblePortions:
        row.max_producible_portions !== null &&
        row.max_producible_portions !== undefined
          ? Number(row.max_producible_portions)
          : null,
    };
  }

  async getPublicPopular(params: {
    limit: number;
    categoryId?: string;
    excludeIds?: string[];
  }): Promise<CustomerRecommendationsResponseDto> {
    const candidates = await this.fetchPurchasableItems({
      categoryId: params.categoryId,
      excludeIds: params.excludeIds,
    });

    const maxGlobalQty = Math.max(
      1,
      ...candidates.map((c) => toNum(c.global_order_qty)),
    );

    const scored = candidates
      .map((row) => {
        const orderNorm = (toNum(row.global_order_qty) / maxGlobalQty) * 55;
        const ratingBonus =
          row.ratings_count > 0 ? (toNum(row.average_rating) / 5) * 30 : 12;
        const popBonus = Math.min(15, toNum(row.popularity_score) * 0.15);
        const total = orderNorm + ratingBonus + popBonus;
        const reasonAr =
          toNum(row.global_order_qty) > 0
            ? 'من الأصناف الأكثر طلباً وتقييماً في المطعم'
            : toNum(row.average_rating) >= 4
              ? 'صنف مميز بتقييمات مرتفعة من الزبائن'
              : 'مختار من قائمة المطعم المتاحة حالياً';
        return { row, score: total, reasonAr };
      })
      .sort(
        (a, b) =>
          b.score - a.score ||
          toNum(b.row.global_order_qty) - toNum(a.row.global_order_qty) ||
          toNum(b.row.average_rating) - toNum(a.row.average_rating),
      )
      .slice(0, params.limit);

    return {
      customerId: null,
      mode: 'cold_start',
      basedOnOrdersCount: 0,
      basedOnReviewsCount: 0,
      items: scored.map((entry, idx) =>
        this.toDto(
          entry.row,
          'popular_fallback',
          entry.score,
          idx + 1,
          entry.reasonAr,
        ),
      ),
      generatedAt: new Date().toISOString(),
    };
  }

  async getPersonalizedForCustomer(params: {
    customerId: string;
    limit: number;
    categoryId?: string;
    excludeIds?: string[];
  }): Promise<CustomerRecommendationsResponseDto> {
    const [
      allPurchasable,
      profileRes,
      historyRes,
      ratingsRes,
      interactionsRes,
    ] = await Promise.all([
      this.fetchPurchasableItems({
        categoryId: params.categoryId,
        excludeIds: params.excludeIds,
      }),
      this.database.query<{
        favorite_category_id: string | null;
        allergies: string[] | null;
        dietary_preferences: string[] | null;
      }>(
        `
        SELECT favorite_category_id, allergies, dietary_preferences
        FROM public.customer_profiles
        WHERE user_id = $1
        `,
        [params.customerId],
      ),
      this.database.query<CustomerItemHistoryRow>(
        `
        SELECT
          oi.menu_item_id,
          mi.category_id,
          COUNT(DISTINCT o.id) AS order_count,
          SUM(oi.quantity) AS total_qty,
          MAX(o.placed_at) AS last_ordered_at
        FROM public.orders o
        JOIN public.order_items oi ON oi.order_id = o.id
        JOIN public.menu_items mi ON mi.id = oi.menu_item_id
        WHERE o.customer_id = $1
          AND o.order_status <> 'cancelled'
          AND oi.item_status <> 'cancelled'
        GROUP BY oi.menu_item_id, mi.category_id
        `,
        [params.customerId],
      ),
      this.database.query<CustomerRatingRow>(
        `
        SELECT
          ir.menu_item_id,
          mi.category_id,
          AVG(ir.rating) AS avg_rating,
          COUNT(*) AS rating_count
        FROM public.item_reviews ir
        JOIN public.menu_items mi ON mi.id = ir.menu_item_id
        WHERE ir.customer_id = $1
        GROUP BY ir.menu_item_id, mi.category_id
        `,
        [params.customerId],
      ),
      this.database.query<CustomerInteractionRow>(
        `
        SELECT
          menu_item_id,
          COUNT(*) FILTER (WHERE event_type = 'clicked') AS clicked_cnt,
          COUNT(*) FILTER (WHERE event_type = 'added_to_cart') AS cart_cnt,
          COUNT(*) FILTER (WHERE event_type = 'ordered') AS ordered_cnt,
          COUNT(*) FILTER (WHERE event_type = 'dismissed') AS dismissed_cnt
        FROM public.recommendation_events
        WHERE customer_id = $1
          AND created_at >= now() - interval '90 days'
        GROUP BY menu_item_id
        `,
        [params.customerId],
      ),
    ]);

    const profile = profileRes.rows[0];
    const safeCandidates = this.filterOutCustomerAllergies(
      allPurchasable,
      profile?.allergies ?? [],
    );

    const historyRows = historyRes.rows;
    const ratingRows = ratingsRes.rows;
    const interactionRows = interactionsRes.rows;

    const totalCustomerOrders = historyRows.reduce(
      (sum, r) => sum + toNum(r.order_count),
      0,
    );
    const totalCustomerReviews = ratingRows.reduce(
      (sum, r) => sum + toNum(r.rating_count),
      0,
    );

    const maxGlobalQty = Math.max(
      1,
      ...safeCandidates.map((c) => toNum(c.global_order_qty)),
    );

    // خرائط التفضيلات والتقييمات والتفاعلات
    const itemOrderCount = new Map<string, number>();
    const categoryOrderWeight = new Map<string, number>();
    for (const h of historyRows) {
      const qty = toNum(h.total_qty);
      itemOrderCount.set(h.menu_item_id, qty);
      categoryOrderWeight.set(
        h.category_id,
        (categoryOrderWeight.get(h.category_id) ?? 0) + qty,
      );
    }

    const itemUserRating = new Map<string, number>();
    const categoryUserRatingSum = new Map<
      string,
      { sum: number; count: number }
    >();
    for (const r of ratingRows) {
      const avg = toNum(r.avg_rating);
      itemUserRating.set(r.menu_item_id, avg);
      const curr = categoryUserRatingSum.get(r.category_id) ?? {
        sum: 0,
        count: 0,
      };
      curr.sum += avg;
      curr.count += 1;
      categoryUserRatingSum.set(r.category_id, curr);
    }

    const interactionMap = new Map<string, CustomerInteractionRow>();
    for (const ev of interactionRows) {
      interactionMap.set(ev.menu_item_id, ev);
    }

    const isColdStart =
      totalCustomerOrders === 0 &&
      totalCustomerReviews === 0 &&
      interactionRows.length === 0;

    const maxCatWeight = Math.max(1, ...categoryOrderWeight.values());
    const dietaryPrefs = (profile?.dietary_preferences ?? []).map((p) =>
      p.trim().toLowerCase(),
    );

    const scored = safeCandidates
      .map((row) => {
        const globalPop = (toNum(row.global_order_qty) / maxGlobalQty) * 35;
        const globalRating =
          row.ratings_count > 0 ? (toNum(row.average_rating) / 5) * 20 : 8;
        const basePop = Math.min(10, toNum(row.popularity_score) * 0.1);

        let score = globalPop + globalRating + basePop;
        let strategy: RecommendationStrategy = 'popular_fallback';
        let reasonAr = 'من الأطباق الأكثر طلباً وتقييماً لدى زبائن المطعم';

        if (!isColdStart) {
          const orderedQty = itemOrderCount.get(row.id) ?? 0;
          const catWeight = categoryOrderWeight.get(row.category_id) ?? 0;
          const myRating = itemUserRating.get(row.id);
          const catRatingEntry = categoryUserRatingSum.get(row.category_id);
          const inter = interactionMap.get(row.id);

          // 1. سجل الطلبات السابقة
          if (orderedQty > 0) {
            score += Math.min(45, 22 + orderedQty * 5);
            strategy = 'personalized_history';
            reasonAr = 'بناءً على سجل طلباتك السابقة';
          } else if (catWeight > 0) {
            score += (catWeight / maxCatWeight) * 32;
            strategy = 'category_affinity';
            reasonAr = `متوافق مع اهتمامك بفئة ${row.category_name_ar}`;
          }

          // 2. تأثير التقييمات (UC-14 -> تحسين التوصيات)
          if (myRating !== undefined) {
            if (myRating >= 4) {
              score += (myRating - 3) * 18;
              strategy = 'personalized_history';
              reasonAr = 'قيّمته بدرجة عالية في طلباتك السابقة';
            } else if (myRating <= 2) {
              // خفض حاد للأصناف التي لم تنل إعجاب الزبون
              score -= (3 - myRating) * 40;
            }
          } else if (catRatingEntry && catRatingEntry.count > 0) {
            const catAvg = catRatingEntry.sum / catRatingEntry.count;
            if (catAvg >= 4) {
              score += 12;
              if (strategy === 'popular_fallback') {
                strategy = 'category_affinity';
                reasonAr = `من فئة ${row.category_name_ar} التي حازت تقييماتك المرتفعة`;
              }
            }
          }

          // 3. تفضيلات الفئة والنظام الغذائي
          if (profile?.favorite_category_id === row.category_id) {
            score += 12;
            if (strategy === 'popular_fallback') {
              strategy = 'category_affinity';
              reasonAr = `من فئتك المفضلة (${row.category_name_ar})`;
            }
          }
          if (dietaryPrefs.length > 0 && Array.isArray(row.tags)) {
            const lowerTags = row.tags.map((t) => t.toLowerCase());
            if (
              dietaryPrefs.some((dp) =>
                lowerTags.some((lt) => lt.includes(dp) || dp.includes(lt)),
              )
            ) {
              score += 10;
            }
          }

          // 4. تأثير التفاعلات المسجلة (recommendation_events)
          if (inter) {
            const boost =
              toNum(inter.clicked_cnt) * 4 +
              toNum(inter.cart_cnt) * 10 +
              toNum(inter.ordered_cnt) * 15;
            const penalty = toNum(inter.dismissed_cnt) * 30;
            score += Math.min(35, boost) - penalty;
            if (boost > penalty && strategy === 'popular_fallback') {
              strategy = 'personalized_history';
              reasonAr = 'بناءً على اختياراتك وتفاعلاتك الأخيرة';
            }
          }
        }

        return { row, strategy, score, reasonAr };
      })
      // استبعاد الأصناف التي هبطت نقاطها بشكل سالب نتيجة تقييم 1 نجمة أو تجاهل متكرر
      .filter((entry) => entry.score > -10)
      .sort(
        (a, b) =>
          b.score - a.score ||
          toNum(b.row.average_rating) - toNum(a.row.average_rating) ||
          toNum(b.row.global_order_qty) - toNum(a.row.global_order_qty),
      )
      .slice(0, params.limit);

    return {
      customerId: params.customerId,
      mode: isColdStart ? 'cold_start' : 'personalized',
      basedOnOrdersCount: totalCustomerOrders,
      basedOnReviewsCount: totalCustomerReviews,
      items: scored.map((entry, idx) =>
        this.toDto(
          entry.row,
          entry.strategy,
          Math.max(0, entry.score),
          idx + 1,
          entry.reasonAr,
        ),
      ),
      generatedAt: new Date().toISOString(),
    };
  }

  async getSubstitutesForItem(
    menuItemId: string,
    limit: number,
  ): Promise<SubstitutesResponseDto> {
    const targetRes = await this.database.query<{
      id: string;
      name_ar: string;
      category_id: string;
      price: string | number;
      tags: string[];
    }>(
      `
      SELECT id, name_ar, category_id, price, tags
      FROM public.menu_items
      WHERE id = $1
      `,
      [menuItemId],
    );

    if (targetRes.rowCount === 0) {
      throw new NotFoundException({
        statusCode: 404,
        errorCode: 'MENU_ITEM_NOT_FOUND',
        message: 'الصنف المطلوب البحث عن بدائل له غير موجود',
      });
    }

    const target = targetRes.rows[0];
    const targetPrice = Math.max(1, toNum(target.price));
    const targetTags = new Set(
      (target.tags ?? []).map((t) => t.toLowerCase().trim()),
    );

    const candidates = await this.fetchPurchasableItems({
      excludeIds: [menuItemId],
    });

    const scored = candidates
      .map((row) => {
        const sameCategoryBonus = row.category_id === target.category_id ? 50 : 0;
        const priceDiffRatio = Math.abs(toNum(row.price) - targetPrice) / targetPrice;
        const priceCloseness = Math.max(0, 25 * (1 - Math.min(1, priceDiffRatio)));
        const tagMatches = (row.tags ?? []).filter((t) =>
          targetTags.has(t.toLowerCase().trim()),
        ).length;
        const tagBonus = Math.min(15, tagMatches * 5);
        const ratingBonus =
          row.ratings_count > 0 ? (toNum(row.average_rating) / 5) * 10 : 4;
        const total = sameCategoryBonus + priceCloseness + tagBonus + ratingBonus;
        const reasonAr =
          row.category_id === target.category_id
            ? `بديل متاح من نفس الفئة (${row.category_name_ar}) بسعر قريب`
            : 'بديل مشابه متاح حالياً للتحضير الفوري';
        return { row, score: total, reasonAr };
      })
      .sort((a, b) => b.score - a.score)
      .slice(0, limit);

    return {
      unavailableMenuItemId: target.id,
      unavailableMenuItemNameAr: target.name_ar,
      substitutes: scored.map((entry, idx) =>
        this.toDto(
          entry.row,
          'out_of_stock_substitute',
          entry.score,
          idx + 1,
          entry.reasonAr,
        ),
      ),
    };
  }

  async recordInteractionEvent(
    customerId: string | null,
    dto: RecordRecommendationEventDto,
  ): Promise<RecommendationEventResponseDto> {
    const itemExists = await this.database.query<{ id: string }>(
      'SELECT id FROM public.menu_items WHERE id = $1',
      [dto.menuItemId],
    );
    if (itemExists.rowCount === 0) {
      throw new NotFoundException({
        statusCode: 404,
        errorCode: 'MENU_ITEM_NOT_FOUND',
        message: 'الصنف المحدد لتسجيل التفاعل غير موجود',
      });
    }

    const res = await this.database.query<{
      id: string;
      customer_id: string | null;
      menu_item_id: string;
      event_type: RecommendationEventResponseDto['eventType'];
      strategy: RecommendationStrategy;
      created_at: Date | string;
    }>(
      `
      INSERT INTO public.recommendation_events (
        customer_id,
        menu_item_id,
        substituted_for_item_id,
        order_id,
        strategy,
        decision_source,
        score,
        rank_position,
        event_type,
        context_payload
      )
      VALUES (
        $1,
        $2,
        $3,
        $4,
        $5::public.recommendation_strategy,
        'statistical_rule'::public.ai_decision_source,
        $6,
        $7,
        $8::public.recommendation_action,
        $9::jsonb
      )
      RETURNING id, customer_id, menu_item_id, event_type, strategy, created_at
      `,
      [
        customerId,
        dto.menuItemId,
        dto.substitutedForItemId ?? null,
        dto.orderId ?? null,
        dto.strategy ?? 'personalized_history',
        dto.score ?? 0,
        dto.rankPosition ?? 1,
        dto.eventType,
        JSON.stringify(dto.contextPayload ?? {}),
      ],
    );

    const row = res.rows[0];
    return {
      id: row.id,
      customerId: row.customer_id ?? null,
      menuItemId: row.menu_item_id,
      eventType: row.event_type,
      strategy: row.strategy,
      createdAt:
        row.created_at instanceof Date
          ? row.created_at.toISOString()
          : new Date(row.created_at).toISOString(),
    };
  }
}
