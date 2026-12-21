import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type pg from 'pg';
import type { AuthenticatedUser } from '../auth/auth.types.js';
import { DatabaseService } from '../database/database.module.js';
import type {
  ListReviewsQueryDto,
  SubmitOrderReviewDto,
} from './reviews.schemas.js';
import type {
  ItemReviewDto,
  OrderReviewDto,
  PaginatedReviewsDto,
  PublicMenuItemReviewsDto,
  ReviewEligibleOrderDto,
  ReviewsSummaryDto,
  SentimentAnalysisResult,
  SentimentLabel,
} from './reviews.types.js';

export const REVIEWS_REPOSITORY = Symbol('REVIEWS_REPOSITORY');

export interface ReviewsRepository {
  listEligibleOrdersForCustomer(
    customerId: string,
  ): Promise<ReviewEligibleOrderDto[]>;
  findOrderReviewByOrderId(
    actor: AuthenticatedUser,
    orderId: string,
  ): Promise<OrderReviewDto | null>;
  submitOrderReviewAtomic(
    actor: AuthenticatedUser,
    orderId: string,
    dto: SubmitOrderReviewDto,
    sentiment: SentimentAnalysisResult,
  ): Promise<OrderReviewDto>;
  listReviews(query: ListReviewsQueryDto): Promise<PaginatedReviewsDto>;
  getReviewsSummary(): Promise<ReviewsSummaryDto>;
  markReviewFollowedUp(
    actor: AuthenticatedUser,
    reviewId: string,
    notes?: string | null,
  ): Promise<OrderReviewDto>;
  getPublicMenuItemReviews(
    menuItemId: string,
  ): Promise<PublicMenuItemReviewsDto>;
}

interface OrderReviewRow {
  id: string;
  order_id: string;
  order_number: string;
  customer_id: string;
  customer_name: string;
  service_rating: number;
  overall_rating: number;
  comment: string | null;
  sentiment_label: SentimentLabel | null;
  sentiment_score: string | number | null;
  requires_manager_followup: boolean;
  followed_up_by: string | null;
  followed_up_by_name: string | null;
  followed_up_at: Date | string | null;
  created_at: Date | string;
  updated_at: Date | string;
}

interface ItemReviewRow {
  id: string;
  order_review_id: string;
  order_item_id: string;
  menu_item_id: string;
  menu_item_name_ar: string;
  customer_id: string;
  customer_name: string;
  rating: number;
  comment: string | null;
  created_at: Date | string;
}

function toIso(val: Date | string | null | undefined): string | null {
  if (!val) return null;
  return val instanceof Date ? val.toISOString() : new Date(val).toISOString();
}

function toNum(val: string | number | null | undefined): number {
  if (val === null || val === undefined) return 0;
  const n = Number(val);
  return Number.isFinite(n) ? n : 0;
}

interface QueryableClient {
  query<T extends pg.QueryResultRow = pg.QueryResultRow>(
    text: string,
    values?: unknown[],
  ): Promise<pg.QueryResult<T>>;
}

@Injectable()
export class PgReviewsRepository implements ReviewsRepository {
  constructor(private readonly database: DatabaseService) {}

  private mapItemReview(row: ItemReviewRow): ItemReviewDto {
    return {
      id: row.id,
      orderReviewId: row.order_review_id,
      orderItemId: row.order_item_id,
      menuItemId: row.menu_item_id,
      menuItemNameAr: row.menu_item_name_ar,
      customerId: row.customer_id,
      customerName: row.customer_name,
      rating: Number(row.rating),
      comment: row.comment ?? null,
      createdAt: toIso(row.created_at) ?? new Date().toISOString(),
    };
  }

  private mapOrderReview(
    row: OrderReviewRow,
    items: ItemReviewDto[],
  ): OrderReviewDto {
    return {
      id: row.id,
      orderId: row.order_id,
      orderNumber: row.order_number,
      customerId: row.customer_id,
      customerName: row.customer_name,
      serviceRating: Number(row.service_rating),
      overallRating: Number(row.overall_rating),
      comment: row.comment ?? null,
      sentimentLabel: row.sentiment_label ?? null,
      sentimentScore:
        row.sentiment_score === null || row.sentiment_score === undefined
          ? null
          : toNum(row.sentiment_score),
      requiresManagerFollowup: Boolean(row.requires_manager_followup),
      followedUpBy: row.followed_up_by ?? null,
      followedUpByName: row.followed_up_by_name ?? null,
      followedUpAt: toIso(row.followed_up_at),
      createdAt: toIso(row.created_at) ?? new Date().toISOString(),
      updatedAt: toIso(row.updated_at) ?? new Date().toISOString(),
      itemReviews: items,
    };
  }

