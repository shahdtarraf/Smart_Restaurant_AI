import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { ConflictException, type INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import pg from 'pg';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { AppModule } from '../src/app.module.js';
import {
  ROLE_CAPABILITIES,
  ROLE_LABELS_AR,
  USER_ROLES,
  type AuthenticatedUser,
  type UserDetailDto,
  type UserRole,
} from '../src/auth/auth.types.js';
import {
  AUTH_GATEWAY,
  type SupabaseAuthGatewayInterface,
  type VerifiedSupabaseTokenUser,
} from '../src/auth/supabase-auth.gateway.js';
import type { DatabaseSslMode } from '../src/config/configuration.js';
import {
  DatabaseService,
  resolvePgConnection,
} from '../src/database/database.module.js';
import { OrdersRealtimePublisher } from '../src/orders/orders.realtime.js';
import { PgOrdersRepository } from '../src/orders/orders.repository.js';
import type {
  KdsOrderDto,
  OrderDetailDto,
  OrderInventoryMovementDto,
} from '../src/orders/orders.types.js';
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
    super(null, null);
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
      const spName = `sp_ord_e2e_${this.spCounter}`;
      await this.txClient.query(`SAVEPOINT ${spName}`);
      try {
        const result = await fn(this.txClient);
        await this.txClient.query(`RELEASE SAVEPOINT ${spName}`);
        return result;
      } catch (err) {
        await this.txClient
          .query(`ROLLBACK TO SAVEPOINT ${spName}`)
          .catch(() => undefined);
        await this.txClient
          .query(`RELEASE SAVEPOINT ${spName}`)
          .catch(() => undefined);
        throw err;
      }
    });
  }

  override async ping(): Promise<'up'> {
    await this.query('SELECT 1');
    return 'up';
  }

  override async onApplicationShutdown(): Promise<void> {
    // يغلق الاتصال الخارجي في afterAll بعد ROLLBACK
  }
}

class E2eAuthAndUsersHarness
  implements
    SupabaseAuthGatewayInterface,
    Pick<UsersRepository, 'findByAuthUserId' | 'findByEmail' | 'findById'>
{
  private readonly tokens = new Map<string, VerifiedSupabaseTokenUser>();
  private readonly users = new Map<string, UserDetailDto>();

  registerSeededUser(
    role: UserRole,
    id: string,
    email: string,
    fullName: string,
  ): string {
    const now = new Date().toISOString();
    const detail: UserDetailDto = {
      id,
      authUserId: id,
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
      lastLoginAt: now,
      createdAt: now,
      updatedAt: now,
      capabilities: ROLE_CAPABILITIES[role],
      customerProfile: null,
      employeeProfile: null,
    };
    this.users.set(id, detail);
    const token = `p6_tok_${role}_${randomUUID()}`;
    this.tokens.set(token, { authUserId: id, email });
    return token;
  }

  async verifyAccessToken(
    accessToken: string,
  ): Promise<VerifiedSupabaseTokenUser | null> {
    return this.tokens.get(accessToken) ?? null;
  }
  async createConfirmedAuthUser(): Promise<VerifiedSupabaseTokenUser> {
    throw new Error('Not used');
  }
  async inviteAuthUser(): Promise<VerifiedSupabaseTokenUser> {
    throw new Error('Not used');
  }
  async signInWithPassword() {
    return null;
  }
  async refreshSession() {
    return null;
  }
  async sendPasswordResetEmail(): Promise<void> {}
  async updateUserPassword(): Promise<void> {}
  async signOutAccessToken(): Promise<void> {}
  async deleteAuthUser(): Promise<void> {}

  async findById(id: string): Promise<UserDetailDto | null> {
    return this.users.get(id) ?? null;
  }
  async findByAuthUserId(authUserId: string): Promise<UserDetailDto | null> {
    for (const u of this.users.values()) {
      if (u.authUserId === authUserId) return u;
    }
    return null;
  }
  async findByEmail(email: string): Promise<UserDetailDto | null> {
    for (const u of this.users.values()) {
      if (u.email === email.toLowerCase()) return u;
    }
    return null;
  }
}

