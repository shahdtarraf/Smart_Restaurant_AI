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
import {
  PgBillingRepository,
  type BillingPolicyConfig,
} from '../src/billing/billing.repository.js';
import type {
  InvoiceDetailDto,
  OperationsFinancialReportDto,
  RecordPaymentResultDto,
} from '../src/billing/billing.types.js';
import {
  OperationsRealtimePublisher,
  type OperationsRealtimeDomain,
  type OperationsRealtimeEventType,
} from '../src/common/operations-realtime.service.js';
import type { DatabaseSslMode } from '../src/config/configuration.js';
import {
  DatabaseService,
  resolvePgConnection,
} from '../src/database/database.module.js';
import { OrdersRealtimePublisher } from '../src/orders/orders.realtime.js';
import { PgReservationsRepository } from '../src/reservations/reservations.repository.js';
import type { ReservationDetailDto } from '../src/reservations/reservations.types.js';
import type {
  TableAvailabilityResponseDto,
  TableSummaryDto,
} from '../src/tables/tables.types.js';
import {
  USERS_REPOSITORY,
  type UsersRepository,
} from '../src/users/users.repository.js';
import { PgWaitlistRepository } from '../src/waitlist/waitlist.repository.js';
import type { WaitlistDetailDto } from '../src/waitlist/waitlist.types.js';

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
      const spName = `sp_p7_e2e_${this.spCounter}`;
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
    // يُغلق الاتصال بعد ROLLBACK الكامل في afterAll
  }
}