  private async hydrateReviews(
    client: QueryableClient,
    rows: OrderReviewRow[],
  ): Promise<OrderReviewDto[]> {
    if (rows.length === 0) return [];
    const ids = rows.map((r) => r.id);
    const itemsRes = await client.query<ItemReviewRow>(
      `
      SELECT
        ir.id,
        ir.order_review_id,
        ir.order_item_id,
        ir.menu_item_id,
        mi.name_ar AS menu_item_name_ar,
        ir.customer_id,
        u.full_name AS customer_name,
        ir.rating,
        ir.comment,
        ir.created_at
      FROM public.item_reviews ir
      JOIN public.menu_items mi ON mi.id = ir.menu_item_id
      JOIN public.users u ON u.id = ir.customer_id
      WHERE ir.order_review_id = ANY($1::uuid[])
      ORDER BY ir.created_at ASC
      `,
      [ids],
    );

    const byReview = new Map<string, ItemReviewDto[]>();
    for (const r of itemsRes.rows) {
      const list = byReview.get(r.order_review_id) ?? [];
      list.push(this.mapItemReview(r));
      byReview.set(r.order_review_id, list);
    }

    return rows.map((row) =>
      this.mapOrderReview(row, byReview.get(row.id) ?? []),
    );
  }

  async listEligibleOrdersForCustomer(
    customerId: string,
  ): Promise<ReviewEligibleOrderDto[]> {
    const ordersRes = await this.database.query<{
      order_id: string;
      order_number: string;
      order_status: string;
      total_amount: string | number;
      placed_at: Date | string;
      delivered_at: Date | string | null;
      existing_review_id: string | null;
      existing_overall_rating: number | null;
    }>(
      `
      SELECT
        o.id AS order_id,
        o.order_number,
        o.order_status::text AS order_status,
        o.total_amount,
        o.placed_at,
        COALESCE(o.completed_at, o.served_at) AS delivered_at,
        rev.id AS existing_review_id,
        rev.overall_rating AS existing_overall_rating
      FROM public.orders o
      LEFT JOIN public.order_reviews rev ON rev.order_id = o.id
      WHERE o.customer_id = $1
        AND o.order_status IN ('served', 'completed')
      ORDER BY COALESCE(o.completed_at, o.served_at, o.placed_at) DESC
      LIMIT 30
      `,
      [customerId],
    );

    if (ordersRes.rows.length === 0) return [];

    const orderIds = ordersRes.rows.map((r) => r.order_id);
    const itemsRes = await this.database.query<{
      order_id: string;
      order_item_id: string;
      menu_item_id: string;
      name_ar: string;
      image_url: string | null;
      quantity: number;
      unit_price: string | number;
    }>(
      `
      SELECT
        oi.order_id,
        oi.id AS order_item_id,
        oi.menu_item_id,
        mi.name_ar,
        mi.image_url,
        oi.quantity,
        oi.unit_price
      FROM public.order_items oi
      JOIN public.menu_items mi ON mi.id = oi.menu_item_id
      WHERE oi.order_id = ANY($1::uuid[])
        AND oi.item_status <> 'cancelled'
      ORDER BY oi.created_at ASC
      `,
      [orderIds],
    );

    const byOrder = new Map<string, ReviewEligibleOrderDto['items']>();
    for (const row of itemsRes.rows) {
      const arr = byOrder.get(row.order_id) ?? [];
      arr.push({
        orderItemId: row.order_item_id,
        menuItemId: row.menu_item_id,
        nameAr: row.name_ar,
        imageUrl: row.image_url ?? null,
        quantity: Number(row.quantity),
        unitPrice: toNum(row.unit_price),
      });
      byOrder.set(row.order_id, arr);
    }

    return ordersRes.rows.map((o) => ({
      orderId: o.order_id,
      orderNumber: o.order_number,
      orderStatus: o.order_status,
      totalAmount: toNum(o.total_amount),
      placedAt: toIso(o.placed_at) ?? new Date().toISOString(),
      deliveredAt: toIso(o.delivered_at),
      isReviewed: Boolean(o.existing_review_id),
      existingReviewId: o.existing_review_id ?? null,
      existingOverallRating:
        o.existing_overall_rating !== null &&
        o.existing_overall_rating !== undefined
          ? Number(o.existing_overall_rating)
          : null,
      items: byOrder.get(o.order_id) ?? [],
    }));
  }

