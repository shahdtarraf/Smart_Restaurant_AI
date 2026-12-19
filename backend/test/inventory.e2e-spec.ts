import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { BadRequestException, type INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import pg from 'pg';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { AppModule } from '../src/app.module.js';
import {
  ROLE_CAPABILITIES,
  ROLE_LABELS_AR,
  USER_ROLES,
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
import { PgInventoryRepository } from '../src/inventory/inventory.repository.js';
import type { InventoryMovementDto } from '../src/inventory/inventory.types.js';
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

/**
 * مغلّف معاملات PostgreSQL الحقيقي القائم على SAVEPOINT:
 * يوجّه جميع استعلامات ومعاملات NestJS (`DatabaseService.query` و `withTransaction`)
 * إلى اتصال PostgreSQL حي مفتوح ضمن `BEGIN ... ROLLBACK` مع تسلسل آمن (Mutex)
 * بحيث تعمل كافة قيود CHECK والمشغّلات والدوال الذرية الحقيقية في Supabase،
 * ثم يتم التراجع الكامل في نهاية الاختبار دون ترك أي صف اختباري في السحابة.
 */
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
      const spName = `sp_inv_e2e_${this.spCounter}`;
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
    // يُغلق الاتصال الخارجي في afterAll بعد ROLLBACK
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
    const authUserId = id;
    const now = new Date().toISOString();
    const detail: UserDetailDto = {
      id,
      authUserId,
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
    const token = `p5_tok_${role}_${randomUUID()}`;
    this.tokens.set(token, { authUserId, email });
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

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

describe.skipIf(!liveDbUrl)(
  'Phase 5 — Live PostgreSQL Inventory Management System E2E, Concurrency & RLS Suite',
  () => {
    let pool: pg.Pool;
    let txClient: pg.PoolClient;
    let txDbService: SavepointTransactionalDatabaseService;
    let app: INestApplication;
    let authHarness: E2eAuthAndUsersHarness;

    const tokens = {} as Record<UserRole, string>;
    const actorIds = {} as Record<UserRole, string>;

    let flourIngredientId = '';
    let oliveOilIngredientId = '';
    let milkIngredientId = '';

    beforeAll(async () => {
      const resolved = resolvePgConnection(liveDbUrl!, liveDbSsl);
      pool = new pg.Pool({
        connectionString: resolved.connectionString,
        ssl: resolved.ssl,
        max: 4,
        connectionTimeoutMillis: 15_000,
      });

      txClient = await pool.connect();
      await txClient.query('BEGIN');

      txDbService = new SavepointTransactionalDatabaseService(txClient);
      authHarness = new E2eAuthAndUsersHarness();

      // بذر المستخدمين الستة داخل المعاملة الحية لربط مفاتيح performed_by و notifications و reports
      const tag = randomUUID().slice(0, 8);
      for (const role of USER_ROLES) {
        const uid = randomUUID();
        const email = `p5_${role}_${tag}@restaurant.test`;
        const fullName = `مختبر ${ROLE_LABELS_AR[role]}`;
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

      const moduleRef = await Test.createTestingModule({
        imports: [AppModule],
      })
        .overrideProvider(DatabaseService)
        .useValue(txDbService)
        .overrideProvider(AUTH_GATEWAY)
        .useValue(authHarness)
        .overrideProvider(USERS_REPOSITORY)
        .useValue(authHarness)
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

    it('ينفذ سيناريو القبول الكامل على PostgreSQL الحي: توريد 50 كغ دقيق ← صرف 5 كغ ← تلف 2 كغ ← جرد فعلي ← مطابقة الرصيد النهائي 43 كغ وسجل الحركات ومنع التعديل غير المخول', async () => {
      const suffix = randomUUID().slice(0, 6).toUpperCase();

      // 1. إنشاء مكون الدقيق عبر API المرحلة 4 والتحقق من تهيئة صف inventory_stock ذرياً
      const createFlourRes = await request(app.getHttpServer())
        .post('/api/v1/menu/ingredients')
        .set('Authorization', `Bearer ${tokens.manager}`)
        .send({
          code: `FLOUR-${suffix}`,
          nameAr: `دقيق قمح فاخر ${suffix}`,
          nameEn: 'Premium Wheat Flour',
          unit: 'kg',
          unitCost: 14,
          storageCategory: 'dry',
          allergenInfo: 'غلوتين',
          isPerishable: true,
          shelfLifeDays: 180,
          supplierName: 'شركة مطاحن الشام',
          isActive: true,
        })
        .expect(201);

      flourIngredientId = createFlourRes.body.id as string;

      // ضبط حدود التنبيه للدقيق
      const thresholdsRes = await request(app.getHttpServer())
        .patch(`/api/v1/inventory/stock/${flourIngredientId}/thresholds`)
        .set('Authorization', `Bearer ${tokens.inventory_officer}`)
        .send({
          minThreshold: 12,
          criticalThreshold: 5,
          targetParLevel: 60,
        })
        .expect(200);
      expect(thresholdsRes.body.stockStatus).toBe('out_of_stock');

      // 2. استلام وتوريد 50 كغ من الدقيق (Receive 50 kg of flour)
      const receiveRes = await request(app.getHttpServer())
        .post('/api/v1/inventory/movements/receive')
        .set('Authorization', `Bearer ${tokens.inventory_officer}`)
        .send({
          ingredientId: flourIngredientId,
          quantity: 50,
          unit: 'kg',
          unitCost: 15,
          updateStandardCost: true,
          supplierName: 'شركة مطاحن الشام',
          invoiceReference: `INV-FLR-${suffix}`,
          reason: 'توريد دفعة دقيق صباحية',
          idempotencyKey: `acc_rx_flour_${suffix}`,
        })
        .expect(201);

      expect(receiveRes.body.stock.onHandQty).toBe(50);
      expect(receiveRes.body.stock.availableQty).toBe(50);
      expect(receiveRes.body.stock.stockStatus).toBe('normal');
      expect(receiveRes.body.stock.totalValuation).toBe(750);
      expect(receiveRes.body.movement.onHandBefore).toBe(0);
      expect(receiveRes.body.movement.onHandAfter).toBe(50);
      const tsAfterReceive = receiveRes.body.movement.createdAt as string;

      await sleep(15);

      // 3. صرف 5 كغ من الدقيق للمطبخ (Issue 5 kg)
      const issueRes = await request(app.getHttpServer())
        .post('/api/v1/inventory/movements/issue')
        .set('Authorization', `Bearer ${tokens.inventory_officer}`)
        .send({
          ingredientId: flourIngredientId,
          quantity: 5,
          unit: 'kg',
          destinationStation: 'محطة المخبوزات',
          reason: 'تحضير عجين الوردية الأولى',
          idempotencyKey: `acc_iss_flour_${suffix}`,
        })
        .expect(201);

      expect(issueRes.body.stock.onHandQty).toBe(45);
      expect(issueRes.body.stock.availableQty).toBe(45);
      expect(issueRes.body.movement.operationalSubtype).toBe('issuance');
      expect(issueRes.body.movement.quantityDelta).toBe(-5);
      expect(issueRes.body.movement.onHandBefore).toBe(50);
      expect(issueRes.body.movement.onHandAfter).toBe(45);
      expect(issueRes.body.movement.supplierName).toBeNull();
      const tsAfterIssue = issueRes.body.movement.createdAt as string;

      await sleep(15);

      // 4. تسجيل 2 كغ تالفة (Record 2 kg as damaged) -> الرصيد المتوقع = 43 كغ
      const damageRes = await request(app.getHttpServer())
        .post('/api/v1/inventory/movements/waste-damage')
        .set('Authorization', `Bearer ${tokens.inventory_officer}`)
        .send({
          ingredientId: flourIngredientId,
          classification: 'damage',
          quantity: 2,
          unit: 'kg',
          reason: 'تلف كيس جزئياً بسبب الرطوبة',
          idempotencyKey: `acc_dmg_flour_${suffix}`,
        })
        .expect(201);

      expect(damageRes.body.stock.onHandQty).toBe(43);
      expect(damageRes.body.stock.availableQty).toBe(43);
      expect(damageRes.body.movement.transactionType).toBe('waste');
      expect(damageRes.body.movement.operationalSubtype).toBe('damage');
      expect(damageRes.body.movement.quantityDelta).toBe(-2);
      expect(damageRes.body.movement.onHandBefore).toBe(45);
      expect(damageRes.body.movement.onHandAfter).toBe(43);
      const tsAfterDamage = damageRes.body.movement.createdAt as string;

      await sleep(15);

      // 5. إجراء جرد فعلي يؤكد الرصيد 43 كغ والتحقق من عدم إنشاء حركة زائدة أو تعديل الرصيد
      const countRes = await request(app.getHttpServer())
        .post('/api/v1/inventory/movements/physical-count')
        .set('Authorization', `Bearer ${tokens.inventory_officer}`)
        .send({
          ingredientId: flourIngredientId,
          countedQty: 43,
          unit: 'kg',
          reason: 'جرد فعلي لنهاية اليوم يؤكد رصيد 43 كغ',
          idempotencyKey: `acc_cnt_flour_${suffix}`,
        })
        .expect(200);

      expect(countRes.body.reconciled).toBe(true);
      expect(countRes.body.previousOnHandQty).toBe(43);
      expect(countRes.body.countedQty).toBe(43);
      expect(countRes.body.varianceDelta).toBe(0);
      expect(countRes.body.stock.onHandQty).toBe(43);
      expect(countRes.body.stock.availableQty).toBe(43);
      expect(countRes.body.stock.lastCountedAt).toBeTruthy();
      expect(countRes.body.movement).toBeNull();

      // 6. التحقق من أن المستخدمين غير المخوّلين لا يمكنهم تعديل المخزون
      await request(app.getHttpServer())
        .post('/api/v1/inventory/movements/issue')
        .send({
          ingredientId: flourIngredientId,
          quantity: 1,
          reason: 'محاولة غير مصادقة',
        })
        .expect(401);

      for (const unauthRole of [
        'customer',
        'receptionist',
        'kitchen_staff',
      ] as const) {
        await request(app.getHttpServer())
          .post('/api/v1/inventory/movements/issue')
          .set('Authorization', `Bearer ${tokens[unauthRole]}`)
          .send({
            ingredientId: flourIngredientId,
            quantity: 1,
            reason: 'محاولة غير مخولة',
          })
          .expect(403);
      }

      // 7. التحقق من الرصيد النهائي (43 كغ) وسلسلة سجل الحركات الكاملة (كل حركة مسجلة مرة واحدة فقط)
      const flourAfterRes = await request(app.getHttpServer())
        .get(`/api/v1/inventory/stock/${flourIngredientId}`)
        .set('Authorization', `Bearer ${tokens.inventory_officer}`)
        .expect(200);
      expect(flourAfterRes.body.stock.onHandQty).toBe(43);
      expect(flourAfterRes.body.stock.availableQty).toBe(43);

      const movementsRes = await request(app.getHttpServer())
        .get(`/api/v1/inventory/movements?ingredientId=${flourIngredientId}`)
        .set('Authorization', `Bearer ${tokens.inventory_officer}`)
        .expect(200);

      const movs = movementsRes.body.items as InventoryMovementDto[];
      expect(movs).toHaveLength(3);
      expect(movs.map((m) => m.operationalSubtype)).toEqual([
        'damage',
        'issuance',
        'restock',
      ]);
      expect(movs.map((m) => m.quantityDelta)).toEqual([-2, -5, 50]);

      // التحقق من عدم تكرار أي حركة (كل idempotencyKey مسجل مرة واحدة فقط)
      expect(new Set(movs.map((m) => m.idempotencyKey)).size).toBe(3);

      // التحقق الرياضي من اتساق دفتر الأستاذ (Running Balance Chain)
      const chronological = [...movs].reverse();
      let runningBalance = 0;
      for (const m of chronological) {
        expect(m.onHandBefore).toBe(runningBalance);
        runningBalance =
          Math.round((runningBalance + m.quantityDelta + Number.EPSILON) * 1000) /
          1000;
        expect(m.onHandAfter).toBe(runningBalance);
      }
      expect(runningBalance).toBe(43);

      // 7. التحقق من استرجاع الأرصدة التاريخية في النقاط الزمنية الثلاث
      const histAfterRx = await request(app.getHttpServer())
        .get(
          `/api/v1/inventory/historical-balances?ingredientId=${flourIngredientId}&asOf=${encodeURIComponent(tsAfterReceive)}`,
        )
        .set('Authorization', `Bearer ${tokens.inventory_officer}`)
        .expect(200);
      expect(histAfterRx.body.items[0].onHandQtyAtTimestamp).toBe(50);

      const histAfterIss = await request(app.getHttpServer())
        .get(
          `/api/v1/inventory/historical-balances?ingredientId=${flourIngredientId}&asOf=${encodeURIComponent(tsAfterIssue)}`,
        )
        .set('Authorization', `Bearer ${tokens.inventory_officer}`)
        .expect(200);
      expect(histAfterIss.body.items[0].onHandQtyAtTimestamp).toBe(45);

      const histAfterDmg = await request(app.getHttpServer())
        .get(
          `/api/v1/inventory/historical-balances?ingredientId=${flourIngredientId}&asOf=${encodeURIComponent(tsAfterDamage)}`,
        )
        .set('Authorization', `Bearer ${tokens.inventory_officer}`)
        .expect(200);
      expect(histAfterDmg.body.items[0].onHandQtyAtTimestamp).toBe(43);

      // 8. التحقق من أن مشغّل PostgreSQL يمنع أي تعديل أو حذف للسجلات التاريخية (Immutable Ledger)
      await expect(
        txDbService.withTransaction(async (client) => {
          await client.query(
            `UPDATE public.inventory_transactions SET quantity_delta = 999 WHERE id = $1`,
            [movs[0].id],
          );
        }),
      ).rejects.toThrow(/immutable append-only audit ledger/i);

      await expect(
        txDbService.withTransaction(async (client) => {
          await client.query(
            `DELETE FROM public.inventory_transactions WHERE id = $1`,
            [movs[0].id],
          );
        }),
      ).rejects.toThrow(/immutable append-only audit ledger/i);
    }, 45_000);

    it('يدعم تحويل الوحدات والتسويات التعويضية والهدر ومطابقة فروقات الجرد الفعلي ويمنع الرصيد السالب والعمليات المكررة ويتراجع ذرياً عند الفشل', async () => {
      const suffix = randomUUID().slice(0, 6).toUpperCase();

      const createOilRes = await request(app.getHttpServer())
        .post('/api/v1/menu/ingredients')
        .set('Authorization', `Bearer ${tokens.manager}`)
        .send({
          code: `OIL-${suffix}`,
          nameAr: `زيت زيتون بكر ${suffix}`,
          unit: 'liter',
          unitCost: 30,
          storageCategory: 'dry',
          isPerishable: true,
          shelfLifeDays: 365,
          supplierName: 'معاصر الساحل',
          isActive: true,
        })
        .expect(201);
      oliveOilIngredientId = createOilRes.body.id as string;

      await request(app.getHttpServer())
        .patch(`/api/v1/inventory/stock/${oliveOilIngredientId}/thresholds`)
        .set('Authorization', `Bearer ${tokens.inventory_officer}`)
        .send({
          minThreshold: 5,
          criticalThreshold: 2,
          targetParLevel: 20,
        })
        .expect(200);

      // 1. توريد 2500 ملليلتر لمكون وحدته الأساسية لتر -> 2.500 لتر، وسعر 0.04/مل -> 40.00/لتر
      const rxMlRes = await request(app.getHttpServer())
        .post('/api/v1/inventory/movements/receive')
        .set('Authorization', `Bearer ${tokens.inventory_officer}`)
        .send({
          ingredientId: oliveOilIngredientId,
          quantity: 2500,
          unit: 'ml',
          unitCost: 0.04,
          idempotencyKey: `idem_oil_rx_${suffix}`,
        })
        .expect(201);
      expect(rxMlRes.body.stock.onHandQty).toBe(2.5);
      expect(rxMlRes.body.stock.unitCost).toBe(40);
      expect(rxMlRes.body.stock.stockStatus).toBe('low'); // 2.5 <= min(5) و > critical(2)

      // 2. منع تكرار نفس العملية بنفس Idempotency Key (بما في ذلك مفاتيح تحوي _)
      const dupRes = await request(app.getHttpServer())
        .post('/api/v1/inventory/movements/receive')
        .set('Authorization', `Bearer ${tokens.inventory_officer}`)
        .send({
          ingredientId: oliveOilIngredientId,
          quantity: 2500,
          unit: 'ml',
          idempotencyKey: `idem_oil_rx_${suffix}`,
        })
        .expect(409);
      expect(dupRes.body.errorCode).toBe('DUPLICATE_INVENTORY_TRANSACTION');

      // 3. تسجيل هدر تشغيلي 500 مل (0.500 لتر) -> يهبط الرصيد إلى 2.000 لتر (حالة critical)
      const wasteRes = await request(app.getHttpServer())
        .post('/api/v1/inventory/movements/waste-damage')
        .set('Authorization', `Bearer ${tokens.inventory_officer}`)
        .send({
          ingredientId: oliveOilIngredientId,
          classification: 'waste',
          quantity: 500,
          unit: 'ml',
          reason: 'انسكاب أثناء التعبئة',
        })
        .expect(201);
      expect(wasteRes.body.stock.onHandQty).toBe(2);
      expect(wasteRes.body.stock.stockStatus).toBe('critical');
      expect(wasteRes.body.movement.operationalSubtype).toBe('waste');

      // 4. تسوية يدوية تعويضية: تخفيض 1.650 لتر -> يتبقى 0.350 لتر
      const adjRes = await request(app.getHttpServer())
        .post('/api/v1/inventory/movements/adjust')
        .set('Authorization', `Bearer ${tokens.inventory_officer}`)
        .send({
          ingredientId: oliveOilIngredientId,
          direction: 'decrease',
          quantity: 1.65,
          unit: 'liter',
          reason: 'قيد تعويضي لتسوية فرق استلام سابق',
        })
        .expect(201);
      expect(adjRes.body.stock.onHandQty).toBe(0.35);

      // 5. رفض وحدة غير متوافقة فيزيائياً (kg على liter)
      const badUnitRes = await request(app.getHttpServer())
        .post('/api/v1/inventory/movements/issue')
        .set('Authorization', `Bearer ${tokens.inventory_officer}`)
        .send({
          ingredientId: oliveOilIngredientId,
          quantity: 0.1,
          unit: 'kg',
          reason: 'وحدة خاطئة',
        })
        .expect(400);
      expect(badUnitRes.body.errorCode).toBe('INCOMPATIBLE_MEASUREMENT_UNITS');

      // 6. منع الرصيد السالب (محاولة صرف 1 لتر بينما المتاح 0.350 لتر) والتأكد من بقاء الرصيد وعدد الحركات دون تغيير
      const negRes = await request(app.getHttpServer())
        .post('/api/v1/inventory/movements/issue')
        .set('Authorization', `Bearer ${tokens.inventory_officer}`)
        .send({
          ingredientId: oliveOilIngredientId,
          quantity: 1,
          unit: 'liter',
          reason: 'محاولة صرف تتجاوز الرصيد',
        })
        .expect(400);
      expect(negRes.body.errorCode).toBe(
        'NEGATIVE_OR_INSUFFICIENT_STOCK_PREVENTED',
      );

      // 7. فحص التراجع الذري الصريح (Transaction Rollback) بعد تحديث جزئي فاشل داخل المعاملة
      await expect(
        txDbService.withTransaction(async (client) => {
          await client.query(
            `UPDATE public.inventory_stock SET on_hand_qty = 999 WHERE ingredient_id = $1`,
            [oliveOilIngredientId],
          );
          throw new Error('SIMULATED_MID_TRANSACTION_CRASH');
        }),
      ).rejects.toThrow('SIMULATED_MID_TRANSACTION_CRASH');

      const verifyAfterRollback = await request(app.getHttpServer())
        .get(`/api/v1/inventory/stock/${oliveOilIngredientId}`)
        .set('Authorization', `Bearer ${tokens.inventory_officer}`)
        .expect(200);
      expect(verifyAfterRollback.body.stock.onHandQty).toBe(0.35);
      expect(verifyAfterRollback.body.recentMovements).toHaveLength(3);

      // 8. فحص مطابقة الجرد الفعلي مع وجود فرق (تسوية جرد +0.150 ثم إعادة المطابقة إلى 0.350 لتر)
      const varianceUpRes = await request(app.getHttpServer())
        .post('/api/v1/inventory/movements/physical-count')
        .set('Authorization', `Bearer ${tokens.inventory_officer}`)
        .send({
          ingredientId: oliveOilIngredientId,
          countedQty: 500,
          unit: 'ml',
          reason: 'جرد فعلي بالملليلتر كشف زيادة 150 مل',
          idempotencyKey: `cnt_oil_up_${suffix}`,
        })
        .expect(200);
      expect(varianceUpRes.body.varianceDelta).toBe(0.15);
      expect(varianceUpRes.body.stock.onHandQty).toBe(0.5);
      expect(varianceUpRes.body.movement.operationalSubtype).toBe(
        'physical_count',
      );

      const varianceRestoreRes = await request(app.getHttpServer())
        .post('/api/v1/inventory/movements/physical-count')
        .set('Authorization', `Bearer ${tokens.inventory_officer}`)
        .send({
          ingredientId: oliveOilIngredientId,
          countedQty: 0.35,
          unit: 'liter',
          reason: 'جرد إعادة مطابقة للوزن الصافي بعد استبعاد العبوة',
          idempotencyKey: `cnt_oil_down_${suffix}`,
        })
        .expect(200);
      expect(varianceRestoreRes.body.varianceDelta).toBe(-0.15);
      expect(varianceRestoreRes.body.stock.onHandQty).toBe(0.35);
    }, 45_000);

    it('يحسب الحصص النظرية للوصفات (BOM) ويكشف التنبيهات والصلاحية والمورّدين ومقترحات الشراء وتقارير التقييم', async () => {
      const suffix = randomUUID().slice(0, 6).toUpperCase();

      // إنشاء مكون سريع التلف (حليب طازج بصلاحية 3 أيام) وتاريخ توريد قبل 4 أيام لفحص تنبيه الصلاحية
      const milkRes = await request(app.getHttpServer())
        .post('/api/v1/menu/ingredients')
        .set('Authorization', `Bearer ${tokens.manager}`)
        .send({
          code: `MILK-${suffix}`,
          nameAr: `حليب طازج مبستر ${suffix}`,
          unit: 'liter',
          unitCost: 8,
          storageCategory: 'chilled',
          isPerishable: true,
          shelfLifeDays: 3,
          isActive: true,
        })
        .expect(201);
      milkIngredientId = milkRes.body.id as string;

      await request(app.getHttpServer())
        .post('/api/v1/inventory/movements/receive')
        .set('Authorization', `Bearer ${tokens.inventory_officer}`)
        .send({
          ingredientId: milkIngredientId,
          quantity: 10,
          unit: 'liter',
          isInitialStock: true,
        })
        .expect(201);

      // إرجاع last_restocked_at بمقدار 5 أيام لاختبار تنبيه تجاوز مدة الصلاحية التقديرية
      await txDbService.query(
        `UPDATE public.inventory_stock SET last_restocked_at = now() - interval '5 days' WHERE ingredient_id = $1`,
        [milkIngredientId],
      );

      // إنشاء فئة وصنف قائمة بوصفة تعتمد على الدقيق (42.5 كغ، يتطلب 0.250 كغ) وزيت الزيتون (0.350 لتر، يتطلب 0.100 لتر)
      // الدقيق يكفي 170 حصة، والزيت يكفي 3 حصص فقط -> الحصص النظرية = 3 والمكون المقيد هو الزيت!
      const catRes = await request(app.getHttpServer())
        .post('/api/v1/menu/categories')
        .set('Authorization', `Bearer ${tokens.manager}`)
        .send({
          slug: `p5-bakery-${suffix.toLowerCase()}`,
          nameAr: `مخبوزات المرحلة الخامسة ${suffix}`,
          displayOrder: 1,
          isActive: true,
        })
        .expect(201);

      const dishRes = await request(app.getHttpServer())
        .post('/api/v1/menu/items')
        .set('Authorization', `Bearer ${tokens.manager}`)
        .send({
          categoryId: catRes.body.id,
          sku: `P5-DISH-${suffix}`,
          nameAr: `مناقيش زيت وزعتر ${suffix}`,
          price: 18,
          prepTimeMinutes: 10,
          isAvailable: true,
        })
        .expect(201);
      const dishId = dishRes.body.id as string;

      await request(app.getHttpServer())
        .put(`/api/v1/menu/items/${dishId}/recipe`)
        .set('Authorization', `Bearer ${tokens.manager}`)
        .send({
          components: [
            {
              ingredientId: flourIngredientId,
              quantityRequired: 0.25,
              wasteFactorPct: 0,
              isOptional: false,
            },
            {
              ingredientId: oliveOilIngredientId,
              quantityRequired: 0.1,
              wasteFactorPct: 0,
              isOptional: false,
            },
          ],
        })
        .expect(200);

      // 1. فحص حساب الحصص النظرية وتحديد المكونات المنخفضة دون أي خصم تلقائي للمخزون
      const bomRes = await request(app.getHttpServer())
        .get('/api/v1/inventory/bom-availability')
        .set('Authorization', `Bearer ${tokens.kitchen_staff}`)
        .expect(200);

      const targetBom = (
        bomRes.body as Array<{
          menuItemId: string;
          theoreticalPreparablePortions: number;
          canPrepareAtLeastOne: boolean;
          limitingIngredient: { ingredientId: string } | null;
          lowStockIngredients: Array<{ ingredientId: string }>;
        }>
      ).find((b) => b.menuItemId === dishId);

      expect(targetBom).toBeDefined();
      expect(targetBom!.theoreticalPreparablePortions).toBe(3);
      expect(targetBom!.canPrepareAtLeastOne).toBe(true);
      expect(targetBom!.limitingIngredient?.ingredientId).toBe(
        oliveOilIngredientId,
      );
      expect(
        targetBom!.lowStockIngredients.some(
          (i) => i.ingredientId === oliveOilIngredientId,
        ),
      ).toBe(true);

      // 2. فحص التنبيهات النشطة (تنبيه الزيت الحرج + تنبيه انتهاء صلاحية الحليب)
      const alertsRes = await request(app.getHttpServer())
        .get('/api/v1/inventory/alerts')
        .set('Authorization', `Bearer ${tokens.inventory_officer}`)
        .expect(200);

      const alertKeys = (alertsRes.body as Array<{ alertKey: string }>).map(
        (a) => a.alertKey,
      );
      expect(alertKeys).toContain(`critical:${oliveOilIngredientId}`);
      expect(alertKeys).toContain(`expired:${milkIngredientId}`);

      // 3. إرسال بلاغ نقص تشغيلي من طاقم المطبخ وتأكيده من مسؤول المخزون
      await request(app.getHttpServer())
        .post('/api/v1/inventory/shortage-reports')
        .set('Authorization', `Bearer ${tokens.kitchen_staff}`)
        .send({
          ingredientId: oliveOilIngredientId,
          urgency: 'low_stock',
          station: 'فرن المناقيش',
          notes: 'زيت الزيتون يكفي لثلاث حصص فقط',
        })
        .expect(201);

      await request(app.getHttpServer())
        .post(`/api/v1/inventory/alerts/${oliveOilIngredientId}/acknowledge`)
        .set('Authorization', `Bearer ${tokens.inventory_officer}`)
        .send({ actionNote: 'تم التواصل مع معاصر الساحل للتوريد الفوري' })
        .expect(200);

      const historyRes = await request(app.getHttpServer())
        .get('/api/v1/inventory/alerts/history')
        .set('Authorization', `Bearer ${tokens.inventory_officer}`)
        .expect(200);
      expect(historyRes.body.length).toBeGreaterThanOrEqual(2);

      // 4. إدارة المورّدين، توليد مقترحات الشراء الحتمية، واعتمادها من المدير
      await request(app.getHttpServer())
        .post('/api/v1/inventory/suppliers/assign')
        .set('Authorization', `Bearer ${tokens.inventory_officer}`)
        .send({
          supplierName: 'مزارع الألبان الوطنية',
          ingredientIds: [milkIngredientId],
        })
        .expect(200);

      const suppliersRes = await request(app.getHttpServer())
        .get('/api/v1/inventory/suppliers')
        .set('Authorization', `Bearer ${tokens.inventory_officer}`)
        .expect(200);
      expect(
        (suppliersRes.body as Array<{ supplierName: string }>).some(
          (s) => s.supplierName === 'شركة مطاحن الشام',
        ),
      ).toBe(true);

      const syncSugRes = await request(app.getHttpServer())
        .post('/api/v1/inventory/suggestions/sync')
        .set('Authorization', `Bearer ${tokens.inventory_officer}`)
        .expect(200);

      const oilSuggestion = (
        syncSugRes.body as Array<{ id: string; ingredientId: string }>
      ).find((s) => s.ingredientId === oliveOilIngredientId);
      expect(oilSuggestion).toBeDefined();

      const approvedSug = await request(app.getHttpServer())
        .patch(`/api/v1/inventory/suggestions/${oilSuggestion!.id}/review`)
        .set('Authorization', `Bearer ${tokens.manager}`)
        .send({ status: 'approved', reviewNotes: 'معتمد للتوريد الصباحي' })
        .expect(200);
      expect(approvedSug.body.status).toBe('approved');

      // 5. لوحة القيادة وتقرير التقييم المالي وحفظ لقطة رسمية من المالك
      const dashRes = await request(app.getHttpServer())
        .get('/api/v1/inventory/dashboard')
        .set('Authorization', `Bearer ${tokens.owner}`)
        .expect(200);
      expect(dashRes.body.totalActiveIngredients).toBeGreaterThanOrEqual(3);
      expect(dashRes.body.totalStockValuation).toBeGreaterThan(0);

      const today = new Date().toISOString().slice(0, 10);
      await request(app.getHttpServer())
        .post('/api/v1/inventory/reports/snapshots')
        .set('Authorization', `Bearer ${tokens.owner}`)
        .send({
          titleAr: `تقرير جرد وتقييم المرحلة الخامسة ${suffix}`,
          periodStart: today,
          periodEnd: today,
          exportFormat: 'json',
        })
        .expect(201);

      const reportRes = await request(app.getHttpServer())
        .get(
          `/api/v1/inventory/reports/valuation?periodStart=${today}&periodEnd=${today}`,
        )
        .set('Authorization', `Bearer ${tokens.inventory_officer}`)
        .expect(200);
      expect(reportRes.body.totals.totalReceivedCostInPeriod).toBeGreaterThan(
        0,
      );
      expect(
        reportRes.body.totals.totalWasteAndDamageCostInPeriod,
      ).toBeGreaterThan(0);
      expect(reportRes.body.savedReportsHistory.length).toBeGreaterThanOrEqual(
        1,
      );
    }, 45_000);

    it('يفرض مصفوفة صلاحيات الأدوار الستة (RBAC) وحجب البيانات المالية عن طاقم المطبخ بصرامة', async () => {
      // غير مصادق -> 401
      await request(app.getHttpServer())
        .get('/api/v1/inventory/stock')
        .expect(401);

      // 1. الزبون: ممنوع كلياً من جميع مسارات المخزون الداخلية
      for (const path of [
        '/api/v1/inventory/dashboard',
        '/api/v1/inventory/stock',
        '/api/v1/inventory/alerts',
        '/api/v1/inventory/bom-availability',
        '/api/v1/inventory/reports/valuation',
      ]) {
        await request(app.getHttpServer())
          .get(path)
          .set('Authorization', `Bearer ${tokens.customer}`)
          .expect(403);
      }

      // 2. موظف الاستقبال: لا يملك أي صلاحية تعديل أو وصول داخلي للمخزون
      await request(app.getHttpServer())
        .get('/api/v1/inventory/stock')
        .set('Authorization', `Bearer ${tokens.receptionist}`)
        .expect(403);
      await request(app.getHttpServer())
        .post('/api/v1/inventory/movements/receive')
        .set('Authorization', `Bearer ${tokens.receptionist}`)
        .send({ ingredientId: flourIngredientId, quantity: 10 })
        .expect(403);
      await request(app.getHttpServer())
        .post('/api/v1/inventory/movements/issue')
        .set('Authorization', `Bearer ${tokens.receptionist}`)
        .send({
          ingredientId: flourIngredientId,
          quantity: 1,
          reason: 'غير مخول',
        })
        .expect(403);

      // 3. طاقم المطبخ: يرى التوفر التشغيلي بدون أي تكاليف مالية، ويُمنع من تنفيذ حركات المستودع أو التقارير المالية
      const kitchenStock = await request(app.getHttpServer())
        .get('/api/v1/inventory/stock')
        .set('Authorization', `Bearer ${tokens.kitchen_staff}`)
        .expect(200);
      expect(kitchenStock.body.items[0].unitCost).toBeNull();
      expect(kitchenStock.body.items[0].totalValuation).toBeNull();

      const kitchenDetail = await request(app.getHttpServer())
        .get(`/api/v1/inventory/stock/${flourIngredientId}`)
        .set('Authorization', `Bearer ${tokens.kitchen_staff}`)
        .expect(200);
      expect(kitchenDetail.body.stock.unitCost).toBeNull();
      expect(kitchenDetail.body.recentMovements).toEqual([]);

      for (const forbiddenForKitchen of [
        '/api/v1/inventory/dashboard',
        '/api/v1/inventory/movements',
        '/api/v1/inventory/suppliers',
        '/api/v1/inventory/reports/valuation',
      ]) {
        await request(app.getHttpServer())
          .get(forbiddenForKitchen)
          .set('Authorization', `Bearer ${tokens.kitchen_staff}`)
          .expect(403);
      }

      await request(app.getHttpServer())
        .post('/api/v1/inventory/movements/issue')
        .set('Authorization', `Bearer ${tokens.kitchen_staff}`)
        .send({
          ingredientId: flourIngredientId,
          quantity: 1,
          reason: 'محاولة صرف مباشر من المطبخ',
        })
        .expect(403);

      // 4. مسؤول المخزون: يُمنع من قرارات اعتماد المدير وحفظ التقارير الرسمية في public.reports
      await request(app.getHttpServer())
        .patch(`/api/v1/inventory/suggestions/${randomUUID()}/review`)
        .set('Authorization', `Bearer ${tokens.inventory_officer}`)
        .send({ status: 'approved' })
        .expect(403);

      await request(app.getHttpServer())
        .post('/api/v1/inventory/reports/snapshots')
        .set('Authorization', `Bearer ${tokens.inventory_officer}`)
        .send({
          titleAr: 'محاولة حفظ بدون صلاحية مدير',
          periodStart: '2026-12-01',
          periodEnd: '2026-12-13',
        })
        .expect(403);
    }, 45_000);

    it('يحمي التحديثات المتزامنة (Concurrent Stock Updates) عبر أقفال SELECT FOR UPDATE على اتصالَي PostgreSQL حقيقيين مستقلين دون ترك بيانات اختبارية', async () => {
      const tempIngId = randomUUID();
      const tempCode = `CONC-${tempIngId.slice(0, 6).toUpperCase()}`;

      // ننشئ مكوناً مؤقتاً برصيد 10.000 كغ بدون أي صفوف في inventory_transactions حتى يُحذف بـ CASCADE نظيفاً في finally
      await pool.query(
        `
          INSERT INTO public.ingredients (id, code, name_ar, unit, unit_cost, is_active)
          VALUES ($1, $2, 'مكون اختبار التزامن الحي', 'kg', 10.00, true)
        `,
        [tempIngId, tempCode],
      );
      await pool.query(
        `
          INSERT INTO public.inventory_stock (ingredient_id, on_hand_qty, reserved_qty)
          VALUES ($1, 10.000, 0.000)
        `,
        [tempIngId],
      );

      const connA = await pool.connect();
      const realPoolDbService = new DatabaseService(pool, null);
      const realRepoOnConnB = new PgInventoryRepository(realPoolDbService);

      try {
        // الاتصال الأول يبدأ معاملة حقيقية ويحجز قفل FOR UPDATE على المكون والرصيد ويخصم 6 كغ (يتبقى 4 كغ) مع الاحتفاظ بالقفل 180ms
        await connA.query('BEGIN');
        await connA.query(
          `SELECT id FROM public.ingredients WHERE id = $1 FOR UPDATE`,
          [tempIngId],
        );
        await connA.query(
          `SELECT on_hand_qty FROM public.inventory_stock WHERE ingredient_id = $1 FOR UPDATE`,
          [tempIngId],
        );
        await connA.query(
          `UPDATE public.inventory_stock SET on_hand_qty = 4.000 WHERE ingredient_id = $1`,
          [tempIngId],
        );

        const startedAt = Date.now();

        // بالتوازي: الاتصال الثاني يستدعي executeAtomicStockMovement لصرف 6 كغ أخرى من نفس المكون!
        // يجب أن ينتظر فك القفل من connA، ثم يقرأ الرصيد المحدّث (4.000 كغ) ويرفض العملية بـ BadRequestException ويتراجع (ROLLBACK) دون إدراج أي قيد في inventory_transactions!
        const [, connBOutcome] = await Promise.all([
          (async () => {
            await sleep(180);
            await connA.query('COMMIT');
          })(),
          realRepoOnConnB
            .executeAtomicStockMovement({
              actorId: null as unknown as string,
              ingredientId: tempIngId,
              txType: 'adjustment',
              operationalSubtype: 'issuance',
              direction: 'out',
              quantity: 6,
              reason: 'عملية متزامنة ثانية يجب أن تُمنع بعد قفل FOR UPDATE',
            })
            .then(() => 'UNEXPECTED_SUCCESS')
            .catch((err: unknown) => err),
        ]);

        const elapsedMs = Date.now() - startedAt;
        expect(elapsedMs).toBeGreaterThanOrEqual(140);
        expect(connBOutcome).toBeInstanceOf(BadRequestException);

        const finalCheck = await pool.query<{ on_hand_qty: string }>(
          `SELECT on_hand_qty FROM public.inventory_stock WHERE ingredient_id = $1`,
          [tempIngId],
        );
        expect(Number(finalCheck.rows[0].on_hand_qty)).toBe(4);
      } finally {
        await connA.query('ROLLBACK').catch(() => undefined);
        connA.release();
        await pool
          .query(`DELETE FROM public.ingredients WHERE id = $1`, [tempIngId])
          .catch(() => undefined);
      }
    });

    it('يفرض عزل RLS الحي على مستوى PostgreSQL لجداول المرحلة الخامسة (inventory_stock, inventory_transactions, purchase_suggestions, reports)', async () => {
      const rlsClient = await pool.connect();
      try {
        await rlsClient.query('BEGIN');

        const ids = {
          customer: randomUUID(),
          receptionist: randomUUID(),
          kitchen: randomUUID(),
          officer: randomUUID(),
          manager: randomUUID(),
          owner: randomUUID(),
          ingredient: randomUUID(),
          suggestion: randomUUID(),
        };

        await rlsClient.query(
          `
            INSERT INTO public.users (id, auth_user_id, email, full_name, role, account_status)
            VALUES
              ($1, $1, 'p5_rls_cust@test.local', 'زبون RLS', 'customer', 'active'),
              ($2, $2, 'p5_rls_rec@test.local', 'استقبال RLS', 'receptionist', 'active'),
              ($3, $3, 'p5_rls_kit@test.local', 'مطبخ RLS', 'kitchen_staff', 'active'),
              ($4, $4, 'p5_rls_off@test.local', 'مخزون RLS', 'inventory_officer', 'active'),
              ($5, $5, 'p5_rls_mgr@test.local', 'مدير RLS', 'manager', 'active'),
              ($6, $6, 'p5_rls_own@test.local', 'مالك RLS', 'owner', 'active')
          `,
          [
            ids.customer,
            ids.receptionist,
            ids.kitchen,
            ids.officer,
            ids.manager,
            ids.owner,
          ],
        );

        await rlsClient.query(
          `INSERT INTO public.ingredients (id, code, name_ar, unit, unit_cost) VALUES ($1, $2, 'مكون عزل RLS', 'kg', 20)`,
          [ids.ingredient, `RLS5-${ids.ingredient.slice(0, 6)}`],
        );
        await rlsClient.query(
          `INSERT INTO public.inventory_stock (ingredient_id, on_hand_qty, reserved_qty) VALUES ($1, 30, 0)`,
          [ids.ingredient],
        );
        await rlsClient.query(
          `
            INSERT INTO public.inventory_transactions (
              ingredient_id, transaction_type, quantity_delta, on_hand_before, on_hand_after, reserved_before, reserved_after, performed_by, notes
            ) VALUES ($1, 'restock', 30, 0, 30, 0, 0, $2, 'توريد اختبار RLS')
          `,
          [ids.ingredient, ids.officer],
        );
        await rlsClient.query(
          `
            INSERT INTO public.purchase_suggestions (
              id, ingredient_id, current_available_qty, suggested_qty, estimated_unit_cost, urgency_score, rationale_ar
            ) VALUES ($1, $2, 30, 10, 20, 60, 'توصية اختبار RLS')
          `,
          [ids.suggestion, ids.ingredient],
        );
        await rlsClient.query(
          `
            INSERT INTO public.reports (title_ar, report_type, period_start, period_end, generated_by)
            VALUES ('تقرير مخزون RLS', 'inventory', CURRENT_DATE, CURRENT_DATE, $1),
                   ('تقرير مالي سري RLS', 'financial', CURRENT_DATE, CURRENT_DATE, $1)
          `,
          [ids.owner],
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

        // 1. الزبون وموظف الاستقبال: 0 صفوف مقروءة في المخزون والحركات ومقترحات الشراء والتقارير
        for (const blockedActor of [ids.customer, ids.receptionist]) {
          await switchRole(blockedActor);
          expect(
            (
              await rlsClient.query(
                `SELECT 1 FROM public.inventory_stock WHERE ingredient_id = $1`,
                [ids.ingredient],
              )
            ).rowCount,
          ).toBe(0);
          expect(
            (
              await rlsClient.query(
                `SELECT 1 FROM public.inventory_transactions WHERE ingredient_id = $1`,
                [ids.ingredient],
              )
            ).rowCount,
          ).toBe(0);
          expect(
            (
              await rlsClient.query(
                `SELECT 1 FROM public.purchase_suggestions WHERE id = $1`,
                [ids.suggestion],
              )
            ).rowCount,
          ).toBe(0);
        }

        // 2. طاقم المطبخ: يقرأ inventory_stock، لكن لا يرى inventory_transactions ولا يستطيع تعديل inventory_stock
        await switchRole(ids.kitchen);
        expect(
          (
            await rlsClient.query(
              `SELECT 1 FROM public.inventory_stock WHERE ingredient_id = $1`,
              [ids.ingredient],
            )
          ).rowCount,
        ).toBe(1);
        expect(
          (
            await rlsClient.query(
              `SELECT 1 FROM public.inventory_transactions WHERE ingredient_id = $1`,
              [ids.ingredient],
            )
          ).rowCount,
        ).toBe(0);

        const kitUpd = await rlsClient.query(
          `UPDATE public.inventory_stock SET on_hand_qty = 999 WHERE ingredient_id = $1`,
          [ids.ingredient],
        );
        expect(kitUpd.rowCount).toBe(0);

        // 3. مسؤول المخزون: يقرأ ويعدل inventory_stock ويدرج في inventory_transactions، ويرى تقارير inventory فقط دون financial!
        await switchRole(ids.officer);
        const offUpd = await rlsClient.query(
          `UPDATE public.inventory_stock SET on_hand_qty = 35 WHERE ingredient_id = $1`,
          [ids.ingredient],
        );
        expect(offUpd.rowCount).toBe(1);

        const offReports = await rlsClient.query<{ report_type: string }>(
          `SELECT report_type FROM public.reports WHERE title_ar LIKE '%RLS'`,
        );
        expect(offReports.rows.map((r) => r.report_type)).toEqual([
          'inventory',
        ]);

        // مسؤول المخزون ممنوع بـ RLS من إدراج صف جديد في public.reports (مقيد للمدير والمالك)
        await rlsClient.query('SAVEPOINT sp_rls_off_rep');
        await expect(
          rlsClient.query(
            `INSERT INTO public.reports (title_ar, report_type, period_start, period_end) VALUES ('مرفوض', 'inventory', CURRENT_DATE, CURRENT_DATE)`,
          ),
        ).rejects.toThrow(/row-level security/i);
        await rlsClient.query('ROLLBACK TO SAVEPOINT sp_rls_off_rep');

        // 4. المالك والمدير: يريان كافة السجلات والتقارير
        await switchRole(ids.owner);
        const ownReports = await rlsClient.query<{ report_type: string }>(
          `SELECT report_type FROM public.reports WHERE title_ar LIKE '%RLS'`,
        );
        expect(ownReports.rowCount).toBe(2);
      } finally {
        await rlsClient.query('ROLLBACK').catch(() => undefined);
        rlsClient.release();
      }
    });

    it('يثبت دقة الأرصدة التاريخية على مستوى الميكروثانية وترتيب الحركات المتطابقة التوقيت وحدود الأيام وتفاصيل وتقييم المورّدين وتكرار الجرد والتسوية', async () => {
      const suffix = randomUUID().slice(0, 6).toUpperCase();

      // 1. إنشاء مكون جديد لاختبار الدقة التاريخية وتطابق الطوابع الزمنية
      const ingRes = await request(app.getHttpServer())
        .post('/api/v1/menu/ingredients')
        .set('Authorization', `Bearer ${tokens.manager}`)
        .send({
          code: `HIST-${suffix}`,
          nameAr: `مكون اختبار الدقة التاريخية ${suffix}`,
          unit: 'kg',
          unitCost: 20,
          storageCategory: 'dry',
          isPerishable: false,
          isActive: true,
        })
        .expect(201);
      const histIngId = ingRes.body.id as string;

      // ضبط created_at للمكون إلى 2026-12-10T08:00:00.000000Z لاختبار ما قبل الإنشاء
      await txDbService.query(
        `UPDATE public.ingredients SET created_at = '2026-12-10T08:00:00.000000Z'::timestamptz WHERE id = $1`,
        [histIngId],
      );

      // إدراج حركتين بنفس الميكروثانية بالضبط مع UUIDs معكوسة عمداً:
      // الحركة الأولى (0 -> 50) تحمل UUID أكبر (ffff...) والثانية (50 -> 42) تحمل UUID أصغر (0000...)
      // وحركة ثالثة بعد 200 ميكروثانية ضمن نفس الملي ثانية (42 -> 37)
      // وحركة رابعة في آخر 500 ميكروثانية من اليوم التالي (23:59:59.999500Z)
      const highUuid = `ffff${randomUUID().slice(4)}`;
      const lowUuid = `0000${randomUUID().slice(4)}`;
      const thirdUuid = randomUUID();
      const endOfDayUuid = randomUUID();

      await txDbService.query(
        `
          INSERT INTO public.inventory_transactions (
            id, ingredient_id, transaction_type, quantity_delta,
            on_hand_before, on_hand_after, reserved_before, reserved_after,
            unit_cost_snapshot, performed_by, notes, created_at
          ) VALUES
            ($1, $5, 'restock', 50, 0, 50, 0, 0, 20, $6, '[SUBTYPE:restock] توريد متزامن أول', '2026-12-10T12:00:00.123456Z'::timestamptz),
            ($2, $5, 'adjustment', -8, 50, 42, 0, 0, 20, $6, '[SUBTYPE:issuance] صرف متزامن ثانٍ', '2026-12-10T12:00:00.123456Z'::timestamptz),
            ($3, $5, 'waste', -5, 42, 37, 0, 0, 20, $6, '[SUBTYPE:waste] هدر ضمن نفس الملي ثانية', '2026-12-10T12:00:00.123656Z'::timestamptz),
            ($4, $5, 'adjustment', -2, 37, 35, 0, 0, 20, $6, '[SUBTYPE:manual_adjustment] حركة نهاية اليوم .999500Z', '2026-12-11T23:59:59.999500Z'::timestamptz)
        `,
        [
          highUuid,
          lowUuid,
          thirdUuid,
          endOfDayUuid,
          histIngId,
          actorIds.inventory_officer,
        ],
      );
      await txDbService.query(
        `UPDATE public.inventory_stock SET on_hand_qty = 35 WHERE ingredient_id = $1`,
        [histIngId],
      );

      // أ. قبل إنشاء المكون: يجب أن يُعاد not_yet_created ورصيد 0 حتى مع وجود حركات لاحقة
      const beforeCreate = await request(app.getHttpServer())
        .get(
          `/api/v1/inventory/historical-balances?ingredientId=${histIngId}&asOf=${encodeURIComponent('2026-12-09T23:59:59.000000Z')}`,
        )
        .set('Authorization', `Bearer ${tokens.inventory_officer}`)
        .expect(200);
      expect(beforeCreate.body.items[0].onHandQtyAtTimestamp).toBe(0);
      expect(beforeCreate.body.items[0].reconstructionSource).toBe(
        'not_yet_created',
      );

      // ب. بعد إنشاء المكون وقبل أول حركة: يجب أن يُعاد 0 بمصدر ledger_before_first_subsequent
      const afterCreateBeforeTx = await request(app.getHttpServer())
        .get(
          `/api/v1/inventory/historical-balances?ingredientId=${histIngId}&asOf=${encodeURIComponent('2026-12-10T10:00:00.000000Z')}`,
        )
        .set('Authorization', `Bearer ${tokens.inventory_officer}`)
        .expect(200);
      expect(afterCreateBeforeTx.body.items[0].onHandQtyAtTimestamp).toBe(0);
      expect(afterCreateBeforeTx.body.items[0].reconstructionSource).toBe(
        'ledger_before_first_subsequent',
      );

      // ج. عند 12:00:00.123456Z بالضبط: يجب أن يعيد 42 (وليس 50 بسبب UUID المعكوس ولا 37 بسبب تضخيم .999)
      const exactTie = await request(app.getHttpServer())
        .get(
          `/api/v1/inventory/historical-balances?ingredientId=${histIngId}&asOf=${encodeURIComponent('2026-12-10T12:00:00.123456Z')}`,
        )
        .set('Authorization', `Bearer ${tokens.inventory_officer}`)
        .expect(200);
      expect(exactTie.body.items[0].onHandQtyAtTimestamp).toBe(42);
      expect(exactTie.body.items[0].lastMovementAtOrBefore).toBe(
        '2026-12-10T12:00:00.123456Z',
      );

      // د. عند 12:00:00.123500Z (بين الحركة الثانية والثالثة ضمن نفس الملي ثانية): يبقى 42 بالضبط
      const midMilli = await request(app.getHttpServer())
        .get(
          `/api/v1/inventory/historical-balances?ingredientId=${histIngId}&asOf=${encodeURIComponent('2026-12-10T12:00:00.123500Z')}`,
        )
        .set('Authorization', `Bearer ${tokens.inventory_officer}`)
        .expect(200);
      expect(midMilli.body.items[0].onHandQtyAtTimestamp).toBe(42);

      // هـ. عند 12:00:00.123656Z: يدخل الهدر ويصبح الرصيد 37
      const afterThird = await request(app.getHttpServer())
        .get(
          `/api/v1/inventory/historical-balances?ingredientId=${histIngId}&asOf=${encodeURIComponent('2026-12-10T12:00:00.123656Z')}`,
        )
        .set('Authorization', `Bearer ${tokens.inventory_officer}`)
        .expect(200);
      expect(afterThird.body.items[0].onHandQtyAtTimestamp).toBe(37);

      // و. حد اليوم YYYY-MM-DD يجب أن يشمل حركة 23:59:59.999500Z سواء في الأرصدة التاريخية أو قائمة الحركات
      const endOfDayHist = await request(app.getHttpServer())
        .get(
          `/api/v1/inventory/historical-balances?ingredientId=${histIngId}&asOf=2026-12-11`,
        )
        .set('Authorization', `Bearer ${tokens.inventory_officer}`)
        .expect(200);
      expect(endOfDayHist.body.items[0].onHandQtyAtTimestamp).toBe(35);

      const endOfDayMovs = await request(app.getHttpServer())
        .get(
          `/api/v1/inventory/movements?ingredientId=${histIngId}&fromDate=2026-12-11&toDate=2026-12-11`,
        )
        .set('Authorization', `Bearer ${tokens.inventory_officer}`)
        .expect(200);
      expect(endOfDayMovs.body.items).toHaveLength(1);
      expect(endOfDayMovs.body.items[0].createdAt).toBe(
        '2026-12-11T23:59:59.999500Z',
      );

      // ز. ترتيب قائمة الحركات الكاملة للحركات المتطابقة التوقيت (أحدث حركة أولاً: 35 <- 37 <- 42 <- 50)
      const allHistMovs = await request(app.getHttpServer())
        .get(`/api/v1/inventory/movements?ingredientId=${histIngId}`)
        .set('Authorization', `Bearer ${tokens.inventory_officer}`)
        .expect(200);
      expect(
        (allHistMovs.body.items as InventoryMovementDto[]).map(
          (m) => m.onHandAfter,
        ),
      ).toEqual([35, 37, 42, 50]);

      // 2. اختبار تكرار الجرد الفعلي والتسويات اليدوية بنفس Idempotency Key
      const dupAdjKey = `dup_adj_${suffix}`;
      await request(app.getHttpServer())
        .post('/api/v1/inventory/movements/adjust')
        .set('Authorization', `Bearer ${tokens.inventory_officer}`)
        .send({
          ingredientId: histIngId,
          direction: 'decrease',
          quantity: 1,
          reason: 'تسوية اختبار تكرار الطلب',
          idempotencyKey: dupAdjKey,
        })
        .expect(201);

      const dupAdjRetry = await request(app.getHttpServer())
        .post('/api/v1/inventory/movements/adjust')
        .set('Authorization', `Bearer ${tokens.inventory_officer}`)
        .send({
          ingredientId: histIngId,
          direction: 'decrease',
          quantity: 1,
          reason: 'تسوية اختبار تكرار الطلب',
          idempotencyKey: dupAdjKey,
        })
        .expect(409);
      expect(dupAdjRetry.body.errorCode).toBe('DUPLICATE_INVENTORY_TRANSACTION');

      const dupCountKey = `dup_cnt_${suffix}`;
      await request(app.getHttpServer())
        .post('/api/v1/inventory/movements/physical-count')
        .set('Authorization', `Bearer ${tokens.inventory_officer}`)
        .send({
          ingredientId: histIngId,
          countedQty: 33,
          reason: 'جرد اختبار تكرار مع فرق -1',
          idempotencyKey: dupCountKey,
        })
        .expect(200);

      const dupCountRetry = await request(app.getHttpServer())
        .post('/api/v1/inventory/movements/physical-count')
        .set('Authorization', `Bearer ${tokens.inventory_officer}`)
        .send({
          ingredientId: histIngId,
          countedQty: 33,
          reason: 'جرد اختبار تكرار مع فرق -1',
          idempotencyKey: dupCountKey,
        })
        .expect(409);
      expect(dupCountRetry.body.errorCode).toBe(
        'DUPLICATE_INVENTORY_TRANSACTION',
      );

      // 3. اختبار صفحة تفاصيل وتقييم المورّد (Supplier Details & Deterministic Evaluation) وصلاحياتها
      const supplierDetailRes = await request(app.getHttpServer())
        .get(
          `/api/v1/inventory/suppliers/${encodeURIComponent('شركة مطاحن الشام')}`,
        )
        .set('Authorization', `Bearer ${tokens.inventory_officer}`)
        .expect(200);

      expect(supplierDetailRes.body.summary.supplierName).toBe(
        'شركة مطاحن الشام',
      );
      expect(
        supplierDetailRes.body.summary.evaluation.score,
      ).toBeGreaterThanOrEqual(0);
      expect(
        supplierDetailRes.body.summary.evaluation.score,
      ).toBeLessThanOrEqual(100);
      expect(supplierDetailRes.body.recentDeliveries.length).toBeGreaterThan(0);

      await request(app.getHttpServer())
        .get(
          `/api/v1/inventory/suppliers/${encodeURIComponent('شركة مطاحن الشام')}`,
        )
        .set('Authorization', `Bearer ${tokens.kitchen_staff}`)
        .expect(403);

      await request(app.getHttpServer())
        .get(
          `/api/v1/inventory/suppliers/${encodeURIComponent(`مورّد-غير-موجود-${suffix}`)}`,
        )
        .set('Authorization', `Bearer ${tokens.inventory_officer}`)
        .expect(404);
    }, 45_000);
  },
);
