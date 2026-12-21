import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { INestApplication } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Test } from '@nestjs/testing';
import pg from 'pg';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { AppModule } from '../src/app.module.js';
import {
  ROLE_CAPABILITIES,
  ROLE_LABELS_AR,
  type AuthenticatedUser,
  type UserDetailDto,
  type UserRole,
} from '../src/auth/auth.types.js';
import {
  AUTH_GATEWAY,
  type SupabaseAuthGatewayInterface,
  type VerifiedSupabaseTokenUser,
} from '../src/auth/supabase-auth.gateway.js';
import { OperationsRealtimePublisher } from '../src/common/operations-realtime.service.js';
import type { DatabaseSslMode } from '../src/config/configuration.js';
import {
  DatabaseService,
  resolvePgConnection,
} from '../src/database/database.module.js';
import { OrdersRealtimePublisher } from '../src/orders/orders.realtime.js';
import {
  USERS_REPOSITORY,
  type UsersRepository,
} from '../src/users/users.repository.js';

function readEnvVar(key: string): string | null {
  for (const rel of ['.env', 'backend/.env', '../.env']) {
    const full = path.resolve(process.cwd(), rel);
    if (!fs.existsSync(full)) continue;
    for (const line of fs.readFileSync(full, 'utf8').split(/\r?\n/)) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith('#')) continue;
      const eq = trimmed.indexOf('=');
      if (eq > 0 && trimmed.slice(0, eq).trim() === key) {
        const val = trimmed
          .slice(eq + 1)
          .trim()
          .replace(/^['"]|['"]$/g, '');
        if (val) return val;
      }
    }
  }
  return null;
}

const liveDbUrl =
  (process.env.DATABASE_URL && process.env.DATABASE_URL.trim()) ||
  readEnvVar('DATABASE_URL');
const liveDbSsl = ((process.env.DATABASE_SSL &&
  process.env.DATABASE_SSL.trim()) ||
  readEnvVar('DATABASE_SSL') ||
  'auto') as DatabaseSslMode;

class SavepointTransactionalDatabaseService extends DatabaseService {
  private spCounter = 0;
  private mutex: Promise<void> = Promise.resolve();

  constructor(private readonly txClient: pg.PoolClient) {
    super(
      {
        query: (...args: unknown[]) =>
          this.query(args[0] as string, args[1] as unknown[] | undefined),
      } as unknown as pg.Pool,
      null,
    );
  }

  private async runSerialized<T>(work: () => Promise<T>): Promise<T> {
    const previous = this.mutex;
    let release!: () => void;
    this.mutex = new Promise<void>((resolve) => {
      release = resolve;
    });
    await previous;
    try {
      return await work();
    } finally {
      release();
    }
  }

  override async query<T extends pg.QueryResultRow = pg.QueryResultRow>(
    text: string,
    values?: unknown[],
  ): Promise<pg.QueryResult<T>> {
    return this.runSerialized(() => this.txClient.query<T>(text, values));
  }

  override async withTransaction<T>(
    fn: (client: pg.PoolClient) => Promise<T>,
  ): Promise<T> {
    return this.runSerialized(async () => {
      this.spCounter += 1;
      const sp = `sp_pdf_e2e_${this.spCounter}`;
      await this.txClient.query(`SAVEPOINT ${sp}`);
      try {
        const result = await fn(this.txClient);
        await this.txClient.query(`RELEASE SAVEPOINT ${sp}`);
        return result;
      } catch (err) {
        await this.txClient.query(`ROLLBACK TO SAVEPOINT ${sp}`);
        throw err;
      }
    });
  }

  override async onApplicationShutdown(): Promise<void> {
    // يغلق المسبح الخارجي بعد التراجع الكامل في afterAll
  }
}