  async findOrderReviewByOrderId(
    actor: AuthenticatedUser,
    orderId: string,
  ): Promise<OrderReviewDto | null> {
    const orderCheck = await this.database.query<{
      id: string;
      customer_id: string | null;
    }>('SELECT id, customer_id FROM public.orders WHERE id = $1', [orderId]);

    if (orderCheck.rowCount === 0) {
      throw new NotFoundException({
        statusCode: 404,
        errorCode: 'ORDER_NOT_FOUND',
        message: 'الطلب المطلوب غير موجود',
      });
    }

    const ord = orderCheck.rows[0];
    if (actor.role === 'customer' && ord.customer_id !== actor.id) {
      throw new ForbiddenException({
        statusCode: 403,
        errorCode: 'REVIEW_ACCESS_DENIED',
        message: 'لا تملك صلاحية الاطلاع على تقييم هذا الطلب',
      });
    }

    const res = await this.database.query<OrderReviewRow>(
      `
      SELECT
        r.id,
        r.order_id,
        o.order_number,
        r.customer_id,
        cu.full_name AS customer_name,
        r.service_rating,
        r.overall_rating,
        r.comment,
        r.sentiment_label,
        r.sentiment_score,
        r.requires_manager_followup,
        r.followed_up_by,
        fu.full_name AS followed_up_by_name,
        r.followed_up_at,
        r.created_at,
        r.updated_at
      FROM public.order_reviews r
      JOIN public.orders o ON o.id = r.order_id
      JOIN public.users cu ON cu.id = r.customer_id
      LEFT JOIN public.users fu ON fu.id = r.followed_up_by
      WHERE r.order_id = $1
      `,
      [orderId],
    );

    if (res.rowCount === 0) return null;
    const hydrated = await this.hydrateReviews(this.database, res.rows);
    return hydrated[0] ?? null;
  }