describe.skipIf(!liveDbUrl)(
  'Phase 6 — Live PostgreSQL Orders, BOM Inventory Integration, KDS, Concurrency & RLS Suite',
  () => {
    let pool: pg.Pool;
    let txClient: pg.PoolClient;
    let txDbService: SavepointTransactionalDatabaseService;
    let app: INestApplication;
    let authHarness: E2eAuthAndUsersHarness;

    const tokens = {} as Record<UserRole, string>;
    const actorIds = {} as Record<UserRole, string>;
    let customerBId = '';
    let customerBToken = '';
    const publishedEvents: Array<{ eventType: string; orderId: string }> = [];

    let tableId = '';
    let flourId = '';
    let oilId = '';
    let grillDishId = '';
    let bakeryDishId = '';

    beforeAll(async () => {
      const resolved = resolvePgConnection(liveDbUrl!, liveDbSsl);
      pool = new pg.Pool({
        connectionString: resolved.connectionString,
        ssl: resolved.ssl,
        max: 6,
        connectionTimeoutMillis: 15_000,
      });

      txClient = await pool.connect();
      await txClient.query('BEGIN');

      txDbService = new SavepointTransactionalDatabaseService(txClient);
      authHarness = new E2eAuthAndUsersHarness();

      const tag = randomUUID().slice(0, 8);
      for (const role of USER_ROLES) {
        const uid = randomUUID();
        const email = `p6_${role}_${tag}@restaurant.test`;
        const fullName = `مختبر طلبات ${ROLE_LABELS_AR[role]}`;
        await txClient.query(
          `
            INSERT INTO public.users (id, auth_user_id, email, full_name, role, account_status)
            VALUES ($1, $1, $2, $3, $4, 'active')
          `,
          [uid, email, fullName, role],
        );
        actorIds[role] = uid;
        tokens[role] = authHarness.registerSeededUser(
          role,
          uid,
          email,
          fullName,
        );
      }

      // زبون ثانٍ لاختبار العزل بين الزبائن
      customerBId = randomUUID();
      const custBEmail = `p6_cust_b_${tag}@restaurant.test`;
      await txClient.query(
        `
          INSERT INTO public.users (id, auth_user_id, email, full_name, role, account_status)
          VALUES ($1, $1, $2, 'زبون معزول ب', 'customer', 'active')
        `,
        [customerBId, custBEmail],
      );
      customerBToken = authHarness.registerSeededUser(
        'customer',
        customerBId,
        custBEmail,
        'زبون معزول ب',
      );

      // سجل موظف لطاقم المطبخ لربط assigned_chef_id و prepared_by
      await txClient.query(
        `
          INSERT INTO public.employees (user_id, employee_code, job_title, department, kitchen_station)
          VALUES ($1, $2, 'طاهي مشاوي', 'kitchen', 'grill')
        `,
        [actorIds.kitchen_staff, `P6-CHEF-${tag}`],
      );

      // طاولة صالة نشطة فريدة الاختبار
      const uniqueTableNum = 7000 + Math.floor(Math.random() * 2000);
      const tblRes = await txClient.query<{ id: string }>(
        `
          INSERT INTO public.restaurant_tables (table_number, label, capacity, zone, status, is_active)
          VALUES ($1, $2, 4, 'indoor', 'available', true)
          RETURNING id
        `,
        [uniqueTableNum, `طاولة اختبار P6-${tag}`],
      );
      tableId = tblRes.rows[0].id;

      const realtimeStub: Pick<OrdersRealtimePublisher, 'publishOrderEvent'> = {
        publishOrderEvent: async (payload) => {
          publishedEvents.push({
            eventType: payload.eventType,
            orderId: payload.orderId,
          });
        },
      };

      const moduleRef = await Test.createTestingModule({
        imports: [AppModule],
      })
        .overrideProvider(DatabaseService)
        .useValue(txDbService)
        .overrideProvider(AUTH_GATEWAY)
        .useValue(authHarness)
        .overrideProvider(USERS_REPOSITORY)
        .useValue(authHarness)
        .overrideProvider(OrdersRealtimePublisher)
        .useValue(realtimeStub)
        .compile();

      app = moduleRef.createNestApplication();
      app.setGlobalPrefix('api/v1');
      await app.init();
    }, 30_000);

    afterAll(async () => {
      if (txClient) {
        await txClient.query('ROLLBACK').catch(() => undefined);
        txClient.release();
      }
      if (app) {
        await app.close();
      }
      if (pool) {
        await pool.end();
      }
    });

    it('ينفذ دورة الطلب الكاملة من السلة حتى الإكمال مع تجميع المكونات المشتركة وSnapshot الأسعار والأسماء وIdempotency وKDS ومنع الخصم المكرر', async () => {
      const suffix = randomUUID().slice(0, 6).toUpperCase();

      // 1. تهيئة مكونين مشتركين (دقيق 10 كغ، زيت 5 لتر) وفئتين وصنفين بوصفات BOM
      const flourRes = await request(app.getHttpServer())
        .post('/api/v1/menu/ingredients')
        .set('Authorization', `Bearer ${tokens.manager}`)
        .send({
          code: `P6-FLR-${suffix}`,
          nameAr: `دقيق طلبات ${suffix}`,
          unit: 'kg',
          unitCost: 12,
          storageCategory: 'dry',
          isPerishable: false,
          isActive: true,
        })
        .expect(201);
      flourId = flourRes.body.id as string;

      const oilRes = await request(app.getHttpServer())
        .post('/api/v1/menu/ingredients')
        .set('Authorization', `Bearer ${tokens.manager}`)
        .send({
          code: `P6-OIL-${suffix}`,
          nameAr: `زيت طلبات ${suffix}`,
          unit: 'liter',
          unitCost: 30,
          storageCategory: 'dry',
          isPerishable: false,
          isActive: true,
        })
        .expect(201);
      oilId = oilRes.body.id as string;

      await request(app.getHttpServer())
        .post('/api/v1/inventory/movements/receive')
        .set('Authorization', `Bearer ${tokens.inventory_officer}`)
        .send({ ingredientId: flourId, quantity: 10, unit: 'kg', isInitialStock: true })
        .expect(201);

      await request(app.getHttpServer())
        .post('/api/v1/inventory/movements/receive')
        .set('Authorization', `Bearer ${tokens.inventory_officer}`)
        .send({ ingredientId: oilId, quantity: 5, unit: 'liter', isInitialStock: true })
        .expect(201);

      const catRes = await request(app.getHttpServer())
        .post('/api/v1/menu/categories')
        .set('Authorization', `Bearer ${tokens.manager}`)
        .send({
          slug: `p6-bakery-${suffix.toLowerCase()}`,
          nameAr: `قسم المخبوزات والمشويات ${suffix}`,
          displayOrder: 1,
          isActive: true,
        })
        .expect(201);

      // الصنف 1 (مشويات عبر وسم station:grill): سعر 45، يحتاج 0.300 كغ دقيق (+10% هدر = 0.330) + 0.200 لتر زيت
      const dish1Res = await request(app.getHttpServer())
        .post('/api/v1/menu/items')
        .set('Authorization', `Bearer ${tokens.manager}`)
        .send({
          categoryId: catRes.body.id,
          sku: `P6-GRL-${suffix}`,
          nameAr: `صفيحة مشوية أصلية ${suffix}`,
          price: 45,
          prepTimeMinutes: 14,
          tags: ['station:grill', 'ساخن'],
          isAvailable: true,
        })
        .expect(201);
      grillDishId = dish1Res.body.id as string;

      // الصنف 2 (الفرن عبر وسم station:bakery): سعر 25، يحتاج 0.200 كغ دقيق + 0.100 لتر زيت
      const dish2Res = await request(app.getHttpServer())
        .post('/api/v1/menu/items')
        .set('Authorization', `Bearer ${tokens.manager}`)
        .send({
          categoryId: catRes.body.id,
          sku: `P6-BKR-${suffix}`,
          nameAr: `منقوشة زعتر بالفرن ${suffix}`,
          price: 25,
          prepTimeMinutes: 8,
          tags: ['station:bakery'],
          isAvailable: true,
        })
        .expect(201);
      bakeryDishId = dish2Res.body.id as string;

      await request(app.getHttpServer())
        .put(`/api/v1/menu/items/${grillDishId}/recipe`)
        .set('Authorization', `Bearer ${tokens.manager}`)
        .send({
          components: [
            { ingredientId: flourId, quantityRequired: 0.3, wasteFactorPct: 10, isOptional: false },
            { ingredientId: oilId, quantityRequired: 0.2, wasteFactorPct: 0, isOptional: false },
          ],
        })
        .expect(200);

      await request(app.getHttpServer())
        .put(`/api/v1/menu/items/${bakeryDishId}/recipe`)
        .set('Authorization', `Bearer ${tokens.manager}`)
        .send({
          components: [
            { ingredientId: flourId, quantityRequired: 0.2, wasteFactorPct: 0, isOptional: false },
            { ingredientId: oilId, quantityRequired: 0.1, wasteFactorPct: 0, isOptional: false },
          ],
        })
        .expect(200);

      // 2. معاينة السلة (2 × الصنف 1 + 1 × الصنف 2 = 2*45 + 25 = 115):
      //    لا يجوز خصم أو حجز أي كمية من المخزون عند معاينة السلة!
      const cartRes = await request(app.getHttpServer())
        .post('/api/v1/orders/validate-cart')
        .set('Authorization', `Bearer ${tokens.customer}`)
        .send({
          orderType: 'dine_in',
          tableId,
          items: [
            { menuItemId: grillDishId, quantity: 2, specialInstructions: 'مقرمشة' },
            { menuItemId: bakeryDishId, quantity: 1 },
          ],
        })
        .expect(200);

      expect(cartRes.body.valid).toBe(true);
      expect(cartRes.body.subtotal).toBe(115);
      expect(cartRes.body.items[0].station).toBe('grill');
      expect(cartRes.body.items[1].station).toBe('bakery');

      const stockAfterCart = await request(app.getHttpServer())
        .get(`/api/v1/inventory/stock/${flourId}`)
        .set('Authorization', `Bearer ${tokens.inventory_officer}`)
        .expect(200);
      expect(stockAfterCart.body.stock.onHandQty).toBe(10);
      expect(stockAfterCart.body.stock.reservedQty).toBe(0);

      // 3. رفض محاولة تزوير السعر أو الإجمالي من Frontend (400) ورفض تطبيق الزبون لخصم مالي (403)
      await request(app.getHttpServer())
        .post('/api/v1/orders')
        .set('Authorization', `Bearer ${tokens.customer}`)
        .send({
          orderType: 'dine_in',
          tableId,
          totalAmount: 1,
          items: [{ menuItemId: grillDishId, quantity: 1 }],
        })
        .expect(400);

      await request(app.getHttpServer())
        .post('/api/v1/orders')
        .set('Authorization', `Bearer ${tokens.customer}`)
        .send({
          orderType: 'dine_in',
          tableId,
          discountAmount: 10,
          items: [{ menuItemId: grillDishId, quantity: 1 }],
        })
        .expect(403);

      // 4. إنشاء الطلب مع مفتاح Idempotency (استهلاك متوقع: دقيق = 2*0.33 + 0.2 = 0.86 كغ، زيت = 2*0.2 + 0.1 = 0.50 لتر)
      const idemKey = `ord_p6_e2e_${suffix}`;
      const createRes = await request(app.getHttpServer())
        .post('/api/v1/orders')
        .set('Authorization', `Bearer ${tokens.customer}`)
        .send({
          orderType: 'dine_in',
          tableId,
          customerNotes: 'تقديم ساخن معاً',
          idempotencyKey: idemKey,
          items: [
            { menuItemId: grillDishId, quantity: 2, specialInstructions: 'مقرمشة' },
            { menuItemId: bakeryDishId, quantity: 1 },
          ],
        })
        .expect(201);

      const createdOrder = createRes.body as OrderDetailDto;
      expect(createdOrder.orderStatus).toBe('pending');
      expect(createdOrder.inventoryState).toBe('reserved');
      expect(createdOrder.subtotal).toBe(115);
      expect(createdOrder.totalAmount).toBe(115);
      expect(createdOrder.items).toHaveLength(2);
      expect(createdOrder.items[0].unitPrice).toBe(45);
      expect(createdOrder.items[0].lineTotal).toBe(90);

      // 5. التحقق من DB-backed Idempotency: إعادة إرسال نفس الطلب بنفس المفتاح يُرجع نفس الطلب دون حجز مزدوج
      const replayRes = await request(app.getHttpServer())
        .post('/api/v1/orders')
        .set('Authorization', `Bearer ${tokens.customer}`)
        .send({
          orderType: 'dine_in',
          tableId,
          customerNotes: 'تقديم ساخن معاً',
          idempotencyKey: idemKey,
          items: [
            { menuItemId: grillDishId, quantity: 2, specialInstructions: 'مقرمشة' },
            { menuItemId: bakeryDishId, quantity: 1 },
          ],
        })
        .expect(201);
      expect(replayRes.body.id).toBe(createdOrder.id);

      // التحقق من حجز المكونات (onHand لا يزال 10 و5، بينما reserved = 0.86 و0.50)
      const flourReserved = await request(app.getHttpServer())
        .get(`/api/v1/inventory/stock/${flourId}`)
        .set('Authorization', `Bearer ${tokens.inventory_officer}`)
        .expect(200);
      expect(flourReserved.body.stock.onHandQty).toBe(10);
      expect(flourReserved.body.stock.reservedQty).toBe(0.86);
      expect(flourReserved.body.stock.availableQty).toBe(9.14);

      const oilReserved = await request(app.getHttpServer())
        .get(`/api/v1/inventory/stock/${oilId}`)
        .set('Authorization', `Bearer ${tokens.inventory_officer}`)
        .expect(200);
      expect(oilReserved.body.stock.onHandQty).toBe(5);
      expect(oilReserved.body.stock.reservedQty).toBe(0.5);

      // 6. تعديل اسم وسعر الصنف لاحقاً والتحقق من بقاء Snapshot الطلب القديم ثابتاً لا يتغير
      await request(app.getHttpServer())
        .patch(`/api/v1/menu/items/${grillDishId}`)
        .set('Authorization', `Bearer ${tokens.manager}`)
        .send({
          nameAr: `صفيحة معدلة لاحقاً ${suffix}`,
          price: 99,
        })
        .expect(200);

      const afterMenuEditRes = await request(app.getHttpServer())
        .get(`/api/v1/orders/${createdOrder.id}`)
        .set('Authorization', `Bearer ${tokens.manager}`)
        .expect(200);
      const snapGrillItem = (afterMenuEditRes.body as OrderDetailDto).items.find(
        (i) => i.menuItemId === grillDishId,
      )!;
      expect(snapGrillItem.menuItemNameAr).toBe(`صفيحة مشوية أصلية ${suffix}`);
      expect(snapGrillItem.unitPrice).toBe(45);

      // 7. تأكيد الطلب وظهوره في KDS مع توزيع المحطات وحجب بيانات الزبون
      await request(app.getHttpServer())
        .post(`/api/v1/orders/${createdOrder.id}/confirm`)
        .set('Authorization', `Bearer ${tokens.receptionist}`)
        .expect(200);

      const kdsRes = await request(app.getHttpServer())
        .get('/api/v1/kds/orders?station=grill')
        .set('Authorization', `Bearer ${tokens.kitchen_staff}`)
        .expect(200);
      const kdsTicket = (kdsRes.body.orders as KdsOrderDto[]).find(
        (o) => o.id === createdOrder.id,
      );
      expect(kdsTicket).toBeDefined();
      expect(kdsTicket!.orderStatus).toBe('confirmed');
      expect(kdsTicket!.items).toHaveLength(1);
      expect(kdsTicket!.items[0].station).toBe('grill');
      expect(kdsTicket!.items[0].menuItemNameAr).toBe(
        `صفيحة مشوية أصلية ${suffix}`,
      );
      expect('totalAmount' in kdsTicket!).toBe(false);
      expect('customerName' in kdsTicket!).toBe(false);

      // 8. بدء التحضير -> خصم فعلي ذري من المخزون مرة واحدة فقط (onHand: 10->9.14 و 5->4.5، reserved -> 0)
      const prepRes = await request(app.getHttpServer())
        .post(`/api/v1/orders/${createdOrder.id}/start-preparation`)
        .set('Authorization', `Bearer ${tokens.kitchen_staff}`)
        .send({})
        .expect(200);
      expect(prepRes.body.orderStatus).toBe('preparing');
      expect(prepRes.body.inventoryState).toBe('consumed');

      const flourConsumed = await request(app.getHttpServer())
        .get(`/api/v1/inventory/stock/${flourId}`)
        .set('Authorization', `Bearer ${tokens.inventory_officer}`)
        .expect(200);
      expect(flourConsumed.body.stock.onHandQty).toBe(9.14);
      expect(flourConsumed.body.stock.reservedQty).toBe(0);

      const oilConsumed = await request(app.getHttpServer())
        .get(`/api/v1/inventory/stock/${oilId}`)
        .set('Authorization', `Bearer ${tokens.inventory_officer}`)
        .expect(200);
      expect(oilConsumed.body.stock.onHandQty).toBe(4.5);
      expect(oilConsumed.body.stock.reservedQty).toBe(0);

      // 9. محاولة تكرار بدء التحضير (Double Deduction) ومحاولة الإلغاء بعد بدء التحضير -> كلاهما مرفوض 409
      const dupPrep = await request(app.getHttpServer())
        .post(`/api/v1/orders/${createdOrder.id}/start-preparation`)
        .set('Authorization', `Bearer ${tokens.kitchen_staff}`)
        .send({})
        .expect(409);
      expect(dupPrep.body.errorCode).toBe('DOUBLE_DEDUCTION_PREVENTED');

      const cancelAfterPrep = await request(app.getHttpServer())
        .post(`/api/v1/orders/${createdOrder.id}/cancel`)
        .set('Authorization', `Bearer ${tokens.manager}`)
        .send({ reason: 'محاولة إلغاء بعد الاستهلاك' })
        .expect(409);
      expect(cancelAfterPrep.body.errorCode).toBe(
        'CANNOT_CANCEL_AFTER_PREPARATION_STARTED',
      );

      // 10. تحديث حالة عنصر في KDS ثم تحويل الطلب إلى Ready -> رفض الإكمال المباشر لطلب صالة -> Serve -> Complete
      const firstItemId = createdOrder.items[0].id;
      await request(app.getHttpServer())
        .patch(`/api/v1/kds/orders/${createdOrder.id}/items/${firstItemId}/status`)
        .set('Authorization', `Bearer ${tokens.kitchen_staff}`)
        .send({ status: 'ready' })
        .expect(200);

      await request(app.getHttpServer())
        .post(`/api/v1/orders/${createdOrder.id}/ready`)
        .set('Authorization', `Bearer ${tokens.kitchen_staff}`)
        .expect(200);

      const skipServe = await request(app.getHttpServer())
        .post(`/api/v1/orders/${createdOrder.id}/complete`)
        .set('Authorization', `Bearer ${tokens.receptionist}`)
        .expect(400);
      expect(skipServe.body.errorCode).toBe(
        'DINE_IN_REQUIRES_SERVED_BEFORE_COMPLETION',
      );

      await request(app.getHttpServer())
        .post(`/api/v1/orders/${createdOrder.id}/serve`)
        .set('Authorization', `Bearer ${tokens.receptionist}`)
        .expect(200);

      const completedRes = await request(app.getHttpServer())
        .post(`/api/v1/orders/${createdOrder.id}/complete`)
        .set('Authorization', `Bearer ${tokens.receptionist}`)
        .expect(200);
      expect(completedRes.body.orderStatus).toBe('completed');
      expect(completedRes.body.completedAt).toBeTruthy();

      // 11. التحقق من سجل الطلب وحركات المخزون المرتبطة به (حركتان فقط لكل مكون: reservation + consumption)
      const auditRes = await request(app.getHttpServer())
        .get(`/api/v1/orders/${createdOrder.id}/audit`)
        .set('Authorization', `Bearer ${tokens.manager}`)
        .expect(200);

      const movs = auditRes.body.inventoryMovements as OrderInventoryMovementDto[];
      expect(movs).toHaveLength(4);
      expect(
        movs.filter((m) => m.transactionType === 'reservation'),
      ).toHaveLength(2);
      expect(
        movs.filter((m) => m.transactionType === 'consumption'),
      ).toHaveLength(2);

      // التحقق من نشر أحداث Realtime طوال دورة الحياة
      expect(
        publishedEvents
          .filter((e) => e.orderId === createdOrder.id)
          .map((e) => e.eventType),
      ).toEqual(
        expect.arrayContaining([
          'order_created',
          'order_confirmed',
          'preparation_started',
          'order_item_updated',
          'order_ready',
          'order_served',
          'order_completed',
        ]),
      );
    }, 45_000);

    it('يدعم الإلغاء قبل التحضير وتحرير الحجز ومنع الإلغاء المكرر وحجب نقص المخزون واكتشاف التأخير SLA وعزل الصلاحيات RBAC', async () => {
      const suffix = randomUUID().slice(0, 6).toUpperCase();

      // 1. محاولة طلب كمية تتجاوز الرصيد المتاح -> 409 INSUFFICIENT_STOCK + إشارة النقص في validate-cart
      const shortCart = await request(app.getHttpServer())
        .post('/api/v1/orders/validate-cart')
        .set('Authorization', `Bearer ${tokens.customer}`)
        .send({
          orderType: 'takeaway',
          items: [{ menuItemId: bakeryDishId, quantity: 60 }], // 60 * 0.2 = 12 kg > 9.14 kg
        })
        .expect(200);
      expect(shortCart.body.valid).toBe(false);
      expect(shortCart.body.items[0].canFulfillStock).toBe(false);
      expect(shortCart.body.items[0].shortageReason).toBeTruthy();

      const shortOrder = await request(app.getHttpServer())
        .post('/api/v1/orders')
        .set('Authorization', `Bearer ${tokens.customer}`)
        .send({
          orderType: 'takeaway',
          items: [{ menuItemId: bakeryDishId, quantity: 60 }],
        })
        .expect(409);
      expect(shortOrder.body.errorCode).toBe('INSUFFICIENT_STOCK');

      // 2. إنشاء طلب سفري، تعديله أثناء pending، ثم إلغاؤه قبل التحضير والتحقق من تحرير المخزون بالكامل
      const flourBeforeCancel = await request(app.getHttpServer())
        .get(`/api/v1/inventory/stock/${flourId}`)
        .set('Authorization', `Bearer ${tokens.inventory_officer}`)
        .expect(200);
      const onHandBeforeCancel = Number(flourBeforeCancel.body.stock.onHandQty);
      const reservedBeforeCancel = Number(
        flourBeforeCancel.body.stock.reservedQty,
      );

      const takeawayRes = await request(app.getHttpServer())
        .post('/api/v1/orders')
        .set('Authorization', `Bearer ${tokens.customer}`)
        .send({
          orderType: 'takeaway',
          customerNotes: 'ملاحظة أولية',
          idempotencyKey: `ord_cancel_${suffix}`,
          items: [{ menuItemId: bakeryDishId, quantity: 3 }], // 0.6 kg flour, 0.3 L oil
        })
        .expect(201);
      const cancelOrderId = takeawayRes.body.id as string;

      // الزبون B ممنوع من قراءة أو تعديل أو إلغاء طلب الزبون A (403)
      await request(app.getHttpServer())
        .get(`/api/v1/orders/${cancelOrderId}`)
        .set('Authorization', `Bearer ${customerBToken}`)
        .expect(403);
      await request(app.getHttpServer())
        .patch(`/api/v1/orders/${cancelOrderId}`)
        .set('Authorization', `Bearer ${customerBToken}`)
        .send({ customerNotes: 'تطفل' })
        .expect(403);
      await request(app.getHttpServer())
        .post(`/api/v1/orders/${cancelOrderId}/cancel`)
        .set('Authorization', `Bearer ${customerBToken}`)
        .send({ reason: 'محاولة إلغاء غير مخولة' })
        .expect(403);

      // الزبون A يعدّل ملاحظة طلبه بنجاح أثناء pending
      const updRes = await request(app.getHttpServer())
        .patch(`/api/v1/orders/${cancelOrderId}`)
        .set('Authorization', `Bearer ${tokens.customer}`)
        .send({ customerNotes: 'تغليف إضافي' })
        .expect(200);
      expect(updRes.body.customerNotes).toBe('تغليف إضافي');

      // إلغاء الطلب قبل بدء التحضير -> تحرير الحجز (release)
      const cancelRes = await request(app.getHttpServer())
        .post(`/api/v1/orders/${cancelOrderId}/cancel`)
        .set('Authorization', `Bearer ${tokens.customer}`)
        .send({ reason: 'تراجع عن الطلب قبل التحضير' })
        .expect(200);
      expect(cancelRes.body.orderStatus).toBe('cancelled');
      expect(cancelRes.body.inventoryState).toBe('released');

      // تكرار الإلغاء مرفوض (409) ولا ينشئ حركة release مكررة
      await request(app.getHttpServer())
        .post(`/api/v1/orders/${cancelOrderId}/cancel`)
        .set('Authorization', `Bearer ${tokens.customer}`)
        .send({ reason: 'تكرار إلغاء' })
        .expect(409);

      const flourAfterRelease = await request(app.getHttpServer())
        .get(`/api/v1/inventory/stock/${flourId}`)
        .set('Authorization', `Bearer ${tokens.inventory_officer}`)
        .expect(200);
      expect(flourAfterRelease.body.stock.onHandQty).toBe(onHandBeforeCancel);
      expect(flourAfterRelease.body.stock.reservedQty).toBe(
        reservedBeforeCancel,
      );

      // 3. فحص SLA وتحديد الطلبات المتأخرة في KDS
      const delayedOrderRes = await request(app.getHttpServer())
        .post('/api/v1/orders')
        .set('Authorization', `Bearer ${tokens.receptionist}`)
        .send({
          orderType: 'takeaway',
          items: [{ menuItemId: bakeryDishId, quantity: 1 }],
        })
        .expect(201);
      const delayedId = delayedOrderRes.body.id as string;

      await txDbService.query(
        `UPDATE public.orders SET placed_at = clock_timestamp() - interval '45 minutes', estimated_prep_minutes = 10 WHERE id = $1`,
        [delayedId],
      );

      const delayedKds = await request(app.getHttpServer())
        .get('/api/v1/kds/orders?delayedOnly=true')
        .set('Authorization', `Bearer ${tokens.kitchen_staff}`)
        .expect(200);
      const foundDelayed = (delayedKds.body.orders as KdsOrderDto[]).find(
        (o) => o.id === delayedId,
      );
      expect(foundDelayed).toBeDefined();
      expect(foundDelayed!.slaStatus).toBe('delayed');
      expect(foundDelayed!.delayMinutes).toBeGreaterThan(20);
      expect(foundDelayed!.slaBreachedAt).toBeTruthy();

      // 4. التحقق من مصفوفة الصلاحيات RBAC
      await request(app.getHttpServer()).get('/api/v1/orders').expect(401);
      await request(app.getHttpServer())
        .get('/api/v1/kds/orders')
        .set('Authorization', `Bearer ${tokens.customer}`)
        .expect(403);
      await request(app.getHttpServer())
        .get('/api/v1/orders')
        .set('Authorization', `Bearer ${tokens.inventory_officer}`)
        .expect(403);
      await request(app.getHttpServer())
        .get('/api/v1/kds/orders')
        .set('Authorization', `Bearer ${tokens.inventory_officer}`)
        .expect(403);
      await request(app.getHttpServer())
        .post('/api/v1/orders')
        .set('Authorization', `Bearer ${tokens.kitchen_staff}`)
        .send({ orderType: 'takeaway', items: [{ menuItemId: bakeryDishId, quantity: 1 }] })
        .expect(403);
      await request(app.getHttpServer())
        .post(`/api/v1/orders/${delayedId}/complete`)
        .set('Authorization', `Bearer ${tokens.kitchen_staff}`)
        .expect(403);
    }, 45_000);

    it('يثبت سلامة التزامن الحي على اتصالَي PostgreSQL حقيقيين مستقلين (FOR UPDATE و pg_advisory_xact_lock) دون ترك أي صف اختباري في السحابة', async () => {
      const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
      const tag = randomUUID().slice(0, 6).toUpperCase();
      const tempUserId = randomUUID();
      const tempCatId = randomUUID();
      const tempIngId = randomUUID();
      const tempBomItemId = randomUUID();
      const tempNoBomItemId = randomUUID();
      const tempLockOrderId = randomUUID();
      const tempCancelOrderId = randomUUID();
      const tempOrderIdsToDelete: string[] = [
        tempLockOrderId,
        tempCancelOrderId,
      ];

      const realDb = new DatabaseService(pool, null);
      const realOrdersRepo = new PgOrdersRepository(realDb);
      const slaConfig = { warningThresholdPct: 80, criticalDelayMinutes: 5 };
      const actor: AuthenticatedUser = {
        id: tempUserId,
        authUserId: tempUserId,
        email: `p6_conc_${tag}@test.local`,
        fullName: 'مختبر تزامن الطلبات',
        role: 'manager',
        accountStatus: 'active',
        accessToken: 'tok',
      };

      const connA = await pool.connect();

      try {
        await pool.query(
          `INSERT INTO public.users (id, auth_user_id, email, full_name, role, account_status) VALUES ($1, $1, $2, $3, 'manager', 'active')`,
          [tempUserId, actor.email, actor.fullName],
        );
        await pool.query(
          `INSERT INTO public.menu_categories (id, slug, name_ar, is_active) VALUES ($1, $2, 'فئة تزامن P6', true)`,
          [tempCatId, `p6-conc-${tag.toLowerCase()}`],
        );
        await pool.query(
          `INSERT INTO public.ingredients (id, code, name_ar, unit, unit_cost, is_active) VALUES ($1, $2, 'لحم اختبار التزامن', 'kg', 50, true)`,
          [tempIngId, `P6-CONC-${tag}`],
        );
        // الرصيد 1.000 كغ فقط: يكفي لطلب واحد يستهلك 0.800 كغ (يتبقى 0.200 كغ لا تكفي لطلب ثانٍ)
        await pool.query(
          `INSERT INTO public.inventory_stock (ingredient_id, on_hand_qty, reserved_qty) VALUES ($1, 1.000, 0.000)`,
          [tempIngId],
        );
        await pool.query(
          `INSERT INTO public.menu_items (id, category_id, sku, name_ar, price, prep_time_minutes, is_available)
           VALUES
             ($1, $3, $4, 'ستيك اختبار التزامن', 80, 12, true),
             ($2, $3, $5, 'مشروب تزامن idempotency', 15, 5, true)`,
          [tempBomItemId, tempNoBomItemId, tempCatId, `STK-${tag}`, `DRK-${tag}`],
        );
        await pool.query(
          `INSERT INTO public.menu_item_ingredients (menu_item_id, ingredient_id, quantity_required, waste_factor_pct, is_optional) VALUES ($1, $2, 0.800, 0, false)`,
          [tempBomItemId, tempIngId],
        );

        // 1. تزامن طلبين على آخر كمية متاحة (1.000 كغ):
        //    connA يقفل صف inventory_stock بـ FOR UPDATE ويحجز 0.800 كغ ويحتفظ بالقفل 180ms،
        //    بينما connB (عبر realOrdersRepo.createOrderAtomic) ينتظر فك القفل، يقرأ المتاح (0.200 كغ) ويرفض الطلب بـ 409 INSUFFICIENT_STOCK ويتراجع ذرياً!
        await connA.query('BEGIN');
        await connA.query(
          `SELECT on_hand_qty FROM public.inventory_stock WHERE ingredient_id = $1 FOR UPDATE`,
          [tempIngId],
        );
        await connA.query(
          `UPDATE public.inventory_stock SET reserved_qty = 0.800 WHERE ingredient_id = $1`,
          [tempIngId],
        );

        const oversellStart = Date.now();
        const [, oversellOutcome] = await Promise.all([
          (async () => {
            await sleep(180);
            await connA.query('COMMIT');
          })(),
          realOrdersRepo
            .createOrderAtomic({
              actor,
              dto: {
                orderType: 'takeaway',
                idempotencyKey: `conc_over_${tag}`,
                items: [{ menuItemId: tempBomItemId, quantity: 1 }],
              },
              taxRatePct: 0,
              slaConfig,
            })
            .then(() => 'UNEXPECTED_SUCCESS')
            .catch((err: unknown) => err),
        ]);

        expect(Date.now() - oversellStart).toBeGreaterThanOrEqual(140);
        expect(oversellOutcome).toBeInstanceOf(ConflictException);

        // 2. تزامن طلبين حقيقيين بنفس Idempotency Key عبر pg_advisory_xact_lock -> يُنشأ طلب واحد فقط ويعيد كلاهما نفس orderId!
        const [idemRes1, idemRes2] = await Promise.all([
          realOrdersRepo.createOrderAtomic({
            actor,
            dto: {
              orderType: 'takeaway',
              idempotencyKey: `conc_idem_${tag}`,
              items: [{ menuItemId: tempNoBomItemId, quantity: 1 }],
            },
            taxRatePct: 0,
            slaConfig,
          }),
          realOrdersRepo.createOrderAtomic({
            actor,
            dto: {
              orderType: 'takeaway',
              idempotencyKey: `conc_idem_${tag}`,
              items: [{ menuItemId: tempNoBomItemId, quantity: 1 }],
            },
            taxRatePct: 0,
            slaConfig,
          }),
        ]);
        expect(idemRes1.id).toBe(idemRes2.id);
        tempOrderIdsToDelete.push(idemRes1.id);

        // 3. تزامن عمليتَي بدء تحضير (Double Deduction) عبر FOR UPDATE على صف الطلب
        await pool.query(
          `INSERT INTO public.orders (id, order_number, customer_id, order_type, order_status, inventory_state, subtotal, total_amount)
           VALUES ($1, $2, $3, 'takeaway', 'confirmed', 'reserved', 80, 80)`,
          [tempLockOrderId, `ORD-CONCP-${tag}`, tempUserId],
        );
        await connA.query('BEGIN');
        await connA.query(
          `SELECT id FROM public.orders WHERE id = $1 FOR UPDATE`,
          [tempLockOrderId],
        );
        await connA.query(
          `UPDATE public.orders SET order_status = 'preparing', inventory_state = 'consumed' WHERE id = $1`,
          [tempLockOrderId],
        );

        const prepStart = Date.now();
        const [, prepOutcome] = await Promise.all([
          (async () => {
            await sleep(180);
            await connA.query('COMMIT');
          })(),
          realOrdersRepo
            .startPreparationAtomic({
              actor,
              orderId: tempLockOrderId,
              slaConfig,
            })
            .then(() => 'UNEXPECTED_SUCCESS')
            .catch((err: unknown) => err),
        ]);
        expect(Date.now() - prepStart).toBeGreaterThanOrEqual(140);
        expect(prepOutcome).toBeInstanceOf(ConflictException);

        // 4. تزامن عمليتَي إلغاء متزامنتين على نفس الطلب -> الثانية تنتظر القفل وتُرفض بـ 409
        await pool.query(
          `INSERT INTO public.orders (id, order_number, customer_id, order_type, order_status, inventory_state, subtotal, total_amount)
           VALUES ($1, $2, $3, 'takeaway', 'pending', 'none', 15, 15)`,
          [tempCancelOrderId, `ORD-CONCC-${tag}`, tempUserId],
        );
        const [c1, c2] = await Promise.allSettled([
          realOrdersRepo.cancelOrderAtomic({
            actor,
            orderId: tempCancelOrderId,
            reason: 'إلغاء متزامن أول',
            slaConfig,
          }),
          realOrdersRepo.cancelOrderAtomic({
            actor,
            orderId: tempCancelOrderId,
            reason: 'إلغاء متزامن ثانٍ',
            slaConfig,
          }),
        ]);
        expect([c1, c2].filter((r) => r.status === 'fulfilled')).toHaveLength(1);
        expect([c1, c2].filter((r) => r.status === 'rejected')).toHaveLength(1);
      } finally {
        await connA.query('ROLLBACK').catch(() => undefined);
        connA.release();

        // حذف نظيف 100% لجميع صفوف الاختبار المؤقتة (لم يُدرج أي صف في inventory_transactions على الاتصال الحقيقي)
        await pool
          .query(
            `DELETE FROM public.notifications WHERE related_entity_type = 'order' AND related_entity_id = ANY($1::uuid[])`,
            [tempOrderIdsToDelete],
          )
          .catch(() => undefined);
        await pool
          .query(`DELETE FROM public.orders WHERE id = ANY($1::uuid[])`, [
            tempOrderIdsToDelete,
          ])
          .catch(() => undefined);
        await pool
          .query(
            `DELETE FROM public.menu_item_ingredients WHERE menu_item_id = $1`,
            [tempBomItemId],
          )
          .catch(() => undefined);
        await pool
          .query(`DELETE FROM public.menu_items WHERE id = ANY($1::uuid[])`, [
            [tempBomItemId, tempNoBomItemId],
          ])
          .catch(() => undefined);
        await pool
          .query(`DELETE FROM public.menu_categories WHERE id = $1`, [
            tempCatId,
          ])
          .catch(() => undefined);
        await pool
          .query(`DELETE FROM public.ingredients WHERE id = $1`, [tempIngId])
          .catch(() => undefined);
        await pool
          .query(`DELETE FROM public.users WHERE id = $1`, [tempUserId])
          .catch(() => undefined);
      }
    }, 45_000);

    it('يفرض عزل RLS الحي على مستوى PostgreSQL لجدولَي orders وorder_items عبر الأدوار الستة', async () => {
      const rlsClient = await pool.connect();
      try {
        await rlsClient.query('BEGIN');

        const ids = {
          custA: randomUUID(),
          custB: randomUUID(),
          receptionist: randomUUID(),
          kitchen: randomUUID(),
          officer: randomUUID(),
          manager: randomUUID(),
          cat: randomUUID(),
          item: randomUUID(),
          orderA: randomUUID(),
          orderB: randomUUID(),
        };
        const tag = ids.orderA.slice(0, 6).toUpperCase();

        await rlsClient.query(
          `
            INSERT INTO public.users (id, auth_user_id, email, full_name, role, account_status)
            VALUES
              ($1, $1, 'p6_rls_ca@test.local', 'زبون أ', 'customer', 'active'),
              ($2, $2, 'p6_rls_cb@test.local', 'زبون ب', 'customer', 'active'),
              ($3, $3, 'p6_rls_rec@test.local', 'استقبال', 'receptionist', 'active'),
              ($4, $4, 'p6_rls_kit@test.local', 'مطبخ', 'kitchen_staff', 'active'),
              ($5, $5, 'p6_rls_off@test.local', 'مخزون', 'inventory_officer', 'active'),
              ($6, $6, 'p6_rls_mgr@test.local', 'مدير', 'manager', 'active')
          `,
          [
            ids.custA,
            ids.custB,
            ids.receptionist,
            ids.kitchen,
            ids.officer,
            ids.manager,
          ],
        );

        await rlsClient.query(
          `INSERT INTO public.menu_categories (id, slug, name_ar) VALUES ($1, $2, 'فئة RLS')`,
          [ids.cat, `rls6-${tag.toLowerCase()}`],
        );
        await rlsClient.query(
          `INSERT INTO public.menu_items (id, category_id, sku, name_ar, price, prep_time_minutes) VALUES ($1, $2, $3, 'صنف RLS', 20, 10)`,
          [ids.item, ids.cat, `RLS6-${tag}`],
        );

        await rlsClient.query(
          `
            INSERT INTO public.orders (id, order_number, customer_id, order_type, order_status, subtotal, total_amount)
            VALUES
              ($1, $3, $5, 'takeaway', 'pending', 20, 20),
              ($2, $4, $6, 'takeaway', 'confirmed', 40, 40)
          `,
          [ids.orderA, ids.orderB, `ORD-RLSA-${tag}`, `ORD-RLSB-${tag}`, ids.custA, ids.custB],
        );
        await rlsClient.query(
          `
            INSERT INTO public.order_items (order_id, menu_item_id, quantity, unit_price)
            VALUES ($1, $3, 1, 20), ($2, $3, 2, 20)
          `,
          [ids.orderA, ids.orderB, ids.item],
        );

        const switchRole = async (subUuid: string) => {
          await rlsClient.query('SET LOCAL ROLE authenticated');
          await rlsClient.query(
            `SELECT set_config('request.jwt.claims', json_build_object('sub', $1::text, 'role', 'authenticated')::text, true)`,
            [subUuid],
          );
          await rlsClient.query(
            `SELECT set_config('request.jwt.claim.sub', $1::text, true)`,
            [subUuid],
          );
        };

        // الزبون A يرى طلبه وعناصره فقط
        await switchRole(ids.custA);
        const custAOrders = await rlsClient.query<{ id: string }>(
          `SELECT id FROM public.orders WHERE id = ANY($1::uuid[])`,
          [[ids.orderA, ids.orderB]],
        );
        expect(custAOrders.rows.map((r) => r.id)).toEqual([ids.orderA]);

        const custAItems = await rlsClient.query<{ order_id: string }>(
          `SELECT order_id FROM public.order_items WHERE order_id = ANY($1::uuid[])`,
          [[ids.orderA, ids.orderB]],
        );
        expect(custAItems.rows.map((r) => r.order_id)).toEqual([ids.orderA]);

        // مسؤول المخزون لا يرى جدول الطلبات ولا عناصرها
        await switchRole(ids.officer);
        expect(
          (
            await rlsClient.query(
              `SELECT id FROM public.orders WHERE id = ANY($1::uuid[])`,
              [[ids.orderA, ids.orderB]],
            )
          ).rowCount,
        ).toBe(0);

        // طاقم المطبخ والاستقبال والمدير يرون الطلبين
        for (const staffId of [ids.kitchen, ids.receptionist, ids.manager]) {
          await switchRole(staffId);
          expect(
            (
              await rlsClient.query(
                `SELECT id FROM public.orders WHERE id = ANY($1::uuid[])`,
                [[ids.orderA, ids.orderB]],
              )
            ).rowCount,
          ).toBe(2);
        }
      } finally {
        await rlsClient.query('ROLLBACK').catch(() => undefined);
        rlsClient.release();
      }
    }, 30_000);
  },
);