describe.skipIf(!liveDbUrl)(
  'PDF Compliance & Full 6-Role Live E2E Journey (Recommendations, Reviews, Smart KDS, Smart Scheduling, Reservations/Waitlist Automation, Billing Failure/Retry, 1h Reminders & Performance)',
  () => {
    let pool: pg.Pool;
    let txClient: pg.PoolClient;
    let app: INestApplication;

    const actors: Record<UserRole, AuthenticatedUser> = {} as Record<
      UserRole,
      AuthenticatedUser
    >;
    let customer2!: AuthenticatedUser;
    const tokensByRole: Record<UserRole, string> = {
      customer: 'tok-pdf-customer',
      receptionist: 'tok-pdf-receptionist',
      kitchen_staff: 'tok-pdf-kitchen',
      inventory_officer: 'tok-pdf-inventory',
      manager: 'tok-pdf-manager',
      owner: 'tok-pdf-owner',
    };
    const tokenCustomer2 = 'tok-pdf-customer-2';
    const userMapByAuthId = new Map<string, UserDetailDto>();

    let catGrillsId: string;
    let dishKebabId: string;
    let dishShishId: string;
    let dishUnavailableId: string;
    let ingMeatId: string;
    let ingChickenId: string;
    let ingEmptyId: string;
    let tableId: string;
    let kitchenEmpId: string;
    let recEmpId: string;
    let invEmpId: string;

    beforeAll(async () => {
      const resolved = resolvePgConnection(liveDbUrl!, liveDbSsl);
      pool = new pg.Pool({
        connectionString: resolved.connectionString,
        ssl: resolved.ssl,
        max: 4,
      });
      txClient = await pool.connect();
      await txClient.query('BEGIN');

      const roles: UserRole[] = [
        'customer',
        'receptionist',
        'kitchen_staff',
        'inventory_officer',
        'manager',
        'owner',
      ];
      for (const role of roles) {
        const uid = randomUUID();
        const email = `pdf.${role}.${uid.slice(0, 6)}@smart-restaurant.test`;
        const fullName = `مستخدم ${ROLE_LABELS_AR[role]}`;
        await txClient.query(
          `
            INSERT INTO public.users (id, auth_user_id, email, full_name, role, account_status, notifications_enabled)
            VALUES ($1, $1, $2, $3, $4::public.user_role, 'active', true)
          `,
          [uid, email, fullName, role],
        );
        actors[role] = {
          id: uid,
          authUserId: uid,
          email,
          fullName,
          role,
          accountStatus: 'active',
        };
        userMapByAuthId.set(uid, {
          id: uid,
          authUserId: uid,
          email,
          phone: null,
          fullName,
          role,
          roleLabelAr: ROLE_LABELS_AR[role],
          accountStatus: 'active',
          failedLoginAttempts: 0,
          lockedUntil: null,
          notificationsEnabled: true,
          preferredLanguage: 'ar',
          lastLoginAt: null,
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
          capabilities: ROLE_CAPABILITIES[role],
          customerProfile: null,
          employeeProfile: null,
        });
      }

      // زبون ثانٍ لاختبار التقييم السلبي وقائمة الانتظار
      const c2Id = randomUUID();
      const c2Email = `pdf.customer2.${c2Id.slice(0, 6)}@smart-restaurant.test`;
      await txClient.query(
        `
          INSERT INTO public.users (id, auth_user_id, email, full_name, role, account_status, notifications_enabled)
          VALUES ($1, $1, $2, 'زبون ثانٍ للتدقيق', 'customer'::public.user_role, 'active', true)
        `,
        [c2Id, c2Email],
      );
      customer2 = {
        id: c2Id,
        authUserId: c2Id,
        email: c2Email,
        fullName: 'زبون ثانٍ للتدقيق',
        role: 'customer',
        accountStatus: 'active',
      };
      userMapByAuthId.set(c2Id, {
        id: c2Id,
        authUserId: c2Id,
        email: c2Email,
        phone: null,
        fullName: customer2.fullName,
        role: 'customer',
        roleLabelAr: ROLE_LABELS_AR.customer,
        accountStatus: 'active',
        failedLoginAttempts: 0,
        lockedUntil: null,
        notificationsEnabled: true,
        preferredLanguage: 'ar',
        lastLoginAt: null,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
        capabilities: ROLE_CAPABILITIES.customer,
        customerProfile: null,
        employeeProfile: null,
      });

      // ملفات موظفين للجدولة الذكية
      const kRes = await txClient.query<{ id: string }>(
        `
          INSERT INTO public.employees (user_id, employee_code, job_title, department, kitchen_station, max_weekly_hours, is_active)
          VALUES ($1, $2, 'شيف مشويات', 'kitchen', 'grill', 44, true)
          RETURNING id
        `,
        [actors.kitchen_staff.id, `PK-${randomUUID().slice(0, 6).toUpperCase()}`],
      );
      kitchenEmpId = kRes.rows[0].id;

      const rRes = await txClient.query<{ id: string }>(
        `
          INSERT INTO public.employees (user_id, employee_code, job_title, department, max_weekly_hours, is_active)
          VALUES ($1, $2, 'استقبال', 'front_desk', 44, true)
          RETURNING id
        `,
        [actors.receptionist.id, `PR-${randomUUID().slice(0, 6).toUpperCase()}`],
      );
      recEmpId = rRes.rows[0].id;

      const iRes = await txClient.query<{ id: string }>(
        `
          INSERT INTO public.employees (user_id, employee_code, job_title, department, max_weekly_hours, is_active)
          VALUES ($1, $2, 'أمين مستودع', 'inventory', 44, true)
          RETURNING id
        `,
        [
          actors.inventory_officer.id,
          `PI-${randomUUID().slice(0, 6).toUpperCase()}`,
        ],
      );
      invEmpId = iRes.rows[0].id;

      // فئة وأصناف ومكونات ومخزون وطاولة
      const catRes = await txClient.query<{ id: string }>(
        `
          INSERT INTO public.menu_categories (slug, name_ar, name_en, display_order, is_active)
          VALUES ($1, 'مشويات تدقيق', 'Audit Grills', 1, true)
          RETURNING id
        `,
        [`pdf_grills_${randomUUID().slice(0, 6)}`],
      );
      catGrillsId = catRes.rows[0].id;

      const mkIng = async (code: string, nameAr: string, qty: number) => {
        const ir = await txClient.query<{ id: string }>(
          `
            INSERT INTO public.ingredients (code, name_ar, unit, unit_cost, is_active)
            VALUES ($1, $2, 'kg', 12.00, true)
            RETURNING id
          `,
          [code, nameAr],
        );
        const ingId = ir.rows[0].id;
        await txClient.query(
          `
            INSERT INTO public.inventory_stock (ingredient_id, on_hand_qty, reserved_qty, min_threshold, critical_threshold, target_par_level)
            VALUES ($1, $2, 0, 2, 1, 20)
          `,
          [ingId, qty],
        );
        return ingId;
      };

      ingMeatId = await mkIng(`PDF-MEAT-${randomUUID().slice(0, 5)}`, 'لحم غنم طازج', 25);
      ingChickenId = await mkIng(`PDF-CHK-${randomUUID().slice(0, 5)}`, 'صدر دجاج متبل', 20);
      ingEmptyId = await mkIng(`PDF-ZERO-${randomUUID().slice(0, 5)}`, 'فيليه نادر', 0);

      const mkDish = async (
        sku: string,
        nameAr: string,
        price: number,
        ingId: string,
        available = true,
      ) => {
        const mr = await txClient.query<{ id: string }>(
          `
            INSERT INTO public.menu_items (category_id, sku, name_ar, price, prep_time_minutes, is_available, is_featured, tags, popularity_score)
            VALUES ($1, $2, $3, $4, 18, $5, true, ARRAY['grill', 'signature'], 40)
            RETURNING id
          `,
          [catGrillsId, sku, nameAr, price, available],
        );
        const mid = mr.rows[0].id;
        await txClient.query(
          `
            INSERT INTO public.menu_item_ingredients (menu_item_id, ingredient_id, quantity_required, waste_factor_pct, is_optional)
            VALUES ($1, $2, 0.300, 0, false)
          `,
          [mid, ingId],
        );
        return mid;
      };

      dishKebabId = await mkDish(
        `PDF-KEB-${randomUUID().slice(0, 5)}`,
        'كباب حلبي مشوي',
        85,
        ingMeatId,
      );
      dishShishId = await mkDish(
        `PDF-SHISH-${randomUUID().slice(0, 5)}`,
        'شيش طاووق على الفحم',
        70,
        ingChickenId,
      );
      // صنف متاح في العمود لكنه صفر مخزون -> يجب ألا يُقترح أبداً في التوصيات!
      dishUnavailableId = await mkDish(
        `PDF-OUT-${randomUUID().slice(0, 5)}`,
        'ستيك فيليه نادر',
        120,
        ingEmptyId,
        true,
      );

      const tblNum = 900 + Math.floor(Math.random() * 90);
      const tRes = await txClient.query<{ id: string }>(
        `
          INSERT INTO public.restaurant_tables (table_number, label, capacity, zone, status, is_active)
          VALUES ($1, $2, 4, 'indoor', 'available', true)
          RETURNING id
        `,
        [tblNum, `طاولة تدقيق ${tblNum}`],
      );
      tableId = tRes.rows[0].id;

      // تعطيل مؤقت لباقي الطاولات داخل المعاملة فقط لضمان اختبار امتلاء الصالة واقتراح أقرب وقت شاغر بدقة
      await txClient.query(
        `UPDATE public.restaurant_tables SET is_active = false WHERE id <> $1`,
        [tableId],
      );

      const txDb = new SavepointTransactionalDatabaseService(txClient);
      const tokenToUser = new Map<string, VerifiedSupabaseTokenUser>([
        [tokensByRole.customer, { authUserId: actors.customer.id, email: actors.customer.email }],
        [tokenCustomer2, { authUserId: customer2.id, email: customer2.email }],
        [tokensByRole.receptionist, { authUserId: actors.receptionist.id, email: actors.receptionist.email }],
        [tokensByRole.kitchen_staff, { authUserId: actors.kitchen_staff.id, email: actors.kitchen_staff.email }],
        [tokensByRole.inventory_officer, { authUserId: actors.inventory_officer.id, email: actors.inventory_officer.email }],
        [tokensByRole.manager, { authUserId: actors.manager.id, email: actors.manager.email }],
        [tokensByRole.owner, { authUserId: actors.owner.id, email: actors.owner.email }],
      ]);

      const mockAuthGateway: Partial<SupabaseAuthGatewayInterface> = {
        verifyAccessToken: (token: string) => {
          const found = tokenToUser.get(token);
          if (!found) return Promise.reject(new Error('INVALID_TEST_TOKEN'));
          return Promise.resolve(found);
        },
      };

      const mockUsersRepo: Partial<UsersRepository> = {
        findByAuthUserId: (authId: string) =>
          Promise.resolve(userMapByAuthId.get(authId) ?? null),
        findById: (id: string) =>
          Promise.resolve(userMapByAuthId.get(id) ?? null),
      };

      const moduleRef = await Test.createTestingModule({
        imports: [AppModule],
      })
        .overrideProvider(DatabaseService)
        .useValue(txDb)
        .overrideProvider(AUTH_GATEWAY)
        .useValue(mockAuthGateway)
        .overrideProvider(USERS_REPOSITORY)
        .useValue(mockUsersRepo)
        .overrideProvider(OrdersRealtimePublisher)
        .useValue({ publishOrderEvent: () => Promise.resolve() })
        .overrideProvider(OperationsRealtimePublisher)
        .useValue({ publish: () => Promise.resolve() })
        .compile();

      app = moduleRef.createNestApplication();
      app.setGlobalPrefix('api/v1');
      // تعطيل إرسال n8n الخارجي أثناء هذا الاختبار لتجنب إعادة المحاولة الخلفية على قناة الشبكة
      const cfg = app.get(ConfigService);
      const n8nCfg = cfg.get<Record<string, unknown>>('n8n');
      if (n8nCfg) {
        n8nCfg.webhookBaseUrl = '';
        n8nCfg.webhookSecret = '';
      }
      await app.init();
    }, 30_000);

    afterAll(async () => {
      if (app) {
        await app.close();
      }
      if (txClient) {
        await txClient.query('ROLLBACK');
        txClient.release();
      }
      if (pool) {
        await pool.end();
      }
    });

    it('1. Recommendations (Cold-Start -> Personalized + BOM Filter + Interactions + Substitutes) & Public Dish Ingredients', async () => {
      // أ) تفاصيل الصنف العامة تعرض المكونات الآمنة دون تكاليف (UC-02)
      const pubDetail = await request(app.getHttpServer())
        .get(`/api/v1/menu/public/items/${dishKebabId}`)
        .expect(200);
      expect(pubDetail.body.ingredients).toBeDefined();
      expect(pubDetail.body.ingredients.length).toBeGreaterThan(0);
      expect(pubDetail.body.ingredients[0].nameAr).toBe('لحم غنم طازج');
      expect(pubDetail.body.ingredients[0].unitCost).toBeUndefined();

      // ب) Cold-Start لزبون جديد + استبعاد الصنف ذي المخزون الصفري (UC-07)
      const coldRes = await request(app.getHttpServer())
        .get('/api/v1/recommendations/me?limit=6')
        .set('Authorization', `Bearer ${tokensByRole.customer}`)
        .expect(200);
      expect(coldRes.body.mode).toBe('cold_start');
      const coldIds = (coldRes.body.items as Array<{ menuItemId: string }>).map(
        (x) => x.menuItemId,
      );
      expect(coldIds).toContain(dishKebabId);
      expect(coldIds).toContain(dishShishId);
      expect(coldIds).not.toContain(dishUnavailableId);

      // ج) تسجيل تفاعل الزبون مع التوصيات في recommendation_events
      const evRes = await request(app.getHttpServer())
        .post('/api/v1/recommendations/events')
        .set('Authorization', `Bearer ${tokensByRole.customer}`)
        .send({
          menuItemId: dishKebabId,
          eventType: 'added_to_cart',
          strategy: 'popular_fallback',
          rankPosition: 1,
        })
        .expect(201);
      expect(evRes.body.eventType).toBe('added_to_cart');

      // د) معاينة السلة لصنف ناقص المخزون تقترح بدائل متاحة وتعرض عبء المطبخ (UC-03 / AD-1)
      const cartPrev = await request(app.getHttpServer())
        .post('/api/v1/orders/validate-cart')
        .set('Authorization', `Bearer ${tokensByRole.customer}`)
        .send({
          orderType: 'takeaway',
          items: [{ menuItemId: dishUnavailableId, quantity: 1 }],
        })
        .expect(200);
      expect(cartPrev.body.valid).toBe(false);
      expect(cartPrev.body.kitchenLoad).toBeDefined();
      expect(cartPrev.body.items[0].suggestedSubstitutes.length).toBeGreaterThan(0);

      // هـ) نقطة نهاية البدائل المباشرة
      const subRes = await request(app.getHttpServer())
        .get(`/api/v1/recommendations/substitutes/${dishUnavailableId}`)
        .expect(200);
      const subIds = (subRes.body.substitutes as Array<{ menuItemId: string }>).map(
        (s) => s.menuItemId,
      );
      expect(subIds).toContain(dishKebabId);
      expect(subIds).not.toContain(dishUnavailableId);
    });

    it('2. Full 6-Role Order -> Smart KDS (Ingredients & Priority) -> Billing Failure/Retry -> Reviews & Sentiment -> Manager Alert & Recommendation Loop', async () => {
      // أ) الزبون ينشئ طلباً
      const ordRes = await request(app.getHttpServer())
        .post('/api/v1/orders')
        .set('Authorization', `Bearer ${tokensByRole.customer}`)
        .send({
          orderType: 'dine_in',
          tableId,
          items: [{ menuItemId: dishKebabId, quantity: 1 }],
        })
        .expect(201);
      const orderId: string = ordRes.body.id;
      const orderItemId: string = ordRes.body.items[0].id;

      // ب) منع تقييم طلب لم يتم تسليمه بعد (UC-14)
      await request(app.getHttpServer())
        .post(`/api/v1/reviews/orders/${orderId}`)
        .set('Authorization', `Bearer ${tokensByRole.customer}`)
        .send({
          serviceRating: 5,
          overallRating: 5,
          itemRatings: [{ orderItemId, rating: 5 }],
        })
        .expect(409);

      // ج) KDS يعرض الأولوية الذكية والمكونات التفصيلية لكل طبق (UC-05)
      const kdsRes = await request(app.getHttpServer())
        .get('/api/v1/kds/orders')
        .set('Authorization', `Bearer ${tokensByRole.kitchen_staff}`)
        .expect(200);
      const ticket = (kdsRes.body.orders as Array<{ id: string; smartPriorityScore: number; priorityLevel: string; items: Array<{ ingredients: Array<{ nameAr: string }> }> }>).find(
        (o) => o.id === orderId,
      );
      expect(ticket).toBeDefined();
      expect(ticket!.smartPriorityScore).toBeGreaterThan(0);
      expect(ticket!.priorityLevel).toBeDefined();
      expect(ticket!.items[0].ingredients.length).toBeGreaterThan(0);
      expect(ticket!.items[0].ingredients[0].nameAr).toBe('لحم غنم طازج');

      // د) دورة المطبخ الكاملة وتسجيل actualPrepMinutes
      await request(app.getHttpServer())
        .post(`/api/v1/orders/${orderId}/start-preparation`)
        .set('Authorization', `Bearer ${tokensByRole.kitchen_staff}`)
        .send({})
        .expect(200);
      const readyRes = await request(app.getHttpServer())
        .post(`/api/v1/orders/${orderId}/ready`)
        .set('Authorization', `Bearer ${tokensByRole.kitchen_staff}`)
        .expect(200);
      expect(readyRes.body.actualPrepMinutes).not.toBeNull();

      await request(app.getHttpServer())
        .post(`/api/v1/orders/${orderId}/serve`)
        .set('Authorization', `Bearer ${tokensByRole.receptionist}`)
        .expect(200);

      // هـ) الزبون يطلب الحساب (POST /billing/request-bill) -> فاتورة إلكترونية جاهزة (UC-11)
      const billReqRes = await request(app.getHttpServer())
        .post('/api/v1/billing/request-bill')
        .set('Authorization', `Bearer ${tokensByRole.customer}`)
        .send({ orderId, preferredPaymentMethod: 'card' })
        .expect(200);
      expect(billReqRes.body.status).toBe('invoice_ready');
      const invoiceId: string = billReqRes.body.invoice.id;

      // و) فشل دفع بالبطاقة يعيد canRetry=true وبدائل الدفع دون إشعار نجاح، ثم ينجح بالدفع النقدي البديل
      const failedPay = await request(app.getHttpServer())
        .post('/api/v1/payments')
        .set('Authorization', `Bearer ${tokensByRole.receptionist}`)
        .send({
          invoiceId,
          amount: billReqRes.body.invoice.totalAmount,
          paymentMethod: 'card',
          succeeded: false,
          failureReason: 'رصيد غير كافٍ في البطاقة',
        })
        .expect(201);
      expect(failedPay.body.payment.status).toBe('failed');
      expect(failedPay.body.canRetry).toBe(true);
      expect(
        (failedPay.body.alternativeMethods as Array<{ code: string }>).some(
          (m) => m.code === 'cash',
        ),
      ).toBe(true);

      const altPay = await request(app.getHttpServer())
        .post('/api/v1/payments')
        .set('Authorization', `Bearer ${tokensByRole.receptionist}`)
        .send({
          invoiceId,
          amount: billReqRes.body.invoice.totalAmount,
          paymentMethod: 'cash',
          succeeded: true,
        })
        .expect(201);
      expect(altPay.body.invoice.paymentStatus).toBe('paid');

      // ز) تقييم إيجابي من الزبون 1 -> يحدّث متوسط تقييم الصنف ويُحسن التوصيات المخصصة
      const posRev = await request(app.getHttpServer())
        .post(`/api/v1/reviews/orders/${orderId}`)
        .set('Authorization', `Bearer ${tokensByRole.customer}`)
        .send({
          serviceRating: 5,
          overallRating: 5,
          comment: 'الطعام لذيذ جداً والخدمة ممتازة',
          itemRatings: [{ orderItemId, rating: 5, comment: 'كباب شهي' }],
        })
        .expect(201);
      expect(posRev.body.sentimentLabel).toBe('positive');
      expect(posRev.body.requiresManagerFollowup).toBe(false);

      // التحقق من تحديث average_rating تلقائياً عبر المشغّل
      const pubAfterRev = await request(app.getHttpServer())
        .get(`/api/v1/menu/public/items/${dishKebabId}`)
        .expect(200);
      expect(Number(pubAfterRev.body.averageRating)).toBe(5);
      expect(Number(pubAfterRev.body.ratingsCount)).toBe(1);

      // التوصيات المخصصة للزبون 1 تتحول إلى personalized
      const persRes = await request(app.getHttpServer())
        .get('/api/v1/recommendations/me?limit=4')
        .set('Authorization', `Bearer ${tokensByRole.customer}`)
        .expect(200);
      expect(persRes.body.mode).toBe('personalized');
      expect(persRes.body.items[0].menuItemId).toBe(dishKebabId);

      // ح) طلب ثانٍ وتقييم سلبي من الزبون 2 -> تنبيه فوري للمدير ومتابعة إدارية
      const ord2 = await request(app.getHttpServer())
        .post('/api/v1/orders')
        .set('Authorization', `Bearer ${tokenCustomer2}`)
        .send({
          orderType: 'takeaway',
          items: [{ menuItemId: dishShishId, quantity: 1 }],
        })
        .expect(201);
      await request(app.getHttpServer())
        .post(`/api/v1/orders/${ord2.body.id}/start-preparation`)
        .set('Authorization', `Bearer ${tokensByRole.kitchen_staff}`)
        .send({})
        .expect(200);
      await request(app.getHttpServer())
        .post(`/api/v1/orders/${ord2.body.id}/ready`)
        .set('Authorization', `Bearer ${tokensByRole.kitchen_staff}`)
        .expect(200);
      await request(app.getHttpServer())
        .post(`/api/v1/orders/${ord2.body.id}/serve`)
        .set('Authorization', `Bearer ${tokensByRole.receptionist}`)
        .expect(200);

      const negRev = await request(app.getHttpServer())
        .post(`/api/v1/reviews/orders/${ord2.body.id}`)
        .set('Authorization', `Bearer ${tokenCustomer2}`)
        .send({
          serviceRating: 1,
          overallRating: 1,
          comment: 'الطلب بارد ومتأخر جداً، poor service',
          itemRatings: [{ orderItemId: ord2.body.items[0].id, rating: 1 }],
        })
        .expect(201);
      expect(negRev.body.sentimentLabel).toBe('negative');
      expect(negRev.body.requiresManagerFollowup).toBe(true);

      // التحقق من وصول تنبيه التقييم السلبي للمدير
      const mgrNotifs = await request(app.getHttpServer())
        .get('/api/v1/notifications?type=negative_review_alert')
        .set('Authorization', `Bearer ${tokensByRole.manager}`)
        .expect(200);
      expect(mgrNotifs.body.items.length).toBeGreaterThanOrEqual(1);

      // متابعة المدير للتقييم السلبي
      const followRes = await request(app.getHttpServer())
        .post(`/api/v1/reviews/${negRev.body.id}/follow-up`)
        .set('Authorization', `Bearer ${tokensByRole.manager}`)
        .send({ notes: 'تم التواصل مع الزبون والاعتذار' })
        .expect(201);
      expect(followRes.body.followedUpAt).not.toBeNull();
    });

    it('3. Kitchen Out-of-Stock Report Automatically Disables Linked Dish & Alerts Inventory Officer Immediately', async () => {
      const repRes = await request(app.getHttpServer())
        .post('/api/v1/inventory/shortage-reports')
        .set('Authorization', `Bearer ${tokensByRole.kitchen_staff}`)
        .send({
          ingredientId: ingChickenId,
          urgency: 'out_of_stock',
          station: 'الشواية',
          notes: 'نفاد كامل لصدور الدجاج في خط المطبخ',
          disableLinkedItems: true,
        })
        .expect(201);

      expect(repRes.body.disabledMenuItems.length).toBeGreaterThanOrEqual(1);
      expect(
        (repRes.body.disabledMenuItems as Array<{ id: string }>).some(
          (m) => m.id === dishShishId,
        ),
      ).toBe(true);

      // الصنف الموقوف يختفي فوراً من القائمة العامة ومن التوصيات
      await request(app.getHttpServer())
        .get(`/api/v1/menu/public/items/${dishShishId}`)
        .expect(404);

      // إشعار عاجل لمسؤول المخزون
      const invNotifs = await request(app.getHttpServer())
        .get('/api/v1/notifications?type=stockout_alert')
        .set('Authorization', `Bearer ${tokensByRole.inventory_officer}`)
        .expect(200);
      expect(invNotifs.body.items.length).toBeGreaterThanOrEqual(1);
    });

    it('4. Intelligent Staff Scheduling Proposal (Peak Hours + Availability + Conflict Alternatives + Draft Save & Publish)', async () => {
      // تسجيل عدم توفر الشيف في يوم محدد لاختبار كشف التعارض واقتراح البدائل
      await request(app.getHttpServer())
        .put(`/api/v1/staff/employees/${kitchenEmpId}/availability`)
        .set('Authorization', `Bearer ${tokensByRole.manager}`)
        .send({
          slots: [
            {
              specificDate: '2026-12-22',
              startTime: '08:00',
              endTime: '23:30',
              isAvailable: false,
              preferenceWeight: 1,
              notes: 'إجازة شخصية',
            },
          ],
        })
        .expect(200);

      // التأكد من وجود الموظفين الثلاثة
      expect(recEmpId).toBeDefined();
      expect(invEmpId).toBeDefined();

      const propRes = await request(app.getHttpServer())
        .post('/api/v1/staff/schedules/generate-proposal')
        .set('Authorization', `Bearer ${tokensByRole.manager}`)
        .send({
          title: 'جدول ذكي أسبوعي للتدقيق',
          periodStart: '2026-12-22',
          periodEnd: '2026-12-23',
          scheduleType: 'weekly',
          saveAsDraft: true,
        })
        .expect(200);

      expect(propRes.body.peakForecastSummary.peakHours.length).toBeGreaterThan(0);
      expect(propRes.body.proposedShifts.length).toBeGreaterThan(0);
      expect(propRes.body.conflicts.length).toBeGreaterThan(0);
      expect(propRes.body.conflicts[0].alternatives.length).toBeGreaterThan(0);
      expect(propRes.body.savedSchedule).not.toBeNull();
      expect(propRes.body.savedSchedule.generatedByAi).toBe(true);

      // فحص تعارض وردية مباشرة يعيد التعارض والبدائل المقترحة
      const checkRes = await request(app.getHttpServer())
        .post('/api/v1/staff/shifts/check-conflicts')
        .set('Authorization', `Bearer ${tokensByRole.manager}`)
        .send({
          employeeId: kitchenEmpId,
          shiftDate: '2026-12-22',
          startTime: '16:00',
          endTime: '23:00',
          department: 'kitchen',
        })
        .expect(200);
      expect(checkRes.body.hasConflicts).toBe(true);
      expect(checkRes.body.alternatives.length).toBeGreaterThan(0);

      // اعتماد ونشر الجدول الذكي
      const pubRes = await request(app.getHttpServer())
        .post(`/api/v1/staff/schedules/${propRes.body.savedSchedule.id}/publish`)
        .set('Authorization', `Bearer ${tokensByRole.manager}`)
        .expect(200);
      expect(pubRes.body.status).toBe('published');
    });

    it('5. Reservations Nearest-Slot Suggestion + Automated Grace-Period No-Show + Table Release + Auto Waitlist Promotion + No Duplicate Assignment', async () => {
      const startSlot = new Date(Date.now() + 2 * 3_600_000);
      const endSlot = new Date(startSlot.getTime() + 90 * 60_000);

      // حجز الطاولة الوحيدة النشطة
      await request(app.getHttpServer())
        .post('/api/v1/reservations')
        .set('Authorization', `Bearer ${tokensByRole.customer}`)
        .send({
          tableId,
          partySize: 4,
          preferredZone: 'indoor',
          reservedFrom: startSlot.toISOString(),
          reservedUntil: endSlot.toISOString(),
        })
        .expect(201);

      // فحص التوفر لنفس الفترة يعيد 0 طاولات متاحة + أقرب أوقات شاغرة بديلة (UC-08 / AD-4)
      const availRes = await request(app.getHttpServer())
        .get(
          `/api/v1/tables/availability?reservedFrom=${encodeURIComponent(startSlot.toISOString())}&reservedUntil=${encodeURIComponent(endSlot.toISOString())}&partySize=4`,
        )
        .set('Authorization', `Bearer ${tokensByRole.customer}`)
        .expect(200);
      expect(availRes.body.availableTables.length).toBe(0);
      expect(availRes.body.nearestAvailableSlots.length).toBeGreaterThan(0);

      // إدراج حجز متأخر تجاوز فترة السماح (قبل 40 دقيقة مع مهلة 15 دقيقة) + ضيف في قائمة الانتظار
      const overdueId = randomUUID();
      await txClient.query(
        `
          INSERT INTO public.reservations (
            id, confirmation_code, customer_id, table_id, party_size, preferred_zone,
            reserved_from, reserved_until, grace_period_minutes, status
          )
          VALUES (
            $1, $2, $3, $4, 2, 'indoor',
            clock_timestamp() - interval '40 minutes',
            clock_timestamp() + interval '50 minutes',
            15, 'confirmed'
          )
        `,
        [overdueId, `NS${randomUUID().slice(0, 6).toUpperCase()}`, actors.customer.id, tableId],
      );
      await txClient.query(
        `UPDATE public.restaurant_tables SET status = 'reserved' WHERE id = $1`,
        [tableId],
      );

      // ضيف 2 ينضم لقائمة الانتظار
      const wlRes = await request(app.getHttpServer())
        .post('/api/v1/waitlist')
        .set('Authorization', `Bearer ${tokenCustomer2}`)
        .send({ partySize: 2, preferredZone: 'indoor' })
        .expect(201);

      // تشغيل أتمتة عدم الحضور -> يسجل No-Show، يحرر الطاولة، ويرقّي قائمة الانتظار تلقائياً
      const autoRes = await request(app.getHttpServer())
        .post('/api/v1/automation/triggers/run-check')
        .set('Authorization', `Bearer ${tokensByRole.manager}`)
        .send({ checkType: 'reservation_no_shows' })
        .expect(200);

      expect(autoRes.body.processedCount).toBeGreaterThanOrEqual(1);
      expect(autoRes.body.promotedWaitlistCount).toBe(1);
      expect(autoRes.body.items[0].promotedWaitlistEntryId).toBe(wlRes.body.id);

      // محاولة حجز فوري على نفس الطاولة المحجوزة لقائمة الانتظار تُرفض بـ 409 منعاً لتكرار التخصيص
      const nowStart = new Date(Date.now() + 5 * 60_000);
      const nowEnd = new Date(nowStart.getTime() + 60 * 60_000);
      await request(app.getHttpServer())
        .post('/api/v1/reservations')
        .set('Authorization', `Bearer ${tokensByRole.receptionist}`)
        .send({
          customerName: 'ضيف متضارب للتدقيق',
          customerPhone: '+963900112233',
          tableId,
          partySize: 2,
          preferredZone: 'indoor',
          reservedFrom: nowStart.toISOString(),
          reservedUntil: nowEnd.toISOString(),
        })
        .expect(409);
    });

    it('6. Notifications 1h Unread Reminder + Failed Delivery Retry + Enriched Analytics Dashboard + NFR-01 Performance (<= 3000ms)', async () => {
      // أ) إدراج إشعار غير مقروء قبل 75 دقيقة + إشعار فاشل قابل لإعادة المحاولة
      const oldNotifId = randomUUID();
      await txClient.query(
        `
          INSERT INTO public.notifications (
            id, user_id, type, channel, title_ar, message_ar, delivery_status, is_read, sent_at, created_at
          )
          VALUES (
            $1, $2, 'order_update', 'in_app', 'إشعار قديم غير مقروء', 'اختبار تذكير الساعة',
            'sent', false, clock_timestamp() - interval '75 minutes', clock_timestamp() - interval '75 minutes'
          )
        `,
        [oldNotifId, actors.customer.id],
      );

      const failedNotifId = randomUUID();
      await txClient.query(
        `
          INSERT INTO public.notifications (
            id, user_id, type, channel, title_ar, message_ar, delivery_status, is_read, retry_count, max_retries, last_error
          )
          VALUES (
            $1, $2, 'system_alert', 'in_app', 'إشعار فاشل', 'اختبار إعادة المحاولة',
            'failed', false, 0, 3, 'transient network error'
          )
        `,
        [failedNotifId, actors.manager.id],
      );

      const remRes = await request(app.getHttpServer())
        .post('/api/v1/automation/triggers/run-check')
        .set('Authorization', `Bearer ${tokensByRole.manager}`)
        .send({ checkType: 'unread_notifications', windowMinutes: 60 })
        .expect(200);
      expect(remRes.body.dueCount).toBeGreaterThanOrEqual(1);
      expect(remRes.body.remindersCreated).toBeGreaterThanOrEqual(1);

      const retryRes = await request(app.getHttpServer())
        .post('/api/v1/automation/triggers/run-check')
        .set('Authorization', `Bearer ${tokensByRole.manager}`)
        .send({ checkType: 'failed_notifications' })
        .expect(200);
      expect(retryRes.body.recoveredCount).toBeGreaterThanOrEqual(1);

      // ب) التحليلات الشاملة تتضمن ساعات الذروة، رضا الزبائن، عبء المطبخ، وسجل Workflows (UC-09)
      const t0 = performance.now();
      const overviewRes = await request(app.getHttpServer())
        .get('/api/v1/analytics/overview')
        .set('Authorization', `Bearer ${tokensByRole.owner}`)
        .expect(200);
      const overviewMs = performance.now() - t0;

      expect(Array.isArray(overviewRes.body.sales.peakHours)).toBe(true);
      expect(overviewRes.body.customerSatisfaction).toBeDefined();
      expect(overviewRes.body.customerSatisfaction.totalReviews).toBeGreaterThanOrEqual(2);
      expect(overviewRes.body.kitchenWorkload).toBeDefined();
      expect(overviewRes.body.workflowSummary).toBeDefined();

      // ج) التحقق من معيار الاستجابة غير الوظيفي NFR-01 (<= 3000ms للطلبات المتعددة)
      const perfStart = performance.now();
      const [mRes, rRes, kRes, bRes] = await Promise.all([
        request(app.getHttpServer()).get('/api/v1/menu/public'),
        request(app.getHttpServer())
          .get('/api/v1/recommendations/me')
          .set('Authorization', `Bearer ${tokensByRole.customer}`),
        request(app.getHttpServer())
          .get('/api/v1/kds/orders')
          .set('Authorization', `Bearer ${tokensByRole.kitchen_staff}`),
        request(app.getHttpServer())
          .get('/api/v1/billing/settings')
          .set('Authorization', `Bearer ${tokensByRole.customer}`),
      ]);
      const concurrentBatchMs = performance.now() - perfStart;

      expect(mRes.status).toBe(200);
      expect(rRes.status).toBe(200);
      expect(kRes.status).toBe(200);
      expect(bRes.status).toBe(200);
      expect(bRes.body.gatewayStatus).toBe('internal_pos_only');
      expect(bRes.body.externalGatewayConfigured).toBe(false);

      // التحقق من زمن الاستجابة (ملاحظة: الاختبار التسلسلي يستخدم اتصالاً وحيداً عبر Savepoint، أما المجمع الحقيقي فمتوازٍ؛ نتحقق من الدفعة المتزامنة < 3000ms)
      expect(concurrentBatchMs).toBeLessThan(3000);
      expect(overviewMs).toBeLessThan(5000);
    });
  },
);