  async submitOrderReviewAtomic(
    actor: AuthenticatedUser,
    orderId: string,
    dto: SubmitOrderReviewDto,
    sentiment: SentimentAnalysisResult,
  ): Promise<OrderReviewDto> {
    return this.database.withTransaction(async (client) => {
      const ordRes = await client.query<{
        id: string;
        order_number: string;
        customer_id: string | null;
        order_status: string;
      }>(
        `
        SELECT id, order_number, customer_id, order_status::text AS order_status
        FROM public.orders
        WHERE id = $1
        FOR UPDATE
        `,
        [orderId],
      );

      if (ordRes.rowCount === 0) {
        throw new NotFoundException({
          statusCode: 404,
          errorCode: 'ORDER_NOT_FOUND',
          message: 'الطلب المطلوب غير موجود',
        });
      }

      const order = ordRes.rows[0];
      if (order.customer_id !== actor.id) {
        throw new ForbiddenException({
          statusCode: 403,
          errorCode: 'REVIEW_ORDER_OWNERSHIP_REQUIRED',
          message: 'يمكن لصاحب الطلب فقط تقييم الطلب والأصناف المستلمة',
        });
      }

      if (order.order_status !== 'served' && order.order_status !== 'completed') {
        throw new ConflictException({
          statusCode: 409,
          errorCode: 'ORDER_NOT_DELIVERED',
          message:
            'لا يمكن تقييم الطلب قبل اكتمال تحضيره وتسليمه للزبون فعلياً',
        });
      }

      const existingRes = await client.query<{ id: string }>(
        'SELECT id FROM public.order_reviews WHERE order_id = $1',
        [orderId],
      );
      if ((existingRes.rowCount ?? 0) > 0) {
        throw new ConflictException({
          statusCode: 409,
          errorCode: 'ORDER_ALREADY_REVIEWED',
          message: 'تم إرسال تقييم هذا الطلب مسبقاً',
        });
      }

      const itemsRes = await client.query<{
        id: string;
        menu_item_id: string;
      }>(
        `
        SELECT id, menu_item_id
        FROM public.order_items
        WHERE order_id = $1
          AND item_status <> 'cancelled'
        `,
        [orderId],
      );

      const validItemMap = new Map<string, string>();
      for (const item of itemsRes.rows) {
        validItemMap.set(item.id, item.menu_item_id);
      }

      const seenOrderItems = new Set<string>();
      for (const ratingEntry of dto.itemRatings) {
        if (!validItemMap.has(ratingEntry.orderItemId)) {
          throw new BadRequestException({
            statusCode: 400,
            errorCode: 'INVALID_ORDER_ITEM_FOR_REVIEW',
            message: 'أحد الأصناف المحددة للتقييم لا ينتمي لهذا الطلب',
          });
        }
        if (seenOrderItems.has(ratingEntry.orderItemId)) {
          throw new BadRequestException({
            statusCode: 400,
            errorCode: 'DUPLICATE_ITEM_RATING',
            message: 'لا يمكن تكرار تقييم الصنف نفسه مرتين في نفس الطلب',
          });
        }
        seenOrderItems.add(ratingEntry.orderItemId);
      }

      const avgItemRating =
        dto.itemRatings.reduce((sum, r) => sum + r.rating, 0) /
        dto.itemRatings.length;
      const computedOverall =
        dto.overallRating ??
        Math.max(
          1,
          Math.min(5, Math.round((dto.serviceRating + avgItemRating) / 2)),
        );

      const insertedOrderReview = await client.query<{ id: string }>(
        `
        INSERT INTO public.order_reviews (
          order_id,
          customer_id,
          service_rating,
          overall_rating,
          comment,
          sentiment_label,
          sentiment_score,
          requires_manager_followup
        )
        VALUES ($1, $2, $3, $4, $5, $6::public.sentiment_category, $7, $8)
        RETURNING id
        `,
        [
          orderId,
          actor.id,
          dto.serviceRating,
          computedOverall,
          dto.comment?.trim() || null,
          sentiment.label,
          sentiment.score,
          sentiment.requiresManagerFollowup,
        ],
      );

      const orderReviewId = insertedOrderReview.rows[0].id;

      // إدراج تقييم كل صنف -> يُفعّل تلقائياً المشغّل trg_item_reviews_sync_menu_rating
      for (const ratingEntry of dto.itemRatings) {
        const menuItemId = validItemMap.get(ratingEntry.orderItemId)!;
        await client.query(
          `
          INSERT INTO public.item_reviews (
            order_review_id,
            order_item_id,
            menu_item_id,
            customer_id,
            rating,
            comment
          )
          VALUES ($1, $2, $3, $4, $5, $6)
          `,
          [
            orderReviewId,
            ratingEntry.orderItemId,
            menuItemId,
            actor.id,
            ratingEntry.rating,
            ratingEntry.comment?.trim() || null,
          ],
        );
      }

      const fullRes = await client.query<OrderReviewRow>(
        `
        SELECT
          r.id,
          r.order_id,
          o.order_number,
          r.customer_id,
          cu.full_name AS customer_name,
          r.service_rating,
          r.overall_rating,
          r.comment,
          r.sentiment_label,
          r.sentiment_score,
          r.requires_manager_followup,
          r.followed_up_by,
          fu.full_name AS followed_up_by_name,
          r.followed_up_at,
          r.created_at,
          r.updated_at
        FROM public.order_reviews r
        JOIN public.orders o ON o.id = r.order_id
        JOIN public.users cu ON cu.id = r.customer_id
        LEFT JOIN public.users fu ON fu.id = r.followed_up_by
        WHERE r.id = $1
        `,
        [orderReviewId],
      );

      const hydrated = await this.hydrateReviews(client, fullRes.rows);
      return hydrated[0];
    });
  }