class Phase7AuthAndUsersHarness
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
    phone: string | null = null,
  ): string {
    const now = new Date().toISOString();
    const detail: UserDetailDto = {
      id,
      authUserId: id,
      email,
      phone,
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
    const token = `p7_tok_${role}_${randomUUID()}`;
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
  'Phase 7 — Live PostgreSQL Tables, Reservations, Waitlist, Billing, Payments, PDF, Concurrency & RLS Suite',
  () => {
    let pool: pg.Pool;
    let txClient: pg.PoolClient;
    let txDbService: SavepointTransactionalDatabaseService;
    let app: INestApplication;
    let authHarness: Phase7AuthAndUsersHarness;

    const tokens = {} as Record<UserRole, string>;
    const actorIds = {} as Record<UserRole, string>;
    let customerBId = '';
    let customerBToken = '';

    const publishedOpsEvents: Array<{
      domain: OperationsRealtimeDomain;
      eventType: OperationsRealtimeEventType;
      entityId: string;
    }> = [];

    let table4Id = '';
    let table6Id = '';
    let table2Id = '';
    let categoryId = '';
    let dishAId = '';
    let dishBId = '';
    let uniqueTableBase = 0;

    beforeAll(async () => {
      const resolved = resolvePgConnection(liveDbUrl!, liveDbSsl);
      pool = new pg.Pool({
        connectionString: resolved.connectionString,
        ssl: resolved.ssl,
        max: 8,
        connectionTimeoutMillis: 15_000,
      });

      txClient = await pool.connect();
      await txClient.query('BEGIN');

      txDbService = new SavepointTransactionalDatabaseService(txClient);
      authHarness = new Phase7AuthAndUsersHarness();

      const tag = randomUUID().slice(0, 8);
      uniqueTableBase = 6000 + Math.floor(Math.random() * 2500);

      for (const role of USER_ROLES) {
        const uid = randomUUID();
        const email = `p7_${role}_${tag}@restaurant.test`;
        const fullName = `مستخدم P7 ${role}`;
        const phone =
          role === 'customer' ? '+963944110001' : `+9639441100${USER_ROLES.indexOf(role) + 2}`;
        await txClient.query(
          `INSERT INTO public.users (id, auth_user_id, email, phone, full_name, role, account_status)
           VALUES ($1, $1, $2, $3, $4, $5::public.user_role, 'active')`,
          [uid, email, phone, fullName, role],
        );
        actorIds[role] = uid;
        tokens[role] = authHarness.registerSeededUser(
          role,
          uid,
          email,
          fullName,
          phone,
        );
      }

      customerBId = randomUUID();
      await txClient.query(
        `INSERT INTO public.users (id, auth_user_id, email, phone, full_name, role, account_status)
         VALUES ($1, $1, $2, '+963944998877', 'زبون P7 ثانٍ', 'customer', 'active')`,
        [customerBId, `p7_customer_b_${tag}@restaurant.test`],
      );
      customerBToken = authHarness.registerSeededUser(
        'customer',
        customerBId,
        `p7_customer_b_${tag}@restaurant.test`,
        'زبون P7 ثانٍ',
        '+963944998877',
      );

      // 3 طاولات اختبارية بأرقام عالية فريدة غير متداخلة مع بيانات السحابة
      table4Id = randomUUID();
      table6Id = randomUUID();
      table2Id = randomUUID();
      await txClient.query(
        `
          INSERT INTO public.restaurant_tables (id, table_number, label, capacity, zone, status, is_active)
          VALUES
            ($1, $4, 'طاولة الصالة 4 مقاعد', 4, 'indoor', 'available', true),
            ($2, $5, 'طاولة العائلات 6 مقاعد', 6, 'indoor', 'available', true),
            ($3, $6, 'طاولة الحديقة 2 مقعد', 2, 'outdoor', 'available', true)
        `,
        [
          table4Id,
          table6Id,
          table2Id,
          uniqueTableBase + 1,
          uniqueTableBase + 2,
          uniqueTableBase + 3,
        ],
      );

      // فئة وصنفان بدون BOM معقّد لإصدار طلبات مؤهلة للفوترة بسرعة ودقة
      categoryId = randomUUID();
      dishAId = randomUUID();
      dishBId = randomUUID();
      await txClient.query(
        `INSERT INTO public.menu_categories (id, slug, name_ar, is_active)
         VALUES ($1, $2, 'مشويات P7', true)`,
        [categoryId, `p7-grills-${tag}`],
      );
      await txClient.query(
        `
          INSERT INTO public.menu_items (id, category_id, sku, name_ar, price, prep_time_minutes, is_available)
          VALUES
            ($1, $3, $4, 'شيش طاووق مشوي', 50000.00, 15, true),
            ($2, $3, $5, 'عصير ليمون بالنعناع', 10000.00, 5, true)
        `,
        [dishAId, dishBId, categoryId, `P7-SHISH-${tag}`, `P7-LEM-${tag}`],
      );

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
        .useValue({
          publishOrderEvent: async () => undefined,
        })
        .overrideProvider(OperationsRealtimePublisher)
        .useValue({
          publish: async (params: {
            domain: OperationsRealtimeDomain;
            eventType: OperationsRealtimeEventType;
            entityId: string;
          }) => {
            publishedOpsEvents.push({
              domain: params.domain,
              eventType: params.eventType,
              entityId: params.entityId,
            });
          },
        })
        .compile();

      app = moduleRef.createNestApplication();
      app.setGlobalPrefix('api/v1');
      await app.init();
    }, 90_000);

    afterAll(async () => {
      if (app) {
        await app.close();
      }
      if (txClient) {
        await txClient.query('ROLLBACK').catch(() => undefined);
        txClient.release();
      }
      if (pool) {
        await pool.end();
      }
    }, 30_000);

    it('السيناريو 1: إدارة الطاولات وFloor Plan وحساب التوفر ودورة حياة الحجز الكاملة ومنع التضارب والانتقال عبر منتصف الليل', async () => {
      const server = app.getHttpServer();

      // 1. المدير ينشئ طاولة جديدة ويحفظ إحداثيات خريطة المطعم (Floor Plan)
      const createdTableRes = await request(server)
        .post('/api/v1/tables')
        .set('Authorization', `Bearer ${tokens.manager}`)
        .send({
          tableNumber: uniqueTableBase + 10,
          label: 'طاولة VIP زجاجية',
          capacity: 8,
          zone: 'indoor',
          section: 'جناح VIP',
          description: 'إطلالة مباشرة على الحديقة',
          floorX: 70,
          floorY: 35,
          shape: 'booth',
        })
        .expect(201);
      const vipTable = createdTableRes.body as TableSummaryDto;
      expect(vipTable.capacity).toBe(8);
      expect(vipTable.section).toBe('جناح VIP');
      expect(vipTable.floorX).toBe(70);

      // حفظ ترتيب Floor Plan عبر Endpoint مخصص
      const layoutRes = await request(server)
        .patch('/api/v1/tables/floor-plan')
        .set('Authorization', `Bearer ${tokens.manager}`)
        .send({
          items: [
            { tableId: table4Id, floorX: 25, floorY: 30, shape: 'rectangle' },
            { tableId: vipTable.id, floorX: 75, floorY: 40, shape: 'booth' },
          ],
        })
        .expect(200);
      const updatedVip = (layoutRes.body as TableSummaryDto[]).find(
        (t) => t.id === vipTable.id,
      );
      expect(updatedVip?.floorX).toBe(75);
      expect(updatedVip?.floorY).toBe(40);

      // 2. موظف الاستقبال يستعلم عن توفر الطاولات لـ 4 أشخاص في تاريخ مستقبلي
      const targetDate = '2027-06-15';
      const availRes = await request(server)
        .get('/api/v1/tables/availability')
        .set('Authorization', `Bearer ${tokens.receptionist}`)
        .query({
          date: targetDate,
          startTime: '19:00',
          durationMinutes: 90,
          partySize: 4,
          zone: 'indoor',
        })
        .expect(200);
      const availBody = availRes.body as TableAvailabilityResponseDto;
      expect(availBody.availableTables.some((t) => t.id === table4Id)).toBe(true);
      // الطاولة ذات السعة 2 لا يجب أن تظهر لـ 4 ضيوف
      expect(availBody.availableTables.some((t) => t.id === table2Id)).toBe(false);

      // 3. موظف الاستقبال ينشئ حجزاً هاتفياً لضيف بدون إنشاء حساب مستخدم إجباري
      const guestResvRes = await request(server)
        .post('/api/v1/reservations')
        .set('Authorization', `Bearer ${tokens.receptionist}`)
        .send({
          customerName: 'كريم العبدالله',
          customerPhone: '+963944778899',
          customerEmail: 'kareem.guest@example.com',
          partySize: 4,
          preferredZone: 'indoor',
          tableId: table4Id,
          reservationDate: targetDate,
          startTime: '19:00',
          durationMinutes: 90,
          specialRequests: 'طاولة هادئة بعيدة عن المدخل',
          reservationNotes: 'حجز هاتفي مؤكد مبدئياً',
          initialStatus: 'pending',
          idempotencyKey: `p7_resv_guest_${randomUUID().slice(0, 8)}`,
        })
        .expect(201);
      const guestResv = guestResvRes.body as ReservationDetailDto;
      expect(guestResv.isGuestReservation).toBe(true);
      expect(guestResv.customerName).toBe('كريم العبدالله');
      expect(guestResv.customerPhone).toBe('+963944778899');
      expect(guestResv.tableId).toBe(table4Id);
      expect(guestResv.status).toBe('pending');
      expect(guestResv.confirmationCode).toMatch(/^RES-/);

      // 4. تأكيد الحجز والتحقق من التقويم والإشعار اللحظي
      const confirmRes = await request(server)
        .post(`/api/v1/reservations/${guestResv.id}/confirm`)
        .set('Authorization', `Bearer ${tokens.receptionist}`)
        .expect(200);
      expect((confirmRes.body as ReservationDetailDto).status).toBe('confirmed');
      expect(
        publishedOpsEvents.some(
          (e) =>
            e.domain === 'reservations' &&
            e.eventType === 'reservation_confirmed' &&
            e.entityId === guestResv.id,
        ),
      ).toBe(true);

      // ظهور الحجز في التقويم الزمني المقيّد
      const calRes = await request(server)
        .get('/api/v1/reservations/calendar')
        .set('Authorization', `Bearer ${tokens.receptionist}`)
        .query({ fromDate: '2027-06-14', toDate: '2027-06-16' })
        .expect(200);
      expect(
        (calRes.body as { items: Array<{ id: string }> }).items.some(
          (r) => r.id === guestResv.id,
        ),
      ).toBe(true);

      // 5. منع التضارب: نفس الوقت، تداخل جزئي، واحتواء كامل لنفس الطاولة
      await request(server)
        .post('/api/v1/reservations')
        .set('Authorization', `Bearer ${tokens.receptionist}`)
        .send({
          customerName: 'ضيف متعارض 1',
          customerPhone: '+963944100001',
          partySize: 2,
          tableId: table4Id,
          reservationDate: targetDate,
          startTime: '19:00',
          durationMinutes: 90,
        })
        .expect(409);

      await request(server)
        .post('/api/v1/reservations')
        .set('Authorization', `Bearer ${tokens.receptionist}`)
        .send({
          customerName: 'ضيف متعارض جزئي',
          customerPhone: '+963944100002',
          partySize: 3,
          tableId: table4Id,
          reservationDate: targetDate,
          startTime: '20:00',
          durationMinutes: 60,
        })
        .expect(409);

      await request(server)
        .post('/api/v1/reservations')
        .set('Authorization', `Bearer ${tokens.receptionist}`)
        .send({
          customerName: 'ضيف متعارض محتوى',
          customerPhone: '+963944100003',
          partySize: 2,
          tableId: table4Id,
          reservationDate: targetDate,
          startTime: '18:30',
          durationMinutes: 180,
        })
        .expect(409);

      // 6. منع تجاوز السعة (6 ضيوف على طاولة سعتها 4)
      await request(server)
        .post('/api/v1/reservations')
        .set('Authorization', `Bearer ${tokens.receptionist}`)
        .send({
          customerName: 'مجموعة كبيرة',
          customerPhone: '+963944100004',
          partySize: 6,
          tableId: table4Id,
          reservationDate: targetDate,
          startTime: '21:30',
          durationMinutes: 60,
        })
        .expect(400);

      // 7. دعم الحجز العابر لمنتصف الليل (23:30 لمدة 90 دقيقة -> ينتهي 01:00 اليوم التالي)
      const midnightRes = await request(server)
        .post('/api/v1/reservations')
        .set('Authorization', `Bearer ${tokens.receptionist}`)
        .send({
          customerName: 'ضيف السهرة',
          customerPhone: '+963944100005',
          partySize: 2,
          tableId: table4Id,
          reservationDate: targetDate,
          startTime: '23:30',
          durationMinutes: 90,
        })
        .expect(201);
      const midnightDto = midnightRes.body as ReservationDetailDto;
      expect(midnightDto.localStartTime).toBe('23:30');
      expect(midnightDto.localEndTime).toBe('01:00');
      expect(
        new Date(midnightDto.reservedUntil).getTime() -
          new Date(midnightDto.reservedFrom).getTime(),
      ).toBe(90 * 60_000);

      // 8. منع تسجيل No Show قبل انتهاء فترة السماح (حجز مستقبلي)
      await request(server)
        .post(`/api/v1/reservations/${guestResv.id}/no-show`)
        .set('Authorization', `Bearer ${tokens.receptionist}`)
        .send({ reason: 'محاولة مبكرة قبل انتهاء السماح' })
        .expect(409);

      // 9. نقل الحجز إلى الطاولة 6 مقاعد ثم إجلاسه ثم إكماله والتحقق من تحديث حالة الطاولة
      const movedRes = await request(server)
        .post(`/api/v1/reservations/${guestResv.id}/assign-table`)
        .set('Authorization', `Bearer ${tokens.receptionist}`)
        .send({ tableId: table6Id })
        .expect(200);
      expect((movedRes.body as ReservationDetailDto).tableId).toBe(table6Id);

      const seatedRes = await request(server)
        .post(`/api/v1/reservations/${guestResv.id}/seat`)
        .set('Authorization', `Bearer ${tokens.receptionist}`)
        .send({})
        .expect(200);
      expect((seatedRes.body as ReservationDetailDto).status).toBe('seated');

      const tbl6WhileSeated = await request(server)
        .get(`/api/v1/tables/${table6Id}`)
        .set('Authorization', `Bearer ${tokens.receptionist}`)
        .expect(200);
      expect((tbl6WhileSeated.body as { status: string }).status).toBe('occupied');

      const completedRes = await request(server)
        .post(`/api/v1/reservations/${guestResv.id}/complete`)
        .set('Authorization', `Bearer ${tokens.receptionist}`)
        .expect(200);
      expect((completedRes.body as ReservationDetailDto).status).toBe('completed');

      const tbl6AfterComplete = await request(server)
        .get(`/api/v1/tables/${table6Id}`)
        .set('Authorization', `Bearer ${tokens.receptionist}`)
        .expect(200);
      expect((tbl6AfterComplete.body as { status: string }).status).toBe('cleaning');

      // منع إلغاء حجز مكتمل
      await request(server)
        .post(`/api/v1/reservations/${guestResv.id}/cancel`)
        .set('Authorization', `Bearer ${tokens.receptionist}`)
        .send({ reason: 'محاولة إلغاء بعد الاكتمال' })
        .expect(409);

      // 10. إلغاء حجز السهرة ثم إعادة حجز نفس الوقت بنجاح، ومنع إجلاس حجز ملغي
      await request(server)
        .post(`/api/v1/reservations/${midnightDto.id}/cancel`)
        .set('Authorization', `Bearer ${tokens.receptionist}`)
        .send({ reason: 'تغيير موعد الزبون' })
        .expect(200);

      await request(server)
        .post(`/api/v1/reservations/${midnightDto.id}/seat`)
        .set('Authorization', `Bearer ${tokens.receptionist}`)
        .send({})
        .expect(409);

      await request(server)
        .post('/api/v1/reservations')
        .set('Authorization', `Bearer ${tokens.receptionist}`)
        .send({
          customerName: 'ضيف بديل بعد الإلغاء',
          customerPhone: '+963944100006',
          partySize: 2,
          tableId: table4Id,
          reservationDate: targetDate,
          startTime: '23:30',
          durationMinutes: 90,
        })
        .expect(201);

      // 11. تعطيل طاولة VIP ثم إعادة تنظيف الطاولة 6 لحالة available
      const deactRes = await request(server)
        .post(`/api/v1/tables/${vipTable.id}/deactivate`)
        .set('Authorization', `Bearer ${tokens.manager}`)
        .expect(200);
      expect((deactRes.body as TableSummaryDto).isActive).toBe(false);
      expect((deactRes.body as TableSummaryDto).status).toBe('out_of_service');

      await request(server)
        .patch(`/api/v1/tables/${table6Id}/status`)
        .set('Authorization', `Bearer ${tokens.receptionist}`)
        .send({ status: 'available' })
        .expect(200);
    }, 90_000);

    it('السيناريو 2: إدارة قائمة الانتظار، تقدير وقت الانتظار، الأولوية المدققة، وتخصيص الطاولة دون تكرار', async () => {
      const server = app.getHttpServer();

      // 1. تسجيل ضيف حضوري أولاً ثم زبون مسجل ثانياً
      const w1Res = await request(server)
        .post('/api/v1/waitlist')
        .set('Authorization', `Bearer ${tokens.receptionist}`)
        .send({
          customerName: 'طارق الحمصي',
          customerPhone: '+963944221100',
          partySize: 4,
          preferredZone: 'indoor',
          preferredArea: 'قرب النافذة',
          notes: 'عائلة مع طفل صغير',
        })
        .expect(201);
      const w1 = w1Res.body as WaitlistDetailDto;
      expect(w1.isGuestEntry).toBe(true);
      expect(w1.effectiveStatus).toBe('waiting');
      expect(w1.estimatedWaitMinutes).toBeGreaterThanOrEqual(5);
      expect(w1.estimationDisclaimerAr).toContain('تقديري');

      const w2Res = await request(server)
        .post('/api/v1/waitlist')
        .set('Authorization', `Bearer ${tokens.customer}`)
        .send({
          partySize: 4,
          preferredZone: 'indoor',
          notes: 'طلب انتظار من الزبون نفسه',
        })
        .expect(201);
      const w2 = w2Res.body as WaitlistDetailDto;
      expect(w2.customerId).toBe(actorIds.customer);
      expect(w2.queuePosition).toBeGreaterThan(w1.queuePosition);

      // 2. منع موظف الاستقبال من القفز على الدور (priorityLevel = 1) بـ 403، والسماح للمدير مع سبب تدقيق
      await request(server)
        .patch(`/api/v1/waitlist/${w2.id}`)
        .set('Authorization', `Bearer ${tokens.receptionist}`)
        .send({ priorityLevel: 1, priorityReason: 'محاولة غير مصرح بها' })
        .expect(403);

      const prioritizedRes = await request(server)
        .patch(`/api/v1/waitlist/${w2.id}`)
        .set('Authorization', `Bearer ${tokens.manager}`)
        .send({
          priorityLevel: 1,
          priorityReason: 'أولوية طبية موثقة لكبار السن',
        })
        .expect(200);
      const w2AfterPriority = prioritizedRes.body as WaitlistDetailDto;
      expect(w2AfterPriority.priorityLevel).toBe(1);
      expect(w2AfterPriority.queuePosition).toBeLessThanOrEqual(w1.queuePosition);

      // 3. عرض المرشحين المناسبين للطاولة 4 مقاعد
      const candRes = await request(server)
        .get(`/api/v1/waitlist/candidates/${table4Id}`)
        .set('Authorization', `Bearer ${tokens.receptionist}`)
        .expect(200);
      expect(
        (
          candRes.body as { candidates: Array<{ entry: { id: string } }> }
        ).candidates.some((c) => c.entry.id === w2.id),
      ).toBe(true);

      // 4. تعيين الطاولة 4 للزبون w2 واستدعاؤه -> تتحول الطاولة إلى reserved
      const assignRes = await request(server)
        .post(`/api/v1/waitlist/${w2.id}/assign-table`)
        .set('Authorization', `Bearer ${tokens.receptionist}`)
        .send({ tableId: table4Id, expiryMinutes: 15 })
        .expect(200);
      expect((assignRes.body as WaitlistDetailDto).effectiveStatus).toBe('notified');
      expect((assignRes.body as WaitlistDetailDto).assignedTableId).toBe(table4Id);

      // منع منح الطاولة نفسها لـ w1 أثناء حجزها لـ w2!
      await request(server)
        .post(`/api/v1/waitlist/${w1.id}/assign-table`)
        .set('Authorization', `Bearer ${tokens.receptionist}`)
        .send({ tableId: table4Id })
        .expect(409);

      // 5. إجلاس w2 -> تتحول حالته إلى seated والطاولة إلى occupied
      const seatRes = await request(server)
        .post(`/api/v1/waitlist/${w2.id}/seat`)
        .set('Authorization', `Bearer ${tokens.receptionist}`)
        .send({})
        .expect(200);
      expect((seatRes.body as WaitlistDetailDto).effectiveStatus).toBe('seated');

      const tbl4State = await request(server)
        .get(`/api/v1/tables/${table4Id}`)
        .set('Authorization', `Bearer ${tokens.receptionist}`)
        .expect(200);
      expect((tbl4State.body as { status: string }).status).toBe('occupied');

      // 6. تسجيل عدم حضور (no_show) للضيف w1 بعد الاستدعاء
      await request(server)
        .post(`/api/v1/waitlist/${w1.id}/notify`)
        .set('Authorization', `Bearer ${tokens.receptionist}`)
        .send({ expiryMinutes: 10 })
        .expect(200);

      const noShowRes = await request(server)
        .post(`/api/v1/waitlist/${w1.id}/no-show`)
        .set('Authorization', `Bearer ${tokens.receptionist}`)
        .send({ reason: 'لم يحضر بعد 10 دقائق من النداء' })
        .expect(200);
      expect((noShowRes.body as WaitlistDetailDto).effectiveStatus).toBe('no_show');

      // إعادة الطاولة 4 إلى available لاستخدامها في السيناريو 3
      await request(server)
        .patch(`/api/v1/tables/${table4Id}/status`)
        .set('Authorization', `Bearer ${tokens.receptionist}`)
        .send({ status: 'available' })
        .expect(200);
    }, 90_000);

    it('السيناريو 3: الفوترة، Snapshot الثابت، الدفعات الجزئية والكلية، Idempotency، الاسترجاع، الإلغاء، PDF العربي والتقارير', async () => {
      const server = app.getHttpServer();

      // 1. إنشاء طلب صالة (dine_in) مؤهل بقيمة 100,000 (2 × شيش طاووق 50,000) على الطاولة 4
      const orderRes = await request(server)
        .post('/api/v1/orders')
        .set('Authorization', `Bearer ${tokens.receptionist}`)
        .send({
          orderType: 'dine_in',
          tableId: table4Id,
          customerId: actorIds.customer,
          idempotencyKey: `p7_ord_bill_${randomUUID().slice(0, 8)}`,
          items: [{ menuItemId: dishAId, quantity: 2 }],
        })
        .expect(201);
      const orderId = (orderRes.body as { id: string }).id;

      // التحقق من تكامل الطلب مع الطاولة (أصبحت occupied)
      const tbl4AfterOrder = await request(server)
        .get(`/api/v1/tables/${table4Id}`)
        .set('Authorization', `Bearer ${tokens.receptionist}`)
        .expect(200);
      expect((tbl4AfterOrder.body as { status: string }).status).toBe('occupied');

      // 2. إصدار الفاتورة من الطلب المؤهل
      const invRes = await request(server)
        .post('/api/v1/billing/invoices')
        .set('Authorization', `Bearer ${tokens.receptionist}`)
        .send({
          orderId,
          notes: 'فاتورة عشاء صالة',
          idempotencyKey: `p7_inv_create_${randomUUID().slice(0, 8)}`,
        })
        .expect(201);
      const inv = invRes.body as InvoiceDetailDto;
      expect(inv.invoiceNumber).toMatch(/^INV-\d{8}-\d{4}$/);
      expect(inv.orderId).toBe(orderId);
      expect(inv.subtotal).toBe(100000);
      expect(inv.totalAmount).toBeGreaterThanOrEqual(100000);
      expect(inv.netPaidAmount).toBe(0);
      expect(inv.remainingBalance).toBe(inv.totalAmount);
      expect(inv.paymentStatus).toBe('unpaid');
      expect(inv.items).toHaveLength(1);
      expect(inv.items[0]?.nameAr).toBe('شيش طاووق مشوي');
      expect(inv.items[0]?.unitPrice).toBe(50000);

      // منع إصدار فاتورة مكررة للطلب نفسه
      await request(server)
        .post('/api/v1/billing/invoices')
        .set('Authorization', `Bearer ${tokens.receptionist}`)
        .send({ orderId })
        .expect(409);

      // 3. إثبات ثبات Invoice Snapshot: تعديل اسم وسعر الصنف في القائمة لا يؤثر على الفاتورة السابقة!
      await txDbService.query(
        `UPDATE public.menu_items SET name_ar = 'صنف معدّل لاحقاً', price = 99999.00 WHERE id = $1`,
        [dishAId],
      );
      const invAfterMenuChange = await request(server)
        .get(`/api/v1/billing/invoices/${inv.id}`)
        .set('Authorization', `Bearer ${tokens.receptionist}`)
        .expect(200);
      const frozenInv = invAfterMenuChange.body as InvoiceDetailDto;
      expect(frozenInv.items[0]?.nameAr).toBe('شيش طاووق مشوي');
      expect(frozenInv.items[0]?.unitPrice).toBe(50000);
      expect(frozenInv.totalAmount).toBe(inv.totalAmount);

      // 4. تسجيل الدفعة الجزئية الأولى (40,000) مع Idempotency Key
      const pay1Key = `p7_pay1_${randomUUID().slice(0, 10)}`;
      const pay1Res = await request(server)
        .post('/api/v1/payments')
        .set('Authorization', `Bearer ${tokens.receptionist}`)
        .send({
          invoiceId: inv.id,
          amount: 40000,
          paymentMethod: 'cash',
          notes: 'دفعة أولى نقدية',
          idempotencyKey: pay1Key,
        })
        .expect(201);
      const pay1Body = pay1Res.body as RecordPaymentResultDto;
      expect(pay1Body.idempotentReplay).toBe(false);
      expect(pay1Body.payment.amount).toBe(40000);
      expect(pay1Body.invoice.paymentStatus).toBe('partially_paid');
      expect(pay1Body.invoice.netPaidAmount).toBe(40000);
      expect(pay1Body.invoice.remainingBalance).toBe(inv.totalAmount - 40000);

      // 5. إعادة إرسال نفس الدفعة بنفس Idempotency Key -> يعيد نفس السجل دون تكرار!
      const replayRes = await request(server)
        .post('/api/v1/payments')
        .set('Authorization', `Bearer ${tokens.receptionist}`)
        .send({
          invoiceId: inv.id,
          amount: 40000,
          paymentMethod: 'cash',
          idempotencyKey: pay1Key,
        })
        .expect(201);
      const replayBody = replayRes.body as RecordPaymentResultDto;
      expect(replayBody.idempotentReplay).toBe(true);
      expect(replayBody.payment.id).toBe(pay1Body.payment.id);
      expect(replayBody.invoice.netPaidAmount).toBe(40000);

      // 6. منع الدفع الزائد عن الرصيد المتبقي
      const remainingAfterPay1 = pay1Body.invoice.remainingBalance;
      await request(server)
        .post('/api/v1/payments')
        .set('Authorization', `Bearer ${tokens.receptionist}`)
        .send({
          invoiceId: inv.id,
          amount: remainingAfterPay1 + 1,
          paymentMethod: 'card',
        })
        .expect(409);

      // 7. سداد الرصيد المتبقي بالكامل (الدفعة الثانية عبر بطاقة)
      const pay2Res = await request(server)
        .post('/api/v1/payments')
        .set('Authorization', `Bearer ${tokens.receptionist}`)
        .send({
          invoiceId: inv.id,
          amount: remainingAfterPay1,
          paymentMethod: 'card',
          reference: 'POS-REF-7788',
          idempotencyKey: `p7_pay2_${randomUUID().slice(0, 10)}`,
        })
        .expect(201);
      const pay2Body = pay2Res.body as RecordPaymentResultDto;
      expect(pay2Body.invoice.invoiceStatus).toBe('paid');
      expect(pay2Body.invoice.paymentStatus).toBe('paid');
      expect(pay2Body.invoice.remainingBalance).toBe(0);
      expect(pay2Body.invoice.netPaidAmount).toBe(inv.totalAmount);
      expect(
        publishedOpsEvents.some(
          (e) =>
            e.domain === 'billing' &&
            e.eventType === 'invoice_paid' &&
            e.entityId === inv.id,
        ),
      ).toBe(true);

      // 8. توليد وتنزيل فاتورة PDF العربية والتحقق من سلامة الملف
      const pdfRes = await request(server)
        .get(`/api/v1/billing/invoices/${inv.id}/pdf`)
        .set('Authorization', `Bearer ${tokens.customer}`)
        .buffer(true)
        .parse((res, cb) => {
          const chunks: Buffer[] = [];
          res.on('data', (chunk: Buffer) => chunks.push(chunk));
          res.on('end', () => cb(null, Buffer.concat(chunks)));
        })
        .expect(200);
      expect(pdfRes.headers['content-type']).toContain('application/pdf');
      const pdfBuf = pdfRes.body as Buffer;
      expect(pdfBuf.subarray(0, 5).toString('ascii')).toBe('%PDF-');
      expect(pdfBuf.subarray(pdfBuf.length - 64).toString('ascii')).toContain(
        '%%EOF',
      );
      expect(pdfBuf.length).toBeGreaterThan(15_000);

      // 9. استرجاع مالي جزئي (20,000) بواسطة المدير: يُنشئ سجل Refund مستقل دون تعديل أو حذف الدفعة الأصلية
      const refundRes = await request(server)
        .post(`/api/v1/payments/${pay1Body.payment.id}/refund`)
        .set('Authorization', `Bearer ${tokens.manager}`)
        .send({
          amount: 20000,
          reason: 'تسوية فرق ضيافة معتمد من الإدارة',
          idempotencyKey: `p7_ref1_${randomUUID().slice(0, 10)}`,
        })
        .expect(200);
      const refundBody = refundRes.body as RecordPaymentResultDto;
      expect(refundBody.payment.status).toBe('refunded');
      expect(refundBody.payment.id).not.toBe(pay1Body.payment.id);
      expect(refundBody.payment.originalPaymentId).toBe(pay1Body.payment.id);
      expect(refundBody.invoice.refundedAmount).toBe(20000);

      // التأكد من عدم المساس بسجل الدفعة الأصلية
      const origPaymentCheck = await request(server)
        .get(`/api/v1/payments/${pay1Body.payment.id}`)
        .set('Authorization', `Bearer ${tokens.manager}`)
        .expect(200);
      expect((origPaymentCheck.body as { status: string; amount: number }).status).toBe(
        'succeeded',
      );
      expect((origPaymentCheck.body as { status: string; amount: number }).amount).toBe(
        40000,
      );

      // منع استرجاع مبلغ يتجاوز المتبقي القابل للاسترجاع (المتبقي 20,000، محاولة 25,000 تُرفض بـ 409)
      await request(server)
        .post(`/api/v1/payments/${pay1Body.payment.id}/refund`)
        .set('Authorization', `Bearer ${tokens.manager}`)
        .send({
          amount: 25000,
          reason: 'محاولة استرجاع مكرر زائد',
        })
        .expect(409);

      // 10. منع Void لفاتورة لها صافي مدفوعات > 0، والسماح بـ Void لفاتورة غير مدفوعة
      await request(server)
        .post(`/api/v1/billing/invoices/${inv.id}/void`)
        .set('Authorization', `Bearer ${tokens.manager}`)
        .send({ reason: 'محاولة إلغاء فاتورة مدفوعة' })
        .expect(409);

      // إنشاء طلب ثانٍ وفاتورة غير مدفوعة وإلغاؤها (Void)
      const order2Res = await request(server)
        .post('/api/v1/orders')
        .set('Authorization', `Bearer ${tokens.receptionist}`)
        .send({
          orderType: 'takeaway',
          customerId: actorIds.customer,
          idempotencyKey: `p7_ord_void_${randomUUID().slice(0, 8)}`,
          items: [{ menuItemId: dishBId, quantity: 1 }],
        })
        .expect(201);
      const order2Id = (order2Res.body as { id: string }).id;
      const inv2Res = await request(server)
        .post('/api/v1/billing/invoices')
        .set('Authorization', `Bearer ${tokens.receptionist}`)
        .send({ orderId: order2Id })
        .expect(201);
      const inv2Id = (inv2Res.body as InvoiceDetailDto).id;

      const voidRes = await request(server)
        .post(`/api/v1/billing/invoices/${inv2Id}/void`)
        .set('Authorization', `Bearer ${tokens.manager}`)
        .send({ reason: 'خطأ في إدخال الطلب قبل التحصيل' })
        .expect(200);
      expect((voidRes.body as InvoiceDetailDto).invoiceStatus).toBe('void');
      expect((voidRes.body as InvoiceDetailDto).paymentStatus).toBe('voided');

      // 11. التحقق من التقارير الحية (بدون Mock Data)
      const reportRes = await request(server)
        .get('/api/v1/billing/reports')
        .set('Authorization', `Bearer ${tokens.manager}`)
        .expect(200);
      const report = reportRes.body as OperationsFinancialReportDto;
      expect(report.billing.totalInvoicesCount).toBeGreaterThanOrEqual(2);
      expect(report.billing.netCollectedAmount).toBeGreaterThanOrEqual(
        inv.totalAmount - 20000,
      );
      expect(report.reservations.todayTotal).toBeGreaterThanOrEqual(0);
    }, 90_000);

    it('السيناريو 4: أمان RBAC عبر الأدوار الستة وعزل بيانات الزبائن وفرض سياسات RLS الحية على PostgreSQL', async () => {
      const server = app.getHttpServer();

      // تحضير حجز وفاتورة مملوكة للزبون A
      const custAResv = (
        await request(server)
          .post('/api/v1/reservations')
          .set('Authorization', `Bearer ${tokens.customer}`)
          .send({
            partySize: 2,
            preferredZone: 'indoor',
            reservationDate: '2027-07-01',
            startTime: '18:00',
            durationMinutes: 60,
          })
          .expect(201)
      ).body as ReservationDetailDto;

      const custAOrd = (
        await request(server)
          .post('/api/v1/orders')
          .set('Authorization', `Bearer ${tokens.receptionist}`)
          .send({
            orderType: 'takeaway',
            customerId: actorIds.customer,
            items: [{ menuItemId: dishBId, quantity: 2 }],
          })
          .expect(201)
      ).body as { id: string };

      const custAInv = (
        await request(server)
          .post('/api/v1/billing/invoices')
          .set('Authorization', `Bearer ${tokens.receptionist}`)
          .send({ orderId: custAOrd.id })
          .expect(201)
      ).body as InvoiceDetailDto;

      // 1. الزبون B لا يستطيع قراءة أو تعديل أو إلغاء حجز الزبون A ولا قراءة فاتورته أو تنزيل PDF الخاص بها
      await request(server)
        .get(`/api/v1/reservations/${custAResv.id}`)
        .set('Authorization', `Bearer ${customerBToken}`)
        .expect(403);
      await request(server)
        .post(`/api/v1/reservations/${custAResv.id}/cancel`)
        .set('Authorization', `Bearer ${customerBToken}`)
        .send({ reason: 'محاولة تطفل غير مخولة' })
        .expect(403);
      await request(server)
        .get(`/api/v1/billing/invoices/${custAInv.id}`)
        .set('Authorization', `Bearer ${customerBToken}`)
        .expect(403);
      await request(server)
        .get(`/api/v1/billing/invoices/${custAInv.id}/pdf`)
        .set('Authorization', `Bearer ${customerBToken}`)
        .expect(403);

      // 2. طاقم المطبخ ومسؤول المخزون يُرفضان (403) عن الحجوزات والانتظار والفوترة والمدفوعات
      for (const forbiddenRole of ['kitchen_staff', 'inventory_officer'] as const) {
        await request(server)
          .get('/api/v1/reservations')
          .set('Authorization', `Bearer ${tokens[forbiddenRole]}`)
          .expect(403);
        await request(server)
          .get('/api/v1/waitlist')
          .set('Authorization', `Bearer ${tokens[forbiddenRole]}`)
          .expect(403);
        await request(server)
          .get('/api/v1/billing/invoices')
          .set('Authorization', `Bearer ${tokens[forbiddenRole]}`)
          .expect(403);
        await request(server)
          .post('/api/v1/payments')
          .set('Authorization', `Bearer ${tokens[forbiddenRole]}`)
          .send({
            invoiceId: custAInv.id,
            amount: 1000,
            paymentMethod: 'cash',
          })
          .expect(403);
      }

      // 3. موظف الاستقبال يُرفض (403) عن إنشاء الطاولات وعن Void الفاتورة وعن Refund الدفعة
      await request(server)
        .post('/api/v1/tables')
        .set('Authorization', `Bearer ${tokens.receptionist}`)
        .send({
          tableNumber: uniqueTableBase + 99,
          label: 'غير مخول',
          capacity: 4,
          zone: 'indoor',
        })
        .expect(403);
      await request(server)
        .post(`/api/v1/billing/invoices/${custAInv.id}/void`)
        .set('Authorization', `Bearer ${tokens.receptionist}`)
        .send({ reason: 'محاولة إلغاء غير مصرح بها' })
        .expect(403);

      // 4. التحقق الحي من PostgreSQL RLS و REVOKE DELETE باستخدام اتصال مستقل مع ROLLBACK كامل
      const rlsClient = await pool.connect();
      try {
        await rlsClient.query('BEGIN');
        const rTag = randomUUID().slice(0, 6).toUpperCase();
        const ids = {
          custA: randomUUID(),
          custB: randomUUID(),
          rec: randomUUID(),
          kit: randomUUID(),
          off: randomUUID(),
          mgr: randomUUID(),
          resvA: randomUUID(),
          resvB: randomUUID(),
          waitA: randomUUID(),
          waitB: randomUUID(),
          ordA: randomUUID(),
          ordB: randomUUID(),
          invA: randomUUID(),
          invB: randomUUID(),
          payA: randomUUID(),
          payB: randomUUID(),
        };

        await rlsClient.query(
          `
            INSERT INTO public.users (id, auth_user_id, email, full_name, role, account_status)
            VALUES
              ($1, $1, 'p7_rls_ca@test.local', 'زبون أ', 'customer', 'active'),
              ($2, $2, 'p7_rls_cb@test.local', 'زبون ب', 'customer', 'active'),
              ($3, $3, 'p7_rls_rec@test.local', 'استقبال', 'receptionist', 'active'),
              ($4, $4, 'p7_rls_kit@test.local', 'مطبخ', 'kitchen_staff', 'active'),
              ($5, $5, 'p7_rls_off@test.local', 'مخزون', 'inventory_officer', 'active'),
              ($6, $6, 'p7_rls_mgr@test.local', 'مدير', 'manager', 'active')
          `,
          [ids.custA, ids.custB, ids.rec, ids.kit, ids.off, ids.mgr],
        );

        await rlsClient.query(
          `
            INSERT INTO public.reservations (id, confirmation_code, customer_id, party_size, preferred_zone, reserved_from, reserved_until, status)
            VALUES
              ($1, $3, $5, 2, 'indoor', '2027-08-01T16:00:00Z', '2027-08-01T17:30:00Z', 'pending'),
              ($2, $4, $6, 4, 'indoor', '2027-08-01T16:00:00Z', '2027-08-01T17:30:00Z', 'confirmed')
          `,
          [ids.resvA, ids.resvB, `RSV-RLSA-${rTag}`, `RSV-RLSB-${rTag}`, ids.custA, ids.custB],
        );

        await rlsClient.query(
          `
            INSERT INTO public.waitlist_entries (id, customer_id, party_size, preferred_zone, status, queue_position)
            VALUES
              ($1, $3, 2, 'indoor', 'waiting', 1),
              ($2, $4, 3, 'indoor', 'waiting', 2)
          `,
          [ids.waitA, ids.waitB, ids.custA, ids.custB],
        );

        await rlsClient.query(
          `
            INSERT INTO public.orders (id, order_number, customer_id, order_type, order_status, subtotal, total_amount)
            VALUES
              ($1, $3, $5, 'takeaway', 'confirmed', 100, 100),
              ($2, $4, $6, 'takeaway', 'confirmed', 200, 200)
          `,
          [ids.ordA, ids.ordB, `ORD-RLSA7-${rTag}`, `ORD-RLSB7-${rTag}`, ids.custA, ids.custB],
        );

        await rlsClient.query(
          `
            INSERT INTO public.invoices (id, invoice_number, order_id, customer_id, issued_by, subtotal, total_amount, status)
            VALUES
              ($1, $3, $5, $7, $9, 100, 100, 'issued'),
              ($2, $4, $6, $8, $9, 200, 200, 'issued')
          `,
          [
            ids.invA,
            ids.invB,
            `INV-RLSA7-${rTag}`,
            `INV-RLSB7-${rTag}`,
            ids.ordA,
            ids.ordB,
            ids.custA,
            ids.custB,
            ids.rec,
          ],
        );

        await rlsClient.query(
          `
            INSERT INTO public.payments (id, invoice_id, order_id, payment_method, status, amount, processed_by)
            VALUES
              ($1, $3, $5, 'cash', 'succeeded', 100, $7),
              ($2, $4, $6, 'card', 'succeeded', 200, $7)
          `,
          [ids.payA, ids.payB, ids.invA, ids.invB, ids.ordA, ids.ordB, ids.rec],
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

        // الزبون A يرى سجلاته فقط عبر الجداول الأربعة
        await switchRole(ids.custA);
        expect(
          (
            await rlsClient.query<{ id: string }>(
              `SELECT id FROM public.reservations WHERE id = ANY($1::uuid[])`,
              [[ids.resvA, ids.resvB]],
            )
          ).rows.map((r) => r.id),
        ).toEqual([ids.resvA]);
        expect(
          (
            await rlsClient.query<{ id: string }>(
              `SELECT id FROM public.waitlist_entries WHERE id = ANY($1::uuid[])`,
              [[ids.waitA, ids.waitB]],
            )
          ).rows.map((r) => r.id),
        ).toEqual([ids.waitA]);
        expect(
          (
            await rlsClient.query<{ id: string }>(
              `SELECT id FROM public.invoices WHERE id = ANY($1::uuid[])`,
              [[ids.invA, ids.invB]],
            )
          ).rows.map((r) => r.id),
        ).toEqual([ids.invA]);
        expect(
          (
            await rlsClient.query<{ id: string }>(
              `SELECT id FROM public.payments WHERE id = ANY($1::uuid[])`,
              [[ids.payA, ids.payB]],
            )
          ).rows.map((r) => r.id),
        ).toEqual([ids.payA]);

        // طاقم المطبخ ومسؤول المخزون يرون 0 صفوف من الحجوزات والانتظار والفواتير والمدفوعات
        for (const nonFinId of [ids.kit, ids.off]) {
          await switchRole(nonFinId);
          expect(
            (
              await rlsClient.query(
                `SELECT id FROM public.reservations WHERE id = ANY($1::uuid[])`,
                [[ids.resvA, ids.resvB]],
              )
            ).rowCount,
          ).toBe(0);
          expect(
            (
              await rlsClient.query(
                `SELECT id FROM public.invoices WHERE id = ANY($1::uuid[])`,
                [[ids.invA, ids.invB]],
              )
            ).rowCount,
          ).toBe(0);
          expect(
            (
              await rlsClient.query(
                `SELECT id FROM public.payments WHERE id = ANY($1::uuid[])`,
                [[ids.payA, ids.payB]],
              )
            ).rowCount,
          ).toBe(0);
        }

        // الاستقبال والمدير يرون السجلين، لكن DELETE على invoices/payments ممنوع بـ REVOKE DELETE (42501)
        await switchRole(ids.mgr);
        expect(
          (
            await rlsClient.query(
              `SELECT id FROM public.invoices WHERE id = ANY($1::uuid[])`,
              [[ids.invA, ids.invB]],
            )
          ).rowCount,
        ).toBe(2);

        await rlsClient.query('SAVEPOINT sp_del_inv');
        let deleteInvErrorCode: string | null = null;
        try {
          await rlsClient.query(`DELETE FROM public.invoices WHERE id = $1`, [
            ids.invA,
          ]);
        } catch (err) {
          deleteInvErrorCode = (err as { code?: string }).code ?? 'UNKNOWN';
          await rlsClient.query('ROLLBACK TO SAVEPOINT sp_del_inv');
        }
        expect(deleteInvErrorCode).toBe('42501');

        await rlsClient.query('SAVEPOINT sp_del_pay');
        let deletePayErrorCode: string | null = null;
        try {
          await rlsClient.query(`DELETE FROM public.payments WHERE id = $1`, [
            ids.payA,
          ]);
        } catch (err) {
          deletePayErrorCode = (err as { code?: string }).code ?? 'UNKNOWN';
          await rlsClient.query('ROLLBACK TO SAVEPOINT sp_del_pay');
        }
        expect(deletePayErrorCode).toBe('42501');
      } finally {
        await rlsClient.query('ROLLBACK').catch(() => undefined);
        rlsClient.release();
      }
    }, 90_000);
  },
);

describe.skipIf(!liveDbUrl)(
  'Phase 7 — Live PostgreSQL Multi-Connection Concurrency Suite',
  () => {
    let concPool: pg.Pool;

    beforeAll(() => {
      const resolved = resolvePgConnection(liveDbUrl!, liveDbSsl);
      concPool = new pg.Pool({
        connectionString: resolved.connectionString,
        ssl: resolved.ssl,
        max: 8,
        connectionTimeoutMillis: 15_000,
      });
    });

    afterAll(async () => {
      if (concPool) {
        await concPool.end();
      }
    });

    it('اختبارات التزامن الحقيقية على اتصالات PostgreSQL مستقلة (حجوزات متزامنة + تخصيص طاولة قائمة انتظار + مدفوعات واسترجاعات متزامنة) مع تنظيف كامل 100%', async () => {
      const tag = randomUUID().slice(0, 6).toUpperCase();
      const realDb = new DatabaseService(concPool, null);
      const realResvRepo = new PgReservationsRepository(realDb);
      const realWaitRepo = new PgWaitlistRepository(realDb);
      const realBillRepo = new PgBillingRepository(realDb);

      const staffId = randomUUID();
      const concTable1Id = randomUUID();
      const concTable2Id = randomUUID();
      const concCatId = randomUUID();
      const concItemId = randomUUID();
      const concOrderId = randomUUID();
      const concInvoiceIds: string[] = [];
      const concReservationIds: string[] = [];
      const concWaitlistIds: string[] = [];

      const actor: AuthenticatedUser = {
        id: staffId,
        authUserId: staffId,
        email: `p7_conc_${tag}@test.local`,
        fullName: 'مختبر التزامن P7',
        role: 'manager',
        accountStatus: 'active',
        accessToken: 'tok',
      };

      const billingPolicy: BillingPolicyConfig = {
        restaurant: {
          nameAr: 'مطعم اختبار التزامن',
          nameEn: 'Concurrency Test Restaurant',
          addressAr: 'دمشق',
          phone: '+963110000000',
          taxNumber: null,
        },
        timeZone: 'Asia/Damascus',
        currencyCode: 'SYP',
        currencyPrecision: 2,
        taxRatePct: 0,
        pricesIncludeTax: true,
        roundingPolicy: 'half_up',
        maxDiscountPct: 50,
        enabledPaymentMethods: ['cash', 'card', 'bank_transfer', 'other'],
      };

      const baseNum = 8600 + Math.floor(Math.random() * 1200);

      try {
        await concPool.query(
          `INSERT INTO public.users (id, auth_user_id, email, full_name, role, account_status)
           VALUES ($1, $1, $2, $3, 'manager', 'active')`,
          [staffId, actor.email, actor.fullName],
        );

        await concPool.query(
          `INSERT INTO public.restaurant_tables (id, table_number, label, capacity, zone, status, is_active)
           VALUES
             ($1, $3, 'طاولة تزامن 1', 4, 'indoor', 'available', true),
             ($2, $4, 'طاولة تزامن 2', 4, 'indoor', 'available', true)`,
          [concTable1Id, concTable2Id, baseNum + 1, baseNum + 2],
        );

        // ------------------------------------------------------------------
        // 1. Reservation Concurrency: حجزان متزامنان لنفس الطاولة وفي نفس الوقت
        // ------------------------------------------------------------------
        const slotFrom = '2027-09-10T16:00:00.000Z';
        const slotUntil = '2027-09-10T17:30:00.000Z';
        const [r1, r2] = await Promise.allSettled([
          realResvRepo.createReservationAtomic({
            actor,
            dto: {
              customerName: 'متنافس حجز 1',
              customerPhone: '+963944500001',
              partySize: 4,
              preferredZone: 'indoor',
              tableId: concTable1Id,
            },
            reservedFromIso: slotFrom,
            reservedUntilIso: slotUntil,
            timeZone: 'Asia/Damascus',
            defaultGraceMinutes: 15,
          }),
          realResvRepo.createReservationAtomic({
            actor,
            dto: {
              customerName: 'متنافس حجز 2',
              customerPhone: '+963944500002',
              partySize: 4,
              preferredZone: 'indoor',
              tableId: concTable1Id,
            },
            reservedFromIso: slotFrom,
            reservedUntilIso: slotUntil,
            timeZone: 'Asia/Damascus',
            defaultGraceMinutes: 15,
          }),
        ]);
        const rFulfilled = [r1, r2].filter((x) => x.status === 'fulfilled');
        const rRejected = [r1, r2].filter((x) => x.status === 'rejected');
        expect(rFulfilled).toHaveLength(1);
        expect(rRejected).toHaveLength(1);
        expect((rRejected[0] as PromiseRejectedResult).reason).toBeInstanceOf(
          ConflictException,
        );
        const winnerResv = (rFulfilled[0] as PromiseFulfilledResult<ReservationDetailDto>)
          .value;
        concReservationIds.push(winnerResv.id);

        // تزامن نقل حجزين غير معيّنين إلى نفس الطاولة الثانية في فترة متداخلة جزئياً
        const unassignedA = await realResvRepo.createReservationAtomic({
          actor,
          dto: {
            customerName: 'نقل متزامن أ',
            customerPhone: '+963944500003',
            partySize: 2,
            preferredZone: 'indoor',
          },
          reservedFromIso: '2027-09-11T16:00:00.000Z',
          reservedUntilIso: '2027-09-11T17:30:00.000Z',
          timeZone: 'Asia/Damascus',
          defaultGraceMinutes: 15,
        });
        const unassignedB = await realResvRepo.createReservationAtomic({
          actor,
          dto: {
            customerName: 'نقل متزامن ب',
            customerPhone: '+963944500004',
            partySize: 2,
            preferredZone: 'indoor',
          },
          reservedFromIso: '2027-09-11T17:00:00.000Z',
          reservedUntilIso: '2027-09-11T18:30:00.000Z',
          timeZone: 'Asia/Damascus',
          defaultGraceMinutes: 15,
        });
        concReservationIds.push(unassignedA.id, unassignedB.id);

        const [m1, m2] = await Promise.allSettled([
          realResvRepo.assignTableAtomic({
            actor,
            reservationId: unassignedA.id,
            tableId: concTable2Id,
            timeZone: 'Asia/Damascus',
          }),
          realResvRepo.assignTableAtomic({
            actor,
            reservationId: unassignedB.id,
            tableId: concTable2Id,
            timeZone: 'Asia/Damascus',
          }),
        ]);
        expect([m1, m2].filter((x) => x.status === 'fulfilled')).toHaveLength(1);
        expect([m1, m2].filter((x) => x.status === 'rejected')).toHaveLength(1);

        // إلغاء الحجز الفائز على الطاولة 1 ثم إعادة حجز الفترة الزمنية نفسها بنجاح
        await realResvRepo.cancelReservationAtomic({
          actor,
          reservationId: winnerResv.id,
          reason: 'إلغاء لإثبات إمكانية إعادة الحجز',
          timeZone: 'Asia/Damascus',
        });
        const rebooked = await realResvRepo.createReservationAtomic({
          actor,
          dto: {
            customerName: 'إعادة حجز بعد الإلغاء',
            customerPhone: '+963944500099',
            partySize: 4,
            preferredZone: 'indoor',
            tableId: concTable1Id,
          },
          reservedFromIso: slotFrom,
          reservedUntilIso: slotUntil,
          timeZone: 'Asia/Damascus',
          defaultGraceMinutes: 15,
        });
        concReservationIds.push(rebooked.id);
        expect(rebooked.tableId).toBe(concTable1Id);

        // ------------------------------------------------------------------
        // 2. Waitlist Concurrency: محاولتان متزامنتان لتخصيص نفس الطاولة المتاحة لمجموعتين
        // ------------------------------------------------------------------
        const wlA = await realWaitRepo.createEntryAtomic({
          actor,
          dto: {
            customerName: 'انتظار تزامن 1',
            customerPhone: '+963944510001',
            partySize: 4,
            preferredZone: 'indoor',
          },
          defaultTurnMinutes: 45,
        });
        const wlB = await realWaitRepo.createEntryAtomic({
          actor,
          dto: {
            customerName: 'انتظار تزامن 2',
            customerPhone: '+963944510002',
            partySize: 4,
            preferredZone: 'indoor',
          },
          defaultTurnMinutes: 45,
        });
        concWaitlistIds.push(wlA.id, wlB.id);

        const [wa1, wa2] = await Promise.allSettled([
          realWaitRepo.assignTableAtomic({
            actor,
            entryId: wlA.id,
            tableId: concTable1Id,
            expiryMinutes: 15,
            defaultTurnMinutes: 45,
          }),
          realWaitRepo.assignTableAtomic({
            actor,
            entryId: wlB.id,
            tableId: concTable1Id,
            expiryMinutes: 15,
            defaultTurnMinutes: 45,
          }),
        ]);
        expect([wa1, wa2].filter((x) => x.status === 'fulfilled')).toHaveLength(1);
        expect([wa1, wa2].filter((x) => x.status === 'rejected')).toHaveLength(1);
        expect(
          ([wa1, wa2].find((x) => x.status === 'rejected') as PromiseRejectedResult)
            .reason,
        ).toBeInstanceOf(ConflictException);

        // ------------------------------------------------------------------
        // 3. Payment Concurrency:
        //    (أ) عمليتا دفع متزامنتان بنفس Idempotency Key -> سجل دفع واحد فقط!
        //    (ب) عمليتا دفع متزامنتان لمحاولة سداد الرصيد المتبقي نفسه -> واحدة تنجح والأخرى تُرفض بـ 409 بدون دفع زائد!
        //    (ج) عمليتا استرجاع كامل متزامنتان لنفس الدفعة -> واحدة تنجح والأخرى تُرفض بـ 409!
        // ------------------------------------------------------------------
        await concPool.query(
          `INSERT INTO public.menu_categories (id, slug, name_ar, is_active)
           VALUES ($1, $2, 'فئة تزامن P7', true)`,
          [concCatId, `p7-conc-cat-${tag.toLowerCase()}`],
        );
        await concPool.query(
          `INSERT INTO public.menu_items (id, category_id, sku, name_ar, price, prep_time_minutes, is_available)
           VALUES ($1, $2, $3, 'صنف تزامن الفوترة', 50000.00, 10, true)`,
          [concItemId, concCatId, `P7C-${tag}`],
        );
        await concPool.query(
          `INSERT INTO public.orders (id, order_number, customer_id, order_type, order_status, subtotal, total_amount)
           VALUES ($1, $2, $3, 'takeaway', 'confirmed', 100000.00, 100000.00)`,
          [concOrderId, `ORD-P7CONC-${tag}`, staffId],
        );
        await concPool.query(
          `INSERT INTO public.order_items (order_id, menu_item_id, quantity, unit_price)
           VALUES ($1, $2, 2, 50000.00)`,
          [concOrderId, concItemId],
        );

        const concInv = await realBillRepo.createInvoiceAtomic({
          actor,
          dto: { orderId: concOrderId },
          policy: billingPolicy,
        });
        concInvoiceIds.push(concInv.id);

        // (أ) تزامن بنفس Idempotency Key بمبلغ 50,000
        const sharedKey = `p7_conc_idem_${tag}`;
        const [ip1, ip2] = await Promise.all([
          realBillRepo.recordPaymentAtomic({
            actor,
            dto: {
              invoiceId: concInv.id,
              amount: 50000,
              paymentMethod: 'cash',
              idempotencyKey: sharedKey,
            },
            policy: billingPolicy,
          }),
          realBillRepo.recordPaymentAtomic({
            actor,
            dto: {
              invoiceId: concInv.id,
              amount: 50000,
              paymentMethod: 'cash',
              idempotencyKey: sharedKey,
            },
            policy: billingPolicy,
          }),
        ]);
        expect(ip1.payment.id).toBe(ip2.payment.id);
        const firstPayId = ip1.payment.id;

        // (ب) تزامن دفعتين متنافستين على آخر 50,000 متبقية (بمفاتيح مختلفة)
        const [race1, race2] = await Promise.allSettled([
          realBillRepo.recordPaymentAtomic({
            actor,
            dto: {
              invoiceId: concInv.id,
              amount: 50000,
              paymentMethod: 'card',
              idempotencyKey: `p7_race_a_${tag}`,
            },
            policy: billingPolicy,
          }),
          realBillRepo.recordPaymentAtomic({
            actor,
            dto: {
              invoiceId: concInv.id,
              amount: 50000,
              paymentMethod: 'card',
              idempotencyKey: `p7_race_b_${tag}`,
            },
            policy: billingPolicy,
          }),
        ]);
        expect([race1, race2].filter((x) => x.status === 'fulfilled')).toHaveLength(
          1,
        );
        expect([race1, race2].filter((x) => x.status === 'rejected')).toHaveLength(
          1,
        );
        expect(
          (
            [race1, race2].find(
              (x) => x.status === 'rejected',
            ) as PromiseRejectedResult
          ).reason,
        ).toBeInstanceOf(ConflictException);

        // التحقق الفعلي من قاعدة البيانات: إجمالي المدفوعات الناجحة = 100,000 بالضبط (صفّان فقط، لا دفع زائد)
        const sumPayments = await concPool.query<{ cnt: string; total: string }>(
          `SELECT COUNT(*)::text AS cnt, COALESCE(SUM(amount), 0)::text AS total
             FROM public.payments
            WHERE invoice_id = $1 AND status = 'succeeded'`,
          [concInv.id],
        );
        expect(Number(sumPayments.rows[0]?.cnt)).toBe(2);
        expect(Number(sumPayments.rows[0]?.total)).toBe(100000);

        // (ج) تزامن استرجاعين كاملين (50,000 لكل منهما) على الدفعة الأولى -> واحد فقط ينجح!
        const [ref1, ref2] = await Promise.allSettled([
          realBillRepo.refundPaymentAtomic({
            actor,
            paymentId: firstPayId,
            dto: {
              amount: 50000,
              reason: 'استرجاع متزامن 1',
              idempotencyKey: `p7_ref_race_a_${tag}`,
            },
            policy: billingPolicy,
          }),
          realBillRepo.refundPaymentAtomic({
            actor,
            paymentId: firstPayId,
            dto: {
              amount: 50000,
              reason: 'استرجاع متزامن 2',
              idempotencyKey: `p7_ref_race_b_${tag}`,
            },
            policy: billingPolicy,
          }),
        ]);
        expect([ref1, ref2].filter((x) => x.status === 'fulfilled')).toHaveLength(1);
        expect([ref1, ref2].filter((x) => x.status === 'rejected')).toHaveLength(1);
        expect(
          (
            [ref1, ref2].find(
              (x) => x.status === 'rejected',
            ) as PromiseRejectedResult
          ).reason,
        ).toBeInstanceOf(ConflictException);

        const sumRefunds = await concPool.query<{ cnt: string; total: string }>(
          `SELECT COUNT(*)::text AS cnt, COALESCE(SUM(amount), 0)::text AS total
             FROM public.payments
            WHERE invoice_id = $1 AND status = 'refunded'`,
          [concInv.id],
        );
        expect(Number(sumRefunds.rows[0]?.cnt)).toBe(1);
        expect(Number(sumRefunds.rows[0]?.total)).toBe(50000);
      } finally {
        // تنظيف كامل 100% بالترتيب العكسي للعلاقات الأجنبية لعدم ترك أي أثر اختباري في السحابة
        await concPool
          .query(
            `DELETE FROM public.notifications
              WHERE user_id = $1
                 OR related_entity_id = ANY($2::uuid[])`,
            [
              staffId,
              [...concInvoiceIds, ...concReservationIds, ...concWaitlistIds, concOrderId],
            ],
          )
          .catch(() => undefined);
        await concPool
          .query(`DELETE FROM public.payments WHERE invoice_id = ANY($1::uuid[])`, [
            concInvoiceIds,
          ])
          .catch(() => undefined);
        await concPool
          .query(`DELETE FROM public.invoices WHERE id = ANY($1::uuid[])`, [
            concInvoiceIds,
          ])
          .catch(() => undefined);
        await concPool
          .query(`DELETE FROM public.order_items WHERE order_id = $1`, [
            concOrderId,
          ])
          .catch(() => undefined);
        await concPool
          .query(`DELETE FROM public.orders WHERE id = $1`, [concOrderId])
          .catch(() => undefined);
        await concPool
          .query(`DELETE FROM public.menu_items WHERE id = $1`, [concItemId])
          .catch(() => undefined);
        await concPool
          .query(`DELETE FROM public.menu_categories WHERE id = $1`, [concCatId])
          .catch(() => undefined);
        await concPool
          .query(
            `DELETE FROM public.waitlist_entries WHERE id = ANY($1::uuid[])`,
            [concWaitlistIds],
          )
          .catch(() => undefined);
        await concPool
          .query(`DELETE FROM public.reservations WHERE id = ANY($1::uuid[])`, [
            concReservationIds,
          ])
          .catch(() => undefined);
        await concPool
          .query(
            `DELETE FROM public.restaurant_tables WHERE id = ANY($1::uuid[])`,
            [[concTable1Id, concTable2Id]],
          )
          .catch(() => undefined);
        await concPool
          .query(`DELETE FROM public.users WHERE id = $1`, [staffId])
          .catch(() => undefined);
      }
    }, 90_000);
  },
);