  async listReviews(query: ListReviewsQueryDto): Promise<PaginatedReviewsDto> {
    const conditions: string[] = [];
    const params: unknown[] = [];
    let idx = 1;

    if (query.sentiment) {
      conditions.push(`r.sentiment_label = $${idx++}::public.sentiment_category`);
      params.push(query.sentiment);
    }
    if (query.requiresFollowup !== undefined) {
      conditions.push(`r.requires_manager_followup = $${idx++}`);
      params.push(query.requiresFollowup);
    }
    if (query.pendingFollowupOnly) {
      conditions.push(
        `r.requires_manager_followup = true AND r.followed_up_at IS NULL`,
      );
    }
    if (query.minRating !== undefined) {
      conditions.push(`r.overall_rating >= $${idx++}`);
      params.push(query.minRating);
    }
    if (query.maxRating !== undefined) {
      conditions.push(`r.overall_rating <= $${idx++}`);
      params.push(query.maxRating);
    }

    const whereClause =
      conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
    const offset = (query.page - 1) * query.pageSize;

    const countRes = await this.database.query<{ total: string }>(
      `SELECT COUNT(*)::text AS total FROM public.order_reviews r ${whereClause}`,
      params,
    );
    const total = Number(countRes.rows[0]?.total ?? 0);

    const rowsRes = await this.database.query<OrderReviewRow>(
      `
      SELECT
        r.id,
        r.order_id,
        o.order_number,
        r.customer_id,
        cu.full_name AS customer_name,
        r.service_rating,
        r.overall_rating,
        r.comment,
        r.sentiment_label,
        r.sentiment_score,
        r.requires_manager_followup,
        r.followed_up_by,
        fu.full_name AS followed_up_by_name,
        r.followed_up_at,
        r.created_at,
        r.updated_at
      FROM public.order_reviews r
      JOIN public.orders o ON o.id = r.order_id
      JOIN public.users cu ON cu.id = r.customer_id
      LEFT JOIN public.users fu ON fu.id = r.followed_up_by
      ${whereClause}
      ORDER BY r.created_at DESC
      LIMIT $${idx++} OFFSET $${idx++}
      `,
      [...params, query.pageSize, offset],
    );

    const items = await this.hydrateReviews(this.database, rowsRes.rows);
    return {
      items,
      total,
      page: query.page,
      pageSize: query.pageSize,
    };
  }

  async getReviewsSummary(): Promise<ReviewsSummaryDto> {
    const aggRes = await this.database.query<{
      total_reviews: string;
      avg_overall: string | null;
      avg_service: string | null;
      positive_count: string;
      neutral_count: string;
      negative_count: string;
      pending_followups: string;
    }>(
      `
      SELECT
        COUNT(*)::text AS total_reviews,
        ROUND(AVG(overall_rating)::numeric, 2)::text AS avg_overall,
        ROUND(AVG(service_rating)::numeric, 2)::text AS avg_service,
        COUNT(*) FILTER (WHERE sentiment_label = 'positive')::text AS positive_count,
        COUNT(*) FILTER (WHERE sentiment_label = 'neutral')::text AS neutral_count,
        COUNT(*) FILTER (WHERE sentiment_label = 'negative')::text AS negative_count,
        COUNT(*) FILTER (WHERE requires_manager_followup = true AND followed_up_at IS NULL)::text AS pending_followups
      FROM public.order_reviews
      `,
    );

    const agg = aggRes.rows[0];
    const totalReviews = Number(agg?.total_reviews ?? 0);
    const positiveCount = Number(agg?.positive_count ?? 0);
    const neutralCount = Number(agg?.neutral_count ?? 0);
    const negativeCount = Number(agg?.negative_count ?? 0);

    const lowestItemsRes = await this.database.query<{
      id: string;
      name_ar: string;
      average_rating: string | number;
      ratings_count: number;
    }>(
      `
      SELECT id, name_ar, average_rating, ratings_count
      FROM public.menu_items
      WHERE ratings_count > 0
      ORDER BY average_rating ASC, ratings_count DESC
      LIMIT 5
      `,
    );

    const recentNegRes = await this.database.query<OrderReviewRow>(
      `
      SELECT
        r.id,
        r.order_id,
        o.order_number,
        r.customer_id,
        cu.full_name AS customer_name,
        r.service_rating,
        r.overall_rating,
        r.comment,
        r.sentiment_label,
        r.sentiment_score,
        r.requires_manager_followup,
        r.followed_up_by,
        fu.full_name AS followed_up_by_name,
        r.followed_up_at,
        r.created_at,
        r.updated_at
      FROM public.order_reviews r
      JOIN public.orders o ON o.id = r.order_id
      JOIN public.users cu ON cu.id = r.customer_id
      LEFT JOIN public.users fu ON fu.id = r.followed_up_by
      WHERE r.requires_manager_followup = true
      ORDER BY r.followed_up_at NULLS FIRST, r.created_at DESC
      LIMIT 10
      `,
    );

    const recentNegativeReviews = await this.hydrateReviews(
      this.database,
      recentNegRes.rows,
    );

    return {
      totalReviews,
      avgOverallRating: toNum(agg?.avg_overall),
      avgServiceRating: toNum(agg?.avg_service),
      positiveCount,
      neutralCount,
      negativeCount,
      satisfactionPct:
        totalReviews > 0
          ? Number(((positiveCount / totalReviews) * 100).toFixed(1))
          : 0,
      pendingFollowupsCount: Number(agg?.pending_followups ?? 0),
      lowestRatedItems: lowestItemsRes.rows.map((r) => ({
        menuItemId: r.id,
        nameAr: r.name_ar,
        averageRating: toNum(r.average_rating),
        ratingsCount: Number(r.ratings_count),
      })),
      recentNegativeReviews,
    };
  }

  async markReviewFollowedUp(
    actor: AuthenticatedUser,
    reviewId: string,
    notes?: string | null,
  ): Promise<OrderReviewDto> {
    const updRes = await this.database.query<{ id: string }>(
      `
      UPDATE public.order_reviews
         SET followed_up_by = $2,
             followed_up_at = COALESCE(followed_up_at, clock_timestamp()),
             comment = CASE
               WHEN $3::text IS NOT NULL AND char_length(btrim($3::text)) > 0
                 THEN COALESCE(comment, '') || CASE WHEN comment IS NOT NULL AND char_length(btrim(comment)) > 0 THEN E'\n[متابعة الإدارة]: ' ELSE '[متابعة الإدارة]: ' END || btrim($3::text)
               ELSE comment
             END
       WHERE id = $1
       RETURNING id
      `,
      [reviewId, actor.id, notes ?? null],
    );

    if (updRes.rowCount === 0) {
      throw new NotFoundException({
        statusCode: 404,
        errorCode: 'REVIEW_NOT_FOUND',
        message: 'التقييم المطلوب غير موجود',
      });
    }

    const rowRes = await this.database.query<OrderReviewRow>(
      `
      SELECT
        r.id,
        r.order_id,
        o.order_number,
        r.customer_id,
        cu.full_name AS customer_name,
        r.service_rating,
        r.overall_rating,
        r.comment,
        r.sentiment_label,
        r.sentiment_score,
        r.requires_manager_followup,
        r.followed_up_by,
        fu.full_name AS followed_up_by_name,
        r.followed_up_at,
        r.created_at,
        r.updated_at
      FROM public.order_reviews r
      JOIN public.orders o ON o.id = r.order_id
      JOIN public.users cu ON cu.id = r.customer_id
      LEFT JOIN public.users fu ON fu.id = r.followed_up_by
      WHERE r.id = $1
      `,
      [reviewId],
    );

    const hydrated = await this.hydrateReviews(this.database, rowRes.rows);
    return hydrated[0];
  }

  async getPublicMenuItemReviews(
    menuItemId: string,
  ): Promise<PublicMenuItemReviewsDto> {
    const itemRes = await this.database.query<{
      id: string;
      average_rating: string | number;
      ratings_count: number;
    }>(
      `
      SELECT id, average_rating, ratings_count
      FROM public.menu_items
      WHERE id = $1
      `,
      [menuItemId],
    );

    if (itemRes.rowCount === 0) {
      throw new NotFoundException({
        statusCode: 404,
        errorCode: 'MENU_ITEM_NOT_FOUND',
        message: 'الصنف المطلوب غير موجود',
      });
    }

    const reviewsRes = await this.database.query<{
      id: string;
      rating: number;
      comment: string | null;
      full_name: string;
      created_at: Date | string;
    }>(
      `
      SELECT
        ir.id,
        ir.rating,
        ir.comment,
        u.full_name,
        ir.created_at
      FROM public.item_reviews ir
      JOIN public.users u ON u.id = ir.customer_id
      WHERE ir.menu_item_id = $1
      ORDER BY ir.created_at DESC
      LIMIT 20
      `,
      [menuItemId],
    );

    return {
      menuItemId,
      averageRating: toNum(itemRes.rows[0].average_rating),
      ratingsCount: Number(itemRes.rows[0].ratings_count),
      reviews: reviewsRes.rows.map((r) => ({
        id: r.id,
        rating: Number(r.rating),
        comment: r.comment ?? null,
        reviewerFirstName: r.full_name.trim().split(/\s+/)[0] || 'زبون',
        createdAt: toIso(r.created_at) ?? new Date().toISOString(),
      })),
    };
  }
}
